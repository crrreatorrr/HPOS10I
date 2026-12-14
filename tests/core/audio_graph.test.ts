// The engine's Web Audio graph on an extended fake context (docs/audio/SOUND_ARCHITECTURE.md §2.1,
// §2.7, §4): bus order, the limiter, volumes and mute, loops and the pause fade, history aliases.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUS_DB, DUCK, LIMITER, dbToGain } from '../../src/core/audio_config';

class FakeParam {
  value: number;
  target: number | null = null;
  constructor(v = 1) {
    this.value = v;
  }
  setTargetAtTime(v: number): void {
    this.target = v;
  }
  setValueAtTime(v: number): void {
    this.value = v;
    this.target = v;
  }
  linearRampToValueAtTime(v: number): void {
    this.target = v;
  }
  cancelScheduledValues(): void {}
}

/** The level a param heads for. */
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
  readonly destination = new FakeNode('destination');
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  readonly compressors: (FakeNode & { threshold: FakeParam; ratio: FakeParam; knee: FakeParam; attack: FakeParam; release: FakeParam })[] = [];
  readonly filters: (FakeNode & { frequency: FakeParam })[] = [];
  readonly panners: (FakeNode & { pan: FakeParam })[] = [];
  constructor() {
    FakeContext.last = this;
  }
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createDynamicsCompressor() {
    const c = Object.assign(new FakeNode('compressor'), {
      threshold: new FakeParam(0), ratio: new FakeParam(1), knee: new FakeParam(0), attack: new FakeParam(0), release: new FakeParam(0),
    });
    this.compressors.push(c);
    return c;
  }
  createBiquadFilter() {
    const f = Object.assign(new FakeNode('biquad'), { type: '', frequency: new FakeParam(350), Q: new FakeParam(1) });
    this.filters.push(f);
    return f;
  }
  createStereoPanner() {
    const p = Object.assign(new FakeNode('panner'), { pan: new FakeParam(0) });
    this.panners.push(p);
    return p;
  }
  createBufferSource(): FakeSource {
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

async function freshAudio() {
  vi.resetModules();
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  const { Audio } = await import('../../src/core/audio');
  Audio.attach({ AudioContext: FakeContext, addEventListener: () => {} } as unknown as Window);
  Audio.unlock(); // the first gesture creates the context
  const ctx = FakeContext.last;
  // Let the boot and gesture loads settle.
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  const [sfx, music, master, ambience, ui, loops, duck] = ctx.gains;
  return { Audio, ctx, sfx: sfx!, music: music!, master: master!, ambience: ambience!, ui: ui!, loops: loops!, duck: duck! };
}

describe('audio graph', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates sfx and music first, then master, ambience, ui, loops and the music duck', async () => {
    const { sfx, music, master, ambience, ui, loops, duck } = await freshAudio();
    expect(sfx.gain.value).toBeCloseTo(dbToGain(BUS_DB.sfx));
    expect(music.gain.value).toBeCloseTo(dbToGain(BUS_DB.music));
    expect(master.gain.value).toBe(1);
    expect(ui.gain.value).toBeCloseTo(dbToGain(BUS_DB.ui));
    expect(sfx.outs).toEqual([master]);
    expect(music.outs).toEqual([master]);
    expect(ambience.outs).toEqual([master]);
    expect(ui.outs).toEqual([master]);
    expect(loops.outs).toEqual([sfx]);
    expect(duck.outs[0]).toMatchObject({ kind: 'biquad' });
    expect((duck.outs[0] as FakeNode).outs).toEqual([music]);
  });

  it('master goes through the limiter (−6 dB, knee 0, 8:1, 3 ms, 250 ms) to the destination', async () => {
    const { ctx, master } = await freshAudio();
    const comp = ctx.compressors[0]!;
    expect(master.outs).toEqual([comp]);
    expect(comp.outs).toEqual([ctx.destination]);
    expect(LIMITER).toEqual({ threshold: -6, knee: 0, ratio: 8, attack: 0.003, release: 0.25 });
    expect(comp.threshold.value).toBe(-6);
    expect(comp.knee.value).toBe(0);
    expect(comp.ratio.value).toBe(8);
    expect(comp.attack.value).toBe(0.003);
    expect(comp.release.value).toBe(0.25);
  });

  it('nothing but the limiter connects to the destination', async () => {
    const { Audio, ctx } = await freshAudio();
    Audio.play('sfx_spring', { x: 0 });
    Audio.loop('wind', 'sfx_player_wind_loop');
    const all = [...ctx.gains, ...ctx.filters, ...ctx.panners, ...ctx.sources, ...ctx.compressors] as FakeNode[];
    const direct = all.filter((n) => n.outs.includes(ctx.destination));
    expect(direct).toEqual([ctx.compressors[0]]);
  });

  it('volumes scale the buses by v², mute is a direct 0 and unmute restores the volume', async () => {
    const { Audio, sfx, music, master, ambience, ui } = await freshAudio();
    Audio.setVolumes({ master: 0.5, music: 0.5, sfx: 1 });
    expect(heard(master.gain)).toBeCloseTo(0.25);
    expect(heard(music.gain)).toBeCloseTo(dbToGain(BUS_DB.music) * 0.25);
    expect(heard(sfx.gain)).toBeCloseTo(dbToGain(BUS_DB.sfx));
    Audio.setMuted(true);
    for (const b of [sfx, music, ambience, ui]) expect(b.gain.value).toBe(0);
    Audio.setVolumes({ music: 1 }); // still muted
    expect(heard(music.gain)).toBe(0);
    Audio.setMuted(false);
    expect(music.gain.value).toBeCloseTo(dbToGain(BUS_DB.music));
    Audio.setVolumes({ sfx: 0 });
    expect(heard(sfx.gain)).toBe(0);
    expect(heard(ui.gain)).toBe(0);
  });

  it('pause ducks the music 8 dB under a 900 Hz lowpass and fades the loop sub-bus, and all come back', async () => {
    const { Audio, ctx, music, loops, ambience } = await freshAudio();
    const filter = ctx.filters[0]!;
    Audio.tick(true, false);
    expect(DUCK.pause.musicDb).toBe(-8);
    expect(heard(music.gain)).toBeCloseTo(dbToGain(BUS_DB.music - 8));
    expect(heard(ambience.gain)).toBeCloseTo(dbToGain(BUS_DB.ambience - 10));
    expect(heard(filter.frequency)).toBe(900);
    expect(heard(loops.gain)).toBe(0);
    Audio.tick(false, false);
    expect(heard(music.gain)).toBeCloseTo(dbToGain(BUS_DB.music));
    expect(heard(filter.frequency)).toBe(20000);
    expect(heard(loops.gain)).toBe(1);
  });

  it('loop() returns the live handle for the same key and stops it', async () => {
    const { Audio, ctx } = await freshAudio();
    const a = Audio.loop('wind', 'sfx_player_wind_loop', { gainDb: -6, rate: 1.1 });
    expect(a.active).toBe(true);
    const src = ctx.sources.at(-1)!;
    expect(src.loop).toBe(true);
    expect(src.playbackRate.value).toBeCloseTo(1.1);
    const b = Audio.loop('wind', 'sfx_player_wind_loop');
    expect(b).toBe(a);
    expect(ctx.sources.at(-1)).toBe(src);
    a.setRate(1.3);
    expect(heard(src.playbackRate)).toBeCloseTo(1.3);
    Audio.stopLoop('wind');
    expect(a.active).toBe(false);
    expect(src.stopped).not.toBeNull();
    expect(Audio.loop('wind', 'sfx_player_wind_loop')).not.toBe(a);
  });

  it('history records the called id and its legacy name; once per frame per resolved id', async () => {
    const { Audio, ctx } = await freshAudio();
    Audio.history.length = 0;
    const before = ctx.sources.length;
    Audio.play('ui_menu_move');
    Audio.playSfx('menu_move'); // the same sound, same frame
    expect(Audio.history).toEqual(['ui_menu_move', 'menu_move', 'menu_move']);
    expect(ctx.sources.length).toBe(before + 1);
    ctx.currentTime += 0.05; // past the 25 ms repeat gap
    Audio.tick(false, false);
    Audio.playSfx('menu_move');
    expect(ctx.sources.length).toBe(before + 2);
  });

  it('unknown ids are silent no-ops (still recorded)', async () => {
    const { Audio, ctx } = await freshAudio();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = ctx.sources.length;
    expect(() => Audio.play('sfx_not_a_sound', { x: 10 })).not.toThrow();
    const h = Audio.loop('k', 'sfx_not_a_loop');
    expect(h.active).toBe(false);
    expect(() => h.setRate(2)).not.toThrow();
    expect(ctx.sources.length).toBe(before);
    expect(Audio.history).toContain('sfx_not_a_sound');
    warn.mockRestore();
  });

  it('panned sounds go through a stereo panner by screen x', async () => {
    const { Audio, ctx } = await freshAudio();
    Audio.setView(() => ({ cx: 500, cy: 0, halfW: 212 }));
    Audio.tick(false, false);
    Audio.play('sfx_spring', { x: 712 });
    expect(ctx.panners.at(-1)!.pan.value).toBeCloseTo(0.6);
  });

  it('music requested through the director plays into the duck and filter chain, trimmed', async () => {
    const { Audio, ctx, duck } = await freshAudio();
    Audio.playMusic('title');
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 0));
      Audio.tick(false, false);
    }
    expect(Audio.director.state).toBe('menu');
    expect(Audio.currentMusicName()).toBe('title');
    const trackGain = ctx.gains.find((g) => g.outs.includes(duck))!;
    expect(trackGain).toBeTruthy();
    expect(heard(trackGain.gain)).toBeCloseTo(dbToGain(-8));
    const src = ctx.sources.find((s) => s.outs.includes(trackGain))!;
    expect(src.loop).toBe(true);
    Audio.stopMusic();
    expect(src.stopped).not.toBeNull();
  });
});
