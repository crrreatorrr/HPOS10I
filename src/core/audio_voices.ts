// Pure voice logic (docs/audio/SOUND_ARCHITECTURE.md §2.4–§2.6): variant choice, pitch and gain
// jitter, the x-only off-screen attenuation, and which voice to steal on a full bus. Pan and
// distance live in audio_spatial.ts (re-exported here).
// No Web Audio here, so tests drive it directly.

import { ENTRY_DEFAULTS } from './audio_config';
import { attenuates, rolloffDb, type AudioView } from './audio_spatial';

export { attenuates, panFor, type AudioView } from './audio_spatial';

export type Rng = () => number;

/**
 * Next variant index in [0, count): with 2 it alternates, with 3 or more it is random but never
 * the last one. `last` is -1 before the first play.
 */
export function pickVariant(count: number, last: number, rand: Rng): number {
  if (count <= 1) return 0;
  if (last < 0 || last >= count) return Math.min(count - 1, Math.floor(rand() * count));
  if (count === 2) return 1 - last;
  const i = Math.min(count - 2, Math.floor(rand() * (count - 1)));
  return i >= last ? i + 1 : i;
}

export interface Jitter {
  rate: number;
  gainDb: number;
}

/**
 * Playback rate and gain offset for one play: ±pitchJitter (fraction) and ±gainJitterDb. Pass
 * `out` to reuse an object (the engine does, so a play allocates nothing here).
 */
export function jitter(rand: Rng, pitchJitter: number = ENTRY_DEFAULTS.pitchJitter, gainJitterDb: number = ENTRY_DEFAULTS.gainJitterDb, out?: Jitter): Jitter {
  const rate = pitchJitter > 0 ? 1 + (rand() * 2 - 1) * pitchJitter : 1;
  const gainDb = gainJitterDb > 0 ? (rand() * 2 - 1) * gainJitterDb : 0;
  if (!out) return { rate, gainDb };
  out.rate = rate;
  out.gainDb = gainDb;
  return out;
}

/**
 * Gain change (dB, ≤ 0) for a sound at world x, or null when it is too far to play
 * (beyond 3 half widths). Only enemy and world groups attenuate. (x only; audio_spatial.ts has
 * the x + y rolloff.)
 */
export function attenuationFor(x: number, view: AudioView | null, group: string): number | null {
  if (!view || !(view.halfW > 0) || !attenuates(group)) return 0;
  return rolloffDb(Math.abs(x - view.cx) / view.halfW, false, false);
}

/** What the stealing logic needs to know about a playing voice. */
export interface VoiceInfo {
  priority: number;
  /** Start order (a counter or a time): lower is older. */
  started: number;
  /** Loops and emitters are reserved: one-shots never steal them. */
  reserved?: boolean;
}

/**
 * The voice to stop so a new one at `priority` can play on a full bus: the lowest priority,
 * oldest among equals, never a reserved one. -1 means drop the new sound instead (every
 * candidate outranks it, or nothing can be stolen).
 */
export function chooseVictim(voices: readonly VoiceInfo[], priority: number): number {
  let best = -1;
  for (let i = 0; i < voices.length; i++) {
    const v = voices[i]!;
    if (v.reserved) continue;
    if (best < 0) {
      best = i;
      continue;
    }
    const b = voices[best]!;
    if (v.priority < b.priority || (v.priority === b.priority && v.started < b.started)) best = i;
  }
  if (best < 0) return -1;
  return priority < voices[best]!.priority ? -1 : best;
}

/** The oldest voice of an id (per-id cap): index into `voices`, or -1. */
export function oldestOf(voices: readonly VoiceInfo[]): number {
  let best = -1;
  for (let i = 0; i < voices.length; i++) if (best < 0 || voices[i]!.started < voices[best]!.started) best = i;
  return best;
}

/** Equal-power gain (0–1) for an emitter at distance d: 1 inside `inner`, 0 at `radius`. */
export function emitterGain(d: number, radius: number, inner: number): number {
  if (d <= inner) return 1;
  if (d >= radius) return 0;
  const t = (d - inner) / Math.max(1e-6, radius - inner);
  return Math.cos((t * Math.PI) / 2);
}
