// Music director (docs/audio/SOUND_ARCHITECTURE.md §2.8): which track plays, when it changes and
// how the mix reacts (boss intro, bar-quantised phase swap, final blow, death, low health, goal,
// stingers and ducking). Pure logic over a MusicBackend, so tests drive it with a fake clock;
// AudioManager (src/core/audio.ts) implements the backend on the AudioContext clock.
//
// States: menu → explore → boss_approach → boss_intro → boss_p1 → boss_p2 → boss_p3 →
// final_blow → victory; defeat and jingle for the one-shot tracks; silent before anything plays.
//
// Rules this file keeps:
// - It never throws: every backend call is guarded, and every public method catches too.
// - update() runs every frame and allocates nothing (fixed duck and stinger slots, no closures).
// - Bar grids come from the track's real loop length (trackTiming), never from a stale bpm.

import { AUDIO_CONFIG, DIRECTOR_IDS, DUCK } from './audio_config';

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
  /** The low-health / desperation heartbeat loop (silent while its file is missing). */
  setHeartbeat(on: boolean, rate: number): void;
}

/** The director's own timing constants (AUDIO_CONFIG holds the shared mix levels). */
export const MUSIC_TIMING = {
  /** A decoded length within this of bpm × bars is the same loop (encoder padding) (s). */
  loopToleranceSec: 0.1,
  /** The intro sting's downbeat grid: p1 starts on the next multiple of this after the sting (s). */
  introGridSec: 0.05,
  /** Quantised transitions land on the next bar at least this far ahead (s) (AUDIO_SPEC §9). */
  barLeadSec: 0.1,
  /** When that bar is further away than this, the next beat instead (s) (§9). */
  barMaxWaitSec: 2.5,
  /** Phase-2 swap: equal-power crossfade from the bar (s) (§9). */
  swapFadeSec: 0.4,
  /** A swap or late start with no tempo data: equal-power crossfade instead of a grid (s) (§9). */
  noGridFadeSec: 1.5,
  /** How long a boss's own p2 may be late before the shared p2 takes over (s). */
  swapWaitSec: 2,
  /** A track requested while a jingle plays starts at the jingle's end if that is this close (s). */
  jingleTailMaxSec: 1.5,
  /** Final-blow near-silence (§9): music and ambience to finalBlowDb in finalBlowAttackSec, held for
   *  finalBlowHoldSec (nothing else from the director sounds in it), then released over
   *  finalBlowReleaseSec. The boss track does not come back: it runs out over the release. */
  finalBlowDb: -30,
  finalBlowAttackSec: 0.01,
  finalBlowHoldSec: 0.22,
  finalBlowReleaseSec: 0.3,
  /** The Executive's tape stop: its track runs down over this (s). */
  tapeStopSec: 0.4,
  /** Two stingers closer than one beat are spread; without a tempo, closer than this (s). */
  stingerGapSec: 0.4,
  /** A queued stinger later than this past its time is dropped (s). */
  stingerStaleSec: 0.5,
  /** Tension hits are queued this far ahead of their bar (s). */
  tensionLookaheadSec: 0.25,
  /** Soft tension (comfortMotion): a hit every this many bars, with no duck. */
  softTensionEveryBars: 16,
} as const;

/** One state change, for `window.__audioLog` (AUDIO_SPEC §9). */
export interface MusicTransition {
  t: number;
  from: MusicState;
  to: MusicState;
  reason: string;
}

/** Real timing of a track: loop length (s), bars in it, bar and beat length (s; null without tempo). */
export interface TrackTiming {
  loopLen: number;
  bars: number;
  barLen: number | null;
  beatLen: number | null;
}

/**
 * The loop and bar grid a track really plays on. The loop is `loopSeconds` when authored, else the
 * decoded length (bpm × bars when it agrees within loopToleranceSec, so encoder padding is ignored;
 * never longer than the buffer), else bpm × bars. The bar is loop / bars, so a stale bpm never
 * moves a bar line; without bars the count is derived from the bpm; without either there is no grid.
 */
export function trackTiming(info: TrackInfo | null, out?: TrackTiming): TrackTiming {
  const o = out ?? { loopLen: 0, bars: 0, barLen: null, beatLen: null };
  const bpb = info?.beatsPerBar && info.beatsPerBar > 0 ? info.beatsPerBar : 4;
  const bpm = info?.bpm && Number.isFinite(info.bpm) && info.bpm > 0 ? info.bpm : 0;
  const nominalBar = bpm ? (bpb * 60) / bpm : 0;
  let bars = info?.bars && Number.isFinite(info.bars) && info.bars > 0 ? Math.round(info.bars) : 0;
  const nominal = nominalBar && bars ? nominalBar * bars : 0;
  const dur = info?.duration && Number.isFinite(info.duration) && info.duration > 0 ? info.duration : 0;
  const authored = info?.loopSeconds && Number.isFinite(info.loopSeconds) && info.loopSeconds > 0 ? info.loopSeconds : 0;
  const tol = MUSIC_TIMING.loopToleranceSec;
  let loop = 0;
  if (authored) loop = dur ? Math.min(authored, dur) : authored;
  else if (dur) loop = nominal && nominal <= dur && dur - nominal <= tol ? nominal : dur;
  else loop = nominal;
  if (!bars && nominalBar && loop) bars = Math.max(1, Math.round(loop / nominalBar));
  o.loopLen = loop;
  o.bars = bars;
  o.barLen = bars && loop ? loop / bars : nominalBar || null;
  o.beatLen = o.barLen ? o.barLen / bpb : null;
  return o;
}

/** Bar length (s) a track really plays on, else null. */
export function barLength(info: TrackInfo | null): number | null {
  return trackTiming(info).barLen;
}

/** Loop length (s) a track really plays on (trackTiming). */
export function loopLength(info: TrackInfo | null): number {
  return trackTiming(info).loopLen;
}

const mod = (a: number, b: number): number => ((a % b) + b) % b;

/**
 * The next bar boundary at least `lead` ahead of now, on a grid whose bar 0 is `trackStart`
 * (§2.8): pos = (now + lead − start) mod loop; tNext = now + lead + (bar − pos mod bar) mod bar.
 */
export function nextBar(now: number, lead: number, trackStart: number, barLen: number, loopLen: number): number {
  const raw = now + lead - trackStart;
  const pos = loopLen > 0 ? mod(raw, loopLen) : raw;
  let t = now + lead + mod(barLen - mod(pos, barLen), barLen);
  // Float noise right on a boundary would push a whole bar late.
  if (t - (now + lead) > barLen - 1e-6) t -= barLen;
  return t;
}

/** First multiple of `step` from `start` at or after `t`. */
function nextGrid(t: number, start: number, step: number): number {
  return start + Math.ceil((t - start) / step - 1e-6) * step;
}

const SILENT_DB = -60;
const DEFAULT_INFO: TrackInfo = Object.freeze({ loop: true, gainDb: 0 });
const MAX_DUCKS = 8;
const MAX_STINGERS = 6;

interface Playing {
  id: string;
  handle: TrackHandle;
  /** Backend time of the track's position 0. */
  start: number;
  /** Backend time it was scheduled to start sounding. */
  startsAt: number;
  info: TrackInfo;
  loopLen: number;
  bars: number;
  /** Bar and beat length (s) when the track has tempo data. */
  barLen: number | null;
  beatLen: number | null;
  /** The level last sent to the backend (dB). */
  levelDb: number;
}

type PendingMode = 'free' | 'grid' | 'swap' | 'bar';

interface Pending {
  id: string;
  mode: PendingMode;
  /** State entered when it starts. */
  state: MusicState;
  /** Grid start (bar 0) for 'grid'. */
  gridStart: number;
  /** After this, give up waiting and take the fallback ('grid', 'swap'). */
  deadline: number;
  fadeIn: number;
  /** Fallback track id when this one fails or is late. */
  fallback: string;
}

const MENU_TRACKS = ['title', 'zone_select', 'mus_title', 'mus_zone_select'];

type Slot = keyof typeof DIRECTOR_IDS;

export class MusicDirector {
  state: MusicState = 'silent';
  /** State transitions, for the playtest log ("t from→to reason"). */
  readonly log: string[] = [];
  /** The same transitions as entries (last 200), for `window.__audioLog`. */
  readonly transitions: MusicTransition[] = [];
  /** Called on every transition. Engine-owned: AudioManager sets it (feeds `window.__audioLog` under ?audiolog=1). */
  onTransition: ((e: MusicTransition) => void) | null = null;
  /** comfortMotion: phase-3 tension hits half as often and without a duck. */
  softTension = false;
  /** Backend or internal errors swallowed (each one also leaves `lastFault`). */
  faults = 0;
  lastFault = '';
  private backend: MusicBackend | null = null;
  private stage: StageContext | null = null;
  private current: Playing | null = null;
  /** The last track handed a fade-out (killed at once by the final blow). */
  private outgoing: TrackHandle | null = null;
  private pending: Pending | null = null;
  private lastNow = 0;
  private dead = false;
  private lowHealth = false;
  private goalReached = false;
  private finalBlow = false;
  private finalBlowAt = 0;
  private finalDropSec = 0;
  /** While a soft (comfortMotion) stinger is handed over: the backend's duck is ignored. */
  private softSting = false;
  private finalGapDone = false;
  private victoryPlayed = false;
  private introAmbience = false;
  private desperate = false;
  private nextTension = Infinity;
  private filterHz: number | null = null;
  private ambienceDb = 0;
  private heartbeat = false;
  private heartbeatRate = 1;
  // Ducks: fixed slots, deepest active wins.
  private readonly duckLevel = new Float64Array(MAX_DUCKS);
  private readonly duckFrom = new Float64Array(MAX_DUCKS);
  private readonly duckUntil = new Float64Array(MAX_DUCKS);
  /** 1 for a stinger's duck (§9 envelope), 0 for an impact's. */
  private readonly duckSting = new Uint8Array(MAX_DUCKS);
  private duckIsSting = false;
  private duckCount = 0;
  private duckDb = 0;
  /** While a stinger is being handed to the backend: its start, so its duck starts with it. */
  private stingAt = -1;
  private duckSeen = false;
  // Stinger queue: fixed slots.
  private readonly qId: string[] = new Array<string>(MAX_STINGERS).fill('');
  private readonly qWhen = new Float64Array(MAX_STINGERS);
  private readonly qDuck = new Float64Array(MAX_STINGERS);
  private qCount = 0;
  private lastStingWhen = -Infinity;

  /** Each boss plays its own p1/p2 (AUDIO_CONFIG.perBossThemes); false = the shared pair. */
  perBossThemes: boolean = AUDIO_CONFIG.perBossThemes;

  /** The ids each sound slot may use (DIRECTOR_IDS; tests may override). */
  readonly ids: Record<Slot, readonly string[]>;

  constructor(backend?: MusicBackend, opts?: { perBossThemes?: boolean; softTension?: boolean; ids?: Partial<Record<Slot, readonly string[]>> }) {
    if (backend) this.backend = backend;
    if (opts?.softTension !== undefined) this.softTension = opts.softTension;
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

  /** The stage the router loaded. Clears death, low health, goal, the final blow and queued stingers. */
  setStage(ctx: StageContext | null): void {
    try {
      this.stage = ctx;
      this.dead = false;
      this.lowHealth = false;
      this.goalReached = false;
      this.finalBlow = false;
      this.victoryPlayed = false;
      this.introAmbience = false;
      this.desperate = false;
      this.nextTension = Infinity;
      this.clearStingers();
      // Releases death (and low health) back to the plain mix.
      this.applyMix(DUCK.death.releaseSec);
    } catch (e) {
      this.fault('setStage', e);
    }
  }

  /** A playMusic request: a legacy name ('z1', 'boss', 'act_clear', …), a mus_ id or a stg_ id. */
  request(name: string): void {
    try {
      this.doRequest(name);
    } catch (e) {
      this.fault('request', e);
    }
  }

  /** Arena ready, or `playMusic('boss')`: p1 muffled behind the door. Respawns dip back without a restart. */
  bossApproach(): void {
    try {
      this.doBossApproach();
    } catch (e) {
      this.fault('bossApproach', e);
    }
  }

  /** ArenaController.engage(): the approach fades, the intro sting plays, p1 starts on the downbeat after it. */
  bossIntro(): void {
    try {
      this.doBossIntro();
    } catch (e) {
      this.fault('bossIntro', e);
    }
  }

  /** Boss phaseChanged(n): 2 swaps to p2 on a bar; 3+ adds tension hits (and a heartbeat when desperate). */
  bossPhase(n: number, desperate = false): void {
    try {
      this.doBossPhase(n, desperate);
    } catch (e) {
      this.fault('bossPhase', e);
    }
  }

  /** Boss defeated: music and ambience drop to near silence for finalBlowHoldSec; nothing else from the director sounds in it. */
  bossFinalBlow(): void {
    try {
      this.doFinalBlow(MUSIC_TIMING.finalBlowAttackSec);
    } catch (e) {
      this.fault('bossFinalBlow', e);
    }
  }

  /** Boss exploded: the victory stinger (never inside the final-blow gap); act_clear follows at the tally. */
  bossExploded(): void {
    try {
      this.doBossExploded();
    } catch (e) {
      this.fault('bossExploded', e);
    }
  }

  /** The player died: tracks dip and muffle, ambience dips, the heartbeat stops. Cleared by setStage. */
  playerDied(): void {
    try {
      this.dead = true;
      this.applyMix(AUDIO_CONFIG.deathGlideSec);
    } catch (e) {
      this.fault('playerDied', e);
    }
  }

  /** The goal was reached: ambience dips; the music runs on to the jingle. */
  goal(): void {
    try {
      this.goalReached = true;
      this.applyMix(AUDIO_CONFIG.goalGlideSec);
    } catch (e) {
      this.fault('goal', e);
    }
  }

  /** Low health (0 tickets after a loss): lowpass and heartbeat, gliding in and out. */
  setLowHealth(on: boolean): void {
    try {
      if (this.lowHealth === on) return;
      // Nothing to warn about once the boss is down or the act is over.
      if (on && (this.finalBlow || this.state === 'victory' || this.state === 'jingle' || this.state === 'defeat')) return;
      this.lowHealth = on;
      this.applyMix(on ? AUDIO_CONFIG.lowHealthGlideSec : AUDIO_CONFIG.lowHealthReleaseSec);
    } catch (e) {
      this.fault('setLowHealth', e);
    }
  }

  /** Fades every track out (hub exit); low health and queued stingers go too. */
  fadeAll(sec = 0.3): void {
    try {
      const now = this.bNow();
      this.fadeOutCurrent(now, sec);
      this.killOutgoing(now, sec);
      this.pending = null;
      this.nextTension = Infinity;
      this.lowHealth = false;
      this.clearStingers();
      this.setState('silent', 'fadeAll');
      this.applyMix(Math.max(0.01, sec));
    } catch (e) {
      this.fault('fadeAll', e);
    }
  }

  /**
   * The Executive's final hit: the tracks run down over tapeStopSec. Part of the final blow → victory
   * path: after bossFinalBlow it only shapes the drop; on its own it starts the final blow.
   */
  tapeStop(): void {
    try {
      if (this.finalBlow) {
        const now = this.bNow();
        if (this.current) {
          this.bFade(this.current.handle, now, MUSIC_TIMING.tapeStopSec, SILENT_DB, 'linear');
          this.current.levelDb = SILENT_DB;
        }
        this.finalDropSec = Math.max(this.finalDropSec, MUSIC_TIMING.tapeStopSec);
        return;
      }
      this.doFinalBlow(MUSIC_TIMING.tapeStopSec);
    } catch (e) {
      this.fault('tapeStop', e);
    }
  }

  /** Stops at once (Audio.stopMusic). */
  stop(): void {
    this.fadeAll(0);
  }

  /**
   * A music duck held for `ms`; the deepest active one wins (never multiplied). `sting` = a stinger's
   * duck: DUCK.stinger's envelope (50 ms attack, 500 ms release), else DUCK.impact's. Called by the
   * backend for stingers and entries with `duck`; a stinger the director itself hands to the backend
   * counts as a stinger anyway, and its duck starts with it rather than now.
   */
  duck(db: number, ms: number, sting?: boolean): void {
    try {
      if (!(db < 0) || !this.backend) return;
      const now = this.bNow();
      const handing = this.stingAt >= 0;
      const from = handing ? Math.max(now, this.stingAt) : now;
      this.duckSeen = true;
      if (handing && this.softSting) return;
      this.addDuck(db, from, from + Math.max(0, Number.isFinite(ms) ? ms : 0) / 1000, handing || sting === true);
      this.applyDuck(now);
    } catch (e) {
      this.fault('duck', e);
    }
  }

  /** Every frame: pending starts, queued stingers, the tension grid, the final-blow gap, ducks, jingle ends. */
  update(): void {
    try {
      if (!this.backend) return;
      const now = this.bNow();
      this.tryPending(now);
      this.tickFinalBlow(now);
      this.tickTension(now);
      this.flushStingers(now);
      this.applyDuck(now);
      const cur = this.current;
      if (cur && !cur.info.loop && cur.info.duration && now > cur.start + cur.info.duration + 0.1) this.current = null;
    } catch (e) {
      this.fault('update', e);
    }
  }

  /** [p1, p2] for the current boss: its own themes when enabled and shipped, else the shared pair. */
  bossPair(): [string, string] {
    const [shared1, sharedP2] = this.sharedPair();
    const boss = this.stage?.bossId;
    if (this.backend && boss && this.perBossThemes) {
      const p1 = `mus_boss_${boss}_p1`;
      const p2 = `mus_boss_${boss}_p2`;
      if (this.bHasTrack(p1)) return [p1, this.bHasTrack(p2) ? p2 : sharedP2];
    }
    return [shared1, sharedP2];
  }

  // --- event bodies ---

  private doRequest(name: string): void {
    if (!this.backend) return;
    if (name === 'boss' || name === 'mus_boss') {
      this.doBossApproach();
      return;
    }
    const id = this.bResolve(name);
    if (!id) return;
    if (id.startsWith('stg_')) {
      // A stinger never touches the tracks: it queues and ducks.
      this.enqueue(id, this.bNow(), DUCK.stinger.db);
      this.flushStingers(this.bNow());
      return;
    }
    const info = this.bInfo(id);
    if (info && !info.loop) {
      this.playJingle(id, name === 'game_over' || id === 'mus_game_over' ? 'defeat' : this.state === 'final_blow' || this.state === 'victory' ? 'victory' : 'jingle');
      return;
    }
    this.crossfadeTo(id, MENU_TRACKS.includes(name) || MENU_TRACKS.includes(id) ? 'menu' : 'explore', this.current?.barLen ? 'bar' : 'free');
  }

  private doBossApproach(): void {
    if (!this.backend) return;
    const [p1, p2] = this.bossPair();
    if (!this.stage?.bossId) {
      this.crossfadeTo(p1, 'boss_p1', this.current?.barLen ? 'bar' : 'free');
      return;
    }
    this.finalBlow = false;
    this.victoryPlayed = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    this.desperate = false;
    const shared = this.sharedPair();
    const isBoss = (id: string | undefined) => !!id && (id === p1 || id === p2 || id === shared[0] || id === shared[1]);
    if (this.current && isBoss(this.current.id) && !this.pending) {
      this.setState('boss_approach', 'bossApproach: respawn');
      this.applyMix(AUDIO_CONFIG.introFadeSec);
      return;
    }
    if (this.pending && isBoss(this.pending.id)) {
      this.pending.state = 'boss_approach';
      this.pending.mode = this.current?.barLen ? 'bar' : 'free';
      this.setState('boss_approach', 'bossApproach');
      this.applyMix(0);
      return;
    }
    this.bLoad(p1);
    this.bLoad(p2);
    this.setState('boss_approach', 'bossApproach');
    // Level → arena: the muffled theme lands on the outgoing track's bar line.
    const mode: PendingMode = this.current?.barLen ? 'bar' : 'free';
    this.pending = this.makePending(p1, mode, 'boss_approach', this.current ? AUDIO_CONFIG.crossfadeSec : 0.05, this.fallbackBoss(p1));
    this.applyMix(0);
    this.tryPending(this.bNow());
  }

  private doBossIntro(): void {
    if (!this.backend) return;
    const [p1] = this.bossPair();
    const now = this.bNow();
    this.finalBlow = false;
    this.victoryPlayed = false;
    this.introAmbience = true;
    this.fadeOutCurrent(now, AUDIO_CONFIG.introFadeSec);
    this.pending = null;
    this.bLoad(p1);
    // The intro sting is the anchor: it plays at once. Without its file the beat still breathes.
    const sting = this.playNow('intro', now, AUDIO_CONFIG.introDipDb);
    const end = now + (sting > 0 ? sting : AUDIO_CONFIG.introStingFallbackSec);
    const step = MUSIC_TIMING.introGridSec;
    const t0 = Math.ceil(end / step - 1e-9) * step;
    this.setState('boss_intro', 'bossIntro');
    this.pending = this.makePending(p1, 'grid', 'boss_p1', 0.01, this.fallbackBoss(p1));
    this.pending.gridStart = t0;
    this.pending.deadline = t0 + AUDIO_CONFIG.bossTrackWaitSec;
    this.applyMix(AUDIO_CONFIG.introFadeSec);
  }

  private doBossPhase(n: number, desperate: boolean): void {
    if (!this.backend) return;
    if (this.finalBlow) return;
    if (n >= 3) {
      if (this.state === 'boss_p1' || this.state === 'boss_intro' || this.state === 'boss_approach') this.doBossPhase(2, desperate);
      this.desperate = desperate;
      this.setStateOrPending('boss_p3', `bossPhase(${n})`);
      this.scheduleTension(this.bNow());
      this.applyMix(AUDIO_CONFIG.lowHealthGlideSec);
      return;
    }
    if (n !== 2) return;
    if (this.state === 'boss_p2' || this.state === 'boss_p3') return;
    if (this.pending?.mode === 'swap') return;
    const now = this.bNow();
    this.enqueue(this.sound('riser'), now, DUCK.stinger.db);
    this.flushStingers(now);
    const p = this.pending;
    if (p) {
      // Still waiting for p1: start straight into p2 on the same grid.
      const p2 = this.phase2For(p.id);
      p.id = p2;
      p.fallback = this.sharedP2Fallback(p2);
      p.state = 'boss_p2';
      this.bLoad(p2);
      if (this.state !== 'boss_intro') this.setState('boss_p2', 'bossPhase(2): p1 still loading');
      this.tryPending(now);
      return;
    }
    const p2 = this.phase2For(this.current?.id ?? '');
    if (this.current?.id === p2) {
      this.setState('boss_p2', 'bossPhase(2): same track');
      return;
    }
    this.bLoad(p2);
    const fb = this.sharedP2Fallback(p2);
    if (fb) this.bLoad(fb);
    this.pending = this.makePending(p2, 'swap', 'boss_p2', 0.01, fb);
    this.pending.deadline = now + MUSIC_TIMING.swapWaitSec;
    this.tryPending(now);
  }

  private doFinalBlow(dropSec: number): void {
    if (!this.backend) return;
    const now = this.bNow();
    this.pending = null;
    this.clearStingers();
    this.killOutgoing(now, dropSec);
    this.finalBlow = true;
    this.finalBlowAt = now;
    this.finalDropSec = dropSec;
    this.finalGapDone = false;
    this.victoryPlayed = false;
    this.lowHealth = false;
    this.nextTension = Infinity;
    this.setState('final_blow', dropSec >= MUSIC_TIMING.tapeStopSec ? 'tapeStop' : 'bossFinalBlow');
    if (this.current && this.current.startsAt > now) {
      // Scheduled (a phase swap) but not heard yet: it never starts.
      this.bFade(this.current.handle, now, 0.001, SILENT_DB);
      this.bStop(this.current.handle, now + 0.01);
      this.current = null;
    }
    if (this.current) {
      // A tape stop runs right down; the plain final blow holds at near silence.
      const to = dropSec >= MUSIC_TIMING.tapeStopSec ? SILENT_DB : MUSIC_TIMING.finalBlowDb;
      this.bFade(this.current.handle, now, Math.max(0.001, dropSec), to, 'linear');
      this.current.levelDb = to;
    }
    this.applyMix(dropSec);
  }

  private doBossExploded(): void {
    if (!this.backend) return;
    const now = this.bNow();
    if (this.current) {
      this.bFade(this.current.handle, now, 0.05, SILENT_DB);
      this.bStop(this.current.handle, now + 0.06);
      this.current = null;
    }
    this.killOutgoing(now, 0.05);
    this.pending = null;
    this.nextTension = Infinity;
    this.desperate = false;
    this.lowHealth = false;
    if (!this.victoryPlayed) {
      this.victoryPlayed = true;
      const at = this.finalBlow ? Math.max(now, this.finalBlowAt + MUSIC_TIMING.finalBlowHoldSec) : now;
      this.enqueue(this.sound('defeated'), at, DUCK.stinger.db);
      this.flushStingers(now);
    }
    this.setState('victory', 'bossExploded');
    this.applyMix(0.05);
  }

  // --- internals ---

  private fault(where: string, e?: unknown): void {
    this.faults++;
    this.lastFault = where;
    if (this.faults <= 5) {
      this.log.push(`fault ${where}${e instanceof Error ? `: ${e.message}` : ''}`);
      if (this.log.length > 200) this.log.splice(0, 100);
    }
  }

  /** The first id of a DIRECTOR_IDS slot the bank knows ('' when none: the slot is silent). */
  private sound(slot: Slot): string {
    const ids: readonly string[] = this.ids[slot];
    for (let i = 0; i < ids.length; i++) if (this.bHasSound(ids[i]!)) return ids[i]!;
    return '';
  }

  private setState(s: MusicState, reason: string): void {
    if (this.state === s) return;
    const t = this.bNow();
    const from = this.state;
    this.state = s;
    this.log.push(`${t.toFixed(2)} ${from}→${s} ${reason}`);
    if (this.log.length > 200) this.log.splice(0, 100);
    const e: MusicTransition = { t, from, to: s, reason };
    this.transitions.push(e);
    if (this.transitions.length > 200) this.transitions.splice(0, 100);
    const cb = this.onTransition;
    if (cb) {
      try {
        cb(e);
      } catch (err) {
        this.fault('onTransition', err);
      }
    }
  }

  private setStateOrPending(s: MusicState, reason: string): void {
    if (this.pending) this.pending.state = s;
    if (this.state !== 'boss_intro' || !this.pending) this.setState(s, reason);
  }

  /** [shared p1, shared p2]: `mus_boss` (legacy `boss`) and `mus_boss_p2` when shipped. */
  private sharedPair(): [string, string] {
    const shared1 = this.bResolve('boss') || 'mus_boss';
    return [shared1, this.bHasTrack('mus_boss_p2') ? 'mus_boss_p2' : shared1];
  }

  /** The p2 that follows `from`: the boss's own, or the shared one when p1 fell back to the shared theme. */
  private phase2For(from: string): string {
    const [p1, p2] = this.bossPair();
    const [shared1, sharedP2] = this.sharedPair();
    if (from && from === shared1 && p1 !== shared1) return sharedP2;
    return p2;
  }

  private sharedP2Fallback(id: string): string {
    const [, sharedP2] = this.sharedPair();
    return sharedP2 !== id && this.bHasTrack(sharedP2) ? sharedP2 : '';
  }

  private fallbackBoss(id: string): string {
    const shared = this.bResolve('boss') || 'mus_boss';
    return id === shared ? '' : shared;
  }

  private makePending(id: string, mode: PendingMode, state: MusicState, fadeIn: number, fallback: string): Pending {
    return { id, mode, state, gridStart: 0, deadline: Infinity, fadeIn, fallback };
  }

  private crossfadeTo(id: string, state: MusicState, mode: PendingMode): void {
    this.finalBlow = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    if (this.pending?.id === id || (!this.pending && this.current?.id === id)) {
      if (this.pending) this.pending.state = state;
      this.setState(state, `request ${id}: same track`);
      this.applyMix(AUDIO_CONFIG.lowHealthReleaseSec);
      return;
    }
    this.bLoad(id);
    this.pending = this.makePending(id, mode, state, this.current ? AUDIO_CONFIG.crossfadeSec : 0.05, '');
    this.setState(state, `request ${id}`);
    this.tryPending(this.bNow());
  }

  private playJingle(id: string, state: MusicState): void {
    if (this.pending?.id === id || (!this.pending && this.current?.id === id)) return;
    const now = this.bNow();
    this.fadeOutCurrent(now, AUDIO_CONFIG.jingleFadeSec);
    this.finalBlow = false;
    this.introAmbience = false;
    this.nextTension = Infinity;
    this.desperate = false;
    this.lowHealth = false;
    this.bLoad(id);
    this.pending = this.makePending(id, 'free', state, 0.01, '');
    this.setState(state, `jingle ${id}`);
    this.applyMix(0.05);
    this.tryPending(now);
  }

  private fadeOutCurrent(now: number, sec: number): void {
    const cur = this.current;
    if (!cur) return;
    const d = Math.max(0, sec);
    this.bFade(cur.handle, now, d, SILENT_DB, d >= 1 ? 'equal' : 'linear');
    this.bStop(cur.handle, now + d + 0.02);
    this.outgoing = cur.handle;
    this.current = null;
  }

  /** The track still fading out goes now (final blow, explosion, hub exit). */
  private killOutgoing(now: number, sec: number): void {
    if (this.outgoing === null) return;
    const d = Math.max(0.001, Math.min(sec, AUDIO_CONFIG.jingleFadeSec));
    this.bFade(this.outgoing, now, d, SILENT_DB);
    this.bStop(this.outgoing, now + d + 0.02);
    this.outgoing = null;
  }

  /** The level a track should sit at now: its trim plus the strongest dip. */
  private trackDb(info: TrackInfo): number {
    let dip = 0;
    if (this.state === 'boss_approach') dip = Math.min(dip, AUDIO_CONFIG.introDipDb);
    if (this.dead) dip = Math.min(dip, AUDIO_CONFIG.deathTrackDb);
    if (this.finalBlow) return this.current?.levelDb === SILENT_DB ? SILENT_DB : MUSIC_TIMING.finalBlowDb;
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
    if (this.finalBlow && !this.finalGapDone) db = Math.min(db, MUSIC_TIMING.finalBlowDb);
    return db;
  }

  /** Pushes level, filter, ambience and heartbeat to the backend when they change. */
  private applyMix(glide: number): void {
    if (!this.backend) return;
    const now = this.bNow();
    const cur = this.current;
    if (cur) {
      const db = this.trackDb(cur.info);
      // Only on a change: a fresh track's own fade-in is never cut short.
      if (db !== cur.levelDb) {
        cur.levelDb = db;
        this.bFade(cur.handle, now, Math.max(0.001, glide), db);
      }
    }
    const hz = this.wantedFilter();
    if (hz !== this.filterHz) {
      this.filterHz = hz;
      this.bFilter(hz, glide);
    }
    const amb = this.wantedAmbienceDb();
    if (amb !== this.ambienceDb) {
      this.ambienceDb = amb;
      this.bAmbience(amb, glide);
    }
    const desperateBeat = this.desperate && this.state === 'boss_p3';
    const beat = (this.lowHealth && !this.dead && !this.finalBlow) || desperateBeat;
    const rate = desperateBeat ? AUDIO_CONFIG.desperateHeartbeatRate : 1;
    if (beat !== this.heartbeat || (beat && rate !== this.heartbeatRate)) {
      this.heartbeat = beat;
      this.heartbeatRate = rate;
      this.bHeartbeat(beat, rate);
    }
  }

  // --- ducks ---

  private addDuck(db: number, from: number, until: number, sting: boolean): void {
    let i = this.duckCount;
    if (i >= MAX_DUCKS) {
      // Full: the one ending soonest makes room.
      i = 0;
      for (let k = 1; k < MAX_DUCKS; k++) if (this.duckUntil[k]! < this.duckUntil[i]!) i = k;
    } else this.duckCount++;
    this.duckLevel[i] = db;
    this.duckFrom[i] = from;
    this.duckUntil[i] = until;
    this.duckSting[i] = sting ? 1 : 0;
  }

  /**
   * The deepest active duck wins (never multiplied). It starts its attack early so a stinger lands
   * on the ducked bed. Stinger ducks use the §9 envelope (50 ms / 500 ms), impact ducks AUDIO_CONFIG's.
   */
  private applyDuck(now: number): void {
    let deepest = 0;
    let sting = false;
    let n = this.duckCount;
    for (let i = 0; i < n; ) {
      if (this.duckUntil[i]! <= now) {
        n--;
        this.duckLevel[i] = this.duckLevel[n]!;
        this.duckFrom[i] = this.duckFrom[n]!;
        this.duckUntil[i] = this.duckUntil[n]!;
        this.duckSting[i] = this.duckSting[n]!;
        continue;
      }
      const isSting = this.duckSting[i] === 1;
      const attackSec = isSting ? DUCK.stinger.attackSec : DUCK.impact.attackSec;
      if (this.duckFrom[i]! - attackSec <= now && this.duckLevel[i]! < deepest) {
        deepest = this.duckLevel[i]!;
        sting = isSting;
      }
      i++;
    }
    this.duckCount = n;
    if (deepest === this.duckDb) return;
    const attack = deepest < this.duckDb;
    // Attack with the new deepest duck's envelope; release with the one that ended.
    const useSting = attack ? sting : this.duckIsSting;
    this.duckDb = deepest;
    this.duckIsSting = sting;
    const sec = useSting
      ? attack
        ? DUCK.stinger.attackSec
        : DUCK.stinger.releaseSec
      : attack
        ? DUCK.impact.attackSec
        : DUCK.impact.releaseSec;
    this.bDuck(deepest, sec);
  }

  // --- stingers ---

  /** Plays a slot's stinger at once (the intro anchor); returns its length, 0 when it cannot play. */
  private playNow(slot: Slot, when: number, duckDb: number): number {
    const id = this.sound(slot);
    if (!id) return 0;
    const len = this.handStinger(id, when, duckDb);
    if (when > this.lastStingWhen) this.lastStingWhen = when;
    return len;
  }

  /** Hands a stinger to the backend; its duck (the backend's, else duckDb for its length) starts with it. */
  private handStinger(id: string, when: number, duckDb: number): number {
    this.stingAt = when;
    this.duckSeen = false;
    this.softSting = !(duckDb < 0);
    const len = this.bSting(id, when);
    this.stingAt = -1;
    this.softSting = false;
    if (len > 0 && !this.duckSeen && duckDb < 0) {
      this.addDuck(duckDb, when, when + len, true);
      this.applyDuck(this.bNow());
    }
    return len;
  }

  private enqueue(id: string, when: number, duckDb: number): void {
    if (!id) return;
    if (this.qCount >= MAX_STINGERS) return;
    const i = this.qCount++;
    this.qId[i] = id;
    this.qWhen[i] = when;
    this.qDuck[i] = duckDb;
  }

  private clearStingers(): void {
    for (let i = 0; i < this.qCount; i++) this.qId[i] = '';
    this.qCount = 0;
  }

  private removeStinger(i: number): void {
    const n = --this.qCount;
    this.qId[i] = this.qId[n]!;
    this.qWhen[i] = this.qWhen[n]!;
    this.qDuck[i] = this.qDuck[n]!;
    this.qId[n] = '';
  }

  /** Spacing between two stingers: one beat of the playing track, else stingerGapSec. */
  private stingGap(): number {
    return this.current?.beatLen ?? MUSIC_TIMING.stingerGapSec;
  }

  /**
   * Plays queued stingers that are due, earliest first. One that would land in the same beat as the
   * previous stinger waits for the next beat (on the track's beat grid when it has one).
   */
  private flushStingers(now: number): void {
    const lead = AUDIO_CONFIG.minScheduleLead;
    for (let guard = 0; guard < MAX_STINGERS * 4 && this.qCount > 0; guard++) {
      let i = 0;
      for (let k = 1; k < this.qCount; k++) if (this.qWhen[k]! < this.qWhen[i]!) i = k;
      let when = this.qWhen[i]!;
      if (when > now + lead) return;
      if (when < now - MUSIC_TIMING.stingerStaleSec) {
        this.removeStinger(i);
        continue;
      }
      const gap = this.stingGap();
      if (when < this.lastStingWhen + gap - 1e-6) {
        when = this.lastStingWhen + gap;
        const cur = this.current;
        if (cur?.beatLen) when = nextGrid(when, cur.start, cur.beatLen);
        this.qWhen[i] = when;
        continue;
      }
      const id = this.qId[i]!;
      const duckDb = this.qDuck[i]!;
      this.removeStinger(i);
      when = Math.max(now, when);
      this.lastStingWhen = when;
      this.handStinger(id, when, duckDb);
    }
  }

  // --- timelines ---

  /** After the hold: the boss track runs out over the release and the ambience comes back. */
  private tickFinalBlow(now: number): void {
    if (!this.finalBlow || this.finalGapDone) return;
    if (now < this.finalBlowAt + MUSIC_TIMING.finalBlowHoldSec) return;
    this.finalGapDone = true;
    const cur = this.current;
    if (cur && this.state === 'final_blow') {
      const rel = MUSIC_TIMING.finalBlowReleaseSec;
      // After its drop (a tape stop runs longer than the hold).
      const from = Math.max(now, this.finalBlowAt + this.finalDropSec);
      if (cur.levelDb !== SILENT_DB) this.bFade(cur.handle, from, rel, SILENT_DB);
      this.bStop(cur.handle, from + rel + 0.02);
      this.outgoing = cur.handle;
      this.current = null;
    }
    this.applyMix(MUSIC_TIMING.finalBlowReleaseSec);
  }

  private tickTension(now: number): void {
    const cur = this.current;
    if (this.state !== 'boss_p3' || !cur?.barLen || this.nextTension === Infinity) return;
    const period = this.tensionBars() * cur.barLen;
    const id = this.sound('tensionHit');
    const duckDb = this.softTension ? 0 : DUCK.stinger.db;
    while (now + MUSIC_TIMING.tensionLookaheadSec >= this.nextTension) {
      if (this.nextTension >= now) this.enqueue(id, this.nextTension, duckDb);
      this.nextTension += period;
    }
  }

  private tensionBars(): number {
    return this.softTension ? MUSIC_TIMING.softTensionEveryBars : AUDIO_CONFIG.tensionEveryBars;
  }

  private scheduleTension(now: number): void {
    const cur = this.current;
    if (!cur?.barLen) {
      this.nextTension = Infinity;
      return;
    }
    const period = this.tensionBars() * cur.barLen;
    const k = Math.ceil((now + AUDIO_CONFIG.minScheduleLead - cur.start) / period - 1e-9);
    this.nextTension = cur.start + Math.max(1, k) * period;
  }

  // --- track starts ---

  /** Starts the pending track when its buffer is ready (or falls back). */
  private tryPending(now: number): void {
    const p = this.pending;
    if (!p) return;
    if (!this.bReady(p.id)) {
      const late = (p.mode === 'grid' || p.mode === 'swap') && now > p.deadline && p.fallback !== '' && this.bReady(p.fallback);
      if (!late && !this.bFailed(p.id)) return;
      if (p.fallback && p.fallback !== p.id) {
        p.id = p.fallback;
        p.fallback = '';
        this.bLoad(p.id);
        if (!this.bReady(p.id)) return;
      } else {
        this.pending = null;
        if (p.mode === 'swap') {
          // No p2 at all: p1 plays on; the phase still counts.
          if (this.state !== 'boss_p3') this.setState(p.state, `no ${p.id}: p1 plays on`);
          return;
        }
        // Nothing to play: the old track goes, silence after.
        this.fadeOutCurrent(now, AUDIO_CONFIG.jingleFadeSec);
        return;
      }
    }
    this.startPending(p, now);
  }

  /** §9: the next bar at least `ahead` s out; the next beat when that bar is beyond barMaxWaitSec. */
  private quantise(old: Playing, now: number, ahead: number): number {
    const barLen = old.barLen!;
    let when = nextBar(now, Math.min(ahead, MUSIC_TIMING.barLeadSec), old.start, barLen, old.loopLen);
    while (when - now < ahead - 1e-9) when += barLen;
    if (when - now > MUSIC_TIMING.barMaxWaitSec && old.beatLen) when = nextGrid(now + ahead, old.start, old.beatLen);
    return when;
  }

  /** Bar index (in its own loop) of `old` at `when`, mapped into the new track's loop. */
  private phraseOffset(old: Playing, when: number, t: TrackTiming): number {
    if (!old.barLen || !t.barLen) return 0;
    const pos = old.loopLen > 0 ? mod(when - old.start, old.loopLen) : when - old.start;
    let bar = Math.round(pos / old.barLen);
    if (old.bars > 0) bar %= old.bars;
    if (t.bars > 0) bar %= t.bars;
    const off = bar * t.barLen;
    return t.loopLen > 0 ? mod(off, t.loopLen) : off;
  }

  private startPending(p: Pending, now: number): void {
    const info = this.bInfo(p.id) ?? DEFAULT_INFO;
    const t = trackTiming(info);
    const lead = AUDIO_CONFIG.minScheduleLead;
    let when = now + lead;
    let offset = 0;
    let fadeIn = p.fadeIn;
    /** > 0: equal-power crossfade of this length at `when` (both tracks). */
    let xfade = 0;
    const old = this.current;
    const barLead = MUSIC_TIMING.barLeadSec;
    const jingle = !!old && !old.info.loop;
    if (p.mode === 'grid') {
      if (p.gridStart >= now + lead) when = p.gridStart;
      else if (t.barLen) when = nextBar(now, barLead, p.gridStart, t.barLen, 0);
      else fadeIn = Math.max(fadeIn, MUSIC_TIMING.noGridFadeSec);
    } else if (p.mode === 'swap') {
      if (old?.barLen) {
        // The riser needs room: the bar at least minSwapAhead out, the beat if that bar is too far.
        when = this.quantise(old, now, AUDIO_CONFIG.minSwapAhead);
        offset = this.phraseOffset(old, when, t);
        xfade = MUSIC_TIMING.swapFadeSec;
      } else {
        xfade = MUSIC_TIMING.noGridFadeSec;
      }
    } else if (p.mode === 'bar' && old?.barLen && !jingle) {
      when = this.quantise(old, now, barLead);
    }
    if (old && jingle && old.info.duration) {
      // A jingle still sounding: the next track starts at its end when that is close.
      const end = old.start + old.info.duration;
      if (end > when && end - now <= MUSIC_TIMING.jingleTailMaxSec) when = end;
    }
    this.pending = null;
    if (p.state !== this.state && !(this.state === 'boss_p3' && p.state === 'boss_p2')) this.setState(p.state, `start ${p.id}`);
    const target = this.trackDb(info);
    let handle: TrackHandle | null;
    if (xfade > 0) {
      handle = this.bStart(p.id, when, offset, SILENT_DB, 0);
      if (handle !== null) this.bFade(handle, when, xfade, target, 'equal');
    } else {
      handle = this.bStart(p.id, when, offset, target, fadeIn);
    }
    if (handle === null && p.mode === 'swap' && old) {
      // p2 could not start: p1 plays on.
      return;
    }
    if (old) {
      const dur = xfade > 0 ? xfade : Math.max(0.01, fadeIn);
      this.bFade(old.handle, when, dur, SILENT_DB, xfade > 0 || dur >= 1 ? 'equal' : 'linear');
      this.bStop(old.handle, when + dur + 0.02);
      this.outgoing = old.handle;
    }
    if (p.mode === 'swap') {
      this.enqueue(this.sound('phaseHit'), when, DUCK.stinger.db);
    }
    this.current =
      handle === null
        ? null
        : { id: p.id, handle, start: when - offset, startsAt: when, info, loopLen: t.loopLen, bars: t.bars, barLen: t.barLen, beatLen: t.beatLen, levelDb: target };
    if (this.state === 'boss_p3') this.scheduleTension(now);
    this.applyMix(AUDIO_CONFIG.lowHealthReleaseSec);
  }

  // --- guarded backend calls (a throwing backend never reaches the game loop) ---

  private bNow(): number {
    const b = this.backend;
    if (!b) return this.lastNow;
    try {
      const t = b.now();
      if (Number.isFinite(t)) this.lastNow = t;
    } catch (e) {
      this.fault('now', e);
    }
    return this.lastNow;
  }

  private bResolve(name: string): string {
    try {
      return this.backend?.resolveMusic(name) || '';
    } catch (e) {
      this.fault('resolveMusic', e);
      return '';
    }
  }

  private bHasTrack(id: string): boolean {
    try {
      return !!this.backend?.hasTrack(id);
    } catch (e) {
      this.fault('hasTrack', e);
      return false;
    }
  }

  private bHasSound(id: string): boolean {
    try {
      return !!this.backend?.hasSound(id);
    } catch (e) {
      this.fault('hasSound', e);
      return false;
    }
  }

  private bInfo(id: string): TrackInfo | null {
    try {
      return this.backend?.trackInfo(id) ?? null;
    } catch (e) {
      this.fault('trackInfo', e);
      return null;
    }
  }

  private bReady(id: string): boolean {
    try {
      return !!this.backend?.bufferReady(id);
    } catch (e) {
      this.fault('bufferReady', e);
      return false;
    }
  }

  private bFailed(id: string): boolean {
    try {
      return !this.backend || this.backend.bufferFailed(id);
    } catch (e) {
      this.fault('bufferFailed', e);
      return true;
    }
  }

  private bLoad(id: string): void {
    try {
      this.backend?.requestLoad(id);
    } catch (e) {
      this.fault('requestLoad', e);
    }
  }

  private bStart(id: string, when: number, offset: number, gainDb: number, fadeIn: number): TrackHandle | null {
    try {
      return this.backend?.startTrack(id, when, offset, gainDb, fadeIn) ?? null;
    } catch (e) {
      this.fault('startTrack', e);
      return null;
    }
  }

  private bFade(h: TrackHandle, when: number, dur: number, toDb: number, curve?: 'linear' | 'equal'): void {
    try {
      this.backend?.fadeTrack(h, when, dur, toDb, curve);
    } catch (e) {
      this.fault('fadeTrack', e);
    }
  }

  private bStop(h: TrackHandle, when: number): void {
    try {
      this.backend?.stopTrack(h, when);
    } catch (e) {
      this.fault('stopTrack', e);
    }
  }

  private bSting(id: string, when: number): number {
    try {
      const len = this.backend?.playStinger(id, when) ?? 0;
      return Number.isFinite(len) && len > 0 ? len : 0;
    } catch (e) {
      this.fault('playStinger', e);
      return 0;
    }
  }

  private bDuck(db: number, sec: number): void {
    try {
      this.backend?.setDuck(db, sec);
    } catch (e) {
      this.fault('setDuck', e);
    }
  }

  private bFilter(hz: number | null, glide: number): void {
    try {
      this.backend?.setFilter(hz, glide);
    } catch (e) {
      this.fault('setFilter', e);
    }
  }

  private bAmbience(db: number, glide: number): void {
    try {
      this.backend?.setAmbienceDb(db, glide);
    } catch (e) {
      this.fault('setAmbienceDb', e);
    }
  }

  private bHeartbeat(on: boolean, rate: number): void {
    try {
      this.backend?.setHeartbeat(on, rate);
    } catch (e) {
      this.fault('setHeartbeat', e);
    }
  }
}
