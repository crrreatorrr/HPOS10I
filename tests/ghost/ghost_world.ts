// Helpers for the ghost tests: a flat act served by SceneRouter as the test
// zone's act 1, the run clock main.ts adds in the game, and stored ghosts
// made by hand.

import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { GhostNode } from '../../src/ghost/ghost_node';
import { GhostWriter, lookIndex } from '../../src/ghost/ghost_codec';
import { SAVE_KEYS, Storage } from '../../src/hub/storage';
import type { LevelRoot } from '../../src/levels/common/level_root';
import type { Player } from '../../src/player/player';
import { Node, ProcessMode } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { buildMiniLevel } from '../levels/level_world';
import { step } from '../helpers/world';

export const ACT = 'test_zone:1';
export const KEY = `${SAVE_KEYS.ghost}${ACT}`;
const START = new Vec2(200, -19);

class Clock extends Node {
  constructor() {
    super('TestClock');
    this.processMode = ProcessMode.PAUSABLE;
  }

  override physicsProcess(delta: number): void {
    GameState.tick(delta);
  }
}

/** The mini act's width can change, like an act edited by an update. */
export const mini = { width: 4000 };

function serve(id: string, zone: string): void {
  Scenes.register(id, () => {
    const level = buildMiniLevel(START, 0, mini.width);
    level.useSceneRouter = true;
    level.zoneId = zone;
    return level;
  });
}

/** Adds the clock and puts flat levels in place of the test zone's act and Zone 1's arena. Call once. */
export function setUpWorld(): void {
  tree.addAutoload(new Clock());
  serve('level:test_zone', 'test_zone');
  serve('boss:rug_pull', 'z1_retro_rush_hills');
}

/** Starts a fresh attempt and runs its first tick. */
export function startAct(zone = 'test_zone', stage = 1): LevelRoot {
  step(1);
  SceneRouter.startZone(zone, stage);
  step(1);
  return tree.currentScene as LevelRoot;
}

export function level(): LevelRoot {
  return tree.currentScene as LevelRoot;
}

export function sproto(): Player {
  return level().player!;
}

export function ghost(): GhostNode | null {
  return tree.currentScene?.findChildOfType(GhostNode) ?? null;
}

export const attemptTicks = (): number => Math.round(GameState.attemptTime * 60);

/** Reaches the goal now and runs one tick; the ticks the run took. */
export function reachGoal(): number {
  level().completeLevel();
  const ticks = attemptTicks();
  step(1);
  return ticks;
}

export const stored = (): string | null => Storage.store.getItem(KEY);

/** The ticks field of the stored ghost, or null. */
export function storedTicks(): number | null {
  const text = stored();
  return text === null ? null : Number(text.split('|')[3]);
}

/** A run of `ticks` ticks along `at(tick)`, as stored. */
export function ghostText(ticks: number, at: (tick: number) => Vec2, layout: number, act = ACT): string {
  const w = new GhostWriter();
  for (let t = 1; t <= ticks; t++) {
    const p = at(t);
    w.add(t, p.x, p.y, 0, lookIndex('run'), 1);
  }
  return w.finish(act, ticks, layout)!;
}

/** The layout the last stored ghost was made on. */
export function storedLayout(): number {
  return parseInt(stored()!.split('|')[4]!, 16);
}
