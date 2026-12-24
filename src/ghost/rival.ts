// The rival: a run from outside, chosen to race in place of the best run on
// this device. The choice lives only here, for as long as the page is open: it
// is never saved. Its text is trusted no more than a stored one.

import { decodeGhost, type GhostTrack } from './ghost_codec';

let chosen: string | null = null;

export const GhostRival = {
  /** Races this run (GhostWriter.finish) from the next attempt on; null: the own best again. */
  choose(text: string | null): void {
    chosen = text;
  },

  /** The chosen run, when it can be read and was played on this act and layout. */
  load(act: string, layout: number): GhostTrack | null {
    return chosen === null ? null : decodeGhost(chosen, act, layout);
  },
};
