// Where the game sits in the window. The canvas fills the part of the window
// that no notch, rounded corner or home bar covers (the safe area): one axis
// edge to edge, the page colour in the spare bars, never stretched or cropped.
// Everything that places itself against the canvas (the touch controls, the
// hub chrome) reads Viewport.metrics and follows Viewport.changed.
//
// The window is measured by the page's body, which index.html stretches over
// what is visible right now (100dvh): the body also centres the canvas, so the
// two always agree. A phone says "I turned" before its new size is known, and its
// browser bars slide in and out on their own, so after either the size is read
// again a few times until it settles. The keyboard over the feedback window's
// note is not a new size: the game waits behind it as it was.

import { Signal } from '../runtime/signal';
import { VIEW_H, VIEW_W } from '../runtime/tree';
import { Display } from './display';
import { guardPage } from './page_guard';

/** Integer scaling only when it fills at least this much of the fractional fit. */
export const FILL_FOR_INTEGER = 0.97;

/** What the screen's notch, corners and home bar cover on each side, in CSS px. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** All in CSS px, except `scale`: CSS px per game pixel. */
export interface ViewMetrics {
  winW: number;
  winH: number;
  insets: Insets;
  /** The canvas box in the window. */
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The canvas box for a window: centred in the safe area, as big as fits. */
export function computeMetrics(winW: number, winH: number, insets: Insets, dpr: number, touch: boolean): ViewMetrics {
  const w = Math.max(1, winW - insets.left - insets.right);
  const h = Math.max(1, winH - insets.top - insets.bottom);
  const fractional = Math.min(w / VIEW_W, h / VIEW_H);
  // Integer scaling in device pixels keeps every game pixel the same size, so it is used when
  // it fills nearly as much (1280x720 is exactly 3x); otherwise the fractional fit wins.
  const deviceScale = Math.floor(Math.min((w * dpr) / VIEW_W, (h * dpr) / VIEW_H));
  const integerCss = deviceScale / dpr;
  const useInteger = !touch && deviceScale >= 2 && integerCss / fractional >= FILL_FOR_INTEGER;
  const scale = useInteger ? integerCss : fractional;
  const width = Math.floor(VIEW_W * scale);
  const height = Math.floor(VIEW_H * scale);
  return {
    winW,
    winH,
    insets,
    left: insets.left + (w - width) / 2,
    top: insets.top + (h - height) / 2,
    width,
    height,
    scale: width / VIEW_W,
  };
}

/** The same box, to the hundredth of a pixel? */
export function sameMetrics(a: ViewMetrics, b: ViewMetrics): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.01;
  return (
    near(a.winW, b.winW) && near(a.winH, b.winH) && near(a.left, b.left) && near(a.top, b.top) && near(a.width, b.width) && near(a.height, b.height) &&
    near(a.insets.top, b.insets.top) && near(a.insets.right, b.insets.right) && near(a.insets.bottom, b.insets.bottom) && near(a.insets.left, b.insets.left)
  );
}

/** After a turn or a bar sliding, the size is read again this many ms later. */
export const SETTLE_MS: readonly number[] = [60, 200, 450, 900];

class ViewportImpl {
  /** After every refit (resize, rotation, full screen, touch mode). */
  readonly changed = new Signal();
  /** Until the boot code attaches a canvas (tests): the view at 1:1 with no bars. */
  metrics: ViewMetrics = { winW: VIEW_W, winH: VIEW_H, insets: NO_INSETS, left: 0, top: 0, width: VIEW_W, height: VIEW_H, scale: 1 };
  private canvas: HTMLCanvasElement | null = null;
  private settling: ReturnType<typeof setTimeout>[] = [];

  /** Sizes this canvas from now on, and keeps the page still under it. Once, at boot. */
  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    guardPage(canvas);
    const settle = () => this.settle();
    window.addEventListener('orientationchange', settle);
    window.addEventListener('pageshow', settle);
    window.visualViewport?.addEventListener('resize', settle);
    this.refit();
  }

  /** The size may be changing: reads it now and until it has settled. */
  private settle(): void {
    for (const id of this.settling) clearTimeout(id);
    const look = () => {
      if (this.canvas && !sameMetrics(this.measure(), this.metrics)) this.refit();
    };
    look();
    this.settling = SETTLE_MS.map((ms) => setTimeout(look, ms));
  }

  /** The safe area, from the page's padding (index.html sets it to env(safe-area-inset-*)). */
  private insets(): Insets {
    const s = window.getComputedStyle(document.body);
    const px = (v: string): number => Number.parseFloat(v) || 0;
    return { top: px(s.paddingTop), right: px(s.paddingRight), bottom: px(s.paddingBottom), left: px(s.paddingLeft) };
  }

  private measure(): ViewMetrics {
    const page = document.body.getBoundingClientRect();
    return computeMetrics(page.width || window.innerWidth, page.height || window.innerHeight, this.insets(), window.devicePixelRatio || 1, Display.isTouch);
  }

  refit(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const m = this.measure();
    this.metrics = m;
    canvas.style.width = `${m.width}px`;
    canvas.style.height = `${m.height}px`;
    this.changed.emit();
  }

  /** Tests: pretend the window is like this. */
  use(m: ViewMetrics): void {
    this.metrics = m;
    this.changed.emit();
  }
}

export const Viewport = new ViewportImpl();
