// Leftover presses must not skip a screen that comes up while the player is tapping through the
// one before it. The gate opens after `grace` seconds without a press; a press before that is
// ignored, and from then on it takes TAPPING_GAP quiet seconds. Once open it stays open.

/** Quiet seconds asked of a player who was still tapping when the screen came up. */
export const TAPPING_GAP = 1;

export class PressGate {
  private quiet = 0;
  private opened = false;

  constructor(private need: number) {}

  update(delta: number): void {
    if (this.opened) return;
    this.quiet += delta;
    this.opened = this.quiet >= this.need;
  }

  isOpen(): boolean {
    return this.opened;
  }

  /** A press: true when it counts. */
  press(): boolean {
    if (this.opened) return true;
    this.quiet = 0;
    this.need = TAPPING_GAP;
    return false;
  }
}
