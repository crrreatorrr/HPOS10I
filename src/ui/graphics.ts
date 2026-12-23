// The GRAPHICS option (Settings.data.graphics): AUTO, FULL or LIGHT. LIGHT
// drops decoration that costs drawing time (see the readers of Graphics.light)
// and draws at most 60 pictures a second. It never drops anything the player
// reads the level by: terrain, hazards, enemies, tickets and boss warnings stay.
// Only drawing may read this: the ticks, their random numbers, the timing and
// the scores are the same either way (tests/ui/phone_graphics_ticks.test.ts).
//
// AUTO is FULL on a computer, always. On a phone or tablet it starts from what
// the browser says about the device, then watches the real frame times during
// play and changes its mind at most twice in a visit: up once, when a device
// that looked weak keeps up with ease, and down once, for good, when FULL
// stutters for several seconds. Menus, pauses, slow motion, the first seconds
// of a scene, a hidden tab and single long frames never count. A phone saving
// its battery draws 30 pictures a second and ends in LIGHT too, which suits it.
//
// prefers-reduced-motion is not a hint: it says nothing about speed, and
// COMFORT MOTION (on by default) is the option for it.

import { Settings, type GraphicsMode } from '../core/settings';
import type { FramePacer, SceneTree } from '../runtime/tree';

/** What the browser says about the device; null where it says nothing (many phones give no memory size). */
export interface DeviceHints {
  /** Fingers are the main pointer: a phone or a tablet, not a touch laptop. */
  handheld: boolean;
  memoryGb: number | null;
  cores: number | null;
}

/** A phone with this little memory starts in LIGHT... */
export const WEAK_MEMORY_GB = 2;
/** ...and so does one with a bit more but few cores. */
export const MODEST_MEMORY_GB = 4;
export const MODEST_CORES = 4;

/** Drawing rate in LIGHT (120 Hz phones draw every other frame). */
export const LIGHT_FPS = 60;

/** A frame that took longer than this is slow: a 60 Hz screen missed at least one refresh. */
export const SLOW_FRAME = 0.025;
/** Longer than this is a hitch (a load, a collection), not a drawing rate: left out, unless they come in a row. */
export const HITCH = 0.12;
/** Longer than this the tab was hidden or the device asleep: steady play starts over. */
export const AWAY = 1;
/** Frames judged together: this many, or as many as came in this time (a crawling phone must not wait a minute). */
export const WINDOW_FRAMES = 60;
export const WINDOW_SECONDS = 2;
/** This share of slow frames makes a bad window; a good one has at most GOOD_SHARE... */
export const BAD_SHARE = 0.34;
export const GOOD_SHARE = 0.05;
/** ...and its frames also left this much time unused (seconds of work per frame). */
export const EASY_WORK = 0.005;
/** Bad windows in a row before FULL gives way, and good ones before a cautious LIGHT is lifted. */
export const BAD_WINDOWS = 3;
export const GOOD_WINDOWS = 20;
/** Seconds of steady play before frames count, after a scene change, a pause, slow motion or a hidden tab. */
export const SETTLE_SECONDS = 2;

/** Whether a device looks too weak for FULL before anything was measured. */
export function hintsSayLight(h: DeviceHints): boolean {
  if (!h.handheld || h.memoryGb === null) return false;
  if (h.memoryGb <= WEAK_MEMORY_GB) return true;
  return h.memoryGb <= MODEST_MEMORY_GB && h.cores !== null && h.cores <= MODEST_CORES;
}

export function readHints(win: Window | null = typeof window === 'undefined' ? null : window): DeviceHints {
  const nav = win?.navigator as (Navigator & { deviceMemory?: number }) | undefined;
  const count = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null);
  return {
    handheld: win?.matchMedia?.('(pointer: coarse)').matches === true,
    memoryGb: count(nav?.deviceMemory),
    cores: count(nav?.hardwareConcurrency),
  };
}

/** AUTO's opinion: a start from the hints, then the measured frames. No clock and no DOM of its own. */
export class FrameJudge {
  light = false;
  /** False on a computer: FULL, whatever is measured. */
  private measures = false;
  /** FULL was tried and stuttered: LIGHT for the rest of the visit. */
  private settledLight = false;
  private frames = 0;
  private slow = 0;
  private seconds = 0;
  private work = 0;
  private badRun = 0;
  private goodRun = 0;
  private quiet = 0;
  private hitched = false;

  constructor(hints: DeviceHints) {
    this.measures = hints.handheld;
    this.light = hintsSayLight(hints);
  }

  /** The game was not simply playing: forget the frames so far and wait for steady play again. */
  interrupt(): void {
    this.quiet = 0;
    this.badRun = 0;
    this.goodRun = 0;
    this.clearWindow();
  }

  /** One frame of steady play: seconds since the last one, and seconds of work in it. */
  frame(interval: number, work: number): void {
    if (!this.measures || this.settledLight) return;
    if (interval > AWAY) {
      this.interrupt();
      return;
    }
    const again = this.hitched;
    this.hitched = interval > HITCH;
    if (this.hitched && !again) return;
    if (this.quiet < SETTLE_SECONDS) {
      this.quiet += interval;
      return;
    }
    this.frames++;
    this.seconds += interval;
    this.work += work;
    if (interval > SLOW_FRAME) this.slow++;
    if (this.frames >= WINDOW_FRAMES || this.seconds >= WINDOW_SECONDS) this.closeWindow();
  }

  private closeWindow(): void {
    const share = this.slow / this.frames;
    const easy = this.work / this.frames <= EASY_WORK;
    this.badRun = share >= BAD_SHARE ? this.badRun + 1 : 0;
    this.goodRun = share <= GOOD_SHARE && easy ? this.goodRun + 1 : 0;
    this.clearWindow();
    if (!this.light && this.badRun >= BAD_WINDOWS) {
      this.light = true;
      this.settledLight = true;
    } else if (this.light && this.goodRun >= GOOD_WINDOWS) {
      this.light = false;
      this.goodRun = 0;
    }
  }

  private clearWindow(): void {
    this.frames = 0;
    this.slow = 0;
    this.seconds = 0;
    this.work = 0;
  }
}

class GraphicsImpl implements FramePacer {
  private judge: FrameJudge | null = null;
  private tree: SceneTree | null = null;
  private playing: () => boolean = () => false;
  private scene: unknown = null;

  /** Starts pacing and measuring `tree`; `playing` says whether an act is running (not a menu). */
  attach(tree: SceneTree, playing: () => boolean): void {
    this.tree = tree;
    this.playing = playing;
    tree.pacer = this;
  }

  /** True when decoration should be cut down right now. */
  get light(): boolean {
    const mode = Settings.data.graphics;
    return mode === 'light' || (mode === 'auto' && this.auto.light);
  }

  /** The setting as its row shows it: AUTO also says what it picked, "AUTO (LIGHT)". */
  label(mode: GraphicsMode = Settings.data.graphics): string {
    return mode === 'auto' ? `AUTO (${this.auto.light ? 'LIGHT' : 'FULL'})` : mode.toUpperCase();
  }

  /** AUTO's opinion, made on first use. */
  private get auto(): FrameJudge {
    this.judge ??= new FrameJudge(readHints());
    return this.judge;
  }

  /** Tests: judge as if on this device. */
  useHints(hints: DeviceHints | null): void {
    this.judge = hints ? new FrameJudge(hints) : null;
  }

  // --- FramePacer (the main loop asks and reports; never tests or bots that call advance()) ---

  maxFps(): number {
    return this.light ? LIGHT_FPS : Infinity;
  }

  frameDone(interval: number, work: number): void {
    const t = this.tree;
    if (!t || Settings.data.graphics !== 'auto') return;
    const steady = !t.paused && t.timeScale === 1 && t.hitStopTicks === 0 && t.currentScene === this.scene && this.playing();
    this.scene = t.currentScene;
    if (steady) this.auto.frame(interval, work);
    else this.auto.interrupt();
  }
}

export const Graphics = new GraphicsImpl();
