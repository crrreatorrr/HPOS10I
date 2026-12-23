// One attempt at an act, from GameState.levelStarted to the goal: what is
// being recorded, and the best run to show meanwhile. It outlives the levels
// (every respawn builds a new one), and it counts on the attempt clock
// (GameState.attemptTime, in ticks), which no death or RESTART rewinds. So the
// deaths and the walk back are part of the run, as they are of its time.

import { GameState } from '../core/game_state';
import { PHYSICS_FPS } from '../runtime/tree';
import { GhostWriter, type GhostTrack } from './ghost_codec';
import { GhostStore } from './ghost_store';

/** The attempt clock in ticks. */
export function attemptTick(): number {
  return Math.round(GameState.attemptTime * PHYSICS_FPS);
}

export class GhostRun {
  readonly writer = new GhostWriter();
  /** The goal was reached on this attempt tick (0: not yet). */
  goalTick = 0;
  /** Nothing more is recorded or shown: another attempt has started, or something failed. */
  closed = false;
  private saved = false;
  private track: GhostTrack | null = null;
  private asked = false;

  /** @param act "zone:act", as in the progress save. @param layout layoutOf() the act. */
  constructor(
    readonly act: string,
    readonly layout: number,
  ) {}

  /** The best run on this device, read when it is first needed; null when there is none. */
  best(): GhostTrack | null {
    if (!this.asked) {
      this.asked = true;
      this.track = GhostStore.load(this.act, this.layout);
    }
    return this.track;
  }

  get recording(): boolean {
    return !this.closed && !this.saved;
  }

  /**
   * The act is cleared: keeps this run if it is the best on this device. Its own stored time is
   * what counts, not the best time in the save (another device or account may hold that one). A
   * tie keeps the old ghost: it was there first, the two are equally fast, and nothing is written.
   */
  save(): void {
    if (!this.recording) return;
    this.saved = true;
    const text = this.writer.finish(this.act, this.goalTick, this.layout);
    if (text === null) return;
    const old = GhostStore.load(this.act, this.layout);
    if (!old || this.goalTick < old.ticks) GhostStore.save(this.act, text);
  }
}
