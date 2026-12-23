// Mouse, finger and pen events from the page to the game (Input.pointerEvent),
// in game pixels. For a finger the whole page counts, not only the canvas: on
// a phone the thumbs rest on the bars beside it, where the touch controls sit,
// so a point can lie outside 0..424 x 0..240. A mouse press counts on the
// canvas only: beside it, it leaves touch mode and does nothing else. What
// lands on a DOM control (the hub chrome's button, the crash panel, the
// feedback window) is that control's and never reaches the game.
//
// A finger belongs to the game from the moment it lands until it lifts. It
// also ends, as if it had lifted away from everything, when the browser takes
// it (pointercancel, lost capture), when the page loses focus, is hidden or
// left, and when it moves while the game stands still (tree.suspended). From
// then on it is ignored until it lands again.

import { Input } from '../runtime/input';
import { tree, VIEW_H, VIEW_W } from '../runtime/tree';
import { Vec2 } from '../runtime/vec2';
import { Display } from './display';

/** Where a finger that did not really lift "lifts": on no button of any screen. */
export const AWAY = new Vec2(-10000, -10000);

export function wirePointer(canvas: HTMLCanvasElement, win: Window = window): void {
  const doc = win.document;
  /** The pointers now down in the game: whether each is a finger (or pen). */
  const down = new Map<number, boolean>();

  const toGame = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return new Vec2(((e.clientX - r.left) / r.width) * VIEW_W, ((e.clientY - r.top) / r.height) * VIEW_H);
  };
  const isGame = (t: EventTarget | null): boolean => t === canvas || t === doc.body || t === doc.documentElement;
  const lift = (id: number, at: Vec2): void => {
    const touch = down.get(id);
    if (touch === undefined) return;
    down.delete(id);
    Input.pointerEvent(at, 'up', id, touch);
  };
  const liftAll = (): void => {
    for (const id of [...down.keys()]) lift(id, AWAY);
  };

  win.addEventListener('pointerdown', (e) => {
    if (!isGame(e.target)) return;
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen' || Display.mouseIsFinger;
    if (!touch && e.target !== canvas) {
      if (!tree.suspended) Display.setTouch(false, true);
      return;
    }
    e.preventDefault();
    // Nobody is there to take it, and it must not wait in the queue until the game goes on.
    if (tree.suspended) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is gone already. Its events still reach the page.
    }
    canvas.focus();
    down.set(e.pointerId, touch);
    Input.pointerEvent(toGame(e), 'down', e.pointerId, touch);
  });
  win.addEventListener('pointermove', (e) => {
    const touch = down.get(e.pointerId);
    if (touch === undefined) return;
    if (tree.suspended || (e.buttons === 0 && e.pointerType === 'mouse')) lift(e.pointerId, AWAY);
    else Input.pointerEvent(toGame(e), 'move', e.pointerId, touch);
  });
  win.addEventListener('pointerup', (e) => lift(e.pointerId, tree.suspended ? AWAY : toGame(e)));
  // Its last coordinates can still be on a button if the browser interrupted the gesture.
  win.addEventListener('pointercancel', (e) => lift(e.pointerId, AWAY));
  // Also fires after every normal lift, when there is nothing left to do.
  canvas.addEventListener('lostpointercapture', (e) => lift(e.pointerId, AWAY));
  win.addEventListener('blur', liftAll);
  win.addEventListener('pagehide', liftAll);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') liftAll();
  });
  win.addEventListener('contextmenu', (e) => {
    if (isGame(e.target)) e.preventDefault();
  });
}
