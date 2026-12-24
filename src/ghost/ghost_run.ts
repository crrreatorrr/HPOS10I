// One attempt at an act, from GameState.levelStarted to the goal: what is
// being recorded, and the run to race meanwhile: the chosen rival's (rival.ts)
// or else the best on this device. It outlives the levels (every respawn builds
// a new one), and it counts on the attempt clock (GameState.attemptTime, in
// ticks), which no death or RESTART rewinds. So the deaths and the walk back
// are part of the run, as they are of its time.

import { GameState } from '../core/game_state';
import { Settings } from '../core/settings';
import { Signal } from '../runtime/signal';
import { PHYSICS_FPS } from '../runtime/tree';
import { GhostWriter, type GhostTrack } from './ghost_codec';
import { GhostStore } from './ghost_store';
import { GhostRival } from './rival';

/** A run that reached the goal. */
export interface FinishedRun {
  /** The run itself, even when another one stays the best on this device; null when it was too long to keep. */
  text: string | null;
  /**
   * The ghost it raced, a rival's or the own best, and how many ticks this run was faster (below 0:
   * the ghost won). Null when there was none or GHOST is off.
   */
  against: { rival: boolean; lead: number } | null;
}

/** An attempt that has begun. */
export interface StartedRun {
  /** "zone:act". */
  act: string;
  /** The time in ticks of the rival it races; null when none is chosen, or it cannot be raced here. */
  rival: number | null;
}

/** An attempt at an act has begun: its first level is built, before its first tick. */
export const runStarted = new Signal<[StartedRun]>();

/**
 * An act is cleared: at the end of the goal's own tick, after levelCompleted. Not when a fault has
 * switched the ghost off in this attempt.
 */
export const runFinished = new Signal<[FinishedRun]>();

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
  /** Read as the attempt begins, whatever GHOST says: a rival chosen later is for the next one. */
  private readonly rival: GhostTrack | null;
  private track: GhostTrack | null = null;
  private asked = false;

  /** @param act "zone:act", as in the progress save. @param layout layoutOf() the act. */
  constructor(
    readonly act: string,
    readonly layout: number,
  ) {
    this.rival = GhostRival.load(act, layout);
  }

  /**
   * The run to race: the chosen rival's, or else the best on this device; null when there is none.
   * The best is read when it is first needed.
   */
  best(): GhostTrack | null {
    if (!this.asked) {
      this.asked = true;
      // Read with a rival as well: this is what removes a stored ghost that can't be used.
      const own = GhostStore.load(this.act, this.layout);
      this.track = this.rival ?? own;
    }
    return this.track;
  }

  /** The time of the rival it races, or null. */
  get rivalTicks(): number | null {
    return this.rival?.ticks ?? null;
  }

  get recording(): boolean {
    return !this.closed && !this.saved;
  }

  /**
   * The act is cleared: keeps this run if it is the best on this device. Its own stored time is
   * what counts, not the best time in the save (another device or account may hold that one). A
   * tie keeps the old ghost: it was there first, the two are equally fast, and nothing is written.
   * A rival plays no part in it. The run is handed out (runFinished) whether it is kept or not.
   */
  save(): void {
    if (!this.recording) return;
    this.saved = true;
    const text = this.writer.finish(this.act, this.goalTick, this.layout);
    if (text !== null) {
      const old = GhostStore.load(this.act, this.layout);
      if (!old || this.goalTick < old.ticks) GhostStore.save(this.act, text);
    }
    const ghost = Settings.data.ghost ? this.track : null;
    runFinished.emit({ text, against: ghost && { rival: this.rival !== null, lead: ghost.ticks - this.goalTick } });
  }
}
