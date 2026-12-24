// What the player is told about an act clear's hub Tickets is what happened to them.
//
// HPOS-ON-004: with browser storage full, the earn's idempotency key could not be saved, so the
// earn was never sent and only the console said so. Now it goes under the attempt's run id kept
// in memory (nothing else can send that clear under another key) and the tally says when it was
// not credited.
// HPOS-ON-005: a superseded or offline session still showed "+N Tickets sent to the hub". The
// tally now says "sent" only for a credited earn and otherwise why not; a closed session shows
// VISIT ENDED in the hub chrome; back online, the page resends its unacked earn and a failed
// act-time post under the same keys instead of waiting for the next init.
//
// The SDK is a double whose calls stay open until the test answers them. A stand-in `window`
// is in place before the first init, so the client's `online` listener is registered.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk, HubSessionInfo } from '@hub-sdk';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { BOARD_ACT_TIME, GAME_ID, HubClient } from '../../src/hub/hub_client';
import { HubSave } from '../../src/hub/hub_save';
import { memoryStore, SAVE_KEYS, Storage, type KeyValue } from '../../src/hub/storage';
import { tree } from '../../src/runtime/tree';
import { ScoreTally, STORAGE_FULL_LINE } from '../../src/ui/tally/score_tally';

const ZONE_A = 'z1_retro_rush_hills';
const ZONE_B = 'z2_wizard_academy';

type Call = { method: string; args: unknown[]; resolve: (v: unknown) => void; reject: (e: unknown) => void };

class FakeSdk {
  readonly calls: Call[] = [];
  sessionOn = true;
  private pend(method: string, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => this.calls.push({ method, args, resolve, reject }));
  }
  init = (gameId: string) => this.pend('init', [gameId]);
  reportEvent = (eventId: string, data: unknown, key: string) => this.pend('reportEvent', [eventId, data, key]);
  submitScore = (boardId: string, value: number, meta: unknown) => this.pend('submitScore', [boardId, value, meta]);
  earnTickets = (amount: number, reason: string, key: string) => this.pend('earnTickets', [amount, reason, key]);
  getTicketBalance = () => this.pend('getTicketBalance', []);
  exit(): void {}
  getSession(): HubSessionInfo | null {
    return this.sessionOn ? { token: 'token', playerId: 'player', game: GAME_ID, ranked: false, expiresAt: Date.now() + 3_600_000 } : null;
  }
  of(method: string): Call[] {
    return this.calls.filter((k) => k.method === method);
  }
}

const listeners: Record<string, (() => void)[]> = {};
const g = globalThis as unknown as { window?: unknown };

function fire(type: string): void {
  for (const fn of listeners[type] ?? []) fn();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

async function reply(call: Call, ok: boolean, payload: unknown): Promise<void> {
  if (ok) call.resolve(structuredClone(payload));
  else call.reject(payload);
  await settle();
}

/** A hub error the SDK would reject with (code, message, optional status). */
const hubError = (code: string, status?: number) => Object.assign(new Error(code), { code, ...(status ? { status } : {}) });
/** No answer at all: the browser is offline (fetch rejects with a TypeError, no code). */
const offline = () => new TypeError('Failed to fetch');

async function boot(): Promise<FakeSdk> {
  HubClient.shutdown();
  const sdk = new FakeSdk();
  const done = HubClient.init({ sdk: sdk as unknown as HubSdk, hubUrl: '/hub/', visitStarting: false });
  sdk.of('init')[0]!.resolve({ effects: {}, ticketsCapLeft: 40, playerId: 'player' });
  await done;
  await settle();
  return sdk;
}

async function reinit(sdk: FakeSdk): Promise<void> {
  const done = HubClient.init({ sdk: sdk as unknown as HubSdk, hubUrl: '/hub/', visitStarting: false });
  const inits = sdk.of('init');
  inits[inits.length - 1]!.resolve({ effects: {}, ticketsCapLeft: 40, playerId: 'player' });
  await done;
  await settle();
}

/** A fresh attempt that clears with `tickets` (and a clean `seconds`). Returns its run id. */
function clear(zone: string, act: number, tickets: number, seconds = 90): string {
  SceneRouter.zoneId = zone;
  SceneRouter.stage = act;
  SceneRouter.freeScene = '';
  GameState.startLevel(zone, act);
  const runId = HubClient.save.currentRunId();
  GameState.addTickets(tickets);
  GameState.levelTime = seconds;
  GameState.attemptTime = seconds;
  GameState.completeLevel();
  return runId;
}

/** The tally this clear shows (its Ticket line follows the hub's answer). */
function tally(zone: string): ScoreTally {
  const t = new ScoreTally(zone);
  tree.root.addChild(t);
  return t;
}

/** A browser whose localStorage is full: every write of the write-keys value throws. */
function fullStorage(): KeyValue {
  const inner = memoryStore();
  return {
    getItem: (k) => inner.getItem(k),
    setItem: (k, v) => {
      if (k === SAVE_KEYS.writeKeys) throw new DOMException('quota', 'QuotaExceededError');
      inner.setItem(k, v);
    },
    removeItem: (k) => inner.removeItem(k),
  };
}

function pendingEarnKeys(): string[] {
  const save = new HubSave();
  save.loadAll();
  return save.unackedEarns().map((r) => r.runId);
}

beforeAll(() => {
  g.window = {
    location: { assign: vi.fn() },
    addEventListener: (type: string, fn: () => void) => (listeners[type] ??= []).push(fn),
  };
  ScoreTally.watchBanks();
});

beforeEach(() => {
  Storage.use(memoryStore());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  HubClient.shutdown();
  for (const child of [...tree.root.children]) if (child instanceof ScoreTally) child.free();
});

describe('a full browser storage (HPOS-ON-004)', () => {
  it('still sends the clear\'s earn once, under its run id, and the tally says when it was not credited', async () => {
    Storage.use(fullStorage());
    const sdk = await boot();
    const runId = clear(ZONE_B, 1, 7);
    const earns = sdk.of('earnTickets');
    expect(earns).toHaveLength(1);
    expect(earns[0]!.args).toEqual([7, 'level_end', runId]);
    const t = tally(ZONE_B);
    expect(t.bankedLine()).toBe('Sending +7 Tickets to the hub');
    // No answer: its key lives only in this page (and the SDK outbox), so the player is told.
    await reply(earns[0]!, false, offline());
    expect(t.bankedLine()).toBe(STORAGE_FULL_LINE);
    // Back online the same key goes again; the credit is shown as sent.
    fire('online');
    await settle();
    const again = sdk.of('earnTickets');
    expect(again).toHaveLength(2);
    expect(again[1]!.args).toEqual([7, 'level_end', runId]);
    expect(t.bankedLine()).toBe('Sending +7 Tickets to the hub');
    await reply(again[1]!, true, { balance: 7, capLeft: 33 });
    expect(t.bankedLine()).toBe('+7 Tickets sent to the hub');
  });

  it('over the session\'s Ticket cap it promises no next visit: nothing keeps that earn', async () => {
    Storage.use(fullStorage());
    const sdk = await boot();
    clear(ZONE_B, 1, 7);
    const t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, hubError('session_ticket_cap'));
    expect(t.bankedLine()).toBe(STORAGE_FULL_LINE);
    expect(HubClient.clearedTickets()).toBe('unsure'); // the pause menu says the same
    // The next visit has no such earn to send.
    expect((await boot()).of('earnTickets')).toHaveLength(0);
  });
});

describe('the tally says what happened to the earn (HPOS-ON-005)', () => {
  it('a superseded session: not "sent", the visit is shown as ended, and the next visit pays it once', async () => {
    const sdk = await boot();
    const runId = clear(ZONE_B, 1, 12);
    const t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, hubError('session_closed'));
    expect(t.bankedLine()).toBe('Visit ended: +12 Tickets next visit');
    expect(HubClient.visitEnded).toBe(true);
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
    // Kept for the account's next visit, which sends it with the same key.
    expect(pendingEarnKeys()).toEqual([runId]);
    await reinit(sdk);
    const resent = sdk.of('earnTickets');
    expect(resent).toHaveLength(2);
    expect(resent[1]!.args[2]).toBe(runId);
    expect(HubClient.visitEnded).toBe(false);
  });

  it('a refused event or board post on a closed session also shows the visit ended', async () => {
    const sdk = await boot();
    clear(ZONE_A, 1, 0);
    await reply(sdk.of('reportEvent')[0]!, false, hubError('session_closed'));
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
  });

  it('offline: the earn waits, and goes out with the same key when the browser is back online', async () => {
    const sdk = await boot();
    const runId = clear(ZONE_B, 1, 5);
    const t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, offline());
    expect(t.bankedLine()).toBe('+5 Tickets wait for next visit');
    expect(HubClient.visitEnded).toBe(false);
    fire('online');
    await settle();
    const resent = sdk.of('earnTickets');
    expect(resent).toHaveLength(2);
    expect(resent[1]!.args[2]).toBe(runId);
    await reply(resent[1]!, true, { balance: 5, capLeft: 35 });
    expect(t.bankedLine()).toBe('+5 Tickets sent to the hub');
    expect(pendingEarnKeys()).toEqual([]);
  });

  it('over the session\'s Ticket cap it waits for the next visit, also when the resend finds the visit ended', async () => {
    const sdk = await boot();
    const runId = clear(ZONE_B, 1, 7);
    const t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, hubError('session_ticket_cap'));
    expect(t.bankedLine()).toBe('Visit limit: +7 Tickets next visit');
    fire('online');
    await settle();
    const again = sdk.of('earnTickets');
    expect(again).toHaveLength(2);
    expect(t.bankedLine()).toBe('Sending +7 Tickets to the hub');
    await reply(again[1]!, false, hubError('session_closed'));
    expect(t.bankedLine()).toBe('Visit ended: +7 Tickets next visit');
    expect((await boot()).of('earnTickets').map((c) => c.args[2])).toEqual([runId]);
  });

  it('a timeout or a 5xx waits too; a final refusal says the hub refused them', async () => {
    let sdk = await boot();
    clear(ZONE_B, 1, 5);
    let t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, Object.assign(hubError('timeout'), { retryable: true }));
    expect(t.bankedLine()).toBe('+5 Tickets wait for next visit');
    t.free();

    // Another browser, so the first earn (still pending) is not resent by this init.
    Storage.use(memoryStore());
    sdk = await boot();
    clear(ZONE_B, 2, 5);
    t = tally(ZONE_B);
    await reply(sdk.of('earnTickets')[0]!, false, hubError('idempotency_mismatch'));
    expect(t.bankedLine()).toBe('The hub refused these Tickets');
  });

  it('an act-time post that failed offline is sent again when the browser is back online', async () => {
    const sdk = await boot();
    clear(ZONE_A, 1, 0, 91.25);
    const posts = sdk.of('submitScore');
    expect(posts).toHaveLength(1);
    await reply(posts[0]!, false, offline());
    fire('online');
    await settle();
    const again = sdk.of('submitScore');
    expect(again).toHaveLength(2);
    expect(again[1]!.args).toEqual([BOARD_ACT_TIME, 91.25, { zone: ZONE_A, act: 1 }]);
    await reply(again[1]!, true, { ok: true });
    // Posted: a later `online` sends nothing more.
    fire('online');
    await settle();
    expect(sdk.of('submitScore')).toHaveLength(2);
  });
});

describe('the tally shows only this clear\'s Tickets', () => {
  it('a late answer to an earlier clear\'s earn is not shown on the next act\'s tally', async () => {
    const sdk = await boot();
    clear(ZONE_B, 1, 5);
    // The next act starts before the first earn's answer arrives.
    SceneRouter.zoneId = ZONE_B;
    SceneRouter.stage = 2;
    GameState.startLevel(ZONE_B, 2);
    await reply(sdk.of('earnTickets')[0]!, true, { balance: 5, capLeft: 35 });
    expect(ScoreTally.bankedThisAct()).toBe(0);
  });
});
