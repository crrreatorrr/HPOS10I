// The extra moves meeting springs, bumpers, enemies and vanishing floors: nothing of a move
// is left over once something else has taken him (docs/PHYSICS.md, the extra moves).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Enemy } from '../../src/levels/enemies/enemy_base';
import { Bumper } from '../../src/levels/objects/setpieces/bumper';
import { LevelSpring, SpringKind } from '../../src/levels/objects/spring';
import { Moves } from '../../src/player/moves';
import type { Player } from '../../src/player/player';
import type { Node2D } from '../../src/runtime/node';
import { rectShape } from '../../src/runtime/physics';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { addFloor, addRect, newWorld, press, release, releaseAll, settle, spawnPlayer, step, tapJump } from '../helpers/world';

let world: Node2D;
let player: Player;

beforeEach(() => {
  GameState.resetGame();
  world = newWorld();
  Moves.extraMovesOverride = true;
  addFloor(world);
  player = spawnPlayer(world, Vec2.ZERO);
  settle(player, Vec2.ZERO);
});
afterEach(() => {
  releaseAll();
  Moves.extraMovesOverride = false;
});

/** Jumps with a shield and slams down after `rise` more ticks. */
function slam(rise = 11): void {
  player.moves.give('shield');
  tapJump();
  step(rise);
  tapJump();
  expect(player.velocity.y).toBeGreaterThan(8);
}

/** Runs until he lands and a few ticks on: true when he stayed down. */
function landsAndStays(): boolean {
  for (let i = 0; i < 300 && !player.grounded; i++) {
    step(1);
    if (player.velocity.y === -7.5) return false;
  }
  expect(player.grounded).toBe(true);
  step(3);
  return player.grounded;
}

describe('a shield slam that ends on something else than the floor', () => {
  it('a diagonal spring: the launch, then a normal landing', () => {
    slam();
    world.addChild(new LevelSpring(SpringKind.DIAGONAL));
    for (let i = 0; i < 20 && player.state !== 'spring'; i++) step(1);
    expect(player.state).toBe('spring');
    expect(landsAndStays()).toBe(true);
  });

  it('a bumper: the launch, then a normal landing', () => {
    slam();
    const bumper = new Bumper();
    bumper.position = new Vec2(4, -16);
    world.addChild(bumper);
    for (let i = 0; i < 20 && player.state !== 'spring'; i++) step(1);
    expect(player.state).toBe('spring');
    expect(landsAndStays()).toBe(true);
  });

  it('an enemy: he rises with air control and lands normally', () => {
    slam();
    player.bounceOff(player.globalPosition.y + 20);
    expect(player.velocity.y).toBeLessThan(-7);
    const x = player.globalPosition.x;
    press('move_right');
    step(20);
    release('move_right');
    expect(player.globalPosition.x).toBeGreaterThan(x + 5);
    expect(landsAndStays()).toBe(true);
  });

  it('a real enemy: popped once, and no second bounce', () => {
    slam();
    const enemy = new Enemy('Pill');
    enemy.addShape(rectShape(new Vec2(24, 24), new Vec2(0, -12)));
    world.addChild(enemy);
    for (let i = 0; i < 20 && enemy.alive; i++) step(1);
    expect(enemy.alive).toBe(false);
    expect(player.velocity.y).toBeLessThan(-7);
    expect(landsAndStays()).toBe(true);
  });

  it('an enemy above him only slows the slam: it goes on and bounces off the floor', () => {
    slam();
    player.bounceOff(player.globalPosition.y - 20);
    expect(player.velocity.y).toBeGreaterThan(0);
    expect(landsAndStays()).toBe(false);
  });
});

it('the shield bounce rises as a jump: he can slam again', () => {
  slam();
  for (let i = 0; i < 30 && player.velocity.y >= 0; i++) step(1);
  expect(player.grounded).toBe(false);
  expect(player.state).toBe('jump');
  step(5);
  tapJump();
  expect(player.velocity.y).toBeGreaterThan(8);
});

it('an air press before a spring leaves the drop dash after it', () => {
  tapJump();
  step(3);
  tapJump();
  step(3);
  player.launch(new Vec2(0, -10));
  step(2);
  press('jump');
  step(24);
  expect(player.moves.dropChargeLevel()).toBe(1);
});

describe('the floor vanishes under a charge', () => {
  for (const [name, hold, state] of [['spin dash', 'move_down', 'spindash'], ['charge run', 'move_up', 'peelout']] as const) {
    it(`${name}: a plain fall`, () => {
      const slab = addRect(world, new Rect2(-50, -300, 100, 16));
      settle(player, new Vec2(0, -300));
      press(hold);
      step(3);
      tapJump();
      step(3);
      expect(player.state).toBe(state);
      const feet = player.globalPosition.y + player.getRadii().y;
      slab.queueFree();
      step(2);
      expect(player.grounded).toBe(false);
      expect(player.state).toBe('idle');
      expect(player.isAttacking()).toBe(false);
      expect(player.isBall).toBe(false);
      expect(player.spindashCharge).toBe(0);
      expect(player.globalPosition.y + player.getRadii().y).toBeCloseTo(feet, 0);
      // The late jump still works.
      tapJump();
      expect(player.state).toBe('jump');
    });
  }
});
