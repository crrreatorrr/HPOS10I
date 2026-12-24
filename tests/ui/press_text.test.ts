import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Fonts } from '../../src/runtime/font';
import { Gfx } from '../../src/runtime/gfx';
import type { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { Display } from '../../src/ui/display';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';
import { enter, richHub, settle } from '../items/items_hub';

vi.mock('../../src/items/sdk_items', () => import('../items/usable_here'));

// The Ticket Press art is squeezed upright to leave room for the footer. Its words are pixel
// art: drawn squeezed they lose whole rows of pixels ("EXIT TO HUB" read "FXTT TN HUR").

interface Line { text: string; scaleY: number; top: number; }

/** A context that only keeps the upright part of its transform (all the press uses besides x). */
function recorder(): { g: Gfx; at: () => { scale: number; y: number } } {
  let m = { scale: 1, y: 0 };
  const saved: typeof m[] = [];
  const calls: Record<string, (...a: number[]) => void> = {
    save: () => void saved.push({ ...m }),
    restore: () => void (m = saved.pop() ?? { scale: 1, y: 0 }),
    scale: (_x, y) => void (m.scale *= y!),
    translate: (_x, y) => void (m.y += m.scale * y!),
    setTransform: (_a, _b, _c, d, _e, f) => void (m = { scale: d ?? 1, y: f ?? 0 }),
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (calls[k] ?? (() => undefined))),
  });
  return { g: new Gfx(ctx as unknown as CanvasRenderingContext2D), at: () => m };
}

/** Every line the press prints on what `root` shows now. */
function printed(root: Node): Line[] {
  const { g, at } = recorder();
  const lines: Line[] = [];
  const spy = vi.spyOn(Fonts.ink, 'draw').mockImplementation((_g, text, pos) => {
    lines.push({ text, scaleY: at().scale, top: at().y + at().scale * Math.round(pos.y) });
  });
  const draw = (n: Node): void => {
    (n as unknown as { draw?: (g: Gfx) => void }).draw?.(g);
    for (const c of n.children) draw(c);
  };
  draw(root);
  spy.mockRestore();
  return lines;
}

function expectWhole(lines: Line[], has: string): void {
  expect(lines.map((l) => l.text)).toContain(has);
  for (const l of lines) {
    expect(Math.abs(l.scaleY - Math.round(l.scaleY)), `${l.text}: drawn ${l.scaleY} times its height`).toBeLessThan(1e-6);
    expect(Math.abs(l.top - Math.round(l.top)), `${l.text}: starts at y ${l.top}`).toBeLessThan(1e-6);
  }
}

beforeEach(() => {
  GameState.resetGame();
  SceneRouter.zoneId = 'z1_retro_rush_hills';
  SceneRouter.stage = 1;
});
afterEach(() => {
  tree.paused = false;
  SceneRouter.zoneId = '';
});

it('EXIT TO HUB? and every other pause page print whole letters', () => {
  const pause = tree.root.addChild(new PauseMenu());
  const pages = pause as unknown as { showConfirm(back: string, kind: string): void; showOptions(): void; showGuide(): void };
  pause.openMenu();
  expectWhole(printed(pause), 'RESUME');
  for (const index of [1, 7]) {
    pause.main.setFocus(index);
    expectWhole(printed(pause), 'PAUSED');
  }
  pages.showConfirm('main', 'hub');
  for (const index of [0, 1]) {
    pause.confirm.setFocus(index);
    expectWhole(printed(pause), 'EXIT TO HUB');
  }
  pages.showConfirm('main', 'title');
  expectWhole(printed(pause), 'LEAVE ACT?');
  pages.showOptions();
  for (let i = 0; i < pause.options.items.length; i++) {
    pause.options.setFocus(i);
    expectWhole(printed(pause), 'SETTINGS');
  }
  pages.showGuide();
  expectWhole(printed(pause), 'MOVE GUIDE');
  pause.queueFree();
});

it('the title and its settings print whole letters', () => {
  const title = tree.root.addChild(new ZoneSelect(true));
  expectWhole(printed(title), 'ACT 1');
  title.page = 'settings';
  expectWhole(printed(title), 'SETTINGS');
  title.queueFree();
});

it('ITEMS prints whole letters, and every name and state fits its row and its box', async () => {
  Storage.use(memoryStore());
  const hub = richHub({ pet: 'pet_scrapjaw' });
  hub.owned.delete('racer_racing_stripes');
  hub.owned.add('hpos_speed_trail');
  await enter(hub);
  const title = tree.root.addChild(new ZoneSelect(true));
  title.page = 'items';
  title.items.open();
  await settle();
  title.items.refresh();
  for (const touch of [false, true]) {
    Display.reset(touch);
    for (const [i, name, state] of [[0, 'SCRAPJAW', 'WORN'], [1, 'RACING STRIPES', 'LOCKED'], [2, 'TITLE: DUELIST', 'OWNED'], [6, 'SPEED TRAIL', 'WON HERE']] as const) {
      title.items.menu.setFocus(i);
      const lines = printed(title);
      expectWhole(lines, name);
      expect(lines.map((l) => l.text)).toContain(state);
      expect(Fonts.ink.measure(name) + (touch ? 0 : Fonts.ink.measure(state))).toBeLessThanOrEqual(touch ? 113 : 209);
    }
  }
  // Two lines under the sheet when one is too short: both on the screen, none over the other.
  const drawn = vi.spyOn(Fonts.small, 'draw').mockImplementation(() => undefined);
  const footer = (row: number) => {
    drawn.mockClear();
    title.items.menu.setFocus(row);
    printed(title);
    return drawn.mock.calls.map(([, text, at]) => ({ text, y: at.y }));
  };
  expect(footer(0)).toHaveLength(1);
  const [first, second, ...more] = footer(3);
  expect(more).toEqual([]);
  expect(`${first!.text} ${second!.text}`).toBe(title.items.hint());
  expect(second!.y - first!.y).toBeGreaterThanOrEqual(Fonts.small.lineHeight);
  expect(second!.y + Fonts.small.lineHeight).toBeLessThanOrEqual(240);
  drawn.mockRestore();
  // A worn title has the player's name in its box: a long name is cut, the title is not.
  hub.plaza = { title: 'fighter_duelist_title' };
  hub.account = { name: 'W'.repeat(60) };
  await enter(hub);
  title.items.open();
  await settle();
  title.items.refresh();
  title.items.menu.setFocus(2);
  const box = printed(title).map((l) => l.text).find((t) => t.endsWith(', DUELIST'))!;
  expect(box).toMatch(/^W+\.\.\., DUELIST$/);
  expect(Fonts.ink.measure(box)).toBeLessThanOrEqual(113);
  Display.reset(false);
  title.queueFree();
  HubClient.shutdown();
});
