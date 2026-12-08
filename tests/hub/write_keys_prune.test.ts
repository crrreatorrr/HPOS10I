// write_keys.json stays bounded: each act clear mints a level_complete event key and, in a hub
// session, an earn record; old event keys and old acked earns are pruned, pending earns never.

import { beforeEach, describe, expect, it } from 'vitest';
import { ACKED_EARNS_KEPT, HubSave, mergeKeys, RELIC_KEYS_KEPT } from '../../src/hub/hub_save';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';

const ZONE = 'z1_retro_rush_hills';
const raw = () => Storage.store.getItem(SAVE_KEYS.writeKeys) ?? '';
const keysOnDisk = () => Storage.readJson(SAVE_KEYS.writeKeys) as Record<string, Record<string, unknown>>;

/** One act clear in a hub session, the way HubClient does it: event key, earn, ack. */
function clear(save: HubSave, i: number, ack = true): { runId: string; eventId: string; eventKey: string } {
  save.beginAttempt(ZONE, 1);
  const runId = save.currentRunId();
  const eventId = `${ZONE}:1:${runId}:${60_000 + i}`;
  const eventKey = save.keyFor('relic', eventId);
  expect(save.commitEarn(runId, 20, 'player')).toBe(true);
  if (ack) save.ackEarn(runId);
  return { runId, eventId, eventKey };
}

beforeEach(() => {
  Storage.use(memoryStore());
});

describe('write_keys pruning', () => {
  it('does not grow without bound over many clears', () => {
    const save = new HubSave();
    save.loadAll();
    for (let i = 0; i < 10; i++) clear(save, i);
    const after10 = raw().length;
    for (let i = 10; i < 200; i++) clear(save, i);
    const after200 = raw().length;
    expect(Object.keys(keysOnDisk().relic ?? {}).length).toBeLessThanOrEqual(RELIC_KEYS_KEPT);
    expect(Object.keys(keysOnDisk().earn_by_run ?? {}).length).toBeLessThanOrEqual(ACKED_EARNS_KEPT);
    // Bounded: at most the size the kept entries take, not 20x the size after 10 clears.
    expect(after200).toBeLessThan(after10 * 4);
  });

  it('keeps the newest event keys: a retry of a recent clear reuses its key', () => {
    const save = new HubSave();
    save.loadAll();
    const clears = Array.from({ length: RELIC_KEYS_KEPT + 30 }, (_, i) => clear(save, i));
    const last = clears[clears.length - 1]!;
    expect(save.keyFor('relic', last.eventId)).toBe(last.eventKey);
    const reloaded = new HubSave();
    reloaded.loadAll();
    expect(reloaded.keyFor('relic', last.eventId)).toBe(last.eventKey);
    // The oldest one is gone.
    expect(keysOnDisk().relic?.[clears[0]!.eventId]).toBeUndefined();
  });

  it('never prunes a pending (unacked) earn, however old', () => {
    const save = new HubSave();
    save.loadAll();
    const pending = clear(save, 0, false);
    for (let i = 1; i < ACKED_EARNS_KEPT + 50; i++) clear(save, i);
    const reloaded = new HubSave();
    reloaded.loadAll();
    expect(reloaded.unackedEarns('player').map((e) => e.runId)).toEqual([pending.runId]);
    expect(reloaded.earnRecord(pending.runId)).toEqual({ amount: 20, acked: false, owner: 'player' });
  });

  it('a second tab writing its stale copy does not bring the pruned keys back for good', () => {
    const a = new HubSave();
    a.loadAll();
    const b = new HubSave();
    b.loadAll();
    for (let i = 0; i < 100; i++) clear(a, i);
    // Tab B loaded before all of that and now clears once.
    clear(b, 1000);
    expect(Object.keys(keysOnDisk().relic ?? {}).length).toBeLessThanOrEqual(RELIC_KEYS_KEPT);
    expect(Object.keys(keysOnDisk().earn_by_run ?? {}).length).toBeLessThanOrEqual(ACKED_EARNS_KEPT);
  });

  it('mergeKeys itself is unchanged: the union, acks sticking', () => {
    const merged = mergeKeys(
      { relic: { a: '1' }, earn_by_run: { r1: { amount: 5, acked: true } } },
      { relic: { b: '2' }, earn_by_run: { r1: { amount: 5, acked: false }, r2: { amount: 3, acked: false } } },
    );
    expect(merged.relic).toEqual({ a: '1', b: '2' });
    expect(merged.earn_by_run).toEqual({ r1: { amount: 5, acked: true }, r2: { amount: 3, acked: false } });
  });
});
