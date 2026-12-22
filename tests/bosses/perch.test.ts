// Broccoli Head and the Executive wait at a perch above their wall between
// attacks (PLY-2): all of them must show there, under the HUD's rows on the
// left and the hub's buttons on the right. That is within a jump, so at the
// perch they are out of the fight: a jump into them neither hurts nor hits.

import { afterEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { BOSS_ARENAS } from '../../src/bosses/register';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { releaseAll, step } from '../helpers/world';
import { enterArena, floorPoint, landHit, openArena, safeX, type ArenaWorld } from './helpers';

/** The HUD's counters end this far under the top of the view (src/ui/hud/hud.ts: three rows). */
const HUD_BOTTOM = 38;

const CASES = [
  { scene: 'boss:broccoli_head', hits: 0, throws: ['cans'], wall: 30 },
  { scene: 'boss:the_executive', hits: 4, throws: ['storm', 'double'], wall: 28 },
] as const;

afterEach(() => {
  releaseAll();
  tree.timeScale = 1;
});

/** Tickets topped up, Sproto put back on the floor away from the boss after a fall. */
function keepSafe(w: ArenaWorld): void {
  if (GameState.tickets < 20) GameState.addTickets(20);
  if (w.player.globalPosition.y > w.arena.info.floorY + 4) w.player.respawnAt(floorPoint(w, safeX(w)));
}

describe.each(CASES)('the perch: $scene', ({ scene, hits, throws, wall }) => {
  it('shows all of him under the HUD on both walls, and a jump into him there does nothing', async () => {
    const w = await openArena(async () => BOSS_ARENAS[scene]());
    enterArena(w);
    for (let i = 0; i < hits; i++) expect(landHit(w), `hit ${i + 1}`).toBe(true);
    const { boss, player } = w;
    const { left, right, view } = w.arena.info;
    const sides = new Set<number>();
    let last = '';
    for (let i = 0; i < 60 * 120 && sides.size < 2; i++) {
      keepSafe(w);
      const t = boss.currentTelegraph();
      const id = t && t.left === t.frames ? t.plan.id : '';
      // He throws from the perch: look at him as the telegraph starts.
      if (id && id !== last && (throws as readonly string[]).includes(id)) {
        const side = boss.position.x < (left + right) / 2 ? -1 : 1;
        expect(Math.abs(boss.position.x - (side < 0 ? left : right)), `${id}: at his wall`).toBeCloseTo(wall, 0);
        const head = boss.weakRect()!;
        expect(head.y - view.y, `${id}: his head under the HUD`).toBeGreaterThanOrEqual(HUD_BOTTOM);
        for (const r of boss.bodyRects()) expect(r.bottom, `${id}: his feet over a standing Sproto`).toBeLessThan(w.arena.info.floorY - 38);
        const before = [boss.hitsTaken, w.hurts, boss.liveHazards().length];
        player.respawnAt(head.center);
        player.setBall(true);
        player.changeState('jump');
        player.velocity = new Vec2(0, 1);
        step(2);
        expect([boss.hitsTaken, w.hurts, boss.liveHazards().length], `${id}: touched at the perch`).toEqual(before);
        player.respawnAt(floorPoint(w, safeX(w)));
        sides.add(side);
      }
      last = t?.plan.id ?? '';
      step(1);
    }
    expect([...sides].sort(), 'both walls seen').toEqual([-1, 1]);
  }, 120_000);
});
