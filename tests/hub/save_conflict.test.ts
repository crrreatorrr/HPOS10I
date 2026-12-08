// HPOS-ON-003: Exit to Hub after a slow cloud read must not write over another device's newer
// cloud save. The exit waits EXIT_FLUSH_MS for the flush, then sends the unsynced copy as a
// keepalive save. Up to SDK 0.12.0 that save carried no version, so the hub replaced the cloud
// save with this stale device's copy (QA run S2: device Y's Zone 1 Act 1 clear was lost). From
// SDK 0.13.0 it names the version this copy last synced with and the hub refuses it with
// `save_conflict`; the copy stays unsynced here, the player is told (HubClient.hubNotice), and
// this device's next visit merges both.
//
// The cloud here is a stand-in for the hub server's save.get / save.put (0.13.0): every stored
// save has a version, and a put that names another version is refused with the current copy.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubSdkError, type HubSdk, type SaveResult } from '@hub-sdk';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import { createHposProgress, type Progress } from '../../src/hub/progress';
import { memoryStore, Storage } from '../../src/hub/storage';
import { tree } from '../../src/runtime/tree';

const ZONE = 'z1_retro_rush_hills';
const PLAYER = 'player-1';
const g = globalThis as unknown as { window?: unknown };

type Json = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** One account's cloud save on a hub with compare-and-set saves. */
function casCloud() {
  let stored: { data: Json; updatedAt: number; version: string } | null = null;
  let n = 0;
  let gate: Promise<void> | null = null;
  const puts: { data: Json; opts: { keepalive?: boolean; ifVersion?: string } | undefined; refused: boolean }[] = [];
  const current = (): SaveResult => (stored ? clone(stored) : { data: null, updatedAt: 0 });
  return {
    puts,
    data: () => (stored ? clone(stored.data) : null),
    /** save.get answers only once `until` settles: a slow read. */
    slowReads(until: Promise<void>) {
      gate = until;
    },
    fastReads() {
      gate = null;
    },
    loadSave: async (): Promise<SaveResult> => {
      const wait = gate;
      if (wait) await wait;
      return current();
    },
    writeSave: async (data: Json, opts?: { keepalive?: boolean; ifVersion?: string }): Promise<SaveResult> => {
      const stale = typeof opts?.ifVersion === 'string' && opts.ifVersion !== (stored?.version ?? '');
      puts.push({ data: clone(data), opts: opts ? { ...opts } : undefined, refused: stale });
      if (stale) {
        const now = current();
        throw new HubSdkError('save_conflict', 'The cloud save changed since it was read', undefined, undefined, undefined, undefined, {
          data: now.data,
          updatedAt: now.updatedAt,
          version: stored?.version ?? '',
        });
      }
      n += 1;
      stored = { data: clone(data), updatedAt: n, version: `v${n}` };
      return current();
    },
  };
}

type Cloud = ReturnType<typeof casCloud>;

/** The game's SDK on device X: a live session for PLAYER whose saves go to `cloud`. */
function sdkFor(cloud: Cloud, exit = vi.fn()): HubSdk {
  return {
    init: async () => ({ playerId: PLAYER }),
    getSession: () => ({ token: 't', playerId: PLAYER, game: GAME_ID, ranked: false, expiresAt: Date.now() + 3_600_000 }),
    getTicketBalance: async () => ({ balance: 0 }),
    loadSave: () => cloud.loadSave(),
    writeSave: (data: Json, opts?: { keepalive?: boolean; ifVersion?: string }) => cloud.writeSave(data, opts),
    exit,
  } as unknown as HubSdk;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
}

const cleared = (data: Json | null): string[] => ((data?.cleared as string[] | undefined) ?? []).slice().sort();

/** Device Y: its own browser storage, the same account, clears `act` and syncs it. */
async function deviceYClears(cloud: Cloud, act: number): Promise<void> {
  const y = createHposProgress(memoryStore(), () => {});
  await y.attach({ loadSave: () => cloud.loadSave(), writeSave: (d, o) => cloud.writeSave(d, o) }, PLAYER);
  y.update((p: Progress) => ({ ...p, cleared: [...p.cleared, `${ZONE}:${act}`], best_times: { ...p.best_times, [`${ZONE}:${act}`]: 61 } }));
  await y.flush();
}

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  g.window = { location: { assign: vi.fn() } };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  HubClient.shutdown();
  tree.suspended = false;
  delete g.window;
});

describe('Exit to Hub after a slow cloud read (HPOS-ON-003)', () => {
  /** X syncs at its visit start, Y saves a clear after that, X clears another act and exits on a slow read. */
  async function staleExit(cloud: Cloud): Promise<{ release: () => void }> {
    await HubClient.init({ sdk: sdkFor(cloud), hubUrl: '/hub/', visitStarting: false });
    await settle();
    expect(HubClient.save.owner()).toEqual({ kind: 'account', playerId: PLAYER });
    await deviceYClears(cloud, 1);
    expect(cleared(cloud.data())).toEqual([`${ZONE}:1`]);
    HubClient.save.recordClear(ZONE, 2, 70.5, 'B');
    let release: () => void = () => {};
    cloud.slowReads(new Promise<void>((r) => (release = r)));
    await HubClient.exitToHub();
    await settle();
    return { release };
  }

  it("does not write over another device's newer save", async () => {
    const cloud = casCloud();
    await staleExit(cloud);
    const keepalive = cloud.puts.filter((p) => p.opts?.keepalive === true);
    expect(keepalive).toHaveLength(1);
    // The page-exit save names the version X last synced with ('' : X saw no cloud save).
    expect(keepalive[0]!.opts?.ifVersion).toBe('');
    // Y's clear is still in the cloud: the stale save was refused, not stored.
    expect(cleared(cloud.data())).toEqual([`${ZONE}:1`]);
  });

  it('tells the player the save is not synced, keeps the clear here and merges it on the next visit', async () => {
    const cloud = casCloud();
    const { release } = await staleExit(cloud);
    expect(HubClient.save.cloudIssue()).toBe('conflict');
    expect(HubClient.hubNotice().text).toBe('SAVE NOT SYNCED');
    expect(HubClient.save.isCleared(ZONE, 2)).toBe(true);

    // The page is gone (its slow read never answers); the next visit on this device has a fast hub.
    cloud.fastReads();
    HubClient.shutdown();
    await HubClient.init({ sdk: sdkFor(cloud), hubUrl: '/hub/', visitStarting: false });
    await settle();
    release();
    await settle();
    expect(cleared(cloud.data())).toEqual([`${ZONE}:1`, `${ZONE}:2`]);
    expect(HubClient.save.isCleared(ZONE, 1)).toBe(true);
    expect(HubClient.save.sync()).toBe('synced');
    expect(HubClient.save.cloudIssue()).toBeNull();
    expect(HubClient.hubNotice().text).toBe('');
  });

  it('the slow push landing after the refused page-exit save merges both and clears the notice', async () => {
    const cloud = casCloud();
    const { release } = await staleExit(cloud);
    // The slow read answers while the page is still here: the push merges Y's save and writes.
    release();
    await settle();
    expect(cleared(cloud.data())).toEqual([`${ZONE}:1`, `${ZONE}:2`]);
    expect(HubClient.save.sync()).toBe('synced');
    expect(HubClient.save.cloudIssue()).toBeNull();
  });
});

describe('cloud save problems the player sees', () => {
  it('a session that ended mid-visit (SDK 0.13.0 session_closed) stops saving and shows VISIT ENDED', async () => {
    const cloud = casCloud();
    const sdk = sdkFor(cloud);
    await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: false });
    await settle();
    (sdk as unknown as { writeSave: () => Promise<never> }).writeSave = () =>
      Promise.reject(new HubSdkError('session_closed', 'The hub session has ended; re-enter from the hub to keep saving'));
    HubClient.save.recordClear(ZONE, 1, 64, 'A');
    await HubClient.save.flush();
    expect(HubClient.save.sync()).toBe('error');
    expect(HubClient.save.cloudIssue()).toBe('ended');
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
    // The clear is kept here.
    expect(HubClient.save.isCleared(ZONE, 1)).toBe(true);
  });

  it('an unreachable hub shows SAVE OFFLINE until a push lands', async () => {
    const cloud = casCloud();
    const sdk = sdkFor(cloud);
    await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: false });
    await settle();
    const real = cloud.loadSave;
    (sdk as unknown as { loadSave: () => Promise<SaveResult> }).loadSave = () => Promise.reject(new TypeError('Failed to fetch'));
    HubClient.save.recordClear(ZONE, 1, 64, 'A');
    await HubClient.save.flush();
    expect(HubClient.save.cloudIssue()).toBe('offline');
    expect(HubClient.hubNotice().text).toBe('SAVE OFFLINE');
    (sdk as unknown as { loadSave: () => Promise<SaveResult> }).loadSave = real;
    await HubClient.save.flush();
    expect(HubClient.save.sync()).toBe('synced');
    expect(HubClient.hubNotice().text).toBe('');
    expect(cleared(cloud.data())).toEqual([`${ZONE}:1`]);
  });
});
