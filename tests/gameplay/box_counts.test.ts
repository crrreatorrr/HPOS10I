// Every act gets item boxes (a few per act), placed by the rules in content.ts.
import { describe, expect, it } from 'vitest';
import { buildLevel, type LevelData } from '../../src/levels/common/level_loader';
import { SceneRouter } from '../../src/core/scene_router';
import { LevelHooks, LevelRoot } from '../../src/levels/common/level_root';
import { boxContentsFor, placeItemBoxes, registerNewContent } from '../../src/levels/content';
import { ItemBox } from '../../src/levels/objects/item_box';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerCoreTypes } from '../../src/levels/scenes';
import { tree } from '../../src/runtime/tree';

registerCoreTypes();
registerObjects();
registerEnemies();
registerNewContent();

const ACTS = import.meta.glob(['../../src/levels/data/z*/*.json', '../../src/levels/data/test_zone/*.json'], { import: 'default' }) as Record<
  string,
  () => Promise<LevelData>
>;

describe('item box counts', () => {
  for (const [path, load] of Object.entries(ACTS)) {
    it(`${path.split('/data/')[1]} gets at least 2 boxes`, async () => {
      const saved = LevelHooks.afterReady.slice();
      LevelHooks.afterReady.length = 0;
      const root = (await buildLevel(await load())) as LevelRoot;
      root.useSceneRouter = false;
      tree.changeSceneNow(() => root);
      LevelHooks.afterReady.push(...saved);
      tree.physicsStep();
      const n = placeItemBoxes(root);
      console.log(`${path.split('/data/')[1]}: ${n} boxes`);
      expect(n).toBeGreaterThanOrEqual(2);
    }, 60000);
  }
});

describe('item box contents by zone', () => {
  const count = (zone: string, what: string): number => boxContentsFor(zone).filter((c) => c === what).length;

  it('shields are 3 spots in 7, and 2 in 7 in Zone 3', () => {
    for (const zone of ['test_zone', 'z1_retro_rush_hills', 'z2_wizard_academy', 'z4_neon_rush_remix']) {
      expect(boxContentsFor(zone).length).toBe(7);
      expect(count(zone, 'shield'), zone).toBe(3);
    }
    expect(boxContentsFor('z3_capital_mansion').length).toBe(7);
    expect(count('z3_capital_mansion', 'shield')).toBe(2);
  });

  it('Zone 4 has no speed shoes; every zone keeps an extra life and an invincibility', () => {
    expect(count('z4_neon_rush_remix', 'speed_shoes')).toBe(0);
    expect(count('z3_capital_mansion', 'speed_shoes')).toBe(2);
    for (const zone of ['z1_retro_rush_hills', 'z2_wizard_academy', 'z3_capital_mansion', 'z4_neon_rush_remix']) {
      expect(count(zone, 'life'), zone).toBe(1);
      expect(count(zone, 'invincibility'), zone).toBe(1);
    }
  });
});

describe('Zone 3 Act 1 (AUT-1)', () => {
  async function contentsOf(stage: number): Promise<string[]> {
    const saved = LevelHooks.afterReady.slice();
    LevelHooks.afterReady.length = 0;
    const load = Object.entries(ACTS).find(([p]) => p.endsWith(`z3_capital_mansion/act${stage}.json`))![1];
    const root = (await buildLevel(await load())) as LevelRoot;
    root.useSceneRouter = false;
    tree.changeSceneNow(() => root);
    LevelHooks.afterReady.push(...saved);
    tree.physicsStep();
    SceneRouter.zoneId = 'z3_capital_mansion';
    SceneRouter.stage = stage;
    try {
      placeItemBoxes(root);
    } finally {
      SceneRouter.zoneId = '';
      SceneRouter.stage = 1;
    }
    return root.findChildren<ItemBox>((n) => n instanceof ItemBox).map((b) => b.content);
  }

  it('its opening boxes hold no speed shoes and no invincibility; the later ones and Act 2 are as before', async () => {
    expect(await contentsOf(1)).toEqual(['shield', 'shield', 'life', 'shield', 'speed_shoes', 'shield', 'invincibility', 'speed_shoes', 'life', 'shield', 'speed_shoes']);
    expect((await contentsOf(2)).slice(0, 5)).toEqual(['shield', 'speed_shoes', 'shield', 'invincibility', 'speed_shoes']);
  }, 60_000);
});

describe('item box placement in a minified build', () => {
  // The production bundle renames every class (constructor.name becomes "a", "bt"...), so the
  // placement rules must not read class names: a box would land beside springs, spikes and
  // checkpoints that the unminified build (the tests, the bots, the level lint) keeps clear of.
  async function boxesOf(load: () => Promise<LevelData>, mangle: boolean): Promise<string[]> {
    const saved = LevelHooks.afterReady.slice();
    LevelHooks.afterReady.length = 0;
    const root = (await buildLevel(await load())) as LevelRoot;
    root.useSceneRouter = false;
    tree.changeSceneNow(() => root);
    LevelHooks.afterReady.push(...saved);
    tree.physicsStep();
    const renamed = new Map<object, string>();
    if (mangle) {
      let i = 0;
      for (const n of root.findChildren()) {
        const ctor = n.constructor;
        if (renamed.has(ctor)) continue;
        renamed.set(ctor, ctor.name);
        Object.defineProperty(ctor, 'name', { value: `m${i++}`, configurable: true });
      }
    }
    try {
      placeItemBoxes(root);
    } finally {
      for (const [ctor, name] of renamed) Object.defineProperty(ctor, 'name', { value: name, configurable: true });
    }
    return root
      .findChildren<ItemBox>((n) => n instanceof ItemBox)
      .map((b) => `${Math.round(b.globalPosition.x)},${Math.round(b.globalPosition.y)}:${b.content}`);
  }

  for (const [path, load] of Object.entries(ACTS)) {
    it(`${path.split('/data/')[1]}: the same boxes whatever the classes are called`, async () => {
      const plain = await boxesOf(load, false);
      const mangled = await boxesOf(load, true);
      expect(mangled).toEqual(plain);
    }, 60000);
  }
});
