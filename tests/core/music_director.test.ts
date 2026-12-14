// The music director's timing (real loop lengths, phrase-kept swaps, fallbacks), modifiers, final
// blow, stinger queue and fault tolerance, against a fake backend and clock (§2.8).
import { describe, expect, it } from 'vitest';
import { AUDIO_CONFIG, DUCK } from '../../src/core/audio_config';
import {
  MUSIC_TIMING,
  MusicDirector,
  trackTiming,
  type MusicBackend,
  type TrackHandle,
  type TrackInfo,
} from '../../src/core/music_director';

interface FakeTrack {
  h: TrackHandle;
  id: string;
  when: number;
  offset: number;
  gainDb: number;
  fadeIn: number;
  fades: { when: number; dur: number; toDb: number; curve?: string }[];
  stopAt: number | null;
}

const tempo = (bpm: number, bars: number, duration?: number): TrackInfo => ({ loop: true, gainDb: 0, bpm, beatsPerBar: 4, bars, duration });

class Fake implements MusicBackend {
  t = 0;
  info: Record<string, TrackInfo> = {
    mus_title: { loop: true, gainDb: -8 },
    mus_z1: { ...tempo(150, 16, 25.6), gainDb: -6.2 },
    mus_z2: { loop: true, gainDb: -4.5 },
    mus_boss: tempo(160, 8, 12),
    mus_boss_p2: tempo(160, 31, 46.5065),
    mus_boss_rug_pull_p1: tempo(152, 31, 48.9539),
    mus_boss_rug_pull_p2: tempo(152, 31, 48.9539),
    mus_boss_the_executive_p1: tempo(176, 31, 42.279208),
    mus_boss_the_executive_p2: tempo(176, 8, 10.915604),
    mus_act_clear: { loop: false, gainDb: -7.6, duration: 4.2 },
    stg_one_up: { loop: false, gainDb: 0, duration: 1 },
  };
  legacy: Record<string, string> = { boss: 'mus_boss' };
  sounds = new Set(['stg_boss_intro', 'stg_boss_phase_riser', 'stg_boss_phase_hit', 'stg_boss_tension_hit', 'stg_boss_victory', 'sfx_heartbeat_loop']);
  stingLen: Record<string, number> = { stg_boss_intro: 1.6, stg_one_up: 1 };
  notReady = new Set<string>();
  failed = new Set<string>();
  missing = new Set<string>();
  tracks: FakeTrack[] = [];
  stingers: { id: string; when: number; at: number }[] = [];
  ducks: { db: number; sec: number; at: number }[] = [];
  filters: { hz: number | null; glide: number }[] = [];
  ambience: { db: number; glide: number; at: number }[] = [];
  heartbeat: { on: boolean; rate: number }[] = [];
  /** Like AudioManager: the backend reports the stinger's own duck to the director. */
  director: MusicDirector | null = null;
  stingDuck: Record<string, number> = {};

  now() {
    return this.t;
  }
  resolveMusic(name: string) {
    if (this.legacy[name]) return this.legacy[name]!;
    if (this.info[name]) return name;
    return this.info[`mus_${name}`] ? `mus_${name}` : '';
  }
  hasTrack(id: string) {
    return !!this.info[id] && !this.missing.has(id);
  }
  hasSound(id: string) {
    return this.sounds.has(id) || !!this.info[id];
  }
  trackInfo(id: string) {
    return this.info[id] ?? null;
  }
  bufferReady(id: string) {
    return this.hasTrack(id) && !this.notReady.has(id) && !this.failed.has(id);
  }
  bufferFailed(id: string) {
    return this.failed.has(id) || !this.hasTrack(id);
  }
  requestLoad() {}
  startTrack(id: string, when: number, offset: number, gainDb: number, fadeIn: number) {
    const tr: FakeTrack = { h: this.tracks.length + 1, id, when, offset, gainDb, fadeIn, fades: [], stopAt: null };
    this.tracks.push(tr);
    return tr.h;
  }
  fadeTrack(h: TrackHandle, when: number, dur: number, toDb: number, curve?: 'linear' | 'equal') {
    this.tracks[h - 1]!.fades.push({ when, dur, toDb, curve });
  }
  stopTrack(h: TrackHandle, when: number) {
    this.tracks[h - 1]!.stopAt = when;
  }
  playStinger(id: string, when?: number) {
    this.stingers.push({ id, when: when ?? this.t, at: this.t });
    const len = this.stingLen[id] ?? 0.5;
    const db = this.stingDuck[id];
    if (db !== undefined) this.director?.duck(db, len * 1000);
    return len;
  }
  setDuck(db: number, sec: number) {
    this.ducks.push({ db, sec, at: this.t });
  }
  setFilter(hz: number | null, glide: number) {
    this.filters.push({ hz, glide });
  }
  setAmbienceDb(db: number, glide: number) {
    this.ambience.push({ db, glide, at: this.t });
  }
  setHeartbeat(on: boolean, rate: number) {
    this.heartbeat.push({ on, rate });
  }
  started(id: string) {
    return this.tracks.filter((t) => t.id === id);
  }
}

function setup(opts?: { perBossThemes?: boolean }) {
  const b = new Fake();
  const d = new MusicDirector(b, { ...opts, ids: { phaseHit: ['stg_boss_phase_hit'], tensionHit: ['stg_boss_tension_hit'] } });
  b.director = d;
  const step = (dt: number, frame = 1 / 60) => {
    const end = b.t + dt;
    while (b.t < end - 1e-9) {
      b.t = Math.min(end, b.t + frame);
      d.update();
    }
  };
  return { b, d, step };
}

const RUG = { sceneId: 'boss:rug_pull', zoneId: 'z1_retro_rush_hills', stage: 3, bossId: 'rug_pull' };
const EXEC = { sceneId: 'boss:the_executive', zoneId: 'z4_skyline', stage: 3, bossId: 'the_executive' };
const ACT = { sceneId: 'level:z1_retro_rush_hills/act1', zoneId: 'z1_retro_rush_hills', stage: 1, bossId: null };

function toP1(ctx: ReturnType<typeof setup>, stage = RUG, p1 = 'mus_boss_rug_pull_p1') {
  ctx.d.setStage(stage);
  ctx.d.request('boss');
  ctx.step(2);
  ctx.d.bossIntro();
  ctx.step(3);
  expect(ctx.d.state).toBe('boss_p1');
  return ctx.b.started(p1).at(-1)!;
}

const frac = (x: number) => Math.min(x - Math.floor(x), Math.ceil(x) - x);

describe('trackTiming: the real loop and bar', () => {
  it('shipped tracks: padding is ignored, the Executive p2 is an 8-bar loop', () => {
    const shared = trackTiming(tempo(160, 31, 46.5065));
    expect(shared.loopLen).toBeCloseTo(46.5, 9);
    expect(shared.barLen).toBeCloseTo(1.5, 9);
    expect(shared.beatLen).toBeCloseTo(0.375, 9);
    const exec2 = trackTiming(tempo(176, 8, 10.915604));
    expect(exec2.loopLen).toBeCloseTo((8 * 240) / 176, 9);
    expect(exec2.bars).toBe(8);
  });

  it('a decoded length or loopSeconds that disagrees with bpm × bars wins, and the bar is loop / bars', () => {
    const stale = trackTiming(tempo(160, 31, 45));
    expect(stale.loopLen).toBe(45);
    expect(stale.barLen).toBeCloseTo(45 / 31, 12);
    const shorter = trackTiming(tempo(160, 31, 46.45)); // inside the tolerance, but the buffer ends first
    expect(shorter.loopLen).toBe(46.45);
    const authored = trackTiming({ ...tempo(160, 31, 46.5), loopSeconds: 44 });
    expect(authored.loopLen).toBe(44);
    expect(authored.barLen).toBeCloseTo(44 / 31, 12);
    const longer = trackTiming(tempo(160, 31, 50));
    expect(longer.loopLen).toBe(50);
    expect(longer.barLen).toBeCloseTo(50 / 31, 12);
  });

  it('bars come from the bpm when missing; no tempo means no grid', () => {
    const t = trackTiming({ loop: true, gainDb: 0, bpm: 120, duration: 16.01 });
    expect(t.bars).toBe(8);
    expect(t.barLen).toBeCloseTo(16.01 / 8, 12);
    const none = trackTiming({ loop: true, gainDb: 0, duration: 30 });
    expect(none.barLen).toBeNull();
    expect(none.loopLen).toBe(30);
    expect(trackTiming(null).barLen).toBeNull();
  });
});

describe('music director: bar grid from the real loop length', () => {
  it('a stale bpm never places the phase swap or the tension hits', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    // The files are 45 s long: the manifest's 152 BPM is stale; the real bar is 45 / 31.
    b.info.mus_boss_rug_pull_p1 = tempo(152, 31, 45);
    b.info.mus_boss_rug_pull_p2 = tempo(152, 31, 45);
    const p1 = toP1(ctx);
    step(10.3 - b.t);
    d.bossPhase(2);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    const realBar = 45 / 31;
    const staleBar = 240 / 152;
    expect(frac((p2.when - p1.when) / realBar)).toBeLessThan(1e-6);
    expect(frac((p2.when - p1.when) / staleBar)).toBeGreaterThan(0.01);
    d.bossPhase(3);
    step(40);
    const hits = b.stingers.filter((s) => s.id === 'stg_boss_tension_hit').map((s) => s.when);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const start = p2.when - p2.offset;
    for (const h of hits) expect(frac((h - start) / (8 * realBar))).toBeLessThan(1e-6);
  });

  it('tracks with no tempo swap with a short equal-power fade, not on a grid', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.info.mus_boss_rug_pull_p1 = { loop: true, gainDb: 0, duration: 40 };
    b.info.mus_boss_rug_pull_p2 = { loop: true, gainDb: 0, duration: 40 };
    const p1 = toP1(ctx);
    step(5.37);
    const t = b.t;
    d.bossPhase(2);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    expect(p2.when).toBeCloseTo(t + AUDIO_CONFIG.minScheduleLead, 9);
    expect(p2.offset).toBe(0);
    expect(p2.fades.at(-1)).toMatchObject({ dur: MUSIC_TIMING.noGridFadeSec, curve: 'equal', toDb: 0 });
    expect(p1.fades.at(-1)).toMatchObject({ when: p2.when, dur: MUSIC_TIMING.noGridFadeSec, curve: 'equal', toDb: -60 });
    expect(d.state).toBe('boss_p2');
  });
});

describe('music director: the Executive short-loop swap', () => {
  it('p1 (31 bars) → p2 (8 bars) lands on a bar and keeps the phrase modulo the 8-bar loop', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toP1(ctx, EXEC, 'mus_boss_the_executive_p1');
    const bar = 42.279208 > (31 * 240) / 176 + MUSIC_TIMING.loopToleranceSec ? 0 : (31 * 240) / 176 / 31;
    const loop1 = 31 * bar;
    // Past one p1 loop (31 bars, not a multiple of 8), so time since start and the loop position differ.
    step(p1.when + loop1 + 5.2 * bar - b.t);
    d.bossPhase(2);
    const p2 = b.started('mus_boss_the_executive_p2')[0]!;
    expect(p2.when - b.t).toBeGreaterThanOrEqual(AUDIO_CONFIG.minSwapAhead);
    const pos = (p2.when - p1.when) % loop1;
    const barIdx = Math.round(pos / bar);
    expect(Math.abs(pos - barIdx * bar)).toBeLessThan(1e-6);
    expect(p2.offset).toBeCloseTo((barIdx % 8) * bar, 6);
    const naive = ((p2.when - p1.when) % (8 * bar) + 8 * bar) % (8 * bar);
    expect(Math.abs(naive - p2.offset)).toBeGreaterThan(0.5); // the wrap matters
    expect(p2.fades.at(-1)).toMatchObject({ when: p2.when, dur: MUSIC_TIMING.swapFadeSec, curve: 'equal' });
    expect(p1.fades.at(-1)).toMatchObject({ when: p2.when, dur: MUSIC_TIMING.swapFadeSec, curve: 'equal', toDb: -60 });
    // Phase 3 tension then runs on p2's own 8-bar loop.
    d.bossPhase(3, true);
    step(30);
    const hits = b.stingers.filter((s) => s.id === 'stg_boss_tension_hit').map((s) => s.when);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const h of hits) expect(frac((h - (p2.when - p2.offset)) / (8 * bar))).toBeLessThan(1e-6);
  });
});

describe('music director: per-boss themes and fallbacks', () => {
  it('a late p2 waits swapWaitSec, then the shared mus_boss_p2 takes the bar', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.notReady.add('mus_boss_rug_pull_p2');
    const p1 = toP1(ctx);
    d.bossPhase(2);
    step(MUSIC_TIMING.swapWaitSec - 0.1);
    expect(b.started('mus_boss_p2')).toHaveLength(0);
    expect(d.state).toBe('boss_p1');
    expect(p1.stopAt).toBeNull();
    step(0.2);
    const shared = b.started('mus_boss_p2')[0]!;
    expect(shared).toBeDefined();
    expect(frac((shared.when - p1.when) / (240 / 152))).toBeLessThan(1e-6); // 48.9539 s decodes as 31 bars at 152 BPM
    expect(d.state).toBe('boss_p2');
    expect(b.started('mus_boss_rug_pull_p2')).toHaveLength(0);
  });

  it('with no p2 at all, p1 plays on and the phase still counts', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.failed.add('mus_boss_rug_pull_p2');
    b.failed.add('mus_boss_p2');
    const p1 = toP1(ctx);
    d.bossPhase(2);
    step(3);
    expect(d.state).toBe('boss_p2');
    expect(p1.stopAt).toBeNull();
    expect(b.tracks.filter((t) => t.id.endsWith('_p2'))).toHaveLength(0);
  });

  it('a p1 that fell back to the shared theme swaps to the shared p2', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.failed.add('mus_boss_rug_pull_p1');
    toP1(ctx, RUG, 'mus_boss');
    d.bossPhase(2);
    step(3);
    expect(b.started('mus_boss_p2')).toHaveLength(1);
    expect(b.started('mus_boss_rug_pull_p2')).toHaveLength(0);
  });

  it('perBossThemes false forces the shared pair', () => {
    const ctx = setup({ perBossThemes: false });
    toP1(ctx, RUG, 'mus_boss');
    ctx.d.bossPhase(2);
    ctx.step(3);
    expect(ctx.b.started('mus_boss_p2')).toHaveLength(1);
    expect(ctx.b.tracks.some((t) => t.id.includes('rug_pull'))).toBe(false);
  });

  it('without its sting file, the intro still breathes before p1 lands', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.sounds.delete('stg_boss_intro');
    d.setStage(RUG);
    d.request('boss');
    step(1);
    const t = b.t;
    d.bossIntro();
    step(0.1);
    const p1 = b.started('mus_boss_rug_pull_p1')[1]!;
    expect(p1.when).toBeCloseTo(Math.ceil((t + AUDIO_CONFIG.introStingFallbackSec) / 0.05 - 1e-9) * 0.05, 9);
  });
});

describe('music director: clean landings', () => {
  it('level → boss approach starts on the zone track’s bar line', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('z1');
    step(3.3);
    const z1 = b.started('mus_z1')[0]!;
    d.setStage(RUG);
    d.request('boss');
    const p1 = b.started('mus_boss_rug_pull_p1')[0]!;
    expect(frac((p1.when - z1.when) / 1.6)).toBeLessThan(1e-6);
    expect(z1.fades.at(-1)!.when).toBeCloseTo(p1.when, 9);
    expect(p1.gainDb).toBe(AUDIO_CONFIG.introDipDb);
    expect(p1.fades).toHaveLength(0); // its own fade-in is not cut short by a level update
  });

  it('a track requested while a jingle ends starts at the jingle’s end', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('act_clear');
    step(0.1);
    const jingle = b.started('mus_act_clear')[0]!;
    step(3.5);
    d.setStage(ACT);
    d.request('z2');
    const z2 = b.started('mus_z2')[0]!;
    expect(z2.when).toBeCloseTo(jingle.when + 4.2, 9);
  });
});

describe('music director: low health', () => {
  it('glides in and out, and the heartbeat follows', () => {
    const { b, d } = setup();
    d.setStage(ACT);
    d.request('z1');
    d.setLowHealth(true);
    expect(b.filters.at(-1)).toEqual({ hz: AUDIO_CONFIG.lowHealthHz.act, glide: AUDIO_CONFIG.lowHealthGlideSec });
    expect(b.heartbeat.at(-1)).toEqual({ on: true, rate: 1 });
    d.setLowHealth(true); // no repeat
    expect(b.heartbeat).toHaveLength(1);
    d.setLowHealth(false);
    expect(b.filters.at(-1)).toEqual({ hz: null, glide: AUDIO_CONFIG.lowHealthReleaseSec });
    expect(b.heartbeat.at(-1)!.on).toBe(false);
  });

  it('is cleared by a respawn, a death, the final blow and a victory jingle', () => {
    const respawn = setup();
    respawn.d.setStage(ACT);
    respawn.d.request('z1');
    respawn.d.setLowHealth(true);
    respawn.d.playerDied();
    expect(respawn.b.heartbeat.at(-1)!.on).toBe(false); // death silences the heartbeat
    respawn.d.setStage(ACT);
    expect(respawn.b.filters.at(-1)!.hz).toBeNull();

    const boss = setup();
    toP1(boss);
    boss.d.setLowHealth(true);
    expect(boss.b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.lowHealthHz.boss);
    boss.d.bossFinalBlow();
    expect(boss.b.heartbeat.at(-1)!.on).toBe(false);
    expect(boss.b.filters.at(-1)!.hz).toBeNull();
    boss.d.setLowHealth(true); // too late to matter
    expect(boss.b.heartbeat.at(-1)!.on).toBe(false);

    const act = setup();
    act.d.setStage(ACT);
    act.d.request('z1');
    act.d.setLowHealth(true);
    act.d.request('act_clear');
    expect(act.b.heartbeat.at(-1)!.on).toBe(false);
  });

  it('is silent-safe: a missing heartbeat file or a throwing backend changes nothing else', () => {
    const { b, d } = setup();
    b.sounds.delete('sfx_heartbeat_loop');
    b.setHeartbeat = () => {
      throw new Error('no heartbeat yet');
    };
    d.setStage(ACT);
    d.request('z1');
    expect(() => d.setLowHealth(true)).not.toThrow();
    expect(b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.lowHealthHz.act);
    expect(d.faults).toBeGreaterThan(0);
  });
});

describe('music director: the final blow', () => {
  it('near silence for finalBlowHoldSec, then the victory stinger; the world comes back after the gap', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toP1(ctx);
    const t = b.t;
    d.bossFinalBlow();
    expect(p1.fades.at(-1)).toMatchObject({ toDb: MUSIC_TIMING.finalBlowDb, dur: MUSIC_TIMING.finalBlowAttackSec });
    expect(b.ambience.at(-1)).toMatchObject({ db: MUSIC_TIMING.finalBlowDb, glide: MUSIC_TIMING.finalBlowAttackSec });
    step(0.05);
    d.bossExploded(); // early: the stinger still waits for the hold
    expect(d.state).toBe('victory');
    expect(b.stingers.some((s) => s.id === 'stg_boss_victory')).toBe(false);
    step(0.05);
    expect(b.stingers.every((s) => s.id !== 'stg_boss_victory' || s.when >= t + MUSIC_TIMING.finalBlowHoldSec - 1e-9)).toBe(true);
    step(0.3);
    const v = b.stingers.filter((s) => s.id === 'stg_boss_victory');
    expect(v).toHaveLength(1);
    expect(v[0]!.when).toBeCloseTo(t + MUSIC_TIMING.finalBlowHoldSec, 9);
    // Released to the arena's fight-state level after the hold.
    const after = b.ambience.at(-1)!;
    expect(after).toMatchObject({ db: AUDIO_CONFIG.bossIntroAmbienceDb, glide: MUSIC_TIMING.finalBlowReleaseSec });
    expect(after.at).toBeGreaterThanOrEqual(t + MUSIC_TIMING.finalBlowHoldSec - 1e-9);
    d.bossExploded(); // once only
    step(1);
    expect(b.stingers.filter((s) => s.id === 'stg_boss_victory')).toHaveLength(1);
  });

  it('a phase swap scheduled but not heard yet never starts after the final blow; its hit is dropped', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toP1(ctx);
    d.bossPhase(2);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    const t = b.t;
    expect(p2.when).toBeGreaterThan(t);
    d.bossFinalBlow();
    expect(p2.stopAt!).toBeLessThan(p2.when);
    expect(p1.fades.at(-1)!.toDb).toBeLessThanOrEqual(MUSIC_TIMING.finalBlowDb);
    step(2);
    expect(b.stingers.some((s) => s.id === 'stg_boss_phase_hit')).toBe(false);
  });

  it('the silent track stops after the gap; a late explosion plays the victory at once', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toP1(ctx);
    const t = b.t;
    d.bossFinalBlow();
    step(MUSIC_TIMING.finalBlowHoldSec + 0.05);
    // The boss track does not come back: it runs out over the release, then stops.
    expect(p1.fades.at(-1)).toMatchObject({ toDb: -60, dur: MUSIC_TIMING.finalBlowReleaseSec });
    expect(p1.stopAt!).toBeCloseTo(p1.fades.at(-1)!.when + MUSIC_TIMING.finalBlowReleaseSec + 0.02, 9);
    expect(p1.fades.at(-1)!.when).toBeGreaterThanOrEqual(t + MUSIC_TIMING.finalBlowHoldSec - 1e-9);
    step(2.4);
    const now = b.t;
    d.bossExploded();
    expect(b.stingers.at(-1)).toMatchObject({ id: 'stg_boss_victory', when: now });
  });

  it('the Executive tape stop is part of the final blow → victory path', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toP1(ctx, EXEC, 'mus_boss_the_executive_p1');
    d.bossFinalBlow();
    d.tapeStop();
    expect(d.state).toBe('final_blow');
    expect(p1.fades.at(-1)).toMatchObject({ toDb: -60, dur: MUSIC_TIMING.tapeStopSec });
    const t = b.t;
    step(0.3);
    expect(p1.stopAt!).toBeGreaterThanOrEqual(t + MUSIC_TIMING.tapeStopSec - 1e-9);
    step(2);
    d.bossExploded();
    expect(d.state).toBe('victory');
    expect(b.stingers.at(-1)!.id).toBe('stg_boss_victory');

    const alone = setup();
    toP1(alone, EXEC, 'mus_boss_the_executive_p1');
    alone.d.tapeStop();
    expect(alone.d.state).toBe('final_blow');
  });
});

describe('music director: stingers', () => {
  it('two in the same beat queue onto the next beat, and no stinger touches the tracks', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('z1');
    step(1);
    const z1 = b.started('mus_z1')[0]!;
    const tracks = b.tracks.length;
    d.request('stg_one_up');
    step(0.05);
    d.request('stg_one_up');
    step(1);
    const s = b.stingers.filter((x) => x.id === 'stg_one_up');
    expect(s).toHaveLength(2);
    const beat = 60 / 150;
    expect(s[1]!.when - s[0]!.when).toBeGreaterThanOrEqual(beat - 1e-9);
    expect(frac((s[1]!.when - z1.when) / beat)).toBeLessThan(1e-6);
    expect(b.tracks.length).toBe(tracks);
    expect(z1.stopAt).toBeNull();
    expect(d.currentTrack()).toBe('mus_z1');
  });

  it('ducks with attack and release around the stinger, starting when it lands', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('z1');
    step(1);
    d.request('stg_one_up');
    // AUDIO_SPEC §9: −8 dB, 50 ms attack, held for the stinger (1 s), 500 ms release.
    expect(b.ducks.at(-1)).toMatchObject({ db: -8, sec: 0.05 });
    step(0.9);
    expect(b.ducks.at(-1)!.db).toBe(-8);
    step(0.2);
    expect(b.ducks.at(-1)).toMatchObject({ db: 0, sec: 0.5 });
  });

  it('a stinger scheduled on a future bar ducks from that bar, not from now', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    b.stingDuck.stg_boss_phase_hit = -9;
    toP1(ctx);
    const before = b.ducks.length;
    d.bossPhase(2);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    step(p2.when - b.t - 0.2);
    expect(b.ducks.slice(before).some((x) => x.db === -9)).toBe(false);
    step(0.25);
    const duck = b.ducks.slice(before).find((x) => x.db === -9)!;
    expect(duck.at).toBeGreaterThanOrEqual(p2.when - AUDIO_CONFIG.duckAttackSec - 1 / 60);
  });
});

describe('music director: never throws', () => {
  it('a backend that throws everywhere is survived', () => {
    const b = new Fake();
    for (const k of Object.getOwnPropertyNames(Fake.prototype)) {
      if (k === 'constructor' || k === 'started') continue;
      (b as unknown as Record<string, unknown>)[k] = () => {
        throw new Error(k);
      };
    }
    const d = new MusicDirector(b);
    expect(() => {
      d.setStage(RUG);
      d.request('boss');
      d.request('z1');
      d.request('stg_one_up');
      d.bossApproach();
      d.bossIntro();
      d.bossPhase(2);
      d.bossPhase(3, true);
      d.setLowHealth(true);
      d.playerDied();
      d.goal();
      d.duck(-6, 200);
      for (let i = 0; i < 120; i++) d.update();
      d.bossFinalBlow();
      d.tapeStop();
      d.bossExploded();
      d.fadeAll();
      d.stop();
      d.bossPair();
      d.currentTrack();
    }).not.toThrow();
    expect(d.faults).toBeGreaterThan(0);
  });

  it('a long fight keeps working frame after frame', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    toP1(ctx);
    d.bossPhase(2);
    d.bossPhase(3, true);
    step(120);
    expect(d.faults).toBe(0);
    expect(d.state).toBe('boss_p3');
    expect(b.started('mus_boss_rug_pull_p2')).toHaveLength(1);
  });
});

describe('music director: shared values (AUDIO_SPEC §9)', () => {
  it('a bar further than barMaxWaitSec away gives way to the next beat', () => {
    const { b, d, step } = setup();
    b.info.mus_z1 = tempo(60, 8, 32); // 4 s bars
    d.setStage(ACT);
    d.request('z1');
    step(0.3);
    const z1 = b.started('mus_z1')[0]!;
    const t = b.t;
    d.setStage(RUG);
    d.request('boss');
    const p1 = b.started('mus_boss_rug_pull_p1')[0]!;
    expect(p1.when - t).toBeLessThanOrEqual(1 + MUSIC_TIMING.barLeadSec + 1e-9);
    expect(p1.when - t).toBeGreaterThanOrEqual(MUSIC_TIMING.barLeadSec - 1e-9);
    expect(frac(p1.when - z1.when)).toBeLessThan(1e-6); // on a 1 s beat
  });

  it('duck(db, ms, true) from Audio.play gets the stinger envelope; without it, the impact envelope', () => {
    const { b, d, step } = setup();
    d.duck(-8, 400, true);
    expect(b.ducks.at(-1)).toMatchObject({ db: -8, sec: DUCK.stinger.attackSec });
    step(0.5);
    expect(b.ducks.at(-1)).toMatchObject({ db: 0, sec: DUCK.stinger.releaseSec });
    d.duck(-4, 250);
    expect(b.ducks.at(-1)).toMatchObject({ db: -4, sec: DUCK.impact.attackSec });
    step(0.3);
    expect(b.ducks.at(-1)).toMatchObject({ db: 0, sec: DUCK.impact.releaseSec });
  });

  it('the stinger entry’s own duck wins over the default', () => {
    const { b, d, step } = setup();
    b.stingDuck.stg_one_up = -12;
    d.setStage(ACT);
    d.request('z1');
    step(1);
    d.request('stg_one_up');
    expect(b.ducks.at(-1)!.db).toBe(-12);
    expect(b.ducks.some((x) => x.db === -8)).toBe(false);
  });

  it('comfortMotion softens the tension hits: half as often, no duck', () => {
    const ctx = setup();
    ctx.d.softTension = true;
    ctx.b.stingDuck.stg_boss_tension_hit = -6;
    toP1(ctx);
    ctx.d.bossPhase(2);
    ctx.step(2);
    const p2 = ctx.b.started('mus_boss_rug_pull_p2')[0]!;
    ctx.d.bossPhase(3);
    const before = ctx.b.ducks.length;
    ctx.step(60);
    const hits = ctx.b.stingers.filter((s) => s.id === 'stg_boss_tension_hit').map((s) => s.when);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const period = MUSIC_TIMING.softTensionEveryBars * (240 / 152);
    for (const h of hits) expect(frac((h - (p2.when - p2.offset)) / period)).toBeLessThan(1e-6);
    expect(ctx.b.ducks.slice(before).some((x) => x.db < 0)).toBe(false);
  });

  it('every transition is an entry { t, from, to, reason } and reaches onTransition', () => {
    const ctx = setup();
    const seen: string[] = [];
    ctx.d.onTransition = (e) => seen.push(`${e.from}>${e.to}`);
    toP1(ctx);
    expect(ctx.d.transitions.map((e) => [e.from, e.to])).toEqual([
      ['silent', 'boss_approach'],
      ['boss_approach', 'boss_intro'],
      ['boss_intro', 'boss_p1'],
    ]);
    for (const e of ctx.d.transitions) {
      expect(typeof e.t).toBe('number');
      expect(e.reason.length).toBeGreaterThan(0);
    }
    expect(seen).toEqual(['silent>boss_approach', 'boss_approach>boss_intro', 'boss_intro>boss_p1']);
    ctx.d.onTransition = () => {
      throw new Error('log sink');
    };
    expect(() => ctx.d.bossFinalBlow()).not.toThrow();
    expect(ctx.d.state).toBe('final_blow');
  });
});
