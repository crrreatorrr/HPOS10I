// What the player is told when the hub or the browser's storage lets them down:
// saving is off (HUB-1), Tickets that were never sent (HUB-2), a visit that did not connect
// (HUB-3), a damaged saved session (HUB-10), and the exit question after a clear (HUB-6).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHubSdk, memoryKeyValue, type HubSdk } from '@hub-sdk';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import { browserStore, memoryStore, SAVE_KEYS, Storage, type KeyValue } from '../../src/hub/storage';
import { LevelRoot } from '../../src/levels/common/level_root';
import { CLEARED_NOTES, EXIT_CONFIRM_NOTE, PauseMenu } from '../../src/ui/pause/pause_menu';
import { bankedLineFor, STORAGE_FAILED_LINE } from '../../src/ui/tally/score_tally';

const ZONE_A = 'z1_retro_rush_hills';
const OLD = { v: 3, cleared: [`${ZONE_A}:1`, `${ZONE_A}:2`], best_times: { [`${ZONE_A}:1`]: 50 }, best_ranks: {}, emeralds: [], unlock_all: false };

/** A localStorage at its quota: everything in it can be read, no write succeeds until freed. */
function fullStore(items: Record<string, unknown>) {
  const inner = memoryStore();
  for (const [k, v] of Object.entries(items)) inner.setItem(k, JSON.stringify(v));
  const store = {
    full: true,
    getItem: (k: string) => inner.getItem(k),
    setItem: (k: string, v: string) => {
      if (store.full) throw new DOMException('quota', 'QuotaExceededError');
      inner.setItem(k, v);
    },
    removeItem: (k: string) => inner.removeItem(k),
  };
  return store satisfies KeyValue;
}

function clear(act: number, tickets = 0): void {
  SceneRouter.zoneId = ZONE_A;
  SceneRouter.stage = act;
  SceneRouter.freeScene = '';
  GameState.startLevel(ZONE_A, act);
  GameState.addTickets(tickets);
  GameState.attemptTime = 60;
  GameState.completeLevel();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function sdkWith(over: Record<string, unknown> = {}, session = true): HubSdk {
  return {
    init: async () => ({ playerId: 'p', ranked: false, relics: [], effects: {}, ticketsCapLeft: 20 }),
    getSession: () => (session ? { token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 } : null),
    getTicketBalance: async () => ({ balance: 0 }),
    earnTickets: async (n: number) => ({ balance: n, capped: false }),
    reportEvent: async () => ({}),
    submitScore: async () => ({ accepted: true }),
    exit: () => undefined,
    ...over,
  } as unknown as HubSdk;
}

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  HubClient.shutdown();
});

describe('browser storage is full (HUB-1)', () => {
  it('a full localStorage is still the store the save is read from; a blocked one is not', () => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
      const full = fullStore({ [SAVE_KEYS.progress]: OLD });
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: full });
      expect(browserStore()).toBe(full);
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
      expect(browserStore()).toBeNull();
    } finally {
      if (had) Object.defineProperty(globalThis, 'localStorage', had);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('shows the old save, says saving is off, never overwrites it, and keeps this visit\'s clear once there is room', async () => {
    const store = fullStore({ [SAVE_KEYS.progress]: OLD });
    Storage.use(store);
    await HubClient.init({ sdk: null, hubUrl: '/hub/', visitStarting: false });
    expect([...HubClient.save.cleared]).toEqual(OLD.cleared);
    expect(HubClient.hubNotice().text).toBe('NOT SAVING');
    clear(3);
    expect(HubClient.isCleared(ZONE_A, 3)).toBe(true);
    expect(JSON.parse(store.getItem(SAVE_KEYS.progress)!)).toEqual(OLD);
    expect(HubClient.hubNotice().text).toBe('NOT SAVING');
    store.full = false;
    clear(1);
    expect(HubClient.hubNotice().text).toBe('');
    expect(JSON.parse(store.getItem(SAVE_KEYS.progress)!).cleared).toEqual([...OLD.cleared, `${ZONE_A}:3`]);
  });

  it('an account whose cloud save works loses nothing and is not alarmed; without the cloud it is told', async () => {
    let up = true;
    let saved: unknown = null;
    const cloud = {
      loadSave: async () => {
        if (!up) throw new TypeError('Failed to fetch');
        return { data: saved, updatedAt: 1 };
      },
      writeSave: async (d: object) => ({ data: (saved = d), updatedAt: 2 }),
    };
    Storage.use(fullStore({}));
    await HubClient.init({ sdk: sdkWith(cloud), hubUrl: '/hub/', visitStarting: true });
    await settle();
    clear(1);
    await HubClient.save.flush();
    expect((saved as { cleared: string[] }).cleared).toEqual([`${ZONE_A}:1`]);
    expect(HubClient.hubNotice().text).toBe('');
    up = false;
    clear(2);
    await HubClient.save.flush();
    expect(HubClient.hubNotice().text).toBe('NOT SAVING');
    expect(HubClient.hubNotice().detail).not.toMatch(/kept on this device/);
  });
});

describe('the browser refuses its database (HUB-2)', () => {
  const refusals: [string, () => unknown][] = [
    ['throws on the bare global', () => { throw new DOMException('denied', 'SecurityError'); }],
    ['refuses to open', () => ({ open: () => { throw new DOMException('denied', 'SecurityError'); } })],
  ];
  it.each(refusals)('%s: the vendored SDK still sends the earn, once, under its own key', async (_name, get) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get });
    const session = memoryKeyValue();
    session.setItem('hub:hpos10i:session', JSON.stringify({ token: 't', sid: 's', game: 'hpos10i', playerId: 'p', ranked: false, relics: [], exp: Date.now() + 3_600_000 }));
    const earns: { key?: string; amount: number }[] = [];
    const client = {
      rpc: async (id: string, body: { key?: string; amount: number }) => {
        if (id === 'tickets.earn') earns.push(body);
        return { ok: true, balance: 4 };
      },
    };
    try {
      const sdk = createHubSdk({ client: client as never, session, local: memoryKeyValue(), readHash: () => '', writeHash: () => undefined, assign: () => undefined });
      await sdk.init('hpos10i');
      await sdk.earnTickets(4, 'level_end', '01900000-0000-7000-8000-000000000001');
      expect(earns).toHaveLength(1);
      expect(earns[0]).toMatchObject({ amount: 4 });
    } finally {
      warn.mockRestore();
      if (had) Object.defineProperty(globalThis, 'indexedDB', had);
      else delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });

  for (const [name, err] of [
    ['blocked', new DOMException('denied', 'SecurityError')],
    ['full', new DOMException('quota', 'QuotaExceededError')],
    ['failed', new Error('indexedDB open failed')],
  ] as const) {
    it(`${name}: the tally does not promise the next visit, and the earn is kept to be tried again`, async () => {
      await HubClient.init({ sdk: sdkWith({ earnTickets: () => Promise.reject(err) }), hubUrl: '/hub/', visitStarting: true });
      clear(2, 4);
      await settle();
      expect(bankedLineFor(4, HubClient.lastBanked)).toBe(STORAGE_FAILED_LINE);
      expect(STORAGE_FAILED_LINE).not.toMatch(/next visit/);
      expect(HubClient.save.unackedEarns('p')).toHaveLength(1);
    });
  }

  it('an ordinary outage still waits for the next visit', async () => {
    await HubClient.init({ sdk: sdkWith({ earnTickets: () => Promise.reject(new TypeError('Failed to fetch')) }), hubUrl: '/hub/', visitStarting: true });
    clear(2, 4);
    await settle();
    expect(bankedLineFor(4, HubClient.lastBanked)).toBe('+4 Tickets wait for next visit');
  });
});

describe('a visit that did not connect (HUB-3, HUB-10)', () => {
  it('says so when the launch failed or answered without a session', async () => {
    const refused = sdkWith({ init: async () => Promise.reject(Object.assign(new Error('used'), { code: 'auth_failed', status: 401 })) }, false);
    for (const sdk of [refused, sdkWith({}, false)]) {
      HubClient.shutdown();
      await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: true });
      expect(HubClient.hubNotice().text).toBe('NOT CONNECTED');
      expect(HubClient.hubNotice().detail).toMatch(/Re-enter from the hub/);
    }
    // The next page load that connects shows nothing.
    await HubClient.init({ sdk: sdkWith(), hubUrl: '/hub/', visitStarting: true });
    expect(HubClient.hubNotice().text).toBe('');
  });

  it('standalone play shows nothing new, connected or not', async () => {
    for (const sdk of [null, sdkWith({}, false), sdkWith({ init: async () => Promise.reject(new Error('down')) }, false)]) {
      HubClient.shutdown();
      await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: false });
      expect(HubClient.hubNotice()).toEqual({ text: '', detail: '' });
    }
  });

  it('a damaged session left in the tab is not a live visit', async () => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => '{"game":"hpos10i"}' } });
    try {
      await HubClient.init({ sdk: sdkWith({}, false), hubUrl: '/hub/', visitStarting: true });
      expect(HubClient.inSession).toBe(false);
      expect(HubClient.playerId).toBeNull();
      expect(HubClient.save.owner().kind).toBe('device');
      expect(HubClient.ticketText()).toBe('--');
    } finally {
      if (had) Object.defineProperty(globalThis, 'sessionStorage', had);
      else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    }
  });
});

describe('EXIT TO HUB? after a clear (HUB-6)', () => {
  it('says what became of the Tickets instead of that they are lost', async () => {
    let earn: { resolve: (v: unknown) => void; reject: (e: unknown) => void } | null = null;
    const sdk = sdkWith({ earnTickets: () => new Promise((resolve, reject) => (earn = { resolve, reject })) });
    await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: true });
    const menu = new PauseMenu();
    let phase = 'playing';
    vi.spyOn(LevelRoot, 'find').mockImplementation(() => ({ phase: () => phase }) as unknown as LevelRoot);
    const after = async (answer: (e: NonNullable<typeof earn>) => void): Promise<string> => {
      clear(2, 5);
      answer(earn!);
      await settle();
      return menu.confirmNote();
    };
    const fail = (code: string) => (e: NonNullable<typeof earn>) => e.reject(Object.assign(new Error(code), { code }));
    expect(menu.confirmNote()).toBe(EXIT_CONFIRM_NOTE);
    phase = 'finishing';
    expect(await after(() => undefined)).toBe(CLEARED_NOTES.sending);
    expect(await after((e) => e.resolve({ balance: 5 }))).toBe(CLEARED_NOTES.banked);
    expect(await after((e) => e.reject(new TypeError('Failed to fetch')))).toBe(CLEARED_NOTES.waiting);
    expect(await after(fail('session_closed'))).toBe(CLEARED_NOTES.waiting);
    expect(await after(fail('daily_cap'))).toBe(CLEARED_NOTES.limit);
    expect(await after(fail('idempotency_mismatch'))).toBe(CLEARED_NOTES.refused);
    expect(await after((e) => e.reject(new DOMException('denied', 'SecurityError')))).toBe(CLEARED_NOTES.unsure);
    // A clear with no Tickets, after one that banked some: not the earlier clear's answer.
    clear(1, 0);
    expect(menu.confirmNote()).toBe(CLEARED_NOTES.none);
    phase = 'playing';
    GameState.startLevel(ZONE_A, 2);
    expect(menu.confirmNote()).toBe(EXIT_CONFIRM_NOTE);
    menu.free();
  });
});
