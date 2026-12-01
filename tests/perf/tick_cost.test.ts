// Cost of a physics tick in the heaviest acts (thousands of tickets, tens of
// thousands of tiles), with Sproto running. A budget guards against
// regressions; the measured numbers are printed.
//
// The run is split into batches and the budget applies to the fastest batch:
// another process taking the CPU (a loaded machine, parallel test files) only
// slows some batches, while a real regression slows every one of them.
import { describe, expect, it } from 'vitest';
import { buildLevel, type LevelData } from '../../src/levels/common/level_loader';
import { LevelRoot } from '../../src/levels/common/level_root';
import { registerNewContent } from '../../src/levels/content';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerCoreTypes } from '../../src/levels/scenes';
import { installPlayerVisuals } from '../../src/player/visuals_setup';
import { tree } from '../../src/runtime/tree';
import { press, release } from '../helpers/world';

registerCoreTypes();
registerObjects();
registerEnemies();
registerNewContent();
installPlayerVisuals();

/** 600 ticks in all, as before, in batches of 100. */
const BATCHES = 6;
const BATCH_TICKS = 100;

const ACTS = import.meta.glob('../../src/levels/data/z*/*.json', { import: 'default' }) as Record<string, () => Promise<LevelData>>;

describe('tick cost', () => {
  for (const [path, load] of Object.entries(ACTS)) {
    it(`${path.split('/data/')[1]} runs under 4 ms per tick (budget for slow CI machines)`, async () => {
      const t0 = performance.now();
      const root = (await buildLevel(await load())) as LevelRoot;
      root.useSceneRouter = false;
      tree.changeSceneNow(() => root);
      const built = performance.now() - t0;
      tree.physicsStep();
      press('move_right');
      const batches: number[] = [];
      for (let b = 0; b < BATCHES; b++) {
        const t1 = performance.now();
        for (let i = 0; i < BATCH_TICKS; i++) tree.physicsStep();
        batches.push((performance.now() - t1) / BATCH_TICKS);
      }
      const per = Math.min(...batches);
      const mean = batches.reduce((a, v) => a + v, 0) / batches.length;
      release('move_right');
      console.log(`${path.split('/data/')[1]}: build ${built.toFixed(0)} ms, ${per.toFixed(3)} ms/tick (fastest batch; mean ${mean.toFixed(3)})`);
      expect(per).toBeLessThan(4);
    }, 120000);
  }
});
