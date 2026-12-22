// What the act being left can still do once a restart is accepted (HPOS QA BAL-1): nothing.
// Levels load asynchronously, so the old LevelRoot stays on screen for at least a tick
// after GameState was reset for the next attempt.

import { beforeEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { LevelRoot } from '../../src/levels/common/level_root';
import { registerNewContent } from '../../src/levels/content';
import { Checkpoint } from '../../src/levels/objects/checkpoint';
import { GoalSign } from '../../src/levels/objects/goal_sign';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerLevelScenes } from '../../src/levels/scenes';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { step } from '../helpers/world';

const ZONE = 'z1_retro_rush_hills';
const ACT = 2;

registerLevelScenes();
registerObjects();
registerEnemies();
registerNewContent();

const macrotask = () => new Promise<void>((r) => setTimeout(r, 0));

async function loaded(previous: unknown): Promise<LevelRoot> {
  for (let i = 0; i < 2000; i++) {
    if (tree.currentScene !== previous && tree.currentScene instanceof LevelRoot) return tree.currentScene;
    await macrotask();
    step(1);
  }
  throw new Error('the act did not load');
}

async function startAct(): Promise<LevelRoot> {
  const previous = tree.currentScene;
  step(1);
  SceneRouter.startZone(ZONE, ACT);
  const level = await loaded(previous);
  step(3);
  return level;
}

/** Runs `action`, then `ticks` ticks of loading before the next act may arrive. */
async function whileLoading(action: () => void, ticks: number): Promise<LevelRoot> {
  const id = SceneRouter.currentId;
  const real = Scenes.factory(id)!;
  let arrive: () => void = () => undefined;
  const gate = new Promise<void>((r) => (arrive = r));
  Scenes.register(id, async () => {
    const node = await real();
    await gate;
    return node;
  });
  const old = tree.currentScene;
  try {
    step(1);
    action();
    step(ticks);
    arrive();
    const next = await loaded(old);
    step(1);
    return next;
  } finally {
    Scenes.register(id, real);
  }
}

const only = <T>(level: LevelRoot, type: new (...args: never[]) => T): T => level.findChildren((n) => n instanceof type)[0] as T;

describe('the act being left', () => {
  beforeEach(() => GameState.resetGame());

  for (const what of ['restartAct', 'restart'] as const) {
    it(`${what} at the goal: the old act does not clear`, async () => {
      const level = await startAct();
      const goal = only(level, GoalSign).globalPosition;
      let clears = 0;
      const count = () => (clears += 1);
      GameState.levelCompleted.connect(count);
      try {
        await whileLoading(() => {
          SceneRouter[what]();
          level.player!.respawnAt(new Vec2(goal.x, goal.y - 19));
        }, 10);
      } finally {
        GameState.levelCompleted.disconnect(count);
      }
      expect(clears).toBe(0);
    });
  }

  it('a death in the old act after RESTART costs no life', async () => {
    const level = await startAct();
    await whileLoading(() => {
      SceneRouter.restart();
      level.player!.kill();
    }, 200);
    expect(GameState.lives).toBe(3);
  });

  it('RESTART ACT: a checkpoint touched in the old act is not the new start', async () => {
    const level = await startAct();
    const post = only(level, Checkpoint).globalPosition;
    const next = await whileLoading(() => {
      SceneRouter.restartAct();
      level.player!.respawnAt(new Vec2(post.x, post.y - 19));
    }, 10);
    expect(GameState.checkpointPosition).toBeNull();
    expect(next.player!.globalPosition.x).toBeLessThan(post.x);
  });

  it('a normal death still takes one life and respawns', async () => {
    const level = await startAct();
    level.player!.kill();
    await loaded(level);
    expect(GameState.lives).toBe(2);
  });
});
