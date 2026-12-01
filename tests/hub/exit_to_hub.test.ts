// Exit to Hub waits (briefly) for the cloud save, then navigates exactly once.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { EXIT_FLUSH_MS, GAME_ID, HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import type { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { GameOverScreen } from '../../src/ui/game_over/game_over';
import { TitleScreen } from '../../src/ui/title/title_screen';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

const assign = vi.fn();
const g = globalThis as unknown as { window?: unknown };

function sdkWith(session: boolean, exit = vi.fn()): HubSdk {
  return {
    init: async () => ({}),
    getSession: () => (session ? { token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 } : null),
    exit,
  } as unknown as HubSdk;
}

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  assign.mockReset();
  g.window = { location: { assign } };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  HubClient.shutdown();
  tree.suspended = false;
  delete g.window;
});

describe('Exit to Hub', () => {
  it('with a live session: flushes the save first, then lets the SDK navigate, once', async () => {
    const order: string[] = [];
    const exit = vi.fn(() => order.push('exit'));
    await HubClient.init({ sdk: sdkWith(true, exit), hubUrl: '/hub/', visitStarting: false });
    vi.spyOn(HubClient.save, 'flush').mockImplementation(async () => {
      order.push('flush');
    });
    await HubClient.exitToHub();
    expect(order).toEqual(['flush', 'exit']);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it('without a session: navigates itself, once', async () => {
    const exit = vi.fn();
    await HubClient.init({ sdk: sdkWith(false, exit), hubUrl: '/hub/', visitStarting: false });
    await HubClient.exitToHub();
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(`/hub/#from=${GAME_ID}`);
  });

  it('does not wait forever on a stuck save', async () => {
    await HubClient.init({ sdk: sdkWith(false), hubUrl: '/hub/', visitStarting: false });
    vi.spyOn(HubClient.save, 'flush').mockImplementation(() => new Promise<void>(() => {}));
    vi.useFakeTimers();
    const done = HubClient.exitToHub();
    await vi.advanceTimersByTimeAsync(EXIT_FLUSH_MS - 1);
    expect(assign).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    await done;
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('a second press while leaving joins the first: one navigation, and the game stands still', async () => {
    const exit = vi.fn();
    await HubClient.init({ sdk: sdkWith(true, exit), hubUrl: '/hub/', visitStarting: false });
    let finish: () => void = () => {};
    vi.spyOn(HubClient.save, 'flush').mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const first = HubClient.exitToHub();
    expect(tree.suspended).toBe(true);
    const second = HubClient.exitToHub();
    expect(second).toBe(first);
    finish();
    await Promise.all([first, second]);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it('gives the game back when the navigation never happens', async () => {
    await HubClient.init({ sdk: sdkWith(false), hubUrl: '/hub/', visitStarting: false });
    vi.useFakeTimers();
    await HubClient.exitToHub();
    expect(tree.suspended).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(tree.suspended).toBe(false);
    await HubClient.exitToHub();
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('an exit that ended the SDK session but never left: the game is no longer shown as in session', async () => {
    let live = true;
    const sdk = {
      init: async () => ({ playerId: 'p' }),
      getSession: () => (live ? { token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 } : null),
      exit: vi.fn(() => (live = false)),
      getTicketBalance: async () => ({ balance: 3 }),
    } as unknown as HubSdk;
    await HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: false });
    expect(HubClient.inSession).toBe(true);
    vi.useFakeTimers();
    await HubClient.exitToHub();
    await vi.advanceTimersByTimeAsync(3000);
    expect(tree.suspended).toBe(false);
    // Later clears are standalone: the tally must not say "sent to the hub" and the chip shows --.
    expect(HubClient.inSession).toBe(false);
    expect(HubClient.ticketText()).toBe('--');
  });

  // The menus latch on their first choice ("only the first choice counts"). When the exit gives
  // the game back (a blocked navigation, or the page restored by the browser's Back from the
  // hub), the menu that asked must take input again, or the screen is dead until a reload.
  // toHub() is private on these screens; the test drives it directly.
  const menus: [string, () => Node & { toHub(): void }][] = [
    ['the title', () => new TitleScreen() as unknown as Node & { toHub(): void }],
    ['the zone select', () => new ZoneSelect() as unknown as Node & { toHub(): void }],
    ['the game over screen', () => new GameOverScreen() as unknown as Node & { toHub(): void }],
  ];
  for (const [name, make] of menus) {
    it(`${name} can ask again after an exit that never navigated`, async () => {
      await HubClient.init({ sdk: sdkWith(false), hubUrl: '/hub/', visitStarting: false });
      const screen = tree.changeSceneNow(make) as Node & { toHub(): void };
      vi.useFakeTimers();
      screen.toHub();
      await vi.advanceTimersByTimeAsync(10);
      expect(assign).toHaveBeenCalledTimes(1);
      // Leaving: a second press does nothing.
      screen.toHub();
      await vi.advanceTimersByTimeAsync(10);
      expect(assign).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000);
      expect(tree.suspended).toBe(false);
      screen.toHub();
      await vi.advanceTimersByTimeAsync(10);
      expect(assign).toHaveBeenCalledTimes(2);
    });
  }

  it('sends the keepalive save after the bounded wait, then navigates once', async () => {
    const order: string[] = [];
    const exit = vi.fn(() => order.push('exit'));
    await HubClient.init({ sdk: sdkWith(true, exit), hubUrl: '/hub/', visitStarting: false });
    vi.spyOn(HubClient.save, 'flush').mockImplementation(async () => {
      order.push('flush');
    });
    vi.spyOn(HubClient.save, 'flushKeepalive').mockImplementation(() => {
      order.push('keepalive');
      return true;
    });
    await HubClient.exitToHub();
    expect(order).toEqual(['flush', 'keepalive', 'exit']);
    expect(assign).not.toHaveBeenCalled();
  });

  it('sends the keepalive save when the flush is stuck', async () => {
    await HubClient.init({ sdk: sdkWith(false), hubUrl: '/hub/', visitStarting: false });
    vi.spyOn(HubClient.save, 'flush').mockImplementation(() => new Promise<void>(() => {}));
    const keepalive = vi.spyOn(HubClient.save, 'flushKeepalive');
    vi.useFakeTimers();
    const done = HubClient.exitToHub();
    await vi.advanceTimersByTimeAsync(EXIT_FLUSH_MS + 1);
    await done;
    expect(keepalive).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('feature-detects flushKeepalive: a store without it, or one that throws, still navigates', async () => {
    await HubClient.init({ sdk: sdkWith(false), hubUrl: '/hub/', visitStarting: false });
    const save = HubClient.save as unknown as { store: { flushKeepalive?: () => boolean } };
    const original = save.store.flushKeepalive;
    save.store.flushKeepalive = undefined;
    expect(HubClient.save.flushKeepalive()).toBe(false);
    save.store.flushKeepalive = () => {
      throw new Error('boom');
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(HubClient.save.flushKeepalive()).toBe(false);
    save.store.flushKeepalive = original;
    await HubClient.exitToHub();
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('falls back to plain navigation when the SDK exit throws', async () => {
    await HubClient.init({ sdk: sdkWith(true, vi.fn(() => { throw new Error('boom'); })), hubUrl: '/hub/', visitStarting: false });
    await HubClient.exitToHub();
    expect(assign).toHaveBeenCalledTimes(1);
  });
});
