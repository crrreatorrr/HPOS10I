// Muting (SOUND: OFF in the pause menu's options) silences the music for good: the pause
// ducking, which retargets the music gain whenever the game pauses or resumes, must not
// bring it back.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeParam {
  value = 1;
  /** The value the last ramp heads for (setTargetAtTime), or null when none ran. */
  target: number | null = null;
  setTargetAtTime(value: number): void {
    this.target = value;
  }
}

class FakeGain {
  readonly gain = new FakeParam();
  connect(): void {}
}

class FakeContext {
  static gains: FakeGain[] = [];
  state = 'running';
  currentTime = 0;
  destination = {};
  createGain(): FakeGain {
    const g = new FakeGain();
    FakeContext.gains.push(g);
    return g;
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
}

async function freshAudio() {
  vi.resetModules();
  FakeContext.gains = [];
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const { Audio } = await import('../../src/core/audio');
  Audio.attach({ AudioContext: FakeContext, addEventListener: () => {} } as unknown as Window);
  Audio.unlock(); // the first gesture creates the context
  const [sfx, music] = FakeContext.gains;
  return { Audio, sfx: sfx!.gain, music: music!.gain };
}

/** What the music bus ends up at: the last ramp's target, or the value set directly. */
const heard = (p: FakeParam): number => p.target ?? p.value;

describe('mute and the pause ducking', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('music muted from the pause menu stays silent when the game resumes', async () => {
    const { Audio, sfx, music } = await freshAudio();
    Audio.tick(false, false);
    Audio.tick(true, false); // paused: the music ducks
    expect(heard(music)).toBeGreaterThan(0);
    Audio.setMuted(true); // OPTIONS > SOUND: OFF
    music.target = null;
    expect(music.value).toBe(0);
    expect(sfx.value).toBe(0);
    Audio.tick(false, false); // resume
    expect(heard(music)).toBe(0);
    Audio.tick(true, false); // and pause again
    expect(heard(music)).toBe(0);
  });

  it('a game that boots muted stays silent through a pause', async () => {
    const { Audio, music } = await freshAudio();
    Audio.setMuted(true);
    Audio.tick(false, false);
    Audio.tick(true, false);
    expect(heard(music)).toBe(0);
    Audio.tick(false, false);
    expect(heard(music)).toBe(0);
  });

  it('unmuted music still ducks while paused and comes back after', async () => {
    const { Audio, music } = await freshAudio();
    Audio.tick(false, false);
    const full = music.value;
    Audio.tick(true, false);
    expect(heard(music)).toBeGreaterThan(0);
    expect(heard(music)).toBeLessThan(full);
    Audio.tick(false, false);
    expect(heard(music)).toBeCloseTo(full);
  });
});
