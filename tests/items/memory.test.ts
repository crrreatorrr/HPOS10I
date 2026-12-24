// The pet must not keep a finished act alive: through its player it holds the whole level, which a
// phone needs back while menus are open. Proved with a real garbage collection, like the ghost's
// (tests/ghost/memory.test.ts). And a tick with it costs next to nothing.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { installItems } from '../../src/items/install';
import { Items } from '../../src/items/items';
import { Scrapjaw } from '../../src/items/scrapjaw';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { setUpWorld, sproto, startAct } from '../ghost/ghost_world';
import { press, releaseAll, step } from '../helpers/world';
import { enter, richHub } from './items_hub';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

beforeAll(async () => {
  installItems();
  setUpWorld();
  Scenes.register('title', () => new Node('Menu'));
  Storage.use(memoryStore());
  await enter(richHub({ pet: 'pet_scrapjaw' }));
});
afterAll(() => {
  releaseAll();
  HubClient.shutdown();
});

it('a level that was left is gone from memory on a menu, with a pet in it', async () => {
  GameState.resetGame();
  const level = (() => new WeakRef(startAct()))();
  step(30);
  expect(tree.currentScene?.findChildOfType(Scrapjaw)?.visible).toBe(true);
  SceneRouter.goTitle();
  step(3);
  // The page may still tell the pet about a change.
  Items.changed.emit();
  for (let i = 0; i < 20 && level.deref(); i++) {
    await new Promise((done) => setTimeout(done, 5));
    gc();
  }
  expect(level.deref()).toBeUndefined();
});

it('a tick of the pet costs a small part of a frame, also while it catches up', () => {
  GameState.resetGame();
  const pet = startAct().findChildOfType(Scrapjaw)!;
  step(5);
  sproto().groundSpeed = 14;
  press('move_right');
  // The fastest of many batches, so another program on this computer does not count.
  let best = Infinity;
  for (let batch = 0; batch < 12; batch++) {
    step(5);
    const start = performance.now();
    for (let i = 0; i < 50; i++) pet.physicsProcess();
    best = Math.min(best, (performance.now() - start) / 50);
  }
  // A phone is about ten times slower than this and has 16 ms.
  expect(best).toBeLessThan(0.05);
});
