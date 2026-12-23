// The pet goes where Sproto went: behind him, on the floor, over his jumps and through his loops. It
// makes room when he would hide it, stays put while he hops or dies, and shows up or goes at once
// when it is put on or taken off, also while the game is paused.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { installItems } from '../../src/items/install';
import { Items } from '../../src/items/items';
import { GAP, Scrapjaw } from '../../src/items/scrapjaw';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { SceneRouter } from '../../src/core/scene_router';
import { CollisionObject2D } from '../../src/runtime/physics';
import { tree } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { addLoop, addRect, feetY, press, release, releaseAll, step, tapJump } from '../helpers/world';
import { addPlatform, linear } from '../helpers/moving';
import { FEET, miniLevel, waitFor } from '../levels/level_world';
import { enter, richHub } from './items_hub';

const scene = SceneRouter.currentId;
beforeAll(() => installItems());
beforeEach(async () => {
  Storage.use(memoryStore());
  await enter(richHub({ pet: 'pet_scrapjaw' }));
});
afterEach(() => {
  releaseAll();
  tree.paused = false;
  SceneRouter.currentId = scene;
});
afterAll(() => HubClient.shutdown());

const petOf = (level: LevelRoot): Scrapjaw => level.findChildOfType(Scrapjaw)!;

/** A flat level with Sproto at x, on the floor. */
function flat(x = 400, beforeReady?: (root: LevelRoot) => void): { level: LevelRoot; pet: Scrapjaw; player: NonNullable<LevelRoot['player']> } {
  const level = miniLevel(new Vec2(x, -FEET), 0, 4000, beforeReady);
  return { level, pet: petOf(level), player: level.player! };
}

describe('following', () => {
  it('starts on the floor behind him, before the objects and without a body', () => {
    const { level, pet, player } = flat();
    expect(pet.visible).toBe(true);
    expect(pet.position.y).toBeCloseTo(0, 1);
    expect(player.globalPosition.x - pet.position.x).toBeGreaterThan(18);
    expect(player.globalPosition.x - pet.position.x).toBeLessThanOrEqual(GAP);
    expect(pet.scale.x).toBe(1);
    expect(pet.findChildren((n) => n instanceof CollisionObject2D)).toEqual([]);
    expect(level.children.indexOf(pet)).toBeLessThan(level.children.indexOf(player));
  });

  it('runs behind him on the floor, and stops behind him', () => {
    const { pet, player } = flat();
    press('move_right');
    for (let t = 0; t < 240; t++) {
      step(1);
      const behind = player.globalPosition.x - pet.position.x;
      expect(behind, `tick ${t}`).toBeGreaterThan(18);
      expect(behind, `tick ${t}`).toBeLessThan(GAP + 5 * Math.max(player.velocity.x, 1));
      expect(pet.position.y, `tick ${t}`).toBeCloseTo(0, 1);
    }
    release('move_right');
    expect(waitFor(() => player.groundSpeed === 0, 400)).toBeGreaterThan(0);
    step(120);
    expect(player.globalPosition.x - pet.position.x).toBeGreaterThan(18);
    expect(player.globalPosition.x - pet.position.x).toBeLessThan(GAP + 1);
    const rest = pet.position;
    step(60);
    expect(pet.position.distanceTo(rest)).toBe(0);
  });

  it('turns round with him: it goes straight after him, not back along his way first', () => {
    const { pet, player } = flat();
    press('move_left');
    let last = pet.position.x;
    let away = 0;
    for (let t = 0; t < 180; t++) {
      step(1);
      away = Math.max(away, pet.position.x - last);
      if (pet.position.x < last - 0.5) expect(pet.scale.x, `tick ${t}`).toBe(-1);
      last = pet.position.x;
    }
    // The one step to the right it may take is the platform-carry rounding, nothing it runs.
    expect(away).toBeLessThan(0.01);
    expect(pet.position.x - player.globalPosition.x).toBeGreaterThan(18);
    expect(pet.scale.x).toBe(-1);
  });

  it('waits out a hop on the spot', () => {
    const { pet, player } = flat();
    step(30);
    const rest = pet.position;
    press('jump');
    let height = 0;
    for (let t = 0; t < 90; t++) {
      step(1);
      height = Math.max(height, -feetY(player));
      expect(pet.position.distanceTo(rest), `tick ${t}`).toBeLessThan(0.01);
    }
    expect(height).toBeGreaterThan(60);
  });

  it('jumps after him over a gap, and lands where there is floor', () => {
    const level = miniLevel(new Vec2(200, -FEET), 0, 4000, (root) => {
      // A second floor, higher, with nothing between: it starts at 900.
      addRect(root, new Rect2(900, -64, 1600, 60));
    });
    const [pet, player] = [petOf(level), level.player!];
    press('move_right');
    waitFor(() => player.globalPosition.x > 790, 600);
    press('jump');
    let leaped = 0;
    waitFor(() => {
      if (pet.position.y < -8 && pet.position.y > -56) leaped++;
      return player.globalPosition.x > 1300;
    }, 400);
    release('jump');
    release('move_right');
    expect(player.grounded).toBe(true);
    expect(feetY(player)).toBeCloseTo(-64, 0);
    expect(leaped).toBeGreaterThan(3);
    waitFor(() => player.groundSpeed === 0, 400);
    step(120);
    expect(pet.position.y).toBeCloseTo(-64, 0);
    expect(Math.abs(player.globalPosition.x - pet.position.x)).toBeGreaterThan(18);
  });

  it('runs through a loop with its feet on the rail', () => {
    const level = miniLevel(new Vec2(200, -FEET), 0, 4000, (root) => void addLoop(root, new Vec2(1000, 0)));
    const [pet, player] = [petOf(level), level.player!];
    player.groundSpeed = 11;
    press('move_right');
    let upside = 0;
    waitFor(() => {
      if (Math.abs(Math.cos(pet.rotation) + 1) < 0.3 && pet.position.y < -60) upside++;
      return pet.position.x > 1300;
    }, 600);
    expect(upside).toBeGreaterThan(0);
    expect(pet.position.y).toBeCloseTo(0, 0);
    expect(pet.scale.x).toBe(1);
  });
});

describe('at rest', () => {
  it('makes room when he stops in front of it', () => {
    const { pet, player } = flat();
    press('move_left');
    waitFor(() => player.globalPosition.x < 372, 200);
    release('move_left');
    press('move_right');
    step(6);
    release('move_right');
    waitFor(() => player.groundSpeed === 0, 200);
    step(90);
    expect(Math.abs(player.globalPosition.x - pet.position.x)).toBeGreaterThan(18);
    expect(pet.position.y).toBeCloseTo(0, 1);
  });

  it('never stands on air: at the end of the floor it takes the other side', () => {
    const level = miniLevel(new Vec2(520, -164 - FEET), 0, 4000, (root) => void addRect(root, new Rect2(512, -164, 200, 20)));
    const [pet, player] = [petOf(level), level.player!];
    expect(player.facing).toBe(1);
    // Behind him is air: it waits where he is until it knows better.
    expect(pet.position.x).toBeGreaterThanOrEqual(512);
    step(90);
    expect(feetY(player)).toBeCloseTo(-164, 0);
    expect(pet.position.y).toBeCloseTo(-164, 0);
    expect(pet.position.x - player.globalPosition.x).toBeGreaterThan(18);
    // It walked away from him to get there, and then looks at him.
    expect(pet.scale.x).toBe(-1);
  });

  it('rides the ground that carries him', () => {
    const level = miniLevel(new Vec2(600, -100 - FEET), 0, 4000, (root) => void addPlatform(root, new Vec2(600, -100), linear(new Vec2(0.5, -0.75), 90, 210)));
    const [pet, player] = [petOf(level), level.player!];
    step(80);
    const side = pet.position.x - player.globalPosition.x;
    expect(Math.abs(side)).toBeGreaterThan(18);
    for (let t = 0; t < 160; t++) {
      step(1);
      expect(Math.abs(pet.position.y - feetY(player)), `tick ${t}`).toBeLessThan(2);
    }
    expect(feetY(player)).toBeCloseTo(-190, 0);
    expect(pet.position.x - player.globalPosition.x).toBeCloseTo(side, 0);
  });
});

describe('when something happens to him', () => {
  it('a move across the level puts it next to him', () => {
    const { pet, player } = flat();
    player.respawnAt(new Vec2(2000, -FEET));
    step(1);
    expect(Math.abs(pet.position.x - 2000)).toBeLessThanOrEqual(GAP);
  });

  it('it stays where it is while he falls out of the picture', () => {
    const { pet, player } = flat();
    step(20);
    const rest = pet.position;
    player.kill();
    step(40);
    expect(pet.position.distanceTo(rest)).toBe(0);
    expect(pet.visible).toBe(true);
  });
});

describe('put on and taken off', () => {
  it('is not there until it is worn, and comes and goes at once while the game is paused', async () => {
    await enter(richHub());
    const level = miniLevel(new Vec2(400, -FEET), 0, 4000);
    step(30);
    expect(petOf(level).visible).toBe(false);
    tree.paused = true;
    expect(await Items.wear('pet', 'pet_scrapjaw')).toBe('saved');
    expect(petOf(level).visible).toBe(true);
    expect(Math.abs(petOf(level).position.x - level.player!.globalPosition.x)).toBeLessThanOrEqual(GAP);
    expect(await Items.wear('pet', null)).toBe('saved');
    expect(petOf(level).visible).toBe(false);
    tree.paused = false;
    step(10);
    expect(petOf(level).visible).toBe(false);
  });

  it('put on in the middle of a jump it comes down with him', async () => {
    await enter(richHub());
    const { pet, player } = flat();
    tapJump();
    step(12);
    expect(player.grounded).toBe(false);
    await Items.wear('pet', 'pet_scrapjaw');
    expect(pet.visible).toBe(true);
    waitFor(() => player.grounded, 200);
    step(60);
    expect(pet.position.y).toBeCloseTo(0, 1);
    expect(Math.abs(pet.position.x - player.globalPosition.x)).toBeGreaterThan(18);
  });
});
