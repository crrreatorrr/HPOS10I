// The invincibility power-up destroys enemies on touch (docs/DESIGN.md): an Orbit Guard's
// shields are no exception.

import { afterEach, beforeEach, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import type { PlayerArea } from '../../src/levels/common/player_area';
import { Enemy } from '../../src/levels/enemies/enemy_base';
import { OrbitGuard } from '../../src/levels/enemies/neon/orbit_guard';
import { Vec2 } from '../../src/runtime/vec2';
import { addFloor, newWorld, releaseAll, spawnPlayer, step } from '../helpers/world';

beforeEach(() => GameState.resetGame());
afterEach(releaseAll);

for (const turn of [0, 20, 47, 70]) {
  it(`an invincible landing pops it on the first shield touched (orbit tick ${turn})`, () => {
    const world = newWorld();
    addFloor(world);
    const guard = world.addChild(new OrbitGuard());
    const player = spawnPlayer(world, new Vec2(-200, 0));
    step(1 + turn);
    const shields = [guard.getNode<PlayerArea>('ShieldA'), guard.getNode<PlayerArea>('ShieldB')];
    player.moves.give('invincibility');
    player.respawnAt(new Vec2(0, -110));
    player.moves.give('invincibility');
    let touched = 0;
    for (let i = 0; i < 60 && guard.alive; i++) {
      step(1);
      if (shields.some((s) => s.playersInside().includes(player))) touched += 1;
    }
    expect(guard.alive).toBe(false);
    expect(touched).toBeLessThanOrEqual(2);
    expect(player.velocity.y).toBeLessThan(0);
    expect(GameState.score).toBe(Enemy.SCORE);
  });
}
