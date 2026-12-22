// What one clear sends to the hub, however it gets there: its Tickets are paid once, its report
// counts once and its board time is one row, across a pending visit, a reload, an outage, a
// retry and two tabs. Each "tab" is its own copy of the game's modules on one shared browser
// storage, and the hub is a double that keeps what a server keeps (credits by key, one best
// time per player and board) and can fail on demand.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { memoryStore, type KeyValue } from '../../src/hub/storage';

const ZONE_A = 'z1_retro_rush_hills';
type Fault = 'none' | 'empty' | 'http500' | 'offline' | 'lost' | 'closed' | 'implausible' | 'hang';

class Hub {
  readonly credits = new Map<string, number>();
  readonly events = new Map<string, unknown>();
  /** `player:variant` -> best time, like game.ranked_score. */
  readonly board = new Map<string, number>();
  /** Every post that reached the server. */
  readonly posts: string[] = [];
  /** Requests that left the page, answered or not. */
  readonly sent = { earn: 0, event: 0, score: 0 };
  readonly order: string[] = [];
  fault: Fault = 'none';
  delayMs = 0;

  balance(): number {
    return [...this.credits.values()].reduce((a, b) => a + b, 0);
  }

  private async answer<T>(kind: 'earn' | 'event' | 'score', apply: () => T): Promise<T> {
    this.sent[kind]++;
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    const fail = (code: string, extra = {}) => Object.assign(new Error(code), { code, ...extra });
    switch (this.fault) {
      case 'empty':
        return {} as T;
      case 'hang':
        return new Promise<T>(() => {});
      case 'offline':
        throw new TypeError('Failed to fetch');
      case 'http500':
        throw fail('rpc_failed', { status: 500, retryable: true });
      case 'closed':
        throw fail('session_closed');
      case 'implausible':
        throw fail('implausible_score');
      case 'lost':
        apply();
        throw new TypeError('Failed to fetch');
    }
    const out = apply();
    this.order.push(kind);
    return out;
  }

  sdk(opts: { player?: string; ranked?: boolean; gate?: Promise<void>; session?: () => boolean; exit?: () => void } = {}): HubSdk {
    const player = opts.player ?? 'player';
    const ranked = opts.ranked ?? true;
    return {
      init: async () => {
        await opts.gate;
        return { playerId: player, ranked, relics: [], effects: {}, ticketsCapLeft: 200 };
      },
      getSession: () => ((opts.session?.() ?? true) ? { token: 't', playerId: player, game: 'hpos10i', ranked, expiresAt: Date.now() + 3_600_000 } : null),
      getTicketBalance: async () => ({ balance: this.balance() }),
      earnTickets: (amount: number, _reason: string, key: string) =>
        this.answer('earn', () => {
          if (!this.credits.has(key)) this.credits.set(key, amount);
          return { balance: this.balance(), capped: false };
        }),
      reportEvent: (id: string, data: unknown, key: string) =>
        this.answer('event', () => {
          this.events.set(key, { id, data });
          return { granted: 'hpos10i_core' };
        }),
      submitScore: (_board: string, value: number) =>
        this.answer('score', () => {
          const row = `${player}:${ranked ? '' : 'open'}`;
          this.posts.push(`${row}=${value}`);
          this.board.set(row, Math.min(this.board.get(row) ?? value, value));
          return { accepted: true };
        }),
      exit: opts.exit ?? (() => undefined),
    } as unknown as HubSdk;
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** One page load of the game on `store`: its own modules, like a tab or a reload. */
async function page(store: KeyValue) {
  vi.resetModules();
  const { Storage } = await import('../../src/hub/storage');
  Storage.use(store);
  const { HubClient } = await import('../../src/hub/hub_client');
  const { GameState } = await import('../../src/core/game_state');
  const { SceneRouter } = await import('../../src/core/scene_router');
  return {
    hub: HubClient,
    start: (sdk: HubSdk, visitStarting = true) => HubClient.init({ sdk, hubUrl: '/hub/', visitStarting }).then(settle),
    begin(act: number): void {
      SceneRouter.zoneId = ZONE_A;
      SceneRouter.stage = act;
      SceneRouter.freeScene = '';
      GameState.startLevel(ZONE_A, act);
    },
    finish(tickets: number, seconds: number): void {
      GameState.addTickets(tickets);
      GameState.attemptTime = seconds;
      GameState.completeLevel();
    },
    clear(act: number, tickets: number, seconds = 60): void {
      this.begin(act);
      this.finish(tickets, seconds);
    },
  };
}

let store: KeyValue;
beforeEach(() => {
  store = memoryStore();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a clear before the visit has connected (HUB-4)', () => {
  it('its Tickets, its report and its board time all go once the visit answers, once each', async () => {
    const hub = new Hub();
    const tab = await page(store);
    let open: () => void = () => {};
    const ready = tab.start(hub.sdk({ gate: new Promise<void>((r) => (open = r)) }));
    tab.clear(1, 8, 60);
    await settle();
    expect(hub.sent).toEqual({ earn: 0, event: 0, score: 0 });
    open();
    await ready;
    expect(hub.sent).toEqual({ earn: 1, event: 1, score: 1 });
    expect(hub.balance()).toBe(8);
    expect(hub.board.get('player:')).toBe(60);
    expect(tab.hub.relics).toEqual(['hpos10i_core']);

    // A reload and a second tab of the same browser add nothing.
    for (let i = 0; i < 2; i++) await (await page(store)).start(hub.sdk());
    expect(hub.sent).toEqual({ earn: 1, event: 1, score: 1 });
  });

  it('sends nothing at all when the visit ends without a session, now or later', async () => {
    const hub = new Hub();
    const tab = await page(store);
    let fail: (e: unknown) => void = () => {};
    const sdk = hub.sdk({ gate: new Promise<void>((_, reject) => (fail = reject)), session: () => false });
    const ready = tab.start(sdk);
    tab.clear(1, 8, 60);
    fail(new Error('down'));
    await ready;
    await (await page(store)).start(hub.sdk());
    expect(hub.sent).toEqual({ earn: 0, event: 0, score: 0 });
  });

  it('a time played with item boxes on (the visit counted as unranked) never reaches the Ranked board', async () => {
    for (const ranked of [true, false]) {
      vi.useFakeTimers();
      store = memoryStore();
      const hub = new Hub();
      const tab = await page(store);
      let open: () => void = () => {};
      const ready = tab.start(hub.sdk({ ranked, gate: new Promise<void>((r) => (open = r)) }));
      tab.begin(1);
      await vi.advanceTimersByTimeAsync(10_001); // VISIT_PENDING_LIMIT_MS: the extras come on
      if (ranked) {
        // Cleared after the visit turned out Ranked: still the same assisted attempt.
        open();
        await ready;
        tab.finish(5, 40);
      } else {
        tab.finish(5, 40);
        open();
        await ready;
      }
      await settle();
      expect(hub.balance()).toBe(5);
      expect([...hub.board]).toEqual(ranked ? [] : [['player:open', 40]]);
      vi.useRealTimers();
    }
  });
});

describe('a board time that failed (HUB-8)', () => {
  for (const fault of ['http500', 'offline', 'closed', 'hang', 'empty'] as const) {
    it(`${fault}: goes out on the next visit, and only until it is answered`, async () => {
      const hub = new Hub();
      const tab = await page(store);
      await tab.start(hub.sdk());
      hub.fault = fault;
      tab.clear(1, 9, 61);
      await settle();
      expect(hub.board.size).toBe(0);

      hub.fault = 'none';
      await (await page(store)).start(hub.sdk());
      expect(hub.posts).toEqual(['player:=61']);
      expect(hub.balance()).toBe(9);
      const sent = { ...hub.sent };
      await (await page(store)).start(hub.sdk());
      expect(hub.sent).toEqual(sent);
    });
  }

  it('a lost answer: sent again, and still one row and one payment', async () => {
    const hub = new Hub();
    const tab = await page(store);
    await tab.start(hub.sdk());
    hub.fault = 'lost';
    tab.clear(1, 9, 61);
    await settle();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk());
    expect([...hub.board]).toEqual([['player:', 61]]);
    expect(hub.balance()).toBe(9);
  });

  it('two tabs: a stale tab does not send again what the other tab posted', async () => {
    const hub = new Hub();
    const a = await page(store);
    await a.start(hub.sdk());
    hub.fault = 'http500';
    a.clear(1, 9, 61);
    await settle();
    // Both tabs know the waiting time; one posts it, then the other clears an act and visits again.
    const b = await page(store);
    await b.start(hub.sdk());
    hub.fault = 'none';
    await a.start(hub.sdk());
    expect(hub.posts).toEqual(['player:=61']);
    b.clear(2, 3, 70);
    await settle();
    await b.start(hub.sdk());
    await (await page(store)).start(hub.sdk());
    expect(hub.posts).toEqual(['player:=61']);
    expect(hub.balance()).toBe(12);
  });

  it('goes only to the account and the kind of session it was played in', async () => {
    const hub = new Hub();
    const tab = await page(store);
    await tab.start(hub.sdk({ ranked: false }));
    hub.fault = 'http500';
    tab.clear(1, 0, 30); // open play: Relic effects may have helped
    await settle();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk({ ranked: true }));
    await (await page(store)).start(hub.sdk({ player: 'other', ranked: false }));
    expect(hub.posts).toEqual([]);
    await (await page(store)).start(hub.sdk({ ranked: false }));
    expect(hub.posts).toEqual(['player:open=30']);
  });

  it('several waiting times: only the best is sent, and a refused one is dropped', async () => {
    const hub = new Hub();
    const tab = await page(store);
    await tab.start(hub.sdk());
    hub.fault = 'offline';
    for (const seconds of [70, 61, 90]) tab.clear(1, 0, seconds);
    await settle();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk());
    await (await page(store)).start(hub.sdk());
    expect(hub.posts).toEqual(['player:=61']);

    const late = await page(store);
    await late.start(hub.sdk());
    hub.fault = 'implausible';
    late.clear(1, 0, 24);
    await settle();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk());
    expect(hub.posts).toEqual(['player:=61']);
  });

  it('a run with a death is still never posted, not even later', async () => {
    const hub = new Hub();
    const tab = await page(store);
    await tab.start(hub.sdk());
    hub.fault = 'offline';
    tab.begin(1);
    (await import('../../src/core/game_state')).GameState.restartFromCheckpoint();
    tab.finish(4, 60);
    await settle();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk());
    expect(hub.sent.score).toBe(0);
    expect(hub.balance()).toBe(4);
  });

  it('the waiting list stays bounded, fastest first', async () => {
    const { HubSave, SCORES_KEPT } = await import('../../src/hub/hub_save');
    const { Storage } = await import('../../src/hub/storage');
    Storage.use(store);
    const save = new HubSave();
    save.loadAll();
    for (let i = 0; i < SCORES_KEPT * 3; i++) save.commitScore(`run-${i}`, { time: 200 - i, zone: ZONE_A, act: 1, owner: 'p', ranked: true });
    expect(Object.keys(save.rawKeys().score_by_run as object).length).toBe(SCORES_KEPT);
    expect(save.pendingScore('p', true)?.time).toBe(200 - SCORES_KEPT * 3 + 1);
  });
});

describe('leaving right after a clear (HUB-7)', () => {
  it('waits for the Tickets, the Relic and the time, then leaves; nothing is sent twice after', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const tab = await page(store);
    const exit = vi.fn(() => hub.order.push('exit'));
    await tab.start(hub.sdk({ exit }));
    hub.delayMs = 2500;
    tab.clear(1, 9, 61);
    const left = tab.hub.exitToHub();
    expect(tab.hub.leaving).toBe(true);
    await vi.advanceTimersByTimeAsync(2400);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await left;
    expect(hub.order).toEqual(['score', 'event', 'earn', 'exit']);
    hub.delayMs = 0;
    vi.useRealTimers();
    await (await page(store)).start(hub.sdk());
    expect(hub.sent).toEqual({ earn: 1, event: 1, score: 1 });
  });

  it('never waits longer than the limit, and what was late is paid once on the next visit', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const tab = await page(store);
    const exit = vi.fn();
    await tab.start(hub.sdk({ exit }));
    hub.fault = 'hang';
    tab.clear(1, 9, 61);
    const left = tab.hub.exitToHub();
    await vi.advanceTimersByTimeAsync(2990);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    await left;
    expect(exit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    hub.fault = 'none';
    await (await page(store)).start(hub.sdk());
    expect(hub.balance()).toBe(9);
    expect(hub.posts).toEqual(['player:=61']);
  });

  it('with nothing on its way it leaves at once', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const tab = await page(store);
    const exit = vi.fn();
    await tab.start(hub.sdk({ exit }));
    void tab.hub.exitToHub();
    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
