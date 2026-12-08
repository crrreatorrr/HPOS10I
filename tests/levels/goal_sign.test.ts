// The goal sign's trigger (HPOS-005, HPOS-010 c): a 32 x 480 column above the
// sign, so running past it at any speed or flying high over it clears the act,
// but only from the sign's own floor. A floor that runs over the sign inside
// the column (Zone 3 Act 2's upper floors over its bunker exit) does not count:
// Sproto on it is on another route, and the sign may be off-screen below him.

import { describe, expect, it } from 'vitest';
import { Layers } from '../../src/core/layers';
import { registerZone4Types } from '../../src/levels/z4/register';
import { Enemy } from '../../src/levels/enemies/enemy_base';
import { LevelRoot } from '../../src/levels/common/level_root';
import { GoalSign } from '../../src/levels/objects/goal_sign';
import { tree } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { zoneActs } from '../../tools/qa/level_lint';
import { addRect, press, releaseAll, step } from '../helpers/world';
import { FEET, loadAct, miniLevel, place, resetRun, waitFor } from './level_world';

registerZone4Types();

const FLOOR_MASK = Layers.TERRAIN_SOLID | Layers.TERRAIN_PATH_A | Layers.TERRAIN_PATH_B | Layers.TERRAIN_TOP_ONLY;
/** How far up the trigger reaches (GoalSign's TRIGGER height). */
const REACH = 480;

/** A mini level with the goal at x 1000 on the floor (y 0) and, optionally, a solid deck over it. */
function level(deckY: number | null): LevelRoot {
  resetRun();
  return miniLevel(new Vec2(64, -FEET), 0, 2000, (root) => {
    const goal = place(root, new GoalSign(), new Vec2(1000, 0));
    goal.addToGroup('goal_sign');
    if (deckY !== null) addRect(root.getNode('Terrain'), new Rect2(600, deckY, 800, 16));
  });
}

/** Sproto running right from `from` (feet on a floor, or in the air); true once the act completes. */
function runsToGoal(root: LevelRoot, from: Vec2, frames = 180): boolean {
  root.player!.respawnAt(from);
  step(2);
  press('move_right');
  const done = waitFor(() => root.isFinishing(), frames) >= 0;
  releaseAll();
  return done;
}

describe('the goal sign', () => {
  it('a run past it along its own floor clears the act', () => {
    const root = level(-200);
    expect(runsToGoal(root, new Vec2(900, -FEET))).toBe(true);
  });

  it('a run along a deck over it does not', () => {
    const root = level(-200);
    expect(runsToGoal(root, new Vec2(700, -200 - FEET))).toBe(false);
    expect(root.player!.globalPosition.x).toBeGreaterThan(1100);
  });

  it('flying high over it with nothing in between still clears the act', () => {
    const root = level(null);
    const p = root.player!;
    p.respawnAt(new Vec2(960, -400));
    p.velocity = new Vec2(8, -2);
    expect(waitFor(() => root.isFinishing(), 30)).toBeGreaterThanOrEqual(0);
  });
});

/** Every floor surface in the column at x from `top` down to `bottom`. */
function floorsAt(x: number, top: number, bottom: number): number[] {
  const out: number[] = [];
  let from = top;
  for (let guard = 0; guard < 40 && from < bottom; guard++) {
    const hit = tree.physics.intersectRay(new Vec2(x, from), new Vec2(x, bottom), FLOOR_MASK);
    if (!hit) break;
    out.push(hit.position.y);
    from = hit.position.y + 1;
  }
  return out;
}

describe('every act', () => {
  for (const act of zoneActs()) {
    it(`${act.label}: the goal is cleared only from its own floor`, async () => {
      const root = await loadAct(act.file);
      for (const e of root.findChildren<Enemy>((n) => n instanceof Enemy)) e.queueFree();
      step(1);
      const goal = root.findChildren<GoalSign>((n) => n instanceof GoalSign)[0]!;
      const g = goal.globalPosition;
      const above = floorsAt(g.x, g.y - REACH - FEET, g.y - 4).filter((y) => y > g.y - REACH);
      for (const y of above) {
        // Standing on the floor above the sign, right inside its column.
        root.player!.respawnAt(new Vec2(g.x, y - FEET));
        step(6);
        expect(root.isFinishing(), `${act.label}: standing on the floor at y ${y} over the goal (${g.x}, ${g.y})`).toBe(false);
      }
      root.player!.respawnAt(new Vec2(g.x, g.y - FEET));
      expect(waitFor(() => root.isFinishing(), 10), `${act.label}: on the goal's own floor`).toBeGreaterThanOrEqual(0);
      releaseAll();
    });
  }
});
