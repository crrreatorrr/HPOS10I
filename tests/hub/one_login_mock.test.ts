// One login end to end: this game's client, saves and title question on the real SDK, against the mock
// hub that comes with SDK 0.17.0. The vendored 0.16.1 has no such mock, so these are skipped until 0.17.0
// is vendored; tests/hub/one_login.test.ts covers the same on doubles meanwhile.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as hubSdk from '@hub-sdk';
import type { HubSdk, HubSdkEnv, KeyValue } from '@hub-sdk';
import * as mockEntry from '../../vendor/hub-sdk/dist/entry/mock.js';
import { Emeralds } from '../../src/core/emeralds';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import type { Progress } from '../../src/hub/progress';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';

/** What these tests use of the SDK's mock (createMockHub, 0.17.0). */
interface MockPage {
  env: HubSdkEnv;
  visit: object;
  address(): string;
  left(): string | null;
  reload(fragment?: string): MockPage;
}
interface MockPlayer {
  id: string;
  guest: boolean;
  tickets: Record<string, number | undefined>;
  save(game: string, data?: Record<string, unknown>): { data: unknown };
}
interface MockHub {
  player(id?: string): MockPlayer;
  enter(game: string, opts?: { player?: string }): Promise<string>;
  page(game: string, opts?: { hash?: string; search?: string; device?: string }): MockPage;
  signIn(url: string, opts?: { player?: string; cancel?: boolean }): Promise<string>;
  plaza(playerId?: string): { rpc(id: string): Promise<unknown> };
  fail(rpc: string, how: string | { error: string }, times?: number): void;
  calls(rpc: string): readonly { userId: string }[];
  advance(ms: number): void;
}
const createMockHub = (mockEntry as unknown as { createMockHub?: (o?: object) => MockHub }).createMockHub;
const next = hubSdk as unknown as {
  beginHubVisit(game: string, visit: object): { kind: string };
  SESSION_ENDED_TEXT: Record<'saved' | 'device', string>;
};

const ZONE = 'z1_retro_rush_hills';
const ZONE_B = 'z2_wizard_academy';
const BOSS = ZoneRegistry.getZone(ZONE)!.acts.length + 1;
const HOUR = 3_600_000;

async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
}

function clearAct(zone: string, act: number, tickets: number, seconds = 60): void {
  SceneRouter.freeScene = '';
  SceneRouter.zoneId = zone;
  SceneRouter.stage = act;
  GameState.startLevel(zone, act);
  GameState.addTickets(tickets);
  GameState.levelTime = seconds;
  GameState.attemptTime = seconds;
  GameState.completeLevel();
}

describe.skipIf(!createMockHub)('one login against the SDK\'s mock hub', () => {
  let hub: MockHub;
  /** This browser's storage for the game. */
  let browser: KeyValue;
  let sdk: HubSdk;

  /** The game loads on `page`, as main.ts does it. Returns how the visit began. */
  async function load(page: MockPage): Promise<string> {
    HubClient.shutdown();
    Storage.use(browser);
    const { kind } = next.beginHubVisit(GAME_ID, page.visit);
    sdk = hubSdk.createHubSdk(page.env);
    await HubClient.init({ sdk, hubUrl: 'https://hub.test/', visitStarting: kind !== 'none' && kind !== 'cancelled' });
    await flush();
    return kind;
  }

  async function visit(player?: string, device?: string): Promise<MockPage> {
    const page = hub.page(GAME_ID, { hash: await hub.enter(GAME_ID, { player }), device });
    await load(page);
    return page;
  }

  /** Presses SIGN IN and lets the hub's page answer. */
  async function signIn(page: MockPage, opts: { player?: string; cancel?: boolean } = {}): Promise<MockPage> {
    expect(HubClient.canSignIn).toBe(true);
    await HubClient.signIn();
    const back = page.reload(await hub.signIn(page.left()!, opts));
    expect(await load(back)).toBe(opts.cancel ? 'cancelled' : 'signed_in');
    return back;
  }

  const cloud = (player?: string) => hub.player(player).save(GAME_ID).data as Progress | null;
  const deviceCopy = () => browser.getItem(SAVE_KEYS.progress);
  const tickets = (player?: string) => hub.player(player).tickets[GAME_ID] ?? 0;

  /** Plays without a session: two acts with their gems and a boss, with the unlock switch on. */
  async function playSignedOut(page = hub.page(GAME_ID)): Promise<MockPage> {
    await load(page);
    clearAct(ZONE, 1, 9, 40);
    clearAct(ZONE, 2, 9, 50);
    clearAct(ZONE, BOSS, 9, 70);
    await flush();
    // The switch exists only in the save itself.
    browser.setItem(SAVE_KEYS.progress, JSON.stringify({ ...JSON.parse(deviceCopy()!), unlock_all: true }));
    return page;
  }

  beforeEach(() => {
    hub = createMockHub!({ HubSdkError: hubSdk.HubSdkError });
    browser = memoryStore();
    GameState.resetGame();
    GameState.clearEmeralds();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    HubClient.shutdown();
    vi.restoreAllMocks();
    SceneRouter.zoneId = '';
    SceneRouter.stage = 1;
  });

  it('signing in comes back to the same address, with nothing of the sign-in left in it', async () => {
    const page = hub.page(GAME_ID, { search: '?mute&overlay', hash: '#mine' });
    await load(page);
    const back = await signIn(page);
    expect(HubClient.inSession).toBe(true);
    expect(HubClient.canSignIn).toBe(false);
    expect(back.address()).toBe(`/${GAME_ID}/?mute&overlay#mine`);
  });

  it('cancelling comes back to play as before: no session, the same progress, and SIGN IN is still there', async () => {
    const page = await playSignedOut(hub.page(GAME_ID, { search: '?mute' }));
    const before = deviceCopy();
    const back = await signIn(page, { cancel: true });
    expect(back.address()).toBe(`/${GAME_ID}/?mute`);
    expect(HubClient.inSession).toBe(false);
    expect(HubClient.hubNotice().text).toBe('');
    expect(HubClient.isCleared(ZONE, 2)).toBe(true);
    expect(HubClient.canSignIn).toBe(true);
    expect(HubClient.importOffer).toBeNull();
    expect(deviceCopy()).toBe(before);
  });

  it('after a sign-in the question comes; yes adds this browser\'s progress once, and nothing it must not', async () => {
    hub.player().save(GAME_ID, { v: 3, cleared: [`${ZONE_B}:1`, `${ZONE}:1`], best_times: { [`${ZONE}:1`]: 35 }, best_ranks: {}, emeralds: [], unlock_all: false });
    const page = await playSignedOut();
    const before = deviceCopy();
    const back = await signIn(page);
    // Until the answer, the account is the account's.
    expect(HubClient.isCleared(ZONE, 2)).toBe(false);
    expect(HubClient.importOffer).toMatchObject({ accountName: 'Player One' });
    expect(HubClient.importOffer!.summary.slice(0, 3)).toEqual(['1 act', `2 ${Emeralds.NAME}s`, '1 best time']);
    // An act played before the answer is not lost by it, nor is what another device saved meanwhile.
    clearAct(ZONE_B, 2, 4);
    await flush();
    const paid = tickets();
    expect(paid).toBe(4);
    hub.player().save(GAME_ID, { ...cloud(), cleared: [...cloud()!.cleared, 'z3_capital_mansion:1'] });

    expect(await HubClient.answerImport('add')).toBe('imported');
    expect(cloud()).toMatchObject({ unlock_all: false, best_times: { [`${ZONE}:1`]: 35, [`${ZONE}:2`]: 50 } });
    expect(cloud()!.emeralds).toEqual(expect.arrayContaining([Emeralds.key(ZONE, 1), Emeralds.key(ZONE, 2), Emeralds.key(ZONE_B, 2)]));
    expect([...cloud()!.cleared].sort()).toEqual([`${ZONE}:1`, `${ZONE}:2`, `${ZONE_B}:1`, `${ZONE_B}:2`, 'z3_capital_mansion:1'].sort());
    expect(HubClient.isCleared(ZONE, 2)).toBe(true);
    expect(deviceCopy()).toBe(before);
    expect(tickets()).toBe(paid); // no Tickets for acts cleared before the sign-in

    await load(back.reload());
    expect(HubClient.importOffer).toBeNull();
    // The boss still pays its first win on this account.
    clearAct(ZONE, BOSS, 6);
    await flush();
    expect(tickets()).toBe(paid + 6);
  });

  it('closing the question brings it back on the next visit; "not mine" does not, but another account is asked', async () => {
    await playSignedOut();
    const before = deviceCopy();
    await visit();
    await HubClient.answerImport('later');
    await visit();
    expect(HubClient.importOffer).not.toBeNull();
    await HubClient.answerImport('not_mine');
    await flush();
    await visit();
    expect(HubClient.importOffer).toBeNull();
    expect(cloud()?.cleared ?? []).toEqual([]);
    await visit('nobu');
    expect(HubClient.importOffer?.accountName).toBe('nobu');
    expect(deviceCopy()).toBe(before);
  });

  it('a guest is never asked, and may sign in', async () => {
    await playSignedOut();
    hub.player('visitor').guest = true;
    await visit('visitor');
    expect(HubClient.inSession).toBe(true);
    expect(HubClient.importOffer).toBeNull();
    expect(HubClient.canSignIn).toBe(true);
  });

  it('a failed question is no save problem: nothing is asked and nothing is said', async () => {
    await playSignedOut();
    hub.fail('account.import_get', 'offline', 9);
    await visit();
    expect(HubClient.importOffer).toBeNull();
    expect(HubClient.hubNotice().text).toBe('');
  });

  it('when the hub cannot record the answer, the progress is in all the same, and SAVE OFFLINE is not shown', async () => {
    await playSignedOut();
    await visit();
    hub.fail('account.import_decide', 'offline', 9);
    expect(await HubClient.answerImport('add')).toBe('pending');
    expect(cloud()!.cleared).toContain(`${ZONE}:2`);
    expect(HubClient.hubNotice().text).toBe('');
  });

  /** How each ending comes about on the hub. */
  const endings: Record<string, () => Promise<void>> = {
    expired: async () => hub.advance(6 * HOUR + 1000),
    superseded: async () => void (await hub.enter('nobu')),
    signed_out: async () => void (await hub.plaza().rpc('account.sign_out')),
    closed: async () => void (await (sdk as unknown as { rpc(id: string, body: object): Promise<unknown> }).rpc('session.close', { reason: 'test' })),
  };
  for (const [reason, end] of Object.entries(endings)) {
    it(`${reason}: the words for it, the progress kept, and what waits is paid once, on the next visit`, async () => {
      const page = await visit();
      clearAct(ZONE, 1, 5);
      await flush();
      expect(tickets()).toBe(5);

      await end();
      clearAct(ZONE, 2, 7); // the page still knows of a session: this clear counts, and finds the end at the latest
      await flush();
      await HubClient.save.flush();
      expect(HubClient.sessionEnd?.reason).toBe(reason);
      const out = reason === 'signed_out';
      expect(HubClient.hubNotice()).toEqual({ text: 'VISIT ENDED', detail: next.SESSION_ENDED_TEXT[out ? 'device' : 'saved'] });
      expect(HubClient.canSignIn).toBe(true);
      expect(HubClient.isCleared(ZONE, 2)).toBe(true);
      expect(tickets()).toBe(5);
      expect(cloud()?.cleared.includes(`${ZONE}:2`) ?? false).toBe(!out);

      // A clear once the end is known: after a sign-out it is play without a session, which never pays.
      clearAct(ZONE_B, 1, 3);
      await flush();
      await HubClient.save.flush();
      expect(tickets()).toBe(5);

      await signIn(page);
      expect(HubClient.hubNotice().text).toBe('');
      expect(cloud()!.cleared).toEqual(expect.arrayContaining([`${ZONE}:1`, `${ZONE}:2`, `${ZONE_B}:1`]));
      const all = tickets();
      expect(all).toBe(out ? 12 : 15);
      // Paid once: another visit adds nothing.
      await visit();
      expect(tickets()).toBe(all);
    });
  }

  it('a page that loads after the sign-out says the session ended, and still plays', async () => {
    const page = await visit();
    await hub.plaza().rpc('account.sign_out');
    await load(page.reload());
    expect(HubClient.inSession).toBe(false);
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
    clearAct(ZONE, 1, 5);
    await flush();
    expect(tickets()).toBe(0);
    expect(HubClient.isCleared(ZONE, 1)).toBe(true);
  });

  it('a reload stays in the session, and an earn over the session\'s cap is paid once on the next visit', async () => {
    const page = await visit();
    await load(page.reload());
    expect(HubClient.inSession).toBe(true);
    hub.fail('tickets.earn', { error: 'session_ticket_cap' });
    clearAct(ZONE, 1, 8);
    await flush();
    expect(tickets()).toBe(0);
    expect(HubClient.clearedTickets()).toBe('waiting');
    await visit();
    expect(tickets()).toBe(8);
    await visit();
    expect(tickets()).toBe(8);
  });

  it('without any hub nothing is asked, said or sent', async () => {
    const page = await playSignedOut();
    expect(HubClient.inSession).toBe(false);
    expect(HubClient.importOffer).toBeNull();
    expect(HubClient.hubNotice().text).toBe('');
    expect(HubClient.ticketText()).toBe('--');
    expect(hub.calls('tickets.earn')).toEqual([]);
    expect(page.left()).toBeNull();
  });
});

describe.skipIf(!createMockHub)('the page start (src/hub/visit.ts)', () => {
  it('puts the player\'s address back before core/dev.ts reads it, and leaves only the ticket for the SDK', async () => {
    const state = 'a'.repeat(43);
    const session = memoryStore();
    session.setItem(`hub:${GAME_ID}:signin`, JSON.stringify({ state, search: '?mute&zone=z1_retro_rush_hills', hash: '#mine', at: Date.now() }));
    const location = { host: 'play.hub.test', pathname: `/${GAME_ID}/`, search: '', hash: `#t=ticket-1&state=${state}` };
    const replaceState = (_s: unknown, _t: string, url: string) => {
      const u = new URL(url, 'https://play.hub.test');
      Object.assign(location, { pathname: u.pathname, search: u.search, hash: u.hash });
    };
    vi.resetModules();
    vi.stubGlobal('window', { location, history: { state: null, replaceState }, sessionStorage: session, localStorage: memoryStore() });
    vi.stubGlobal('location', location);
    try {
      await import('../../src/hub/visit');
      const { Dev } = await import('../../src/core/dev');
      expect(Dev.args).toEqual({ mute: true, zone: 'z1_retro_rush_hills' });
      expect(location.search).toBe('?mute&zone=z1_retro_rush_hills');
      expect(location.hash).toBe('#t=ticket-1&mine');
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
