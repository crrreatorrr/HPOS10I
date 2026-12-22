// The engine on a fake Web Audio context (src/core/audio.ts): loops following x and y, the duck
// shapes and envelopes, voice admission (global cap, steal only once accepted), the repeat gap,
// variants, the final-blow effects dip, arena scopes, the audio log, ended voices disconnecting,
// and a Web Audio that throws never throwing out of the public API.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_CONFIG, DUCK, SPATIAL, VOICES, dbToGain } from '../../src/core/audio_config';
import { stageScopes } from '../../src/core/audio_manifest';

class FakeParam {
  value: number;
  target: number | null = null;
  /** Length (s) of the last ramp: linear end − its start, or 3τ for setTargetAtTime. */
  rampSec: number | null = null;
  private lastSet = 0;
  constructor(v = 1) {
    this.value = v;
  }
  setTargetAtTime(v: number, _when: number, tau: number): void {
    this.target = v;
    this.rampSec = tau * 3;
  }
  setValueAtTime(v: number, when: number): void {
    if (!Number.isFinite(v)) throw new TypeError('non-finite');
    this.target = v;
    this.lastSet = when;
  }
  linearRampToValueAtTime(v: number, when: number): void {
    if (!Number.isFinite(v)) throw new TypeError('non-finite');
    this.target = v;
    this.rampSec = when - this.lastSet;
  }
  cancelScheduledValues(): void {}
}

const heard = (p: FakeParam): number => p.target ?? p.value;

class FakeNode {
  readonly outs: unknown[] = [];
  constructor(readonly kind: string) {}
  connect(n: unknown): unknown {
    this.outs.push(n);
    return n;
  }
  disconnect(): void {
    this.outs.length = 0;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
  constructor() {
    super('gain');
  }
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new FakeParam();
  onended: (() => void) | null = null;
  started: number | null = null;
  stopped: number | null = null;
  constructor() {
    super('source');
  }
  start(when = 0): void {
    this.started = when;
  }
  stop(when = 0): void {
    this.stopped = when;
  }
}

class FakeContext {
  static last: FakeContext;
  state = 'running';
  currentTime = 0;
  /** Makes every node factory throw (a broken or closed context). */
  broken = false;
  readonly destination = new FakeNode('destination');
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  readonly filters: (FakeNode & { type: string; frequency: FakeParam })[] = [];
  readonly panners: (FakeNode & { pan: FakeParam })[] = [];
  constructor() {
    FakeContext.last = this;
  }
  private check(): void {
    if (this.broken) throw new Error('InvalidStateError');
  }
  createGain(): FakeGain {
    this.check();
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createDynamicsCompressor() {
    this.check();
    return Object.assign(new FakeNode('compressor'), {
      threshold: new FakeParam(0), ratio: new FakeParam(1), knee: new FakeParam(0), attack: new FakeParam(0), release: new FakeParam(0),
    });
  }
  createBiquadFilter() {
    this.check();
    const f = Object.assign(new FakeNode('biquad'), { type: '', frequency: new FakeParam(350), Q: new FakeParam(1) });
    this.filters.push(f);
    return f;
  }
  createStereoPanner() {
    this.check();
    const p = Object.assign(new FakeNode('panner'), { pan: new FakeParam(0) });
    this.panners.push(p);
    return p;
  }
  createBufferSource(): FakeSource {
    this.check();
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  decodeAudioData(): Promise<{ duration: number }> {
    return Promise.resolve({ duration: 2 });
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    return Promise.resolve();
  }
}

const settle = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

async function freshAudio(search = '') {
  vi.resetModules();
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  const { Audio, BusDuck } = await import('../../src/core/audio');
  const win: Record<string, unknown> = { AudioContext: FakeContext, addEventListener: () => {}, location: { search } };
  Audio.attach(win as unknown as Window);
  Audio.unlock();
  const ctx = FakeContext.last;
  await settle();
  Audio.setRandom(() => 0.5);
  /** Next frame, `sec` later on the audio clock. */
  const step = (sec = 0.05) => {
    ctx.currentTime += sec;
    Audio.tick(false, false);
  };
  return { Audio, BusDuck, ctx, win, step, npc: ctx.gains[7]! };
}

describe('loops follow their emitter (setPos)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('x and y: off screen vertically is quieter and lowpassed, back on screen restores it', async () => {
    const { Audio, ctx, step } = await freshAudio();
    Audio.setView(() => ({ cx: 500, cy: 300, halfW: 212, halfH: 120 }));
    const e = Audio.bank.resolve('sfx_player_wind_loop')!;
    e.group = 'world'; // a world loop (the shipped world loops are still pending)
    step();
    const h = Audio.loop('hum', 'sfx_player_wind_loop', { x: 500, y: 300, fadeIn: 0 });
    expect(h.active).toBe(true);
    const src = ctx.sources.at(-1)!;
    const gain = src.outs[0] as FakeGain;
    const base = e.gainDb ?? 0;
    expect(heard(gain.gain)).toBeCloseTo(dbToGain(base));
    step();
    h.setPos(500, 300 - 240); // two half-heights above the camera
    expect(heard(gain.gain)).toBeCloseTo(dbToGain(base + SPATIAL.onScreenEdgeDb - 9));
    const filter = src.outs[0] as FakeNode & { frequency: FakeParam };
    expect(filter.kind).toBe('biquad');
    expect(heard(filter.frequency)).toBeLessThan(SPATIAL.edgeLowpassHz);
    expect(filter.outs).toEqual([gain]);
    step();
    h.setPos(500, 300);
    expect(heard(gain.gain)).toBeCloseTo(dbToGain(base));
    expect(heard(filter.frequency)).toBe(20000);
    // setX keeps the last y and pans.
    h.setPos(500, 300 + 240);
    h.setX(712);
    const panner = gain.outs[0] as FakeNode & { pan: FakeParam };
    expect(heard(panner.pan)).toBeCloseTo(0.6);
    expect(heard(gain.gain)).toBeCloseTo(dbToGain(base + SPATIAL.onScreenEdgeDb - 9));
  });

  it('x only keeps the x-only fade (no lowpass); a loop too far stays at the floor', async () => {
    const { Audio, ctx, step } = await freshAudio();
    Audio.setView(() => ({ cx: 500, cy: 300, halfW: 212, halfH: 120 }));
    const e = Audio.bank.resolve('sfx_player_wind_loop')!;
    e.group = 'enemy';
    step();
    const h = Audio.loop('hum', 'sfx_player_wind_loop', { x: 500, fadeIn: 0 });
    const src = ctx.sources.at(-1)!;
    const gain = src.outs[0] as FakeGain;
    const filters = ctx.filters.length;
    h.setPos(500 + 424); // 2 half-widths: −9 dB
    expect(heard(gain.gain)).toBeCloseTo(dbToGain((e.gainDb ?? 0) - 9));
    expect(ctx.filters.length).toBe(filters);
    h.setPos(500 + 212 * 5);
    expect(heard(gain.gain)).toBeCloseTo(dbToGain((e.gainDb ?? 0) + SPATIAL.loopFloorDb));
    expect(h.active).toBe(true);
  });

  it('setters that change nothing send nothing (they run every frame)', async () => {
    const { Audio, ctx, step } = await freshAudio();
    Audio.setView(() => ({ cx: 0, cy: 0, halfW: 212, halfH: 120 }));
    step();
    const h = Audio.loop('w', 'sfx_player_wind_loop', { x: 0, rate: 1, fadeIn: 0 });
    const src = ctx.sources.at(-1)!;
    const gain = src.outs[0] as FakeGain;
    const spy = vi.spyOn(gain.gain, 'linearRampToValueAtTime');
    const rate = vi.spyOn(src.playbackRate, 'linearRampToValueAtTime');
    for (let i = 0; i < 10; i++) {
      h.setPos(0, 0);
      h.setGain(0);
      h.setRate(1);
    }
    expect(spy).not.toHaveBeenCalled();
    expect(rate).not.toHaveBeenCalled();
  });

  it('one-shots take y too: an enemy pop above the screen is quieter and darker', async () => {
    const { Audio, ctx, step } = await freshAudio();
    Audio.setView(() => ({ cx: 500, cy: 300, halfW: 212, halfH: 120 }));
    step();
    Audio.play('sfx_spring', { x: 500, y: 300 - 240 });
    const src = ctx.sources.at(-1)!;
    const filter = src.outs[0] as FakeNode & { frequency: FakeParam };
    expect(filter.kind).toBe('biquad');
    expect(filter.frequency.value).toBeLessThan(SPATIAL.edgeLowpassHz);
    step();
    const before = ctx.sources.length;
    Audio.play('sfx_spring', { x: 500, y: 300 + 120 * 4 }); // beyond 3 half-heights: skipped
    expect(ctx.sources.length).toBe(before);
  });
});

describe('ducks', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('values match AUDIO_SPEC §9 and the director reads them', () => {
    expect(DUCK.stinger).toEqual({ db: -8, attackSec: 0.05, releaseSec: 0.5 });
    expect(DUCK.pause).toMatchObject({ musicDb: -8, musicLowpassHz: 900, ambienceDb: -10 });
    expect(DUCK.finalBlow).toEqual({ sfxDb: -12, attackSec: 0.01, holdSec: 0.22, releaseSec: 0.3 });
    expect(AUDIO_CONFIG.duckAttackSec).toBe(DUCK.impact.attackSec);
    expect(AUDIO_CONFIG.duckReleaseSec).toBe(DUCK.impact.releaseSec);
    expect(AUDIO_CONFIG.deathGlideSec).toBe(DUCK.death.attackSec);
    expect(AUDIO_CONFIG.introDipDb).toBe(DUCK.bossIntro.db);
  });

  it('reads every manifest duck shape: { db, holdMs }, the old { db, ms }, "impact", "voice", none', async () => {
    const { Audio, step } = await freshAudio();
    const duck = vi.spyOn(Audio.director, 'duck');
    const e = Audio.bank.resolve('sfx_spring')!;
    const cases: [unknown, number, number][] = [
      [{ db: -4, holdMs: 250 }, -4, 250],
      [{ db: -6, ms: 400 }, -6, 400],
      [{ db: -5 }, -5, 2000],
      ['impact', DUCK.impact.db, DUCK.impact.holdMs],
      ['voice', DUCK.voice.db, 2000],
    ];
    for (const [shape, db, ms] of cases) {
      e.duck = shape as never;
      step();
      Audio.play('sfx_spring');
      expect(duck).toHaveBeenLastCalledWith(db, ms);
    }
    e.duck = null;
    duck.mockClear();
    step();
    Audio.play('sfx_spring');
    expect(duck).not.toHaveBeenCalled();
    // A stinger with no duck of its own: −8 dB held for its length (the shipped stingers are
    // still pending, so a shipped effect plays the part).
    const sting = Audio.bank.resolve('sfx_booster')!;
    sting.group = 'stinger';
    sting.bus = 'music';
    sting.duck = null;
    step();
    Audio.play('sfx_booster');
    expect(duck).toHaveBeenLastCalledWith(DUCK.stinger.db, 2000, true);
    // A stinger with its own duck keeps its level and gets the stinger envelope.
    sting.duck = { db: -4 } as never;
    step();
    Audio.play('sfx_booster');
    expect(duck).toHaveBeenLastCalledWith(-4, 2000, true);
  });

  it('an impact duck attacks and releases with the impact envelope; the deepest active duck wins', async () => {
    const { Audio, step } = await freshAudio();
    const setDuck = vi.spyOn(Audio, 'setDuck');
    const e = Audio.bank.resolve('sfx_spring')!;
    e.duck = { db: -4, holdMs: 250 };
    const f = Audio.bank.resolve('sfx_booster')!;
    f.duck = { db: -8, holdMs: 1000 };
    step();
    Audio.play('sfx_spring');
    expect(setDuck).toHaveBeenLastCalledWith(-4, DUCK.impact.attackSec);
    Audio.play('sfx_booster');
    expect(setDuck).toHaveBeenLastCalledWith(-8, DUCK.impact.attackSec);
    step(0.4); // the −4 one ended: −8 still wins, nothing changes
    expect(setDuck).toHaveBeenLastCalledWith(-8, DUCK.impact.attackSec);
    step(1);
    expect(setDuck).toHaveBeenLastCalledWith(0, DUCK.impact.releaseSec);
  });

  it('BusDuck: keyed, deepest wins, attack of the new deepest, release of the one that ended', async () => {
    const { BusDuck } = await freshAudio();
    const p = new FakeParam(1);
    const d = new BusDuck(p as unknown as AudioParam);
    d.set('a', -4, 0.03, 0.25, 0.3, 0);
    expect(heard(p)).toBeCloseTo(dbToGain(-4));
    expect(p.rampSec).toBeCloseTo(0.03);
    d.set('b', -12, 0.01, 0.1, 0.5, 0);
    expect(heard(p)).toBeCloseTo(dbToGain(-12));
    d.set('a', -4, 0.03, 0.25, 0.3, 0.05); // renewing a key replaces it, never stacks
    expect(d.db).toBe(-12);
    d.update(0.2);
    expect(heard(p)).toBeCloseTo(dbToGain(-4));
    expect(p.rampSec).toBeCloseTo(0.5);
    d.update(0.4);
    expect(heard(p)).toBe(1);
    expect(p.rampSec).toBeCloseTo(0.3);
  });

  it('the final blow dips every non-player effect −12 dB (10 ms), holds 220 ms, releases over 300 ms', async () => {
    const { Audio, ctx, npc, step } = await freshAudio();
    step();
    Audio.play('sfx_spring'); // world: through the npc bus
    expect((ctx.sources.at(-1)!.outs[0] as FakeGain).outs).toContain(npc);
    Audio.play('sfx_player_jump'); // player: straight to the sfx bus
    expect((ctx.sources.at(-1)!.outs[0] as FakeGain).outs).toContain(ctx.gains[0]);
    // The boss's own cues (its final blow, its defeat) land inside the dip: they bypass it.
    expect(Audio.bank.resolve('sfx_boss_hit')!.group).toBe('boss');
    Audio.play('sfx_boss_hit');
    expect((ctx.sources.at(-1)!.outs[0] as FakeGain).outs).toContain(ctx.gains[0]);
    Audio.director.onTransition!({ t: ctx.currentTime, from: 'boss_p2', to: 'final_blow', reason: 'test' });
    expect(heard(npc.gain)).toBeCloseTo(dbToGain(-12));
    expect(npc.gain.rampSec).toBeCloseTo(0.01);
    step(0.15);
    expect(heard(npc.gain)).toBeCloseTo(dbToGain(-12));
    step(0.15);
    expect(heard(npc.gain)).toBe(1);
    expect(npc.gain.rampSec).toBeCloseTo(0.3);
  });
});

describe('voices', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('variants never repeat back to back', async () => {
    const { Audio, ctx, step } = await freshAudio();
    let seed = 1;
    Audio.setRandom(() => ((seed = (seed * 16807) % 2147483647) / 2147483647));
    let last: unknown = null;
    const seen = new Set<unknown>();
    for (let i = 0; i < 20; i++) {
      step();
      Audio.play('sfx_player_jump');
      const buf = ctx.sources.at(-1)!.buffer;
      expect(buf).not.toBe(last);
      seen.add(buf);
      last = buf;
    }
    expect(seen.size).toBe(2);
  });

  it('the same sound again inside minGapMs is dropped; an entry can set its own gap', async () => {
    const { Audio, ctx, step } = await freshAudio();
    expect(VOICES.minGapMs).toBe(25);
    step();
    Audio.play('sfx_spring');
    const n = ctx.sources.length;
    step(0.01);
    Audio.play('sfx_spring');
    expect(ctx.sources.length).toBe(n);
    step(0.02);
    Audio.play('sfx_spring');
    expect(ctx.sources.length).toBe(n + 1);
    Audio.bank.resolve('sfx_spring')!.minGapMs = 200;
    step(0.1);
    Audio.play('sfx_spring');
    expect(ctx.sources.length).toBe(n + 1);
  });

  it('a global cap of 32: a sound outranked everywhere is dropped and stops nothing; an equal one steals the oldest lowest', async () => {
    const { Audio, ctx, step } = await freshAudio();
    const setup = (id: string, bus: 'sfx' | 'ui' | 'ambience', priority: number) => {
      const e = Audio.bank.resolve(id)!;
      e.bus = bus;
      e.group = bus === 'sfx' ? 'world' : bus === 'ui' ? 'ui' : 'ambience';
      e.priority = priority;
      e.maxInstances = 40;
      e.duck = null;
      return e;
    };
    setup('sfx_spring', 'sfx', 99);
    setup('sfx_booster', 'ui', 99);
    setup('sfx_shield_on', 'ambience', 99);
    setup('sfx_shield_pop', 'sfx', 50);
    const play = (id: string, times: number) => {
      for (let i = 0; i < times; i++) {
        step();
        Audio.play(id);
      }
    };
    play('sfx_spring', 14);
    const firstSpring = ctx.sources.at(-14)!;
    play('sfx_booster', 4);
    play('sfx_shield_on', 8);
    for (let i = 0; i < 6; i++) Audio.loop(`l${i}`, 'sfx_player_wind_loop');
    expect(Audio.debugState().voices).toBe(32);
    const n = ctx.sources.length;
    play('sfx_shield_pop', 1); // priority 50 < every other voice: dropped
    expect(ctx.sources.length).toBe(n);
    expect(ctx.sources.some((s) => s.stopped !== null)).toBe(false);
    play('sfx_spring', 1); // equal priority: steals the oldest of the lowest
    expect(ctx.sources.length).toBe(n + 1);
    expect(firstSpring.stopped).not.toBeNull();
    expect(Audio.debugState().voices).toBe(32);
    // Loops are never stolen.
    expect(Audio.debugState().loops).toHaveLength(6);
  });

  it('an ended voice leaves the list and disconnects its nodes', async () => {
    const { Audio, ctx, step } = await freshAudio();
    Audio.setView(() => ({ cx: 0, cy: 0, halfW: 212 }));
    step();
    Audio.play('sfx_spring', { x: 100 });
    const src = ctx.sources.at(-1)!;
    const gain = src.outs[0] as FakeGain;
    const panner = gain.outs[0] as FakeNode;
    expect(Audio.debugState().voices).toBe(1);
    src.onended!();
    expect(Audio.debugState().voices).toBe(0);
    expect(src.outs).toEqual([]);
    expect(gain.outs).toEqual([]);
    expect(panner.outs).toEqual([]);
  });

  it('non-finite options are ignored rather than thrown on', async () => {
    const { Audio, ctx, step } = await freshAudio();
    step();
    Audio.play('sfx_spring', { x: NaN, y: NaN, rate: NaN, gainDb: Infinity });
    expect(ctx.sources.at(-1)!.started).not.toBeNull();
  });
});

describe('a Web Audio that throws', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never throws out of play, loop, its handle, stingers, music or tick', async () => {
    const { Audio, ctx, step } = await freshAudio();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    step();
    const h = Audio.loop('w', 'sfx_player_wind_loop', { x: 0 });
    ctx.broken = true;
    for (const p of [...ctx.gains.map((g) => g.gain), ...ctx.sources.map((s) => s.playbackRate)]) {
      p.linearRampToValueAtTime = () => {
        throw new Error('param');
      };
      p.setTargetAtTime = () => {
        throw new Error('param');
      };
    }
    expect(() => {
      step();
      Audio.play('sfx_spring', { x: 10, y: 10 });
      Audio.play('stg_level_start');
      Audio.playStinger('stg_checkpoint');
      Audio.loop('w2', 'sfx_player_wind_loop', { x: 1, y: 2 }).setPos(3, 4);
      h.setPos(100, 100);
      h.setRate(2);
      h.setGain(-3);
      h.setLowpass(500);
      h.stop();
      Audio.playMusic('title');
      Audio.setVolumes({ master: 0.5 });
      Audio.setMuted(true);
      Audio.tick(true, false);
      Audio.tick(false, true);
      Audio.ambience.setBed('amb_z1_hills');
      Audio.ambience.emitter('e', 'amb_z1_waterfall', { x: 0, y: 0 }).setPos(1, 1);
      Audio.ambience.clear();
      Audio.director.bossPhase(2);
    }).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a view callback that throws is treated as no view', async () => {
    const { Audio, step } = await freshAudio();
    Audio.setView(() => {
      throw new Error('camera gone');
    });
    expect(() => {
      step();
      Audio.play('sfx_spring', { x: 5, y: 5 });
    }).not.toThrow();
  });
});

describe('arena scopes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keep level:* (borrowed world sounds and the act-clear jingle) and load it before the boss explodes', async () => {
    expect(stageScopes('z1_retro_rush_hills', 'boss:rug_pull', 'rug_pull')).toContain('level:*');
    const { Audio } = await freshAudio();
    const stage = { sceneId: 'boss:rug_pull', zoneId: 'z1_retro_rush_hills', stage: 3, bossId: 'rug_pull' };
    Audio.director.setStage(stage);
    Audio.loadScopesFor(stage.zoneId, stage.stage, { sceneId: stage.sceneId, bossId: stage.bossId });
    await settle(60);
    expect(Audio.bufferReady('mus_act_clear')).toBe(true);
    expect(Audio.bufferReady('sfx_ram_slam')).toBe(Audio.bank.playable(Audio.bank.resolve('sfx_ram_slam')!));
    expect(Audio.bufferReady('mus_boss_rug_pull_p1')).toBe(true);
  });
});

describe('?audiolog=1', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps { t, from, to, reason } entries in window.__audioLog: the context and the director', async () => {
    const { Audio, win, ctx } = await freshAudio('?audiolog=1');
    const log = win.__audioLog as { t: number; from: string; to: string; reason: string }[];
    expect(Array.isArray(log)).toBe(true);
    expect(log[0]).toMatchObject({ from: 'none', to: 'running', reason: 'context created' });
    Audio.director.onTransition!({ t: ctx.currentTime, from: 'silent', to: 'menu', reason: 'request title' });
    expect(log.at(-1)).toEqual({ t: 0, from: 'silent', to: 'menu', reason: 'request title' });
  });

  it('is off without the flag', async () => {
    const { win } = await freshAudio();
    expect(win.__audioLog).toBeUndefined();
  });
});

describe('loading failures', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function withFetch(fetchImpl: (url: string) => Promise<unknown>, Ctx: typeof FakeContext = FakeContext) {
    vi.resetModules();
    const fetch = vi.fn(fetchImpl);
    vi.stubGlobal('fetch', fetch);
    const { Audio } = await import('../../src/core/audio');
    Audio.attach({ AudioContext: Ctx, addEventListener: () => {} } as unknown as Window);
    Audio.unlock();
    return { Audio, fetch };
  }
  const ok = { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
  const springCalls = (fetch: { mock: { calls: unknown[][] } }) => fetch.mock.calls.filter((c) => String(c[0]).includes('sfx_spring')).length;

  it('a network error is retried once, then the file plays', async () => {
    let failed = false;
    const { Audio, fetch } = await withFetch(async (url) => {
      if (url.includes('sfx_spring') && !failed) {
        failed = true;
        throw new Error('network');
      }
      return ok;
    });
    await new Promise((r) => setTimeout(r, 900));
    await settle();
    expect(springCalls(fetch)).toBe(2);
    expect(Audio.bufferReady('sfx_spring')).toBe(true);
  });

  it('a 404 is not retried; a server error is tried twice in all; the legacy file stands in', async () => {
    const { Audio, fetch } = await withFetch(async (url) => (url.includes('sfx_spring') ? { ok: false, status: 404 } : ok));
    await new Promise((r) => setTimeout(r, 900));
    await settle();
    expect(springCalls(fetch)).toBe(1);
    expect(Audio.bank.resolve('sfx_spring')!.legacy).toBe('spring');
    expect(Audio.bufferReady('sfx_spring')).toBe(true); // the legacy file stands in
    expect(() => Audio.play('sfx_spring')).not.toThrow();
    vi.unstubAllGlobals();
    const again = await withFetch(async (url) => (url.includes('sfx_spring') ? { ok: false, status: 503 } : ok));
    await new Promise((r) => setTimeout(r, 900));
    await settle();
    expect(springCalls(again.fetch)).toBe(2);
    again.Audio.play('sfx_spring');
    expect(springCalls(again.fetch)).toBe(2); // a failure is cached: no fetch per play
  });

  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  /** Every fetch fails until `net.up`, and every preload has given up; returns the window's listeners too. */
  async function offlineAudio() {
    vi.resetModules();
    vi.useFakeTimers();
    const net = { up: false };
    const fetch = vi.fn(async (_url: string) => {
      if (net.up) return ok;
      throw new Error('offline');
    });
    vi.stubGlobal('fetch', fetch);
    const { Audio } = await import('../../src/core/audio');
    const on: Record<string, () => void> = {};
    Audio.attach({ AudioContext: FakeContext, addEventListener: (type: string, fn: () => void) => (on[type] = fn) } as unknown as Window);
    Audio.unlock();
    for (let calls = -1; calls !== fetch.mock.calls.length; ) {
      calls = fetch.mock.calls.length;
      await wait(800);
    }
    return { Audio, fetch, net, on };
  }

  it('sounds that failed while offline load again when the browser is back online, once', async () => {
    const { Audio, fetch, net, on } = await offlineAudio();
    expect(Audio.bufferFailed('sfx_spring')).toBe(true);
    Audio.playMusic('title');
    await wait(800);
    Audio.tick(false, false);
    expect(Audio.director.currentTrack()).toBe('');
    net.up = true;
    on.online!();
    await wait(100);
    expect(Audio.bufferReady('sfx_spring')).toBe(true);
    expect(Audio.director.currentTrack()).not.toBe('');
    const calls = fetch.mock.calls.length;
    on.online!();
    await wait(1000);
    expect(fetch.mock.calls.length).toBe(calls);
  });

  it('without that event a failed sound is tried again when played, at most every failedRetryMs', async () => {
    const { Audio, fetch, net } = await offlineAudio();
    const play = () => {
      for (let i = 0; i < 50; i++) Audio.play('sfx_spring');
    };
    await wait(15_000);
    const calls = springCalls(fetch);
    play();
    await wait(800);
    expect(springCalls(fetch)).toBe(calls + 2); // one more try (two fetches), failed again
    play();
    await wait(10_000);
    play();
    expect(springCalls(fetch)).toBe(calls + 2);
    net.up = true;
    await wait(5_000);
    Audio.play('sfx_spring');
    await wait(100);
    expect(Audio.bufferReady('sfx_spring')).toBe(true);
  });

  it('a missing file (404) is never asked for again', async () => {
    const { Audio, fetch } = await withFetch(async () => ({ ok: false, status: 404 }));
    await settle();
    const calls = fetch.mock.calls.length;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    Audio.play('sfx_spring');
    await settle();
    expect(fetch.mock.calls.length).toBe(calls);
    vi.restoreAllMocks();
  });

  it('decodes with the callback form where decodeAudioData returns nothing (old Safari)', async () => {
    class CallbackContext extends FakeContext {
      override decodeAudioData(_d?: unknown, done?: (b: unknown) => void): Promise<{ duration: number }> {
        done?.({ duration: 1 });
        return undefined as unknown as Promise<{ duration: number }>;
      }
    }
    const { Audio } = await withFetch(async () => ok, CallbackContext);
    await settle();
    expect(Audio.bufferReady('sfx_spring')).toBe(true);
  });
});

describe('music tracks (backend)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loopEnd is the director loop length (trackTiming), capped at the buffer', async () => {
    const { Audio, ctx } = await freshAudio();
    const { trackTiming } = await import('../../src/core/music_director');
    Audio.requestLoad('mus_z1');
    await settle();
    const h = Audio.startTrack('mus_z1', 0, 0, 0, 0);
    expect(h).not.toBeNull();
    const src = ctx.sources.at(-1)!;
    expect(src.loop).toBe(true);
    const want = Math.min(trackTiming(Audio.trackInfo('mus_z1')).loopLen, 2);
    expect(want).toBeGreaterThan(0);
    expect(src.loopEnd).toBeCloseTo(want);
  });

  it('a stopped track keeps its handle until it ends, so a later fade still reaches it', async () => {
    const { Audio, ctx } = await freshAudio();
    Audio.requestLoad('mus_z1');
    await settle();
    const h = Audio.startTrack('mus_z1', 0, 0, 0, 0)!;
    const src = ctx.sources.at(-1)!;
    const gain = src.outs[0] as FakeGain;
    Audio.stopTrack(h, 1.5);
    expect(src.stopped).toBe(1.5);
    Audio.fadeTrack(h, 0, 0.03, -60);
    expect(heard(gain.gain)).toBe(0);
    src.onended!();
    expect(gain.outs).toEqual([]);
    expect(() => Audio.fadeTrack(h, 0, 0.1, 0)).not.toThrow();
    expect(heard(gain.gain)).toBe(0);
  });

  it('the cap of three sources drops stopped tracks first, then the oldest', async () => {
    const { Audio, ctx } = await freshAudio();
    Audio.requestLoad('mus_z1');
    await settle();
    const a = Audio.startTrack('mus_z1', 0, 0, 0, 0)!;
    const srcA = ctx.sources.at(-1)!;
    Audio.startTrack('mus_z1', 0, 0, 0, 0);
    Audio.startTrack('mus_z1', 0, 0, 0, 0);
    Audio.stopTrack(a, 0);
    ctx.currentTime = 2;
    Audio.startTrack('mus_z1', 0, 0, 0, 0);
    expect(srcA.outs).toEqual([]); // dropped and disconnected
    expect(ctx.sources.filter((s) => s.outs.length > 0)).toHaveLength(3);
  });
});
