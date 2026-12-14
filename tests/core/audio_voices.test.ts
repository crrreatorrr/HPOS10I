// Pure voice logic (docs/audio/SOUND_ARCHITECTURE.md §2.4–§2.6).
import { describe, expect, it } from 'vitest';
import { attenuationFor, chooseVictim, emitterGain, jitter, oldestOf, panFor, pickVariant } from '../../src/core/audio_voices';

/** A seeded RNG (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('variants', () => {
  it('never repeat immediately; two alternate', () => {
    const rand = seeded(7);
    for (const n of [2, 3, 4, 5]) {
      let last = -1;
      const seen = new Set<number>();
      for (let i = 0; i < 500; i++) {
        const v = pickVariant(n, last, rand);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(n);
        if (last >= 0) expect(v).not.toBe(last);
        if (n === 2 && last >= 0) expect(v).toBe(1 - last);
        seen.add(v);
        last = v;
      }
      expect(seen.size).toBe(n);
    }
    expect(pickVariant(1, 0, rand)).toBe(0);
    expect(pickVariant(0, -1, rand)).toBe(0);
  });
});

describe('jitter', () => {
  it('stays within ±pitch and ±1.5 dB, and covers the range', () => {
    const rand = seeded(42);
    for (const pj of [0.03, 0.06]) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 2000; i++) {
        const j = jitter(rand, pj, 1.5);
        expect(Math.abs(j.rate - 1)).toBeLessThanOrEqual(pj + 1e-12);
        expect(Math.abs(j.gainDb)).toBeLessThanOrEqual(1.5);
        lo = Math.min(lo, j.rate);
        hi = Math.max(hi, j.rate);
      }
      expect(hi - lo).toBeGreaterThan(pj * 1.8);
    }
    expect(jitter(seeded(1), 0, 0)).toEqual({ rate: 1, gainDb: 0 });
  });
});

describe('stealing', () => {
  it('the per-id cap stops the oldest instance', () => {
    expect(oldestOf([{ priority: 50, started: 5 }, { priority: 50, started: 2 }, { priority: 50, started: 9 }])).toBe(1);
    expect(oldestOf([])).toBe(-1);
  });

  it('a full bus steals the lowest priority, oldest among equals', () => {
    const voices = [
      { priority: 70, started: 1 },
      { priority: 40, started: 6 },
      { priority: 40, started: 3 },
      { priority: 90, started: 2 },
    ];
    expect(chooseVictim(voices, 50)).toBe(2);
    expect(chooseVictim(voices, 40)).toBe(2);
  });

  it('a lower-priority new sound is dropped, and reserved loops are never stolen', () => {
    expect(chooseVictim([{ priority: 70, started: 1 }, { priority: 90, started: 2 }], 50)).toBe(-1);
    expect(chooseVictim([{ priority: 10, started: 1, reserved: true }, { priority: 60, started: 2 }], 70)).toBe(1);
    expect(chooseVictim([{ priority: 10, started: 1, reserved: true }], 100)).toBe(-1);
  });
});

describe('pan and attenuation by screen x', () => {
  const view = { cx: 1000, cy: 300, halfW: 212 };

  it('pans centre 0, edges ±0.6, clamped', () => {
    expect(panFor(1000, view)).toBe(0);
    expect(panFor(1212, view)).toBeCloseTo(0.6);
    expect(panFor(788, view)).toBeCloseTo(-0.6);
    expect(panFor(5000, view)).toBeCloseTo(0.6);
    expect(panFor(1106, view)).toBeCloseTo(0.3);
    expect(panFor(1106, null)).toBe(0);
  });

  it('fades enemy and world sounds off screen and skips them far away', () => {
    expect(attenuationFor(1100, view, 'enemy')).toBe(0);
    expect(attenuationFor(1212 + 106, view, 'enemy')).toBeCloseTo(-4.5);
    expect(attenuationFor(1000 + 3 * 212, view, 'world')).toBeCloseTo(-18);
    expect(attenuationFor(1000 + 3 * 212 + 1, view, 'world')).toBeNull();
    expect(attenuationFor(5000, view, 'player')).toBe(0);
    expect(attenuationFor(5000, view, 'boss')).toBe(0);
    expect(attenuationFor(5000, null, 'enemy')).toBe(0);
  });

  it('emitter gain is 1 inside, 0 at the radius, equal power between', () => {
    expect(emitterGain(50, 320, 120)).toBe(1);
    expect(emitterGain(320, 320, 120)).toBe(0);
    expect(emitterGain(220, 320, 120)).toBeCloseTo(Math.SQRT1_2);
  });
});
