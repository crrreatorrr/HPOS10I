// Touches that must not choose anything by surprise: the first one after a key or a pad (it moves
// the rows into boxes under the finger), and any on the "turn your device" picture (the pause menu
// is under it). Everything goes in as real pointer events, through the overlays that see them first.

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

function finger(x: number, y: number, phase: 'down' | 'up'): void {
  Input.pointerEvent(new Vec2(x, y), phase, 1, true);
  tree.advance(1);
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
