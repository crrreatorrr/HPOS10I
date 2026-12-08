// A hidden tab is silent: the frame loop (and with it the pause ducking) stops in a hidden tab,
// so the audio context itself is suspended while hidden and resumed when the tab is back.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeGain {
  readonly gain = { value: 1, setTargetAtTime(): void {} };
  connect(): void {}
}

class FakeContext {
  static last: FakeContext | null = null;
  state: string;
  currentTime = 0;
  destination = {};
  readonly suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  readonly resume = vi.fn(async () => {
    this.state = 'running';
  });
  constructor() {
    this.state = FakeContext.startState;
    FakeContext.last = this;
  }
  static startState = 'running';
  createGain(): FakeGain {
    return new FakeGain();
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

async function freshAudio(startState = 'running') {
  vi.resetModules();
  FakeContext.startState = startState;
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { Audio } = await import('../../src/core/audio');
  const doc = fakeDocument();
  Audio.attach({ AudioContext: FakeContext, addEventListener: () => {}, document: doc } as unknown as Window);
  return { Audio, doc, ctx: FakeContext.last! };
}

describe('audio in a hidden tab', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('suspends the context when the tab hides and resumes it when it is back', async () => {
    const { doc, ctx } = await freshAudio();
    doc.set('hidden');
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(ctx.state).toBe('suspended');
    doc.set('visible');
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it('a context still locked (no gesture yet) is not resumed by the tab coming back', async () => {
    const { doc, ctx } = await freshAudio('suspended');
    doc.set('hidden');
    doc.set('visible');
    expect(ctx.resume).not.toHaveBeenCalled();
  });
});
