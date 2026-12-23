// Fingers on the touch controls (src/ui/touch_controls): any number at once, on phones with and
// without bars, and every way they are let go. After each release Input holds nothing, and a finger
// that is still down does nothing until it lifts and lands again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { GameState } from '../../src/core/game_state';
import { RelicLoadout } from '../../src/hub/relic_loadout';
import { TimeFocus } from '../../src/player/time_focus';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree, VIEW_W } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { ControlsScreen, openControls } from '../../src/ui/controls/controls_screen';
import { Display } from '../../src/ui/display';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { touchLayout } from '../../src/ui/touch_controls/layout';
import { OVERLAY_ID } from '../../src/ui/touch_controls/overlay';
import { TouchControls, Zone } from '../../src/ui/touch_controls/touch_controls';
import { computeMetrics, NO_INSETS, Viewport } from '../../src/ui/viewport';

const PLAY = 'test:touch_play';
const PLAY_2 = 'test:touch_play_2';
const GAME_ACTIONS: readonly Action[] = ['move_left', 'move_right', 'move_up', 'move_down', 'jump', 'focus', 'pause'];
const phone = computeMetrics(844, 390, { top: 0, right: 47, bottom: 21, left: 47 }, 3, true);
const plain = Viewport.metrics;

let overlays: Node[] = [];
const frames = (n = 1) => tree.advance(n);
const finger = (at: Vec2, phase: 'down' | 'move' | 'up', id = 1) => Input.pointerEvent(at, phase, id, true);
const heldNow = () => GAME_ACTIONS.filter((a) => Input.isActionHeldNow(a));
const at = (what: 'pad' | 'jump' | 'focus' | 'pause', dx = 0, dy = 0) => touchLayout()[what].center.add(new Vec2(dx, dy));

function add<T extends Node>(node: T): T {
  tree.addAutoload(node);
  overlays.push(node);
  return node;
}

function play(scene = PLAY): void {
  SceneRouter.openScene(scene);
  frames(2);
}

function setup(): TouchControls {
  Display.reset(true);
  const tc = add(new TouchControls());
  play();
  expect(tc.visible).toBe(true);
  return tc;
}

/** Right and JUMP held with two fingers. */
function runAndJump(): void {
  finger(at('pad', 20), 'down', 1);
  finger(at('jump'), 'down', 2);
  frames();
  expect(heldNow()).toEqual(['move_right', 'jump']);
}

/** Nothing is held, and the two fingers of runAndJump(), still down, stay without effect until they land again. */
function expectLetGo(tc: TouchControls): void {
  expect(heldNow()).toEqual([]);
  expect(tc.heldActions()).toEqual([]);
  finger(at('pad', 22), 'move', 1);
  finger(at('jump', 2), 'move', 2);
  frames();
  expect(heldNow()).toEqual([]);
  finger(at('pad', 22), 'up', 1);
  finger(at('jump', 2), 'up', 2);
  frames();
  expect(heldNow()).toEqual([]);
}

/** The controls take new fingers. */
function expectWorks(): void {
  runAndJump();
  finger(at('pad', 20), 'up', 1);
  finger(at('jump'), 'up', 2);
  frames();
  expect(heldNow()).toEqual([]);
}

/** Time Focus as the cape gives it. */
function wearCape(on = true): void {
  const real = RelicLoadout.resolve.bind(RelicLoadout);
  vi.spyOn(RelicLoadout, 'resolve').mockImplementation(() => ({ ...real(), time_focus: on }));
}

beforeEach(() => {
  Scenes.register(PLAY, () => new Node('Play'));
  Scenes.register(PLAY_2, () => new Node('Play2'));
  Scenes.register('title', () => new Node('Title'));
  Input.releaseAll();
  Input.lastDevice = 'touch';
  tree.paused = false;
  tree.timeScale = 1;
  tree.changeSceneNow(() => new Node('Empty'));
  frames();
});

afterEach(() => {
  TimeFocus.restore();
  for (const o of overlays) o.free();
  overlays = [];
  Input.releaseAll();
  Viewport.use(plain);
  Display.reset(false);
  tree.paused = false;
  tree.suspended = false;
  tree.timeScale = 1;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fingers', () => {
  it.each([['no bars', plain], ['a phone with bars', phone]])('%s: run, jump and TIME FOCUS together, each on its own finger', (_name, m) => {
    Viewport.use(m);
    wearCape();
    const tc = setup();
    runAndJump();
    finger(at('focus'), 'down', 3);
    frames();
    expect(heldNow()).toEqual(['move_right', 'jump', 'focus']);
    finger(at('jump'), 'up', 2);
    frames();
    expect(heldNow()).toEqual(['move_right', 'focus']);
    finger(at('focus'), 'up', 3);
    finger(at('pad', 20), 'up', 1);
    frames();
    expect(tc.heldActions()).toEqual([]);
    expect(heldNow()).toEqual([]);
  });

  it('works in the bars, out to the edge of the window', () => {
    Viewport.use(phone);
    setup();
    const left = -phone.left / phone.scale;
    const right = VIEW_W + (phone.winW - phone.left - phone.width) / phone.scale;
    finger(new Vec2(left + 1, 186), 'down', 1);
    finger(new Vec2(right - 1, 230), 'down', 2);
    frames();
    expect(heldNow()).toEqual(['move_left', 'jump']);
  });

  it('two fingers on one control: it is held until both are up', () => {
    setup();
    finger(at('jump', -8), 'down', 1);
    finger(at('jump', 8), 'down', 2);
    frames();
    finger(at('jump', -8), 'up', 1);
    frames();
    expect(heldNow()).toEqual(['jump']);
    finger(at('jump', 8), 'up', 2);
    frames();
    expect(heldNow()).toEqual([]);
    // Two on the pad add up.
    finger(at('pad', 20), 'down', 1);
    finger(at('pad', 0, 20), 'down', 2);
    frames();
    expect(heldNow()).toEqual(['move_right', 'move_down']);
  });

  it('sliding steers without lifting, and sliding off lets go', () => {
    const tc = setup();
    finger(at('pad', 20), 'down');
    const slide = (dx: number, dy: number) => {
      finger(at('pad', dx, dy), 'move');
      frames();
      return heldNow();
    };
    expect(slide(16, 16)).toEqual(['move_right', 'move_down']);
    expect(slide(0, 20)).toEqual(['move_down']);
    expect(slide(-20, 0)).toEqual(['move_left']);
    expect(slide(2, 0)).toEqual([]);
    expect(slide(0, -20)).toEqual(['move_up']);
    // Off the pad towards the middle of the screen.
    expect(slide(150, -60)).toEqual([]);
    expect(tc.fingerZone(1)).toBe(Zone.NONE);
    // On to JUMP, and off it again.
    finger(at('jump'), 'move');
    frames();
    expect(heldNow()).toEqual(['jump']);
    finger(new Vec2(200, 120), 'move');
    frames();
    expect(heldNow()).toEqual([]);
  });

  it('pause and TIME FOCUS take only a finger that lands on them', () => {
    wearCape();
    const tc = setup();
    finger(at('jump'), 'down');
    finger(new Vec2(250, 100), 'move');
    finger(at('focus'), 'move');
    frames();
    expect(heldNow()).toEqual([]);
    finger(at('pause'), 'move');
    frames();
    expect(heldNow()).toEqual([]);
    finger(at('pause'), 'up');
    finger(at('pause'), 'down');
    frames();
    expect(tc.fingerZone(1)).toBe(Zone.PAUSE);
    expect(heldNow()).toEqual(['pause']);
  });

  it('a respawn (one gameplay scene after another) keeps the pad held', () => {
    setup();
    runAndJump();
    play(PLAY_2);
    expect(heldNow()).toEqual(['move_right', 'jump']);
    finger(at('pad', -20), 'move', 1);
    frames();
    expect(heldNow()).toEqual(['move_left', 'jump']);
  });
});

describe('letting go', () => {
  it('leaving gameplay', () => {
    const tc = setup();
    runAndJump();
    SceneRouter.changeTo('title');
    frames(2);
    expect(tc.visible).toBe(false);
    expect(heldNow()).toEqual([]);
    play();
    expectLetGo(tc);
    expectWorks();
  });

  it('pausing and resuming', () => {
    const pm = add(new PauseMenu());
    const tc = setup();
    runAndJump();
    finger(at('pause'), 'down', 3);
    frames(2);
    finger(at('pause'), 'up', 3);
    frames();
    expect(pm.isOpen()).toBe(true);
    expect(heldNow()).toEqual([]);
    // In the menu the pad and JUMP are off, and the button goes back to the game.
    finger(at('jump'), 'down', 4);
    frames();
    expect(heldNow()).toEqual([]);
    finger(at('jump'), 'up', 4);
    frames(30);
    if (!pm.isOpen()) throw new Error('a tap where JUMP was closed the pause menu');
    finger(at('pause'), 'down', 3);
    frames();
    finger(at('pause'), 'up', 3);
    frames(5);
    expect(pm.isOpen()).toBe(false);
    expect(tree.paused).toBe(false);
    expectLetGo(tc);
    expectWorks();
  });

  it('switching to the keyboard or a gamepad', () => {
    const tc = setup();
    runAndJump();
    Display.setTouch(false);
    expect(heldNow()).toEqual([]);
    expect(tc.visible).toBe(false);
    // The next touch brings the controls back and already counts.
    finger(at('jump'), 'down', 5);
    frames();
    expect(tc.visible).toBe(true);
    expect(heldNow()).toEqual(['jump']);
  });

  it('a new window size or orientation; a refit to the same size changes nothing', () => {
    const tc = setup();
    runAndJump();
    Viewport.use({ ...Viewport.metrics });
    frames();
    expect(heldNow()).toEqual(['move_right', 'jump']);
    Viewport.use(phone);
    expectLetGo(tc);
    expectWorks();
  });

  it('the feedback window (or anything else) emptying Input', () => {
    const tc = setup();
    runAndJump();
    tree.suspended = true;
    Input.releaseAll();
    frames(3);
    expect(heldNow()).toEqual([]);
    Input.releaseAll();
    tree.suspended = false;
    frames();
    expectLetGo(tc);
    expectWorks();
  });

  it('a cancelled finger', () => {
    setup();
    runAndJump();
    finger(new Vec2(-10000, -10000), 'up', 1);
    frames();
    expect(heldNow()).toEqual(['jump']);
    finger(new Vec2(-10000, -10000), 'up', 2);
    frames();
    expect(heldNow()).toEqual([]);
  });

  it('being taken off the tree', () => {
    const tc = setup();
    runAndJump();
    tc.free();
    overlays = [];
    expect(heldNow()).toEqual([]);
  });
});

/** A page with just enough of a DOM for the controls: a window, a document and 2D canvases. */
function fakePage() {
  class FakeCanvas {
    private w = 0;
    height = 0;
    id = '';
    style: Record<string, string> = {};
    /** Rectangles filled ever, and since the canvas was last cleared (its width was set). */
    draws = 0;
    shown = 0;
    readonly ctx: CanvasRenderingContext2D;
    constructor() {
      const own: Record<string | symbol, unknown> = {};
      this.ctx = new Proxy(own, {
        get: (t, key) => {
          if (key in t) return t[key];
          return () => {
            if (key !== 'fillRect') return;
            this.draws++;
            this.shown++;
          };
        },
        set: (t, key, value) => {
          t[key] = value;
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
    }
    get width(): number {
      return this.w;
    }
    set width(value: number) {
      this.w = value;
      this.shown = 0;
    }
    getContext(): CanvasRenderingContext2D {
      return this.ctx;
    }
    setAttribute(): void {}
    remove(): void {
      page.splice(page.indexOf(this), 1);
    }
  }
  const page: FakeCanvas[] = [];
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    createElement: () => new FakeCanvas(),
    body: { appendChild: (c: FakeCanvas) => page.push(c) },
  });
  const win = Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390, document: doc });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  return { win, doc, overlay: () => page.find((c) => c.id === OVERLAY_ID) };
}

describe('on a page', () => {
  it.each(['blur', 'pagehide'])('window %s lets go', (type) => {
    const { win } = fakePage();
    const tc = setup();
    runAndJump();
    win.dispatchEvent(new Event(type));
    expectLetGo(tc);
    expectWorks();
  });

  it('a hidden page lets go', () => {
    const { doc } = fakePage();
    const tc = setup();
    runAndJump();
    doc.dispatchEvent(new Event('visibilitychange'));
    expectLetGo(tc);
  });

  it('turning the phone upright hides the controls and lets go', () => {
    const { win } = fakePage();
    const tc = setup();
    runAndJump();
    Object.assign(win, { innerWidth: 390, innerHeight: 844 });
    frames();
    expect(tc.visible).toBe(false);
    expect(heldNow()).toEqual([]);
    Object.assign(win, { innerWidth: 844, innerHeight: 390 });
    frames();
    expectLetGo(tc);
  });

  it('draws on its own canvas over the page, only when something changed, and never over a menu', () => {
    const { overlay } = fakePage();
    Viewport.use(phone);
    const pm = add(new PauseMenu());
    const controls = add(new ControlsScreen());
    const tc = setup();
    const canvas = overlay()!;
    expect(canvas.style).toMatchObject({ display: 'block', pointerEvents: 'none', position: 'fixed' });
    expect(Number(canvas.style.zIndex)).toBeLessThan(5);
    expect(canvas.width).toBeGreaterThan(VIEW_W);
    const drawn = canvas.draws;
    expect(drawn).toBeGreaterThan(0);
    frames(5);
    expect(canvas.draws).toBe(drawn);
    finger(at('jump'), 'down');
    frames();
    expect(canvas.draws).toBeGreaterThan(drawn);
    finger(at('jump'), 'up');
    frames();
    // The pause menu keeps only the small button; the CONTROLS screen and the title screen nothing.
    const full = canvas.shown;
    finger(at('pause'), 'down');
    frames(2);
    finger(at('pause'), 'up');
    frames(2);
    expect(pm.isOpen()).toBe(true);
    expect(canvas.style.display).toBe('block');
    expect(canvas.shown).toBeGreaterThan(0);
    expect(canvas.shown).toBeLessThan(full / 4);
    openControls({});
    frames(2);
    expect(ControlsScreen.blocking()).toBe(true);
    expect(canvas.style.display).toBe('none');
    controls.close();
    frames(2);
    expect(canvas.style.display).toBe('block');
    // Standing still without the menu (the next act waits for the hub): nothing to resume, no button.
    finger(at('pause'), 'down');
    frames(2);
    finger(at('pause'), 'up');
    frames(2);
    expect(pm.isOpen()).toBe(false);
    expect(canvas.style.display).toBe('block');
    tree.paused = true;
    frames(2);
    expect(canvas.style.display).toBe('none');
    tree.paused = false;
    frames(2);
    expect(canvas.style.display).toBe('block');
    SceneRouter.changeTo('title');
    frames(3);
    expect(canvas.style.display).toBe('none');
    tc.free();
    overlays = overlays.filter((o) => o !== tc);
    expect(overlay()).toBeUndefined();
  });
});

describe('TIME FOCUS', () => {
  beforeEach(() => GameState.startLevel('z1_retro_rush_hills', 1));

  it('is there only while the cape gives it; without it its place is JUMP', () => {
    const tc = setup();
    expect(tc.focusState()).toBe('off');
    finger(at('focus'), 'down');
    frames();
    expect(heldNow()).toEqual(['jump']);
    finger(at('focus'), 'up');
    frames();
    wearCape();
    expect(tc.focusState()).toBe('ready');
    finger(at('focus'), 'down');
    frames();
    expect(heldNow()).toEqual(['focus']);
  });

  it('is lit while Time Focus runs, then grey until the next act', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    wearCape();
    TimeFocus.wire();
    GameState.startLevel('z1_retro_rush_hills', 1);
    const tc = setup();
    expect(tc.focusState()).toBe('ready');
    while (tc.focusState() === 'ready') {
      expect(TimeFocus.tryStart()).toBe(true);
      expect(tc.focusState()).toBe('active');
      now += 3100;
      TimeFocus.process();
    }
    expect(tc.focusState()).toBe('used');
    // Grey, it still keeps the finger off JUMP.
    finger(at('focus'), 'down');
    frames();
    expect(tc.fingerZone(1)).toBe(Zone.FOCUS);
    expect(Input.isActionHeldNow('jump')).toBe(false);
    expect(TimeFocus.tryStart()).toBe(false);
    finger(at('focus'), 'up');
    frames();
    GameState.startLevel('z1_retro_rush_hills', 2);
    expect(tc.focusState()).toBe('ready');
    // Asking changes nothing.
    expect(TimeFocus.isActive()).toBe(false);
    expect(tree.timeScale).toBe(1);
  });
});

it('no insets at all is a phone without a notch', () => {
  const m = computeMetrics(740, 360, NO_INSETS, 2, true);
  Viewport.use(m);
  setup();
  expect(at('pad').x).toBeLessThan(34);
  expectWorks();
});
