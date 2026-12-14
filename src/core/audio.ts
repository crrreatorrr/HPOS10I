// Audio for every system (docs/audio/SOUND_ARCHITECTURE.md). Web Audio with decoded buffers:
// effects start with no latency and the same sound twice in one frame plays once.
//
//   Audio.play('sfx_player_jump', { x })     a manifest id (or a legacy name such as 'jump')
//   Audio.loop('wind', 'sfx_player_wind_loop').setRate(1.2)
//   Audio.playMusic('z1')                     the music director picks, crossfades and quantises
//   Audio.director.bossPhase(2)               boss music, death, low health, goal
//   Audio.ambience.setBed('amb_z1_hills')     beds, positional emitters, sweeteners
//
// The sound bank is audio/sound_manifest.json (src/core/audio_manifest.ts). Every one of the 37
// old names (SFX_NAMES, MUSIC_NAMES) still works: it maps to the entry that names it as `legacy`,
// and the old file is the fallback when the new one is missing or fails. Unknown ids are silent.
//
// Graph (createGain order matters to the tests: sfx, music first):
//   voices → sfx (#1) ← loops (#6);  stingers → music (#2) ← musicFilter ← musicDuck (#7) ← tracks
//   sfx, music, ambience (#4), ui (#5) → master (#3) → limiter → destination
// Optional nodes (compressor, biquad, stereo panner) are made only where the context has them.
//
// Browsers keep audio locked until the first key press, click or tap; until then effects are
// skipped and the requested music waits for that gesture. A gamepad press while locked raises the
// "click or press a key for sound" hint. Missing or undecodable files are silent, so gameplay never
// waits on audio. Every file ships as Ogg and as AAC (.m4a): Safari and every iOS browser cannot
// decode Ogg with Web Audio, so the format is picked once with canPlayType (Vorbis and Opus both
// required for Ogg), and a file that fails to decode is retried in the other format. Only the boot
// scope (two menu sounds) loads before the gesture; the gesture scope loads at it; zone, level and
// boss scopes load with their stage and unload after it. A hidden tab suspends the context.

import { Signal } from '../runtime/signal';
import {
  AUDIO_CONFIG,
  BUS_DB,
  ENTRY_DEFAULTS,
  LIMITER,
  LOAD_CONCURRENCY,
  VOICE_CAPS,
  dbToGain,
} from './audio_config';
import {
  bundledManifest,
  entriesInScope,
  isStageScope,
  isTrack,
  stageScopes,
  stemsFor,
  type SoundEntry,
  type SoundManifest,
  type StemKey,
} from './audio_manifest';
import { attenuationFor, chooseVictim, emitterGain, jitter, oldestOf, panFor, pickVariant, type AudioView, type Rng } from './audio_voices';
import { MusicDirector, type MusicBackend, type TrackHandle, type TrackInfo } from './music_director';

export type { MusicState, StageContext } from './music_director';
export type { AudioView } from './audio_voices';

export const SFX_NAMES = [
  'jump',
  'roll',
  'spindash_charge',
  'spindash_release',
  'skid',
  'ticket',
  'ticket_loss',
  'hurt',
  'death',
  'spring',
  'booster',
  'break_wall',
  'enemy_pop',
  'checkpoint',
  'goal_sign',
  'boss_hit',
  'boss_explode',
  'boss_telegraph',
  'enemy_telegraph',
  'one_up',
  'menu_move',
  'menu_select',
  'pause',
  'tally_tick',
  'emerald_get',
  'item_box',
  'shield',
  'power_up',
] as const;

export const MUSIC_NAMES = ['title', 'zone_select', 'z1', 'z2', 'z3', 'z4', 'boss', 'act_clear', 'game_over'] as const;

export type SfxName = (typeof SFX_NAMES)[number];
export type MusicName = (typeof MUSIC_NAMES)[number];

/** Options for one play (§2.5, §2.6). */
export interface PlayOptions {
  /** World x: pans by screen position, and enemy/world sounds fade off screen. */
  x?: number;
  /** Explicit pan −1..1 (overrides x for panning). */
  pan?: number;
  /** Playback rate multiplier (on top of the pitch jitter). */
  rate?: number;
  /** Gain offset in dB (on top of the entry's gainDb). */
  gainDb?: number;
}

export interface LoopOptions {
  gainDb?: number;
  rate?: number;
  x?: number;
  /** Fade-in (s). */
  fadeIn?: number;
  lowpassHz?: number;
}

/** A sustained sound. A no-op handle (active false) when there is no context, it is locked or the sound is missing. */
export interface LoopHandle {
  setRate(r: number, glide?: number): void;
  setGain(db: number, glide?: number): void;
  setX(x: number): void;
  setLowpass(hz: number): void;
  stop(fade?: number): void;
  readonly active: boolean;
}

export interface Vec2Like {
  x: number;
  y: number;
}

/** User volume levels, linear 0–1 (gain = v²). */
export interface Volumes {
  master?: number;
  music?: number;
  sfx?: number;
}

export interface BedOptions {
  gainDb?: number;
  lowpassHz?: number;
  /** Crossfade (s) when the bed changes. */
  fade?: number;
}

/** Ambience: one bed, positional emitters and random sweeteners (§2.11). */
export interface AmbienceApi {
  setBed(id: string | null, opts?: BedOptions): void;
  emitter(key: string, id: string, at: Vec2Like, radius?: number, inner?: number): LoopHandle;
  sweeteners(ids: string[], minSec: number, maxSec: number): void;
  clear(fade?: number): void;
}

const NOOP_LOOP: LoopHandle = Object.freeze({
  setRate() {},
  setGain() {},
  setX() {},
  setLowpass() {},
  stop() {},
  active: false,
});

const HINT_REPEAT_FRAMES = 15;
/** Legacy jingles: play once. */
const LEGACY_JINGLES: readonly string[] = ['act_clear', 'game_over'];
/** Legacy UI names: the ui bus. */
const LEGACY_UI: readonly string[] = ['menu_move', 'menu_select', 'pause', 'tally_tick'];
/** Loudness trims of the placeholder music to −16 LUFS (§2.1), for a manifest that lacks them. */
const LEGACY_MUSIC_TRIM: Record<string, number> = {
  title: -8.0, zone_select: -6.0, z1: -6.2, z2: -4.5, z3: -7.9, z4: -7.7, boss: -6.5, act_clear: -7.6, game_over: -7.8,
};
/**
 * A track's loudness trim: its manifest gainDb, except that a kept placeholder track still at 0
 * gets the §2.1 trim (the files measure −8 to −11.5 LUFS against −16 for the new music).
 */
function musicTrim(e: SoundEntry): number {
  const g = e.gainDb ?? 0;
  if (g === 0 && e.status === 'existing' && e.legacy && e.legacy in LEGACY_MUSIC_TRIM) return LEGACY_MUSIC_TRIM[e.legacy]!;
  return g;
}

/** Effects the title and menus use, loaded at boot (the first is the format probe). */
const BOOT_LEGACY: readonly string[] = ['menu_move', 'menu_select'];

// Vite turns these into hashed URLs at build time (cached forever by the browser).
const AUDIO_URLS = import.meta.glob('/audio/{sfx,music,ambience}/*.{ogg,m4a}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export type AudioFormat = 'ogg' | 'm4a';

function urlFor(stem: StemKey, format: AudioFormat): string | null {
  return AUDIO_URLS[`/audio/${stem}.${format}`] ?? null;
}

function stemShipped(stem: StemKey): boolean {
  return !!(urlFor(stem, 'ogg') || urlFor(stem, 'm4a'));
}

/**
 * Ogg where the browser says it can play both Vorbis (the kept files) and Opus (the new ones),
 * else AAC (Safari, iOS).
 */
export function pickAudioFormat(probe: { canPlayType(type: string): string } | null): AudioFormat {
  if (!probe) return 'ogg';
  try {
    const vorbis = probe.canPlayType('audio/ogg; codecs="vorbis"');
    const opus = probe.canPlayType('audio/ogg; codecs="opus"');
    return vorbis !== '' && opus !== '' ? 'ogg' : 'm4a';
  } catch {
    return 'm4a';
  }
}

// ---------------------------------------------------------------- sound bank

/** The manifest plus an implicit entry for every legacy name no manifest entry claims. */
export class SoundBank {
  readonly entries: SoundEntry[];
  private byId = new Map<string, SoundEntry>();
  private byLegacy = new Map<string, SoundEntry>();
  private stemCache = new Map<string, StemKey[]>();

  constructor(manifest: SoundManifest) {
    this.entries = [...manifest.sounds];
    for (const e of this.entries) {
      if (!this.byId.has(e.id)) this.byId.set(e.id, e);
      if (e.legacy && !this.byLegacy.has(e.legacy)) this.byLegacy.set(e.legacy, e);
    }
    for (const name of SFX_NAMES) this.implicit(name, 'sfx');
    for (const name of MUSIC_NAMES) this.implicit(name, 'music');
  }

  private implicit(name: string, dir: 'sfx' | 'music'): void {
    if (this.byLegacy.has(name) || this.byId.has(name)) return;
    const music = dir === 'music';
    const e: SoundEntry = {
      id: name,
      bus: music ? 'music' : LEGACY_UI.includes(name) ? 'ui' : 'sfx',
      group: music ? (LEGACY_JINGLES.includes(name) ? 'jingle' : 'track') : LEGACY_UI.includes(name) ? 'ui' : 'world',
      files: [`audio/${dir}/${name}.ogg`, `audio/${dir}/${name}.m4a`],
      variants: 1,
      loop: music && !LEGACY_JINGLES.includes(name),
      gainDb: music ? (LEGACY_MUSIC_TRIM[name] ?? 0) : 0,
      pitchJitter: music ? 0 : ENTRY_DEFAULTS.pitchJitter,
      scope: music ? 'music' : BOOT_LEGACY.includes(name) ? 'boot' : 'gesture',
      status: 'existing',
      legacy: name,
      ...(name === 'boss' ? { bpm: 160, beatsPerBar: 4, bars: 8 } : {}),
    };
    this.entries.push(e);
    this.byId.set(e.id, e);
    this.byLegacy.set(name, e);
  }

  /** A manifest id or a legacy name → its entry. */
  resolve(name: string): SoundEntry | null {
    return this.byId.get(name) ?? this.byLegacy.get(name) ?? null;
  }

  /** The entry's variant stems that ship in this build. */
  stems(e: SoundEntry): StemKey[] {
    let s = this.stemCache.get(e.id);
    if (!s) {
      s = stemsFor(e).filter(stemShipped);
      this.stemCache.set(e.id, s);
    }
    return s;
  }

  /** The old file behind an entry (`sfx/jump`), when it ships and is not the entry's own file. */
  legacyStem(e: SoundEntry): StemKey | null {
    const name = e.legacy ?? (e.standIn && (SFX_NAMES as readonly string[]).includes(e.standIn) ? e.standIn : null);
    if (!name) return null;
    const dir = (MUSIC_NAMES as readonly string[]).includes(name) ? 'music' : 'sfx';
    const stem = `${dir}/${name}`;
    if (!stemShipped(stem)) return null;
    return this.stems(e).includes(stem) ? null : stem;
  }

  /** Has any file to play (its own or the legacy one). */
  playable(e: SoundEntry): boolean {
    return this.stems(e).length > 0 || this.legacyStem(e) !== null;
  }
}

// ---------------------------------------------------------------- param helpers

type Param = AudioParam & Partial<Pick<AudioParam, 'cancelScheduledValues' | 'linearRampToValueAtTime' | 'setValueAtTime' | 'setTargetAtTime' | 'setValueCurveAtTime'>>;

const hasFn = (o: unknown, k: string): boolean => !!o && typeof (o as Record<string, unknown>)[k] === 'function';

/** Ramps a param to `target` over `dur` s from `when`, with whatever the param supports. */
function ramp(p: AudioParam | undefined | null, target: number, when: number, dur: number, curve: 'linear' | 'equal' = 'linear'): void {
  if (!p) return;
  const q = p as Param;
  const canLinear = hasFn(q, 'linearRampToValueAtTime') && hasFn(q, 'setValueAtTime') && hasFn(q, 'cancelScheduledValues');
  if (dur <= 0.001) {
    if (canLinear) {
      q.cancelScheduledValues!(when);
      q.setValueAtTime!(target, when);
    } else if (hasFn(q, 'setTargetAtTime')) q.setTargetAtTime!(target, when, 0.001);
    else q.value = target;
    return;
  }
  if (canLinear) {
    const from = q.value;
    q.cancelScheduledValues!(when);
    if (curve === 'equal' && hasFn(q, 'setValueCurveAtTime')) {
      const n = 16;
      const pts = new Float32Array(n);
      const up = target > from;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        // Equal power: sin in, cos out, between the two levels.
        const w = up ? Math.sin((t * Math.PI) / 2) : 1 - Math.cos((t * Math.PI) / 2);
        pts[i] = from + (target - from) * w;
      }
      try {
        q.setValueCurveAtTime!(pts, when, dur);
        return;
      } catch {
        q.cancelScheduledValues!(when);
      }
    }
    q.setValueAtTime!(from, when);
    q.linearRampToValueAtTime!(target, when + dur);
  } else if (hasFn(q, 'setTargetAtTime')) q.setTargetAtTime!(target, when, Math.max(0.001, dur / 3));
  else q.value = target;
}

/** setTargetAtTime where available, else a direct write. */
function approach(p: AudioParam | undefined | null, target: number, when: number, tau: number): void {
  if (!p) return;
  if (hasFn(p, 'setTargetAtTime')) p.setTargetAtTime(target, when, Math.max(0.001, tau));
  else p.value = target;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);

// ---------------------------------------------------------------- voices

type Pool = 'sfx' | 'loops' | 'ui' | 'ambience' | 'stinger';

interface Voice {
  id: string;
  pool: Pool;
  src: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
  filter: BiquadFilterNode | null;
  priority: number;
  started: number;
  reserved: boolean;
  ended: boolean;
}

const POOL_CAP: Record<Pool, number> = {
  sfx: VOICE_CAPS.sfx,
  loops: VOICE_CAPS.sfxLoops,
  ui: VOICE_CAPS.ui,
  ambience: VOICE_CAPS.ambience,
  stinger: VOICE_CAPS.stingers,
};

interface LiveLoop {
  key: string;
  entry: SoundEntry;
  voice: Voice;
  handle: LoopHandle;
  gainDb: number;
  x: number | undefined;
}

interface Emitter {
  key: string;
  id: string;
  x: number;
  y: number;
  radius: number;
  inner: number;
  rate: number;
  gainDb: number;
  lowpassHz: number | null;
  live: LoopHandle | null;
  handle: LoopHandle;
}

// ---------------------------------------------------------------- the manager

class AudioManager implements MusicBackend {
  readonly unlockHintChanged = new Signal<[boolean]>();
  /** Sounds requested this session (tests read it; the game never does). */
  readonly history: string[] = [];
  /** The music director: states, boss phases and mix modifiers. */
  readonly director: MusicDirector;
  readonly ambience: AmbienceApi;
  readonly bank = new SoundBank(bundledManifest());

  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private masterBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private loopsBus: GainNode | null = null;
  private musicDuck: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private trackInput: AudioNode | null = null;
  private canPan = false;
  private canFilter = false;

  private buffers = new Map<StemKey, AudioBuffer | null>();
  private loading = new Map<StemKey, Promise<AudioBuffer | null>>();
  private stemGen = new Map<StemKey, number>();
  private entryLoads = new Map<string, Promise<void>>();
  private entryState = new Map<string, 'loading' | 'ready' | 'failed'>();
  private queue: SoundEntry[] = [];
  private inFlight = 0;

  private voices: Voice[] = [];
  private voiceCounter = 0;
  private lastStarted = new Map<string, number>();
  private lastVariant = new Map<string, number>();
  private loops = new Map<string, LiveLoop>();
  private tracks = new Map<TrackHandle, { id: string; src: AudioBufferSourceNode; gain: GainNode; started: number }>();
  private trackCounter = 0;
  private recentMusic: string[] = [];
  private warned = new Set<string>();

  private frame = 0;
  private locked = true;
  private gamepadWhileLocked = false;
  private lastHintFrame = -HINT_REPEAT_FRAMES;
  private currentMusic = '';
  private ducked = false;
  private muted = false;
  private volumes = { master: 1, music: 1, sfx: 1 };
  private ambienceModDb = 0;
  private heartbeatWanted: { on: boolean; rate: number } = { on: false, rate: 1 };
  private stageScopeIds: string[] = [];
  /** The context was running when the tab hid and was suspended for it. */
  private suspendedWhileHidden = false;
  private format: AudioFormat = 'ogg';
  /** True once a file decoded: the format is settled. */
  private formatKnown = false;
  /** The first load: the others wait for its verdict on the format before they fetch. */
  private probe: Promise<unknown> | null = null;
  private view: (() => AudioView | null) | null = null;
  private rand: Rng = Math.random;

  // ambience state
  private bed: { id: string; gainDb: number; lowpassHz: number | null; fade: number; handle: LoopHandle | null; key: string } | null = null;
  private oldBeds: LoopHandle[] = [];
  private emitters = new Map<string, Emitter>();
  private sweet: { ids: string[]; min: number; max: number; nextAt: number } | null = null;
  private bedCounter = 0;

  constructor() {
    this.director = new MusicDirector(this);
    this.ambience = {
      setBed: (id, opts) => this.setBed(id, opts),
      emitter: (key, id, at, radius, inner) => this.emitter(key, id, at, radius, inner),
      sweeteners: (ids, minSec, maxSec) => this.sweeteners(ids, minSec, maxSec),
      clear: (fade) => this.clearAmbience(fade),
    };
  }

  /** Creates the context and wires the unlock gesture (browser only). */
  attach(target: Window): void {
    const w = target as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const doc = (target as unknown as { document?: Document }).document;
    this.format = pickAudioFormat(doc ? (doc.createElement('audio') as { canPlayType(type: string): string }) : null);
    this.buildGraph(ctx);
    this.locked = ctx.state !== 'running';
    const unlock = () => {
      if (!this.ctx) return;
      void this.ctx.resume().then(() => this.setLocked(false));
      if (this.ctx.state === 'running') this.setLocked(false);
    };
    for (const type of ['keydown', 'pointerdown', 'touchend', 'mousedown'] as const) {
      target.addEventListener(type, unlock, { capture: true, passive: true });
    }
    doc?.addEventListener?.('visibilitychange', () => this.onVisibility(doc.visibilityState === 'hidden'));
    target.addEventListener('gamepadconnected', () => {
      if (this.locked) this.gamepadUsedWhileLocked();
    });
    // The menu sounds now; the rest at the unlock gesture, so the boot is not a request storm.
    for (const e of this.scopeEntries('boot')) if (!isTrack(e)) void this.loadEntry(e);
    if (!this.locked) this.preloadAllSfx();
  }

  private buildGraph(ctx: AudioContext): void {
    // Creation order is part of the contract (tests read gains[0] and gains[1]).
    const sfx = ctx.createGain();
    const music = ctx.createGain();
    const master = ctx.createGain();
    const ambience = ctx.createGain();
    const ui = ctx.createGain();
    const loops = ctx.createGain();
    const duck = ctx.createGain();
    this.sfxBus = sfx;
    this.musicBus = music;
    this.masterBus = master;
    this.ambienceBus = ambience;
    this.uiBus = ui;
    this.loopsBus = loops;
    this.musicDuck = duck;
    this.canPan = hasFn(ctx, 'createStereoPanner');
    this.canFilter = hasFn(ctx, 'createBiquadFilter');
    sfx.gain.value = this.busLevel('sfx');
    music.gain.value = this.busLevel('music');
    master.gain.value = this.busLevel('master');
    ambience.gain.value = this.busLevel('ambience');
    ui.gain.value = this.busLevel('ui');
    loops.gain.value = 1;
    duck.gain.value = 1;
    let out: AudioNode = ctx.destination;
    if (hasFn(ctx, 'createDynamicsCompressor')) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = LIMITER.threshold;
      comp.ratio.value = LIMITER.ratio;
      comp.knee.value = LIMITER.knee;
      comp.attack.value = LIMITER.attack;
      comp.release.value = LIMITER.release;
      comp.connect(ctx.destination);
      out = comp;
    }
    master.connect(out);
    sfx.connect(master);
    music.connect(master);
    ambience.connect(master);
    ui.connect(master);
    loops.connect(sfx);
    if (this.canFilter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 20000;
      f.Q.value = 0.707;
      duck.connect(f);
      f.connect(music);
      this.musicFilter = f;
    } else {
      duck.connect(music);
    }
    this.trackInput = duck;
  }

  /** The level a bus sits at now: base × user volume², pause duck, mute. */
  private busLevel(bus: 'sfx' | 'music' | 'master' | 'ambience' | 'ui'): number {
    const v = this.volumes;
    switch (bus) {
      case 'master':
        return v.master * v.master;
      case 'sfx':
        return this.muted ? 0 : dbToGain(BUS_DB.sfx) * v.sfx * v.sfx;
      case 'ui':
        return this.muted ? 0 : dbToGain(BUS_DB.ui) * v.sfx * v.sfx;
      case 'music':
        return this.muted ? 0 : dbToGain(BUS_DB.music + (this.ducked ? AUDIO_CONFIG.pauseMusicDb : 0)) * v.music * v.music;
      case 'ambience':
        return this.muted ? 0 : dbToGain(BUS_DB.ambience + this.ambienceModDb + (this.ducked ? AUDIO_CONFIG.pauseAmbienceDb : 0)) * v.sfx * v.sfx;
    }
  }

  /** Silent while the tab is hidden; back when it shows (only a context this suspended). */
  private onVisibility(hidden: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (hidden) {
      if (ctx.state !== 'running') return;
      this.suspendedWhileHidden = true;
      void ctx.suspend().catch(() => undefined);
      return;
    }
    if (!this.suspendedWhileHidden) return;
    this.suspendedWhileHidden = false;
    void ctx.resume().catch(() => undefined);
  }

  /** Loads the boot and gesture scopes (the first play never waits). */
  preloadAllSfx(): void {
    if (!this.ctx) return;
    // Tracks load when requested (or with their stage), so the gesture stays a burst of short files.
    for (const e of this.scopeEntries('boot')) if (!isTrack(e)) this.enqueue(e);
    for (const e of this.scopeEntries('gesture')) if (!isTrack(e)) this.enqueue(e);
  }

  /** The format in use ('ogg', or 'm4a' where Ogg cannot be decoded). */
  audioFormat(): AudioFormat {
    return this.format;
  }

  /** Called once per rendered frame by the game. */
  tick(paused: boolean, padActivity: boolean): void {
    this.frame++;
    if (this.locked && padActivity) this.gamepadUsedWhileLocked(true);
    const ctx = this.ctx;
    if (paused !== this.ducked && ctx) {
      this.ducked = paused;
      const now = ctx.currentTime;
      // Muted stays muted: the ducking must not ramp the music back up.
      approach(this.musicBus?.gain, this.busLevel('music'), now, AUDIO_CONFIG.pauseTau);
      approach(this.ambienceBus?.gain, this.busLevel('ambience'), now, AUDIO_CONFIG.pauseTau);
      ramp(this.loopsBus?.gain, paused ? 0 : 1, now, AUDIO_CONFIG.pauseLoopsSec);
    }
    this.director.update();
    if (!ctx || this.locked) return;
    this.tickAmbience();
    this.tickHeartbeat();
  }

  isLocked(): boolean {
    return this.locked;
  }

  needsUnlockHint(): boolean {
    return this.locked && this.gamepadWhileLocked;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.sfxBus && this.musicBus) {
      // A direct write (tests rely on it): mute is instant.
      this.sfxBus.gain.value = this.busLevel('sfx');
      this.musicBus.gain.value = this.busLevel('music');
      if (this.ambienceBus) this.ambienceBus.gain.value = this.busLevel('ambience');
      if (this.uiBus) this.uiBus.gain.value = this.busLevel('ui');
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** User volumes, linear 0–1 each (gain = v²). Missing fields keep their value. */
  setVolumes(v: Volumes): void {
    if (v.master !== undefined) this.volumes.master = clamp01(v.master);
    if (v.music !== undefined) this.volumes.music = clamp01(v.music);
    if (v.sfx !== undefined) this.volumes.sfx = clamp01(v.sfx);
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    approach(this.masterBus?.gain, this.busLevel('master'), now, 0.03);
    approach(this.sfxBus?.gain, this.busLevel('sfx'), now, 0.03);
    approach(this.musicBus?.gain, this.busLevel('music'), now, 0.03);
    approach(this.ambienceBus?.gain, this.busLevel('ambience'), now, 0.03);
    approach(this.uiBus?.gain, this.busLevel('ui'), now, 0.03);
  }

  /** The user volumes as set (linear 0–1). */
  getVolumes(): { master: number; music: number; sfx: number } {
    return { ...this.volumes };
  }

  /** Injects the RNG used for variants and jitter (tests). */
  setRandom(fn: Rng): void {
    this.rand = fn;
  }

  /** Registers where the view is (world pixels) for panning; null clears it. */
  setView(fn: (() => AudioView | null) | null): void {
    this.view = fn;
  }

  /** The registered view, if any (world pixels). */
  currentView(): AudioView | null {
    try {
      return this.view?.() ?? null;
    } catch {
      return null;
    }
  }

  private setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    if (!locked) {
      this.preloadAllSfx();
      for (const e of this.stageEntries()) this.enqueue(e);
      if (this.gamepadWhileLocked) {
        this.gamepadWhileLocked = false;
        this.unlockHintChanged.emit(false);
      }
      const track = this.director.currentTrack();
      if (track) this.requestLoad(track);
    }
  }

  private gamepadUsedWhileLocked(throttled = false): void {
    if (throttled && this.gamepadWhileLocked && this.frame - this.lastHintFrame < HINT_REPEAT_FRAMES) return;
    this.gamepadWhileLocked = true;
    this.lastHintFrame = this.frame;
    this.unlockHintChanged.emit(true);
  }

  // ------------------------------------------------------------ loading

  private load(stem: StemKey): Promise<AudioBuffer | null> {
    const known = this.loading.get(stem);
    if (known) return known;
    const ctx = this.ctx;
    const gen = this.stemGen.get(stem) ?? 0;
    /** A decoded buffer, or null; decodeFailed only when the file arrived and would not decode. */
    const attempt = async (format: AudioFormat): Promise<{ buf: AudioBuffer | null; decodeFailed: boolean; missing?: boolean }> => {
      const url = urlFor(stem, format);
      if (!url || !ctx) return { buf: null, decodeFailed: false, missing: !url };
      let data: ArrayBuffer;
      try {
        const res = await fetch(url);
        if (!res.ok) return { buf: null, decodeFailed: false };
        data = await res.arrayBuffer();
      } catch {
        return { buf: null, decodeFailed: false };
      }
      try {
        return { buf: await ctx.decodeAudioData(data), decodeFailed: false };
      } catch {
        return { buf: null, decodeFailed: true };
      }
    };
    const run = async (): Promise<AudioBuffer | null> => {
      const first = this.format;
      const tried = await attempt(first);
      if (tried.buf) {
        this.formatKnown = true;
        return tried.buf;
      }
      // A file shipped in one format only: use that one, the session's format stays.
      if (tried.missing) return (await attempt(first === 'ogg' ? 'm4a' : 'ogg')).buf;
      // A network error says nothing about the format.
      if (!tried.decodeFailed) return null;
      // canPlayType can promise a format decodeAudioData then refuses: try the other one,
      // and keep it for the rest of the session when it works.
      const other: AudioFormat = first === 'ogg' ? 'm4a' : 'ogg';
      const fallback = await attempt(other);
      if (fallback.buf) {
        if (this.format === first) this.format = other;
        this.formatKnown = true;
      }
      return fallback.buf;
    };
    const isProbe = !this.formatKnown && !this.probe;
    const wait = !isProbe && !this.formatKnown ? this.probe : null;
    const p = (async () => {
      if (wait) await wait;
      return run();
    })().then((buf) => {
      // Unloaded meanwhile: drop it.
      if ((this.stemGen.get(stem) ?? 0) === gen) this.buffers.set(stem, buf);
      return buf;
    });
    if (isProbe) this.probe = p;
    this.loading.set(stem, p);
    return p;
  }

  /** Loads an entry's variants; the legacy file only when none of them work. */
  private loadEntry(e: SoundEntry): Promise<void> {
    const known = this.entryLoads.get(e.id);
    if (known) return known;
    if (!this.ctx) return Promise.resolve();
    this.entryState.set(e.id, 'loading');
    let p: Promise<void> | null = null;
    p = (async () => {
      const stems = this.bank.stems(e);
      let ok = false;
      if (stems.length) {
        const bufs = await Promise.all(stems.map((s) => this.load(s)));
        ok = bufs.some((b) => !!b);
      }
      if (!ok) {
        const leg = this.bank.legacyStem(e);
        if (leg) ok = !!(await this.load(leg));
      }
      if (this.entryLoads.get(e.id) === p) this.entryState.set(e.id, ok ? 'ready' : 'failed');
      if (!ok && __HPOS_TEST_HOOKS__ && !this.bank.playable(e)) this.warnOnce(e.id, 'no file shipped');
    })();
    this.entryLoads.set(e.id, p);
    return p;
  }

  /** Scope preloads: at most LOAD_CONCURRENCY entries in flight, in order. */
  private enqueue(e: SoundEntry): void {
    if (this.entryLoads.has(e.id) || this.queue.includes(e)) return;
    this.queue.push(e);
    this.pump();
  }

  private pump(): void {
    while (this.inFlight < LOAD_CONCURRENCY && this.queue.length) {
      const e = this.queue.shift()!;
      if (this.entryLoads.has(e.id)) continue;
      this.inFlight++;
      void this.loadEntry(e).finally(() => {
        this.inFlight--;
        this.pump();
      });
    }
  }

  private unloadEntry(e: SoundEntry): void {
    this.entryLoads.delete(e.id);
    this.entryState.delete(e.id);
    const qi = this.queue.indexOf(e);
    if (qi >= 0) this.queue.splice(qi, 1);
    const stems = [...this.bank.stems(e)];
    const leg = this.bank.legacyStem(e);
    if (leg) stems.push(leg);
    for (const s of stems) {
      this.buffers.delete(s);
      this.loading.delete(s);
      this.stemGen.set(s, (this.stemGen.get(s) ?? 0) + 1);
    }
  }

  private scopeEntries(scope: string): SoundEntry[] {
    return entriesInScope({ version: 1, sounds: this.bank.entries }, scope);
  }

  /** Entries of the active stage scopes, music for the arena limited to the boss pair, p1 first. */
  private stageEntries(): SoundEntry[] {
    if (!this.stageScopeIds.length) return [];
    const all = entriesInScope({ version: 1, sounds: this.bank.entries }, this.stageScopeIds);
    const pair = this.director.bossPair();
    const tracks = all.filter(isTrack);
    const rest = all.filter((e) => !isTrack(e));
    const music = pair.map((id) => tracks.find((e) => e.id === id)).filter((e): e is SoundEntry => !!e);
    return [...music, ...rest];
  }

  /** Loads the zone/level/boss scopes of a stage and unloads the others (§2.3). */
  loadScopesFor(zoneId: string, stage: number, info?: { sceneId?: string; bossId?: string | null }): void {
    const sceneId = info?.sceneId ?? `level:${zoneId}/act${stage}`;
    const bossId = info?.bossId ?? null;
    const next = stageScopes(zoneId, sceneId, bossId);
    this.unloadScopesExcept(next);
    this.stageScopeIds = next;
    if (!this.ctx || this.locked) return;
    for (const e of this.stageEntries()) this.enqueue(e);
  }

  /** Drops every stage scope (back to the title or the ending). */
  unloadStageScopes(): void {
    this.unloadScopesExcept([]);
    this.stageScopeIds = [];
  }

  private unloadScopesExcept(keep: readonly string[]): void {
    const playing = this.director.currentTrack();
    for (const e of this.bank.entries) {
      if (!isStageScope(e.scope) || keep.includes(e.scope)) continue;
      if (e.id === playing) continue;
      if (this.entryLoads.has(e.id) || this.queue.includes(e)) this.unloadEntry(e);
    }
  }

  // ------------------------------------------------------------ playing

  private record(called: string, e: SoundEntry | null): void {
    this.history.push(called);
    if (e?.legacy && e.legacy !== called) this.history.push(e.legacy);
    if (this.history.length > 256) this.history.splice(0, 128);
  }

  private warnOnce(id: string, why: string): void {
    if (this.warned.has(id)) return;
    this.warned.add(id);
    if (__HPOS_TEST_HOOKS__) console.warn(`[Audio] ${id}: ${why}`);
  }

  /** A loaded buffer for the entry (next variant), or null after starting its load. */
  private pickBuffer(e: SoundEntry): AudioBuffer | null {
    const stems = this.bank.stems(e);
    const bufs = stems.map((s) => this.buffers.get(s) ?? null);
    if (bufs.some((b) => !!b)) {
      let i = pickVariant(bufs.length, this.lastVariant.get(e.id) ?? -1, this.rand);
      if (!bufs[i]) i = bufs.findIndex((b) => !!b);
      this.lastVariant.set(e.id, i);
      return bufs[i]!;
    }
    const leg = this.bank.legacyStem(e);
    const lb = leg ? this.buffers.get(leg) : null;
    if (lb) return lb;
    void this.loadEntry(e);
    return null;
  }

  private poolOf(e: SoundEntry): Pool {
    if (e.bus === 'music') return 'stinger';
    if (e.bus === 'ui') return 'ui';
    if (e.bus === 'ambience') return 'ambience';
    return 'sfx';
  }

  private destOf(pool: Pool): AudioNode | null {
    switch (pool) {
      case 'sfx':
        return this.sfxBus;
      case 'loops':
        return this.loopsBus;
      case 'ui':
        return this.uiBus;
      case 'ambience':
        return this.ambienceBus;
      case 'stinger':
        return this.musicBus;
    }
  }

  /** Makes room in a pool and under the per-id cap; false when the new sound must be dropped. */
  private makeRoom(e: SoundEntry, pool: Pool, priority: number, reserved: boolean): boolean {
    const now = this.ctx?.currentTime ?? 0;
    this.voices = this.voices.filter((v) => !v.ended);
    if (!reserved) {
      const same = this.voices.filter((v) => v.id === e.id && !v.reserved);
      const cap = Math.max(1, e.maxInstances ?? ENTRY_DEFAULTS.maxInstances);
      while (same.length >= cap) {
        const i = oldestOf(same);
        this.stopVoice(same[i]!, now, 0.015);
        same.splice(i, 1);
      }
    }
    const inPool = this.voices.filter((v) => v.pool === pool);
    if (inPool.length < POOL_CAP[pool]) return true;
    if (reserved) {
      // Loops never steal loops: the new loop waits (the owner asks again next tick).
      return false;
    }
    const victim = chooseVictim(inPool, priority);
    if (victim < 0) return false;
    this.stopVoice(inPool[victim]!, now, 0.015);
    return true;
  }

  private stopVoice(v: Voice, when: number, fade: number): void {
    if (v.ended) return;
    v.ended = true;
    ramp(v.gain.gain, 0, when, fade);
    try {
      v.src.stop(when + fade + 0.005);
    } catch {
      /* already stopped */
    }
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  private startVoice(
    e: SoundEntry,
    buf: AudioBuffer,
    pool: Pool,
    o: { rate: number; gainDb: number; pan: number | null; when?: number; loop?: boolean; fadeIn?: number; lowpassHz?: number | null; reserved?: boolean },
  ): Voice | null {
    const ctx = this.ctx;
    const dest = this.destOf(pool);
    if (!ctx || !dest) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (o.loop) {
      src.loop = true;
      if (e.loopSeconds && e.loopSeconds > 0 && e.loopSeconds <= buf.duration + 0.001) {
        src.loopStart = 0;
        src.loopEnd = e.loopSeconds;
      }
    }
    if (o.rate !== 1 && src.playbackRate) src.playbackRate.value = o.rate;
    const gain = ctx.createGain();
    const when = Math.max(ctx.currentTime, o.when ?? ctx.currentTime);
    const level = dbToGain(o.gainDb);
    if (o.fadeIn && o.fadeIn > 0) {
      gain.gain.value = 0;
      ramp(gain.gain, level, when, o.fadeIn);
    } else gain.gain.value = level;
    let filter: BiquadFilterNode | null = null;
    let head: AudioNode = src;
    if (o.lowpassHz && this.canFilter) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = o.lowpassHz;
      src.connect(filter);
      head = filter;
    }
    head.connect(gain);
    let panner: StereoPannerNode | null = null;
    if (this.canPan && (o.pan !== null || o.loop)) {
      panner = ctx.createStereoPanner();
      panner.pan.value = o.pan ?? 0;
      gain.connect(panner);
      panner.connect(dest);
    } else gain.connect(dest);
    const v: Voice = { id: e.id, pool, src, gain, panner, filter, priority: e.priority ?? ENTRY_DEFAULTS.priority, started: ++this.voiceCounter, reserved: !!o.reserved, ended: false };
    this.voices.push(v);
    src.onended = () => {
      v.ended = true;
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
    };
    src.start(when);
    return v;
  }

  /** Pan and off-screen gain for a sound at world x; null = too far, skip. */
  private placement(e: SoundEntry, x: number | undefined, pan: number | undefined): { pan: number | null; db: number } | null {
    if (pan !== undefined) return { pan: Math.max(-1, Math.min(1, pan)), db: 0 };
    if (x === undefined || e.group === 'ui' || e.group === 'stinger' || e.bus === 'ui') return { pan: null, db: 0 };
    const view = this.currentView();
    const att = attenuationFor(x, view, e.group);
    if (att === null) return null;
    return { pan: panFor(x, view), db: att };
  }

  /** Plays a manifest id or a legacy name. Unknown ids are silent no-ops. */
  play(id: string, opts?: PlayOptions): void {
    const e = this.bank.resolve(id);
    this.record(id, e);
    if (!e) {
      this.warnOnce(id, 'unknown sound id');
      return;
    }
    if (isTrack(e)) {
      this.playMusic(id);
      return;
    }
    if (this.locked || !this.ctx) return;
    if (this.lastStarted.get(e.id) === this.frame) return;
    const buf = this.pickBuffer(e);
    if (!buf) return;
    const place = this.placement(e, opts?.x, opts?.pan);
    if (!place) return;
    const fixed = e.group === 'ui' || e.group === 'stinger' || e.bus === 'ui';
    const j = jitter(this.rand, e.pitchJitter ?? (fixed ? 0 : ENTRY_DEFAULTS.pitchJitter), e.gainJitterDb ?? (fixed ? 0 : ENTRY_DEFAULTS.gainJitterDb));
    const pool = this.poolOf(e);
    const priority = e.priority ?? ENTRY_DEFAULTS.priority;
    if (!this.makeRoom(e, pool, priority, false)) return;
    this.lastStarted.set(e.id, this.frame);
    const v = this.startVoice(e, buf, pool, {
      rate: j.rate * (opts?.rate ?? 1),
      gainDb: (e.gainDb ?? 0) + j.gainDb + (opts?.gainDb ?? 0) + place.db,
      pan: place.pan,
    });
    if (v) this.duckFor(e, buf);
  }

  /** An entry's music duck: its `duck` field, or for a stinger without one −6 dB for its length. */
  private duckFor(e: SoundEntry, buf: AudioBuffer): void {
    if (e.duck) {
      if (e.duck.db < 0) this.director.duck(e.duck.db, e.duck.ms > 0 ? e.duck.ms : buf.duration * 1000);
    } else if (e.group === 'stinger') {
      this.director.duck(this.director.ids.intro.includes(e.id) ? AUDIO_CONFIG.introDipDb : AUDIO_CONFIG.stingerDuckDb, buf.duration * 1000);
    }
  }

  /** Legacy API: same as play(name). */
  playSfx(name: SfxName | (string & {})): void {
    this.play(name);
  }

  /** Starts (or returns the live) sustained sound under `key`. */
  loop(key: string, id: string, opts?: LoopOptions): LoopHandle {
    const live = this.loops.get(key);
    if (live && !live.voice.ended) return live.handle;
    if (live) this.loops.delete(key);
    const e = this.bank.resolve(id);
    if (!e) {
      this.warnOnce(id, 'unknown sound id');
      return NOOP_LOOP;
    }
    if (this.locked || !this.ctx) return NOOP_LOOP;
    const buf = this.pickBuffer(e);
    if (!buf) return NOOP_LOOP;
    const pool: Pool = e.bus === 'ambience' ? 'ambience' : e.bus === 'ui' ? 'ui' : 'loops';
    if (!this.makeRoom(e, pool, 100, true)) return NOOP_LOOP;
    const place = this.placement(e, opts?.x, undefined) ?? { pan: 0, db: -60 };
    const gainDb = opts?.gainDb ?? 0;
    const v = this.startVoice(e, buf, pool, {
      rate: opts?.rate ?? 1,
      gainDb: (e.gainDb ?? 0) + gainDb + place.db,
      pan: place.pan,
      loop: true,
      fadeIn: opts?.fadeIn ?? 0.03,
      lowpassHz: opts?.lowpassHz ?? null,
      reserved: true,
    });
    if (!v) return NOOP_LOOP;
    const rec: LiveLoop = { key, entry: e, voice: v, handle: NOOP_LOOP, gainDb, x: opts?.x };
    const level = () => {
      const p = rec.x === undefined ? { pan: null, db: 0 } : (this.placement(e, rec.x, undefined) ?? { pan: null, db: -60 });
      return { db: (e.gainDb ?? 0) + rec.gainDb + p.db, pan: p.pan };
    };
    const t = () => this.ctx?.currentTime ?? 0;
    rec.handle = {
      setRate: (r, glide = 0.08) => {
        if (!v.ended && v.src.playbackRate) ramp(v.src.playbackRate, r, t(), glide);
      },
      setGain: (db, glide = 0.08) => {
        rec.gainDb = db;
        if (!v.ended) ramp(v.gain.gain, dbToGain(level().db), t(), glide);
      },
      setX: (x) => {
        rec.x = x;
        if (v.ended) return;
        const l = level();
        ramp(v.gain.gain, dbToGain(l.db), t(), 0.05);
        if (v.panner && l.pan !== null) ramp(v.panner.pan, l.pan, t(), 0.05);
      },
      setLowpass: (hz) => {
        if (v.ended || !this.canFilter || !this.ctx) return;
        if (!v.filter) {
          const f = this.ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = hz;
          try {
            v.src.disconnect();
          } catch {
            /* not connected */
          }
          v.src.connect(f);
          f.connect(v.gain);
          v.filter = f;
          return;
        }
        ramp(v.filter.frequency, hz, t(), 0.08);
      },
      stop: (fade = 0.06) => {
        if (this.loops.get(key) === rec) this.loops.delete(key);
        this.stopVoice(v, t(), fade);
      },
      get active() {
        return !v.ended;
      },
    };
    this.loops.set(key, rec);
    return rec.handle;
  }

  /** Stops the loop under `key`, if any. */
  stopLoop(key: string, fade?: number): void {
    this.loops.get(key)?.handle.stop(fade);
  }

  // ------------------------------------------------------------ music (legacy API + backend)

  /** Hands the request to the director, which never restarts the track already playing (a respawn). */
  playMusic(name: MusicName | (string & {})): void {
    this.currentMusic = name;
    this.director.request(name);
  }

  stopMusic(): void {
    this.currentMusic = '';
    this.director.stop();
  }

  currentMusicName(): string {
    return this.currentMusic;
  }

  now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  resolveMusic(name: string): string {
    const e = this.bank.resolve(name) ?? this.bank.resolve(`mus_${name}`);
    return e && e.bus === 'music' ? e.id : '';
  }

  hasTrack(id: string): boolean {
    const e = this.bank.resolve(id);
    return !!e && e.bus === 'music' && this.bank.playable(e);
  }

  hasSound(id: string): boolean {
    return this.bank.resolve(id) !== null;
  }

  trackInfo(id: string): TrackInfo | null {
    const e = this.bank.resolve(id);
    if (!e) return null;
    const stems = this.bank.stems(e);
    const leg = this.bank.legacyStem(e);
    const buf = (stems[0] ? this.buffers.get(stems[0]) : null) ?? (leg ? this.buffers.get(leg) : null) ?? null;
    // A legacy file standing in for a new track keeps the legacy loudness and tempo.
    const viaLegacy = !!buf && !!leg && !(stems[0] && this.buffers.get(stems[0]));
    if (viaLegacy) {
      const name = e.legacy ?? '';
      return {
        loop: e.loop,
        gainDb: LEGACY_MUSIC_TRIM[name] ?? e.gainDb ?? 0,
        ...(name === 'boss' ? { bpm: 160, beatsPerBar: 4, bars: 8 } : {}),
        duration: buf?.duration,
      };
    }
    return {
      loop: e.loop,
      gainDb: musicTrim(e),
      bpm: e.bpm,
      beatsPerBar: e.beatsPerBar,
      bars: e.bars,
      loopSeconds: e.loopSeconds,
      duration: buf?.duration,
    };
  }

  bufferReady(id: string): boolean {
    if (this.locked || !this.ctx) return false;
    const e = this.bank.resolve(id);
    if (!e) return false;
    const stems = this.bank.stems(e);
    if (stems.some((s) => !!this.buffers.get(s))) return true;
    const leg = this.bank.legacyStem(e);
    return !!(leg && this.buffers.get(leg));
  }

  bufferFailed(id: string): boolean {
    const e = this.bank.resolve(id);
    if (!e || !this.bank.playable(e)) return true;
    return this.entryState.get(e.id) === 'failed';
  }

  requestLoad(id: string): void {
    if (this.locked || !this.ctx) return;
    const e = this.bank.resolve(id);
    if (e) void this.loadEntry(e);
  }

  startTrack(id: string, when: number, offset: number, gainDb: number, fadeIn: number): TrackHandle | null {
    const ctx = this.ctx;
    const input = this.trackInput;
    const e = this.bank.resolve(id);
    if (!ctx || !input || !e || this.locked) return null;
    const stems = this.bank.stems(e);
    const leg = this.bank.legacyStem(e);
    const buf = (stems[0] ? this.buffers.get(stems[0]) : null) ?? (leg ? this.buffers.get(leg) : null);
    if (!buf) return null;
    // At most VOICE_CAPS.musicTracks sources: the oldest goes.
    while (this.tracks.size >= VOICE_CAPS.musicTracks) {
      let oldest: TrackHandle | null = null;
      for (const [h, t] of this.tracks) if (oldest === null || t.started < this.tracks.get(oldest)!.started) oldest = h;
      if (oldest === null) break;
      this.stopTrack(oldest, ctx.currentTime);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const info = this.trackInfo(id);
    src.loop = e.loop;
    if (e.loop && info) {
      const bar = info.bpm ? ((info.beatsPerBar ?? 4) * 60) / info.bpm : 0;
      const len = bar && info.bars ? bar * info.bars : (info.loopSeconds ?? 0);
      if (len > 0 && len <= buf.duration + 0.001) {
        src.loopStart = 0;
        src.loopEnd = len;
      }
    }
    const gain = ctx.createGain();
    const t0 = Math.max(ctx.currentTime, when);
    gain.gain.value = fadeIn > 0.02 ? 0 : dbToGain(gainDb);
    if (fadeIn > 0.02) ramp(gain.gain, dbToGain(gainDb), t0, fadeIn, fadeIn >= 1 ? 'equal' : 'linear');
    src.connect(gain);
    gain.connect(input);
    const h = ++this.trackCounter;
    this.tracks.set(h, { id, src, gain, started: h });
    src.onended = () => {
      if (this.tracks.get(h)?.src === src) this.tracks.delete(h);
    };
    src.start(t0, Math.max(0, offset) % Math.max(0.001, buf.duration));
    this.noteMusic(e);
    return h;
  }

  /** Music-scope tracks stay decoded only while recent (current plus the last two). */
  private noteMusic(e: SoundEntry): void {
    if (e.scope !== 'music') return;
    this.recentMusic = [e.id, ...this.recentMusic.filter((id) => id !== e.id)];
    for (const id of this.recentMusic.splice(3)) {
      const old = this.bank.resolve(id);
      if (old && id !== this.director.currentTrack()) this.unloadEntry(old);
    }
  }

  fadeTrack(h: TrackHandle, when: number, dur: number, toDb: number, curve: 'linear' | 'equal' = 'linear'): void {
    const t = this.tracks.get(h);
    if (!t || !this.ctx) return;
    ramp(t.gain.gain, toDb <= -59 ? 0 : dbToGain(toDb), Math.max(this.ctx.currentTime, when), dur, curve);
  }

  stopTrack(h: TrackHandle, when: number): void {
    const t = this.tracks.get(h);
    if (!t || !this.ctx) return;
    this.tracks.delete(h);
    try {
      t.src.stop(Math.max(this.ctx.currentTime, when));
    } catch {
      /* already stopped */
    }
  }

  playStinger(id: string, when?: number): number {
    const e = this.bank.resolve(id);
    this.record(id, e);
    if (!e || this.locked || !this.ctx) return 0;
    const buf = this.pickBuffer(e);
    if (!buf) return 0;
    const pool: Pool = e.bus === 'music' ? 'stinger' : this.poolOf(e);
    if (!this.makeRoom(e, pool, e.priority ?? 90, false)) return 0;
    this.startVoice(e, buf, pool, { rate: 1, gainDb: e.gainDb ?? 0, pan: null, when });
    this.duckFor(e, buf);
    return buf.duration;
  }

  setDuck(db: number, sec: number): void {
    if (!this.ctx) return;
    ramp(this.musicDuck?.gain, dbToGain(db), this.ctx.currentTime, sec);
  }

  setFilter(hz: number | null, glide: number): void {
    if (!this.ctx || !this.musicFilter) return;
    approach(this.musicFilter.frequency, hz ?? 20000, this.ctx.currentTime, Math.max(0.01, glide / 3));
  }

  setAmbienceDb(db: number, glide: number): void {
    this.ambienceModDb = db;
    if (!this.ctx) return;
    approach(this.ambienceBus?.gain, this.busLevel('ambience'), this.ctx.currentTime, Math.max(0.01, glide / 3));
  }

  setHeartbeat(on: boolean, rate: number): void {
    this.heartbeatWanted = { on, rate };
    if (!on) this.stopLoop('__heartbeat', AUDIO_CONFIG.lowHealthReleaseSec);
    else this.tickHeartbeat();
  }

  private tickHeartbeat(): void {
    const w = this.heartbeatWanted;
    if (!w.on) return;
    const live = this.loops.get('__heartbeat');
    if (live && !live.voice.ended) {
      live.handle.setRate(w.rate);
      return;
    }
    const id = this.director.ids.heartbeat.find((h) => this.bank.resolve(h)) ?? this.director.ids.heartbeat[0] ?? '';
    if (!id) return;
    this.loop('__heartbeat', id, { gainDb: AUDIO_CONFIG.heartbeatDb, rate: w.rate, fadeIn: 0.3 });
  }

  // ------------------------------------------------------------ ambience

  private setBed(id: string | null, opts?: BedOptions): void {
    const fade = opts?.fade ?? 1.0;
    if (!id) {
      if (this.bed?.handle) this.bed.handle.stop(fade);
      this.bed = null;
      return;
    }
    if (this.bed && this.bed.id === id) {
      this.bed.gainDb = opts?.gainDb ?? 0;
      this.bed.lowpassHz = opts?.lowpassHz ?? null;
      const h = this.bed.handle;
      if (h?.active) {
        h.setGain(this.bed.gainDb, 0.5);
        h.setLowpass(this.bed.lowpassHz ?? 20000);
      }
      return;
    }
    if (this.bed?.handle?.active) this.oldBeds.push(this.bed.handle);
    this.bed = { id, gainDb: opts?.gainDb ?? 0, lowpassHz: opts?.lowpassHz ?? null, fade, handle: null, key: `__bed${++this.bedCounter}` };
    this.tickAmbience();
  }

  private emitter(key: string, id: string, at: Vec2Like, radius = 320, inner = 120): LoopHandle {
    const known = this.emitters.get(key);
    if (known && known.id === id) {
      known.x = at.x;
      known.y = at.y;
      known.radius = radius;
      known.inner = inner;
      return known.handle;
    }
    known?.handle.stop();
    const em: Emitter = { key, id, x: at.x, y: at.y, radius, inner, rate: 1, gainDb: 0, lowpassHz: null, live: null, handle: NOOP_LOOP };
    em.handle = {
      setRate: (r, glide) => {
        em.rate = r;
        em.live?.setRate(r, glide);
      },
      setGain: (db) => {
        em.gainDb = db;
      },
      setX: (x) => {
        em.x = x;
      },
      setLowpass: (hz) => {
        em.lowpassHz = hz;
        em.live?.setLowpass(hz);
      },
      stop: (fade = 0.3) => {
        em.live?.stop(fade);
        em.live = null;
        if (this.emitters.get(key) === em) this.emitters.delete(key);
      },
      get active() {
        return true;
      },
    };
    this.emitters.set(key, em);
    return em.handle;
  }

  private sweeteners(ids: string[], minSec: number, maxSec: number): void {
    if (!ids.length) {
      this.sweet = null;
      return;
    }
    const lo = Math.max(0.5, Math.min(minSec, maxSec));
    const hi = Math.max(lo, maxSec);
    this.sweet = { ids: [...ids], min: lo, max: hi, nextAt: this.now() + lo + this.rand() * (hi - lo) };
  }

  private clearAmbience(fade = 0.8): void {
    this.bed?.handle?.stop(fade);
    this.bed = null;
    for (const h of this.oldBeds) h.stop(fade);
    this.oldBeds = [];
    for (const em of [...this.emitters.values()]) em.handle.stop(fade);
    this.emitters.clear();
    this.sweet = null;
  }

  private tickAmbience(): void {
    if (!this.ctx || this.locked) return;
    const bed = this.bed;
    if (bed && !bed.handle?.active) {
      const h = this.loop(bed.key, bed.id, { gainDb: bed.gainDb, fadeIn: this.oldBeds.length ? bed.fade : 0.5, ...(bed.lowpassHz ? { lowpassHz: bed.lowpassHz } : {}) });
      if (h.active) {
        bed.handle = h;
        for (const old of this.oldBeds) old.stop(bed.fade);
        this.oldBeds = [];
      }
    }
    if (this.emitters.size) this.tickEmitters();
    const s = this.sweet;
    if (s && !this.ducked) {
      const now = this.now();
      if (now >= s.nextAt) {
        const id = s.ids[Math.min(s.ids.length - 1, Math.floor(this.rand() * s.ids.length))]!;
        this.play(id, { pan: (this.rand() * 2 - 1) * 0.4 });
        s.nextAt = now + s.min + this.rand() * (s.max - s.min);
      }
    }
  }

  private tickEmitters(): void {
    const view = this.currentView();
    const list = [...this.emitters.values()];
    if (!view) {
      for (const em of list) {
        em.live?.stop(0.3);
        em.live = null;
      }
      return;
    }
    const dist = (em: Emitter) => Math.hypot(em.x - view.cx, em.y - view.cy);
    const near = list
      .map((em) => ({ em, d: dist(em) }))
      .filter(({ em, d }) => d < em.radius || (em.live?.active && d < em.radius + 64))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    const keep = new Set(near.map((n) => n.em));
    for (const em of list) {
      if (!keep.has(em) && em.live) {
        em.live.stop(0.3);
        em.live = null;
      }
    }
    for (const { em, d } of near) {
      const g = emitterGain(d, em.radius, em.inner);
      const db = (g <= 0.001 ? -60 : 20 * Math.log10(g)) + em.gainDb;
      if (!em.live?.active) {
        if (g <= 0.001) continue;
        const h = this.loop(`__em:${em.key}`, em.id, { gainDb: db, rate: em.rate, x: em.x, fadeIn: 0.3, ...(em.lowpassHz ? { lowpassHz: em.lowpassHz } : {}) });
        em.live = h.active ? h : null;
      } else {
        em.live.setGain(db, 0.1);
        em.live.setX(em.x);
      }
    }
  }

  /** Director state and log for the playtest (window.hpos.audio). */
  debugState(): { state: string; track: string; log: readonly string[]; format: AudioFormat; voices: number; loops: string[] } {
    return {
      state: this.director.state,
      track: this.director.currentTrack(),
      log: this.director.log,
      format: this.format,
      voices: this.voices.length,
      loops: [...this.loops.keys()],
    };
  }
}

export const Audio = new AudioManager();
