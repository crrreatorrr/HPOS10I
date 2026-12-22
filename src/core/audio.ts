// Audio for every system (docs/audio/SOUND_ARCHITECTURE.md). Web Audio with decoded buffers:
// effects start with no latency and the same sound twice in one frame plays once.
//
//   Audio.play('sfx_player_jump', { x, y })  a manifest id (or a legacy name such as 'jump')
//   Audio.loop('wind', 'sfx_player_wind_loop').setRate(1.2)   handle.setPos(x, y) each tick
//   Audio.playMusic('z1')                     the music director picks, crossfades and quantises
//   Audio.director.bossPhase(2)               boss music, death, low health, goal
//   Audio.ambience.setBed('amb_z1_hills')     beds, positional emitters, sweeteners
//
// The sound bank is audio/sound_manifest.json (src/core/audio_manifest.ts). Every one of the 37
// old names (SFX_NAMES, MUSIC_NAMES) still works: it maps to the entry that names it as `legacy`,
// and the old file is the fallback when the new one is missing or fails. Unknown ids are silent.
//
// Graph (createGain order matters to the tests: sfx, music first):
//   voices → [lowpass] → gain → [StereoPanner] → sfx (#1) ← loops (#6), npc (#8: non-player
//   effects, dipped by the final blow); stingers → music (#2) ← musicFilter ← musicDuck (#7) ← tracks
//   sfx, music, ambience (#4), ui (#5) → master (#3) → limiter → destination (nothing else reaches it)
// Optional nodes (compressor, biquad, stereo panner) are made only where the context has them.
// Pan is a StereoPanner from screen x; distance (x and y from the camera centre) is a gain and a
// lowpass (src/core/audio_spatial.ts explains why not an HRTF PannerNode).
//
// The AudioContext does not exist until the first key press, click, tap or gamepad press creates
// it inside a try/catch (AUDIO_SPEC §9): a context that throws leaves the game silent, and nothing
// is fetched before that gesture. The gestures stay wired and resume the context whenever it is
// not running (iOS 'interrupted' included); tick() retries an interrupted context too. A gamepad
// press while locked tries to unlock and raises the "click or press a key for sound" hint.
// Missing or undecodable files are silent (a network failure is retried once), so gameplay never
// waits on audio, and every public method catches its own errors. Every file ships as Ogg and as
// AAC (.m4a): Safari and every iOS browser cannot decode Ogg with Web Audio, so the format is
// picked once with canPlayType (Vorbis and Opus both required for Ogg), and a file that fails to
// decode is retried in the other format. The boot and gesture scopes load at the gesture; zone,
// level and boss scopes load with their stage and unload after it. A hidden tab fades the master
// out, then suspends the context; the tab coming back resumes it and fades back in.

import { Signal } from '../runtime/signal';
import {
  AUDIO_CONFIG,
  BUS_DB,
  DUCK,
  ENTRY_DEFAULTS,
  HIDDEN,
  LIMITER,
  LOAD_CONCURRENCY,
  RECOVERY,
  SPATIAL,
  VOICE_CAPS,
  VOICES,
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
import { newPlacement, placeSound, type AudioView, type Placement } from './audio_spatial';
import { chooseVictim, emitterGain, jitter, pickVariant, type Jitter, type Rng } from './audio_voices';
import { MusicDirector, trackTiming, type MusicBackend, type MusicTransition, type TrackHandle, type TrackInfo } from './music_director';

export type { MusicState, StageContext } from './music_director';
export type { AudioView } from './audio_spatial';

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
  /** World y: with x, distance rolloff from the listener (the camera centre). Ignored without x. */
  y?: number;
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
  /** World y (with x): distance rolloff from the camera centre. */
  y?: number;
  /** Fade-in (s). */
  fadeIn?: number;
  lowpassHz?: number;
}

/** A sustained sound. A no-op handle (active false) when there is no context, it is locked or the sound is missing. */
export interface LoopHandle {
  setRate(r: number, glide?: number): void;
  setGain(db: number, glide?: number): void;
  /** Follows the emitter: world x (pan, off-screen fade) and optional world y (distance rolloff). */
  setPos(x: number, y?: number): void;
  /** Same as setPos(x): keeps the last y. */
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
  setPos() {},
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

const POOL_CAP: Record<Pool, number> = {
  sfx: VOICE_CAPS.sfx,
  loops: VOICE_CAPS.sfxLoops,
  ui: VOICE_CAPS.ui,
  ambience: VOICE_CAPS.ambience,
  stinger: VOICE_CAPS.stingers,
};

/** Loops start at this priority for room-making (they never steal and are never stolen). */
const LOOP_PRIORITY = 100;
/** Default glides (s) of the loop handle setters. */
const LOOP_RATE_GLIDE = 0.08;
const LOOP_GAIN_GLIDE = 0.08;
const LOOP_STOP_FADE = 0.06;
const LOOP_FADE_IN = 0.03;
/** Changes smaller than these are not re-sent to Web Audio (a loop's setters run every frame). */
const EPS_DB = 0.05;
const EPS_PAN = 0.002;
const EPS_RATE = 0.0005;
const EPS_HZ = 1;
/** A lowpass at or above this is open (no filter node for it). */
const OPEN_HZ = 20000;
/** Ambience: emitters heard at once, the distance past the radius a playing one keeps, its fades. */
const MAX_EMITTERS = 4;
const EMITTER_HYSTERESIS = 64;
const EMITTER_FADE_IN = 0.3;
const EMITTER_FADE_OUT = 0.3;
const EMITTER_GAIN_GLIDE = 0.1;
/** Sweeteners pan up to ±this, never closer together than SWEETENER_MIN_SEC. */
const SWEETENER_PAN = 0.4;
const SWEETENER_MIN_SEC = 0.5;
/** Ambience bed: fade-in when nothing plays yet, default crossfade on a change, default clear fade. */
const BED_FIRST_FADE_IN = 0.5;
const BED_FADE = 1.0;
const AMBIENCE_CLEAR_FADE = 0.8;
const HEARTBEAT_KEY = '__heartbeat';
/** Gestures that unlock (and later resume) the context (AUDIO_SPEC §9; mousedown for browsers without pointer events). */
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'click', 'mousedown'] as const;
const HEARTBEAT_FADE_IN = 0.3;
/** A stopped track whose `ended` has not come this long after its stop time is dropped (s). */
const TRACK_STOP_GRACE_SEC = 1;
/** User volume changes glide this long (setTargetAtTime τ). */
const VOLUME_TAU = 0.03;

function isRunning(ctx: AudioContext): boolean {
  const s = ctx.state as string | undefined;
  return s === 'running' || s === undefined;
}

const finiteOr = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

function disconnect(n: AudioNode | null | undefined): void {
  if (!n) return;
  try {
    n.disconnect();
  } catch {
    /* not connected */
  }
}

/** decodeAudioData with the promise form where there is one, the callback form otherwise (old Safari). */
function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let p: Promise<AudioBuffer> | undefined;
    try {
      p = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
    } catch (err) {
      reject(err);
      return;
    }
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Options of one voice start; the manager keeps one and fills it per start (no allocation). */
interface VoiceOpts {
  rate: number;
  gainDb: number;
  pan: number | null;
  when: number;
  loop: boolean;
  fadeIn: number;
  lowpassHz: number | null;
  reserved: boolean;
}

/** One playing source: src → [lowpass] → gain → [StereoPanner] → bus. Disconnects when it ends. */
class Voice {
  ended = false;
  constructor(
    private readonly owner: AudioManager,
    readonly id: string,
    readonly pool: Pool,
    readonly src: AudioBufferSourceNode,
    readonly gain: GainNode,
    readonly panner: StereoPannerNode | null,
    public filter: BiquadFilterNode | null,
    readonly priority: number,
    readonly started: number,
    readonly reserved: boolean,
  ) {}

  /** The source's `ended` event (the voice is its own listener object: no closure per voice). */
  handleEvent(): void {
    this.owner.voiceEnded(this);
  }
}

/** A live loop: the handle `Audio.loop` returns. Every setter is guarded and skips no-op updates. */
class LiveLoop implements LoopHandle {
  x: number | undefined;
  y: number | undefined;
  private userLowpassHz: number | null;
  private spatialLowpassHz: number | null = null;
  private lastDb: number;
  private lastPan: number;
  private lastRate: number;
  private lastHz: number;
  /** Context time its fade-in ends: position updates before then glide no faster than the fade. */
  private fadeUntil: number;

  constructor(
    private readonly owner: AudioManager,
    readonly key: string,
    readonly entry: SoundEntry,
    readonly voice: Voice,
    public gainDb: number,
    start: { x: number | undefined; y: number | undefined; db: number; pan: number | null; rate: number; lowpassHz: number | null; userLowpassHz: number | null; fadeUntil: number },
  ) {
    this.x = start.x;
    this.y = start.y;
    this.lastDb = start.db;
    this.lastPan = start.pan ?? 0;
    this.lastRate = start.rate;
    this.userLowpassHz = start.userLowpassHz;
    this.spatialLowpassHz = start.lowpassHz;
    this.lastHz = start.lowpassHz ?? start.userLowpassHz ?? OPEN_HZ;
    this.fadeUntil = start.fadeUntil;
  }

  get active(): boolean {
    return !this.voice.ended;
  }

  setRate(r: number, glide = LOOP_RATE_GLIDE): void {
    try {
      if (this.voice.ended || !(r > 0) || !Number.isFinite(r) || Math.abs(r - this.lastRate) < EPS_RATE) return;
      this.lastRate = r;
      if (this.voice.src.playbackRate) ramp(this.voice.src.playbackRate, r, this.owner.now(), glide);
    } catch (err) {
      this.owner.fault('loop.setRate', err);
    }
  }

  setGain(db: number, glide = LOOP_GAIN_GLIDE): void {
    try {
      if (!Number.isFinite(db)) return;
      this.gainDb = db;
      this.apply(glide);
    } catch (err) {
      this.owner.fault('loop.setGain', err);
    }
  }

  setPos(x: number, y?: number): void {
    try {
      if (!Number.isFinite(x)) return;
      this.x = x;
      if (y !== undefined && Number.isFinite(y)) this.y = y;
      this.apply(SPATIAL.followGlideSec);
    } catch (err) {
      this.owner.fault('loop.setPos', err);
    }
  }

  setX(x: number): void {
    this.setPos(x);
  }

  setLowpass(hz: number): void {
    try {
      if (!Number.isFinite(hz)) return;
      this.userLowpassHz = hz >= OPEN_HZ ? null : hz;
      this.applyLowpass(LOOP_GAIN_GLIDE);
    } catch (err) {
      this.owner.fault('loop.setLowpass', err);
    }
  }

  stop(fade = LOOP_STOP_FADE): void {
    try {
      this.owner.stopLoopRecord(this, fade);
    } catch (err) {
      this.owner.fault('loop.stop', err);
    }
  }

  /** Re-places the loop (gain, pan, distance lowpass) and sends what changed. */
  private apply(glide: number): void {
    const v = this.voice;
    if (v.ended) return;
    const pl = this.owner.loopPlacement(this.entry, this.x, this.y);
    const db = (this.entry.gainDb ?? 0) + this.gainDb + pl.db;
    const now = this.owner.now();
    const g = now < this.fadeUntil ? Math.max(glide, this.fadeUntil - now) : glide;
    if (Math.abs(db - this.lastDb) >= EPS_DB) {
      this.lastDb = db;
      ramp(v.gain.gain, dbToGain(db), now, g);
    }
    if (v.panner && pl.pan !== null && Math.abs(pl.pan - this.lastPan) >= EPS_PAN) {
      this.lastPan = pl.pan;
      ramp(v.panner.pan, pl.pan, now, g);
    }
    this.spatialLowpassHz = pl.lowpassHz;
    this.applyLowpass(g);
  }

  private applyLowpass(glide: number): void {
    if (this.voice.ended) return;
    const u = this.userLowpassHz ?? OPEN_HZ;
    const s = this.spatialLowpassHz ?? OPEN_HZ;
    const hz = u < s ? u : s;
    if (Math.abs(hz - this.lastHz) < EPS_HZ) return;
    this.lastHz = hz;
    // Open with no filter yet: nothing to do; otherwise insert or glide the filter.
    if (hz >= OPEN_HZ && !this.voice.filter) return;
    this.owner.setVoiceLowpass(this.voice, hz, glide);
  }
}

/** A positional ambience loop (§2.11): registered once, started and stopped by distance each tick. */
class Emitter implements LoopHandle {
  readonly loopKey: string;
  rate = 1;
  gainDb = 0;
  lowpassHz: number | null = null;
  live: LoopHandle | null = null;
  /** Distance to the view centre this tick (px). */
  dist = 0;

  constructor(
    private readonly owner: AudioManager,
    readonly key: string,
    readonly id: string,
    public x: number,
    public y: number,
    public radius: number,
    public inner: number,
  ) {
    this.loopKey = `__em:${key}`;
  }

  get active(): boolean {
    return true;
  }

  setRate(r: number, glide?: number): void {
    if (!(r > 0) || !Number.isFinite(r)) return;
    this.rate = r;
    this.live?.setRate(r, glide);
  }

  setGain(db: number): void {
    if (Number.isFinite(db)) this.gainDb = db;
  }

  setPos(x: number, y?: number): void {
    if (Number.isFinite(x)) this.x = x;
    if (y !== undefined && Number.isFinite(y)) this.y = y;
  }

  setX(x: number): void {
    this.setPos(x);
  }

  setLowpass(hz: number): void {
    if (!Number.isFinite(hz)) return;
    this.lowpassHz = hz;
    this.live?.setLowpass(hz);
  }

  stop(fade = EMITTER_FADE_OUT): void {
    try {
      this.owner.removeEmitter(this, fade);
    } catch (err) {
      this.owner.fault('emitter.stop', err);
    }
  }
}

const byDist = (a: Emitter, b: Emitter): number => a.dist - b.dist;

/**
 * Keyed ducks on one gain (AUDIO_SPEC §9): each key holds a level until its hold ends; the deepest
 * active one wins (never multiplied). Attack with the new deepest key's attack, release with the
 * release of the key that ended. update() runs every tick and allocates nothing.
 */
export class BusDuck {
  private readonly keys: string[] = [];
  private readonly dbs: number[] = [];
  private readonly until: number[] = [];
  private readonly attacks: number[] = [];
  private readonly releases: number[] = [];
  private levelDb = 0;
  private lastRelease = 0;

  constructor(private readonly param: AudioParam) {}

  /** The level now (dB ≤ 0). */
  get db(): number {
    return this.levelDb;
  }

  /** Starts (or renews) the duck `key`: db reached over attackSec, held holdSec, released over releaseSec. */
  set(key: string, db: number, attackSec: number, holdSec: number, releaseSec: number, now: number): void {
    let i = this.keys.indexOf(key);
    if (i < 0) {
      i = this.keys.length;
      this.keys.push(key);
      this.dbs.push(0);
      this.until.push(0);
      this.attacks.push(0);
      this.releases.push(0);
    }
    this.dbs[i] = Math.min(0, db);
    this.until[i] = now + Math.max(0, attackSec) + Math.max(0, holdSec);
    this.attacks[i] = attackSec;
    this.releases[i] = releaseSec;
    this.update(now);
  }

  update(now: number): void {
    if (!this.keys.length && this.levelDb === 0) return;
    let deepest = 0;
    let attack = 0;
    for (let i = 0; i < this.keys.length; ) {
      if (this.until[i]! <= now) {
        this.lastRelease = this.releases[i]!;
        const n = this.keys.length - 1;
        this.keys[i] = this.keys[n]!;
        this.dbs[i] = this.dbs[n]!;
        this.until[i] = this.until[n]!;
        this.attacks[i] = this.attacks[n]!;
        this.releases[i] = this.releases[n]!;
        this.keys.length = this.dbs.length = this.until.length = this.attacks.length = this.releases.length = n;
        continue;
      }
      if (this.dbs[i]! < deepest) {
        deepest = this.dbs[i]!;
        attack = this.attacks[i]!;
      }
      i++;
    }
    if (deepest === this.levelDb) return;
    const sec = deepest < this.levelDb ? attack : this.lastRelease;
    this.levelDb = deepest;
    ramp(this.param, dbToGain(deepest), now, sec);
  }
}

/** One `window.__audioLog` entry under ?audiolog=1 (AUDIO_SPEC §9): director states and context states. */
export interface AudioLogEntry {
  t: number;
  from: string;
  to: string;
  reason: string;
}

const AUDIO_LOG_MAX = 500;

// ---------------------------------------------------------------- the manager

/**
 * Every public method catches its own errors (fault() warns once per site): audio never throws
 * into the game loop. Nothing here is awaited by the game, and the game never reads audio time:
 * the director schedules on the AudioContext clock on its own.
 */
class AudioManager implements MusicBackend {
  readonly unlockHintChanged = new Signal<[boolean]>();
  /** Sounds requested this session (tests read it; the game never does). */
  readonly history: string[] = [];
  /** The music director: states, boss phases and mix modifiers. */
  readonly director: MusicDirector;
  readonly ambience: AmbienceApi;
  readonly bank = new SoundBank(bundledManifest());

  private ctx: AudioContext | null = null;
  private target: Window | null = null;
  private doc: Document | null = null;
  /** Creating the context threw: the game runs silent for the session. */
  private contextFailed = false;
  /** The tab is hidden: the master is faded out (and the context suspended). */
  private hiddenFade = false;
  /** The director's music lowpass (null = open); the pause lowpass is combined with it. */
  private directorFilterHz: number | null = null;
  /** Non-player effects (sfx pool, group ≠ player) and its keyed duck (the final blow). */
  private npcBus: GainNode | null = null;
  private npcDuck: BusDuck | null = null;
  private audioLog: AudioLogEntry[] | null = null;
  private lastCtxState = 'none';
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
  /** When a stem's download last failed on the network or the server (Date.now()); never a 404 or a bad file. */
  private stemFailedAt = new Map<StemKey, number>();
  private queue: SoundEntry[] = [];
  private inFlight = 0;

  private voices: Voice[] = [];
  private voiceCounter = 0;
  private lastStarted = new Map<string, number>();
  /** Context time each id last started (the minGapMs repeat gap). */
  private lastStartAt = new Map<string, number>();
  private lastVariant = new Map<string, number>();
  private loops = new Map<string, LiveLoop>();
  /** Playing tracks; a stopped one stays (stopAt set) until its source ends, so a fade can still reach it. */
  private tracks = new Map<TrackHandle, { id: string; src: AudioBufferSourceNode; gain: GainNode; started: number; stopAt: number }>();
  private trackCounter = 0;
  private recentMusic: string[] = [];
  private warned = new Set<string>();
  private faulted = new Set<string>();

  private frame = 0;
  private locked = true;
  private gamepadWhileLocked = false;
  private lastHintFrame = -HINT_REPEAT_FRAMES;
  private lastPadResumeFrame = -RECOVERY.padResumeEveryFrames;
  private padResumeTries = 0;
  private lastResumeFrame = 0;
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
  /** The view read once per frame (setView and tick clear it). */
  private viewCache: AudioView | null = null;
  private viewFrame = -1;
  private rand: Rng = Math.random;

  // Scratch objects reused by every play, loop start and tick (no allocation in the hot paths).
  private readonly vo: VoiceOpts = { rate: 1, gainDb: 0, pan: null, when: 0, loop: false, fadeIn: 0, lowpassHz: null, reserved: false };
  private readonly place: Placement = newPlacement();
  private readonly loopPlace: Placement = newPlacement();
  private readonly jit: Jitter = { rate: 1, gainDb: 0 };
  private readonly scratchVoices: Voice[] = [];
  private readonly victims: Voice[] = [];
  private readonly loopOpts: LoopOptions = {};
  private readonly loopStart = { x: undefined as number | undefined, y: undefined as number | undefined, db: 0, pan: null as number | null, rate: 1, lowpassHz: null as number | null, userLowpassHz: null as number | null, fadeUntil: 0 };

  // ambience state
  private bed: { id: string; gainDb: number; lowpassHz: number | null; fade: number; handle: LoopHandle | null; key: string } | null = null;
  private oldBeds: LoopHandle[] = [];
  private emitters = new Map<string, Emitter>();
  /** The emitters in a plain array (iterated every tick without an iterator object). */
  private emitterList: Emitter[] = [];
  private nearEmitters: Emitter[] = [];
  private sweet: { ids: string[]; min: number; max: number; nextAt: number } | null = null;
  private bedCounter = 0;

  constructor() {
    this.director = new MusicDirector(this);
    this.director.onTransition = this.onMusicTransition;
    this.ambience = {
      setBed: (id, opts) => {
        try {
          this.setBed(id, opts);
        } catch (err) {
          this.fault('ambience.setBed', err);
        }
      },
      emitter: (key, id, at, radius, inner) => {
        try {
          return this.emitter(key, id, at, radius, inner);
        } catch (err) {
          this.fault('ambience.emitter', err);
          return NOOP_LOOP;
        }
      },
      sweeteners: (ids, minSec, maxSec) => {
        try {
          this.sweeteners(ids, minSec, maxSec);
        } catch (err) {
          this.fault('ambience.sweeteners', err);
        }
      },
      clear: (fade) => {
        try {
          this.clearAmbience(fade);
        } catch (err) {
          this.fault('ambience.clear', err);
        }
      },
    };
  }

  /** Warns once per site that audio failed there; the game carries on. */
  fault(site: string, err: unknown): void {
    if (this.faulted.has(site)) return;
    this.faulted.add(site);
    try {
      console.warn(`[Audio] ${site} failed; the game carries on without it.`, err);
    } catch {
      /* no console */
    }
  }

  /**
   * Wires the unlock gestures and the hidden-tab handling (browser only). The AudioContext is not
   * created here: the first key press, click, tap or gamepad press creates it (unlock()), inside a
   * try/catch, so a refused context leaves the game silent and nothing is fetched before then.
   */
  attach(target: Window): void {
    try {
      if (this.target) return;
      this.target = target;
      const doc = (target as unknown as { document?: Document }).document ?? null;
      this.doc = doc;
      this.format = pickAudioFormat(doc ? (doc.createElement('audio') as { canPlayType(type: string): string }) : null);
      // Never removed: a later gesture resumes a context the system interrupted.
      for (const type of GESTURES) target.addEventListener(type, this.onGesture, { capture: true, passive: true });
      doc?.addEventListener?.('visibilitychange', this.onVisibilityChange);
      target.addEventListener('gamepadconnected', this.onPadConnected);
      target.addEventListener('online', this.onOnline);
      const search = (target as unknown as { location?: { search?: string } }).location?.search ?? '';
      if (/[?&]audiolog=1(&|$)/.test(search)) {
        this.audioLog = [];
        (target as unknown as { __audioLog?: AudioLogEntry[] }).__audioLog = this.audioLog;
      }
    } catch (err) {
      this.fault('attach', err);
    }
  }

  /**
   * The first gesture (attach wires keys, pointer, touch and click; tick() a gamepad press):
   * creates the context if there is none yet, and resumes it whenever it is not running (locked,
   * suspended or iOS 'interrupted'). Safe to call any time; never throws.
   */
  unlock(): void {
    try {
      if (!this.ensureContext()) return;
      const ctx = this.ctx!;
      if (!this.locked && isRunning(ctx)) return;
      this.tryResume();
      if (isRunning(ctx)) this.setLocked(false);
    } catch (err) {
      this.fault('unlock', err);
    }
  }

  /** The context, created on first use inside try/catch; false (silent for good) when that fails. */
  private ensureContext(): boolean {
    if (this.ctx) return true;
    if (this.contextFailed || !this.target) return false;
    const w = this.target as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      this.contextFailed = true;
      return false;
    }
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
      this.buildGraph(ctx);
    } catch (err) {
      this.contextFailed = true;
      this.fault('AudioContext', err);
      return false;
    }
    this.ctx = ctx;
    this.locked = !isRunning(ctx);
    this.logAudio('none', String(ctx.state), 'context created');
    if (hasFn(ctx, 'addEventListener')) ctx.addEventListener('statechange', this.onStateChange);
    // A gesture made it: the menu and gameplay effects load now (the context decodes while suspended).
    this.preloadAllSfx();
    if (!this.locked) this.afterUnlock();
    return true;
  }

  /** Pushes an entry to window.__audioLog under ?audiolog=1. */
  private logAudio(from: string, to: string, reason: string): void {
    const log = this.audioLog;
    if (!log) return;
    log.push({ t: this.now(), from, to, reason });
    if (log.length > AUDIO_LOG_MAX) log.splice(0, AUDIO_LOG_MAX / 2);
  }

  /** Every director state change: the audio log, and the final blow's effects dip. */
  private readonly onMusicTransition = (e: MusicTransition): void => {
    try {
      if (this.audioLog) this.logAudio(e.from, e.to, e.reason);
      if (e.to === 'final_blow' && this.npcDuck && this.ctx) {
        const f = DUCK.finalBlow;
        this.npcDuck.set('finalBlow', f.sfxDb, f.attackSec, f.holdSec, f.releaseSec, this.ctx.currentTime);
      }
    } catch (err) {
      this.fault('transition', err);
    }
  };

  private buildGraph(ctx: AudioContext): void {
    // Creation order is part of the contract (tests read gains[0] and gains[1]).
    const sfx = ctx.createGain();
    const music = ctx.createGain();
    const master = ctx.createGain();
    const ambience = ctx.createGain();
    const ui = ctx.createGain();
    const loops = ctx.createGain();
    const duck = ctx.createGain();
    const npc = ctx.createGain();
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
    npc.gain.value = 1;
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
    npc.connect(sfx);
    this.npcBus = npc;
    this.npcDuck = new BusDuck(npc.gain);
    if (this.canFilter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = OPEN_HZ;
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
        return this.hiddenFade ? 0 : v.master * v.master;
      case 'sfx':
        return this.muted ? 0 : dbToGain(BUS_DB.sfx) * v.sfx * v.sfx;
      case 'ui':
        return this.muted ? 0 : dbToGain(BUS_DB.ui) * v.sfx * v.sfx;
      case 'music':
        return this.muted ? 0 : dbToGain(BUS_DB.music + (this.ducked ? DUCK.pause.musicDb : 0)) * v.music * v.music;
      case 'ambience':
        return this.muted ? 0 : dbToGain(BUS_DB.ambience + this.ambienceModDb + (this.ducked ? DUCK.pause.ambienceDb : 0)) * v.sfx * v.sfx;
    }
  }

  // ------------------------------------------------------------ context state (unlock, hidden tab, interruptions)

  /** A key, click or tap: creates or unlocks the context, or resumes one the system interrupted. */
  private readonly onGesture = (): void => {
    this.unlock();
  };

  private readonly onPadConnected = (): void => {
    try {
      if (this.locked) this.gamepadUsedWhileLocked();
    } catch (err) {
      this.fault('gamepad', err);
    }
  };

  /** The network is back: what failed to download is fetched again now, and music that never started starts. */
  private readonly onOnline = (): void => {
    try {
      if (!this.ctx || !this.stemFailedAt.size) return;
      for (const stem of this.stemFailedAt.keys()) this.stemFailedAt.set(stem, -Infinity);
      this.preloadAllSfx();
      if (this.locked) return;
      for (const e of this.stageEntries()) this.enqueue(e);
      // Boss music follows the fight: the director asks for it again itself.
      if (this.currentMusic && this.currentMusic !== 'boss' && this.director.currentTrack() === '') this.playMusic(this.currentMusic);
    } catch (err) {
      this.fault('online', err);
    }
  };

  private readonly onVisibilityChange = (): void => {
    try {
      this.onVisibility(this.doc?.visibilityState === 'hidden');
    } catch (err) {
      this.fault('visibility', err);
    }
  };

  /**
   * The context changed state. Running unlocks; 'interrupted' (iOS: a call, Siri, another app's
   * audio) or a suspend we did not ask for is resumed now and retried from tick() and at the next
   * gesture or tab return.
   */
  private readonly onStateChange = (): void => {
    try {
      const ctx = this.ctx;
      if (!ctx) return;
      const to = String(ctx.state);
      this.logAudio(this.lastCtxState, to, 'statechange');
      this.lastCtxState = to;
      if (isRunning(ctx)) {
        if (this.locked) this.setLocked(false);
        return;
      }
      if (this.wantsResume(ctx)) this.tryResume();
    } catch (err) {
      this.fault('statechange', err);
    }
  };

  private readonly onResumed = (): void => {
    try {
      if (this.ctx && isRunning(this.ctx)) this.setLocked(false);
    } catch (err) {
      this.fault('resume', err);
    }
  };

  private readonly onResumeRefused = (): void => {
    /* still locked or interrupted: the next gesture, tab return or retry tries again */
  };

  /** Unlocked, not suspended by us for a hidden tab, visible, and not running (nor closed). */
  private wantsResume(ctx: AudioContext): boolean {
    const s = ctx.state as string;
    return !this.locked && !this.hiddenFade && s !== 'closed' && !isRunning(ctx) && this.doc?.visibilityState !== 'hidden';
  }

  /** ctx.resume(), never throwing and never awaited. */
  private tryResume(): void {
    const ctx = this.ctx;
    if (!ctx || !hasFn(ctx, 'resume')) return;
    let p: unknown;
    try {
      p = ctx.resume();
    } catch {
      return;
    }
    if (p && typeof (p as Promise<void>).then === 'function') (p as Promise<void>).then(this.onResumed, this.onResumeRefused);
  }

  /**
   * Tab hidden (§9): the master fades out over HIDDEN.fadeOutSec, then the context suspends. Tab
   * back: resume whenever the context is not running (ours, or interrupted meanwhile), and the
   * master fades back in over HIDDEN.fadeInSec.
   */
  private onVisibility(hidden: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (hidden) {
      if (this.hiddenFade) return;
      this.hiddenFade = true;
      this.logAudio('visible', 'hidden', 'visibilitychange');
      ramp(this.masterBus?.gain, 0, ctx.currentTime, HIDDEN.fadeOutSec);
      if (!isRunning(ctx) || this.locked) return;
      this.suspendedWhileHidden = true;
      setTimeout(this.suspendHidden, HIDDEN.fadeOutSec * 1000 + 5);
      return;
    }
    if (!this.hiddenFade) return;
    this.hiddenFade = false;
    this.suspendedWhileHidden = false;
    this.logAudio('hidden', 'visible', 'visibilitychange');
    if (!isRunning(ctx) && String(ctx.state) !== 'closed') this.tryResume();
    ramp(this.masterBus?.gain, this.busLevel('master'), ctx.currentTime, HIDDEN.fadeInSec);
  }

  /** After the hidden fade: suspend, if the tab is still hidden. */
  private readonly suspendHidden = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.hiddenFade || !this.suspendedWhileHidden || !hasFn(ctx, 'suspend')) return;
    try {
      const p = ctx.suspend() as Promise<void> | undefined;
      if (p && typeof p.then === 'function') p.then(undefined, this.onResumeRefused);
    } catch {
      /* stays running, silent: the master is at 0 */
    }
  };

  /** Unlocked and the context is running: one-shots and new loops may start. */
  private live(): boolean {
    return !!this.ctx && !this.locked && isRunning(this.ctx);
  }

  /** Loads the boot and gesture scopes (the first play never waits). */
  preloadAllSfx(): void {
    try {
      if (!this.ctx) return;
      // Tracks load when requested (or with their stage), so the gesture stays a burst of short files.
      for (const e of this.scopeEntries('boot')) if (!isTrack(e)) this.enqueue(e);
      for (const e of this.scopeEntries('gesture')) if (!isTrack(e)) this.enqueue(e);
    } catch (err) {
      this.fault('preload', err);
    }
  }

  /** The format in use ('ogg', or 'm4a' where Ogg cannot be decoded). */
  audioFormat(): AudioFormat {
    return this.format;
  }

  /** Called once per rendered frame by the game. Never throws, never waits. */
  tick(paused: boolean, padActivity: boolean): void {
    try {
      this.tickContext(paused, padActivity);
    } catch (err) {
      this.fault('tick', err);
    }
    try {
      this.director.update();
    } catch (err) {
      this.fault('director.update', err);
    }
    try {
      if (!this.live()) return;
      this.tickAmbience();
      this.tickHeartbeat();
    } catch (err) {
      this.fault('tick.ambience', err);
    }
  }

  private tickContext(paused: boolean, padActivity: boolean): void {
    this.frame++;
    if (this.locked && padActivity) {
      this.gamepadUsedWhileLocked(true);
      // The button-poll unlock: browsers that count a pad press as a gesture unlock here; the
      // others keep the quiet "click or press a key for sound" hint up.
      if (this.padResumeTries < RECOVERY.padResumeMaxTries && this.frame - this.lastPadResumeFrame >= RECOVERY.padResumeEveryFrames) {
        this.lastPadResumeFrame = this.frame;
        this.padResumeTries++;
        this.unlock();
      }
    }
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.frame - this.lastResumeFrame >= RECOVERY.resumeEveryFrames && this.wantsResume(ctx)) {
      this.lastResumeFrame = this.frame;
      this.tryResume();
    }
    if (paused !== this.ducked) {
      // Pause ducks (DUCK.pause); it does not suspend: the pause menu still plays its sounds.
      this.ducked = paused;
      const sec = paused ? DUCK.pause.attackSec : DUCK.pause.releaseSec;
      // Muted stays muted: the ducking must not ramp the music back up.
      ramp(this.musicBus?.gain, this.busLevel('music'), now, sec);
      ramp(this.ambienceBus?.gain, this.busLevel('ambience'), now, sec);
      ramp(this.loopsBus?.gain, paused ? 0 : 1, now, DUCK.pause.loopsSec);
      this.applyMusicFilter(sec);
    }
    this.npcDuck?.update(now);
  }

  /** The music lowpass: the director's, or the pause's 900 Hz while paused, whichever is lower. */
  private applyMusicFilter(glide: number): void {
    if (!this.ctx || !this.musicFilter) return;
    const d = this.directorFilterHz ?? OPEN_HZ;
    const hz = this.ducked && DUCK.pause.musicLowpassHz < d ? DUCK.pause.musicLowpassHz : d;
    approach(this.musicFilter.frequency, hz, this.ctx.currentTime, Math.max(0.01, glide / 3));
  }

  isLocked(): boolean {
    return this.locked;
  }

  needsUnlockHint(): boolean {
    return this.locked && this.gamepadWhileLocked;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      if (this.ctx && this.sfxBus && this.musicBus) {
        // A direct write (tests rely on it): mute is instant.
        this.sfxBus.gain.value = this.busLevel('sfx');
        this.musicBus.gain.value = this.busLevel('music');
        if (this.ambienceBus) this.ambienceBus.gain.value = this.busLevel('ambience');
        if (this.uiBus) this.uiBus.gain.value = this.busLevel('ui');
      }
    } catch (err) {
      this.fault('setMuted', err);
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
    try {
      const now = ctx.currentTime;
      approach(this.masterBus?.gain, this.busLevel('master'), now, VOLUME_TAU);
      approach(this.sfxBus?.gain, this.busLevel('sfx'), now, VOLUME_TAU);
      approach(this.musicBus?.gain, this.busLevel('music'), now, VOLUME_TAU);
      approach(this.ambienceBus?.gain, this.busLevel('ambience'), now, VOLUME_TAU);
      approach(this.uiBus?.gain, this.busLevel('ui'), now, VOLUME_TAU);
    } catch (err) {
      this.fault('setVolumes', err);
    }
  }

  /** The user volumes as set (linear 0–1). */
  getVolumes(): { master: number; music: number; sfx: number } {
    return { ...this.volumes };
  }

  /** Injects the RNG used for variants and jitter (tests). */
  setRandom(fn: Rng): void {
    this.rand = fn;
  }

  /** Registers where the view is (world pixels) for panning and distance; null clears it. */
  setView(fn: (() => AudioView | null) | null): void {
    this.view = fn;
    this.viewFrame = -1;
  }

  /** The registered view, if any (world pixels), read at most once per frame. */
  currentView(): AudioView | null {
    if (this.viewFrame === this.frame) return this.viewCache;
    this.viewFrame = this.frame;
    try {
      this.viewCache = this.view?.() ?? null;
    } catch {
      this.viewCache = null;
    }
    return this.viewCache;
  }

  private setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    if (!locked) this.afterUnlock();
  }

  /** Unlocked: every scope that waited loads, the hint goes, the requested track loads. */
  private afterUnlock(): void {
    this.logAudio('locked', 'unlocked', 'gesture');
    this.preloadAllSfx();
    for (const e of this.stageEntries()) this.enqueue(e);
    if (this.gamepadWhileLocked) {
      this.gamepadWhileLocked = false;
      this.unlockHintChanged.emit(false);
    }
    const track = this.director.currentTrack();
    if (track) this.requestLoad(track);
  }

  private gamepadUsedWhileLocked(throttled = false): void {
    if (throttled && this.gamepadWhileLocked && this.frame - this.lastHintFrame < HINT_REPEAT_FRAMES) return;
    this.gamepadWhileLocked = true;
    this.lastHintFrame = this.frame;
    this.unlockHintChanged.emit(true);
  }

  // ------------------------------------------------------------ loading

  /**
   * One stem in one format: fetched (a network error or a server error is retried once after
   * RECOVERY.fetchRetryDelayMs; a 404 is not) and decoded. Never rejects.
   */
  private async fetchDecode(stem: StemKey, format: AudioFormat): Promise<{ buf: AudioBuffer | null; decodeFailed: boolean; missing?: boolean }> {
    const ctx = this.ctx;
    const url = urlFor(stem, format);
    if (!url || !ctx) return { buf: null, decodeFailed: false, missing: !url };
    let data: ArrayBuffer | null = null;
    for (let tries = 0; ; tries++) {
      let retryable = true;
      try {
        const res = await fetch(url);
        if (res.ok) {
          data = await res.arrayBuffer();
          break;
        }
        retryable = res.status >= 500 || res.status === 408 || res.status === 429;
      } catch {
        /* a network error: retryable */
      }
      if (!retryable || tries >= RECOVERY.fetchRetries) {
        if (retryable) this.stemFailedAt.set(stem, Date.now());
        return { buf: null, decodeFailed: false };
      }
      await wait(RECOVERY.fetchRetryDelayMs);
    }
    try {
      return { buf: await decode(ctx, data), decodeFailed: false };
    } catch {
      return { buf: null, decodeFailed: true };
    }
  }

  private async loadStem(stem: StemKey): Promise<AudioBuffer | null> {
    const first = this.format;
    const tried = await this.fetchDecode(stem, first);
    if (tried.buf) {
      this.formatKnown = true;
      return tried.buf;
    }
    // A file shipped in one format only: use that one, the session's format stays.
    if (tried.missing) return (await this.fetchDecode(stem, first === 'ogg' ? 'm4a' : 'ogg')).buf;
    // A network error says nothing about the format.
    if (!tried.decodeFailed) return null;
    // canPlayType can promise a format decodeAudioData then refuses: try the other one,
    // and keep it for the rest of the session when it works.
    const other: AudioFormat = first === 'ogg' ? 'm4a' : 'ogg';
    const fallback = await this.fetchDecode(stem, other);
    if (fallback.buf) {
      if (this.format === first) this.format = other;
      this.formatKnown = true;
    }
    return fallback.buf;
  }

  /** A stem's buffer (null when it failed; a failure is cached until mayRetry lets its entry go). */
  private load(stem: StemKey): Promise<AudioBuffer | null> {
    const known = this.loading.get(stem);
    if (known) return known;
    const gen = this.stemGen.get(stem) ?? 0;
    const isProbe = !this.formatKnown && !this.probe;
    const before = !isProbe && !this.formatKnown ? this.probe : null;
    const p = (async () => {
      if (before) await before;
      return this.loadStem(stem);
    })().then(
      (buf) => {
        // Unloaded meanwhile: drop it.
        if ((this.stemGen.get(stem) ?? 0) === gen) this.buffers.set(stem, buf);
        return buf;
      },
      () => null,
    );
    if (isProbe) this.probe = p;
    this.loading.set(stem, p);
    return p;
  }

  /** Loads an entry's variants; the legacy (or stand-in) file only when none of them work. Never rejects. */
  private loadEntry(e: SoundEntry): Promise<void> {
    if (this.mayRetry(e)) this.unloadEntry(e);
    const known = this.entryLoads.get(e.id);
    if (known) return known;
    if (!this.ctx) return Promise.resolve();
    this.entryState.set(e.id, 'loading');
    let p: Promise<void> | null = null;
    p = (async () => {
      let ok = false;
      try {
        const stems = this.bank.stems(e);
        if (stems.length) {
          const bufs = await Promise.all(stems.map((s) => this.load(s)));
          ok = bufs.some((b) => !!b);
        }
        if (!ok) {
          const leg = this.bank.legacyStem(e);
          if (leg) ok = !!(await this.load(leg));
        }
      } catch {
        ok = false;
      }
      if (this.entryLoads.get(e.id) === p) this.entryState.set(e.id, ok ? 'ready' : 'failed');
      if (!ok && __HPOS_TEST_HOOKS__ && !this.bank.playable(e)) this.warnOnce(e.id, 'no file shipped');
    })();
    this.entryLoads.set(e.id, p);
    return p;
  }

  /** The entry failed because a download did, long enough ago (or the browser came back online): try again. */
  private mayRetry(e: SoundEntry): boolean {
    if (this.entryState.get(e.id) !== 'failed') return false;
    const leg = this.bank.legacyStem(e);
    const stems = leg ? [...this.bank.stems(e), leg] : this.bank.stems(e);
    return stems.some((s) => Date.now() - (this.stemFailedAt.get(s) ?? Infinity) >= RECOVERY.failedRetryMs);
  }

  /** Scope preloads: at most LOAD_CONCURRENCY entries in flight, in order. */
  private enqueue(e: SoundEntry): void {
    if (this.mayRetry(e)) this.unloadEntry(e);
    if (this.entryLoads.has(e.id) || this.queue.includes(e)) return;
    this.queue.push(e);
    this.pump();
  }

  private readonly loadDone = (): void => {
    this.inFlight--;
    this.pump();
  };

  private pump(): void {
    while (this.inFlight < LOAD_CONCURRENCY && this.queue.length) {
      const e = this.queue.shift()!;
      if (this.entryLoads.has(e.id)) continue;
      this.inFlight++;
      void this.loadEntry(e).then(this.loadDone, this.loadDone);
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
      this.stemFailedAt.delete(s);
      this.stemGen.set(s, (this.stemGen.get(s) ?? 0) + 1);
    }
  }

  private scopeEntries(scope: string): SoundEntry[] {
    return entriesInScope({ version: 1, sounds: this.bank.entries }, scope);
  }

  /**
   * Entries of the active stage scopes: the boss pair first (p1 before p2), then the effects, then
   * the stage's jingles (mus_act_clear). Other looping tracks load when the director asks for them.
   */
  private stageEntries(): SoundEntry[] {
    if (!this.stageScopeIds.length) return [];
    const all = entriesInScope({ version: 1, sounds: this.bank.entries }, this.stageScopeIds);
    const pair = this.director.bossPair();
    const out: SoundEntry[] = [];
    for (const id of pair) {
      const t = all.find((e) => e.id === id && isTrack(e));
      if (t && !out.includes(t)) out.push(t);
    }
    for (const e of all) if (!isTrack(e)) out.push(e);
    for (const e of all) if (isTrack(e) && !e.loop && !out.includes(e)) out.push(e);
    return out;
  }

  /** Loads the zone/level/boss scopes of a stage and unloads the others (§2.3). */
  loadScopesFor(zoneId: string, stage: number, info?: { sceneId?: string; bossId?: string | null }): void {
    try {
      const sceneId = info?.sceneId ?? `level:${zoneId}/act${stage}`;
      const bossId = info?.bossId ?? null;
      const next = stageScopes(zoneId, sceneId, bossId);
      this.unloadScopesExcept(next);
      this.stageScopeIds = next;
      if (!this.ctx || this.locked) return;
      for (const e of this.stageEntries()) this.enqueue(e);
    } catch (err) {
      this.fault('loadScopesFor', err);
    }
  }

  /** Drops every stage scope (back to the title or the ending). */
  unloadStageScopes(): void {
    try {
      this.unloadScopesExcept([]);
      this.stageScopeIds = [];
    } catch (err) {
      this.fault('unloadStageScopes', err);
    }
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

  /**
   * A loaded buffer for the entry, or null after starting its load. Variants round-robin with no
   * immediate repeat (pickVariant); a variant still loading is replaced by another loaded one
   * that is not the last one played, when there is one. The legacy file stands in for none.
   */
  private pickBuffer(e: SoundEntry): AudioBuffer | null {
    const stems = this.bank.stems(e);
    const n = stems.length;
    let loaded = 0;
    for (let k = 0; k < n; k++) if (this.buffers.get(stems[k]!)) loaded++;
    if (loaded) {
      const last = this.lastVariant.get(e.id) ?? -1;
      let i = pickVariant(n, last, this.rand);
      if (!this.buffers.get(stems[i]!)) {
        let alt = -1;
        for (let k = 0; k < n; k++) {
          if (!this.buffers.get(stems[k]!)) continue;
          if (k !== last) {
            alt = k;
            break;
          }
          if (alt < 0) alt = k;
        }
        i = alt;
      }
      this.lastVariant.set(e.id, i);
      return this.buffers.get(stems[i]!)!;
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

  /** Drops ended voices from the list in place. */
  private pruneVoices(): void {
    const vs = this.voices;
    let w = 0;
    for (let r = 0; r < vs.length; r++) if (!vs[r]!.ended) vs[w++] = vs[r]!;
    vs.length = w;
  }

  /**
   * Admits a new voice (AUDIO_SPEC §9): picks its victims first (the entry's oldest one-shot over
   * its per-id cap; the lowest-priority, oldest voice of a full pool; the same over the global
   * VOICES.globalCap) and stops them, with VOICES.stealFadeSec, only once the new sound is
   * accepted. False drops the new sound and stops nothing. Loops are reserved: never stolen, and a
   * new loop on a full pool waits (its owner asks again next tick).
   */
  private admit(e: SoundEntry, pool: Pool, priority: number, reserved: boolean): boolean {
    this.pruneVoices();
    const vs = this.voices;
    const victims = this.victims;
    victims.length = 0;
    if (!reserved) {
      const cap = Math.max(1, e.maxInstances ?? ENTRY_DEFAULTS.maxInstances);
      let count = 0;
      for (let k = 0; k < vs.length; k++) if (vs[k]!.id === e.id && !vs[k]!.reserved) count++;
      while (count >= cap) {
        let oldest: Voice | null = null;
        for (let k = 0; k < vs.length; k++) {
          const v = vs[k]!;
          if (v.id !== e.id || v.reserved || victims.includes(v)) continue;
          if (!oldest || v.started < oldest.started) oldest = v;
        }
        if (!oldest) break;
        victims.push(oldest);
        count--;
      }
    }
    if (!this.roomIn(pool, POOL_CAP[pool], priority, reserved)) return false;
    if (!this.roomIn(null, VOICES.globalCap, priority, reserved)) return false;
    const now = this.now();
    for (let k = 0; k < victims.length; k++) this.stopVoice(victims[k]!, now, VOICES.stealFadeSec);
    victims.length = 0;
    return true;
  }

  /** Room under `cap` in `pool` (null: every voice) once the victims so far are gone; adds one victim when needed. */
  private roomIn(pool: Pool | null, cap: number, priority: number, reserved: boolean): boolean {
    const vs = this.voices;
    const victims = this.victims;
    const cand = this.scratchVoices;
    cand.length = 0;
    let count = 0;
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k]!;
      if ((pool !== null && v.pool !== pool) || victims.includes(v)) continue;
      count++;
      cand.push(v);
    }
    if (count < cap) return true;
    if (reserved) return false;
    const victim = chooseVictim(cand, priority);
    if (victim < 0) return false;
    victims.push(cand[victim]!);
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

  /** A voice's source ended: it leaves the list and its nodes disconnect. */
  voiceEnded(v: Voice): void {
    v.ended = true;
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    disconnect(v.src);
    disconnect(v.filter);
    disconnect(v.gain);
    disconnect(v.panner);
  }

  /** The voice options scratch, reset to defaults. */
  private voiceOpts(): VoiceOpts {
    const o = this.vo;
    o.rate = 1;
    o.gainDb = 0;
    o.pan = null;
    o.when = -1;
    o.loop = false;
    o.fadeIn = 0;
    o.lowpassHz = null;
    o.reserved = false;
    return o;
  }

  /** Builds and starts one voice; null (and its nodes released) when Web Audio refuses. */
  private startVoice(e: SoundEntry, buf: AudioBuffer, pool: Pool, o: VoiceOpts): Voice | null {
    const ctx = this.ctx;
    // Non-player one-shots go through the npc sub-bus (the final blow dips it). The boss's own
    // sounds bypass it: its final-blow and defeat cues land inside that dip and must stay full.
    const dest = pool === 'sfx' && e.group !== 'player' && e.group !== 'boss' && this.npcBus ? this.npcBus : this.destOf(pool);
    if (!ctx || !dest) return null;
    let src: AudioBufferSourceNode | null = null;
    let gain: GainNode | null = null;
    let filter: BiquadFilterNode | null = null;
    let panner: StereoPannerNode | null = null;
    try {
      src = ctx.createBufferSource();
      src.buffer = buf;
      if (o.loop) {
        src.loop = true;
        if (e.loopSeconds && e.loopSeconds > 0 && e.loopSeconds <= buf.duration + 0.001) {
          src.loopStart = 0;
          src.loopEnd = e.loopSeconds;
        }
      }
      const rate = o.rate > 0 && Number.isFinite(o.rate) ? o.rate : 1;
      if (rate !== 1 && src.playbackRate) src.playbackRate.value = rate;
      gain = ctx.createGain();
      const when = Math.max(ctx.currentTime, o.when >= 0 ? o.when : ctx.currentTime);
      const level = dbToGain(finiteOr(o.gainDb, 0));
      if (o.fadeIn > 0) {
        gain.gain.value = 0;
        ramp(gain.gain, level, when, o.fadeIn);
      } else gain.gain.value = level;
      let head: AudioNode = src;
      if (o.lowpassHz !== null && o.lowpassHz < OPEN_HZ && this.canFilter) {
        filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = o.lowpassHz;
        src.connect(filter);
        head = filter;
      }
      head.connect(gain);
      if (this.canPan && (o.pan !== null || o.loop)) {
        panner = ctx.createStereoPanner();
        panner.pan.value = finiteOr(o.pan ?? 0, 0);
        gain.connect(panner);
        panner.connect(dest);
      } else gain.connect(dest);
      const v = new Voice(this, e.id, pool, src, gain, panner, filter, e.priority ?? ENTRY_DEFAULTS.priority, ++this.voiceCounter, o.reserved);
      if (hasFn(src, 'addEventListener')) src.addEventListener('ended', v);
      else src.onended = () => v.handleEvent();
      src.start(when);
      this.voices.push(v);
      return v;
    } catch (err) {
      disconnect(src);
      disconnect(filter);
      disconnect(gain);
      disconnect(panner);
      this.fault('voice', err);
      return null;
    }
  }

  /** Inserts (or glides) a lowpass on a voice: src → filter → gain. */
  setVoiceLowpass(v: Voice, hz: number, glide: number): void {
    const ctx = this.ctx;
    if (v.ended || !ctx || !this.canFilter) return;
    if (v.filter) {
      ramp(v.filter.frequency, hz, ctx.currentTime, glide);
      return;
    }
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz;
    disconnect(v.src);
    v.src.connect(f);
    f.connect(v.gain);
    v.filter = f;
  }

  /** No panner, no distance: UI, stingers, and calls without x. */
  private unpositioned(e: SoundEntry): boolean {
    return e.group === 'ui' || e.group === 'stinger' || e.bus === 'ui';
  }

  /**
   * Pan, distance gain and lowpass for a sound at world (x, y?) into `out`; false = too far, skip.
   * An explicit pan wins; no x (or a UI/stinger sound) is unpositioned (no panner).
   */
  private placeInto(e: SoundEntry, x: number | undefined, y: number | undefined, pan: number | undefined, out: Placement): boolean {
    out.db = 0;
    out.lowpassHz = null;
    if (pan !== undefined) {
      out.pan = Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;
      return true;
    }
    if (x === undefined || this.unpositioned(e)) {
      out.pan = null;
      return true;
    }
    return placeSound(out, x, y, this.currentView(), e.group, e.priority ?? ENTRY_DEFAULTS.priority);
  }

  /** A loop's placement now (shared scratch): too far keeps it running at SPATIAL.loopFloorDb. */
  loopPlacement(e: SoundEntry, x: number | undefined, y: number | undefined): Placement {
    const pl = this.loopPlace;
    if (!this.placeInto(e, x, y, undefined, pl)) {
      pl.db = SPATIAL.loopFloorDb;
      pl.lowpassHz = y !== undefined ? SPATIAL.offscreenLowpassHz : null;
    }
    return pl;
  }

  /** Plays a manifest id or a legacy name. Unknown ids are silent no-ops. Never throws. */
  play(id: string, opts?: PlayOptions): void {
    try {
      this.playOne(id, opts);
    } catch (err) {
      this.fault('play', err);
    }
  }

  private playOne(id: string, opts: PlayOptions | undefined): void {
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
    if (!this.live()) return;
    if (this.lastStarted.get(e.id) === this.frame) return;
    const now = this.now();
    const last = this.lastStartAt.get(e.id);
    if (last !== undefined && now - last < finiteOr(e.minGapMs, VOICES.minGapMs) / 1000) return;
    const buf = this.pickBuffer(e);
    if (!buf) return;
    const place = this.place;
    if (!this.placeInto(e, opts?.x, opts?.y, opts?.pan, place)) return;
    const fixed = this.unpositioned(e);
    const j = jitter(this.rand, e.pitchJitter ?? (fixed ? 0 : ENTRY_DEFAULTS.pitchJitter), e.gainJitterDb ?? (fixed ? 0 : ENTRY_DEFAULTS.gainJitterDb), this.jit);
    const pool = this.poolOf(e);
    const priority = e.priority ?? ENTRY_DEFAULTS.priority;
    if (!this.admit(e, pool, priority, false)) return;
    this.lastStarted.set(e.id, this.frame);
    this.lastStartAt.set(e.id, now);
    const o = this.voiceOpts();
    o.rate = j.rate * finiteOr(opts?.rate, 1);
    o.gainDb = (e.gainDb ?? 0) + j.gainDb + finiteOr(opts?.gainDb, 0) + place.db;
    o.pan = place.pan;
    o.lowpassHz = place.lowpassHz;
    const v = this.startVoice(e, buf, pool, o);
    if (v) this.duckFor(e, buf);
  }

  /**
   * An entry's music duck (AUDIO_SPEC §9 `duck`): "impact" (DUCK.impact), "voice" (DUCK.voice for
   * its length), { db, holdMs } (no holdMs: held for the sound's length; `ms` is read as the old
   * name), or for a stinger without one DUCK.stinger.db for its length (the boss intro sting:
   * DUCK.bossIntro.db). The director keeps the keyed stack (deepest wins) and its envelopes.
   */
  private duckFor(e: SoundEntry, buf: AudioBuffer): void {
    const lenMs = buf.duration * 1000;
    const d = e.duck;
    if (d === 'impact') this.director.duck(DUCK.impact.db, DUCK.impact.holdMs);
    else if (d === 'voice') this.director.duck(DUCK.voice.db, lenMs);
    else if (d && typeof d === 'object') {
      const hold = d.holdMs ?? d.ms;
      const ms = hold !== undefined && hold > 0 ? hold : lenMs;
      if (d.db < 0) {
        if (e.group === 'stinger') this.director.duck(d.db, ms, true);
        else this.director.duck(d.db, ms);
      }
    } else if (e.group === 'stinger') {
      this.director.duck(this.director.ids.intro.includes(e.id) ? DUCK.bossIntro.db : DUCK.stinger.db, lenMs, true);
    }
  }

  /** Legacy API: same as play(name). */
  playSfx(name: SfxName | (string & {})): void {
    this.play(name);
  }

  /** Starts (or returns the live) sustained sound under `key`. Never throws. */
  loop(key: string, id: string, opts?: LoopOptions): LoopHandle {
    try {
      return this.startLoop(key, id, opts);
    } catch (err) {
      this.fault('loop', err);
      return NOOP_LOOP;
    }
  }

  private startLoop(key: string, id: string, opts: LoopOptions | undefined): LoopHandle {
    const live = this.loops.get(key);
    if (live && !live.voice.ended) return live;
    if (live) this.loops.delete(key);
    const e = this.bank.resolve(id);
    if (!e) {
      this.warnOnce(id, 'unknown sound id');
      return NOOP_LOOP;
    }
    if (!this.live()) return NOOP_LOOP;
    const buf = this.pickBuffer(e);
    if (!buf) return NOOP_LOOP;
    const pool: Pool = e.bus === 'ambience' ? 'ambience' : e.bus === 'ui' ? 'ui' : 'loops';
    if (!this.admit(e, pool, LOOP_PRIORITY, true)) return NOOP_LOOP;
    const x = opts?.x !== undefined && Number.isFinite(opts.x) ? opts.x : undefined;
    const y = x !== undefined && opts?.y !== undefined && Number.isFinite(opts.y) ? opts.y : undefined;
    const pl = this.loopPlacement(e, x, y);
    const gainDb = finiteOr(opts?.gainDb, 0);
    const userHz = opts?.lowpassHz !== undefined && Number.isFinite(opts.lowpassHz) && opts.lowpassHz < OPEN_HZ ? opts.lowpassHz : null;
    const hz = userHz !== null && (pl.lowpassHz === null || userHz < pl.lowpassHz) ? userHz : pl.lowpassHz;
    const o = this.voiceOpts();
    o.rate = finiteOr(opts?.rate, 1);
    o.gainDb = (e.gainDb ?? 0) + gainDb + pl.db;
    o.pan = pl.pan;
    o.loop = true;
    o.fadeIn = finiteOr(opts?.fadeIn, LOOP_FADE_IN);
    o.lowpassHz = hz;
    o.reserved = true;
    const v = this.startVoice(e, buf, pool, o);
    if (!v) return NOOP_LOOP;
    const s = this.loopStart;
    s.x = x;
    s.y = y;
    s.db = o.gainDb;
    s.pan = pl.pan;
    s.rate = o.rate;
    s.lowpassHz = pl.lowpassHz;
    s.userLowpassHz = userHz;
    s.fadeUntil = this.now() + Math.max(0, o.fadeIn);
    const rec = new LiveLoop(this, key, e, v, gainDb, s);
    this.loops.set(key, rec);
    return rec;
  }

  /** LiveLoop.stop: forgets the key and fades the voice. */
  stopLoopRecord(rec: LiveLoop, fade: number): void {
    if (this.loops.get(rec.key) === rec) this.loops.delete(rec.key);
    this.stopVoice(rec.voice, this.now(), fade);
  }

  /** Stops the loop under `key`, if any. */
  stopLoop(key: string, fade?: number): void {
    this.loops.get(key)?.stop(fade);
  }

  // ------------------------------------------------------------ music (legacy API + backend)

  /** Hands the request to the director, which never restarts the track already playing (a respawn). */
  playMusic(name: MusicName | (string & {})): void {
    this.currentMusic = name;
    try {
      this.director.request(name);
    } catch (err) {
      this.fault('playMusic', err);
    }
  }

  stopMusic(): void {
    this.currentMusic = '';
    try {
      this.director.stop();
    } catch (err) {
      this.fault('stopMusic', err);
    }
  }

  currentMusicName(): string {
    return this.currentMusic;
  }

  /** AudioContext time (the director's clock; the game never reads it). */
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

  /** A track's buffer: its first variant, else the legacy file; viaLegacy when the latter. */
  private trackBuffer(e: SoundEntry): { buf: AudioBuffer | null; viaLegacy: boolean } {
    const stems = this.bank.stems(e);
    const own = stems[0] ? (this.buffers.get(stems[0]) ?? null) : null;
    if (own) return { buf: own, viaLegacy: false };
    const leg = this.bank.legacyStem(e);
    const lb = leg ? (this.buffers.get(leg) ?? null) : null;
    return { buf: lb, viaLegacy: !!lb };
  }

  trackInfo(id: string): TrackInfo | null {
    const e = this.bank.resolve(id);
    if (!e) return null;
    const { buf, viaLegacy } = this.trackBuffer(e);
    // A legacy file standing in for a new track keeps the legacy loudness and tempo.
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
    if (this.bank.stems(e).some((s) => !!this.buffers.get(s))) return true;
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
    try {
      return this.startTrackNow(id, when, offset, gainDb, fadeIn);
    } catch (err) {
      this.fault('startTrack', err);
      return null;
    }
  }

  private startTrackNow(id: string, when: number, offset: number, gainDb: number, fadeIn: number): TrackHandle | null {
    const ctx = this.ctx;
    const input = this.trackInput;
    const e = this.bank.resolve(id);
    if (!ctx || !input || !e || this.locked) return null;
    const buf = this.trackBuffer(e).buf;
    if (!buf) return null;
    // At most VOICE_CAPS.musicTracks sources: stopped ones past their stop time go first, then the oldest.
    const now = ctx.currentTime;
    for (const [h, t] of this.tracks) if (t.stopAt <= now - TRACK_STOP_GRACE_SEC) this.dropTrack(h);
    while (this.tracks.size >= VOICE_CAPS.musicTracks) {
      let oldest: TrackHandle | null = null;
      for (const [h, t] of this.tracks) if (oldest === null || t.started < this.tracks.get(oldest)!.started) oldest = h;
      if (oldest === null) break;
      this.dropTrack(oldest);
    }
    const info = this.trackInfo(id);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = e.loop;
    if (e.loop && info) {
      // The director's loop length (decoded length, authored loopSeconds, bpm × bars within tolerance), capped at the buffer.
      const len = Math.min(trackTiming(info).loopLen, buf.duration);
      if (len > 0) {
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
    src.onended = () => {
      if (this.tracks.get(h)?.src === src) this.tracks.delete(h);
      disconnect(src);
      disconnect(gain);
    };
    try {
      src.start(t0, Math.max(0, offset) % Math.max(0.001, buf.duration));
    } catch (err) {
      disconnect(src);
      disconnect(gain);
      throw err;
    }
    this.tracks.set(h, { id, src, gain, started: h, stopAt: Infinity });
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
    try {
      ramp(t.gain.gain, toDb <= -59 ? 0 : dbToGain(toDb), Math.max(this.ctx.currentTime, when), dur, curve);
    } catch (err) {
      this.fault('fadeTrack', err);
    }
  }

  /**
   * Stops a track at `when`. The handle stays until the source has actually ended, so a fade
   * sent after the stop (final blow, fadeAll, an explosion) still reaches a track fading out.
   */
  stopTrack(h: TrackHandle, when: number): void {
    const t = this.tracks.get(h);
    if (!t || !this.ctx) return;
    const at = Math.max(this.ctx.currentTime, when);
    t.stopAt = Math.min(t.stopAt, at);
    try {
      t.src.stop(t.stopAt);
    } catch {
      /* already stopped */
    }
  }

  /** Forgets a track and stops it now (the cap, or one whose `ended` never came). */
  private dropTrack(h: TrackHandle): void {
    const t = this.tracks.get(h);
    if (!t) return;
    this.tracks.delete(h);
    try {
      t.src.stop();
    } catch {
      /* already stopped */
    }
    disconnect(t.src);
    disconnect(t.gain);
  }

  playStinger(id: string, when?: number): number {
    try {
      const e = this.bank.resolve(id);
      this.record(id, e);
      if (!e || !this.live()) return 0;
      const buf = this.pickBuffer(e);
      if (!buf) return 0;
      const pool = this.poolOf(e);
      if (!this.admit(e, pool, e.priority ?? ENTRY_DEFAULTS.priority, false)) return 0;
      const o = this.voiceOpts();
      o.gainDb = e.gainDb ?? 0;
      o.when = when ?? -1;
      if (!this.startVoice(e, buf, pool, o)) return 0;
      this.duckFor(e, buf);
      return buf.duration;
    } catch (err) {
      this.fault('playStinger', err);
      return 0;
    }
  }

  setDuck(db: number, sec: number): void {
    if (!this.ctx) return;
    try {
      ramp(this.musicDuck?.gain, dbToGain(db), this.ctx.currentTime, sec);
    } catch (err) {
      this.fault('setDuck', err);
    }
  }

  setFilter(hz: number | null, glide: number): void {
    this.directorFilterHz = hz;
    try {
      this.applyMusicFilter(glide);
    } catch (err) {
      this.fault('setFilter', err);
    }
  }

  setAmbienceDb(db: number, glide: number): void {
    this.ambienceModDb = db;
    if (!this.ctx) return;
    try {
      approach(this.ambienceBus?.gain, this.busLevel('ambience'), this.ctx.currentTime, Math.max(0.01, glide / 3));
    } catch (err) {
      this.fault('setAmbienceDb', err);
    }
  }

  setHeartbeat(on: boolean, rate: number): void {
    this.heartbeatWanted.on = on;
    this.heartbeatWanted.rate = rate;
    try {
      if (!on) this.stopLoop(HEARTBEAT_KEY, AUDIO_CONFIG.lowHealthReleaseSec);
      else this.tickHeartbeat();
    } catch (err) {
      this.fault('setHeartbeat', err);
    }
  }

  private tickHeartbeat(): void {
    const w = this.heartbeatWanted;
    if (!w.on) return;
    const live = this.loops.get(HEARTBEAT_KEY);
    if (live && !live.voice.ended) {
      live.setRate(w.rate);
      return;
    }
    const ids = this.director.ids.heartbeat;
    let id = '';
    for (let k = 0; k < ids.length && !id; k++) if (this.bank.resolve(ids[k]!)) id = ids[k]!;
    if (!id) id = ids[0] ?? '';
    if (!id) return;
    const o = this.clearLoopOpts();
    o.gainDb = AUDIO_CONFIG.heartbeatDb;
    o.rate = w.rate;
    o.fadeIn = HEARTBEAT_FADE_IN;
    this.loop(HEARTBEAT_KEY, id, o);
  }

  /** The loop options scratch, emptied (loop() copies what it needs). */
  private clearLoopOpts(): LoopOptions {
    const o = this.loopOpts;
    o.gainDb = undefined;
    o.rate = undefined;
    o.x = undefined;
    o.y = undefined;
    o.fadeIn = undefined;
    o.lowpassHz = undefined;
    return o;
  }

  // ------------------------------------------------------------ ambience

  private setBed(id: string | null, opts?: BedOptions): void {
    const fade = opts?.fade ?? BED_FADE;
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
        h.setLowpass(this.bed.lowpassHz ?? OPEN_HZ);
      }
      return;
    }
    if (this.bed?.handle?.active) this.oldBeds.push(this.bed.handle);
    this.bed = { id, gainDb: opts?.gainDb ?? 0, lowpassHz: opts?.lowpassHz ?? null, fade, handle: null, key: `__bed${++this.bedCounter}` };
    if (this.live()) this.tickAmbience();
  }

  private emitter(key: string, id: string, at: Vec2Like, radius = 320, inner = 120): LoopHandle {
    const known = this.emitters.get(key);
    if (known && known.id === id) {
      known.setPos(at.x, at.y);
      known.radius = radius;
      known.inner = inner;
      return known;
    }
    known?.stop();
    const em = new Emitter(this, key, id, at.x, at.y, radius, inner);
    this.emitters.set(key, em);
    this.emitterList.push(em);
    return em;
  }

  /** Emitter.stop: its loop fades and it is forgotten. */
  removeEmitter(em: Emitter, fade: number): void {
    if (this.emitters.get(em.key) === em) this.emitters.delete(em.key);
    const i = this.emitterList.indexOf(em);
    if (i >= 0) this.emitterList.splice(i, 1);
    const live = em.live;
    em.live = null;
    live?.stop(fade);
  }

  private sweeteners(ids: string[], minSec: number, maxSec: number): void {
    if (!ids.length) {
      this.sweet = null;
      return;
    }
    const lo = Math.max(SWEETENER_MIN_SEC, Math.min(minSec, maxSec));
    const hi = Math.max(lo, maxSec);
    this.sweet = { ids: [...ids], min: lo, max: hi, nextAt: this.now() + lo + this.rand() * (hi - lo) };
  }

  private clearAmbience(fade = AMBIENCE_CLEAR_FADE): void {
    this.bed?.handle?.stop(fade);
    this.bed = null;
    for (const h of this.oldBeds) h.stop(fade);
    this.oldBeds = [];
    const list = this.emitterList;
    while (list.length) list[list.length - 1]!.stop(fade);
    this.emitters.clear();
    this.sweet = null;
  }

  private tickAmbience(): void {
    const bed = this.bed;
    if (bed && !bed.handle?.active) {
      const o = this.clearLoopOpts();
      o.gainDb = bed.gainDb;
      o.fadeIn = this.oldBeds.length ? bed.fade : BED_FIRST_FADE_IN;
      if (bed.lowpassHz) o.lowpassHz = bed.lowpassHz;
      const h = this.loop(bed.key, bed.id, o);
      if (h.active) {
        bed.handle = h;
        for (const old of this.oldBeds) old.stop(bed.fade);
        this.oldBeds.length = 0;
      }
    }
    if (this.emitterList.length) this.tickEmitters();
    const s = this.sweet;
    if (s && !this.ducked) {
      const now = this.now();
      if (now >= s.nextAt) {
        const id = s.ids[Math.min(s.ids.length - 1, Math.floor(this.rand() * s.ids.length))]!;
        this.play(id, { pan: (this.rand() * 2 - 1) * SWEETENER_PAN });
        s.nextAt = now + s.min + this.rand() * (s.max - s.min);
      }
    }
  }

  /** The nearest MAX_EMITTERS emitters in range play (equal-power distance gain, pan by x). */
  private tickEmitters(): void {
    const view = this.currentView();
    const list = this.emitterList;
    if (!view) {
      for (let k = 0; k < list.length; k++) {
        const em = list[k]!;
        if (em.live) {
          em.live.stop(EMITTER_FADE_OUT);
          em.live = null;
        }
      }
      return;
    }
    const near = this.nearEmitters;
    near.length = 0;
    for (let k = 0; k < list.length; k++) {
      const em = list[k]!;
      em.dist = Math.hypot(em.x - view.cx, em.y - view.cy);
      if (em.dist < em.radius || (em.live?.active && em.dist < em.radius + EMITTER_HYSTERESIS)) near.push(em);
    }
    near.sort(byDist);
    if (near.length > MAX_EMITTERS) near.length = MAX_EMITTERS;
    for (let k = 0; k < list.length; k++) {
      const em = list[k]!;
      if (em.live && near.indexOf(em) < 0) {
        em.live.stop(EMITTER_FADE_OUT);
        em.live = null;
      }
    }
    for (let k = 0; k < near.length; k++) {
      const em = near[k]!;
      const g = emitterGain(em.dist, em.radius, em.inner);
      const db = (g <= 0.001 ? SPATIAL.loopFloorDb : 20 * Math.log10(g)) + em.gainDb;
      if (!em.live?.active) {
        if (g <= 0.001) continue;
        const o = this.clearLoopOpts();
        o.gainDb = db;
        o.rate = em.rate;
        o.x = em.x;
        o.fadeIn = EMITTER_FADE_IN;
        if (em.lowpassHz) o.lowpassHz = em.lowpassHz;
        const h = this.loop(em.loopKey, em.id, o);
        em.live = h.active ? h : null;
      } else {
        em.live.setGain(db, EMITTER_GAIN_GLIDE);
        em.live.setPos(em.x);
      }
    }
  }

  /** Director state and log for the playtest (window.hpos.audio). */
  debugState(): { state: string; context: string; track: string; log: readonly string[]; format: AudioFormat; voices: number; loops: string[] } {
    return {
      state: this.director.state,
      context: this.ctx ? String(this.ctx.state) : 'none',
      track: this.director.currentTrack(),
      log: this.director.log,
      format: this.format,
      voices: this.voices.length,
      loops: [...this.loops.keys()],
    };
  }
}

export const Audio = new AudioManager();
