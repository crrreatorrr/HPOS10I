// The game's connection to the hub, on the vendored @metaverse/hub-sdk.
//
// - Boot: init('hpos10i') redeems the #t= portal ticket (or reuses the tab's
//   session) and reads Relics, Ranked and the loadout. Without a server key,
//   a ticket or a network, the game plays standalone ("offline").
// - Every act start mints a run id (saved first); every act clear played in a
//   live hub session banks the tickets collected as hub Tickets with that id
//   as the idempotency key, so a retry, a reload or a second tab can never pay
//   twice. Clears played standalone (no session) pay nothing, ever: they are
//   not queued for a later visit (owner decision, 2026-12-01). A clear made
//   while a hub visit's init is still pending waits in memory and pays only if
//   that init answers with a live session. Unacked in-session earns are resent
//   after that account's next successful init.
// - A boss arena banks its tickets the first time it is beaten on this save
//   only: replays (the zone select's BOSS button) bank nothing, so the short
//   fight is never the best Ticket source.
// - Every act clear is reported as hpos10i.level_complete {zone, act}: the
//   server grants the HPOS10I Core for Zone 1 Act 1 and pets for later acts.
// - A boss clear is also reported as hpos10i.boss_defeated {boss}. The Life
//   Medal is that grant for boss "deathbot", and only once his fight is in
//   the build. This build does not grant it. The Core grant is unchanged.
//   The answer (SDK 0.9.0) names a Relic it granted (`granted`, or `grantedOther`
//   for an id this SDK does not type) and the pets (`granted_items`): the Relic
//   joins `relics` at once, the pets are kept in `grantedItems`.
// - The act-time board keeps one time per player, so only Zone 1 Act 1 posts
//   to it (a like-for-like time trial; the server ignores unranked runs), and
//   only from a clean run. Times are the attempt clock (GameState.attemptTime).
// - Exit to Hub waits briefly for the cloud save, sends what is still unsynced as a
//   keepalive save (SDK 0.9.0, so it outlives the page) and returns to
//   <hubUrl>#from=hpos10i.
// - With a session, the Ticket balance is read once after init
//   (getTicketBalance) and then follows earn answers. ticketText() is what
//   the hub chrome shows: the balance, or '--' with no session.
//
// - Progress belongs to whoever earned it (src/hub/progress.ts). A page load
//   that starts or resumes a hub visit holds progress in memory (hold) until
//   init answers; a live session gives it to that account (attach, with its
//   cloud save), anything else gives it back to this browser (release).
//
// Writes are fire-and-forget: the SDK's IndexedDB outbox resends each key
// until it is acked.

import { createHubSdk, feedbackTransportFromSdk, hubVisitStarting, type FeedbackTransport, type HubSdk, type GameId } from '@hub-sdk';
import { Difficulty } from '../core/difficulty';
import { shouldGrantLifeMedal } from '../story/defaults';
import { StoryFlags } from '../story/flags';
import { GameState } from '../core/game_state';
import { betterRank, rankFor, type Rank } from '../core/rank';
import { SceneRouter } from '../core/scene_router';
import { MENU_SCENES } from '../core/scenes';
import { Signal } from '../runtime/signal';
import { tree } from '../runtime/tree';
import { HubSave } from './hub_save';
import { pageServerKey } from './server_key';

export const GAME_ID: GameId = 'hpos10i';
export const EVENT_LEVEL_COMPLETE = 'hpos10i.level_complete';
export const EVENT_BOSS_DEFEATED = 'hpos10i.boss_defeated';
export const BOARD_ACT_TIME = 'hpos10i_act_time';
export const BOARD_ZONE = 'z1_retro_rush_hills';
export const BOARD_ACT = 1;
export const EARN_REASON = 'level_end';
/**
 * Most Tickets one level_end earn may carry: the hub's event_rule max_amount
 * for (hpos10i, level_end) (metaverse-hub migration 0007_earn_caps_relic_exchange).
 * A bigger earn is refused with amount_over_rule and pays nothing, so each act
 * banks at most this many, whatever was collected.
 */
export const EARN_MAX_PER_ACT = 20;
/** Earn replies that can never succeed with the same key and body: the earn is dropped. */
const FINAL_EARN_ERRORS = ['idempotency_mismatch', 'unknown_reason', 'bad_amount', 'bad_reason', 'server_reason', 'bad_key'];
/** Longest Exit to Hub waits for the cloud save to flush before it navigates. */
export const EXIT_FLUSH_MS = 500;
/**
 * A hub visit's init that has not answered after this long is treated as unranked (the extras
 * come back and stage starts stop waiting): the SDK's requests have no timeout of their own.
 */
export const VISIT_PENDING_LIMIT_MS = 10_000;
/**
 * A hub visit's init that has not answered after this long is given up for this page load: it
 * plays standalone (progress goes to this browser, a held clear pays nothing) and a late answer
 * is ignored, so no account takes over mid-run. The SDK's requests have no timeout of their own.
 */
export const VISIT_GIVE_UP_MS = 20_000;
/** When a navigation has not unloaded the page after this long, Exit to Hub can be tried again. */
const EXIT_RETRY_MS = 3000;
/** Longest a stage start waits for a hub visit's init (Ranked, Relics) before it starts anyway. */
export const SETTLE_WAIT_MS = 1500;
/** How often the session token is checked for refresh (the SDK refreshes within 5 min of expiry). */
const REFRESH_EVERY_MS = 120_000;

export type Reach = 'offline' | 'pending' | 'ready';

export interface ClearResult {
  zone: string;
  act: number;
  /** Seconds this clear took on the attempt clock (GameState.attemptTime: never rewound). */
  time: number;
  /** The best time saved before this clear (null: the first clear). */
  previousBest: number | null;
  /** True when this clear is the first or beat the saved best. */
  newBest: boolean;
  /** This clear's rank against the act's par (null: the act has no par). */
  rank: Rank | null;
  /** The best rank saved before this clear. */
  previousRank: Rank | null;
  /** True when this clear's rank beat the saved one (or is the first). */
  newRank: boolean;
  /** False when the attempt had a death or a checkpoint restart (its rank is capped at A). */
  clean: boolean;
}

type Payload = Record<string, unknown>;

function errorPayload(err: unknown): Payload {
  const e = err as { code?: unknown; message?: unknown } | null;
  return {
    code: e && e.code ? String(e.code) : 'rejected',
    message: e && e.message ? String(e.message) : String(err),
  };
}

class HubClientImpl {
  readonly stateChanged = new Signal();
  /** An Exit to Hub that never left the page gave the game back: the menu that asked takes input again. */
  readonly exitAbandoned = new Signal();
  reach: Reach = 'offline';
  inSession = false;
  /**
   * True when this page load starts or resumes a hub visit (a portal ticket or a live session):
   * only such a visit can turn out Ranked, so while its init is pending the extras fail closed.
   */
  visitStarting = false;
  /** The hub account playing this visit, only while its session is live. Progress is saved under it. */
  playerId: string | null = null;
  /** Server Ticket balance, mirrored from earn answers (never saved locally). */
  ticketBalance = 0;
  balanceKnown = false;
  ticketsCapLeft = 0;
  /** The last earn answer was a cap refusal. Cleared by every act start and every credit. */
  earnCapped = false;
  /** Relic ids from init and event grants, unknown ids included (SDK 0.9.0 `otherRelics`). */
  relics: string[] = [];
  /** Pets and other items event answers granted this page load (`granted_items`), newest last. */
  grantedItems: string[] = [];
  ranked = false;
  serverLoadout: Record<string, unknown> = {};
  /** Bumped on every state change (RelicLoadout caches on it). */
  revision = 0;
  /**
   * Last earn sent this page load, for the tally ("+N Tickets sent to the hub"). `capped`: the hub
   * refused this earn for its Ticket limit (only this run's own answer sets it).
   */
  lastBanked: { amount: number; acked: boolean; runId?: string; capped?: boolean } | null = null;
  /**
   * The act clear that just happened (null from the next act start): its time,
   * the best time saved before it and whether it beat that. For the tally.
   */
  lastClear: ClearResult | null = null;
  /** Bumped by every balance source, so a slow balance read never overwrites a newer earn answer. */
  private balanceStamp = 0;

  readonly save = new HubSave();
  private sdk: HubSdk | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private wired = false;
  private hubUrl = '/hub/';
  private settleWaiters: (() => void)[] = [];
  private exiting: Promise<void> | null = null;
  private pendingExpired = false;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private giveUpTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped by every init and give-up: an init answer from an older attempt is ignored. */
  private initStamp = 0;
  /** Clears made while the visit's init was pending: they pay only if it answers with a session. */
  private heldEarns: { zone: string; act: number; runId: string; tickets: number }[] = [];
  /** The act ("zone:act") that started while the visit was pending: the only one a late Golden life may go to. */
  private pendingAct = '';
  private exitRetry: ReturnType<typeof setTimeout> | null = null;

  /**
   * Connects to the hub. Pass an SDK in tests; the browser build creates the real one.
   * `visitStarting` (default: a portal ticket or a live session in this tab) holds
   * progress until the account is known.
   */
  async init(opts: { sdk?: HubSdk | null; hubUrl?: string; serverKey?: string; visitStarting?: boolean } = {}): Promise<void> {
    this.save.loadAll();
    this.playerId = null;
    // Before the first scene (boot doesn't wait for the rest of init): a hub
    // visit's progress waits for its account, so nothing lands on the device.
    const visit = opts.visitStarting ?? (typeof window !== 'undefined' && hubVisitStarting(GAME_ID));
    this.visitStarting = visit;
    if (visit) this.save.hold();
    this.showProgress();
    this.hubUrl = opts.hubUrl ?? __HUB_URL__;
    this.wire();
    let sdk = opts.sdk ?? null;
    if (!sdk && typeof window !== 'undefined') {
      // SDK 0.8.0 replays its outbox inside init() and drops writes the server refused for
      // good itself, so one undeliverable queued earn can no longer keep a launch offline.
      try {
        sdk = createHubSdk({ serverUrl: '', serverKey: opts.serverKey ?? pageServerKey(), hubUrl: this.hubUrl });
      } catch (err) {
        console.warn('[Hub] SDK unavailable, playing standalone', err);
      }
    }
    this.sdk = sdk;
    if (!sdk) {
      this.reach = 'offline';
      this.save.release();
      this.changed();
      return;
    }
    this.reach = 'pending';
    this.pendingExpired = false;
    this.heldEarns = [];
    const stamp = ++this.initStamp;
    if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
    this.giveUpTimer = setTimeout(() => {
      this.giveUpTimer = null;
      if (stamp !== this.initStamp || this.reach !== 'pending') return;
      console.warn('[Hub] init did not answer; playing standalone for this page load');
      this.initStamp++;
      this.onInit(false, { code: 'timeout', message: 'hub init timed out' });
    }, VISIT_GIVE_UP_MS);
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (this.reach !== 'pending') return;
      this.pendingExpired = true;
      this.changed();
    }, VISIT_PENDING_LIMIT_MS);
    this.changed();
    let ok = true;
    let payload: Payload;
    try {
      payload = ((await sdk.init(GAME_ID)) as unknown as Payload) ?? {};
    } catch (err) {
      ok = false;
      payload = errorPayload(err);
    }
    // Given up (VISIT_GIVE_UP_MS), shut down or re-initialised meanwhile: this answer is stale.
    if (stamp !== this.initStamp || this.sdk !== sdk) return;
    if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
    this.giveUpTimer = null;
    this.onInit(ok, payload);
  }

  /** Disconnects listeners (tests). */
  shutdown(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
    this.sdk = null;
    this.reach = 'offline';
    this.inSession = false;
    this.visitStarting = false;
    this.exiting = null;
    this.pendingExpired = false;
    this.pendingAct = '';
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
    this.giveUpTimer = null;
    this.initStamp++;
    this.heldEarns = [];
    this.earnCapped = false;
    if (this.exitRetry) clearTimeout(this.exitRetry);
    this.exitRetry = null;
    this.playerId = null;
    this.relics = [];
    this.grantedItems = [];
    this.ranked = false;
    this.serverLoadout = {};
    this.ticketBalance = 0;
    this.balanceKnown = false;
    this.balanceStamp++;
    this.lastBanked = null;
    this.changed();
  }

  /** True while a hub visit's init has not answered: Ranked and the Relics are not known yet. */
  get visitPending(): boolean {
    return this.reach === 'pending' && this.visitStarting && !this.pendingExpired;
  }

  /**
   * Null when nothing is pending; else a promise that settles when the visit's init answers,
   * or after timeoutMs, whichever is first (a stage start waits on it, so Ranked and the
   * Relics are known before the act's item boxes and Golden Sproto's life are decided).
   */
  whenSettled(timeoutMs = SETTLE_WAIT_MS): Promise<void> | null {
    if (!this.visitPending) return null;
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, timeoutMs);
      const waiter = () => done();
      this.settleWaiters.push(waiter);
      const self = this;
      function done(): void {
        clearTimeout(timer);
        const i = self.settleWaiters.indexOf(waiter);
        if (i >= 0) self.settleWaiters.splice(i, 1);
        resolve();
      }
    });
  }

  /** The hub Ticket balance as shown: the number with a session, '--' without one or before it is known. */
  ticketText(): string {
    return this.inSession && this.balanceKnown ? String(Math.max(0, Math.trunc(this.ticketBalance))) : '--';
  }

  /**
   * Reads the server Ticket balance (getTicketBalance). Only with a session: a
   * standalone SDK answers 0, which is not a balance. Read-only; a failure
   * keeps whatever was shown.
   */
  async refreshBalance(): Promise<void> {
    const sdk = this.sdk;
    if (!sdk || !this.inSession) return;
    const stamp = ++this.balanceStamp;
    let res: { balance?: unknown } | null = null;
    try {
      res = (await sdk.getTicketBalance()) as { balance?: unknown } | null;
    } catch (err) {
      console.info('[Hub] balance read failed', errorPayload(err));
      return;
    }
    if (stamp !== this.balanceStamp || this.sdk !== sdk || !this.inSession) return;
    const balance = Number(res?.balance);
    if (!Number.isFinite(balance)) return;
    this.ticketBalance = balance;
    this.balanceKnown = true;
    this.changed();
  }

  /**
   * Back to the hub. Waits for the cloud save to flush (at most EXIT_FLUSH_MS: an account's
   * unsynced progress is also pushed on its next attach), sends whatever is still unsynced as a
   * keepalive save (it outlives the page; a no-op once the flush landed), then navigates once: the SDK's exit
   * when a session is live (it closes the session and navigates itself), else a plain
   * navigation. Navigating twice would abort the save still in flight, so a second press while
   * leaving joins the first. The game stands still meanwhile (the player chose to leave).
   */
  exitToHub(): Promise<void> {
    if (this.exiting) return this.exiting;
    const wasSuspended = tree.suspended;
    tree.suspended = true;
    const leaving = this.leaveForHub().finally(() => {
      // Still here after a while (a blocked navigation): give the game back and allow a retry.
      this.exitRetry = setTimeout(() => {
        this.exitRetry = null;
        if (this.exiting !== leaving) return;
        this.exiting = null;
        tree.suspended = wasSuspended;
        // sdk.exit() ended the SDK session: later clears are standalone and the tally must not
        // claim they were sent. Progress stays with its owner.
        const sdk = this.sdk;
        if (this.inSession && !(sdk && this.hasLiveSession(sdk))) {
          this.inSession = false;
          this.changed();
        }
        this.exitAbandoned.emit();
      }, EXIT_RETRY_MS);
    });
    this.exiting = leaving;
    return leaving;
  }

  private async leaveForHub(): Promise<void> {
    const base = this.hubUrl.replace(/\/+$/, '');
    const target = `${base}/#from=${GAME_ID}`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      this.save.flush().catch(() => undefined),
      new Promise<void>((resolve) => (timer = setTimeout(resolve, EXIT_FLUSH_MS))),
    ]);
    if (timer) clearTimeout(timer);
    this.save.flushKeepalive();
    const sdk = this.sdk;
    if (sdk && this.hasLiveSession(sdk)) {
      try {
        sdk.exit('exit_to_hub');
        return;
      } catch {
        /* fall through to plain navigation */
      }
    }
    try {
      if (typeof window !== 'undefined') window.location.assign(target);
    } catch (err) {
      console.warn('[Hub] could not navigate to the hub', err);
    }
  }

  private hasLiveSession(sdk: HubSdk): boolean {
    try {
      return !!sdk.getSession?.();
    } catch {
      return false;
    }
  }

  /** The saved best time of an act in seconds, or null. */
  bestTime(zone: string, act: number): number | null {
    return this.save.bestTime(zone, act);
  }

  /** The saved best rank of an act, or null. */
  bestRank(zone: string, act: number): Rank | null {
    return this.save.bestRank(zone, act);
  }

  /** True for a save from before acts unlocked by progress: every act stays open. */
  allActsUnlocked(): boolean {
    return this.save.unlockAll;
  }

  /** True when a stage was cleared on this save (acts 1..n, the boss arena n + 1). */
  isCleared(zone: string, stage: number): boolean {
    return this.save.isCleared(zone, stage);
  }

  /**
   * Where the feedback window (ui/feedback.ts) asks whether this player may send, and sends.
   * It follows whichever SDK init() made: none yet answers `offline` (asked again on the next
   * press), standalone answers `standalone`.
   */
  feedbackTransport(): FeedbackTransport {
    return {
      access: async () => {
        if (this.sdk) return feedbackTransportFromSdk(this.sdk).access();
        return { ok: false, reason: this.reach === 'pending' ? 'offline' : 'standalone' };
      },
      submit: async (input) => {
        if (!this.sdk) throw new Error('offline');
        return feedbackTransportFromSdk(this.sdk).submit(input);
      },
    };
  }

  /** The hub URL players return to (shown in the pause menu). */
  get hubTarget(): string {
    return this.hubUrl;
  }

  private changed(): void {
    this.revision++;
    if (!this.visitPending && this.settleWaiters.length > 0) {
      for (const waiter of this.settleWaiters.splice(0)) waiter();
    }
    this.stateChanged.emit();
  }

  private wire(): void {
    if (this.wired) return;
    this.wired = true;
    GameState.levelStarted.connect((zone, act) => this.onLevelStarted(zone, act));
    GameState.levelCompleted.connect(() => this.onLevelCompleted());
    GameState.emeraldWon.connect((zone, act) => this.save.recordEmerald(zone, act));
    // A new owner, another tab's save or a cloud merge: show that progress.
    this.save.subscribe(() => {
      this.showProgress();
      this.changed();
    });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (this.save.watches(e.key)) this.save.refresh();
      });
      window.addEventListener('pagehide', () => void this.save.flush());
    }
  }

  /** GameState shows the emeralds of the save's current owner. */
  private showProgress(): void {
    GameState.showSavedEmeralds(this.save.emeralds);
  }

  /** Gives the visit's progress to the live session's account, or back to this browser. */
  private settleOwner(): void {
    const sdk = this.sdk;
    if (!sdk || !this.playerId) {
      this.save.release();
      return;
    }
    this.save.attach(sdk, this.playerId).catch((err: unknown) => console.warn('[Hub] progress could not attach', err));
  }

  private onInit(ok: boolean, payload: Payload): void {
    const held = this.heldEarns;
    this.heldEarns = [];
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    if (!ok) {
      this.reach = 'offline';
      this.inSession = false;
      this.playerId = null;
      // A clear held while the visit was pending was played without a session: it pays nothing.
      this.save.release();
      this.relics = [];
      this.ranked = false;
      this.serverLoadout = {};
      this.changed();
      return;
    }
    this.reach = 'ready';
    // 0.9.0 keeps Relic ids it does not type in `otherRelics`; they pass through unchanged.
    this.relics = stringList([...listOf(payload.relics), ...listOf(payload.otherRelics)]);
    this.ranked = payload.ranked === true;
    this.serverLoadout = loadoutFrom(payload);
    this.ticketsCapLeft = Number(payload.ticketsCapLeft ?? 0);
    this.inSession = this.readSession();
    // Only a live session's account owns progress: a standalone init also answers a profile.
    const playerId = typeof payload.playerId === 'string' ? payload.playerId : '';
    this.playerId = this.inSession && playerId !== '' ? playerId : null;
    this.settleOwner();
    // Resend only with a session: a no-session call answers with a no-op and
    // must not clear the slot while the outbox may still drain the key.
    if (this.inSession) {
      this.resendPendingEarns();
      // Clears made while this visit's init was pending were played in this session.
      if (this.playerId) for (const h of held) this.sendHeld(h);
      this.startRefresh();
      void this.refreshBalance();
    }
    this.changed();
    // An act that started while the visit was pending (the stage start waits at most
    // SETTLE_WAIT_MS) still gets Golden Sproto's life, once, now that the Relics are known:
    // only that act, and only while it is still being played (not from a menu).
    const act = this.pendingAct;
    this.pendingAct = '';
    if (act !== '' && act === `${GameState.zoneId}:${GameState.act}` && !MENU_SCENES.includes(SceneRouter.currentId)) GameState.grantGoldenLife();
  }

  private readSession(): boolean {
    const info = this.sdk?.getSession?.();
    if (info) return true;
    try {
      const raw = globalThis.sessionStorage?.getItem(`hub:${GAME_ID}:session`);
      return raw !== null && raw !== undefined && raw !== '';
    } catch {
      return false;
    }
  }

  private startRefresh(): void {
    if (this.refreshTimer || !this.sdk?.refreshSession) return;
    this.refreshTimer = setInterval(() => {
      void this.sdk?.refreshSession?.().catch(() => undefined);
    }, REFRESH_EVERY_MS);
  }

  // --- Level hooks -------------------------------------------------------------------

  private onLevelStarted(zone: string, act: number): void {
    this.lastClear = null;
    this.earnCapped = false;
    this.pendingAct = this.visitPending && zone !== '' ? `${zone}:${act}` : '';
    // Respawns keep the attempt; only a fresh start (startLevel) mints a run id.
    if (SceneRouter.freeScene !== '' || zone === '') return;
    if (!this.save.beginAttempt(zone, act)) {
      console.warn('[Hub] level attempt id was not saved; earnTickets will not be sent until it is');
    }
  }

  private onLevelCompleted(): void {
    // Sandboxes and the dev menu set a free scene. Real acts leave it empty.
    if (SceneRouter.freeScene !== '') return;
    const zone = GameState.zoneId;
    const act = GameState.act;
    if (zone === '') return;
    // Boss arenas are stage acts + 1: they bank tickets but are not acts.
    // Times are the attempt clock: a death or a restart never shortens them.
    const timeMs = Math.round(GameState.attemptTime * 1000);
    const timeSec = timeMs / 1000;
    const tickets = Math.trunc(GameState.tickets);
    const zoneDef = SceneRouter.currentZone();
    const isAct = !!zoneDef && act >= 1 && act <= zoneDef.acts.length;
    // A boss beaten before on this save is a replay: it banks nothing.
    const bossReplay = !isAct && !!zoneDef && act === zoneDef.acts.length + 1 && this.save.isCleared(zone, act);
    if (!isAct && zoneDef && act === zoneDef.acts.length + 1) {
      this.save.recordStageClear(zone, act);
      const bossId = zoneDef.boss.startsWith('boss:') ? zoneDef.boss.slice('boss:'.length) : '';
      if (bossId !== '') this.reportBossDefeated(bossId);
    }
    if (isAct) {
      const clean = GameState.cleanRun;
      const par = Difficulty.parFor(zone, act);
      const rank = par === null ? null : rankFor(timeSec, par, clean).rank;
      const previousBest = this.save.bestTime(zone, act);
      const previousRank = this.save.bestRank(zone, act);
      this.save.recordClear(zone, act, timeSec, rank);
      this.lastClear = {
        zone,
        act,
        time: timeSec,
        previousBest,
        newBest: previousBest === null || timeSec < previousBest,
        rank,
        previousRank,
        newRank: betterRank(rank, previousRank),
        clean,
      };
      // The board takes a clean run's honest time only (and only Zone 1 Act 1).
      // This run's own time: the saved best may come from an unclean run or the old rewinding clock.
      if (zone === BOARD_ZONE && act === BOARD_ACT && clean) {
        void this.call(() => this.sdk!.submitScore(BOARD_ACT_TIME, timeSec, { zone, act }));
      }
      // One key per clear: the attempt's run id is part of the id, so two
      // attempts that clear the same act in the same time are two reports.
      if (!this.save.runMatches(zone, act)) this.save.beginAttempt(zone, act);
      const eventKey = this.save.keyFor('relic', `${zone}:${act}:${this.save.currentRunId()}:${timeMs}`);
      const sdk = this.sdk;
      void this.call(async () => {
        const res = await sdk!.reportEvent(EVENT_LEVEL_COMPLETE, { zone, act, time: timeSec }, eventKey);
        if (this.sdk === sdk) this.onEventResult(res as unknown as Payload);
      });
    }
    if (tickets > 0 && !bossReplay) this.bankTickets(zone, act, tickets);
  }

  /**
   * Reports hpos10i.boss_defeated {boss}. The same key is reused per boss, so
   * a replay does not look like a second grant. The Life Medal is recorded
   * only when shouldGrantLifeMedal says this fight drops it.
   */
  reportBossDefeated(bossId: string): void {
    if (shouldGrantLifeMedal(bossId)) StoryFlags.grantLifeMedal();
    const eventKey = this.save.keyFor('boss', bossId);
    const sdk = this.sdk;
    void this.call(async () => {
      await sdk!.reportEvent(EVENT_BOSS_DEFEATED, { boss: bossId }, eventKey);
    });
  }

  /** True when an earn now would be credited: a live SDK session and its account. */
  private canPay(): boolean {
    const sdk = this.sdk;
    return !!sdk && this.inSession && this.playerId !== null && this.hasLiveSession(sdk);
  }

  private bankTickets(zone: string, act: number, tickets: number): void {
    if (!this.save.runMatches(zone, act)) this.save.beginAttempt(zone, act);
    const runId = this.save.currentRunId();
    if (this.reach === 'pending') {
      // The visit may still turn out to be a session: hold the clear until init answers.
      if (!this.heldEarns.some((h) => h.runId === runId)) this.heldEarns.push({ zone, act, runId, tickets });
      return;
    }
    // Standalone play (no live session) never pays, now or later.
    if (!this.canPay()) return;
    this.commitAndSend(runId, tickets);
  }

  private sendHeld(h: { zone: string; act: number; runId: string; tickets: number }): void {
    if (!this.canPay()) return;
    this.commitAndSend(h.runId, h.tickets);
  }

  private commitAndSend(runId: string, tickets: number): void {
    if (runId === this.save.currentRunId() && !this.save.isRunOnDisk() && !this.save.persistRun()) {
      console.warn('[Hub] earn left pending; run id was not saved, so earnTickets was not sent');
      return;
    }
    const existing = this.save.earnRecord(runId);
    const amount = existing ? existing.amount : Math.min(tickets, EARN_MAX_PER_ACT);
    if (!this.save.commitEarn(runId, amount, this.playerId)) {
      console.warn('[Hub] earn left pending; could not save the idempotency key, so earnTickets was not sent');
      return;
    }
    const saved = this.save.earnRecord(runId);
    if (!saved || saved.acked) return;
    this.lastBanked = { amount: saved.amount, acked: false, runId };
    this.sendEarn(runId, saved.amount);
  }

  private resendPendingEarns(): void {
    for (const rec of this.save.unackedEarns(this.playerId)) {
      if (rec.runId === '' || rec.amount <= 0) continue;
      // Earns saved by older builds may be over the per-act maximum: the server
      // refused them without storing anything, so the same key can carry the
      // capped amount.
      const amount = rec.amount > EARN_MAX_PER_ACT ? this.save.capEarn(rec.runId, EARN_MAX_PER_ACT) : rec.amount;
      if (amount > 0) this.sendEarn(rec.runId, amount);
    }
  }

  private sendEarn(runId: string, amount: number): void {
    const sdk = this.sdk;
    if (!sdk) return;
    sdk.earnTickets(amount, EARN_REASON, runId).then(
      (res) => this.onEarn(true, (res ?? {}) as unknown as Payload, runId, sdk),
      (err: unknown) => this.onEarn(false, errorPayload(err), runId, sdk),
    );
  }

  private onEarn(ok: boolean, payload: Payload, runId: string, sdk: HubSdk): void {
    if (!ok) {
      const code = String(payload.code ?? '');
      if (code === 'amount_over_rule') {
        // Refused before anything was stored: retry once with the capped amount, same key.
        const rec = this.save.earnRecord(runId);
        if (rec && !rec.acked && rec.amount > EARN_MAX_PER_ACT) {
          this.sendEarn(runId, this.save.capEarn(runId, EARN_MAX_PER_ACT));
          return;
        }
      }
      // Caps, mismatches and bad requests never succeed on retry.
      if (code === 'amount_over_rule' || FINAL_EARN_ERRORS.includes(code) || code.endsWith('_cap')) {
        this.save.ackEarn(runId);
        console.warn(`[Hub] dropped earn ${runId} (${code}): ${String(payload.message ?? '')}`);
        if (code.endsWith('_cap')) {
          this.earnCapped = true;
          if (this.lastBanked?.runId === runId) this.lastBanked = { ...this.lastBanked, capped: true };
        }
        this.changed();
      }
      return;
    }
    if (!('balance' in payload)) return;
    // Without a live SDK session earnTickets answers {balance: 0, capped: false} and sends
    // nothing (a session that ended, or a failed init that left an old session key in
    // sessionStorage): not a credit, so the earn stays pending and no balance is shown.
    if (!this.hasLiveSession(sdk)) return;
    this.inSession = true;
    this.save.ackEarn(runId);
    this.earnCapped = payload.capped === true;
    if (this.lastBanked?.runId === runId) this.lastBanked = { ...this.lastBanked, acked: true };
    const balance = Number(payload.balance);
    if (Number.isFinite(balance)) {
      this.balanceStamp++;
      this.ticketBalance = balance;
      this.balanceKnown = true;
    } else {
      // Credited, but the answer's balance is not a number: read it from the server instead.
      void this.refreshBalance();
    }
    this.changed();
  }

  /** A level_complete answer: a granted Relic (typed or not) and any granted items. */
  private onEventResult(res: Payload | null | undefined): void {
    if (!res || typeof res !== 'object') return;
    let changed = false;
    for (const id of [res.granted, res.grantedOther]) {
      if (typeof id === 'string' && id !== '' && !this.relics.includes(id)) {
        this.relics = [...this.relics, id];
        changed = true;
      }
    }
    for (const id of listOf(res.granted_items)) {
      if (typeof id === 'string' && id !== '' && !this.grantedItems.includes(id)) {
        this.grantedItems = [...this.grantedItems, id];
        changed = true;
      }
    }
    if (changed) this.changed();
  }

  private async call(fn: () => Promise<unknown>): Promise<void> {
    if (!this.sdk) return;
    try {
      await fn();
    } catch (err) {
      console.info('[Hub] call failed', errorPayload(err));
    }
  }
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const id = String(item);
    if (id !== '' && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * The server's slot choice (body, back), when init carries one. SDK 0.9.0's init (as 0.8.0's)
 * answers `items` as the owned item ids (string[]) and has no loadout yet, so this is empty there and
 * the slots stay a local choice. A top-level `loadout` object is read when a server sends one;
 * `items.loadout` only from the older object-shaped `items`, never off the item list.
 */
export function loadoutFrom(payload: Payload): Record<string, unknown> {
  const plain = (v: unknown): v is Payload => !!v && typeof v === 'object' && !Array.isArray(v);
  if (plain(payload.loadout)) return payload.loadout;
  const items = payload.items;
  if (plain(items) && plain(items.loadout)) return items.loadout;
  return {};
}

export const HubClient = new HubClientImpl();
