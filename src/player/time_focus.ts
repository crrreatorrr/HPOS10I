// Duelist cape Time Focus: half-speed time for 3 seconds of real time, once
// per level (refilled on a fresh level start, not on respawn). Paused time
// does not count. Restored when the window ends, on death and on scene change.
// Another slow motion may run at the same time (the Executive's final hit sets
// tree.timeScale itself): the slowest wins, and the other's scale stays when
// this one ends.

import { GameState } from '../core/game_state';
import { SceneRouter } from '../core/scene_router';
import { RelicLoadout } from '../hub/relic_loadout';
import { Node, ProcessMode } from '../runtime/node';
import { tree } from '../runtime/tree';

const SCALE = 0.5;
const DURATION_MS = 3000;
const USES_PER_LEVEL = 1;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** 'off': not to be had (no cape on, Ranked, or a hub visit still being settled). */
export type FocusState = 'off' | 'ready' | 'active' | 'used';

class TimeFocusNode extends Node {
  private usesLeft = USES_PER_LEVEL;
  private active = false;
  private deadline = 0;
  private pausedAt = 0;
  /** The scale the rest of the game last set, and the one set here (to tell them apart). */
  private others = 1;
  private written = 1;

  constructor() {
    super('TimeFocus');
    this.processMode = ProcessMode.ALWAYS;
  }

  private wired = false;

  /** Connects to GameState (at boot; not at import, which would be an import cycle). */
  wire(): void {
    if (this.wired) return;
    this.wired = true;
    GameState.levelStarted.connect(() => this.onLevelStarted());
  }

  override enterTree(): void {
    this.wire();
  }

  isActive(): boolean {
    return this.active;
  }

  /** What a button for it should show. Reads only. */
  state(): FocusState {
    if (this.active) return 'active';
    if (!RelicLoadout.resolve().time_focus) return 'off';
    return this.usesLeft > 0 ? 'ready' : 'used';
  }

  tryStart(): boolean {
    if (this.active || this.usesLeft <= 0) return false;
    if (tree.paused || !SceneRouter.inGameplay()) return false;
    if (!RelicLoadout.resolve().time_focus) return false;
    this.usesLeft -= 1;
    this.active = true;
    this.pausedAt = 0;
    this.deadline = nowMs() + DURATION_MS;
    this.others = this.written = tree.timeScale;
    this.setScale(SCALE);
    return true;
  }

  /** Ends slow motion. Does not refill the use. */
  restore(): void {
    const was = this.active;
    this.active = false;
    this.pausedAt = 0;
    if (was) this.setScale(1);
  }

  /** Sets `scale`, or what the rest of the game asks for when that is slower. */
  private setScale(scale: number): void {
    if (tree.timeScale !== this.written) this.others = tree.timeScale;
    this.written = Math.min(scale, this.others);
    tree.timeScale = this.written;
  }

  /** The main loop stood still for `ms` (tree.suspended): the slow motion lasts that much longer. */
  skip(ms: number): void {
    if (!this.active || !(ms > 0)) return;
    this.deadline += ms;
    if (this.pausedAt !== 0) this.pausedAt += ms;
  }

  private onLevelStarted(): void {
    this.usesLeft = USES_PER_LEVEL;
    if (RelicLoadout.resolve().ranked) {
      this.active = false;
      this.pausedAt = 0;
      this.deadline = 0;
      tree.timeScale = 1;
    } else {
      this.restore();
    }
  }

  override process(): void {
    if (!this.active) return;
    if (!SceneRouter.inGameplay()) {
      this.restore();
      return;
    }
    if (tree.paused) {
      if (this.pausedAt === 0) this.pausedAt = nowMs();
      this.setScale(1);
      return;
    }
    if (this.pausedAt !== 0) {
      this.deadline += nowMs() - this.pausedAt;
      this.pausedAt = 0;
    }
    if (nowMs() >= this.deadline) {
      this.restore();
      return;
    }
    this.setScale(SCALE);
  }
}

export const TimeFocus = new TimeFocusNode();
