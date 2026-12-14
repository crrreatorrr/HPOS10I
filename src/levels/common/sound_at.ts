// Play options for a one-shot at a world point (docs/audio/SOUND_ARCHITECTURE.md, spatial):
// x pans by screen position, and x with y sets the distance rolloff from the listener (the
// camera centre). For event sounds (a hit, a pop, a landing): it returns a new object, so a
// per-tick caller should keep its own options object instead.

import type { PlayOptions } from '../../core/audio';

/** `{ x, y }` of `at`, plus any rate or gain in `extra`. */
export function soundAt(at: { readonly x: number; readonly y: number }, extra?: Omit<PlayOptions, 'x' | 'y'>): PlayOptions {
  return extra ? { ...extra, x: at.x, y: at.y } : { x: at.x, y: at.y };
}
