// The ghost on real acts: small, and never more than its tolerance from where
// Sproto was, over loops, springs and a respawn; and the fingerprint that ties
// a ghost to the act it was played on (src/ghost/layout.ts).

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { GhostWriter, POSITION_TOLERANCE, TURN_STEP } from '../../src/ghost/ghost_codec';
import { installGhost } from '../../src/ghost/install';
import { layoutOf } from '../../src/ghost/layout';
import { memoryStore, Storage } from '../../src/hub/storage';
import { buildLevel } from '../../src/levels/common/level_loader';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { CollisionObject2D } from '../../src/runtime/physics';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { loadLevelData, zoneActs, type ActInfo } from '../../tools/qa/level_lint';
import { fitLine, measure, registerActs, TEST_ZONE, WITH_DEATH, Z1_ACT1, type Course } from './real_run';

beforeAll(() => {
  registerActs();
  installGhost();
});

beforeEach(() => {
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
});

describe('recorded on real acts', () => {
  const cases: [string, Course, number][] = [
    ['the test zone: a loop, springs, a booster', TEST_ZONE, 0],
    ['Zone 1 Act 1', Z1_ACT1, 0],
    ['a run with a death half way', WITH_DEATH, 1],
  ];
  for (const [what, course, respawns] of cases) {
    it(what, async () => {
      const fit = await measure(course);
      process.stderr.write(`  [ghost] ${fitLine(course, fit)}\n`);
      expect(fit.result.completed).toBe(true);
      expect(fit.respawns).toBe(respawns);
      expect(fit.px).toBeLessThanOrEqual(POSITION_TOLERANCE);
      expect(fit.degrees).toBeLessThanOrEqual(3 * TURN_STEP);
      expect(fit.wrongLook).toBe(0);
      // 21 to 33 characters a second when this was written.
      expect(fit.text.length / (fit.ticks / 60)).toBeLessThan(40);

      // What the goal's tick costs: packing, reading the old ghost, storing. Best of a few, for a busy machine.
      const w = new GhostWriter();
      for (let t = 1; t <= fit.ticks; t++) {
        fit.track.seek(t);
        w.add(t, fit.track.x, fit.track.y, fit.track.angle, fit.track.look, fit.track.facing);
      }
      let ms = Infinity;
      for (let i = 0; i < 20; i++) {
        const from = performance.now();
        const text = w.finish('test_zone:1', fit.ticks, 1)!;
        Storage.store.setItem('hpos10i/ghost/time', text);
        ms = Math.min(ms, performance.now() - from);
      }
      process.stderr.write(`  [ghost] packed and stored in ${ms.toFixed(2)} ms\n`);
    }, 300_000);
  }
});

describe('the fingerprint of an act', () => {
  async function build(act: ActInfo, boxes: boolean): Promise<LevelRoot> {
    Settings.data.itemBoxes = boxes;
    SceneRouter.zoneId = act.zone;
    SceneRouter.stage = act.stage;
    SceneRouter.freeScene = '';
    GameState.startLevel(act.zone, act.stage);
    const root = (await buildLevel(loadLevelData(act.file))) as LevelRoot;
    root.useSceneRouter = false;
    tree.changeSceneNow(() => root);
    return root;
  }

  it('is the same every time an act is built, with item boxes or without, and differs between acts', async () => {
    const all = new Map<number, string>();
    for (const act of zoneActs()) {
      const print = layoutOf(await build(act, true));
      expect(layoutOf(await build(act, false)), act.label).toBe(print);
      expect(all.get(print), act.label).toBeUndefined();
      all.set(print, act.label);
    }
    expect(all.size).toBeGreaterThanOrEqual(9);
  }, 300_000);

  it('changes when a piece moves by a pixel, not when something without a body does', async () => {
    const act = zoneActs().find((a) => a.zone === 'z1_retro_rush_hills' && a.stage === 1)!;
    const root = await build(act, true);
    const print = layoutOf(root);
    const player = root.player!;
    player.position = player.position.add(new Vec2(50, 0));
    expect(layoutOf(root)).toBe(print);
    const piece = root.findChildren<CollisionObject2D>((n) => n instanceof CollisionObject2D && (n.collisionLayer & 1) !== 0)[5]!;
    piece.position = piece.position.add(new Vec2(0, 1));
    expect(layoutOf(root)).not.toBe(print);
  }, 120_000);
});
