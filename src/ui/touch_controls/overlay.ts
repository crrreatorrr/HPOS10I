// The canvas the touch controls draw on. #game is only the 424x240 view, so
// controls in the bars beside it need a canvas of their own: this one covers
// the window on the same game-pixel grid (its pixels continue those of
// #game), takes no pointer events, and lies above #game but under the hub
// chrome (z-index 5), the crash panel (20) and the feedback window.

import { context2d, Gfx, makeCanvas } from '../../runtime/gfx';
import { Transform2D } from '../../runtime/transform';
import { VIEW_H, VIEW_W } from '../../runtime/tree';
import type { ViewMetrics } from '../viewport';

export const OVERLAY_ID = 'touch-controls';

/** The overlay in game pixels: `left`/`top` whole columns and rows before the view, `cols` x `rows` in all. */
export function overlayGrid(m: ViewMetrics): { left: number; top: number; cols: number; rows: number } {
  const sx = m.width / VIEW_W;
  const sy = m.height / VIEW_H;
  const left = Math.ceil(m.left / sx);
  const top = Math.ceil(m.top / sy);
  const right = Math.ceil(Math.max(0, m.winW - m.left - m.width) / sx);
  const bottom = Math.ceil(Math.max(0, m.winH - m.top - m.height) / sy);
  return { left, top, cols: left + VIEW_W + right, rows: top + VIEW_H + bottom };
}

export class TouchOverlay {
  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gfx: Gfx,
  ) {}

  /** Adds it to the page, hidden. Null without a DOM (tests) or a 2D context: the controls then draw on #game. */
  static create(): TouchOverlay | null {
    const canvas = makeCanvas(VIEW_W, VIEW_H);
    if (!canvas) return null;
    let gfx: Gfx;
    try {
      gfx = new Gfx(context2d(canvas));
    } catch {
      return null;
    }
    canvas.id = OVERLAY_ID;
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'fixed', zIndex: '3', pointerEvents: 'none', imageRendering: 'pixelated', display: 'none' });
    document.body.appendChild(canvas);
    return new TouchOverlay(canvas, gfx);
  }

  /** Redraws everything: `paint` draws in game pixels, (0, 0) being the view's corner. */
  draw(m: ViewMetrics, paint: (g: Gfx) => void): void {
    const grid = overlayGrid(m);
    const c = this.canvas;
    // Setting a size also clears the canvas and resets the context.
    c.width = grid.cols;
    c.height = grid.rows;
    this.gfx.ctx.imageSmoothingEnabled = false;
    const sx = m.width / VIEW_W;
    const sy = m.height / VIEW_H;
    c.style.left = `${m.left - grid.left * sx}px`;
    c.style.top = `${m.top - grid.top * sy}px`;
    c.style.width = `${grid.cols * sx}px`;
    c.style.height = `${grid.rows * sy}px`;
    this.gfx._begin(new Transform2D(1, 0, 0, 1, grid.left, grid.top), 1);
    paint(this.gfx);
    c.style.display = 'block';
  }

  hide(): void {
    this.canvas.style.display = 'none';
  }

  remove(): void {
    this.canvas.remove();
  }
}
