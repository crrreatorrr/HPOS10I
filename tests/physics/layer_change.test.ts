// A body's collision layer can change while it stands in the world (platforms that vanish and
// return): rays must see the layer it has now, not the one its edges were built with.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Layers } from '../../src/core/layers';
import { Props } from '../../src/levels/common/props';
import { CrumbleLedge, CrumblePhase } from '../../src/levels/objects/setpieces/crumble_ledge';
import type { SetPiecePlatform } from '../../src/levels/objects/setpieces/platform_base';
import { TimedPlatform } from '../../src/levels/objects/setpieces/timed_platform';
import { VanishingPlatform } from '../../src/levels/objects/setpieces/vanishing_platform';
import type { Player } from '../../src/player/player';
import { AnimatableBody2D, rectShape, StaticBody2D } from '../../src/runtime/physics';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { addFloor, newWorld, releaseAll, spawnPlayer, step } from '../helpers/world';

beforeEach(() => GameState.resetGame());
afterEach(releaseAll);

const hits = (mask: number): number | null => tree.physics.intersectRay(new Vec2(0, -50), new Vec2(0, 50), mask)?.layer ?? null;

describe('a layer changed at run time', () => {
  for (const Body of [StaticBody2D, AnimatableBody2D]) {
    it(`${Body.name}: off, on and to another layer, seen at once`, () => {
      const world = newWorld();
      const body = new Body('Body');
      body.collisionLayer = 0;
      body.addShape(rectShape(new Vec2(40, 20)));
      world.addChild(body);
      step(2);
      expect(hits(Layers.TERRAIN_SOLID)).toBeNull();
      body.collisionLayer = Layers.TERRAIN_SOLID;
      expect(hits(Layers.TERRAIN_SOLID)).toBe(Layers.TERRAIN_SOLID);
      body.collisionLayer = Layers.TERRAIN_TOP_ONLY;
      expect(hits(Layers.TERRAIN_SOLID)).toBeNull();
      expect(hits(Layers.TERRAIN_TOP_ONLY)).toBe(Layers.TERRAIN_TOP_ONLY);
      body.collisionLayer = 0;
      expect(hits(Layers.TERRAIN_TOP_ONLY)).toBeNull();
    });
  }
});

describe('set-piece platforms that return while Sproto is in their place', () => {
  /** Drops him on the platform from above; true when he lands on it. */
  function landsOn(player: Player, platform: SetPiecePlatform): boolean {
    player.respawnAt(platform.worldRect().center.sub(new Vec2(0, 60)));
    for (let i = 0; i < 60 && !player.grounded; i++) step(1);
    return player.support === platform;
  }

  const cases: [string, () => SetPiecePlatform & { applyProps(p: Props): void }, Record<string, unknown>][] = [
    ['crumble ledge', () => new CrumbleLedge(), { return_frames: 60 }],
    ['timed platform', () => new TimedPlatform(), { countdown_frames: 30, off_frames: 40 }],
    ['travelling timed platform', () => new TimedPlatform(), { countdown_frames: 30, off_frames: 40, travel: new Vec2(100, 0) }],
    ['vanishing platform', () => new VanishingPlatform(), { on_frames: 90, off_frames: 60 }],
  ];
  for (const [name, make, props] of cases) {
    it(`${name}: solid again once he is out of the way`, () => {
      const world = newWorld();
      addFloor(world, -4000, 4000, 400);
      const platform = make();
      platform.applyProps(Props.of(props));
      world.addChild(platform);
      const home = platform.worldRect().center;
      const player = spawnPlayer(world, new Vec2(home.x, -2));
      for (let i = 0; i < 400 && platform.isSolid; i++) step(1);
      expect(platform.isSolid).toBe(false);
      // In its slot for well past the return time: it waits for him.
      for (let i = 0; i < 80; i++) {
        player.respawnAt(platform instanceof CrumbleLedge ? home : platform.worldRect().center);
        step(1);
      }
      if (!(platform instanceof VanishingPlatform)) expect(platform.isSolid).toBe(false);
      player.respawnAt(new Vec2(900, 380));
      for (let i = 0; i < 200 && !platform.isSolid; i++) step(1);
      expect(platform.isSolid).toBe(true);
      if (platform instanceof CrumbleLedge) expect(platform.phase).toBe(CrumblePhase.IDLE);
      expect(landsOn(player, platform)).toBe(true);
    });
  }
});
