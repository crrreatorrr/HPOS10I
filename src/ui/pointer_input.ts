// Mouse, finger and pen events from the page to the game (Input.pointerEvent),
// in game pixels.

import { Input } from '../runtime/input';
import { VIEW_H, VIEW_W } from '../runtime/tree';
import { Vec2 } from '../runtime/vec2';

export function wirePointer(canvas: HTMLCanvasElement): void {
  const toGame = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return new Vec2(((e.clientX - r.left) / r.width) * VIEW_W, ((e.clientY - r.top) / r.height) * VIEW_H);
  };
  const touch = (e: PointerEvent) => e.pointerType === 'touch' || e.pointerType === 'pen';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
    Input.pointerEvent(toGame(e), 'down', e.pointerId, touch(e));
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    Input.pointerEvent(toGame(e), 'move', e.pointerId, touch(e));
  });
  const up = (e: PointerEvent) => {
    Input.pointerEvent(toGame(e), 'up', e.pointerId, touch(e));
  };
  canvas.addEventListener('pointerup', up);
  // Release a cancelled finger outside every control. Its last coordinates can
  // still be on a button if the browser interrupted the gesture.
  canvas.addEventListener('pointercancel', (e) => Input.pointerEvent(new Vec2(-1, -1), 'up', e.pointerId, touch(e)));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
