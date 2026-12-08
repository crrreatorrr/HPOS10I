// EXIT TO HUB from the pause menu when the navigation never happens (blocked, cancelled, or the
// page restored from the browser's back-forward cache): the run must not come back live.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Display } from '../../src/ui/display';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { registerUiScenes } from '../../src/ui/setup';

const PLAY_SCENE = 'test:pause_exit_play';
const assign = vi.fn();
const g = globalThis as unknown as { window?: unknown };
let overlays: Node[] = [];

const frames = (n: number) => tree.advance(n);
function tapAction(a: Action): void {
  Input.actionPress(a, 'test');
  frames(1);
  Input.actionRelease(a, 'test');
  frames(1);
}

function sdkWithoutSession(): HubSdk {
  return { init: async () => ({}), getSession: () => null, exit: vi.fn() } as unknown as HubSdk;
}

beforeEach(async () => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  assign.mockReset();
  Scenes.register(PLAY_SCENE, () => new Node('Play'));
  registerUiScenes();
  Input.releaseAll();
  Input.lastDevice = 'keyboard';
  tree.paused = false;
  tree.suspended = false;
  tree.timeScale = 1;
  Display.reset(false);
  GameState.resetGame();
  Settings.reset();
  tree.changeSceneNow(() => new Node('Empty'));
  frames(1);
  await HubClient.init({ sdk: sdkWithoutSession(), hubUrl: '/hub/', visitStarting: false });
});

afterEach(() => {
  for (const o of overlays) o.free();
  overlays = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  HubClient.shutdown();
  Input.releaseAll();
  tree.paused = false;
  tree.suspended = false;
  delete g.window;
});

function openPauseMenu(): PauseMenu {
  const pm = new PauseMenu();
  pm.pauseOnFocusLoss = false;
  tree.addAutoload(pm);
  overlays.push(pm);
  // Only now: the menu wires no DOM listeners, and the exit's navigation lands on this stub.
  g.window = { location: { assign } };
  SceneRouter.openScene(PLAY_SCENE);
  frames(2);
  return pm;
}

describe('EXIT TO HUB from the pause menu, navigation never happens', () => {
  for (const [route, ask] of [
    ['the pause list', (pm: PauseMenu) => {
      tapAction('pause');
      expect(pm.isOpen()).toBe(true);
      for (let i = 0; i < 5; i++) tapAction('ui_down');
      expect(pm.main.focused?.label).toBe('EXIT TO HUB');
      tapAction('ui_accept');
    }],
    ['the hub chrome button', (pm: PauseMenu) => {
      pm.confirmExitToHub();
      frames(1);
    }],
  ] as const) {
    it(`from ${route}: the game comes back paused, on the pause list, and can try again`, async () => {
      vi.useFakeTimers();
      const pm = openPauseMenu();
      ask(pm);
      expect(pm.page).toBe('confirm');
      tapAction('ui_up');
      tapAction('ui_accept'); // EXIT TO HUB
      await vi.advanceTimersByTimeAsync(10);
      expect(assign).toHaveBeenCalledTimes(1);
      expect(tree.suspended).toBe(true);

      // Still on the page after the retry window: the exit is abandoned.
      await vi.advanceTimersByTimeAsync(5000);
      frames(5);
      expect(tree.suspended).toBe(false);
      expect(SceneRouter.inGameplay()).toBe(true);
      expect(tree.paused).toBe(true);
      expect(pm.isOpen()).toBe(true);
      expect(pm.page).toBe('main');
      expect(pm.main.focused?.label).toBe('EXIT TO HUB');

      // The same menu can ask again, and the second try navigates again.
      tapAction('ui_accept');
      expect(pm.page).toBe('confirm');
      tapAction('ui_up');
      tapAction('ui_accept');
      await vi.advanceTimersByTimeAsync(10);
      expect(assign).toHaveBeenCalledTimes(2);
    });
  }

  it('an abandoned exit after the run already ended (scene changed) opens nothing', async () => {
    vi.useFakeTimers();
    const pm = openPauseMenu();
    tapAction('pause');
    for (let i = 0; i < 5; i++) tapAction('ui_down');
    tapAction('ui_accept');
    tapAction('ui_up');
    tapAction('ui_accept');
    await vi.advanceTimersByTimeAsync(10);
    tree.suspended = false;
    SceneRouter.changeTo('title');
    frames(2);
    tree.suspended = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(pm.isOpen()).toBe(false);
    expect(tree.paused).toBe(false);
  });
});
