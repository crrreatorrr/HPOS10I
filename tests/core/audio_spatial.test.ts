// Pure 2D spatial math (src/core/audio_spatial.ts): pan, the x-only off-screen fade, the x + y
// distance rolloff and lowpass, and the protection of boss-priority sounds.
import { describe, expect, it } from 'vitest';
import { PAN, SPATIAL } from '../../src/core/audio_config';
import { isProtected, lowpassFor, newPlacement, panFor, placeSound, rolloffDb, viewDistance, type AudioView } from '../../src/core/audio_spatial';
import { attenuationFor } from '../../src/core/audio_voices';

const view: AudioView = { cx: 500, cy: 300, halfW: 212, halfH: 120 };

describe('view distance', () => {
  it('is 1 on the screen edge in x or y, and the larger of the two', () => {
    expect(viewDistance(500, 300, view)).toBe(0);
    expect(viewDistance(712, 300, view)).toBeCloseTo(1);
    expect(viewDistance(500, 420, view)).toBeCloseTo(1);
    expect(viewDistance(606, 360, view)).toBeCloseTo(0.5);
    expect(viewDistance(606, 540, view)).toBeCloseTo(2);
  });

  it('x only ignores y; a view without halfH uses the game aspect', () => {
    expect(viewDistance(712, undefined, view)).toBeCloseTo(1);
    const noH: AudioView = { cx: 0, cy: 0, halfW: 212 };
    expect(viewDistance(0, 212 * SPATIAL.defaultAspect, noH)).toBeCloseTo(1);
  });
});

describe('rolloff curve', () => {
  it('x only: 0 dB on screen, −9 dB per half view past the edge, −18 floor, skipped beyond 3', () => {
    expect(rolloffDb(0, false, false)).toBe(0);
    expect(rolloffDb(1, false, false)).toBe(0);
    expect(rolloffDb(1.5, false, false)).toBeCloseTo(-4.5);
    expect(rolloffDb(2, false, false)).toBeCloseTo(-9);
    expect(rolloffDb(3, false, false)).toBeCloseTo(-PAN.offscreenMaxDb);
    expect(rolloffDb(3.01, false, false)).toBeNull();
  });

  it('with y: full level to half way, a gentle dip to −1.5 dB at the edge, then the same fade', () => {
    expect(rolloffDb(0.5, true, false)).toBe(0);
    expect(rolloffDb(0.75, true, false)).toBeCloseTo(SPATIAL.onScreenEdgeDb / 4);
    expect(rolloffDb(1, true, false)).toBeCloseTo(SPATIAL.onScreenEdgeDb);
    expect(rolloffDb(2, true, false)).toBeCloseTo(SPATIAL.onScreenEdgeDb - 9);
    expect(rolloffDb(3.5, true, false)).toBeNull();
  });

  it('is monotonic: farther is never louder', () => {
    for (const spatial of [false, true]) {
      let prev = 0;
      for (let d = 0; d <= 3; d += 0.05) {
        const db = rolloffDb(d, spatial, false)!;
        expect(db).toBeLessThanOrEqual(prev + 1e-9);
        prev = db;
      }
    }
  });

  it('boss priority and up is never skipped and never below the protected floor', () => {
    expect(isProtected(90)).toBe(true);
    expect(isProtected(85)).toBe(false);
    expect(rolloffDb(10, false, true)).toBe(SPATIAL.protectedMaxDb);
    expect(rolloffDb(10, true, true)).toBe(SPATIAL.protectedMaxDb);
    expect(rolloffDb(1.2, true, true)).toBeCloseTo(SPATIAL.onScreenEdgeDb - 1.8);
  });

  it('the x-only attenuationFor in audio_voices is the same curve', () => {
    for (const x of [500, 700, 800, 1000, 1136, 1200]) {
      const d = Math.abs(x - view.cx) / view.halfW;
      expect(attenuationFor(x, view, 'enemy')).toBe(rolloffDb(d, false, false));
    }
    expect(attenuationFor(1200, view, 'player')).toBe(0);
  });
});

describe('off-screen lowpass', () => {
  it('is open on screen and closes exponentially to 2.5 kHz at the skip distance', () => {
    expect(lowpassFor(0.9, false)).toBeNull();
    expect(lowpassFor(1, false)).toBeNull();
    const a = lowpassFor(1.5, false)!;
    const b = lowpassFor(2.5, false)!;
    expect(a).toBeLessThan(SPATIAL.edgeLowpassHz);
    expect(b).toBeLessThan(a);
    expect(lowpassFor(3, false)).toBeCloseTo(SPATIAL.offscreenLowpassHz);
    expect(lowpassFor(9, false)).toBeCloseTo(SPATIAL.offscreenLowpassHz);
    expect(lowpassFor(9, true)).toBeCloseTo(SPATIAL.protectedMinHz);
  });
});

describe('placeSound', () => {
  it('x only keeps the old behaviour: pan by x, fade off screen, no lowpass', () => {
    const out = newPlacement();
    expect(placeSound(out, 712, undefined, view, 'enemy', 60)).toBe(true);
    expect(out.pan).toBeCloseTo(PAN.width);
    expect(out.db).toBe(0);
    expect(out.lowpassHz).toBeNull();
    expect(placeSound(out, 500 + 212 * 2, undefined, view, 'world', 50)).toBe(true);
    expect(out.db).toBeCloseTo(-9);
    expect(out.lowpassHz).toBeNull();
    expect(placeSound(out, 500 + 212 * 4, undefined, view, 'world', 50)).toBe(false);
  });

  it('with y: a sound straight above, off screen, is centred, quieter and darker', () => {
    const out = newPlacement();
    expect(placeSound(out, 500, 300 - 240, view, 'enemy', 60)).toBe(true);
    expect(out.pan).toBe(0);
    expect(out.db).toBeCloseTo(SPATIAL.onScreenEdgeDb - 9);
    expect(out.lowpassHz).not.toBeNull();
    expect(placeSound(out, 500, 300 + 120 * 3.5, view, 'enemy', 60)).toBe(false);
  });

  it('on-screen sounds are near full level', () => {
    const out = newPlacement();
    for (const [x, y] of [[500, 300], [600, 350], [700, 410]] as const) {
      placeSound(out, x, y, view, 'world', 50);
      expect(out.db).toBeGreaterThanOrEqual(SPATIAL.onScreenEdgeDb);
      expect(out.lowpassHz).toBeNull();
    }
  });

  it('player, boss, ui and ambience groups only pan', () => {
    const out = newPlacement();
    for (const g of ['player', 'boss', 'ui', 'ambience']) {
      expect(placeSound(out, 5000, 5000, view, g, 50)).toBe(true);
      expect(out.db).toBe(0);
      expect(out.lowpassHz).toBeNull();
      expect(out.pan).toBeCloseTo(PAN.width);
    }
  });

  it('a protected enemy/world sound far away still plays at the floor', () => {
    const out = newPlacement();
    expect(placeSound(out, 9000, 9000, view, 'world', 95)).toBe(true);
    expect(out.db).toBe(SPATIAL.protectedMaxDb);
    expect(out.lowpassHz).toBeCloseTo(SPATIAL.protectedMinHz);
  });

  it('no view, or a non-finite x: centred at full level', () => {
    const out = newPlacement();
    expect(placeSound(out, 9000, 9000, null, 'enemy', 50)).toBe(true);
    expect(out).toEqual({ pan: 0, db: 0, lowpassHz: null });
    expect(placeSound(out, NaN, 0, view, 'enemy', 50)).toBe(true);
    expect(out).toEqual({ pan: 0, db: 0, lowpassHz: null });
    expect(panFor(NaN, view)).toBe(0);
  });
});
