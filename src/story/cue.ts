// Which story card is about to play. A tiny module so the screen and the
// installer can share it without importing each other.

export type StoryCue =
  | { kind: 'opening'; zoneId: string; stage: number }
  | { kind: 'card'; zoneId: string; stage: number }
  | { kind: 'incomplete' }
  | { kind: 'portal' };

let cue: StoryCue = { kind: 'incomplete' };

export function currentCue(): StoryCue {
  return cue;
}

export function setCue(next: StoryCue): void {
  cue = next;
}

/** The zone whose backdrop a card shows: its own, the hills for the opening, the last one after The Executive. */
export function storyZone(c: StoryCue): string {
  if (c.kind === 'card') return c.zoneId;
  return c.kind === 'opening' ? 'z1_retro_rush_hills' : 'z4_neon_rush_remix';
}
