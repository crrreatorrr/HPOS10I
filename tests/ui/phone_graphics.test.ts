// The GRAPHICS option (src/ui/graphics.ts): what AUTO picks from the device and from measured
// frames, that it never flickers and ignores what is not a drawing rate, the drawing cap of the
// main loop, the settings row and the saved value, and what LIGHT leaves out and what it never
// does. That the game itself plays the same is phone_graphics_ticks.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BossFx } from '../../src/bosses/boss_fx';
import { Settings, type GraphicsMode } from '../../src/core/settings';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import { Backdrop, LIGHT_SKIPS } from '../../src/levels/common/backdrop';
import { Effects } from '../../src/player/effects';
import { Gfx } from '../../src/runtime/gfx';
import { Node, Node2D } from '../../src/runtime/node';
import { SceneTree, tree, type FramePacer } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import {
  BAD_WINDOWS, EASY_WORK, FrameJudge, GOOD_WINDOWS, Graphics, hintsSayLight, LIGHT_FPS, SETTLE_SECONDS, WINDOW_FRAMES, WINDOW_SECONDS,
  type DeviceHints,
} from '../../src/ui/graphics';
import { OPTION_ROWS, settingHint, settingItems, settingValue, type OptionRow } from '../../src/ui/ticket_press/settings';

const phone = (memoryGb: number | null, cores: number | null): DeviceHints => ({ handheld: true, memoryGb, cores });
const COMPUTER: DeviceHints = { handheld: false, memoryGb: 2, cores: 2 };
const GOOD_PHONE = phone(8, 8);
const WEAK_PHONE = phone(2, 8);
const FAST = 1 / 60;
const SLOW = 1 / 30;

/** `n` frames `interval` seconds apart. */
function feed(judge: FrameJudge, n: number, interval: number, work = 0.002): void {
  for (let i = 0; i < n; i++) judge.frame(interval, work);
}
const settleFrames = (interval: number) => Math.ceil(SETTLE_SECONDS / interval) + 1;

beforeEach(() => {
  Storage.use(memoryStore());
  Settings.reset();
});
afterEach(() => {
  Graphics.useHints(null);
  Settings.reset();
  tree.pacer = null;
  vi.restoreAllMocks();
});

describe('AUTO: the first pick', () => {
  it('is FULL on a computer however small, and LIGHT only on a phone that looks weak', () => {
    expect(hintsSayLight(COMPUTER)).toBe(false);
    expect(hintsSayLight(GOOD_PHONE)).toBe(false);
    expect(hintsSayLight(WEAK_PHONE)).toBe(true);
    expect(hintsSayLight(phone(4, 4))).toBe(true);
    expect(hintsSayLight(phone(4, 8))).toBe(false);
    expect(hintsSayLight(phone(4, null))).toBe(false);
  });

  it('is FULL on a phone that does not say', () => {
    expect(hintsSayLight(phone(null, 4))).toBe(false);
    expect(hintsSayLight(phone(null, null))).toBe(false);
  });
});

describe('AUTO: measured frames', () => {
  it('gives FULL up after several slow windows in a row, for the rest of the visit', () => {
    const j = new FrameJudge(GOOD_PHONE);
    feed(j, settleFrames(SLOW) + WINDOW_FRAMES * (BAD_WINDOWS - 1), SLOW);
    expect(j.light).toBe(false);
    feed(j, WINDOW_FRAMES, SLOW);
    expect(j.light).toBe(true);
    // Lighter drawing makes it fast again: that is no reason to go back and stutter again.
    feed(j, WINDOW_FRAMES * GOOD_WINDOWS * 5, FAST);
    expect(j.light).toBe(true);
  });

  it('lifts a careful LIGHT once the phone keeps up with ease for a while, and changes at most twice', () => {
    const j = new FrameJudge(WEAK_PHONE);
    let changes = 0;
    let was = j.light;
    const run = (n: number, interval: number, work = 0.002) => {
      for (let i = 0; i < n; i++) {
        j.frame(interval, work);
        if (j.light !== was) changes++;
        was = j.light;
      }
    };
    run(settleFrames(FAST) + WINDOW_FRAMES * (GOOD_WINDOWS - 1), FAST);
    expect(j.light).toBe(true);
    run(WINDOW_FRAMES, FAST);
    expect(j.light).toBe(false);
    for (let round = 0; round < 6; round++) {
      run(WINDOW_FRAMES * GOOD_WINDOWS * 2, FAST);
      run(WINDOW_FRAMES * BAD_WINDOWS * 2, SLOW);
    }
    expect(changes).toBe(2);
    expect(j.light).toBe(true);
  });

  it('stays LIGHT on a phone that only just keeps up', () => {
    const j = new FrameJudge(WEAK_PHONE);
    feed(j, WINDOW_FRAMES * GOOD_WINDOWS * 3, FAST, EASY_WORK * 2);
    expect(j.light).toBe(true);
  });

  it('does not go back and forth when slow and fast stretches alternate', () => {
    const j = new FrameJudge(GOOD_PHONE);
    for (let i = 0; i < 40; i++) {
      feed(j, WINDOW_FRAMES, SLOW);
      feed(j, WINDOW_FRAMES, FAST);
      expect(j.light).toBe(false);
    }
  });

  it('ignores single hitches, a hidden tab and the first seconds', () => {
    const j = new FrameJudge(GOOD_PHONE);
    feed(j, settleFrames(FAST), FAST);
    for (let i = 0; i < 400; i++) {
      feed(j, 9, FAST);
      j.frame(0.4, 0.4); // a load or a collection
    }
    expect(j.light).toBe(false);
    // Coming back to the tab starts over: the slow frames right after it never add up.
    for (let i = 0; i < 30; i++) {
      j.frame(5, 0.002);
      feed(j, Math.floor(SETTLE_SECONDS / SLOW) - 1, SLOW);
    }
    expect(j.light).toBe(false);
  });

  it('but a phone that hitches on every frame is slow', () => {
    const j = new FrameJudge(GOOD_PHONE);
    feed(j, 400, 0.2);
    expect(j.light).toBe(true);
  });

  it('does not leave a crawling phone waiting for a full count of frames', () => {
    const j = new FrameJudge(GOOD_PHONE);
    let seconds = 0;
    while (!j.light && seconds < 60) {
      j.frame(0.3, 0.25);
      seconds += 0.3;
    }
    expect(seconds).toBeGreaterThan(SETTLE_SECONDS + WINDOW_SECONDS);
    expect(seconds).toBeLessThan(SETTLE_SECONDS + (BAD_WINDOWS + 1) * WINDOW_SECONDS);
  });

  it('starts over after an interruption', () => {
    const j = new FrameJudge(GOOD_PHONE);
    for (let i = 0; i < 20; i++) {
      feed(j, settleFrames(SLOW) + WINDOW_FRAMES * (BAD_WINDOWS - 1), SLOW);
      j.interrupt();
    }
    expect(j.light).toBe(false);
  });

  it('never changes on a computer', () => {
    const j = new FrameJudge(COMPUTER);
    feed(j, 5000, 0.05);
    expect(j.light).toBe(false);
  });
});

describe('AUTO in the running game', () => {
  const MANY = settleFrames(SLOW) + WINDOW_FRAMES * (BAD_WINDOWS + 1);
  let playing = true;
  beforeEach(() => {
    playing = true;
    tree.paused = false;
    tree.timeScale = 1;
    tree.changeSceneNow(() => new Node('Play'));
    Graphics.useHints(GOOD_PHONE);
    Graphics.attach(tree, () => playing);
  });
  afterEach(() => {
    tree.paused = false;
    tree.timeScale = 1;
  });
  const slowFrames = (n = MANY) => {
    for (let i = 0; i < n; i++) Graphics.frameDone(SLOW, 0.02);
  };

  it('judges play', () => {
    slowFrames();
    expect(Graphics.light).toBe(true);
    expect(Graphics.label()).toBe('AUTO (LIGHT)');
  });

  it('does not judge menus, pauses or slow motion', () => {
    playing = false;
    slowFrames();
    playing = true;
    tree.paused = true;
    slowFrames();
    tree.paused = false;
    tree.timeScale = 0.4;
    slowFrames();
    tree.timeScale = 1;
    expect(Graphics.light).toBe(false);
    expect(Graphics.label()).toBe('AUTO (FULL)');
  });

  it('does not judge while the player chose, and chooses nothing over the player', () => {
    Settings.set('graphics', 'full');
    slowFrames();
    expect(Graphics.light).toBe(false);
    Settings.set('graphics', 'auto');
    expect(Graphics.light).toBe(false);
    Graphics.useHints(WEAK_PHONE);
    expect(Graphics.light).toBe(true);
    Settings.set('graphics', 'full');
    expect(Graphics.light).toBe(false);
    Graphics.useHints(GOOD_PHONE);
    Settings.set('graphics', 'light');
    expect(Graphics.light).toBe(true);
  });
});

describe('the drawing cap', () => {
  /** Runs the loop at `hz` for a second with a cap: how often it drew, ticked and reported. */
  function run(hz: number, cap: number, each: (t: SceneTree, drawnBefore: () => number) => void = () => undefined) {
    const t = new SceneTree();
    const loop = t as unknown as { frame(now: number): number; render(alpha: number): void; physicsStep(): void };
    let drawn = 0;
    let ticks = 0;
    let reported = 0;
    loop.render = () => void drawn++;
    const tick = loop.physicsStep.bind(t);
    loop.physicsStep = () => { ticks++; tick(); };
    const pacer: FramePacer = { maxFps: () => cap, frameDone: () => void reported++ };
    t.pacer = pacer;
    for (let i = 0; i < hz; i++) {
      loop.frame(1000 + (i * 1000) / hz);
      each(t, () => drawn);
    }
    return { drawn, ticks, reported };
  }

  it('the frame after drawNext() is drawn, whatever the cap (the feedback screenshot)', () => {
    let last = 0;
    let asked = 0;
    const missed: number[] = [];
    let i = 0;
    run(120, LIGHT_FPS, (t, drawn) => {
      if (asked && drawn() === last) missed.push(i);
      last = drawn();
      // At both beats: right after a drawn frame and right after a skipped one.
      asked = i++ % 5 === 0 ? 1 : 0;
      if (asked) t.drawNext();
    });
    expect(missed).toEqual([]);
  });

  it('LIGHT draws 60 pictures a second on a 120 Hz phone and every frame on slower ones', () => {
    expect(run(120, LIGHT_FPS).drawn).toBe(60);
    expect(run(90, LIGHT_FPS).drawn).toBe(90);
    expect(run(60, LIGHT_FPS).drawn).toBe(60);
    expect(run(30, LIGHT_FPS).drawn).toBe(30);
    expect(run(120, Infinity).drawn).toBe(120);
  });

  it('never touches the ticks, and hears of every frame', () => {
    const capped = run(120, LIGHT_FPS);
    const free = run(120, Infinity);
    expect(capped.ticks).toBe(free.ticks);
    expect(capped.reported).toBe(120);
  });
});

describe('the settings row and the saved value', () => {
  const item = () => settingItems().find((i) => (i.data as OptionRow | undefined)?.key === 'graphics')!;

  it('shows the mode, and what AUTO picked', () => {
    Graphics.useHints(WEAK_PHONE);
    const row = item();
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(settingValue(row));
      expect(settingHint(row)).not.toBe('');
      row.onSelect!();
    }
    expect(seen).toEqual(['AUTO (LIGHT)', 'FULL', 'LIGHT', 'AUTO (LIGHT)']);
    Settings.set('graphics', 'auto');
    Graphics.useHints(COMPUTER);
    expect(settingValue(row)).toBe('AUTO (FULL)');
  });

  it('SPEED EFFECTS says when LIGHT leaves them out', () => {
    Settings.set('comfortMotion', false);
    const row = settingItems().find((i) => i.data === OPTION_ROWS.find((r) => r.key === 'speedEffects'))!;
    Settings.set('graphics', 'full');
    expect(settingValue(row)).toBe('ON');
    Settings.set('graphics', 'light');
    expect(settingValue(row)).toBe('OFF / LIGHT');
  });

  it('comes back after a reload; damaged or unknown values are AUTO and leave the others alone', () => {
    for (const mode of ['full', 'light', 'auto'] satisfies GraphicsMode[]) {
      Settings.set('graphics', mode);
      Settings.reset();
      Settings.load();
      expect(Settings.data.graphics).toBe(mode);
    }
    for (const bad of ['ultra', '', 1, true, null, ['light'], { mode: 'light' }]) {
      Storage.store.setItem(SAVE_KEYS.settings, JSON.stringify({ graphics: bad, volMusic: 3, screenShake: false }));
      Settings.reset();
      Settings.load();
      expect(Settings.data.graphics, JSON.stringify(bad)).toBe('auto');
      expect(Settings.data.volMusic).toBe(3);
      expect(Settings.data.screenShake).toBe(false);
    }
    for (const raw of ['{broken', '[]', 'null', '"light"']) {
      Storage.store.setItem(SAVE_KEYS.settings, raw);
      Settings.reset();
      expect(() => Settings.load()).not.toThrow();
      expect(Settings.data.graphics).toBe('auto');
      expect(settingValue(item())).toMatch(/^AUTO \((FULL|LIGHT)\)$/);
    }
  });
});

describe('what LIGHT leaves out', () => {
  /** A context that counts the calls that put something on the screen. */
  function counting(): { g: Gfx; count: () => number } {
    let n = 0;
    const draws = ['fillRect', 'drawImage', 'fill', 'stroke'];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { if (draws.includes(k)) n++; return void a; }),
    });
    return { g: new Gfx(ctx as unknown as CanvasRenderingContext2D), count: () => n };
  }
  /** Draws everything under `root` and counts. */
  function drawn(root: Node): number {
    const { g, count } = counting();
    const walk = (n: Node): void => {
      if (n instanceof Node2D) n.draw(g);
      n.children.forEach(walk);
    };
    walk(root);
    return count();
  }
  const inMode = <T>(mode: GraphicsMode, run: () => T): T => {
    Settings.set('graphics', mode);
    return run();
  };

  it('fewer dust puffs and simpler sparkles', () => {
    const scene = (make: (root: Node2D) => void) => () => {
      const root = new Node2D('Effects');
      tree.changeSceneNow(() => root);
      make(root);
      tree.physicsStep();
      return { nodes: root.children.length, calls: drawn(root) };
    };
    const dust = scene((root) => Effects.dust(root, Vec2.ZERO, 1, 4));
    expect(inMode('light', dust).nodes).toBeLessThan(inMode('full', dust).nodes);
    const sparkle = scene((root) => Effects.ticketSparkle(Vec2.ZERO, root));
    const full = inMode('full', sparkle);
    const light = inMode('light', sparkle);
    expect(light.nodes).toBe(full.nodes);
    expect(light.nodes).toBeGreaterThan(0);
    expect(light.calls).toBeLessThan(full.calls);
    expect(light.calls).toBeGreaterThan(0);
  });

  it('two of the four backdrop layers, never the sky', () => {
    const backdrop = new Backdrop(
      { getBounds: () => new Rect2(0, 0, 4000, 480), backgroundYOffsets: [0, 0, 0, 0], backgroundYScroll: 1, horizonHeight: 64, backdropVariant: '' },
      '',
    );
    const asked: number[] = [];
    const layers = (backdrop as unknown as { layers: { index: number; texture: () => null }[] }).layers;
    for (const layer of layers) layer.texture = () => { asked.push(layer.index); return null; };
    const { g } = counting();
    inMode('full', () => backdrop.draw(g));
    expect(asked).toEqual([0, 1, 2, 3]);
    asked.length = 0;
    inMode('light', () => backdrop.draw(g));
    expect(asked).toEqual([0, 1, 2, 3].filter((i) => !LIGHT_SKIPS.includes(i)));
    expect(asked).toContain(0);
  });

  it('no boss warning: telegraphs draw the same', () => {
    const marks = (g: Gfx) => {
      BossFx.targetRing(g, Vec2.ZERO, 3);
      BossFx.floorWarning(g, 0, 60, 0, 3);
      BossFx.laneWarning(g, new Rect2(0, 0, 30, 120), 3);
      BossFx.dashedLine(g, Vec2.ZERO, new Vec2(90, 0), 3);
      BossFx.weakPoint(g, new Rect2(0, 0, 20, 20), Vec2.ZERO, 3);
    };
    const calls = (mode: GraphicsMode) => inMode(mode, () => {
      const { g, count } = counting();
      marks(g);
      return count();
    });
    expect(calls('full')).toBeGreaterThan(8);
    expect(calls('light')).toBe(calls('full'));
  });
});
