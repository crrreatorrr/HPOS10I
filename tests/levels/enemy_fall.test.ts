// An enemy that walks off the world (or starts with no floor) falls below the
// level's Bounds and is freed, instead of falling (and ticking) forever.

import { expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Walker } from '../../src/levels/enemies/walker';
import { Vec2 } from '../../src/runtime/vec2';
import { step } from '../helpers/world';
import { enemy, miniLevel } from './level_world';

it('an enemy with no floor under it is freed once it falls below Bounds, without scoring', () => {
  const root = miniLevel(new Vec2(64, -19), 0, 2000);
  const walker = enemy<Walker>('res://levels/enemies/walker.tscn');
  // Past the floor's right end wall: nothing below.
  walker.position = new Vec2(2400, -100);
  root.addChild(walker);
  const score = GameState.score;
  let destroyed = 0;
  walker.destroyed.connect(() => destroyed++);
  for (let i = 0; i < 300 && !walker.isFreed(); i++) step(1);
  expect(walker.isFreed()).toBe(true);
  expect(destroyed, 'not a defeat').toBe(0);
  expect(GameState.score).toBe(score);
});
