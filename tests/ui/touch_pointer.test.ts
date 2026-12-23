// src/ui/pointer_input.ts: pointers from the whole page to the game, in game pixels, except those
// on DOM controls; and every way a finger ends without lifting.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Input, InputEvent } from '../../src/runtime/input';
import { tree } from '../../src/runtime/tree';
import { Display } from '../../src/ui/display';
import { AWAY, wirePointer } from '../../src/ui/pointer_input';

/** An event with a target of our choosing (a real one is set by the dispatcher). */
function fire(at: EventTarget, type: string, props: Record<string, unknown> = {}): Event {
  const e = new Event(type, { cancelable: true });
  for (const [key, value] of Object.entries({ target: at, pointerId: 1, pointerType: 'touch', buttons: 1, clientX: 0, clientY: 0, ...props })) {
    Object.defineProperty(e, key, { value });
  }
  at.dispatchEvent(e);
  return e;
}

/** A phone: the canvas is 636x360 with a bar of 52 on its left. */
function page() {
  const body = {};
  const root = {};
  const button = {};
  const doc = Object.assign(new EventTarget(), { body, documentElement: root, visibilityState: 'visible' });
  const win = Object.assign(new EventTarget(), { document: doc });
  const captured: number[] = [];
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 52, top: 0, width: 636, height: 360 }),
    setPointerCapture: (id: number) => {
      if (id === 99) throw new Error('no such pointer');
      captured.push(id);
    },
    focus: () => undefined,
  });
  wirePointer(canvas as unknown as HTMLCanvasElement, win as unknown as Window);
  const on = (target: unknown, type: string, props: Record<string, unknown> = {}) => fire(win, type, { target, ...props });
  return { win, doc, body, root, button, canvas, captured, on };
}

let seen: { phase: string | null; x: number; y: number; id: number }[] = [];
/** Whether each of them came from a finger. */
let fingers: boolean[] = [];
const original = Input.pointerEvent.bind(Input);

beforeEach(() => {
  seen = [];
  fingers = [];
  Display.reset(true);
  Input.pointerEvent = (pos, phase, id = 0, touch = false) => {
    fingers.push(touch);
    seen.push({ phase, x: Math.round(pos.x), y: Math.round(pos.y), id });
  };
});
afterEach(() => {
  Input.pointerEvent = original;
  tree.suspended = false;
  Display.reset(false);
});
const away = (id: number) => ({ phase: 'up', x: AWAY.x, y: AWAY.y, id });

describe('wirePointer', () => {
  it('takes fingers on the canvas and on the bars beside it, in game pixels', () => {
    const p = page();
    const down = p.on(p.canvas, 'pointerdown', { clientX: 52 + 318, clientY: 180 });
    p.on(p.body, 'pointerdown', { pointerId: 2, clientX: 10, clientY: 300 });
    p.on(p.root, 'pointerdown', { pointerId: 3, clientX: 730, clientY: 30 });
    expect(seen).toEqual([
      { phase: 'down', x: 212, y: 120, id: 1 },
      { phase: 'down', x: -28, y: 200, id: 2 },
      { phase: 'down', x: 452, y: 20, id: 3 },
    ]);
    expect(down.defaultPrevented).toBe(true);
    expect(p.captured).toEqual([1, 2, 3]);
    p.on(p.canvas, 'pointermove', { pointerId: 2, clientX: 40, clientY: 300 });
    p.on(p.canvas, 'pointerup', { pointerId: 2, clientX: 40, clientY: 300 });
    expect(seen.slice(3)).toEqual([{ phase: 'move', x: -8, y: 200, id: 2 }, { phase: 'up', x: -8, y: 200, id: 2 }]);
  });

  it('leaves DOM controls their own taps', () => {
    const p = page();
    const down = p.on(p.button, 'pointerdown');
    p.on(p.button, 'pointermove');
    p.on(p.button, 'pointerup');
    const menu = p.on(p.button, 'contextmenu');
    expect(seen).toEqual([]);
    expect(down.defaultPrevented).toBe(false);
    expect(menu.defaultPrevented).toBe(false);
    expect(p.on(p.body, 'contextmenu').defaultPrevented).toBe(true);
  });

  it('a mouse that only moves is not a finger, and one let go outside the window ends', () => {
    const p = page();
    p.on(p.canvas, 'pointermove', { pointerType: 'mouse', buttons: 0 });
    expect(seen).toEqual([]);
    p.on(p.canvas, 'pointerdown', { pointerType: 'mouse' });
    p.on(p.canvas, 'pointermove', { pointerType: 'mouse', buttons: 0 });
    expect(seen.slice(1)).toEqual([away(1)]);
  });

  it('a mouse counts on the canvas only: beside it a click leaves touch mode and does nothing else', () => {
    const p = page();
    for (const target of [p.body, p.root]) {
      Display.setTouch(true);
      const down = p.on(target, 'pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 300 });
      p.on(target, 'pointermove', { pointerType: 'mouse', clientX: 200, clientY: 100 });
      p.on(p.canvas, 'pointerup', { pointerType: 'mouse', clientX: 200, clientY: 100 });
      expect(seen).toEqual([]);
      expect(down.defaultPrevented).toBe(false);
      expect(Display.isTouch).toBe(false);
    }
    p.on(p.canvas, 'pointerdown', { pointerType: 'mouse', clientX: 52 + 318, clientY: 180 });
    expect(seen).toEqual([{ phase: 'down', x: 212, y: 120, id: 1 }]);
    expect(fingers).toEqual([false]);
  });

  it('while the game stands still (feedback window) a click beside the canvas changes nothing', () => {
    const p = page();
    tree.suspended = true;
    p.on(p.body, 'pointerdown', { pointerType: 'mouse' });
    expect(Display.isTouch).toBe(true);
  });

  it('the mouse events a browser makes up after a tap are nobody\'s click', () => {
    const p = page();
    p.on(p.canvas, 'pointerdown', { clientX: 200, clientY: 100 });
    p.on(p.canvas, 'pointerup', { clientX: 200, clientY: 100 });
    for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) {
      p.on(p.canvas, type, { pointerType: type === 'click' ? 'touch' : undefined });
      p.on(p.body, type, { pointerType: type === 'click' ? 'touch' : undefined });
    }
    expect(seen.map((e) => e.phase)).toEqual(['down', 'up']);
    expect(fingers).toEqual([true, true]);
    expect(Display.isTouch).toBe(true);
  });

  it('with ?touch the mouse is a finger, beside the canvas too', () => {
    Display.mouseIsFinger = true;
    const p = page();
    p.on(p.body, 'pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 300 });
    expect(seen).toEqual([{ phase: 'down', x: -28, y: 200, id: 1 }]);
    expect(fingers).toEqual([true]);
    expect(Display.isTouch).toBe(true);
  });

  it('works for a pointer that can no longer be captured', () => {
    const p = page();
    p.on(p.canvas, 'pointerdown', { pointerId: 99 });
    expect(seen).toHaveLength(1);
  });

  it('cancel and lost capture end that finger once, away from every button', () => {
    const p = page();
    p.on(p.canvas, 'pointerdown', { pointerId: 1 });
    p.on(p.canvas, 'pointerdown', { pointerId: 2 });
    p.on(p.canvas, 'pointercancel', { pointerId: 1 });
    fire(p.canvas, 'lostpointercapture', { pointerId: 1 });
    fire(p.canvas, 'lostpointercapture', { pointerId: 2 });
    expect(seen.slice(2)).toEqual([away(1), away(2)]);
    // A normal lift: capture is lost right after it, which adds nothing.
    p.on(p.canvas, 'pointerdown', { pointerId: 3 });
    p.on(p.canvas, 'pointerup', { pointerId: 3 });
    fire(p.canvas, 'lostpointercapture', { pointerId: 3 });
    expect(seen.slice(4).map((e) => e.phase)).toEqual(['down', 'up']);
  });

  it.each(['blur', 'pagehide', 'hidden'])('%s ends every finger, and they stay ended', (how) => {
    const p = page();
    p.on(p.canvas, 'pointerdown', { pointerId: 1 });
    p.on(p.body, 'pointerdown', { pointerId: 2 });
    if (how === 'hidden') {
      p.doc.visibilityState = 'hidden';
      fire(p.doc, 'visibilitychange');
    } else {
      fire(p.win, how);
    }
    expect(seen.slice(2)).toEqual([away(1), away(2)]);
    p.on(p.canvas, 'pointermove', { pointerId: 1 });
    p.on(p.canvas, 'pointerup', { pointerId: 1 });
    expect(seen).toHaveLength(4);
  });

  it('while the game stands still (feedback window) nothing is pressed, now or later', () => {
    const p = page();
    p.on(p.canvas, 'pointerdown', { pointerId: 1 });
    p.on(p.canvas, 'pointerdown', { pointerId: 2 });
    tree.suspended = true;
    p.on(p.canvas, 'pointermove', { pointerId: 1 });
    p.on(p.canvas, 'pointerup', { pointerId: 2 });
    p.on(p.canvas, 'pointerdown', { pointerId: 3 });
    expect(seen.slice(2)).toEqual([away(1), away(2)]);
    tree.suspended = false;
    p.on(p.canvas, 'pointermove', { pointerId: 3 });
    p.on(p.canvas, 'pointerup', { pointerId: 3 });
    expect(seen).toHaveLength(4);
  });
});

it('the real Input keeps points outside the view', () => {
  Input.pointerEvent = original;
  const p = page();
  const got: InputEvent[] = [];
  const queue = (Input as unknown as { eventQueue: InputEvent[] }).eventQueue;
  p.on(p.body, 'pointerdown', { clientX: 10, clientY: 300 });
  got.push(...queue.splice(0));
  expect(got.at(-1)?.pointer?.x).toBeCloseTo(-28);
  p.on(p.body, 'pointerup');
  queue.splice(0);
});
