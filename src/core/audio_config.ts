// Tunables for the audio engine and the music director (docs/audio/SOUND_ARCHITECTURE.md §2.8).
// Pure data: tests and the director read it, nothing here touches Web Audio.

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
  introDipDb: -18,
  approachLowpassHz: 700,
  /** Fade of the approach track when the intro stinger starts (s). */
  introFadeSec: 0.3,
  /** Intro sting length when its buffer is not decoded yet (s). */
  introStingFallbackSec: 1.6,
  /** How long p1 may be late after the intro sting before the shared track takes over (s). */
  bossTrackWaitSec: 2,
  /** Low-health music lowpass: acts, and arenas (where the beat must still read). */
  lowHealthHz: { act: 1200, boss: 2000 },
  lowHealthGlideSec: 0.6,
  lowHealthReleaseSec: 0.4,
  heartbeatDb: -6,
  /** Desperate bosses' phase 3 heartbeat rate. */
  desperateHeartbeatRate: 1.15,
  /** Tension hit every this many bars in boss phase 3. */
  tensionEveryBars: 8,
  /** Player death: track dip, lowpass, ambience dip, over deathGlideSec. */
  deathFilterHz: 900,
  deathTrackDb: -8,
  deathAmbienceDb: -8,
  deathGlideSec: 0.4,
  /** Final blow: tracks to finalBlowDb in finalBlowSec; ambience dips. */
  finalBlowDb: -60,
  finalBlowSec: 0.03,
  finalBlowAmbienceDb: -20,
  /** Arena ambience during and after the intro (on top of the bed's own gain). */
  bossIntroAmbienceDb: -6,
  /** Goal reached: ambience dip over goalGlideSec. */
  goalAmbienceDb: -10,
  goalGlideSec: 1,
  /** Jingles cut the running track over this (s). */
  jingleFadeSec: 0.3,
  /** Ducking envelope (AUDIO_SPEC §3). */
  duckAttackSec: 0.03,
  duckReleaseSec: 0.3,
  /** A stinger whose entry has no `duck` field ducks the tracks this much for its length. */
  stingerDuckDb: -6,
  /** Pause: music bus −10 dB (setTargetAtTime τ), ambience −12 dB, loop sub-bus to 0 in 80 ms. */
  pauseMusicDb: -10,
  pauseAmbienceDb: -12,
  pauseTau: 0.05,
  pauseLoopsSec: 0.08,
} as const;

/**
 * Sounds the director plays, as manifest ids. Each slot takes the first id the bank knows; an
 * empty slot is silent (the manifest has no phase-hit or tension-hit stinger; the riser stinger
 * marks the phase change and phase 3 keeps its heartbeat).
 */
export const DIRECTOR_IDS: Record<'intro' | 'riser' | 'phaseHit' | 'tensionHit' | 'defeated' | 'heartbeat', readonly string[]> = {
  intro: ['stg_boss_intro'],
  riser: ['stg_boss_phase_riser'],
  phaseHit: [],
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

/** Master limiter (AUDIO_SPEC §3). */
export const LIMITER = { threshold: -6, ratio: 8, knee: 3, attack: 0.003, release: 0.15 } as const;

/** Voice caps per bus (§2.4). */
export const VOICE_CAPS = { sfx: 16, sfxLoops: 6, ui: 4, ambience: 8, stingers: 2, musicTracks: 3 } as const;

/** Defaults for manifest fields an entry leaves out (§2.4, §2.5). */
export const ENTRY_DEFAULTS = { priority: 50, maxInstances: 4, pitchJitter: 0.03, gainJitterDb: 1.5 } as const;

/** Stereo pan by screen x (§2.6). */
export const PAN = { width: 0.6, offscreenDbPerHalf: 9, offscreenMaxDb: 18, skipBeyondHalves: 3 } as const;

/** Load concurrency for scope preloads. */
export const LOAD_CONCURRENCY = 6;

export const dbToGain = (db: number): number => Math.pow(10, db / 20);
export const gainToDb = (g: number): number => (g <= 0 ? -Infinity : 20 * Math.log10(g));
