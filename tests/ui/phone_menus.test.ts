// The menus under a finger on a small phone held sideways: every target is big enough in CSS px and
// clear of the others, every option is still there, a volume goes down as well as up by tap, and the
// CONTROLS and game over screens change layout with the controls in use. With keys, a pad or a mouse
// the sheets are as they always were.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REMAP_ACTIONS } from '../../src/core/controls';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Fonts } from '../../src/runtime/font';
import { Gfx } from '../../src/runtime/gfx';
import { Input } from '../../src/runtime/input';
import { Node, type Node2D } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { controlsScreen, TOUCH_NOTE, touchLines } from '../../src/ui/controls/controls_screen';
import { Display } from '../../src/ui/display';
import { FullScreen } from '../../src/ui/fullscreen';
import { GameOverScreen } from '../../src/ui/game_over/game_over';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { RotateHint } from '../../src/ui/rotate_hint';
import { registerUiScenes } from '../../src/ui/setup';
import { StoryScreen } from '../../src/ui/story/story_screen';
import { COURSE_HEIGHT, type SheetView, type TicketSheet } from '../../src/ui/ticket_press/press';
import { computeMetrics, NO_INSETS, Viewport, type Insets } from '../../src/ui/viewport';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';
import { enter, ItemsHub, richHub, settle } from '../items/items_hub';

vi.mock('../../src/items/sdk_items', () => import('../items/usable_here'));

const PHONES: readonly [string, number, number, Insets][] = [
  ['667x375', 667, 375, NO_INSETS],
  ['740x360', 740, 360, NO_INSETS],
  ['844x390 notch and home bar', 844, 390, { top: 0, right: 47, bottom: 21, left: 47 }],
  ['932x430 notch and home bar', 932, 430, { top: 0, right: 59, bottom: 21, left: 59 }],
];
/** The least side of a target, in CSS px. */
const FINGER = 40;

interface Target { name: string; rect: Rect2; }

/** Big enough, on the screen and off each other (two parts of one control may touch). */
function expectTargets(targets: Target[], where: string): void {
  const { scale } = Viewport.metrics;
  expect(targets.length, where).toBeGreaterThan(0);
  targets.forEach(({ name, rect }, i) => {
    expect(rect.w * scale, `${where}: ${name} is ${(rect.w * scale).toFixed(1)} px wide`).toBeGreaterThanOrEqual(FINGER);
    expect(rect.h * scale, `${where}: ${name} is ${(rect.h * scale).toFixed(1)} px high`).toBeGreaterThanOrEqual(FINGER);
    expect(rect.x, `${where}: ${name}`).toBeGreaterThanOrEqual(0);
    expect(rect.right, `${where}: ${name}`).toBeLessThanOrEqual(424);
    expect(rect.y, `${where}: ${name}`).toBeGreaterThanOrEqual(0);
    expect(rect.bottom, `${where}: ${name}`).toBeLessThanOrEqual(240);
    for (const other of targets.slice(i + 1)) {
      if (other.name === name) continue;
      const o = other.rect;
      const apart = rect.right <= o.x + 0.01 || o.right <= rect.x + 0.01 || rect.bottom <= o.y + 0.01 || o.bottom <= rect.y + 0.01;
      expect(apart, `${where}: ${name} and ${other.name} overlap`).toBe(true);
    }
  });
}

const itemTargets = (menu: MenuList): Target[] => menu.items.filter((it) => it.visible !== false).map((it) => ({ name: labelOf(it), rect: it.rect }));

/** The words on what `root` draws now. */
function printed(root: Node): string[] {
  const words: string[] = [];
  const spies = [Fonts.ink, Fonts.small].map((font) => vi.spyOn(font, 'draw').mockImplementation((_g, text) => void words.push(text)));
  const g = new Gfx(new Proxy({}, { get: () => () => undefined }) as unknown as CanvasRenderingContext2D);
  const draw = (n: Node): void => {
    (n as Partial<Node2D>).draw?.(g);
    n.children.forEach(draw);
  };
  draw(root);
  for (const spy of spies) spy.mockRestore();
  return words;
}

/** A sheet and what it shows, out of a screen. */
interface Sheeted { sheet: TicketSheet; view: () => SheetView; }
const sheetOf = (screen: ZoneSelect | PauseMenu): Sheeted => {
  const s = screen as unknown as { sheet: TicketSheet; view?: () => SheetView; sheetView?: () => SheetView };
  return { sheet: s.sheet, view: () => (s.sheetView ? s.sheetView() : s.view!()) };
};

/** Turns through every page of a sheet: `each` sees its targets. Returns the options met, in order. */
function everyPage({ sheet, view }: Sheeted, each: (targets: Target[], page: number) => void): string[] {
  const met: string[] = [];
  const first = view().menu.items.findIndex((_, i) => view().menu.isUsable(i));
  view().menu.setFocus(first, true);
  for (let page = 0; page < 20; page++) {
    each(sheet.targets(view()), page);
    const onPage = view().menu.items.filter((it) => it.rect.w > 0).map(labelOf);
    if (met.includes(onPage[0]!)) return met;
    met.push(...onPage);
    sheet.turn(view(), 1);
  }
  return met;
}

const visible = (menu: MenuList) => menu.items.filter((it) => it.visible !== false).map(labelOf);

function touch(x: number, y: number): void {
  for (const phase of ['down', 'up'] as const) {
    Input.pointerEvent(new Vec2(x, y), phase, 1, true);
    tree.advance(1);
  }
}
const tap = (r: Rect2) => touch(r.center.x, r.center.y);

const scene = SceneRouter.currentId;
let overlays: Node[] = [];
function overlay<T extends Node>(node: T): T {
  tree.addAutoload(node);
  overlays.push(node);
  return node;
}

beforeEach(() => {
  registerUiScenes();
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  Input.releaseAll();
  tree.paused = false;
  SceneRouter.zoneId = 'z1_retro_rush_hills';
  SceneRouter.stage = 1;
  // The levels are not loaded here, and game over has its choices only where there is an act to retry.
  vi.spyOn(SceneRouter, 'canRetryStage').mockReturnValue(true);
  FullScreen.use({ fullscreenEnabled: true, fullscreenElement: null, documentElement: { requestFullscreen: () => Promise.resolve() }, addEventListener: () => undefined }, null);
  tree.changeSceneNow(() => new Node('Empty'));
  tree.advance(1);
  Display.reset(true);
});
afterEach(() => {
  controlsScreen().close();
  HubClient.shutdown();
  SceneRouter.currentId = scene;
  for (const o of overlays) o.free();
  overlays = [];
  FullScreen.use(null, null);
  Input.releaseAll();
  Display.reset(false);
  Settings.reset();
  tree.paused = false;
  SceneRouter.zoneId = '';
  Viewport.use({ winW: 424, winH: 240, insets: NO_INSETS, left: 0, top: 0, width: 424, height: 240, scale: 1 });
  vi.restoreAllMocks();
});

for (const [name, w, h, insets] of PHONES) {
  describe(`targets on ${name}`, () => {
    beforeEach(() => Viewport.use(computeMetrics(w, h, insets, 3, true)));

    it('the title and the zone select', () => {
      for (const title of [true, false]) {
        const screen = new ZoneSelect(title);
        // The machine is drawn squeezed to leave room for the footer; its targets with it.
        const k = COURSE_HEIGHT / 240;
        expectTargets(itemTargets(screen.menu).map(({ name: n, rect: r }) => ({ name: n, rect: new Rect2(r.x, r.y * k, r.w, r.h * k) })), title ? 'title' : 'zone select');
      }
    });

    it('their settings, page by page, with every option', () => {
      const screen = tree.changeSceneNow(() => new ZoneSelect(false)) as ZoneSelect;
      screen.showSettings();
      const met = everyPage(sheetOf(screen), (t, page) => expectTargets(t, `settings page ${page + 1}`));
      expect(met).toEqual(visible(screen.options));
    });

    it('the pause menu: its list, its settings, the question and the guide', () => {
      const pause = overlay(new PauseMenu());
      const pages = pause as unknown as { showConfirm(back: string, kind: string): void; showOptions(): void; showGuide(): void };
      pause.openMenu();
      const sheet = sheetOf(pause);
      expect(everyPage(sheet, (t, page) => expectTargets(t, `pause page ${page + 1}`)).sort()).toEqual(visible(pause.main).sort());
      pages.showOptions();
      expect(everyPage(sheet, (t, page) => expectTargets(t, `pause settings page ${page + 1}`))).toEqual(visible(pause.options));
      pages.showConfirm('main', 'title');
      expect(everyPage(sheet, (t) => expectTargets(t, 'leave act?'))).toEqual(visible(pause.confirm));
      pages.showGuide();
      expect(everyPage(sheet, (t) => expectTargets(t, 'move guide')).length).toBeGreaterThan(4);
    });

    it('ITEMS, from the title settings and the pause menu: its row, its list, and a tap puts an item on and takes it off', async () => {
      SceneRouter.currentId = 'gameplay';
      const hub = richHub();
      hub.plaza = { title: 'fighter_duelist_title' };
      hub.account = { name: 'Mika', matureOk: false };
      await enter(hub);
      const title = tree.changeSceneNow(() => new ZoneSelect(true)) as ZoneSelect;
      title.showSettings();
      const pause = overlay(new PauseMenu());
      for (const screen of [title, pause] as const) {
        if (screen === pause) pause.openMenu();
        const { sheet, view } = sheetOf(screen);
        const find = (label: string) => sheet.targets(view()).find((t) => t.name === label)?.rect;
        // Its box, some pages on.
        for (let i = 0; i < 8 && !find('ITEMS'); i++) sheet.turn(view(), 1);
        tree.advance(2);
        tap(find('ITEMS')!);
        await settle();
        tree.advance(2);
        expect(screen.page).toBe('items');
        const page = screen.items;
        // The title with the player's name, before he has tapped anything.
        const words = printed(screen);
        expect(words).toContain('MIKA, DUELIST');
        expect(words).toContain('WORN');
        expect(everyPage({ sheet, view }, (t, i) => expectTargets(t, `items page ${i + 1}`))).toEqual(visible(page.menu));
        page.menu.reset(0);
        // A list that has just come up takes no choice for half a second.
        tree.advance(33);
        for (const worn of ['pet_scrapjaw', null]) {
          tap(find('SCRAPJAW')!);
          await settle();
          tree.advance(2);
          expect(hub.row.pet).toBe(worn);
        }
        // The lever goes back.
        const lever = sheet.targets(view()).find((t) => t.name === 'lever')!.rect;
        tap(lever);
        expect(screen.page).toBe(screen === pause ? 'main' : 'settings');
        if (screen === title) tree.changeSceneNow(() => new Node('Empty'));
      }
    });

    it('a guest\'s settings, with ITEMS and CREATE ACCOUNT in one list: both open by a tap', async () => {
      const hub = new ItemsHub();
      hub.account = { name: null, guest: true };
      await enter(hub);
      const left = vi.spyOn(HubClient, 'signIn').mockResolvedValue();
      for (const title of [true, false]) {
        const screen = tree.changeSceneNow(() => new ZoneSelect(title)) as ZoneSelect;
        screen.showSettings();
        const { sheet, view } = sheetOf(screen);
        expect(everyPage({ sheet, view }, (t, page) => expectTargets(t, `guest settings page ${page + 1}`))).toEqual(visible(screen.options));
        const open = (label: string) => {
          const find = () => sheet.targets(view()).find((t) => t.name === label)?.rect;
          for (let i = 0; i < 8 && !find(); i++) sheet.turn(view(), 1);
          tree.advance(2);
          tap(find()!);
        };
        open('ITEMS');
        expect(screen.page).toBe('items');
        await settle();
        tree.advance(33);
        expect(everyPage({ sheet, view }, (t, page) => expectTargets(t, `guest items page ${page + 1}`))).toEqual(visible(screen.items.menu));
        tap(sheet.targets(view()).find((t) => t.name === 'lever')!.rect);
        expect(screen.page).toBe('settings');
        left.mockClear();
        open('CREATE ACCOUNT');
        await settle();
        expect(left).toHaveBeenCalledTimes(1);
      }
    });

    it('CONTROLS and game over', () => {
      const controls = controlsScreen();
      controls.open({ mainMenu: () => undefined, hub: () => undefined });
      expect(controls.labels()).toEqual(['BACK', 'MAIN MENU', 'HUB', 'FULL SCREEN: OFF']);
      expectTargets(itemTargets(controls.menu), 'controls');
      const over = new GameOverScreen();
      expect(over.menu!.items.length).toBe(5);
      expectTargets(itemTargets(over.menu!), 'game over');
    });
  });
}

describe('the sheet in touch mode', () => {
  /** The settings with the volume called `label` on the page, and its minus and plus. */
  function volume(label: string) {
    const screen = tree.changeSceneNow(() => new ZoneSelect(false)) as ZoneSelect;
    screen.showSettings();
    tree.advance(2);
    const { sheet, view } = sheetOf(screen);
    const index = screen.options.items.findIndex((it) => labelOf(it) === label);
    screen.options.setFocus(index, true);
    const part = (sign: string) => sheet.targets(view()).find((t) => t.name === `${label} ${sign}`)!.rect;
    return { screen, part, index };
  }

  it('a volume goes down by its minus and up by its plus, and its name only picks it', () => {
    const { part } = volume('MUSIC');
    const minus = part('-');
    const plus = part('+');
    tap(minus);
    tap(minus);
    expect(Settings.data.volMusic).toBe(8);
    tap(plus);
    expect(Settings.data.volMusic).toBe(9);
    touch((minus.right + plus.x) / 2, minus.center.y);
    expect(Settings.data.volMusic).toBe(9);
    for (let i = 0; i < 12; i++) tap(minus);
    expect(Settings.data.volMusic).toBe(0);
    for (let i = 0; i < 12; i++) tap(plus);
    expect(Settings.data.volMusic).toBe(10);
  });

  it('a finger that slides off the minus changes nothing, on the plus either', () => {
    const { part } = volume('MUSIC');
    const from = part('-').center;
    for (const to of [part('+').center, new Vec2(from.x, 20)]) {
      Input.pointerEvent(from, 'down', 1, true);
      tree.advance(1);
      Input.pointerEvent(to, 'move', 1, true);
      Input.pointerEvent(to, 'up', 1, true);
      tree.advance(1);
      expect(Settings.data.volMusic).toBe(10);
    }
  });

  it('a tap on another box still chooses it, and the arrows turn the page', () => {
    const { screen } = volume('MUSIC');
    const { sheet, view } = sheetOf(screen);
    const find = (n: string) => sheet.targets(view()).find((t) => t.name === n)?.rect;
    const before = visible(screen.options).filter((l) => find(l) || find(`${l} -`));
    tap(find('next')!);
    const after = visible(screen.options).filter((l) => find(l) || find(`${l} -`));
    expect(after).not.toEqual(before);
    tap(find('prev')!);
    expect(visible(screen.options).filter((l) => find(l) || find(`${l} -`))).toEqual(before);
    screen.options.setFocus(screen.options.items.findIndex((it) => labelOf(it) === 'GRAPHICS'), true);
    tap(find('GRAPHICS')!);
    expect(Settings.data.graphics).toBe('full');
  });

  it('prints whole letters', () => {
    const screen = tree.changeSceneNow(() => new ZoneSelect(false)) as ZoneSelect;
    screen.showSettings();
    let m = { scale: 1, y: 0 };
    const saved: (typeof m)[] = [];
    const calls: Record<string, (...a: number[]) => void> = {
      save: () => void saved.push({ ...m }),
      restore: () => void (m = saved.pop() ?? { scale: 1, y: 0 }),
      scale: (_x, y) => void (m.scale *= y!),
      translate: (_x, y) => void (m.y += m.scale * y!),
      setTransform: (_a, _b, _c, d, _e, f) => void (m = { scale: d ?? 1, y: f ?? 0 }),
    };
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : (calls[k] ?? (() => undefined))) });
    const g = new Gfx(ctx as unknown as CanvasRenderingContext2D);
    const seen: string[] = [];
    vi.spyOn(Fonts.ink, 'draw').mockImplementation((_g, text, pos) => {
      const top = m.y + m.scale * Math.round(pos.y);
      expect(Math.abs(m.scale - Math.round(m.scale)), text).toBeLessThan(1e-6);
      expect(Math.abs(top - Math.round(top)), text).toBeLessThan(1e-6);
      seen.push(text);
    });
    everyPage(sheetOf(screen), () => screen.children.forEach((c) => c.children.forEach((n) => (n as Node2D).draw(g))));
    for (const word of ['SETTINGS', 'MUSIC', '10/10', 'GRAPHICS']) expect(seen).toContain(word);
  });

  it('with keys, a pad or a mouse it keeps three rows of sixteen', () => {
    Display.reset(false);
    const screen = tree.changeSceneNow(() => new ZoneSelect(false)) as ZoneSelect;
    screen.showSettings();
    const { sheet, view } = sheetOf(screen);
    sheet.layout(view());
    const rows = screen.options.items.filter((it) => it.rect.w > 0).map((it) => it.rect);
    expect(rows.map((r) => [r.x, r.y, r.w, r.h])).toEqual([[91, 110, 241, 16], [91, 126, 241, 16], [91, 142, 241, 16]]);
  });
});

describe('screens that follow the controls in use', () => {
  it('CONTROLS lists the on-screen controls, a key brings the table and a touch the list', () => {
    overlay(new RotateHint());
    const controls = controlsScreen();
    controls.open({ hub: () => undefined });
    tree.advance(2);
    expect(controls.labels()[0]).toBe('BACK');
    const said = touchLines().map(([control]) => control).join(' ');
    for (const word of ['PAD', 'JUMP', 'II']) expect(said).toContain(word);
    expect(TOUCH_NOTE).toMatch(/KEY.*GAMEPAD/);
    Input.keyDown('ArrowDown', false);
    tree.advance(2);
    Input.keyUp('ArrowDown');
    tree.advance(1);
    expect(controls.labels()).toContain('JUMP KEY');
    expect(controls.menu.items.length).toBe(REMAP_ACTIONS.length * 2 + 2 + 3);
    // The key that brought the table moved nothing in it.
    expect(controls.menu.focus).toBe(0);
    // Back to fingers: the tap that switches chooses nothing, whatever it lands on.
    controls.startBinding({ action: 'jump', device: 'key' });
    touch(200, 199);
    expect(controls.isOpen()).toBe(true);
    expect(controls.binding).toBeNull();
    expect(controls.labels()).toEqual(['BACK', 'HUB', 'FULL SCREEN: OFF']);
    tree.advance(2);
    tap(controls.menu.items[0]!.rect);
    expect(controls.isOpen()).toBe(false);
  });

  it('game over moves its choices when the controls change', () => {
    const over = tree.changeSceneNow(() => new GameOverScreen()) as GameOverScreen;
    const big = over.menu!.items[0]!.rect;
    Display.setTouch(false);
    const small = over.menu!.items[0]!.rect;
    expect(small.h).toBeLessThan(big.h);
    expect(over.menu!.items.map((it) => it.rect.x)).toEqual(over.menu!.items.map(() => small.x));
    Display.setTouch(true);
    expect(over.menu!.items[0]!.rect).toEqual(big);
  });

  it('a story card says how to skip it for the controls in use', () => {
    const card = tree.changeSceneNow(() => new StoryScreen({ kind: 'opening', zoneId: 'z1_retro_rush_hills', stage: 1 })) as StoryScreen;
    tree.advance(60);
    expect(card.hintText()).toBe('TAP TO SKIP');
    Display.setTouch(false);
    expect(card.hintText()).toBe('JUMP OR TAP TO SKIP');
  });
});
