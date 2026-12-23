// Touches that must not choose anything by surprise: the first one after a key or a pad (it moves
// the rows into boxes under the finger), and any on the "turn your device" picture (the pause menu
// is under it). And a computer with a touch screen, where a mouse click brings back the menus and
// controls of a computer. Everything goes in as real pointer events, through the overlays that see
// them first.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { controlsScreen, openControls } from '../../src/ui/controls/controls_screen';
import { Display } from '../../src/ui/display';
import { GameOverScreen } from '../../src/ui/game_over/game_over';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { RotateHint } from '../../src/ui/rotate_hint';
import { registerUiScenes } from '../../src/ui/setup';
import type { SheetView, TicketSheet } from '../../src/ui/ticket_press/press';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

let overlays: Node[] = [];
function overlay<T extends Node>(node: T): T {
  tree.addAutoload(node);
  overlays.push(node);
  return node;
}

function finger(x: number, y: number, phase: 'down' | 'up', touch = true): void {
  Input.pointerEvent(new Vec2(x, y), phase, 1, touch);
  tree.advance(1);
}
/** A mouse click. */
function click(x: number, y: number): void {
  finger(x, y, 'down', false);
  finger(x, y, 'up', false);
}
function tap(x: number, y: number): void {
  finger(x, y, 'down');
  finger(x, y, 'up');
}
function key(code: string): void {
  Input.keyDown(code, false);
  tree.advance(1);
  Input.keyUp(code);
  tree.advance(1);
}

/** Every item of a menu now only writes down that it was chosen or stepped. */
function spyOnItems(menu: MenuList, log: string[]): void {
  for (const it of menu.items) {
    it.onSelect = () => void log.push(labelOf(it));
    if (it.onStep) it.onStep = () => (log.push(`step ${labelOf(it)}`), true);
  }
}

/** Where the pause menu's sheet has this item now. */
function target(pause: PauseMenu, name: string): Vec2 {
  const { sheet, view } = pause as unknown as { sheet: TicketSheet; view(): SheetView };
  return sheet.targets(view.call(pause)).find((t) => t.name === name)!.rect.center;
}

/** Points all over the picture, row by row. */
const POINTS = Array.from({ length: 13 * 11 }, (_, i) => ({ x: 20 + (i % 13) * 32, y: 60 + Math.floor(i / 13) * 14 }));

beforeEach(() => {
  registerUiScenes();
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  Input.releaseAll();
  tree.paused = false;
  SceneRouter.zoneId = 'z1_retro_rush_hills';
  SceneRouter.stage = 1;
  vi.spyOn(SceneRouter, 'inGameplay').mockReturnValue(true);
  vi.spyOn(SceneRouter, 'canRetryStage').mockReturnValue(true);
  tree.changeSceneNow(() => new Node('Play'));
  Display.reset(false);
  tree.advance(1);
});
afterEach(() => {
  for (const o of overlays) o.free();
  overlays = [];
  Input.releaseAll();
  Display.reset(false);
  Settings.reset();
  tree.paused = false;
  SceneRouter.zoneId = '';
  vi.restoreAllMocks();
});

describe('the first touch after a key', () => {
  it('chooses nothing on the pause menu, wherever it lands; the next one does', () => {
    const pause = overlay(new PauseMenu());
    overlay(new RotateHint()).portraitOverride = false;
    const log: string[] = [];
    spyOnItems(pause.main, log);
    pause.openMenu();
    for (const { x, y } of POINTS) {
      key('ArrowDown');
      expect(Display.isTouch).toBe(false);
      tap(x, y);
      expect(Display.isTouch).toBe(true);
      expect(log, `${x}, ${y}`).toEqual([]);
    }
    pause.main.setFocus(0, true);
    tree.advance(2);
    const box = target(pause, 'RESUME');
    tap(box.x, box.y);
    expect(log).toEqual(['RESUME']);
  });

  it('changes nothing in the settings of the zone select', () => {
    const screen = tree.changeSceneNow(() => new ZoneSelect()) as ZoneSelect;
    overlay(new RotateHint()).portraitOverride = false;
    (screen as unknown as { showSettings(): void }).showSettings();
    const log: string[] = [];
    spyOnItems(screen.options, log);
    const before = JSON.stringify(Settings.data);
    for (const { x, y } of POINTS.filter((p) => p.y < 170)) {
      key('ArrowDown');
      log.length = 0;
      tap(x, y);
      expect(log, `${x}, ${y}`).toEqual([]);
    }
    expect(JSON.stringify(Settings.data)).toBe(before);
  });

  it('chooses nothing on game over', () => {
    const over = tree.changeSceneNow(() => new GameOverScreen()) as GameOverScreen;
    overlay(new RotateHint()).portraitOverride = false;
    tree.advance(120);
    const log: string[] = [];
    spyOnItems(over.menu!, log);
    for (const { x, y } of POINTS) {
      key('ArrowDown');
      tap(x, y);
      expect(log, `${x}, ${y}`).toEqual([]);
    }
    const retry = over.menu!.items[0]!.rect.center;
    tap(retry.x, retry.y);
    expect(log).toEqual(['RETRY STAGE']);
  });
});

describe('a mouse on a computer with a touch screen', () => {
  /** Last, as in the game: it sees a press before the menus do. */
  const hint = (upright = false): RotateHint => {
    const node = overlay(new RotateHint());
    node.portraitOverride = upright;
    tree.advance(2);
    return node;
  };
  beforeEach(() => Display.reset(true));

  it('a click leaves touch mode, for the prompts too; a tap brings it back; moving the mouse does neither', () => {
    hint();
    tap(200, 100);
    expect(Input.lastDevice).toBe('touch');
    Input.pointerEvent(new Vec2(200, 100), 'move', 1, false);
    tree.advance(1);
    expect(Display.isTouch).toBe(true);
    click(200, 100);
    expect(Display.isTouch).toBe(false);
    expect(Input.lastDevice).toBe('keyboard');
    tap(200, 100);
    expect(Display.isTouch).toBe(true);
    expect(Input.lastDevice).toBe('touch');
  });

  it('the click that brings the rows back chooses nothing on the pause menu; the next one does', () => {
    const pause = overlay(new PauseMenu());
    hint();
    const log: string[] = [];
    spyOnItems(pause.main, log);
    pause.openMenu();
    for (const { x, y } of POINTS) {
      Display.setTouch(true);
      tree.advance(2);
      click(x, y);
      expect(Display.isTouch).toBe(false);
      expect(log, `${x}, ${y}`).toEqual([]);
    }
    pause.main.setFocus(0, true);
    tree.advance(2);
    const row = target(pause, 'RESUME');
    click(row.x, row.y);
    expect(log).toEqual(['RESUME']);
  });

  it('nor in the settings of the zone select, nor on game over', () => {
    const screen = tree.changeSceneNow(() => new ZoneSelect()) as ZoneSelect;
    hint();
    (screen as unknown as { showSettings(): void }).showSettings();
    const log: string[] = [];
    spyOnItems(screen.options, log);
    const points = POINTS.filter((p) => p.y < 170);
    for (const { x, y } of points) {
      Display.setTouch(true);
      tree.advance(2);
      log.length = 0;
      click(x, y);
      expect(log, `settings ${x}, ${y}`).toEqual([]);
    }
    const over = tree.changeSceneNow(() => new GameOverScreen()) as GameOverScreen;
    tree.advance(120);
    log.length = 0;
    spyOnItems(over.menu!, log);
    for (const { x, y } of POINTS) {
      Display.setTouch(true);
      tree.advance(2);
      click(x, y);
      expect(log, `game over ${x}, ${y}`).toEqual([]);
    }
    const retry = over.menu!.items[0]!.rect.center;
    click(retry.x, retry.y);
    expect(log).toEqual(['RETRY STAGE']);
  });

  it('CONTROLS shows the table of keys after a click, without a key press', () => {
    openControls({});
    hint();
    expect(controlsScreen().labels()).not.toContain('JUMP KEY');
    click(200, 100);
    expect(controlsScreen().labels()).toContain('JUMP KEY');
    expect(controlsScreen().binding).toBeNull();
    controlsScreen().close();
  });

  it('a key after a touch still counts at once', () => {
    const pause = overlay(new PauseMenu());
    hint();
    const log: string[] = [];
    spyOnItems(pause.main, log);
    pause.openMenu();
    tree.advance(30);
    key('Enter');
    expect(Display.isTouch).toBe(false);
    expect(log).toEqual(['RESUME']);
  });

  it('in a tall window the first click puts the hint away, and the menu under it works', () => {
    const pause = overlay(new PauseMenu());
    const turn = hint(true);
    expect(turn.visible).toBe(true);
    expect(pause.isOpen()).toBe(true);
    const log: string[] = [];
    spyOnItems(pause.main, log);
    const under = target(pause, 'RESUME');
    click(under.x, under.y);
    expect(log).toEqual([]);
    expect(turn.visible).toBe(false);
    const row = target(pause, 'RESUME');
    click(row.x, row.y);
    expect(log).toEqual(['RESUME']);
    // A finger brings the hint back.
    tap(200, 100);
    tree.advance(1);
    expect(turn.visible).toBe(true);
  });
});

describe('a phone held upright', () => {
  it('no tap reaches the pause menu under the hint; turned back, taps work', () => {
    Display.reset(true);
    const pause = overlay(new PauseMenu());
    const hint = overlay(new RotateHint());
    hint.portraitOverride = true;
    tree.advance(2);
    expect(pause.isOpen()).toBe(true);
    const log: string[] = [];
    for (const menu of [pause.main, pause.options, pause.confirm]) spyOnItems(menu, log);
    for (const { x, y } of POINTS) tap(x, y);
    expect(log).toEqual([]);
    expect(pause.page).toBe('main');
    hint.portraitOverride = false;
    tree.advance(2);
    const box = target(pause, 'RESUME');
    tap(box.x, box.y);
    expect(log).toEqual(['RESUME']);
  });
});
