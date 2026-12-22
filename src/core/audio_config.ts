// Tunables for the audio engine and the music director (docs/audio/SOUND_ARCHITECTURE.md §2.8).
// Pure data: tests and the director read it, nothing here touches Web Audio.

/**
 * Every dip with its envelope in one place (AUDIO_SPEC §3 and §9). Attack is how long a dip takes
 * to reach its level, hold how long it stays, release how long it takes to come back. Ducks are
 * keyed and the deepest active one wins (never multiplied). AUDIO_CONFIG's flat keys below
 * (duckAttackSec, pauseMusicDb, introDipDb, deathGlideSec, …) are these same values, kept because
 * the director and its tests read them.
 */
export const DUCK = {
  /** A stinger with no `duck` of its own: −8 dB, held for the stinger's length (§9). */
  stinger: { db: -8, attackSec: 0.05, releaseSec: 0.5 },
  /** `duck: "impact"` (and the envelope of every non-stinger music duck): slams, big explosions. */
  impact: { db: -4, holdMs: 250, attackSec: 0.03, releaseSec: 0.3 },
  /** `duck: "voice"`: a voice line, held for its length. */
  voice: { db: -6 },
  /** Game pause (§9): music bus −8 dB and a 900 Hz lowpass, ambience −10 dB, loop sub-bus to silence. */
  pause: { musicDb: -8, musicLowpassHz: 900, ambienceDb: -10, attackSec: 0.15, releaseSec: 0.25, loopsSec: 0.08 },
  /** Boss intro: the approach track sits "behind the door", then fades as the intro sting starts. */
  bossIntro: { db: -18, attackSec: 0.3, releaseSec: 0.3 },
  /** Player death: tracks dip and muffle; released by the next stage load. */
  death: { trackDb: -8, ambienceDb: -8, attackSec: 0.4, releaseSec: 0.4 },
  /** Final blow (§9), engine side: every non-player effect −12 dB (the director takes music and ambience to −30). */
  finalBlow: { sfxDb: -12, attackSec: 0.01, holdSec: 0.22, releaseSec: 0.3 },
} as const;

/** Tab hidden (§9): master fades out, then the context suspends; on return it resumes and fades in. */
export const HIDDEN = { fadeOutSec: 0.05, fadeInSec: 0.15 } as const;

/** Voice admission (§9): a global cap with lowest-priority-oldest stealing, the steal fade, the repeat gap. */
export const VOICES = {
  /** Every one-shot and loop at once (music tracks are separate: VOICE_CAPS.musicTracks). */
  globalCap: 32,
  /** A stolen voice fades out over this (s). */
  stealFadeSec: 0.015,
  /** The same sound again sooner than this (ms) is dropped; an entry's `minGapMs` overrides it. */
  minGapMs: 25,
} as const;

export const AUDIO_CONFIG = {
  /** Each zone's boss plays its own p1/p2 pair; false = the shared `mus_boss` / `mus_boss_p2`. */
  perBossThemes: true,
  /** Equal-power crossfade for tracks without tempo data (zone and menu). */
  crossfadeSec: 1.5,
  /** Earliest a quantised start is scheduled ahead of now (s). */
  minScheduleLead: 0.12,
  /** A bar swap closer than this to now moves to the following bar (s). */
  minSwapAhead: 0.5,
  /** The approach track ("behind the door") before the intro: level and lowpass. */
  introDipDb: DUCK.bossIntro.db,
  approachLowpassHz: 700,
  /** Fade of the approach track when the intro stinger starts (s). */
  introFadeSec: DUCK.bossIntro.attackSec,
  /** Intro sting length when its buffer is not decoded yet (s). */
  introStingFallbackSec: 1.6,
  /** How long p1 may be late after the intro sting before the shared track takes over (s). */
  bossTrackWaitSec: 2,
  /** Low-health music lowpass (AUDIO_SPEC §9: 1.2 kHz), acts and arenas alike. */
  lowHealthHz: { act: 1200, boss: 1200 },
  lowHealthGlideSec: 0.6,
  lowHealthReleaseSec: DUCK.death.releaseSec,
  /** The low-health heartbeat loop's level (AUDIO_SPEC §9). */
  heartbeatDb: -8,
  /** Desperate bosses' phase 3 heartbeat rate. */
  desperateHeartbeatRate: 1.15,
  /** Tension hit every this many bars in boss phase 3. */
  tensionEveryBars: 8,
  /** Player death: track dip, lowpass, ambience dip, over deathGlideSec. */
  deathFilterHz: 900,
  deathTrackDb: DUCK.death.trackDb,
  deathAmbienceDb: DUCK.death.ambienceDb,
  deathGlideSec: DUCK.death.attackSec,
  /** Arena ambience during and after the intro (on top of the bed's own gain). */
  bossIntroAmbienceDb: -6,
  /** Goal reached: ambience dip over goalGlideSec. */
  goalAmbienceDb: -10,
  goalGlideSec: 1,
  /** Jingles cut the running track over this (s). */
  jingleFadeSec: 0.3,
  /** Ducking envelope (AUDIO_SPEC §3). */
  duckAttackSec: DUCK.impact.attackSec,
  duckReleaseSec: DUCK.impact.releaseSec,
} as const;

/**
 * Sounds the director plays, as manifest ids. Each slot takes the first id the bank knows; an
 * empty slot is silent (the manifest has no tension-hit stinger; phase 3 keeps its heartbeat).
 */
export const DIRECTOR_IDS: Record<'intro' | 'riser' | 'phaseHit' | 'tensionHit' | 'defeated' | 'heartbeat', readonly string[]> = {
  intro: ['stg_boss_intro'],
  riser: ['stg_boss_phase_riser'],
  phaseHit: ['stg_boss_phase_hit'],
  tensionHit: [],
  defeated: ['stg_boss_victory'],
  heartbeat: ['sfx_heartbeat_loop'],
};

/** Bus base levels (§2.1): everything 3 dB under the old mix, music 13.4 dB under the SFX reference. */
export const BUS_DB = {
  sfx: -3,
  music: -0.4,
  ui: -3,
  ambience: 0,
  master: 0,
} as const;

/** Master limiter (AUDIO_SPEC §9): the only node connected to the destination. */
export const LIMITER = { threshold: -6, ratio: 8, knee: 0, attack: 0.003, release: 0.25 } as const;

/** Voice caps per bus (§2.4). */
export const VOICE_CAPS = { sfx: 16, sfxLoops: 6, ui: 4, ambience: 8, stingers: 2, musicTracks: 3 } as const;

/** Defaults for manifest fields an entry leaves out (§2.4, §2.5). */
export const ENTRY_DEFAULTS = { priority: 50, maxInstances: 4, pitchJitter: 0.03, gainJitterDb: 1.5 } as const;

/** Stereo pan by screen x (§2.6). */
export const PAN = { width: 0.6, offscreenDbPerHalf: 9, offscreenMaxDb: 18, skipBeyondHalves: 3 } as const;

/**
 * Distance rolloff from the listener (the camera centre) for calls that pass a world y as well as
 * x (src/core/audio_spatial.ts). Distance is in half-views: 1 is the screen edge, measured as the
 * larger of |dx|/halfW and |dy|/halfH, so "on screen" is exactly the visible rectangle. Calls with
 * x only keep the x-only off-screen fade of PAN. Only enemy and world groups roll off.
 */
export const SPATIAL = {
  /** On screen: full level inside this distance, then a gentle dip to onScreenEdgeDb at the edge. */
  onScreenFlat: 0.5,
  onScreenEdgeDb: -1.5,
  /** Off screen: lowpass from edgeLowpassHz just past the edge down to offscreenLowpassHz at PAN.skipBeyondHalves. */
  edgeLowpassHz: 16000,
  offscreenLowpassHz: 2500,
  /** A lowpass at or above this is left out (no filter node). */
  openHz: 16000,
  /** Sounds at or above this priority (bosses 90, music 100) are never skipped by distance… */
  protectedPriority: 90,
  /** …never quieter than this… */
  protectedMaxDb: -9,
  /** …and never darker than this. */
  protectedMinHz: 5000,
  /** halfH / halfW when the view does not give halfH (the 424×240 game view). */
  defaultAspect: 240 / 424,
  /** A loop too far to hear keeps running this quiet, so it is back at once when the emitter returns. */
  loopFloorDb: -60,
  /** Glide (s) when a loop follows its emitter (setPos). */
  followGlideSec: 0.05,
} as const;

/** Load concurrency for scope preloads. */
export const LOAD_CONCURRENCY = 6;

/** Fetch and context recovery (src/core/audio.ts). */
export const RECOVERY = {
  /** A fetch that fails on the network or with a server error is tried once more after this (ms). */
  fetchRetryDelayMs: 750,
  /** At most this many extra fetches per file and format. */
  fetchRetries: 1,
  /** A sound whose download failed is fetched again when it is next wanted, at the soonest after this (ms), or once the browser is back online. */
  failedRetryMs: 15000,
  /** While an unlocked context is interrupted (iOS call, Siri) or suspended by the system, try resume() this often (frames). */
  resumeEveryFrames: 60,
  /** A gamepad press while locked tries resume() at most this often (frames); browsers that count it as a gesture unlock. */
  padResumeEveryFrames: 30,
  /** …and stops after this many tries (a browser that never counts the pad keeps the hint; each refused resume() stays pending). */
  padResumeMaxTries: 10,
} as const;

export const dbToGain = (db: number): number => Math.pow(10, db / 20);
