// The music director against a fake backend and clock (docs/audio/SOUND_ARCHITECTURE.md §2.8, §4).
import { describe, expect, it } from 'vitest';
import { AUDIO_CONFIG } from '../../src/core/audio_config';
import { MUSIC_TIMING, MusicDirector, nextBar, type MusicBackend, type TrackHandle, type TrackInfo } from '../../src/core/music_director';

interface FakeTrack {
  h: TrackHandle;
  id: string;
  when: number;
  offset: number;
  gainDb: number;
  fadeIn: number;
  fades: { when: number; dur: number; toDb: number }[];
  stopAt: number | null;
}

const boss = (bpm: number, bars = 31): TrackInfo => ({ loop: true, gainDb: 0, bpm, beatsPerBar: 4, bars });

class FakeBackend implements MusicBackend {
  t = 0;
  info: Record<string, TrackInfo> = {
    mus_title: { loop: true, gainDb: -8 },
    mus_zone_select: { loop: true, gainDb: -6 },
    mus_z1: { loop: true, gainDb: -6.2 },
    mus_z2: { loop: true, gainDb: -4.5 },
    mus_boss: boss(160, 8),
    mus_boss_p2: boss(160),
    mus_boss_rug_pull_p1: boss(152),
    mus_boss_rug_pull_p2: boss(152),
    mus_act_clear: { loop: false, gainDb: -7.6, duration: 4.2 },
    mus_game_over: { loop: false, gainDb: -7.8, duration: 5.8 },
  };
  legacy: Record<string, string> = { boss: 'mus_boss' };
  sounds = new Set(['stg_boss_intro', 'stg_boss_phase_riser', 'stg_boss_phase_hit', 'stg_boss_tension_hit', 'stg_boss_defeated', 'sfx_heartbeat_loop']);
  stingLen: Record<string, number> = { stg_boss_intro: 1.6 };
  notReady = new Set<string>();
  failed = new Set<string>();
  missing = new Set<string>();
  tracks: FakeTrack[] = [];
  stingers: { id: string; when: number }[] = [];
  ducks: { db: number; sec: number }[] = [];
  filters: { hz: number | null; glide: number }[] = [];
  ambience: { db: number; glide: number }[] = [];
  heartbeat: { on: boolean; rate: number }[] = [];
  loads: string[] = [];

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
  requestLoad(id: string) {
    this.loads.push(id);
  }
  startTrack(id: string, when: number, offset: number, gainDb: number, fadeIn: number) {
    const tr: FakeTrack = { h: this.tracks.length + 1, id, when, offset, gainDb, fadeIn, fades: [], stopAt: null };
    this.tracks.push(tr);
    return tr.h;
  }
  fadeTrack(h: TrackHandle, when: number, dur: number, toDb: number) {
    this.tracks[h - 1]!.fades.push({ when, dur, toDb });
  }
  stopTrack(h: TrackHandle, when: number) {
    this.tracks[h - 1]!.stopAt = when;
  }
  playStinger(id: string, when?: number) {
    this.stingers.push({ id, when: when ?? this.t });
    return this.stingLen[id] ?? 0.5;
  }
  setDuck(db: number, sec: number) {
    this.ducks.push({ db, sec });
  }
  setFilter(hz: number | null, glide: number) {
    this.filters.push({ hz, glide });
  }
  setAmbienceDb(db: number, glide: number) {
    this.ambience.push({ db, glide });
  }
  setHeartbeat(on: boolean, rate: number) {
    this.heartbeat.push({ on, rate });
  }
  started(id: string) {
    return this.tracks.filter((t) => t.id === id);
  }
  last() {
    return this.tracks[this.tracks.length - 1]!;
  }
  /** The level a track ends at (its last fade, else its start). */
  level(tr: FakeTrack) {
    return tr.fades.length ? tr.fades[tr.fades.length - 1]!.toDb : tr.gainDb;
  }
}

function setup(opts?: { perBossThemes?: boolean }) {
  const b = new FakeBackend();
  // The architecture's full stinger set, so the phase-hit and tension grids are observable.
  const d = new MusicDirector(b, {
    ...opts,
    ids: { riser: ['stg_boss_phase_riser'], phaseHit: ['stg_boss_phase_hit'], tensionHit: ['stg_boss_tension_hit'], defeated: ['stg_boss_defeated', 'stg_boss_victory'] },
  });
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
const ACT = { sceneId: 'level:z1_retro_rush_hills/act1', zoneId: 'z1_retro_rush_hills', stage: 1, bossId: null };

/** Through approach and intro to p1 playing; returns p1's track. */
function toBossP1(ctx: ReturnType<typeof setup>) {
  const { b, d, step } = ctx;
  d.setStage(RUG);
  d.request('boss');
  step(2);
  d.bossIntro();
  step(3);
  return b.started('mus_boss_rug_pull_p1').at(-1)!;
}

describe('music director: menus and zones', () => {
  it('title → z1 crossfades over 1.5 s and the same track never restarts', () => {
    const { b, d, step } = setup();
    d.request('title');
    expect(d.state).toBe('menu');
    const title = b.started('mus_title')[0]!;
    expect(title.gainDb).toBe(-8);
    step(1);
    d.setStage(ACT);
    d.request('z1');
    expect(d.state).toBe('explore');
    const z1 = b.started('mus_z1')[0]!;
    expect(z1.fadeIn).toBe(AUDIO_CONFIG.crossfadeSec);
    expect(z1.gainDb).toBeCloseTo(-6.2);
    const out = title.fades.at(-1)!;
    expect(out.toDb).toBeLessThanOrEqual(-60);
    expect(out.dur).toBe(AUDIO_CONFIG.crossfadeSec);
    expect(title.stopAt).toBeCloseTo(out.when + out.dur + 0.02);
    step(5);
    d.setStage(ACT); // a respawn reloads the act
    d.request('z1');
    expect(b.started('mus_z1')).toHaveLength(1);
  });

  it('a track still loading starts when ready, and the old one keeps playing until then', () => {
    const { b, d, step } = setup();
    d.request('title');
    b.notReady.add('mus_z1');
    d.request('z1');
    step(0.5);
    expect(b.started('mus_z1')).toHaveLength(0);
    expect(b.started('mus_title')[0]!.stopAt).toBeNull();
    b.notReady.delete('mus_z1');
    step(0.1);
    expect(b.started('mus_z1')).toHaveLength(1);
    expect(b.started('mus_title')[0]!.stopAt).not.toBeNull();
  });

  it('act_clear is a jingle: the track fades, it plays once, silence after', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('z1');
    step(2);
    d.goal();
    expect(b.ambience.at(-1)!.db).toBe(AUDIO_CONFIG.goalAmbienceDb);
    d.request('act_clear');
    expect(d.state).toBe('jingle');
    const z1 = b.started('mus_z1')[0]!;
    expect(z1.fades.at(-1)!.dur).toBe(AUDIO_CONFIG.jingleFadeSec);
    expect(b.started('mus_act_clear')).toHaveLength(1);
    step(6);
    expect(d.currentTrack()).toBe('');
    d.request('game_over');
    expect(d.state).toBe('defeat');
  });
});

describe('music director: bosses', () => {
  it('a boss stage approaches with p1 muffled behind the door', () => {
    const { b, d, step } = setup();
    d.setStage(ACT);
    d.request('z1');
    step(3);
    d.setStage(RUG);
    d.request('boss');
    expect(d.state).toBe('boss_approach');
    const p1 = b.started('mus_boss_rug_pull_p1')[0]!;
    expect(p1.gainDb).toBe(AUDIO_CONFIG.introDipDb);
    expect(p1.offset).toBe(0);
    expect(b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.approachLowpassHz);
    expect(b.started('mus_z1')[0]!.stopAt).not.toBeNull();
  });

  it('bossIntro: the sting plays, then p1 from bar 0 on the next 50 ms after it', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    d.setStage(RUG);
    d.request('boss');
    step(2.013);
    const approach = b.started('mus_boss_rug_pull_p1')[0]!;
    const t = b.t;
    d.bossIntro();
    expect(d.state).toBe('boss_intro');
    expect(b.stingers.at(-1)).toEqual({ id: 'stg_boss_intro', when: t });
    expect(approach.fades.at(-1)!.dur).toBe(AUDIO_CONFIG.introFadeSec);
    expect(b.ambience.at(-1)!.db).toBe(AUDIO_CONFIG.bossIntroAmbienceDb);
    // Scheduled ahead on the context clock, at once.
    step(1 / 60);
    const p1 = b.started('mus_boss_rug_pull_p1')[1]!;
    const t0 = Math.ceil((t + 1.6) / 0.05) * 0.05;
    expect(p1.when).toBeCloseTo(t0, 6);
    expect(p1.offset).toBe(0);
    expect(p1.gainDb).toBe(0);
    expect(d.state).toBe('boss_p1');
    expect(b.filters.at(-1)!.hz).toBeNull();
  });

  it('a late p1 waits on its bar grid; a failed one falls back to the shared track', () => {
    const { b, d, step } = setup();
    d.setStage(RUG);
    b.notReady.add('mus_boss_rug_pull_p1');
    d.request('boss');
    d.bossIntro();
    const t0 = Math.ceil(1.6 / 0.05) * 0.05;
    step(2.5);
    expect(b.started('mus_boss_rug_pull_p1')).toHaveLength(0);
    b.notReady.delete('mus_boss_rug_pull_p1');
    step(0.05);
    const p1 = b.started('mus_boss_rug_pull_p1')[0]!;
    const bar = (4 * 60) / 152;
    expect(((p1.when - t0) / bar) % 1).toBeCloseTo(0, 6);

    const f = setup();
    f.d.setStage(RUG);
    f.b.failed.add('mus_boss_rug_pull_p1');
    f.d.request('boss');
    f.d.bossIntro();
    f.step(2);
    expect(f.b.last().id).toBe('mus_boss');
    expect(f.d.state).toBe('boss_p1');
  });

  it('bossPhase(2) at 10.3 s (152 BPM) swaps to p2 on a bar at least 0.5 s ahead, continuing the phrase', () => {
    const { b, d, step } = setup();
    d.setStage(RUG);
    d.request('boss');
    d.bossIntro();
    step(2);
    const p1 = b.started('mus_boss_rug_pull_p1').at(-1)!;
    step(10.3 - b.t);
    expect(b.t).toBeCloseTo(10.3, 6);
    d.bossPhase(2);
    expect(b.stingers.some((s) => s.id === 'stg_boss_phase_riser' && Math.abs(s.when - 10.3) < 1e-6)).toBe(true);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    const bar = (4 * 60) / 152;
    const loop = bar * 31;
    expect(p2.when - 10.3).toBeGreaterThanOrEqual(AUDIO_CONFIG.minSwapAhead);
    expect(p2.when - 10.3).toBeLessThan(AUDIO_CONFIG.minSwapAhead + bar + AUDIO_CONFIG.minScheduleLead);
    expect(((p2.when - p1.when) / bar) % 1).toBeCloseTo(0, 6);
    expect(p2.offset).toBeCloseTo(((p2.when - p1.when) % loop + loop) % loop, 6);
    // Equal-power crossfade (AUDIO_SPEC §9: 0.4 s) from the bar line: p2 rises from silence as p1 falls.
    expect(p1.fades.at(-1)).toEqual({ when: p2.when, dur: MUSIC_TIMING.swapFadeSec, toDb: -60 });
    expect(p2.gainDb).toBe(-60);
    expect(p2.fades.at(-1)).toEqual({ when: p2.when, dur: MUSIC_TIMING.swapFadeSec, toDb: 0 });
    // The phase hit is queued and handed over just ahead of the bar, scheduled on it.
    expect(b.stingers.some((s) => s.id === 'stg_boss_phase_hit')).toBe(false);
    step(p2.when - b.t);
    expect(b.stingers.some((s) => s.id === 'stg_boss_phase_hit' && Math.abs(s.when - p2.when) < 1e-9)).toBe(true);
    expect(d.state).toBe('boss_p2');
    expect(nextBar(10.3, 0.12, p1.when, bar, loop)).toBeLessThanOrEqual(p2.when);
  });

  it('phase 3 adds a tension hit every 8 bars and a heartbeat when desperate', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    toBossP1(ctx);
    d.bossPhase(2);
    step(2);
    const p2 = b.started('mus_boss_rug_pull_p2')[0]!;
    d.bossPhase(3, true);
    expect(d.state).toBe('boss_p3');
    expect(b.heartbeat.at(-1)).toEqual({ on: true, rate: AUDIO_CONFIG.desperateHeartbeatRate });
    step(40);
    const hits = b.stingers.filter((s) => s.id === 'stg_boss_tension_hit').map((s) => s.when);
    const period = 8 * ((4 * 60) / 152);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const start = p2.when - p2.offset;
    for (const h of hits) {
      const k = (h - start) / period;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
    }
    for (let i = 1; i < hits.length; i++) expect(hits[i]! - hits[i - 1]!).toBeCloseTo(period, 6);
  });

  it('final blow drops music and ambience to −30 dB in 10 ms; the explosion brings the defeat stinger', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toBossP1(ctx);
    d.bossFinalBlow();
    expect(d.state).toBe('final_blow');
    const f = p1.fades.at(-1)!;
    expect(f.toDb).toBe(MUSIC_TIMING.finalBlowDb);
    expect(f.dur).toBe(MUSIC_TIMING.finalBlowAttackSec);
    expect(b.ambience.at(-1)!.db).toBe(MUSIC_TIMING.finalBlowDb);
    step(0.3);
    d.bossExploded();
    expect(d.state).toBe('victory');
    expect(b.stingers.at(-1)!.id).toBe('stg_boss_defeated');
    d.request('act_clear');
    expect(d.state).toBe('victory');
    expect(b.started('mus_act_clear')).toHaveLength(1);
  });

  it('a slot takes the first id the bank knows', () => {
    const ctx = setup();
    ctx.b.sounds.delete('stg_boss_defeated');
    ctx.b.sounds.add('stg_boss_victory');
    toBossP1(ctx);
    ctx.d.bossExploded();
    expect(ctx.b.stingers.at(-1)!.id).toBe('stg_boss_victory');
  });

  it('perBossThemes false, or a missing p1, plays the shared pair', () => {
    const off = setup({ perBossThemes: false });
    toBossP1(off);
    expect(off.b.started('mus_boss')).toHaveLength(2);
    expect(off.b.started('mus_boss_rug_pull_p1')).toHaveLength(0);
    off.d.bossPhase(2);
    off.step(2);
    expect(off.b.started('mus_boss_p2')).toHaveLength(1);

    const missing = setup();
    missing.b.missing.add('mus_boss_rug_pull_p1');
    toBossP1(missing);
    expect(missing.b.started('mus_boss').length).toBeGreaterThan(0);
  });

  it('a respawn in the arena dips back to the approach without restarting, and the intro runs again', () => {
    const ctx = setup();
    const { b, d, step } = ctx;
    const p1 = toBossP1(ctx);
    d.playerDied();
    expect(b.level(p1)).toBe(AUDIO_CONFIG.deathTrackDb);
    expect(b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.deathFilterHz);
    step(2);
    d.setStage(RUG);
    d.request('boss');
    expect(d.state).toBe('boss_approach');
    expect(b.started('mus_boss_rug_pull_p1')).toHaveLength(2);
    expect(b.level(p1)).toBe(AUDIO_CONFIG.introDipDb);
    expect(b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.approachLowpassHz);
    d.bossApproach(); // arena ready: same state, nothing new
    expect(b.started('mus_boss_rug_pull_p1')).toHaveLength(2);
    d.bossIntro();
    step(3);
    expect(d.state).toBe('boss_p1');
  });
});

describe('music director: shipped ids', () => {
  it('plays only manifest stingers by default, and silent slots are skipped', () => {
    const b = new FakeBackend();
    b.sounds = new Set(['stg_boss_intro', 'stg_boss_phase_riser', 'stg_boss_victory', 'sfx_heartbeat_loop']);
    const d = new MusicDirector(b);
    d.setStage(RUG);
    d.request('boss');
    d.bossIntro();
    b.t = 3;
    d.update();
    d.bossPhase(2);
    d.bossPhase(3);
    for (let i = 0; i < 3000; i++) {
      b.t += 1 / 60;
      d.update();
    }
    d.bossFinalBlow();
    d.bossExploded();
    for (let i = 0; i < 30; i++) {
      b.t += 1 / 60;
      d.update();
    }
    expect([...new Set(b.stingers.map((s) => s.id))].sort()).toEqual(['stg_boss_intro', 'stg_boss_phase_riser', 'stg_boss_victory']);
  });
});

describe('music director: modifiers', () => {
  it('low health lowpasses (act 1200 Hz, arena 2000 Hz) with a heartbeat, and lets go', () => {
    const { b, d } = setup();
    d.setStage(ACT);
    d.request('z1');
    d.setLowHealth(true);
    expect(b.filters.at(-1)).toEqual({ hz: AUDIO_CONFIG.lowHealthHz.act, glide: AUDIO_CONFIG.lowHealthGlideSec });
    expect(b.heartbeat.at(-1)).toEqual({ on: true, rate: 1 });
    d.setLowHealth(false);
    expect(b.filters.at(-1)).toEqual({ hz: null, glide: AUDIO_CONFIG.lowHealthReleaseSec });
    expect(b.heartbeat.at(-1)!.on).toBe(false);

    const arena = setup();
    toBossP1(arena);
    arena.d.setLowHealth(true);
    expect(arena.b.filters.at(-1)!.hz).toBe(AUDIO_CONFIG.lowHealthHz.boss);
    arena.d.setStage(RUG); // a stage load clears it
    expect(arena.b.filters.at(-1)!.hz).toBeNull();
  });

  it('the deepest duck wins, then releases when it ends', () => {
    const { b, d, step } = setup();
    d.duck(-4, 250);
    expect(b.ducks.at(-1)).toEqual({ db: -4, sec: AUDIO_CONFIG.duckAttackSec });
    d.duck(-18, 1000);
    expect(b.ducks.at(-1)!.db).toBe(-18);
    d.duck(-6, 500);
    expect(b.ducks.at(-1)!.db).toBe(-18);
    step(0.6);
    expect(b.ducks.at(-1)!.db).toBe(-18);
    step(0.5);
    expect(b.ducks.at(-1)).toEqual({ db: 0, sec: AUDIO_CONFIG.duckReleaseSec });
  });

  it('logs every state change', () => {
    const ctx = setup();
    toBossP1(ctx);
    expect(ctx.d.log.map((l) => l.split(' ')[1])).toEqual(['silent→boss_approach', 'boss_approach→boss_intro', 'boss_intro→boss_p1']);
  });
});
