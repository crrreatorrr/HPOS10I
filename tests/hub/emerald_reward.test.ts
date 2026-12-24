// This game's own item for every emerald (src/hub/emerald_reward.ts), on doubles, so these run with the
// vendored SDK 0.16.1 too: what the player is told while the hub has not answered, when it has, and when
// it cannot be asked. tests/hub/one_login_mock.test.ts plays the same against the SDK's own mock hub.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { Emeralds } from '../../src/core/emeralds';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { REWARD_ASKING, REWARD_ITEM, REWARD_NO_NAME, REWARD_WAITING } from '../../src/hub/emerald_reward';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import type { Inventory, SessionState } from '../../src/hub/sdk_next';
import { memoryStore, Storage } from '../../src/hub/storage';
import { tree } from '../../src/runtime/tree';
import { PANEL_BOTTOM, PANEL_TOP, ScoreTally } from '../../src/ui/tally/score_tally';

/** The SDK's two helpers: `there: false` is 0.16.1. Every report waits until the test answers it. */
const goals = vi.hoisted(() => ({ there: true, asked: [] as { init: object; goal: string; answer: (ids: string[]) => void }[] }));
vi.mock('@hub-sdk', async (load) => {
  const real = await load<object>();
  const reportGoal = (_sdk: object, init: object, goal: string) => new Promise<string[]>((answer) => goals.asked.push({ init, goal, answer }));
  const earnedText = (def: { name: string }, places: Record<string, string>) => [`You earned ${def.name}.`, ...Object.values(places)].join(' ');
  return {
    ...real,
    get reportGoal() {
      return goals.there ? reportGoal : undefined;
    },
    get earnedText() {
      return goals.there ? earnedText : undefined;
    },
  };
});

const ACTS = Emeralds.allKeys().map((key) => ({ zone: key.split(':')[0]!, act: Number(key.split(':')[1]) }));
const LAST = ACTS[ACTS.length - 1]!;
const EARNED = 'You earned Trail X.';

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** A hub SDK of 0.17.0 whose account owns what `inventory` says. */
function nextSdk(opts: { session?: boolean; items?: string[]; newItems?: unknown; inventory?: string[] | null } = {}) {
  let listener: (s: SessionState) => void = () => {};
  const state = { session: opts.session ?? true, inventory: opts.inventory === undefined ? ['pet_starter'] : opts.inventory };
  const sdk = {
    init: async () => ({ playerId: 'p', ranked: false, relics: [], effects: {}, ticketsCapLeft: 20, items: opts.items ?? ['pet_starter'], newItems: opts.newItems }),
    getSession: () => (state.session ? { token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 } : null),
    getTicketBalance: async () => ({ balance: 0 }),
    earnTickets: async (n: number) => ({ balance: n, capped: false }),
    reportEvent: async () => ({}),
    submitScore: async () => ({ accepted: true }),
    exit: () => undefined,
    supports: (feature: string) => feature === 'items.v1',
    getInventory: vi.fn(async (): Promise<Inventory> => {
      if (!state.inventory) throw new TypeError('Failed to fetch');
      return {
        defs: new Map([[REWARD_ITEM, { id: REWARD_ITEM, name: 'Trail X', uses: { hub: { text: 'Behind you in the plaza.' } } }]]),
        items: state.inventory.map((id) => ({ id })),
        targetNames: { hub: 'the plaza', nobu: 'NOBU' },
      };
    }),
    onSessionState: (fn: (s: SessionState) => void) => {
      listener = fn;
      return () => undefined;
    },
  };
  return {
    state,
    sdk,
    end(reason: 'expired' | 'signed_out'): void {
      if (reason === 'signed_out') state.session = false;
      listener({ status: 'ended', reason, savesContinue: reason !== 'signed_out' });
    },
  };
}

async function connect(hub: ReturnType<typeof nextSdk>): Promise<void> {
  await HubClient.init({ sdk: hub.sdk as unknown as HubSdk, hubUrl: '/hub/', visitStarting: true });
  await settle();
}

function clearAct({ zone, act }: { zone: string; act: number }, tickets = 0): void {
  SceneRouter.freeScene = '';
  SceneRouter.zoneId = zone;
  SceneRouter.stage = act;
  GameState.startLevel(zone, act);
  GameState.addTickets(tickets);
  GameState.attemptTime = 60;
  GameState.completeLevel();
}

function winAllBut(last: number): void {
  for (const act of ACTS.slice(0, ACTS.length - last)) clearAct(act);
}

function tally(): ScoreTally {
  const t = new ScoreTally(GameState.zoneId);
  tree.root.addChild(t);
  return t;
}

const listeners: Record<string, (() => void)[]> = {};
const realWindow = (globalThis as { window?: unknown }).window;

beforeAll(() => {
  // HubClient adds its page listeners at the first init only.
  (globalThis as { window?: unknown }).window = {
    location: { assign: vi.fn() },
    addEventListener: (type: string, fn: () => void) => (listeners[type] ??= []).push(fn),
  };
  ScoreTally.watchBanks();
});
afterAll(() => {
  (globalThis as { window?: unknown }).window = realWindow;
});

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  goals.there = true;
  goals.asked.length = 0;
  GameState.resetGame();
  GameState.clearEmeralds();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  HubClient.shutdown();
  for (const child of [...tree.root.children]) if (child instanceof ScoreTally) child.free();
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
});

describe('the item for every emerald', () => {
  it('is asked for at the last emerald, once, and called earned only when the hub has answered', async () => {
    const hub = nextSdk();
    await connect(hub);
    winAllBut(1);
    expect(goals.asked).toEqual([]);
    clearAct(LAST, 5);
    const t = tally();
    expect(goals.asked).toHaveLength(1);
    expect(goals.asked[0]).toMatchObject({ goal: 'hpos10i.emeralds_complete', init: { playerId: 'p', items: ['pet_starter'] } });
    await settle();
    expect(t.rewardLine()).toBe(REWARD_ASKING);
    expect(HubClient.hubNotice().text).toBe('');

    goals.asked[0]!.answer([REWARD_ITEM]);
    await settle();
    expect(t.rewardLine()).toBe(EARNED);
    expect(HubClient.hubNotice()).toEqual({ text: 'NEW ITEM', detail: `${EARNED} the plaza NOBU`, good: true });
    expect(HubClient.grantedItems).toEqual([REWARD_ITEM]);
    HubClient.rewardSeen();
    expect(HubClient.hubNotice().text).toBe('');
    clearAct(LAST);
    expect(goals.asked).toHaveLength(1);
    // The tally of any other clear says nothing about it.
    expect(tally().rewardLine()).toBe('');
  });

  it('with every line there is, the last emerald\'s tally stays between the HUD and the bottom line', async () => {
    await connect(nextSdk());
    winAllBut(1);
    clearAct(LAST, 5);
    const t = tally();
    expect(t.bankedLine()).not.toBe('');
    expect(t.timesLine()).not.toBe('');
    expect(t.rewardLine()).not.toBe('');
    expect(t.panelRect().y).toBeGreaterThanOrEqual(PANEL_TOP);
    expect(t.panelRect().end.y).toBeLessThanOrEqual(PANEL_BOTTOM);
  });

  it('no item in the answer and none in the inventory: nothing is claimed, and back online it is asked again', async () => {
    const hub = nextSdk();
    await connect(hub);
    winAllBut(0);
    const t = tally();
    goals.asked[0]!.answer([]);
    await settle();
    expect(t.rewardLine()).toBe(REWARD_WAITING);
    expect(HubClient.hubNotice().text).toBe('');
    expect(HubClient.grantedItems).toEqual([]);

    for (const fn of listeners.online!) fn();
    expect(goals.asked).toHaveLength(2);
    hub.state.inventory = ['pet_starter', REWARD_ITEM];
    goals.asked[1]!.answer([]);
    await settle();
    expect(t.rewardLine()).toBe(EARNED);
  });

  it('given, but the catalog did not load: says so without a name', async () => {
    await connect(nextSdk({ inventory: null }));
    winAllBut(0);
    goals.asked[0]!.answer([REWARD_ITEM]);
    await settle();
    expect(tally().rewardLine()).toBe(REWARD_NO_NAME);
    expect(HubClient.hubNotice().detail).toContain('plaza');
  });

  it('an account whose items init could not read is not told that an old item is new', async () => {
    await connect(nextSdk({ items: [], inventory: [REWARD_ITEM] }));
    winAllBut(0);
    goals.asked[0]!.answer([]);
    await settle();
    expect(HubClient.reward.state).toBe('owned');
    expect(HubClient.hubNotice().text).toBe('');
    clearAct(LAST);
    expect(goals.asked).toHaveLength(1);
  });

  // init().newItems: planned for SDK 0.17.0, in no SDK yet when this was written. The double stands in for it.
  describe('won just before a reload, so init() brings it itself', () => {
    const waited = { items: ['pet_starter', REWARD_ITEM], newItems: [REWARD_ITEM], inventory: ['pet_starter', REWARD_ITEM] };

    it('is told once as new, without asking the hub again', async () => {
      Storage.use(memoryStore());
      await connect(nextSdk({ items: ['pet_starter'] }));
      winAllBut(0);
      HubClient.shutdown();
      goals.asked.length = 0;
      await connect(nextSdk(waited));
      expect(HubClient.hubNotice()).toEqual({ text: 'NEW ITEM', detail: `${EARNED} the plaza NOBU`, good: true });
      expect(HubClient.grantedItems).toEqual([REWARD_ITEM]);
      HubClient.rewardSeen();
      clearAct(LAST);
      await settle();
      expect(HubClient.hubNotice().text).toBe('');
      expect(goals.asked).toEqual([]);

      // The next load has it as an old one.
      HubClient.shutdown();
      await connect(nextSdk({ ...waited, newItems: [] }));
      expect(HubClient.reward.state).toBe('owned');
      expect(HubClient.hubNotice().text).toBe('');
    });

    it('is told also when this save does not have every emerald', async () => {
      await connect(nextSdk(waited));
      expect(HubClient.save.emeralds.size).toBe(0);
      expect(HubClient.hubNotice().text).toBe('NEW ITEM');
    });

    it('another new item, or an answer that is no list, makes no old trail new', async () => {
      for (const newItems of [['pet_starter'], undefined, null, REWARD_ITEM, [7]]) {
        HubClient.shutdown();
        await connect(nextSdk({ ...waited, newItems }));
        winAllBut(0);
        expect(HubClient.reward.state, JSON.stringify(newItems)).toBe('owned');
        expect(HubClient.hubNotice().text).toBe('');
      }
    });
  });

  it('an account that has it already is not asked', async () => {
    await connect(nextSdk({ items: [REWARD_ITEM] }));
    winAllBut(0);
    expect(goals.asked).toEqual([]);
    expect(tally().rewardLine()).toBe('');
  });

  it('without a session nothing is asked or said', async () => {
    await connect(nextSdk({ session: false }));
    winAllBut(0);
    await settle();
    expect(goals.asked).toEqual([]);
    expect(tally().rewardLine()).toBe('');
  });

  for (const reason of ['expired', 'signed_out'] as const) {
    it(`${reason}: nothing is asked any more, and nothing is claimed`, async () => {
      const hub = nextSdk();
      await connect(hub);
      hub.end(reason);
      winAllBut(0);
      await settle();
      expect(goals.asked).toEqual([]);
      expect(tally().rewardLine()).toBe(REWARD_WAITING);
    });
  }

  it('a session that is gone without a word (an exit that never left): nothing is asked', async () => {
    const hub = nextSdk();
    await connect(hub);
    hub.state.session = false;
    winAllBut(0);
    expect(goals.asked).toEqual([]);
    expect(tally().rewardLine()).toBe(REWARD_WAITING);
  });

  it('an answer that comes after the sign-out is not shown', async () => {
    const hub = nextSdk();
    await connect(hub);
    winAllBut(0);
    hub.end('signed_out');
    goals.asked[0]!.answer([REWARD_ITEM]);
    await settle();
    expect(HubClient.reward.state).not.toBe('earned');
    expect(HubClient.grantedItems).toEqual([]);
  });

  it('an SDK that cannot report goals (0.16.1): the game is as it was', async () => {
    goals.there = false;
    const hub = nextSdk();
    await connect(hub);
    winAllBut(0);
    await settle();
    expect(hub.sdk.getInventory).not.toHaveBeenCalled();
    expect(tally().rewardLine()).toBe('');
    expect(HubClient.hubNotice().text).toBe('');
  });

  it('leaving for the hub waits for the answer', async () => {
    await connect(nextSdk());
    winAllBut(0);
    await settle();
    const exit = vi.spyOn(HubClient as unknown as { goToHub(): void }, 'goToHub').mockImplementation(() => {});
    const leaving = HubClient.exitToHub();
    await settle();
    expect(exit).not.toHaveBeenCalled();
    goals.asked[0]!.answer([REWARD_ITEM]);
    await leaving;
    expect(exit).toHaveBeenCalledTimes(1);
    tree.suspended = false;
  });
});
