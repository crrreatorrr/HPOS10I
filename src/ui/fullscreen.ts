// FULL SCREEN, the option every menu has: the browser Fullscreen API on the
// whole page (the canvas refits on the resize that follows, src/main.ts).
// The menus call toggle() while handling the key, button, click or tap that
// chose it, so the browser still counts the user gesture. Hidden where the
// page can't go full screen (document.fullscreenEnabled false: an iframe
// without permission, some phones). A gamepad press is not a gesture to the
// browser: when it refuses, the menu says to use a key or a click instead.
// Esc and F11 leaving full screen are the browser's; the labels read
// document.fullscreenElement, so they are right whichever way it changed.

import { Signal } from '../runtime/signal';
import { Display } from './display';

/** The parts of Document this uses (a fake in tests). */
export interface FullscreenDoc {
  readonly fullscreenEnabled?: boolean;
  readonly fullscreenElement?: Element | null;
  readonly documentElement: { requestFullscreen?: (options?: { navigationUI?: 'hide' }) => Promise<void> };
  exitFullscreen?: () => Promise<void>;
  addEventListener(type: 'fullscreenchange', fn: () => void): void;
}

/** The part of screen.orientation this uses (missing or refusing on many browsers). */
export interface OrientationLock {
  lock?: (orientation: 'landscape') => Promise<void>;
}

export const FULL_SCREEN_LABEL = 'FULL SCREEN';
/** Shown for a moment when the browser refused (a gamepad press is not a gesture to it). */
export const FULL_SCREEN_REFUSED = 'USE A KEY OR A CLICK FOR FULL SCREEN';
/** The same in touch mode. */
export const FULL_SCREEN_REFUSED_TOUCH = 'FULL SCREEN DID NOT START. TAP IT AGAIN';
const REFUSED_SECONDS = 3;

class FullScreenImpl {
  /** Emitted when the page enters or leaves full screen. */
  readonly changed = new Signal<[boolean]>();
  private doc: FullscreenDoc | null = typeof document === 'undefined' ? null : (document as unknown as FullscreenDoc);
  private orientation: OrientationLock | null = typeof screen === 'undefined' ? null : ((screen.orientation as OrientationLock | undefined) ?? null);
  private wired = false;
  private refusedAt = -Infinity;

  /** Uses another document, and another screen.orientation (tests); a null document turns the option off. */
  use(doc: FullscreenDoc | null, orientation: OrientationLock | null = this.orientation): void {
    this.doc = doc;
    this.orientation = orientation;
    this.wired = false;
    this.refusedAt = -Infinity;
    this.wire();
  }

  private wire(): void {
    if (this.wired || !this.doc) return;
    this.wired = true;
    this.doc.addEventListener('fullscreenchange', () => this.changed.emit(this.isOn()));
  }

  /** Whether the option is offered at all. */
  available(): boolean {
    const d = this.doc;
    return !!d && d.fullscreenEnabled === true && typeof d.documentElement.requestFullscreen === 'function';
  }

  isOn(): boolean {
    return !!this.doc?.fullscreenElement;
  }

  /** "FULL SCREEN: ON" / "FULL SCREEN: OFF". */
  label(): string {
    return `${FULL_SCREEN_LABEL}: ${this.isOn() ? 'ON' : 'OFF'}`;
  }

  /** Enters or leaves full screen. Call it from the input that chose the option. */
  toggle(): void {
    const d = this.doc;
    if (!d || !this.available()) return;
    this.wire();
    const refused = () => {
      this.refusedAt = now();
    };
    try {
      const entering = !this.isOn();
      const p = entering ? d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }) : d.exitFullscreen?.();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (entering && Display.isTouch) this.holdSideways();
        }, refused);
      }
    } catch {
      refused();
    }
  }

  /** Asks for the screen to stay sideways. Only allowed in full screen; a refusal changes nothing. */
  private holdSideways(): void {
    try {
      this.orientation?.lock?.('landscape')?.catch(() => undefined);
    } catch {
      // Some browsers throw instead.
    }
  }

  /** The refusal line while it shows, else ''. */
  notice(): string {
    if (now() - this.refusedAt >= REFUSED_SECONDS) return '';
    return Display.isTouch ? FULL_SCREEN_REFUSED_TOUCH : FULL_SCREEN_REFUSED;
  }
}

function now(): number {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}

export const FullScreen = new FullScreenImpl();
