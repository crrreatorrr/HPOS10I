// Pure 2D spatial math (docs/audio/SOUND_ARCHITECTURE.md §2.6): stereo pan from screen x, the
// x-only off-screen fade, and distance rolloff from the listener (the camera centre) for calls
// that also pass a world y. No Web Audio here, so tests drive it directly.
//
// Why StereoPanner and not a PannerNode with HRTF: this is a side-view 2D game whose listener is
// the camera, so there is no front/back or elevation for HRTF to render; HRTF convolves every
// voice (costly on phones), colours the timbre on speakers, and Safari's PannerNode has had
// rolloff and parameter quirks. AUDIO_SPEC asks 2D games to pan by screen x (±0.6). Distance is
// a gain and a lowpass computed here, which is cheaper and stays predictable for the mix.

import { PAN, SPATIAL } from './audio_config';

/** The view a sound is placed against: centre and half extents in world pixels. */
export interface AudioView {
  cx: number;
  cy: number;
  halfW: number;
  /** Half height; without it y distance uses halfW × SPATIAL.defaultAspect. */
  halfH?: number;
}

/** Where a voice sits in the mix. Callers keep one and pass it in (no allocation per play). */
export interface Placement {
  /** Stereo pan −1..1, or null for no panner (unpositioned sounds). */
  pan: number | null;
  /** Gain change in dB (≤ 0). */
  db: number;
  /** Lowpass cutoff (Hz), or null when open. */
  lowpassHz: number | null;
}

export function newPlacement(): Placement {
  return { pan: null, db: 0, lowpassHz: null };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Stereo pan for world x: −0.6 at the left edge, 0.6 at the right, clamped. */
export function panFor(x: number, view: AudioView | null): number {
  if (!view || !(view.halfW > 0) || !Number.isFinite(x)) return 0;
  return clamp((x - view.cx) / view.halfW, -1, 1) * PAN.width;
}

/** Groups that fade with distance (§2.6); player, boss, UI, ambience and stingers never do. */
export function attenuates(group: string): boolean {
  return group === 'enemy' || group === 'world';
}

/** Sounds at boss priority or above are never skipped and never fade below SPATIAL.protectedMaxDb. */
export function isProtected(priority: number): boolean {
  return priority >= SPATIAL.protectedPriority;
}

/**
 * Distance from the view centre in half-views (1 = the screen edge). With y it is the larger of
 * the x and y distances, so every point of the visible rectangle is ≤ 1; without y, x alone.
 */
export function viewDistance(x: number, y: number | undefined, view: AudioView): number {
  const nx = Math.abs(x - view.cx) / view.halfW;
  if (y === undefined || !Number.isFinite(y)) return nx;
  const halfH = view.halfH !== undefined && view.halfH > 0 ? view.halfH : view.halfW * SPATIAL.defaultAspect;
  const ny = Math.abs(y - view.cy) / halfH;
  return nx > ny ? nx : ny;
}

/**
 * Gain change (dB, ≤ 0) at distance d (half-views), or null when the sound is too far to play.
 * x only (`spatial` false): 0 on screen, −9 dB per half-view past the edge down to −18, skipped
 * beyond 3 (unchanged from the x-only fade). With y: on screen a gentle dip from full level at
 * half way to −1.5 dB at the edge, then the same fade on top. Protected sounds stop at −9 dB and
 * are never skipped.
 */
export function rolloffDb(d: number, spatial: boolean, prot: boolean): number | null {
  let db: number;
  if (d <= 1) {
    if (!spatial || d <= SPATIAL.onScreenFlat) db = 0;
    else {
      const t = (d - SPATIAL.onScreenFlat) / (1 - SPATIAL.onScreenFlat);
      db = SPATIAL.onScreenEdgeDb * t * t;
    }
  } else {
    if (d > PAN.skipBeyondHalves && !prot) return null;
    db = (spatial ? SPATIAL.onScreenEdgeDb : 0) - Math.min(PAN.offscreenMaxDb, PAN.offscreenDbPerHalf * (d - 1));
  }
  if (prot && db < SPATIAL.protectedMaxDb) db = SPATIAL.protectedMaxDb;
  return db;
}

/**
 * Off-screen lowpass (Hz) at distance d, or null when open: exponential from edgeLowpassHz just
 * past the edge to offscreenLowpassHz at the skip distance (protectedMinHz for protected sounds).
 */
export function lowpassFor(d: number, prot: boolean): number | null {
  if (d <= 1) return null;
  const t = Math.min(1, (d - 1) / (PAN.skipBeyondHalves - 1));
  const lo = prot ? SPATIAL.protectedMinHz : SPATIAL.offscreenLowpassHz;
  const hz = SPATIAL.edgeLowpassHz * Math.pow(lo / SPATIAL.edgeLowpassHz, t);
  return hz >= SPATIAL.openHz ? null : hz;
}

/**
 * Places a sound at world (x, y?) for the given group and priority, writing into `out`. Returns
 * false when it is too far to play (only unprotected enemy/world sounds are ever skipped).
 * Without a view the sound is centred at full level. The lowpass applies only with y.
 */
export function placeSound(out: Placement, x: number, y: number | undefined, view: AudioView | null, group: string, priority: number): boolean {
  out.db = 0;
  out.lowpassHz = null;
  if (!view || !(view.halfW > 0) || !Number.isFinite(x)) {
    out.pan = 0;
    return true;
  }
  out.pan = panFor(x, view);
  if (!attenuates(group)) return true;
  const spatial = y !== undefined && Number.isFinite(y);
  const prot = isProtected(priority);
  const d = viewDistance(x, y, view);
  const db = rolloffDb(d, spatial, prot);
  if (db === null) return false;
  out.db = db;
  if (spatial) out.lowpassHz = lowpassFor(d, prot);
  return true;
}
