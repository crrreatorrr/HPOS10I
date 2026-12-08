// A player who respawns and puts the controller down is safe for a while
// (HPOS-011). For every zone act, Sproto respawns for real at PlayerStart and
// at each checkpoint (no tickets, so a touch kills) and stands still for 15 s;
// no enemy may walk, rush or patrol into him in that time. The spawn spacing
// itself (a screen clear of enemies) is checked in zone_acts.test.ts and by
// the builder warnings; this catches enemies that start far enough away and
// then walk in (an unbounded patrol, a chaser's rush). A walker with no patrol
// range still gets there in the end: the first after about 18 s.

import { afterAll, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { buildLevel } from '../../src/levels/common/level_loader';
import { LevelRoot } from '../../src/levels/common/level_root';
import { Enemy } from '../../src/levels/enemies/enemy_base';
import { Checkpoint } from '../../src/levels/objects/checkpoint';
import { registerZone4Types } from '../../src/levels/z4/register';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { loadLevelData, zoneActs } from '../../tools/qa/level_lint';
import { releaseAll, step } from '../helpers/world';
import { registerAll, resetRun } from './level_world';

/** 15 s at 60 ticks per second. */
const IDLE_TICKS = 900;

/**
 * Known and held for the owner, by act label and checkpoint x. Z3 Act 1's
 * Chaser6 (x 23040, no patrol range) walks into checkpoint 4 in about 10 s. A
 * patrol range fixes it, but the same chaser is what slows the naive runners
 * there, and without it Z3 Act 1's median bot clear (146.6 s) falls under
 * Z2 Act 2's (157.2 s), which tests/qa/playtest.test.ts's difficulty curve
 * forbids. Each entry must still happen, so it is taken out once fixed.
 */
const KNOWN: Record<string, number[]> = { 'Z3 Act 1': [22336] };

registerAll();
registerZone4Types();

afterAll(() => {
  resetRun();
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
});

describe('an idle player after a respawn', () => {
  for (const act of zoneActs().filter((a) => a.zone !== 'test_zone')) {
    it(`${act.label}: is never touched in ${IDLE_TICKS / 60} s at PlayerStart or any checkpoint`, async () => {
      SceneRouter.zoneId = act.zone;
      SceneRouter.stage = act.stage;
      const first = (await buildLevel(loadLevelData(act.file))) as LevelRoot;
      const stops = first.findChildren<Checkpoint>((n) => n instanceof Checkpoint).map((c) => c.position);
      first.free();
      const problems: string[] = [];
      const known: number[] = [];
      for (const at of [null, ...stops.sort((a, b) => a.x - b.x)]) {
        resetRun();
        releaseAll();
        GameState.checkpointPosition = at ? new Vec2(at.x, at.y) : null;
        const root = (await buildLevel(loadLevelData(act.file))) as LevelRoot;
        root.useSceneRouter = false;
        tree.changeSceneNow(() => root);
        step(2);
        const player = root.player!;
        const spawn = player.globalPosition;
        for (let i = 0; i < IDLE_TICKS; i++) {
          step(1);
          if (player.state === 'hurt' || player.state === 'dead') {
            const where = player.globalPosition;
            const near = root
              .findChildren<Enemy>((n) => n instanceof Enemy && n.alive)
              .filter((e) => e.globalPosition.sub(where).length() < 64)
              .map((e) => `${e.name}@(${e.globalPosition.x.toFixed(0)},${e.globalPosition.y.toFixed(0)})`);
            if (at && KNOWN[act.label]?.includes(at.x)) {
              known.push(at.x);
              break;
            }
            problems.push(`${at ? `checkpoint at (${at.x}, ${at.y})` : 'PlayerStart'} (${spawn.x.toFixed(0)}, ${spawn.y.toFixed(0)}): ${player.state} after ${(i / 60).toFixed(1)} s; enemies near: ${near.join(' ') || 'none'}`);
            break;
          }
        }
      }
      expect(problems).toEqual([]);
      expect(known, 'a known case no longer happens: take it out of KNOWN').toEqual(KNOWN[act.label] ?? []);
    }, 120_000);
  }
});
