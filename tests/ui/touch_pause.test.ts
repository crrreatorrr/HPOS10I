// What the pause menu offers a touch player: SKIN (left/right on a keyboard) and DEBUG OVERLAY (F1)
// as rows to tap, and a move guide that names the touch controls.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { RELIC_BELT, RELIC_CONES, RELIC_CROWN, RELIC_GENESIS, RelicLoadout } from '../../src/hub/relic_loadout';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { DebugOverlay } from '../../src/player/debug_overlay';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { labelOf } from '../../src/ui/common/menu';
import { measure } from '../../src/ui/common/theme';
import { Display } from '../../src/ui/display';
import { DEBUG_OVERLAY_HINT, FOCUS_NEEDS_CAPE, PauseMenu, SKIN_HINT, TOUCH_EXTRA_MOVES_LINES, TOUCH_MOVES_LINE } from '../../src/ui/pause/pause_menu';
import type { SheetView, TicketSheet } from '../../src/ui/ticket_press/press';
import { buildMiniLevel } from '../levels/level_world';

const PLAY = 'test:touch_pause_play';
const LEVEL = 'test:touch_pause_level';
let pm: PauseMenu;
const frames = (n = 1) => tree.advance(n);
const reach = HubClient.reach;

function press(action: Action): void {
  Input.actionPress(action, 'test');
  frames();
  Input.actionRelease(action, 'test');
  frames();
}

const row = (label: string) => pm.options.items.find((it) => labelOf(it).startsWith(label))!;
const text = (label: string) => labelOf(row(label));

/** The strip the menu prints its rows on. */
const strip = () => {
  const menu = pm as unknown as { sheet: TicketSheet; view(): SheetView };
  const view = menu.view();
  return { hint: view.hint, targets: menu.sheet.targets(view) };
};
/** The line under the rows. */
const hint = () => strip().hint;

/** Opens the pause menu's SETTINGS in `scene`. */
function openSettings(scene: string): void {
  SceneRouter.openScene(scene);
  frames(3);
  press('pause');
  press('ui_down');
  press('ui_accept');
  expect(pm.page).toBe('options');
}

/** Taps a SETTINGS row where it is on the sheet, turning to its page first. */
function tapRow(label: string): void {
  pm.options.setFocus(pm.options.items.indexOf(row(label)), true);
  frames(2);
  const { rect } = strip().targets.find((t) => t.name.startsWith(label))!;
  expect(rect.w).toBeGreaterThan(40);
  const at = rect.center;
  Input.pointerEvent(at, 'down', 1, true);
  frames();
  Input.pointerEvent(at, 'up', 1, true);
  frames(2);
}

function allRelics(on: boolean): void {
  HubClient.reach = on ? 'ready' : reach;
  HubClient.relics = on ? [RELIC_GENESIS, RELIC_CONES, RELIC_CROWN, RELIC_BELT] : [];
  HubClient.revision++;
  RelicLoadout.reset();
}

beforeEach(() => {
  Scenes.register(PLAY, () => new Node('Play'));
  Scenes.register(LEVEL, () => buildMiniLevel());
  Input.releaseAll();
  Input.lastDevice = 'touch';
  Display.reset(true);
  Settings.reset();
  tree.paused = false;
  pm = new PauseMenu();
  tree.addAutoload(pm);
});

afterEach(() => {
  pm.free();
  allRelics(false);
  Input.releaseAll();
  Display.reset(false);
  tree.paused = false;
  vi.restoreAllMocks();
});

describe('SETTINGS on the pause menu', () => {
  it('SKIN: a tap wears the next skin; hidden without a choice', () => {
    openSettings(PLAY);
    expect(row('SKIN').visible).toBe(false);
    allRelics(true);
    frames();
    expect(RelicLoadout.resolve().body_choices.length).toBeGreaterThanOrEqual(2);
    expect(row('SKIN').visible).toBe(true);
    const before = text('SKIN');
    tapRow('SKIN');
    expect(text('SKIN')).not.toBe(before);
    expect(hint()).toBe(SKIN_HINT);
  });

  it('DEBUG OVERLAY: a tap turns the F1 overlay on and off; hidden where no player has one', () => {
    openSettings(PLAY);
    expect(row('DEBUG OVERLAY').visible).toBe(false);
    press('ui_cancel');
    press('pause');
    frames(5);
    SceneRouter.openScene(LEVEL);
    frames(3);
    const player = (tree.currentScene as LevelRoot).player!;
    // main.ts gives every player one (installPlayerVisuals); tests have none.
    const overlay = new DebugOverlay(player);
    player.addChild(overlay);
    frames();
    press('pause');
    press('ui_down');
    press('ui_accept');
    expect(pm.page).toBe('options');
    expect(row('DEBUG OVERLAY').visible).toBe(true);
    expect(text('DEBUG OVERLAY')).toBe('DEBUG OVERLAY: OFF');
    tapRow('DEBUG OVERLAY');
    expect(overlay.visible).toBe(true);
    expect(text('DEBUG OVERLAY')).toBe('DEBUG OVERLAY: ON');
    expect(hint()).toBe(DEBUG_OVERLAY_HINT);
    tapRow('DEBUG OVERLAY');
    expect(overlay.visible).toBe(false);
  });
});

describe('the move guide in touch mode', () => {
  it('names the touch controls, TIME FOCUS and what it needs', () => {
    openSettings(PLAY);
    tapRow('MOVE GUIDE');
    expect(pm.page).toBe('guide');
    const help = pm.guide.items.map((it) => [labelOf(it), typeof it.data === 'function' ? (it.data as () => string)() : ''] as const);
    expect(help.find(([l]) => l === 'MOVE')?.[1]).toContain('PAD');
    expect(help.find(([l]) => l === 'JUMP')?.[1]).toContain('JUMP BUTTON');
    expect(help.find(([l]) => l === 'TIME FOCUS')?.[1]).toContain('TIME FOCUS BUTTON');
    expect(help.find(([l]) => l === 'TIME FOCUS')?.[1]).toContain(FOCUS_NEEDS_CAPE.trim());
    for (const [label, line] of help) expect(measure(line, 'label'), label).toBeLessThanOrEqual(414);
    expect(pm.movesLines()).toEqual([TOUCH_MOVES_LINE, ...TOUCH_EXTRA_MOVES_LINES]);
  });

  it('says how to change skins by touch, and still fits', () => {
    allRelics(true);
    SceneRouter.openScene(PLAY);
    frames(3);
    press('pause');
    // The test presses count as no device: the last one seen is still touch.
    expect(Display.isTouch).toBe(true);
    expect(pm.relicLine()).toContain('SKIN IN SETTINGS');
    expect(pm.relicLine()).not.toContain('LEFT RIGHT');
    expect(measure(pm.relicLine(), 'label')).toBeLessThanOrEqual(414);
  });
});
