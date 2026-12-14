// The context's life (AUDIO_SPEC §9): it is created only by the first gesture (a throwing
// constructor leaves the game silent), a hidden tab fades the master out over 50 ms and then
// suspends, the tab coming back resumes and fades in over 150 ms, and an iOS 'interrupted'
// context is resumed by the next gesture, the tab coming back, or the periodic retry.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HIDDEN, RECOVERY } from '../../src/core/audio_config';

class FakeParam {
  value = 1;
  target: number | null = null;
  rampSec: number | null = null;
  setTargetAtTime(v: number, _when: number, tau: number): void {
    this.target = v;
    this.rampSec = tau * 3;
  }
}

class FakeGain {
  readonly gain = new FakeParam();
  connect(): void {}
}

class FakeContext {
  static last: FakeContext | null = null;
  static created = 0;
  static startState = 'running';
  state: string;
  currentTime = 0;
  destination = {};
  readonly gains: FakeGain[] = [];
  private readonly listeners: (() => void)[] = [];
  readonly suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  /** false: resume() resolves but the context stays as it is (no user activation). */
  static resumeAllowed = true;
  readonly resume = vi.fn(async () => {
    if (FakeContext.resumeAllowed) this.state = 'running';
  });
  constructor() {
    this.state = FakeContext.startState;
    FakeContext.last = this;
    FakeContext.created++;
  }
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  addEventListener(_type: string, fn: () => void): void {
    this.listeners.push(fn);
  }
  /** The system changes the state (iOS interruption, its end). */
  set(state: string): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }
}

function fakeDocument() {
  const listeners = new Map<string, (() => void)[]>();
  const doc = {
    visibilityState: 'visible' as 'visible' | 'hidden',
    addEventListener(type: string, fn: () => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    createElement: () => ({ canPlayType: () => 'probably' }),
    set(state: 'visible' | 'hidden') {
      doc.visibilityState = state;
      for (const fn of listeners.get('visibilitychange') ?? []) fn();
    },
  };
  return doc;
}

async function freshAudio(startState = 'running', Ctor: unknown = FakeContext) {
  vi.resetModules();
  FakeContext.startState = startState;
  FakeContext.last = null;
  FakeContext.created = 0;
  FakeContext.resumeAllowed = true;
  const fetch = vi.fn(() => Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', fetch);
  const { Audio } = await import('../../src/core/audio');
  const doc = fakeDocument();
  const gestures = new Map<string, () => void>();
  const win = {
    AudioContext: Ctor,
    document: doc,
    addEventListener: (type: string, fn: () => void) => gestures.set(type, fn),
  };
  Audio.attach(win as unknown as Window);
  const press = (type = 'keydown') => gestures.get(type)?.();
  return { Audio, doc, press, gestures, fetch };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the audio context', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('is created only by the first gesture, and nothing is fetched before it', async () => {
    const { Audio, press, gestures, fetch } = await freshAudio();
    expect(FakeContext.created).toBe(0);
    expect([...gestures.keys()]).toEqual(expect.arrayContaining(['pointerdown', 'keydown', 'touchend', 'click']));
    Audio.play('ui_menu_move');
    Audio.tick(false, false);
    expect(fetch).not.toHaveBeenCalled();
    expect(Audio.isLocked()).toBe(true);
    press('click');
    expect(FakeContext.created).toBe(1);
    expect(Audio.isLocked()).toBe(false);
    press('keydown');
    expect(FakeContext.created).toBe(1);
  });

  it('a constructor that throws leaves the game silent, and nothing throws', async () => {
    const Throwing = function () {
      throw new Error('too many contexts');
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { Audio, press, fetch } = await freshAudio('running', Throwing);
    expect(() => press()).not.toThrow();
    expect(() => press()).not.toThrow();
    expect(() => {
      Audio.play('sfx_spring', { x: 1, y: 2 });
      Audio.loop('wind', 'sfx_player_wind_loop').setPos(3, 4);
      Audio.playMusic('title');
      Audio.tick(true, true);
      Audio.tick(false, true);
    }).not.toThrow();
    expect(Audio.isLocked()).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a gamepad press tries the unlock (the button-poll unlock) and raises the hint', async () => {
    // (A browser that refuses: see the next test.)
    const { Audio } = await freshAudio('suspended');
    const hints: boolean[] = [];
    Audio.unlockHintChanged.connect((on) => hints.push(on));
    Audio.tick(false, true);
    expect(FakeContext.created).toBe(1);
    expect(FakeContext.last!.resume).toHaveBeenCalledTimes(1);
    await settle();
    // This fake lets the pad resume (some browsers do): unlocked, hint down.
    expect(Audio.isLocked()).toBe(false);
    expect(hints).toEqual([true, false]);
  });
});

describe('a gamepad press a browser does not count as a gesture', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('keeps the hint up, retries at most every padResumeEveryFrames, and a key press unlocks', async () => {
    const { Audio, press } = await freshAudio('suspended');
    FakeContext.resumeAllowed = false;
    const hints: boolean[] = [];
    Audio.unlockHintChanged.connect((on) => hints.push(on));
    for (let i = 0; i < RECOVERY.padResumeEveryFrames; i++) Audio.tick(false, true);
    await settle();
    const ctx = FakeContext.last!;
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    Audio.tick(false, true);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(Audio.isLocked()).toBe(true);
    expect(hints[0]).toBe(true);
    expect(hints).not.toContain(false);
    FakeContext.resumeAllowed = true;
    press('pointerdown');
    expect(Audio.isLocked()).toBe(false);
    expect(hints.at(-1)).toBe(false);
  });
});

describe('audio in a hidden tab', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('fades the master out over 50 ms, then suspends; back: resumes and fades in over 150 ms', async () => {
    const { doc, press } = await freshAudio();
    press();
    const ctx = FakeContext.last!;
    const master = ctx.gains[2]!.gain;
    doc.set('hidden');
    expect(master.target).toBe(0);
    expect(master.rampSec).toBeCloseTo(HIDDEN.fadeOutSec);
    expect(ctx.suspend).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, HIDDEN.fadeOutSec * 1000 + 30));
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('suspended');
    doc.set('visible');
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(master.target).toBe(1);
    expect(master.rampSec).toBeCloseTo(HIDDEN.fadeInSec);
  });

  it('a tab that comes back within the fade is not suspended', async () => {
    const { doc, press } = await freshAudio();
    press();
    const ctx = FakeContext.last!;
    doc.set('hidden');
    doc.set('visible');
    await new Promise((r) => setTimeout(r, HIDDEN.fadeOutSec * 1000 + 30));
    expect(ctx.suspend).not.toHaveBeenCalled();
  });

  it('no gesture yet: no context, nothing to suspend or resume', async () => {
    const { doc } = await freshAudio('suspended');
    doc.set('hidden');
    doc.set('visible');
    expect(FakeContext.last).toBeNull();
  });
});

describe('an interrupted context (iOS)', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('is resumed at once, by the retry in tick, by a gesture and by the tab coming back', async () => {
    const { Audio, doc, press } = await freshAudio();
    press();
    const ctx = FakeContext.last!;
    ctx.resume.mockImplementation(async () => {}); // the interruption is still on: stays interrupted
    ctx.set('interrupted');
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    for (let i = 0; i < RECOVERY.resumeEveryFrames; i++) Audio.tick(false, false);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    press('touchend');
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    doc.set('hidden');
    doc.set('visible');
    expect(ctx.resume).toHaveBeenCalledTimes(4);
    // While interrupted nothing new starts (no burst of stale effects at the resume).
    expect(Audio.debugState().voices).toBe(0);
    ctx.set('running');
    expect(Audio.isLocked()).toBe(false);
  });
});
