// Music director (docs/audio/SOUND_ARCHITECTURE.md §2.8): which track plays, when it changes and
// how the mix reacts (boss intro, bar-quantised phase swap, final blow, death, low health, goal,
// ducking). Pure logic over a MusicBackend, so tests drive it with a fake clock; AudioManager
// (src/core/audio.ts) implements the backend on the AudioContext clock.
//
// States: menu → explore → boss_approach → boss_intro → boss_p1 → boss_p2 → boss_p3 →
// final_blow → victory; defeat and jingle for the one-shot tracks; silent before anything plays.

import { AUDIO_CONFIG, DIRECTOR_IDS } from './audio_config';

export type MusicState =
  | 'silent'
  | 'menu'
  | 'explore'
  | 'boss_approach'
  | 'boss_intro'
  | 'boss_p1'
  | 'boss_p2'
  | 'boss_p3'
  | 'final_blow'
  | 'victory'
  | 'defeat'
  | 'jingle';

export interface StageContext {
  sceneId: string;
  zoneId: string;
  stage: number;
  /** `zone.boss` without the `boss:` prefix when stage > acts, else null. */
  bossId: string | null;
}

/** What the director needs to know about a track. */
export interface TrackInfo {
  /** False for jingles (play once). */
  loop: boolean;
  /** Loudness trim (manifest gainDb). */
  gainDb: number;
  bpm?: number;
  beatsPerBar?: number;
  bars?: number;
  loopSeconds?: number;
  /** Buffer length (s), once decoded. */
  duration?: number;
}

export type TrackHandle = number;

/** The audio side of the director. Times are on the backend clock (s). */
export interface MusicBackend {
  now(): number;
  /** Music request name or id → track id ('z1' → 'mus_z1'); '' when unknown. */
  resolveMusic(name: string): string;
  /** The id has a manifest entry (or legacy file) with a file shipped. */
  hasTrack(id: string): boolean;
  /** The id is a known sound (manifest entry or legacy name). */
  hasSound(id: string): boolean;
  trackInfo(id: string): TrackInfo | null;
  bufferReady(id: string): boolean;
  /** Fetch or decode failed for good (no fallback left). */
  bufferFailed(id: string): boolean;
  requestLoad(id: string): void;
  /** Starts a track at `when` from `offset` s, at gainDb, fading in over fadeIn s. */
  startTrack(id: string, when: number, offset: number, gainDb: number, fadeIn: number): TrackHandle | null;
  /** Ramps a track's gain to toDb over dur s from `when`; equal power for crossfades. */
  fadeTrack(h: TrackHandle, when: number, dur: number, toDb: number, curve?: 'linear' | 'equal'): void;
  stopTrack(h: TrackHandle, when: number): void;
  /** Plays a stinger at `when` (default now); returns its length in s, 0 when it cannot play yet. */
  playStinger(id: string, when?: number): number;
  /** Music duck level (dB ≤ 0) reached over `sec`. */
  setDuck(db: number, sec: number): void;
  /** Music lowpass; null opens it. */
  setFilter(hz: number | null, glide: number): void;
  /** Ambience modifier level (dB ≤ 0). */
  setAmbienceDb(db: number, glide: number): void;
  /** The low-health / desperation heartbeat loop. */
  setHeartbeat(on: boolean, rate: number): void;
}

interface Playing {
  id: string;
  handle: TrackHandle;
  /** Backend time of the track's position 0. */
  start: number;
  info: TrackInfo;
  /** Bar length (s) when the track has tempo data. */
  barLen: number | null;
  loopLen: number;
}

type PendingMode = 'free' | 'grid' | 'swap';

interface Pending {
  id: string;
  mode: PendingMode;
  /** State entered when it starts. */
  state: MusicState;
  /** Grid start (bar 0) for 'grid'. */
  gridStart: number;
  /** After this, give up waiting and fall back ('grid'). */
  deadline: number;
  fadeIn: number;
  /** Fallback track id when this one fails or is late. */
  fallback: string;
}

const MENU_TRACKS = ['title', 'zone_select', 'mus_title', 'mus_zone_select'];

/** Bar length (s) of a track with tempo data, else null. */
export function barLength(info: TrackInfo | null): number | null {
  if (!info?.bpm || info.bpm <= 0) return null;
  return ((info.beatsPerBar ?? 4) * 60) / info.bpm;
}

/** Loop length (s): bars × bar, else loopSeconds, else the buffer length. */
export function loopLength(info: TrackInfo | null): number {
  const bar = barLength(info);
  if (bar && info?.bars) return bar * info.bars;
  return info?.loopSeconds ?? info?.duration ?? 0;
}

/**
 * The next bar boundary at least `lead` ahead of now, on a grid whose bar 0 is `trackStart`
 * (§2.8): pos = (now + lead − start) mod loop; tNext = now + lead + (bar − pos mod bar) mod bar.
 */
export function nextBar(now: number, lead: number, trackStart: number, barLen: number, loopLen: number): number {
  const mod = (a: number, b: number) => ((a % b) + b) % b;
  const raw = now + lead - trackStart;
  const pos = loopLen > 0 ? mod(raw, loopLen) : raw;
  let t = now + lead + mod(barLen - mod(pos, barLen), barLen);
  // Float noise right on a boundary would push a whole bar late.
  if (t - (now + lead) > barLen - 1e-6) t -= barLen;
  return t;
}

export class MusicDirector {
  state: MusicState = 'silent';
  /** State transitions, for the playtest log. */
  readonly log: string[] = [];
  private backend: MusicBackend | null = null;
  private stage: StageContext | null = null;
  private current: Playing | null = null;
  private pending: Pending | null = null;
  private dead = false;
  private lowHealth = false;
  private goalReached = false;
  private finalBlow = false;
  private introAmbience = false;
  private desperate = false;
  private nextTension = Infinity;
  private ducks: { db: number; until: number }[] = [];
  private duckDb = 0;
  private filterHz: number | null = null;
  private ambienceDb = 0;
  private heartbeat = false;
  private heartbeatRate = 1;

  /** Each boss plays its own p1/p2 (AUDIO_CONFIG.perBossThemes); false = the shared pair. */
  perBossThemes: boolean = AUDIO_CONFIG.perBossThemes;

  /** The ids each sound slot may use (DIRECTOR_IDS; tests may override). */
  readonly ids: Record<keyof typeof DIRECTOR_IDS, readonly string[]>;

  constructor(backend?: MusicBackend, opts?: { perBossThemes?: boolean; ids?: Partial<Record<keyof typeof DIRECTOR_IDS, readonly string[]>> }) {
    if (backend) this.backend = backend;
    if (opts?.perBossThemes !== undefined) this.perBossThemes = opts.perBossThemes;
    this.ids = { ...DIRECTOR_IDS, ...opts?.ids };
  }

  /** Every id this director can play (the manifest test checks them). */
  allSoundIds(): string[] {
    return Object.values(this.ids).flat();
  }

  /** The backend (AudioManager sets itself at construction; tests pass a fake). */
  use(backend: MusicBackend): void {
    this.backend = backend;
  }

  /** Id of the track playing (or about to), '' when none. */
  currentTrack(): string {
    return this.pending?.id ?? this.current?.id ?? '';
  }

  /** The stage the router loaded. Clears death, low health, goal and the final-blow dip. */
  setStage(ctx: StageContext | null): void {
    this.stage = ctx;
    this.dead = false;
    this.lowHealth = false;
    this.goalReached = false;
    this.finalBlow = false;
    this.introAmbience = false;
    this.desperate = false;
    this.nextTension = Infinity;
    this.applyMix(AUDIO_CONFIG.lowHealthReleaseSec);
  }

  /** A playMusic request: a legacy name ('z1', 'boss', 'act_clear', …) or a mus_ id. */
  request(name: string): void {
    const b = this.backend;
    if (!b) return;
    if (name === 'boss' || name === 'mus_boss') {
      this.bossApproach();
      return;
    }
    const id = b.resolveMusic(name);
    if (!id) return;
    const info = b.trackInfo(id);
    if (info && !info.loop) {
      this.playJingle(id, name === 'game_over' || id === 'mus_game_over' ? 'defeat' : this.state === 'final_blow' || this.state === 'victory' ? 'victory' : 'jingle');
      return;
    }
    this.crossfadeTo(id, MENU_TRACKS.includes(name) || MENU_TRACKS.includes(id) ? 'menu' : 'explore');
  }

  /** Arena ready, or `playMusic('boss')`: p1 muffled behind the door. Respawns dip back without a restart. */
  bossApproach(): void {
    const b = this.backend;
    if (!b) return;
    const [p1, p2] = this.bossPair();
    if (!this.stage?.bossId) {
      this.crossfadeTo(p1, 'boss_p1');
      return;
    }
    this.finalBlow = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    this.desperate = false;
    const playing = this.current && (this.current.id === p1 || this.current.id === p2);
    if (playing && !this.pending) {
      this.setState('boss_approach');
      this.applyMix(AUDIO_CONFIG.introFadeSec);
      return;
    }
    if (this.pending && (this.pending.id === p1 || this.pending.id === p2)) {
      this.pending.state = 'boss_approach';
      this.pending.mode = 'free';
      this.setState('boss_approach');
      this.applyMix(0);
      return;
    }
    b.requestLoad(p1);
    b.requestLoad(p2);
    this.setState('boss_approach');
    this.pending = this.makePending(p1, 'free', 'boss_approach', this.current ? AUDIO_CONFIG.crossfadeSec : 0.05, this.fallbackBoss(p1));
    this.applyMix(0);
    this.tryPending();
  }

  /** ArenaController.engage(): the approach fades, the intro sting plays, p1 starts on the downbeat after it. */
  bossIntro(): void {
    const b = this.backend;
    if (!b) return;
    const [p1] = this.bossPair();
    const now = b.now();
    this.finalBlow = false;
    this.introAmbience = true;
    this.fadeOutCurrent(AUDIO_CONFIG.introFadeSec);
    this.pending = null;
    b.requestLoad(p1);
    const sting = this.sting('intro', now);
    const end = now + (sting > 0 ? sting : AUDIO_CONFIG.introFadeSec);
    const t0 = Math.ceil(end / 0.05 - 1e-9) * 0.05;
    this.setState('boss_intro');
    this.pending = this.makePending(p1, 'grid', 'boss_p1', 0.01, this.fallbackBoss(p1));
    this.pending.gridStart = t0;
    this.pending.deadline = t0 + AUDIO_CONFIG.bossTrackWaitSec;
    this.applyMix(AUDIO_CONFIG.introFadeSec);
  }

  /** Boss phaseChanged(n): 2 swaps to p2 on a bar; 3+ adds tension hits (and a heartbeat when desperate). */
  bossPhase(n: number, desperate = false): void {
    const b = this.backend;
    if (!b) return;
    if (n >= 3) {
      if (this.state === 'boss_p1' || this.state === 'boss_intro' || this.state === 'boss_approach') this.bossPhase(2, desperate);
      this.desperate = desperate;
      this.setStateOrPending('boss_p3');
      this.scheduleTension();
      this.applyMix(AUDIO_CONFIG.lowHealthGlideSec);
      return;
    }
    if (n !== 2) return;
    if (this.state === 'boss_p2' || this.state === 'boss_p3') return;
    const [, p2] = this.bossPair();
    this.sting('riser', b.now());
    if (this.pending) {
      // Still waiting for p1: start straight into p2 on the same grid.
      this.pending.id = p2;
      this.pending.state = 'boss_p2';
      b.requestLoad(p2);
      if (this.state !== 'boss_intro') this.setState('boss_p2');
      this.tryPending();
      return;
    }
    if (this.current?.id === p2) {
      this.setState('boss_p2');
      return;
    }
    b.requestLoad(p2);
    this.pending = this.makePending(p2, 'swap', 'boss_p2', 0.01, '');
    this.tryPending();
  }

  /** Boss defeated: everything but the hit drops away. */
  bossFinalBlow(): void {
    const b = this.backend;
    if (!b) return;
    this.pending = null;
    this.finalBlow = true;
    this.nextTension = Infinity;
    this.setState('final_blow');
    this.applyMix(AUDIO_CONFIG.finalBlowSec);
  }

  /** Boss exploded: the defeat stinger; act_clear follows at the tally. */
  bossExploded(): void {
    const b = this.backend;
    if (!b) return;
    const now = b.now();
    if (this.current) {
      b.fadeTrack(this.current.handle, now, 0.05, AUDIO_CONFIG.finalBlowDb);
      b.stopTrack(this.current.handle, now + 0.06);
      this.current = null;
    }
    this.pending = null;
    this.nextTension = Infinity;
    this.desperate = false;
    this.sting('defeated', now);
    this.setState('victory');
    this.applyMix(0.05);
  }

  /** The player died: tracks dip and muffle, ambience dips. Cleared by setStage. */
  playerDied(): void {
    this.dead = true;
    this.applyMix(AUDIO_CONFIG.deathGlideSec);
  }

  /** The goal was reached: ambience dips; the music runs on to the jingle. */
  goal(): void {
    this.goalReached = true;
    this.applyMix(AUDIO_CONFIG.goalGlideSec);
  }

  /** Low health (0 tickets after a loss): lowpass and heartbeat. */
  setLowHealth(on: boolean): void {
    if (this.lowHealth === on) return;
    this.lowHealth = on;
    this.applyMix(on ? AUDIO_CONFIG.lowHealthGlideSec : AUDIO_CONFIG.lowHealthReleaseSec);
  }

  /** Fades every track out (hub exit). */
  fadeAll(sec = 0.3): void {
    this.fadeOutCurrent(sec);
    this.pending = null;
    this.nextTension = Infinity;
    this.setState('silent');
  }

  /** The Executive's final hit (P2): for now a quick fade. */
  tapeStop(): void {
    this.fadeAll(0.4);
  }

  /** Stops at once (Audio.stopMusic). */
  stop(): void {
    this.fadeAll(0);
  }

  /** A music duck: the deepest active one wins, 30 ms attack, 300 ms release. */
  duck(db: number, ms: number): void {
    const b = this.backend;
    if (!b || !(db < 0)) return;
    this.ducks.push({ db, until: b.now() + Math.max(0, ms) / 1000 });
    this.applyDuck();
  }

  /** Every frame: pending starts, the tension grid, duck releases, jingle ends. */
  update(): void {
    const b = this.backend;
    if (!b) return;
    const now = b.now();
    this.tryPending();
    if (this.ducks.length) {
      this.ducks = this.ducks.filter((d) => d.until > now);
      this.applyDuck();
    }
    const cur = this.current;
    if (cur && !cur.info.loop && cur.info.duration && now > cur.start + cur.info.duration + 0.1) this.current = null;
    if (this.state === 'boss_p3' && cur?.barLen && this.nextTension !== Infinity) {
      const period = AUDIO_CONFIG.tensionEveryBars * cur.barLen;
      while (now + 0.25 >= this.nextTension) {
        if (this.nextTension >= now) this.sting('tensionHit', this.nextTension);
        this.nextTension += period;
      }
    }
  }

  // --- internals ---

  /** The first id of a DIRECTOR_IDS slot the bank knows ('' when none). */
  private sound(slot: keyof typeof DIRECTOR_IDS): string {
    const ids: readonly string[] = this.ids[slot];
    return ids.find((id) => this.backend?.hasSound(id)) ?? '';
  }

  private sting(slot: keyof typeof DIRECTOR_IDS, when?: number): number {
    const id = this.sound(slot);
    return id && this.backend ? this.backend.playStinger(id, when) : 0;
  }

  private setState(s: MusicState): void {
    if (this.state === s) return;
    this.log.push(`${this.backend ? this.backend.now().toFixed(2) : '0'} ${this.state}→${s}`);
    if (this.log.length > 200) this.log.splice(0, 100);
    this.state = s;
  }

  private setStateOrPending(s: MusicState): void {
    if (this.pending) this.pending.state = s;
    if (this.state !== 'boss_intro' || !this.pending) this.setState(s);
  }

  /** [p1, p2] for the current boss: its own themes when enabled and shipped, else the shared pair. */
  bossPair(): [string, string] {
    const b = this.backend;
    const shared1 = b?.resolveMusic('boss') || 'mus_boss';
    const sharedP2 = b?.hasTrack('mus_boss_p2') ? 'mus_boss_p2' : shared1;
    const boss = this.stage?.bossId;
    if (b && boss && this.perBossThemes) {
      const p1 = `mus_boss_${boss}_p1`;
      const p2 = `mus_boss_${boss}_p2`;
      if (b.hasTrack(p1)) return [p1, b.hasTrack(p2) ? p2 : sharedP2];
    }
    return [shared1, sharedP2];
  }

  private fallbackBoss(id: string): string {
    const shared = this.backend?.resolveMusic('boss') || 'mus_boss';
    return id === shared ? '' : shared;
  }

  private makePending(id: string, mode: PendingMode, state: MusicState, fadeIn: number, fallback: string): Pending {
    return { id, mode, state, gridStart: 0, deadline: Infinity, fadeIn, fallback };
  }

  private crossfadeTo(id: string, state: MusicState): void {
    const b = this.backend!;
    this.finalBlow = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    if (this.pending?.id === id || (!this.pending && this.current?.id === id)) {
      if (this.pending) this.pending.state = state;
      this.setState(state);
      this.applyMix(AUDIO_CONFIG.lowHealthReleaseSec);
      return;
    }
    b.requestLoad(id);
    this.pending = this.makePending(id, 'free', state, this.current ? AUDIO_CONFIG.crossfadeSec : 0.05, '');
    this.setState(state);
    this.tryPending();
  }

  private playJingle(id: string, state: MusicState): void {
    const b = this.backend!;
    if (this.pending?.id === id || (!this.pending && this.current?.id === id)) return;
    this.fadeOutCurrent(AUDIO_CONFIG.jingleFadeSec);
    this.finalBlow = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    this.desperate = false;
    b.requestLoad(id);
    this.pending = this.makePending(id, 'free', state, 0.01, '');
    this.setState(state);
    this.applyMix(0.05);
    this.tryPending();
  }

  private fadeOutCurrent(sec: number): void {
    const b = this.backend;
    const cur = this.current;
    if (!b || !cur) return;
    const now = b.now();
    b.fadeTrack(cur.handle, now, Math.max(0, sec), -60, sec >= 1 ? 'equal' : 'linear');
    b.stopTrack(cur.handle, now + Math.max(0, sec) + 0.02);
    this.current = null;
  }

  /** The level a track should sit at now: its trim plus the strongest dip. */
  private trackDb(info: TrackInfo): number {
    let dip = 0;
    if (this.state === 'boss_approach') dip = Math.min(dip, AUDIO_CONFIG.introDipDb);
    if (this.dead) dip = Math.min(dip, AUDIO_CONFIG.deathTrackDb);
    if (this.finalBlow) dip = Math.min(dip, AUDIO_CONFIG.finalBlowDb);
    return info.gainDb + dip;
  }

  private wantedFilter(): number | null {
    let hz = Infinity;
    if (this.state === 'boss_approach') hz = Math.min(hz, AUDIO_CONFIG.approachLowpassHz);
    if (this.lowHealth) hz = Math.min(hz, this.stage?.bossId ? AUDIO_CONFIG.lowHealthHz.boss : AUDIO_CONFIG.lowHealthHz.act);
    if (this.dead) hz = Math.min(hz, AUDIO_CONFIG.deathFilterHz);
    return hz === Infinity ? null : hz;
  }

  private wantedAmbienceDb(): number {
    let db = 0;
    if (this.introAmbience) db = Math.min(db, AUDIO_CONFIG.bossIntroAmbienceDb);
    if (this.dead) db = Math.min(db, AUDIO_CONFIG.deathAmbienceDb);
    if (this.goalReached) db = Math.min(db, AUDIO_CONFIG.goalAmbienceDb);
    if (this.finalBlow) db = Math.min(db, AUDIO_CONFIG.finalBlowAmbienceDb);
    return db;
  }

  /** Pushes level, filter, ambience and heartbeat to the backend when they change. */
  private applyMix(glide: number): void {
    const b = this.backend;
    if (!b) return;
    const now = b.now();
    if (this.current) b.fadeTrack(this.current.handle, now, Math.max(0.001, glide), this.trackDb(this.current.info));
    const hz = this.wantedFilter();
    if (hz !== this.filterHz) {
      this.filterHz = hz;
      b.setFilter(hz, glide);
    }
    const amb = this.wantedAmbienceDb();
    if (amb !== this.ambienceDb) {
      this.ambienceDb = amb;
      b.setAmbienceDb(amb, glide);
    }
    const beat = this.lowHealth || (this.desperate && this.state === 'boss_p3');
    const rate = this.desperate && this.state === 'boss_p3' ? AUDIO_CONFIG.desperateHeartbeatRate : 1;
    if (beat !== this.heartbeat || (beat && rate !== this.heartbeatRate)) {
      this.heartbeat = beat;
      this.heartbeatRate = rate;
      b.setHeartbeat(beat, rate);
    }
  }

  private applyDuck(): void {
    const b = this.backend!;
    const deepest = this.ducks.reduce((m, d) => Math.min(m, d.db), 0);
    if (deepest === this.duckDb) return;
    const attack = deepest < this.duckDb;
    this.duckDb = deepest;
    b.setDuck(deepest, attack ? AUDIO_CONFIG.duckAttackSec : AUDIO_CONFIG.duckReleaseSec);
  }

  private scheduleTension(): void {
    const b = this.backend!;
    const cur = this.current;
    if (!cur?.barLen) {
      this.nextTension = Infinity;
      return;
    }
    const period = AUDIO_CONFIG.tensionEveryBars * cur.barLen;
    const now = b.now();
    const k = Math.ceil((now + AUDIO_CONFIG.minScheduleLead - cur.start) / period - 1e-9);
    this.nextTension = cur.start + Math.max(1, k) * period;
  }

  /** Starts the pending track when its buffer is ready (or falls back). */
  private tryPending(): void {
    const b = this.backend;
    const p = this.pending;
    if (!b || !p) return;
    const now = b.now();
    if (!b.bufferReady(p.id)) {
      const late = p.mode === 'grid' && now > p.deadline && p.fallback && b.bufferReady(p.fallback);
      if (b.bufferFailed(p.id) || late) {
        if (p.fallback && p.fallback !== p.id) {
          p.id = p.fallback;
          p.fallback = '';
          b.requestLoad(p.id);
          if (!b.bufferReady(p.id)) return;
        } else {
          // Nothing to play: the old track goes, silence after.
          this.pending = null;
          this.fadeOutCurrent(AUDIO_CONFIG.jingleFadeSec);
          return;
        }
      } else {
        return;
      }
    }
    const info = b.trackInfo(p.id) ?? { loop: true, gainDb: 0 };
    const barLen = barLength(info);
    const loopLen = loopLength(info);
    const lead = AUDIO_CONFIG.minScheduleLead;
    let when = now + lead;
    let offset = 0;
    let fadeIn = p.fadeIn;
    const old = this.current;
    if (p.mode === 'grid') {
      if (p.gridStart >= now + lead || !barLen) when = Math.max(p.gridStart, now + lead);
      else when = nextBar(now, lead, p.gridStart, barLen, 0);
    } else if (p.mode === 'swap' && old?.barLen && barLen) {
      when = nextBar(now, lead, old.start, old.barLen, old.loopLen);
      if (when - now < AUDIO_CONFIG.minSwapAhead) when += old.barLen;
      // p1 and p2 share the bar grid: continue the phrase, modulo the new track's own loop.
      const ll = loopLen || old.loopLen;
      offset = ll > 0 ? (((when - old.start) % ll) + ll) % ll : 0;
      fadeIn = 0.01;
    } else if (p.mode === 'swap') {
      fadeIn = AUDIO_CONFIG.crossfadeSec;
    }
    const startState = p.state;
    this.pending = null;
    if (startState !== this.state && !(this.state === 'boss_p3' && startState === 'boss_p2')) this.setState(startState);
    const info2: TrackInfo = info;
    const target = this.trackDb(info2);
    const handle = b.startTrack(p.id, when, offset, target, fadeIn);
    if (old) {
      if (p.mode === 'swap' && old.barLen) {
        const quarterBeat = old.barLen / (old.info.beatsPerBar ?? 4) / 4;
        b.fadeTrack(old.handle, when, quarterBeat, -60);
        b.stopTrack(old.handle, when + quarterBeat + 0.02);
      } else {
        const dur = Math.max(0.01, fadeIn);
        b.fadeTrack(old.handle, when, dur, -60, dur >= 1 ? 'equal' : 'linear');
        b.stopTrack(old.handle, when + dur + 0.02);
      }
    }
    if (p.mode === 'swap') this.sting('phaseHit', when);
    this.current = handle === null ? null : { id: p.id, handle, start: when - offset, info: info2, barLen, loopLen };
    if (this.state === 'boss_p3') this.scheduleTension();
    this.applyMix(AUDIO_CONFIG.lowHealthReleaseSec);
  }
}
