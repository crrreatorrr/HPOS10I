// A save from a newer build met by this one (HUB-5): what this build does not know goes through
// normalize, merge and write untouched, and the merge keeps its rules.

import { describe, expect, it } from 'vitest';
import type { ProgressCloud } from '@hub-sdk';
import { HubSave } from '../../src/hub/hub_save';
import { mergeProgress, normalizeProgress, type Progress } from '../../src/hub/progress';
import { memoryStore, Storage } from '../../src/hub/storage';

const A1 = 'z1_retro_rush_hills:1';
const A2 = 'z1_retro_rush_hills:2';
const NEWER = {
  v: 4,
  cleared: [A1, 'z5_future:1'],
  best_times: { [A1]: 40 },
  best_ranks: { [A1]: 'SS', [A2]: 'B' },
  emeralds: [],
  unlock_all: false,
  hats: ['gold', 'blue'],
  skins: { worn: 'gold', seen: { gold: true } },
  coins: 12,
};

describe('a newer build\'s save (HUB-5)', () => {
  it('keeps its version, extra fields and extra ranks through a visit, a clear and the write to the cloud', async () => {
    Storage.use(memoryStore());
    let saved: Record<string, unknown> = structuredClone(NEWER);
    let writes = 0;
    const cloud: ProgressCloud = {
      loadSave: async () => ({ data: saved, updatedAt: 1 }),
      writeSave: async (d) => {
        writes++;
        saved = JSON.parse(JSON.stringify(d)) as Record<string, unknown>;
        return { data: saved, updatedAt: 2 };
      },
    };
    const save = new HubSave();
    save.loadAll();
    await save.attach(cloud, 'p');
    expect(writes).toBe(0);
    save.recordClear('z1_retro_rush_hills', 1, 38, 'S');
    save.recordClear('z1_retro_rush_hills', 2, 70, 'A');
    await save.flush();
    expect(saved).toEqual({
      ...NEWER,
      cleared: [A1, A2, 'z5_future:1'],
      best_times: { [A1]: 38, [A2]: 70 },
      best_ranks: { [A1]: 'SS', [A2]: 'A' },
      hats: ['blue', 'gold'],
    });
    // Never shown: this build has no such rank.
    expect(save.bestRank('z1_retro_rush_hills', 1)).toBeNull();
    expect(save.bestRank('z1_retro_rush_hills', 2)).toBe('A');
  });

  it('extra parts of a save that is not newer are still junk', () => {
    const p = normalizeProgress({ ...NEWER, v: 3 });
    expect(Object.keys(p).sort()).toEqual(['best_ranks', 'best_times', 'cleared', 'emeralds', 'unlock_all', 'v']);
    expect(p.best_ranks).toEqual({ [A2]: 'B' });
    for (const v of ['4', 4.5, -4, 1e9, null]) expect(normalizeProgress({ ...NEWER, v }).v).toBe(3);
  });

  it('merges in any order, with old and newer copies mixed', () => {
    let seed = 11;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
    const leaf = (): unknown => [null, true, false, rand(9), 'abc'[rand(3)], ['x', 'y', 'z'].slice(rand(4)), [rand(3), rand(3)], [], [{ k: rand(3) }]][rand(9)];
    const random = (): Progress => {
      const raw: Record<string, unknown> = { v: 3 + rand(3), cleared: [], best_times: {}, best_ranks: {}, emeralds: [], unlock_all: false };
      if (rand(2)) raw.best_ranks = { [A1]: ['SS', 'SSS', 'S', 'D', 'P'][rand(5)] };
      if (rand(3)) raw.hats = leaf();
      if (rand(3)) raw.deep = rand(3) ? { a: leaf(), b: rand(2) ? leaf() : { c: leaf() } } : leaf();
      return normalizeProgress(raw);
    };
    for (let i = 0; i < 2000; i++) {
      const [a, b, c] = [random(), random(), random()];
      expect(mergeProgress(a, b)).toEqual(mergeProgress(b, a));
      expect(mergeProgress(mergeProgress(a, b), c)).toEqual(mergeProgress(a, mergeProgress(b, c)));
      expect(mergeProgress(a, a)).toEqual(a);
      expect(normalizeProgress(mergeProgress(a, b))).toEqual(mergeProgress(a, b));
      expect(normalizeProgress(JSON.parse(JSON.stringify(a)))).toEqual(a);
    }
  });

  it('survives hostile nesting and names', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 5000; i++) deep = [deep];
    const p = normalizeProgress({ ...NEWER, deep, ...(JSON.parse('{"__proto__":{"x":1}}') as object) });
    expect(p).toMatchObject({ hats: ['blue', 'gold'] });
    expect(({} as { x?: number }).x).toBeUndefined();
  });
});
