// Client-side duplication tests for the hub earn flow (port of
// tests/hub/test_hub_duplication.gd against src/hub/hub_client.ts and
// src/hub/hub_save.ts). The SDK is a double that records every call and
// leaves its promise open until the test answers it, so a case can lose a
// response, fail the transport or return a chosen payload. The local outbox
// is the unacked rows of the write-keys save (Storage, in memory here).
//
// The Ticket -> Verse exchange was removed on purpose (the server refuses
// exchanges for this game), so its cases are gone. New here: every act clear
// reports hpos10i.level_complete with its own key, and only Zone 1 Act 1
// posts to the act-time board.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HubSdk, HubSessionInfo } from '@hub-sdk';
import { Emeralds } from '../../src/core/emeralds';
import { Difficulty } from '../../src/core/difficulty';
import { GameState } from '../../src/core/game_state';
import { Vec2 } from '../../src/runtime/vec2';
import { SceneRouter } from '../../src/core/scene_router';
import { MAIN_SCENE, Scenes } from '../../src/core/scenes';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { BOARD_ACT_TIME, EARN_REASON, EVENT_BOSS_DEFEATED, EVENT_LEVEL_COMPLETE, GAME_ID, HubClient } from '../../src/hub/hub_client';
import { HubSave, LEGACY_PROGRESS_VERSION, migrateProgress } from '../../src/hub/hub_save';
import { memoryStore, SAVE_KEYS, Storage, type KeyValue } from '../../src/hub/storage';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { bankedLineFor } from '../../src/ui/tally/score_tally';
import { Checks } from '../helpers/check';

const ZONE_A = 'z1_retro_rush_hills';
const ZONE_B = 'z2_wizard_academy';

type Call = { method: string; args: unknown[]; resolve: (v: unknown) => void; reject: (e: unknown) => void };

/** Stand-in for the hub SDK: every call is recorded and stays open until the test replies. */
class FakeSdk implements HubSdk {
  readonly calls: Call[] = [];
  /** getSession() answer: a re-init resends pending earns only with a session. */
  sessionOn = true;

  private pend<T>(method: string, args: unknown[]): Promise<T> {
    return new Promise<T>((resolve, reject) => this.calls.push({ method, args, resolve: resolve as (v: unknown) => void, reject }));
  }

  redeemTicket: HubSdk['redeemTicket'] = (input) => this.pend('redeemTicket', [input]);
  init: HubSdk['init'] = (gameId) => this.pend('init', [gameId]);
  reportEvent: HubSdk['reportEvent'] = (eventId, data, key) => this.pend('reportEvent', [eventId, data, key]);
  submitScore: HubSdk['submitScore'] = (boardId, value, meta) => this.pend('submitScore', [boardId, value, meta]);
  earnTickets: HubSdk['earnTickets'] = (amount, reason, key) => this.pend('earnTickets', [amount, reason, key]);
  exchange: HubSdk['exchange'] = (tickets, key) => this.pend('exchange', [tickets, key]);
  spendTickets: HubSdk['spendTickets'] = (shopId, itemId, packs, key) => this.pend('spendTickets', [shopId, itemId, packs, key]);
  sellItem: HubSdk['sellItem'] = (shopId, itemId, packs, key) => this.pend('sellItem', [shopId, itemId, packs, key]);
  getTicketBalance: HubSdk['getTicketBalance'] = () => this.pend('getTicketBalance', []);
  exit(): void {}
  getSession(): HubSessionInfo | null {
    return this.sessionOn ? { token: 'token', playerId: 'player', game: GAME_ID, ranked: false, expiresAt: Date.now() + 3_600_000 } : null;
  }

  of(method: string): Call[] {
    return this.calls.filter((k) => k.method === method);
  }

  earns(): { call: Call; amount: number; reason: string; key: string }[] {
    return this.of('earnTickets').map((call) => ({ call, amount: Number(call.args[0]), reason: String(call.args[1]), key: String(call.args[2]) }));
  }

  ledger(): string {
    return this.calls.map((k) => `${k.method}${JSON.stringify(k.args)}`).join(', ');
  }
}

/** Lets settled promises run their handlers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

async function reply(call: Call, ok: boolean, payload: Record<string, unknown>): Promise<void> {
  if (ok) call.resolve(structuredClone(payload));
  else call.reject(Object.assign(new Error(String(payload.message ?? payload.code)), payload));
  await settle();
}

/** Starts the client on a new SDK double and answers its init. */
async function boot(sessionOn = true, playerId: string | null = 'player'): Promise<FakeSdk> {
  HubClient.shutdown();
  const sdk = new FakeSdk();
  sdk.sessionOn = sessionOn;
  const done = HubClient.init({ sdk, hubUrl: '/hub/' });
  const init = sdk.of('init')[0]!;
  init.resolve({ effects: {}, ticketsCapLeft: 40, ...(playerId ? { playerId } : {}) });
  await done;
  await settle();
  return sdk;
}

/** Re-runs init on the same SDK (the next init of this session). */
async function reinit(sdk: FakeSdk): Promise<void> {
  const done = HubClient.init({ sdk, hubUrl: '/hub/' });
  const inits = sdk.of('init');
  inits[inits.length - 1]!.resolve({ effects: {}, ticketsCapLeft: 40, playerId: 'player' });
  await done;
  await settle();
}

/** A fresh attempt of `zone` act `act` that clears with `tickets`. Returns its earn key. */
function playAttempt(zone: string, act: number, tickets: number, router = true): string {
  if (router) {
    SceneRouter.zoneId = zone;
    SceneRouter.stage = act;
  }
  GameState.startLevel(zone, act);
  const key = HubClient.save.currentRunId();
  if (tickets > 0) {
    GameState.addTickets(tickets);
    GameState.completeLevel();
  }
  return key;
}

function keysData(): Record<string, unknown> {
  return Storage.readJson(SAVE_KEYS.writeKeys);
}

function earnRow(runId: string): Record<string, unknown> {
  const map = keysData().earn_by_run as Record<string, Record<string, unknown>> | undefined;
  return map?.[runId] ?? {};
}

function pendingEarnKeys(): string[] {
  const save = new HubSave();
  save.loadAll();
  return save
    .unackedEarns()
    .map((r) => r.runId)
    .sort();
}

/** A store whose write-keys value can't be written (a blocked save). */
function blockedKeysStore(): KeyValue {
  const inner = memoryStore();
  return {
    getItem: (k) => inner.getItem(k),
    setItem: (k, v) => {
      if (k === SAVE_KEYS.writeKeys) throw new Error('quota');
      inner.setItem(k, v);
    },
    removeItem: (k) => inner.removeItem(k),
  };
}

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.shutdown();
  SceneRouter.freeScene = '';
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
  GameState.resetGame();
  GameState.clearEmeralds();
});

afterEach(() => {
  HubClient.shutdown();
  SceneRouter.freeScene = '';
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
  GameState.resetGame();
  GameState.clearEmeralds();
});

describe('hub earns', () => {
  it('case 1: a rejection acks, credits nothing and is not resent', async () => {
    const c = new Checks();
    // idempotency_mismatch and a daily cap. Any *_cap is terminal, except the session's (case 1b).
    for (const code of ['idempotency_mismatch', 'daily_cap', 'daily_ticket_cap']) {
      Storage.use(memoryStore());
      GameState.resetGame();
      const sdk = await boot();
      const key = playAttempt(ZONE_B, 1, 7);
      const sent = sdk.earns();
      c.eq(sent.length, 1, `${code}: earnTickets sent once before the error (${sdk.ledger()})`);
      if (sent.length === 0) continue;
      c.eq(sent[0]!.key, key, `${code}: sent the attempt key`);
      c.eq(sent[0]!.amount, 7, `${code}: sent the attempt amount`);
      c.eq(sent[0]!.reason, EARN_REASON, `${code}: earn reason`);
      await reply(sent[0]!.call, false, { code, message: code });
      c.eq(HubClient.ticketBalance, 0, `${code}: nothing credited`);
      c.true(!HubClient.balanceKnown, `${code}: balance was not applied`);
      c.eq(pendingEarnKeys().join(), '', `${code}: dropped from pending`);
      c.true(earnRow(key).acked === true, `${code}: pending row is acked in the save`);
      c.eq(Number(earnRow(key).amount), 7, `${code}: acked row keeps the amount`);
      const again = await boot();
      c.eq(again.earns().length, 0, `${code}: re-init resent ${again.ledger()}`);
      c.eq(HubClient.ticketBalance, 0, `${code}: re-init credited nothing`);
      c.true(!HubClient.balanceKnown, `${code}: re-init did not apply a balance`);
    }
    c.done();
  });

  it('case 1b: over the session cap an earn waits, and the next session pays it once', async () => {
    const sdk = await boot();
    const key = playAttempt(ZONE_B, 1, 7);
    await reply(sdk.earns()[0]!.call, false, { code: 'session_ticket_cap', message: 'session_ticket_cap' });
    expect(HubClient.balanceKnown).toBe(false);
    expect(pendingEarnKeys()).toEqual([key]);
    expect(HubClient.lastBanked).toMatchObject({ runId: key, acked: false, capped: true, failure: 'queued' });
    expect(HubClient.clearedTickets()).toBe('waiting');
    expect(bankedLineFor(7, HubClient.lastBanked)).toBe('Visit limit: +7 Tickets next visit');

    const next = await boot();
    const again = next.earns();
    expect(again.map((e) => [e.key, e.amount])).toEqual([[key, 7]]);
    await reply(again[0]!.call, true, { balance: 7, capped: false });
    expect(pendingEarnKeys()).toEqual([]);
    expect((await boot()).earns()).toEqual([]);
  });

  it('case 2: a transport failure resends the same key and credits once', async () => {
    const c = new Checks();
    for (const mode of ['rpc_failed', 'lost']) {
      Storage.use(memoryStore());
      GameState.resetGame();
      const sdk = await boot();
      const key = playAttempt(ZONE_B, 1, 9);
      const first = sdk.earns();
      c.eq(first.length, 1, `${mode}: first send (${sdk.ledger()})`);
      if (first.length === 0) continue;
      c.eq(first[0]!.key, key, `${mode}: first key`);
      c.eq(first[0]!.amount, 9, `${mode}: first amount`);
      // A lost response never settles.
      if (mode === 'rpc_failed') await reply(first[0]!.call, false, { code: 'rpc_failed', message: 'HTTP 503' });
      c.eq(HubClient.ticketBalance, 0, `${mode}: no credit before a success`);
      c.true(!HubClient.balanceKnown, `${mode}: balance unknown before a success`);
      c.eq(pendingEarnKeys().join(), key, `${mode}: earn stays pending`);
      const again = await boot();
      const resent = again.earns();
      c.eq(resent.length, 1, `${mode}: resent on the next init (${again.ledger()})`);
      if (resent.length === 0) continue;
      c.eq(resent[0]!.key, key, `${mode}: resent the same key`);
      c.eq(resent[0]!.amount, 9, `${mode}: resent the same amount`);
      await reply(resent[0]!.call, true, { balance: 9, capped: false });
      c.eq(HubClient.ticketBalance, 9, `${mode}: credited the attempt once`);
      c.true(HubClient.balanceKnown, `${mode}: balance applied once`);
      c.eq(pendingEarnKeys().join(), '', `${mode}: success clears pending`);
      const sendsAfterSuccess = again.earns().length;
      await reinit(again);
      c.eq(again.earns().length, sendsAfterSuccess, `${mode}: the following init on this session does not resend`);
      const later = await boot();
      c.eq(later.earns().length, 0, `${mode}: a later init does not resend (${later.ledger()})`);
      c.true(!HubClient.balanceKnown, `${mode}: the later init does not credit again`);
    }
    c.done();
  });

  it('unacked earns are resent only after a successful init with a session', async () => {
    const c = new Checks();
    const sdk = await boot();
    const key = playAttempt(ZONE_A, 2, 6);
    c.eq(sdk.earns().length, 1, 'sent on the clear');
    // Lost. The next init fails: nothing is resent.
    HubClient.shutdown();
    const failing = new FakeSdk();
    const done = HubClient.init({ sdk: failing, hubUrl: '/hub/' });
    failing.of('init')[0]!.reject(Object.assign(new Error('down'), { code: 'rpc_failed' }));
    await done;
    await settle();
    c.eq(HubClient.reach, 'offline', 'a failed init plays offline');
    c.eq(failing.earns().length, 0, 'a failed init resends nothing');
    // A successful init without a session: still nothing (a no-op answer must not ack).
    const standalone = await boot(false);
    c.eq(standalone.earns().length, 0, `no session: nothing resent (${standalone.ledger()})`);
    c.eq(pendingEarnKeys().join(), key, 'still pending');
    // With a session: resent once, with the same key and amount.
    const live = await boot(true);
    const resent = live.earns();
    c.eq(resent.length, 1, `resent after the next successful init (${live.ledger()})`);
    c.eq(resent[0]?.key, key, 'same key');
    c.eq(resent[0]?.amount, 6, 'same amount');
    c.done();
  });

  it('case 3: both write orders keep both earn keys and credit once', async () => {
    const c = new Checks();
    for (const aFirst of [true, false]) {
      const order = aFirst ? 'A then B' : 'B then A';
      Storage.use(memoryStore());
      GameState.resetGame();
      // Both tabs load the save before either earn is committed.
      const tabA = new HubSave();
      const tabB = new HubSave();
      tabA.loadAll();
      tabB.loadAll();
      c.true(tabA.beginAttempt(ZONE_A, 1), 'tab A beginAttempt');
      c.true(tabB.beginAttempt(ZONE_B, 1), 'tab B beginAttempt');
      const idA = tabA.currentRunId();
      const idB = tabB.currentRunId();
      if (aFirst) {
        c.true(tabA.commitEarn(idA, 11, 'player'), 'tab A commitEarn');
        c.true(tabB.commitEarn(idB, 19, 'player'), 'tab B commitEarn');
      } else {
        c.true(tabB.commitEarn(idB, 19, 'player'), 'tab B commitEarn');
        c.true(tabA.commitEarn(idA, 11, 'player'), 'tab A commitEarn');
      }
      c.eq(Number(earnRow(idA).amount), 11, `${order}: tab A's earn key kept with its amount`);
      c.eq(Number(earnRow(idB).amount), 19, `${order}: tab B's earn key kept with its amount`);
      const sdk = await boot();
      const sent = sdk.earns();
      const byKey = new Map<string, number>();
      for (const row of sent) byKey.set(row.key, (byKey.get(row.key) ?? 0) + 1);
      c.eq(byKey.get(idA) ?? 0, 1, `${order}: key A sent once (${sdk.ledger()})`);
      c.eq(byKey.get(idB) ?? 0, 1, `${order}: key B sent once`);
      c.eq(sent.length, 2, `${order}: one send per attempt`);
      const credited = new Map<string, number>();
      let serverBalance = 0;
      for (const row of sent) {
        if (!credited.has(row.key)) {
          credited.set(row.key, row.amount);
          serverBalance += row.amount;
        }
        await reply(row.call, true, { balance: serverBalance, capped: false });
      }
      c.eq(credited.get(idA), 11, `${order}: attempt A credited once`);
      c.eq(credited.get(idB), 19, `${order}: attempt B credited once`);
      c.eq(HubClient.ticketBalance, 30, `${order}: client balance is the two credits, not a double charge`);
      c.eq(pendingEarnKeys().join(), '', `${order}: both earns acked`);
      const sendsAfter = sdk.earns().length;
      await reinit(sdk);
      c.eq(sdk.earns().length, sendsAfter, `${order}: the next init does not resend either key`);
    }
    c.done();
  });

  it('case 3: an earn ack sticks across a stale second tab', async () => {
    const c = new Checks();
    // Both tabs have seen the unacked row. One acks; the other then saves from
    // its old copy. That write must not clear the ack or change the amount.
    const tabA = new HubSave();
    const tabB = new HubSave();
    tabA.loadAll();
    tabB.loadAll();
    c.true(tabA.beginAttempt(ZONE_A, 1), 'tab A attempt');
    const earnId = tabA.currentRunId();
    c.true(tabA.commitEarn(earnId, 15, 'player'), 'tab A earn');
    tabB.loadAll();
    tabA.ackEarn(earnId);
    c.true(earnRow(earnId).acked === true, 'the ack reached the save before the stale write');
    // B last read the earn before the ack.
    c.true(tabB.beginAttempt(ZONE_B, 2), 'stale tab attempt');
    const staleId = tabB.currentRunId();
    c.true(tabB.commitEarn(staleId, 8, 'player'), 'stale tab earn');
    c.true(earnRow(earnId).acked === true, 'the stale write cleared an earn ack');
    c.eq(Number(earnRow(earnId).amount), 15, 'the stale write changed the acked earn amount');
    c.eq(Number(earnRow(staleId).amount), 8, "the stale tab's own earn key was kept");
    // B acks nothing and rewrites its run again from the old copy: still acked.
    c.true(tabB.persistRun(), 'stale tab rewrote the save');
    c.true(earnRow(earnId).acked === true, 'a stale persistRun cleared the ack');
    // A stale ack of the other key from B also keeps A's ack.
    tabB.ackEarn(staleId);
    c.true(earnRow(earnId).acked === true && earnRow(staleId).acked === true, 'both acks stick');
    const reopened = new HubSave();
    reopened.loadAll();
    c.eq(reopened.unackedEarns().length, 0, 'nothing left to send');
    const sdk = await boot();
    c.eq(sdk.earns().length, 0, `an acked earn was sent again (${sdk.ledger()})`);
    c.done();
  });

  it('case 3: the open earn of a stale tab is credited once and the acked one never resent', async () => {
    const c = new Checks();
    const tabA = new HubSave();
    const tabB = new HubSave();
    tabA.loadAll();
    tabB.loadAll();
    tabA.beginAttempt(ZONE_A, 1);
    const earnId = tabA.currentRunId();
    tabA.commitEarn(earnId, 15, 'player');
    tabB.loadAll();
    tabA.ackEarn(earnId);
    tabB.beginAttempt(ZONE_B, 2);
    const staleId = tabB.currentRunId();
    tabB.commitEarn(staleId, 8, 'player');
    const sdk = await boot();
    const sent = sdk.earns();
    c.eq(sent.filter((r) => r.key === earnId).length, 0, `acked earn was sent again (${sdk.ledger()})`);
    c.eq(sent.filter((r) => r.key === staleId).length, 1, 'the open earn sent once');
    for (const row of sent) if (row.key === staleId) await reply(row.call, true, { balance: row.amount, capped: false });
    c.eq(HubClient.ticketBalance, 8, 'client balance matches that one credit');
    c.done();
  });

  it('case 4: one earn key across restart and respawn', async () => {
    const c = new Checks();
    for (const id of [MAIN_SCENE, ...ZoneRegistry.getZone('test_zone')!.acts]) Scenes.register(id, () => new Node(`Dummy:${id}`));
    const sdk = await boot();
    SceneRouter.startZone('test_zone', 1);
    tree.physicsStep();
    tree.physicsStep();
    const key = HubClient.save.currentRunId();
    c.true(key !== '', 'startZone did not mint an earn key');
    c.eq(sdk.earns().length, 0, 'starting an attempt must not send earnTickets');
    GameState.addTickets(4);
    GameState.restartFromCheckpoint();
    c.eq(HubClient.save.currentRunId(), key, 'restartFromCheckpoint minted a new earn key');
    c.eq(GameState.tickets, 0, 'restart clears the act tickets but not the earn key');
    tree.physicsStep();
    const lives = GameState.lives;
    SceneRouter.respawn();
    tree.physicsStep();
    tree.physicsStep();
    c.eq(GameState.lives, lives - 1, 'respawn did not run');
    c.eq(HubClient.save.currentRunId(), key, 'respawn minted a new earn key');
    c.eq(sdk.earns().length, 0, `respawn sent an earn (${sdk.ledger()})`);
    GameState.addTickets(4);
    GameState.completeLevel();
    const sent = sdk.earns();
    c.eq(sent.length, 1, `one earn for the attempt (${sdk.ledger()})`);
    c.eq(sent[0]?.key, key, 'the earn used the attempt key');
    c.eq(sent[0]?.amount, 4, 'the earn amount is the tickets banked for that attempt');
    // Die, come back, clear again with a different pile. Still the same key.
    tree.physicsStep();
    SceneRouter.respawn();
    tree.physicsStep();
    tree.physicsStep();
    c.eq(HubClient.save.currentRunId(), key, 'respawn after a clear minted a new earn key');
    GameState.addTickets(9);
    GameState.completeLevel();
    const again = sdk.earns();
    c.eq(again.length, 2, `the second clear retries the same pending earn (${sdk.ledger()})`);
    c.eq(again[1]?.key, key, 'the second clear used a new key');
    c.eq(again[1]?.amount, 4, 'the second clear changed the amount');
    c.done();
  });

  it('case 4: commitEarn keeps the first amount', async () => {
    const c = new Checks();
    const sdk = await boot();
    const key = playAttempt(ZONE_B, 1, 5);
    const first = sdk.earns();
    c.eq(first.length, 1, 'first clear sends one earn');
    c.eq(first[0]?.key, key, 'first key');
    c.eq(first[0]?.amount, 5, 'first amount');
    GameState.restartFromCheckpoint();
    GameState.addTickets(12);
    GameState.completeLevel();
    const second = sdk.earns();
    c.eq(second.length, 2, `second clear retries the pending earn (${sdk.ledger()})`);
    c.eq(second[1]?.key, key, 'second clear kept the key');
    c.eq(second[1]?.amount, 5, 'commitEarn replaced the first amount with 12');
    c.eq(Number(earnRow(key).amount), 5, 'the save kept the first amount');
    c.done();
  });

  // HPOS-ON-004: a full browser storage used to leave the earn unsent, silently. The key is the
  // attempt's own run id, kept in memory for this page, so the earn goes once under it.
  it('case 4: a failed persist still sends the earn once, under the attempt id, and says the key was not saved', async () => {
    const c = new Checks();
    Storage.use(blockedKeysStore());
    const sdk = await boot();
    GameState.startLevel(ZONE_B, 1);
    const key = HubClient.save.currentRunId();
    c.true(key !== '', 'the attempt id is minted in memory before the save');
    c.true(!HubClient.save.isRunOnDisk(), 'a blocked save must not count as persisted');
    GameState.addTickets(3);
    GameState.completeLevel();
    const earns = sdk.earns();
    c.eq(earns.length, 1, `one earnTickets for the clear (${sdk.ledger()})`);
    c.eq(earns[0]?.key, key, 'sent under the attempt id');
    c.eq(HubClient.save.currentRunId(), key, 'failed persist minted a replacement earn key');
    c.true(HubClient.lastBanked?.unsaved === true, 'the tally knows the key was not saved');
    c.done();
  });
});

describe('hub reports', () => {
  it('every act clear reports level_complete with its own idempotency key', async () => {
    const c = new Checks();
    const sdk = await boot();
    // Two clears of the same act with the same time, then two other acts.
    playAttempt(ZONE_A, 1, 0);
    GameState.completeLevel();
    playAttempt(ZONE_A, 1, 0);
    GameState.completeLevel();
    playAttempt(ZONE_A, 2, 3);
    playAttempt(ZONE_B, 1, 4);
    const events = sdk.of('reportEvent');
    c.eq(events.length, 4, `one report per act clear (${sdk.ledger()})`);
    for (const e of events) c.eq(e.args[0], EVENT_LEVEL_COMPLETE, 'event id');
    const data = events.map((e) => e.args[1] as { zone: string; act: number });
    c.eq(data.map((d) => `${d.zone}:${d.act}`).join(), `${ZONE_A}:1,${ZONE_A}:1,${ZONE_A}:2,${ZONE_B}:1`, 'zone and act of each clear');
    const keys = events.map((e) => String(e.args[2]));
    c.eq(new Set(keys).size, 4, `each clear has its own key (${keys.join(', ')})`);
    for (const k of keys) c.true(/^[0-9a-f-]{36}$/.test(k), `a UUID key (${k})`);
    c.done();
  });

  it('a boss arena clear banks tickets but is not an act', async () => {
    const c = new Checks();
    const sdk = await boot();
    const zone = ZoneRegistry.getZone(ZONE_A)!;
    playAttempt(ZONE_A, zone.acts.length + 1, 5);
    c.eq(sdk.of('reportEvent').filter((e) => e.args[0] === EVENT_LEVEL_COMPLETE).length, 0, 'no level_complete for the boss arena');
    c.eq(sdk.of('reportEvent').filter((e) => e.args[0] === EVENT_BOSS_DEFEATED).length, 1, 'one boss_defeated');
    c.eq((sdk.of('reportEvent').find((e) => e.args[0] === EVENT_BOSS_DEFEATED)?.args[1] as { boss: string }).boss, 'rug_pull', 'boss id');
    c.eq(sdk.of('submitScore').length, 0, 'no act time for the boss arena');
    c.eq(sdk.earns().length, 1, 'its tickets are banked');
    c.done();
  });

  it('a boss beaten before on this save banks nothing on a replay, and a failed attempt never pays', async () => {
    const c = new Checks();
    const sdk = await boot();
    const zone = ZoneRegistry.getZone(ZONE_A)!;
    const boss = zone.acts.length + 1;
    // A failed attempt (never cleared) and a game-over retry: two fresh ids, no earn.
    const failed = playAttempt(ZONE_A, boss, 0);
    GameState.addTickets(5);
    const retried = playAttempt(ZONE_A, boss, 0);
    c.true(failed !== retried, 'a retry is a fresh attempt with its own id');
    c.eq(sdk.earns().length, 0, 'an attempt that is not cleared sends nothing');
    // The first clear banks, once, under the retry's id.
    GameState.addTickets(5);
    GameState.completeLevel();
    c.eq(sdk.earns().length, 1, 'the first boss clear banks');
    c.eq(sdk.earns()[0]?.key, retried, 'under the clearing attempt id');
    c.eq(Number(earnRow(failed).amount ?? 0), 0, 'the failed attempt id never got an earn');
    c.true(HubClient.isCleared(ZONE_A, boss), 'the boss clear is saved');
    // Replays (the zone select BOSS button, or a later run): nothing more.
    playAttempt(ZONE_A, boss, 9);
    playAttempt(ZONE_A, boss, 20);
    c.eq(sdk.earns().length, 1, `a boss replay banks nothing (${sdk.ledger()})`);
    c.eq(pendingEarnKeys().length, 1, 'and saves no earn row');
    // Another zone's boss is its own first clear.
    playAttempt(ZONE_B, ZoneRegistry.getZone(ZONE_B)!.acts.length + 1, 3);
    c.eq(sdk.earns().length, 2, 'another boss banks its first clear');
    c.done();
  });

  it('remembers the clear for the tally: the time, the best before it and whether it beat it', async () => {
    await boot();
    playAttempt(ZONE_A, 2, 0);
    expect(HubClient.lastClear).toBeNull();
    GameState.attemptTime = 50;
    GameState.completeLevel();
    // Par for Zone 1 Act 2 is read from the curve: 50 s is well under 0.7 of it.
    expect(HubClient.lastClear).toEqual({ zone: ZONE_A, act: 2, time: 50, previousBest: null, newBest: true, rank: 'S', previousRank: null, newRank: true, clean: true });
    expect(HubClient.bestRank(ZONE_A, 2)).toBe('S');
    expect(HubClient.bestTime(ZONE_A, 2)).toBe(50);
    playAttempt(ZONE_A, 2, 0);
    expect(HubClient.lastClear).toBeNull();
    GameState.attemptTime = 61.5;
    GameState.completeLevel();
    expect(HubClient.lastClear).toMatchObject({ zone: ZONE_A, act: 2, time: 61.5, previousBest: 50, newBest: false, previousRank: 'S', newRank: false });
    expect(HubClient.bestTime(ZONE_A, 2)).toBe(50);
    playAttempt(ZONE_A, 2, 0);
    GameState.attemptTime = 44;
    GameState.completeLevel();
    expect(HubClient.lastClear).toMatchObject({ previousBest: 50, newBest: true });
    expect(HubClient.bestTime(ZONE_A, 2)).toBe(44);
  });

  it('times and ranks use the attempt clock: a death adds the lost segment, caps the rank at A and keeps the run off the board', async () => {
    const sdk = await boot();
    const par = Difficulty.parFor(ZONE_A, 1)!;
    SceneRouter.zoneId = ZONE_A;
    SceneRouter.stage = 1;
    GameState.startLevel(ZONE_A, 1);
    // 20 s to a checkpoint, 10 s more, then a death: the HUD clock rewinds, the attempt clock does not.
    GameState.tick(20);
    GameState.setCheckpoint(new Vec2(100, 0));
    GameState.tick(10);
    GameState.restartFromCheckpoint();
    expect(GameState.levelTime).toBe(20);
    expect(GameState.attemptTime).toBe(30);
    expect(GameState.cleanRun).toBe(false);
    GameState.tick(5);
    GameState.completeLevel();
    expect(GameState.levelTime).toBe(25);
    expect(HubClient.lastClear).toMatchObject({ time: 35, clean: false, rank: 'A', newBest: true });
    expect(35 / par).toBeLessThan(0.7); // S pace, capped at A by the death
    expect(HubClient.bestTime(ZONE_A, 1)).toBe(35);
    expect(HubClient.bestRank(ZONE_A, 1)).toBe('A');
    expect(sdk.of('submitScore').length).toBe(0);
    const event = sdk.of('reportEvent')[0]!.args[1] as { time: number };
    expect(event.time).toBe(35);
    // A clean run at the same pace earns the S and posts.
    GameState.startLevel(ZONE_A, 1);
    expect(GameState.attemptTime).toBe(0);
    expect(GameState.cleanRun).toBe(true);
    GameState.tick(34);
    GameState.completeLevel();
    expect(HubClient.lastClear).toMatchObject({ time: 34, clean: true, rank: 'S', previousRank: 'A', newRank: true, previousBest: 35, newBest: true });
    expect(sdk.of('submitScore').length).toBe(1);
    expect(sdk.of('submitScore')[0]!.args[1]).toBe(34);
    // A slower clean run posts its own time, never the saved best (which an unclean or older run may have set).
    GameState.startLevel(ZONE_A, 1);
    GameState.tick(40);
    GameState.completeLevel();
    expect(sdk.of('submitScore').length).toBe(2);
    expect(sdk.of('submitScore')[1]!.args[1]).toBe(40);
    expect(HubClient.bestTime(ZONE_A, 1)).toBe(34);
  });

  it('only Zone 1 Act 1 submits the act-time score', async () => {
    const c = new Checks();
    const sdk = await boot();
    playAttempt(ZONE_A, 1, 0);
    GameState.attemptTime = 61.25;
    GameState.completeLevel();
    playAttempt(ZONE_A, 2, 2);
    playAttempt(ZONE_B, 1, 2);
    playAttempt(ZONE_B, 2, 2);
    playAttempt('test_zone', 1, 2);
    const scores = sdk.of('submitScore');
    c.eq(scores.length, 1, `one score, for Zone 1 Act 1 (${sdk.ledger()})`);
    c.eq(scores[0]?.args[0], BOARD_ACT_TIME, 'board');
    c.eq(scores[0]?.args[1], 61.25, 'the act time in seconds');
    c.eq(JSON.stringify(scores[0]?.args[2]), JSON.stringify({ zone: ZONE_A, act: 1 }), 'meta');
    // A slower clean clear posts its own time.
    playAttempt(ZONE_A, 1, 0);
    GameState.attemptTime = 70;
    GameState.completeLevel();
    c.eq(sdk.of('submitScore')[1]?.args[1], 70, "this run's own time (the board keeps the best)");
    c.done();
  });

  it('clears in a sandbox report nothing', async () => {
    const sdk = await boot();
    SceneRouter.freeScene = 'playground:physics';
    GameState.startLevel('', 1);
    GameState.addTickets(5);
    GameState.completeLevel();
    playAttempt(ZONE_A, 1, 5);
    // The boot's balance read is not a report.
    expect(sdk.calls.filter((k) => k.method !== 'init' && k.method !== 'getTicketBalance')).toEqual([]);
  });

  it('offline: no SDK, nothing sent, and the clear never pays later either (standalone pays no Tickets)', async () => {
    const c = new Checks();
    await HubClient.init({ sdk: null, hubUrl: '/hub/' });
    c.eq(HubClient.reach, 'offline', 'offline without an SDK');
    playAttempt(ZONE_A, 1, 4);
    c.eq(pendingEarnKeys().join(), '', 'nothing queued for a later session');
    const sdk = await boot();
    c.eq(sdk.earns().length, 0, `nothing sent at the next session (${sdk.ledger()})`);
    c.done();
  });
});

// --- Progress save: version 1 and emeralds (HPOS-DEC-02) -------------------------------
// Since the per-account store, the old `hpos10i/progress.json` (v0..v2) is read into the
// device copy (SAVE_KEYS.progress, v3) and never written again.

function progressData(): Record<string, unknown> {
  return Storage.readJson(SAVE_KEYS.progress);
}

describe('progress save (v2: emeralds, ranks)', () => {
  it('migrates an old unversioned blob (v0) and a v1 blob to v2 with no emeralds lost and no ranks yet', () => {
    expect(LEGACY_PROGRESS_VERSION).toBe(2);
    const old = { cleared: [`${ZONE_A}:1`], best_times: { [`${ZONE_A}:1`]: 42.5 } };
    expect(migrateProgress(structuredClone(old))).toEqual({ ...old, v: 2, emeralds: [], best_ranks: {}, unlock_all: true });
    // A non-number version reads as v0 too.
    expect(migrateProgress({ v: 'x', cleared: [] })).toMatchObject({ v: 2, emeralds: [], best_ranks: {}, unlock_all: true });
    // v1 keeps everything it had.
    const v1 = { v: 1, cleared: [`${ZONE_A}:1`], best_times: { [`${ZONE_A}:1`]: 42.5 }, emeralds: [Emeralds.key(ZONE_A, 1)] };
    expect(migrateProgress(structuredClone(v1))).toEqual({ ...v1, v: 2, best_ranks: {}, unlock_all: true });
    // Junk where the ranks should be is tolerated.
    Storage.writeJson(SAVE_KEYS.legacyProgress, { v: 2, cleared: [], best_times: {}, emeralds: [], best_ranks: { [`${ZONE_A}:1`]: 'Z', [`${ZONE_A}:2`]: 'B', x: 3 } });
    const junk = new HubSave();
    junk.loadAll();
    expect(junk.bestRank(ZONE_A, 1)).toBeNull();
    expect(junk.bestRank(ZONE_A, 2)).toBe('B');
    Storage.use(memoryStore());
    Storage.writeJson(SAVE_KEYS.legacyProgress, { v: 2, cleared: [], best_times: {}, emeralds: [], best_ranks: 7 });
    junk.loadAll();
    expect(junk.bestRanks.size).toBe(0);
    Storage.use(memoryStore());
    Storage.writeJson(SAVE_KEYS.legacyProgress, old);
    const save = new HubSave();
    save.loadAll();
    expect(save.isCleared(ZONE_A, 1)).toBe(true);
    expect(save.bestTime(ZONE_A, 1)).toBe(42.5);
    expect(save.emeralds.size).toBe(0);
    // The next write stores it in the device copy (v3); a rank is kept only when it is the better one.
    save.recordClear(ZONE_A, 2, 50, 'B');
    save.recordClear(ZONE_A, 2, 60, 'C');
    expect(Storage.readJson(SAVE_KEYS.legacyProgress)).toEqual(old);
    expect(progressData()).toEqual({
      v: 3,
      cleared: [`${ZONE_A}:1`, `${ZONE_A}:2`],
      best_times: { [`${ZONE_A}:1`]: 42.5, [`${ZONE_A}:2`]: 50 },
      best_ranks: { [`${ZONE_A}:2`]: 'B' },
      emeralds: [],
      unlock_all: true,
    });
    save.recordClear(ZONE_A, 2, 70, 'S');
    expect(save.bestRank(ZONE_A, 2)).toBe('S');
    expect(save.bestTime(ZONE_A, 2)).toBe(50);
  });

  it('a save from before v2 keeps every act open; a new save does not get the flag', () => {
    // v0 with only Zone 3 Act 2 cleared, and v1 with two scattered clears: both had every act open.
    for (const old of [
      { cleared: ['z3_capital_mansion:2'], best_times: {} },
      { v: 1, cleared: [`${ZONE_A}:1`, 'z3_capital_mansion:1'], best_times: {}, emeralds: [] },
    ]) {
      Storage.use(memoryStore());
      Storage.writeJson(SAVE_KEYS.legacyProgress, old);
      const save = new HubSave();
      save.loadAll();
      expect(save.unlockAll).toBe(true);
      // It survives the next write and a reload, and another tab's write.
      save.recordClear(ZONE_B, 1, 99, 'C');
      expect(progressData().unlock_all).toBe(true);
      const again = new HubSave();
      again.loadAll();
      expect(again.unlockAll).toBe(true);
    }
    // No save at all: a new player, progress-based unlocking.
    Storage.use(memoryStore());
    const fresh = new HubSave();
    fresh.loadAll();
    expect(fresh.unlockAll).toBe(false);
    fresh.recordClear(ZONE_A, 1, 50, 'B');
    expect(progressData()).toMatchObject({ v: 3, unlock_all: false });
    const reopened = new HubSave();
    reopened.loadAll();
    expect(reopened.unlockAll).toBe(false);
    // A tab that loaded before an old save appeared (the Godot import, an old build's tab)
    // takes the flag on its next write.
    Storage.use(memoryStore());
    const tabA = new HubSave();
    tabA.loadAll();
    expect(tabA.unlockAll).toBe(false);
    Storage.writeJson(SAVE_KEYS.legacyProgress, { v: 1, cleared: [`${ZONE_A}:1`], best_times: {}, emeralds: [] });
    tabA.recordClear(ZONE_A, 2, 70);
    expect(progressData().unlock_all).toBe(true);
    expect(tabA.unlockAll).toBe(true);
  });

  it('save and load round trip: emeralds, cleared acts and best times; junk keys are dropped', () => {
    const save = new HubSave();
    save.loadAll();
    save.recordClear(ZONE_A, 1, 30);
    save.recordEmerald(ZONE_A, 1);
    save.recordEmerald(ZONE_B, 2);
    save.recordEmerald('test_zone', 1); // no emerald there: ignored
    expect(progressData()).toMatchObject({ v: 3, emeralds: [Emeralds.key(ZONE_A, 1), Emeralds.key(ZONE_B, 2)].sort() });
    const reopened = new HubSave();
    reopened.loadAll();
    expect([...reopened.emeralds].sort()).toEqual([Emeralds.key(ZONE_A, 1), Emeralds.key(ZONE_B, 2)].sort());
    expect(reopened.bestTime(ZONE_A, 1)).toBe(30);
    Storage.writeJson(SAVE_KEYS.progress, { v: 2, cleared: [], best_times: {}, best_ranks: {}, emeralds: [Emeralds.key(ZONE_A, 2), 'nope:9', 7] });
    reopened.loadAll();
    expect([...reopened.emeralds]).toEqual([Emeralds.key(ZONE_A, 2)]);
  });

  it('a reload keeps the emeralds: they are saved when won and loaded at boot', async () => {
    await boot(true, null);
    playAttempt(ZONE_A, 1, 5);
    playAttempt(ZONE_B, 2, 5);
    expect(GameState.emeraldCount()).toBe(2);
    expect(progressData().emeralds).toEqual([Emeralds.key(ZONE_A, 1), Emeralds.key(ZONE_B, 2)].sort());
    // A page reload: memory is gone, the save is not.
    HubClient.shutdown();
    GameState.resetGame();
    GameState.clearEmeralds();
    expect(GameState.emeraldCount()).toBe(0);
    await boot(true, null);
    expect(GameState.emeraldCount()).toBe(2);
    expect(GameState.hasEmerald(ZONE_A, 1)).toBe(true);
    expect(GameState.hasEmerald(ZONE_B, 2)).toBe(true);
    // Clearing an act again doesn't win it again.
    playAttempt(ZONE_A, 1, 5);
    expect(GameState.emeraldJustWon).toBe(false);
  });

  it('a new run (game over -> resetGame) keeps the saved emeralds, like cleared acts', async () => {
    await boot(true, null);
    playAttempt(ZONE_A, 1, 5);
    GameState.resetGame();
    expect(GameState.hasEmerald(ZONE_A, 1)).toBe(true);
    expect(HubClient.save.isCleared(ZONE_A, 1)).toBe(true);
    expect(progressData().emeralds).toEqual([Emeralds.key(ZONE_A, 1)]);
  });

  it('two tabs: an emerald won in one is not lost when the other writes', () => {
    const tabA = new HubSave();
    const tabB = new HubSave();
    tabA.loadAll();
    tabB.loadAll();
    tabA.recordEmerald(ZONE_A, 1);
    tabB.recordEmerald(ZONE_B, 1);
    tabB.recordClear(ZONE_B, 1, 20);
    expect(progressData().emeralds).toEqual([Emeralds.key(ZONE_A, 1), Emeralds.key(ZONE_B, 1)].sort());
  });

  it('two tabs: clears, the lower time and the better rank of each survive the other\'s write', () => {
    const tabA = new HubSave();
    const tabB = new HubSave();
    tabA.loadAll();
    tabB.loadAll();
    tabA.recordClear(ZONE_A, 1, 40, 'A');
    tabB.recordClear(ZONE_A, 1, 55, 'S'); // slower but clean: a better rank
    tabB.recordClear(ZONE_B, 1, 90, 'C');
    tabA.recordClear(ZONE_A, 2, 70, 'B');
    expect(progressData()).toMatchObject({
      cleared: [`${ZONE_A}:1`, `${ZONE_A}:2`, `${ZONE_B}:1`],
      best_times: { [`${ZONE_A}:1`]: 40, [`${ZONE_A}:2`]: 70, [`${ZONE_B}:1`]: 90 },
      best_ranks: { [`${ZONE_A}:1`]: 'S', [`${ZONE_A}:2`]: 'B', [`${ZONE_B}:1`]: 'C' },
    });
    const reopened = new HubSave();
    reopened.loadAll();
    expect(reopened.bestRank(ZONE_A, 1)).toBe('S');
    expect(reopened.bestTime(ZONE_A, 1)).toBe(40);
  });

  it('an old save, even from a newer version, is read but never rewritten', () => {
    const future = { v: 3, cleared: [`${ZONE_A}:1`], best_times: {}, emeralds: [Emeralds.key(ZONE_A, 1)], extra: true };
    Storage.writeJson(SAVE_KEYS.legacyProgress, future);
    const save = new HubSave();
    save.loadAll();
    expect(save.emeralds.has(Emeralds.key(ZONE_A, 1))).toBe(true);
    save.recordClear(ZONE_A, 2, 10);
    save.recordEmerald(ZONE_A, 2);
    expect(Storage.readJson(SAVE_KEYS.legacyProgress)).toEqual(future);
    expect(progressData()).toMatchObject({ cleared: [`${ZONE_A}:1`, `${ZONE_A}:2`], emeralds: [Emeralds.key(ZONE_A, 1), Emeralds.key(ZONE_A, 2)] });
  });
});

describe('hub SDK 0.9.0 answers', () => {
  it('passes Relic ids this SDK does not type (otherRelics) through to relics', async () => {
    HubClient.shutdown();
    const sdk = new FakeSdk();
    const done = HubClient.init({ sdk, hubUrl: '/hub/' });
    sdk.of('init')[0]!.resolve({ effects: {}, ticketsCapLeft: 40, relics: ['genesis_shard'], otherRelics: ['future_relic', 'genesis_shard'] });
    await done;
    await settle();
    expect(HubClient.relics).toEqual(['genesis_shard', 'future_relic']);
  });

  it('takes a level_complete answer: the Relic granted (typed or not) and its granted_items', async () => {
    const sdk = await boot();
    playAttempt(ZONE_A, 1, 0);
    GameState.completeLevel();
    await settle();
    const before = HubClient.revision;
    await reply(sdk.of('reportEvent')[0]!, true, { granted: 'genesis_shard', granted_items: ['pet_a', '', 7, 'pet_a'] });
    expect(HubClient.relics).toEqual(['genesis_shard']);
    expect(HubClient.grantedItems).toEqual(['pet_a']);
    expect(HubClient.revision).toBeGreaterThan(before);
    playAttempt(ZONE_A, 2, 0);
    GameState.completeLevel();
    await reply(sdk.of('reportEvent')[1]!, true, { grantedOther: 'future_relic', granted_items: ['pet_b'] });
    expect(HubClient.relics).toEqual(['genesis_shard', 'future_relic']);
    expect(HubClient.grantedItems).toEqual(['pet_a', 'pet_b']);
    // An older server's empty answer changes nothing.
    playAttempt(ZONE_B, 1, 0);
    GameState.completeLevel();
    await settle();
    const rev = HubClient.revision;
    await reply(sdk.of('reportEvent')[2]!, true, {});
    expect(HubClient.revision).toBe(rev);
  });

  it('drops an answer that arrives after the SDK changed', async () => {
    const sdk = await boot();
    playAttempt(ZONE_A, 1, 0);
    GameState.completeLevel();
    const call = sdk.of('reportEvent')[0]!;
    await boot();
    await reply(call, true, { granted: 'genesis_shard', granted_items: ['pet_a'] });
    expect(HubClient.relics).toEqual([]);
    expect(HubClient.grantedItems).toEqual([]);
  });
});

// --- Ticket QA (2026-12): earn answers the game must not take at face value -------------

describe('hub earn answers (ticket QA)', () => {
  it('an earn answer with a non-numeric balance acks the earn but never shows NaN', async () => {
    const c = new Checks();
    const sdk = await boot();
    const key = playAttempt(ZONE_A, 2, 5);
    const sent = sdk.earns();
    c.eq(sent.length, 1, `sent once (${sdk.ledger()})`);
    await reply(sent[0]!.call, true, { balance: 'not-a-number', capped: false });
    c.true(earnRow(key).acked === true, 'the server answered success: the earn is acked');
    c.true(HubClient.ticketText() !== 'NaN', `chip text is ${HubClient.ticketText()}`);
    c.true(Number.isFinite(HubClient.ticketBalance), 'balance stays a number');
    c.true(HubClient.lastBanked?.acked === true, 'the tally knows the earn landed');
    // The balance is read again from the server instead.
    const reads = sdk.of('getTicketBalance');
    c.true(reads.length >= 2, `the balance is re-read after the bad answer (${reads.length} reads)`);
    await reply(reads[reads.length - 1]!, true, { balance: 42 });
    c.eq(HubClient.ticketText(), '42', 'the re-read balance is shown');
    c.done();
  });

  it("a clear after the SDK session ended (an Exit to Hub that never left) is standalone: nothing is sent or queued", async () => {
    const c = new Checks();
    // A live visit whose session then ends inside the SDK (an Exit to Hub that never left the
    // page): the SDK answers earnTickets with {balance: 0, capped: false} and sends nothing.
    const sdk = await boot();
    c.true(HubClient.inSession, 'in session');
    sdk.sessionOn = false;
    const key = playAttempt(ZONE_A, 2, 5);
    c.eq(sdk.earns().length, 0, `no earn sent without a live session (${sdk.ledger()})`);
    c.true(earnRow(key).amount === undefined, 'nothing saved to pay later');
    c.eq(pendingEarnKeys().join(), '', 'nothing pending');
    c.true(HubClient.lastBanked === null, 'the tally shows no Ticket line');
    c.done();
  });

  it('a stale session key left in sessionStorage does not turn a no-op answer into a credit', async () => {
    const c = new Checks();
    const store = globalThis as { sessionStorage?: Storage | { getItem(k: string): string | null } };
    const had = Object.prototype.hasOwnProperty.call(store, 'sessionStorage');
    const prev = store.sessionStorage;
    const items: Record<string, string> = { [`hub:${GAME_ID}:session`]: '{"token":"old"}' };
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: { getItem: (k: string) => items[k] ?? null, setItem: (k: string, v: string) => (items[k] = v), removeItem: (k: string) => delete items[k] },
    });
    try {
      // A portal ticket whose redeem failed: init rejects, the SDK has no session, the old key stays.
      HubClient.shutdown();
      const sdk = new FakeSdk();
      sdk.sessionOn = false;
      const done = HubClient.init({ sdk, hubUrl: '/hub/' });
      sdk.of('init')[0]!.reject(Object.assign(new Error('down'), { code: 'rpc_failed' }));
      await done;
      await settle();
      c.eq(HubClient.reach, 'offline', 'offline after the failed init');
      playAttempt(ZONE_A, 2, 5);
      c.eq(sdk.earns().length, 0, 'nothing sent');
      c.eq(pendingEarnKeys().join(), '', 'nothing queued');
      c.true(!HubClient.inSession, 'not shown as in session');
      c.eq(HubClient.ticketText(), '--', 'the chip shows -- rather than a 0 balance');
    } finally {
      if (had) Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: prev });
      else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    }
    c.done();
  });
});

describe('a hub visit whose init times out (SDK 0.12.0 requestTimeoutMs)', () => {
  afterEach(() => {
    HubClient.shutdown();
  });

  it('plays standalone: progress goes to this browser, a held clear pays nothing, a boss stays cleared', async () => {
    HubClient.shutdown();
    const sdk = new FakeSdk();
    const done = HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: true });
    expect(HubClient.save.owner().kind).toBe('pending');
    // Zone 1's boss arena beaten while the init hangs.
    const boss = ZoneRegistry.getZone(ZONE_A)!.acts.length + 1;
    playAttempt(ZONE_A, boss, 6);
    expect(sdk.earns().length).toBe(0);
    // The SDK gives up on the hung server.
    sdk.of('init')[0]!.reject(Object.assign(new Error('request timed out'), { code: 'timeout', retryable: true }));
    await done;
    await settle();
    expect(HubClient.reach).toBe('offline');
    expect(HubClient.save.owner().kind).toBe('device');
    // Durable: a reload (a fresh save on the same storage) still has the boss cleared.
    const reopened = new HubSave();
    reopened.loadAll();
    expect(reopened.isCleared(ZONE_A, boss)).toBe(true);
    expect(sdk.earns().length).toBe(0);
    expect(pendingEarnKeys()).toEqual([]);
  });

  it("an SDK 0.12.0 no-session earn answer ({ok: false, reason: 'no_session'}) is never a credit", async () => {
    const sdk = await boot();
    const key = playAttempt(ZONE_A, 1, 5);
    const e = sdk.earns().find((x) => x.key === key)!;
    await reply(e.call, true, { ok: false, reason: 'no_session', balance: 0, capped: false });
    expect(earnRow(key).acked).not.toBe(true);
    expect(HubClient.lastBanked?.acked).not.toBe(true);
    expect(HubClient.balanceKnown).toBe(false);
  });
});

describe('the tally Ticket limit line', () => {
  it("an older earn's cap refusal never marks this clear's earn, and an act start clears the flag", async () => {
    const sdk = await boot();
    const first = playAttempt(ZONE_A, 1, 5);
    const second = playAttempt(ZONE_A, 2, 7);
    const byKey = new Map(sdk.earns().map((e) => [e.key, e]));
    await reply(byKey.get(first)!.call, false, { code: 'daily_cap', message: 'cap' });
    expect(HubClient.earnCapped).toBe(true);
    expect(HubClient.lastBanked?.runId).toBe(second);
    expect(HubClient.lastBanked?.capped).not.toBe(true);
    GameState.startLevel(ZONE_A, 1);
    expect(HubClient.earnCapped).toBe(false);
    await reply(byKey.get(second)!.call, false, { code: 'session_cap', message: 'cap' });
    expect(HubClient.lastBanked?.capped).toBe(true);
  });
});
