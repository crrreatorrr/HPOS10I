// The ghost must not keep a finished act alive: through its player a GhostNode holds the whole
// level, tens of MB with its tile pictures, which a phone needs back while menus are open.
// Proved with a real garbage collection.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { installGhost } from '../../src/ghost/install';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { releaseAll, step } from '../helpers/world';
import { ghost, setUpWorld, startAct, stored } from './ghost_world';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

beforeAll(() => {
  installGhost();
  setUpWorld();
  for (const id of ['title', 'game_over']) Scenes.register(id, () => new Node('Menu'));
});
afterEach(() => {
  releaseAll();
  tree.paused = false;
});

/** Whether the level is still in memory after leaving it for the scene `leave` opens. */
async function outlives(leave: () => void): Promise<boolean> {
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  const level = (() => new WeakRef(startAct()))();
  step(30);
  expect(ghost()).not.toBeNull();
  leave();
  step(3);
  expect(SceneRouter.inGameplay()).toBe(false);
  for (let i = 0; i < 20 && level.deref(); i++) {
    await new Promise((done) => setTimeout(done, 5));
    gc();
  }
  return level.deref() !== undefined;
}

describe('a level that was left', () => {
  it('is gone from memory on a menu', async () => {
    expect(await outlives(() => SceneRouter.goTitle())).toBe(false);
  });

  it('is gone after a clear as well, and its run was kept', async () => {
    expect(await outlives(() => {
      (tree.currentScene as unknown as { completeLevel(): void }).completeLevel();
      step(2);
      SceneRouter.goTitle();
    })).toBe(false);
    expect(stored()).not.toBeNull();
  });
});
