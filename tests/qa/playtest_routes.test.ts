// The longest stretch without a checkpoint along the way each bot really goes
// (BAL-3). The level lint measures gaps along x from post to post; a post that
// a high route passes over unlit doubles the gap for whoever took that route.
// Every bot variant plays every act that has a level file, item boxes on (the
// default) and off, and each post must light in turn (docs/LEVELS.md: at most
// 16 screens). Zone 4's route pilot must light every post
// too (tests/levels/z4.test.ts).

import { describe, expect, it } from 'vitest';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { registerNewContent } from '../../src/levels/content';
import { Checkpoint } from '../../src/levels/objects/checkpoint';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerCoreTypes } from '../../src/levels/scenes';
import type { Player } from '../../src/player/player';
import { loadLevelData } from '../../tools/qa/level_lint';
import { playAct } from '../../tools/qa/playtest_bot';
import { botActs, log, VARIANTS } from './bot_runs';

registerCoreTypes();
registerObjects();
registerEnemies();
registerNewContent();

const SCREEN = 424;
const MAX_GAP = 16;

/** Follows a run: where he was when each post lit, and the longest stretch of x between two of them. */
class GapWatch {
  gap = 0;
  readonly lit: number[] = [];
  readonly posts: number[] = [];
  private from: number | null = null;
  private far = 0;

  tick(root: LevelRoot, player: Player): void {
    const posts = root.findChildren<Checkpoint>((n) => n instanceof Checkpoint);
    if (this.from === null) {
      this.from = player.globalPosition.x;
      this.posts.push(...posts.map((p) => p.globalPosition.x).sort((a, b) => a - b));
    }
    this.far = player.globalPosition.x;
    for (const p of posts) {
      const x = p.globalPosition.x;
      if (!p.isActive() || this.lit.includes(x)) continue;
      this.lit.push(x);
      this.close(x);
    }
  }

  /** Ends the stretch at `x` (a post, or the goal). */
  close(x = this.far): void {
    this.gap = Math.max(this.gap, Math.abs(x - this.from!) / SCREEN);
    this.from = x;
  }
}

describe('checkpoints along the bots own routes', () => {
  for (const act of botActs().filter((a) => a.zone !== 'test_zone')) {
    it(`${act.label}: at most ${MAX_GAP} screens between posts on every route, lit in order`, async () => {
      const problems: string[] = [];
      let finished = 0;
      for (const itemBoxes of [true, false]) {
        for (const [policy, jumpEvery] of VARIANTS) {
          const w = new GapWatch();
          const run = await playAct({ data: loadLevelData(act.file), zone: act.zone, stage: act.stage, policy, jumpEvery, itemBoxes, onTick: (_f, root, p) => root && p && w.tick(root, p) });
          if (run.completed) {
            finished++;
            w.close();
          }
          const label = `${policy} j${jumpEvery}, boxes ${itemBoxes ? 'on' : 'off'}`;
          const missed = w.posts.filter((x) => x < Math.max(...w.lit, 0) && !w.lit.includes(x));
          log(`  ${act.label} ${label}: longest gap ${w.gap.toFixed(1)} screens, lit ${w.lit.length}/${w.posts.length}${missed.length ? `, passed unlit: ${missed.join(', ')}` : ''}`);
          if (w.gap > MAX_GAP) problems.push(`${label}: ${w.gap.toFixed(1)} screens without a checkpoint (passed unlit: ${missed.join(', ') || 'none'})`);
          if (w.lit.some((x, i) => i > 0 && x < w.lit[i - 1]!)) problems.push(`${label}: lit out of order (${w.lit.join(', ')})`);
        }
      }
      expect(finished, 'finished runs').toBeGreaterThan(0);
      expect(problems).toEqual([]);
    }, 900_000);
  }
});
