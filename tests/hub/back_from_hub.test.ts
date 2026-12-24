// The browser's Back after SIGN IN or RETURN TO HUB can bring the game back out of its page cache, as it
// was when the player left. Somebody else may be signed in by now, or the session over, so the page is
// loaded again. HubClient adds its page listeners at the first init only, so this file has its own window.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { tree } from '../../src/runtime/tree';

const listeners: Record<string, ((e: object) => void)[]> = {};
const reload = vi.fn();
const comesBack = (persisted: boolean) => {
  for (const fn of listeners.pageshow ?? []) fn({ persisted });
};

/** A guest's session, so that both ways out are open. */
const sdk = () => ({
  init: async () => ({ playerId: 'p', ranked: false, relics: [], effects: {}, ticketsCapLeft: 20, account: { guest: true } }),
  getSession: () => ({ token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 }),
  getTicketBalance: async () => ({ balance: 0 }),
  signIn: () => undefined,
  exit: () => undefined,
}) as unknown as HubSdk;

beforeAll(() => {
  vi.stubGlobal('window', {
    location: { assign: vi.fn(), reload },
    addEventListener: (type: string, fn: (e: object) => void) => (listeners[type] ??= []).push(fn),
  });
});
beforeEach(async () => {
  vi.useFakeTimers();
  reload.mockClear();
  Storage.use(memoryStore());
  await HubClient.init({ sdk: sdk(), hubUrl: '/hub/', visitStarting: true });
});
afterEach(() => {
  HubClient.shutdown();
  tree.suspended = false;
  vi.useRealTimers();
});

it('a page the player did not leave through the game is kept: it may be in the middle of a run', () => {
  comesBack(false);
  comesBack(true);
  expect(reload).not.toHaveBeenCalled();
});

describe.each(['signIn', 'exitToHub'] as const)('after %s', (leave) => {
  // The way out can take so long that the game is given back to the player first.
  it.each([0, 10_000])('and %d ms, it is loaded again', async (wait) => {
    void HubClient[leave]();
    await vi.advanceTimersByTimeAsync(wait);
    expect(HubClient.leaving).toBe(wait === 0);
    // The first showing of a page is no way back.
    comesBack(false);
    expect(reload).not.toHaveBeenCalled();
    comesBack(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
