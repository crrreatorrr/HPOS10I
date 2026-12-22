// Keys pressed with Cmd, Ctrl or Alt are the browser's shortcuts, not the game's; a modifier
// the player bound to an action is a game key like any other.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyBindings, InputManager } from '../../src/runtime/input';

type Mods = { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; altGraph?: boolean };

let input: InputManager;
let listeners: Record<string, ((e: unknown) => void)[]>;

/** Sends a key event; returns whether the game kept it from the browser. */
function send(type: 'keydown' | 'keyup', code: string, mods: Mods = {}): boolean {
  let prevented = false;
  const event = {
    code,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...mods,
    getModifierState: (name: string) => name === 'AltGraph' && mods.altGraph === true,
    preventDefault: () => (prevented = true),
  };
  for (const fn of listeners[type] ?? []) fn(event);
  return prevented;
}

beforeEach(() => {
  applyBindings();
  listeners = {};
  const document = { fullscreenElement: null, visibilityState: 'visible', addEventListener: () => undefined };
  input = new InputManager();
  input.attach({ document, addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] ??= []).push(fn) } as unknown as Window);
});
afterEach(() => applyBindings());

describe('browser shortcuts', () => {
  for (const mod of ['metaKey', 'ctrlKey', 'altKey'] as const) {
    it(`${mod} with game keys: nothing pressed, nothing blocked`, () => {
      for (const code of ['KeyD', 'KeyS', 'KeyF', 'KeyP', 'KeyC', 'KeyW', 'ArrowLeft']) {
        expect(send('keydown', code, { [mod]: true })).toBe(false);
      }
      for (const a of ['move_right', 'move_down', 'focus', 'pause', 'jump', 'move_up', 'move_left'] as const) expect(input.isActionHeldNow(a)).toBe(false);
      expect(input.beginProcessFrame()).toEqual([]);
    });
  }

  it('a key held when Cmd goes down is let go when Cmd comes up (macOS sends no keyup for it)', () => {
    expect(send('keydown', 'KeyD')).toBe(true);
    input.actionPress('jump', 'touch');
    send('keydown', 'MetaLeft', { metaKey: true });
    expect(input.isActionHeldNow('move_right')).toBe(true);
    send('keyup', 'MetaLeft');
    expect(input.isActionHeldNow('move_right')).toBe(false);
    expect(input.isActionHeldNow('jump')).toBe(true); // not a key: still held
    send('keydown', 'KeyD');
    expect(input.isActionHeldNow('move_right')).toBe(true);
  });

  it('are not taken as the new key while a binding is being chosen', () => {
    const got: unknown[] = [];
    input.captureNext((c) => got.push(c));
    expect(send('keydown', 'KeyT', { metaKey: true })).toBe(false);
    expect(got).toEqual([]);
    expect(input.isCapturing()).toBe(true);
    // The modifier alone still is one.
    send('keydown', 'ControlLeft', { ctrlKey: true });
    expect(got).toEqual([{ kind: 'key', code: 'ControlLeft' }]);
  });
});

describe('a modifier bound to an action', () => {
  it('works, and so do the other keys while it is held', () => {
    applyBindings({ keys: { jump: ['ControlLeft'], focus: ['AltLeft'], move_down: ['ShiftLeft'] } });
    expect(send('keydown', 'ControlLeft', { ctrlKey: true })).toBe(true);
    expect(input.isActionHeldNow('jump')).toBe(true);
    expect(send('keydown', 'ArrowRight', { ctrlKey: true })).toBe(true);
    expect(input.isActionHeldNow('move_right')).toBe(true);
    send('keydown', 'AltLeft', { ctrlKey: true, altKey: true });
    expect(input.isActionHeldNow('focus')).toBe(true);
    send('keydown', 'ShiftLeft', { ctrlKey: true, altKey: true });
    expect(input.isActionHeldNow('move_down')).toBe(true);
    // Cmd is never bound: its shortcuts stay the browser's.
    expect(send('keydown', 'ArrowLeft', { metaKey: true, ctrlKey: true })).toBe(false);
  });

  it('one bound modifier does not free the others', () => {
    applyBindings({ keys: { jump: ['ControlLeft'] } });
    expect(send('keydown', 'KeyD', { altKey: true })).toBe(false);
    expect(input.isActionHeldNow('move_right')).toBe(false);
  });

  it('AltGr (Ctrl+Alt on European layouts) is no shortcut', () => {
    const altGr = { ctrlKey: true, altKey: true, altGraph: true };
    applyBindings({ keys: { jump: ['AltRight'] } });
    send('keydown', 'AltRight', altGr);
    expect(input.isActionHeldNow('jump')).toBe(true);
    expect(send('keydown', 'KeyD', altGr)).toBe(true);
    expect(input.isActionHeldNow('move_right')).toBe(true);
  });
});
