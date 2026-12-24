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
//   while a hub visit's init is still pending waits in memory (its earn, its
//   reports and its board time) and counts only if that init answers with a
//   live session. Unacked in-session earns are resent after that account's
//   next successful init.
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
// - An account whose save has every emerald gets this game's own item (SDK 0.17.0,
//   emerald_reward.ts). It is asked for on every change of the save, not only at a clear.
// - The act-time board keeps one time per player, so only Zone 1 Act 1 posts
//   to it (a like-for-like time trial), and only from a clean run. Times are the
//   attempt clock (GameState.attemptTime). The server files a Ranked session's time
//   on the Ranked board (variant "") and any other session's on a separate "open"
//   board (accounts with an email only; a guest's is not stored). A post that got no
//   answer is saved and sent on the account's next visit of the same kind.
// - Exit to Hub waits briefly for writes still on their way (earn, reports, board
//   time) and for the cloud save, sends what is still unsynced as a
//   keepalive save (SDK 0.9.0, so it outlives the page) and returns to
//   <hubUrl>#from=hpos10i. That save names the cloud version this copy last synced with
//   (SDK 0.13.0): after a slow read, a newer save from another device is not written over.
// - What the player is told is what happened (HPOS-ON-004/005): the tally says an earn was
//   sent only once the hub acked it, and otherwise that it is on its way, waits for the next
//   visit (offline, over the session's Ticket cap, or this visit ended), was refused, or could not be kept because browser
//   storage failed. A full storage no longer stops the earn: its key stays in memory for this
//   page (the SDK's outbox keeps the queued write). The hub chrome shows a visit that ended
//   (or never connected), saves this browser does not keep (HubSave.savingOff) and a cloud
//   save that is not synced (HubSave.cloudIssue).
// - Back online (the `online` event), this page resends its own unacked earns (with the same
//   keys) and an act-time post that got no answer.
// - With a session, the Ticket balance is read once after init
//   (getTicketBalance) and then follows earn answers. ticketText() is what
//   the hub chrome shows: the balance, or '--' with no session.
//
// - Progress belongs to whoever earned it (src/hub/progress.ts). A page load
//   that starts or resumes a hub visit holds progress in memory (hold) until
//   init answers; a live session gives it to that account (attach, with its
//   cloud save), anything else gives it back to this browser (release).
// - With SDK 0.17.0 a player can sign in from here (signIn), a session says why it
//   ended (sessionEnd), and an account is asked once whether this browser's progress
//   is added to it (importOffer; the title asks).
//
// Writes are fire-and-forget: the SDK's IndexedDB outbox resends each key
// until it is acked.

import { createHubSdk, feedbackTransportFromSdk, hubVisitStarting, type FeedbackTransport, type HubSdk, type GameId } from '@hub-sdk';
import { Difficulty } from '../core/difficulty';
import { Emeralds } from '../core/emeralds';
import { shouldGrantLifeMedal } from '../story/defaults';
import { StoryFlags } from '../story/flags';
import { GameState } from '../core/game_state';
import { betterRank, rankFor, type Rank } from '../core/rank';
import { SceneRouter } from '../core/scene_router';
import { MENU_SCENES } from '../core/scenes';
import { Signal } from '../runtime/signal';
import { tree } from '../runtime/tree';
import { EmeraldReward, isUntold } from './emerald_reward';
import { HubSave } from './hub_save';
import { sessionEndedText, type HubSdkNext, type ImportOffer, type ImportResult, type SessionEndReason, type SessionState } from './sdk_next';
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
/**
 * The hub's answer once a session has credited its most Tickets. It stores nothing under the earn's
 * key, so the same earn is credited in the account's next session. The other caps are for the day: final.
 */
const SESSION_CAP = 'session_ticket_cap';
/** Earn replies that can never succeed with the same key and body: the earn is dropped. */
const FINAL_EARN_ERRORS = ['idempotency_mismatch', 'unknown_reason', 'bad_amount', 'bad_reason', 'server_reason', 'bad_key'];
/**
 * Board answers that can never succeed with the same time: the post is dropped. Anything else
 * (no answer, a server error, a closed session, a rate limit) keeps it for the next visit.
 */
const FINAL_SCORE_ERRORS = ['implausible_score', 'bad_score', 'bad_board', 'bad_variant', 'bad_json', 'bad_game'];
/** Longest Exit to Hub waits for the cloud save to flush before it navigates. */
export const EXIT_FLUSH_MS = 500;
/**
 * Longest Exit to Hub waits for an earn, a report or a board time still on its way, so that the
 * hub already shows what the last clear won. Later than that they arrive on the next visit.
 */
export const EXIT_WRITES_MS = 3000;
/**
 * A hub visit's init that has not answered after this long is treated as unranked (the extras
 * come back and stage starts stop waiting) while it keeps trying.
 */
export const VISIT_PENDING_LIMIT_MS = 10_000;
/**
 * Each hub request gives up after this long (SDK 0.12.0 `requestTimeoutMs`, its default): a hung
 * server makes init reject with `timeout`, so the visit plays standalone (progress goes to this
 * browser, a held clear pays nothing) instead of holding progress in memory forever.
 */
export const HUB_REQUEST_TIMEOUT_MS = 15_000;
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
  const e = err as { code?: unknown; message?: unknown; status?: unknown; retryable?: unknown } | null;
  const out: Payload = {
    code: e && e.code ? String(e.code) : 'rejected',
    message: e && e.message ? String(e.message) : String(err),
  };
  if (e && typeof e.status === 'number') out.status = e.status;
  if (e && e.retryable === true) out.retryable = true;
  return out;
}

/** The hub says this visit's game session is over (closed by a newer entry or by exit, or expired). */
export function sessionEnded(payload: Payload): boolean {
  const code = String(payload.code ?? '');
  return code === 'session_closed' || code === 'not_game_session' || code === 'unauthorized' || (code === 'rpc_failed' && payload.status === 401);
}

/**
 * The browser's database (IndexedDB, the SDK's outbox) failed, not the hub: private browsing,
 * blocked site data or a full disk. Since SDK 0.16.0 an earn is then kept in memory and sent all
 * the same, so this should not reach the game any more; it stays as a guard for the tally's text.
 */
function outboxFailed(err: unknown): boolean {
  const e = err as { name?: unknown; message?: unknown } | null;
  if (!e || typeof e !== 'object') return false;
  if (/^indexedDB /.test(String(e.message ?? ''))) return true;
  return typeof DOMException !== 'undefined' && err instanceof DOMException && !['AbortError', 'NetworkError', 'TimeoutError'].includes(err.name);
}

/**
 * How an earn sent this page load ended, when it was not credited: `queued` (no answer, or a
 * retryable one: the same key goes out again, at the latest on the account's next visit),
 * `ended` (the visit's session is over: it goes out on the account's next visit), `storage`
 * (the browser's database failed, so it was not sent or not confirmed: tried again, but the next
 * visit fails the same way until the browser allows it) or `refused` (final: it will never be
 * credited).
 */
export type EarnFailure = 'queued' | 'ended' | 'storage' | 'refused';

/** What became of the Tickets of the act just cleared (HubClient.clearedTickets). */
export type ClearedTickets = 'none' | 'sending' | 'banked' | 'waiting' | 'unsure' | 'limit' | 'refused';

/** A clear made while the visit's init was pending, sent only if it answers with a session. */
interface HeldWrites {
  earns: { runId: string; tickets: number }[];
  /** level_complete and boss_defeated reports, with the keys minted at the clear. */
  reports: (() => void)[];
  scores: { runId: string; time: number; zone: string; act: number; assisted: boolean }[];
}

const nothingHeld = (): HeldWrites => ({ earns: [], reports: [], scores: [] });

/** The tally's Ticket line (HubClient.lastBanked). */
export interface BankedEarn {
  amount: number;
  /** The hub credited it. */
  acked: boolean;
  runId?: string;
  /**
   * The hub refused it for its session or daily Ticket limit (only this run's own answer sets it).
   * With `failure: 'queued'` it was the session's limit: it goes out again on the next visit,
   * unless `unsaved`: then nothing keeps it (the SDK drops a refused earn).
   */
  capped?: boolean;
  /** Not credited, and why. Absent while the answer is pending. */
  failure?: EarnFailure;
  /** Its key could not be saved (browser storage full): only this page and the SDK outbox have it. */
  unsaved?: boolean;
}

class HubClientImpl {
  readonly stateChanged = new Signal();
  /** An Exit to Hub that never left the page gave the game back: the menu that asked takes input again. */
  readonly exitAbandoned = new Signal();
  /** The board has answered a run's time: whether it took it. Not when no answer came. */
  readonly scoreAnswered = new Signal<[runId: string, accepted: boolean]>();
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
  /** All that init answered, for what an SDK newer than the vendored one adds (src/items). Empty without a visit. */
  initAnswer: Readonly<Record<string, unknown>> = {};
  /** Bumped on every state change (RelicLoadout caches on it). */
  revision = 0;
  /**
   * Last earn sent this page load, for the tally: "+N Tickets sent to the hub" only once acked,
   * else what became of it (BankedEarn).
   */
  lastBanked: BankedEarn | null = null;
  /**
   * The hub answered a write of this visit with a closed session (a newer entry on another tab or
   * device, or an exit): nothing more is credited or saved until the player re-enters from the hub.
   */
  visitEnded = false;
  /**
   * This page load was starting or resuming a hub visit, and it ended without a session (a used
   * or expired ticket, a hub that did not answer): play is standalone and earns nothing, which
   * only entering from the hub again can change.
   */
  visitFailed = false;
  /**
   * The act clear that just happened (null from the next act start): its time,
   * the best time saved before it and whether it beat that. For the tally.
   */
  lastClear: ClearResult | null = null;
  /** Bumped by every balance source, so a slow balance read never overwrites a newer earn answer. */
  private balanceStamp = 0;

  readonly save = new HubSave();
  /** The item for every emerald, and what the player may be told about it. */
  readonly reward = new EmeraldReward();
  private sdk: HubSdk | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private wired = false;
  private hubUrl = '/hub/';
  private settleWaiters: (() => void)[] = [];
  private exiting: Promise<void> | null = null;
  /** This page has sent the player to the hub or its sign-in. Stays true: a slow navigation can still come. */
  private left = false;
  private pendingExpired = false;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped by every init and shutdown: an init answer from an older attempt is ignored. */
  private initStamp = 0;
  /** Clears made while the visit's init was pending: they count only if it answers with a session. */
  private held: HeldWrites = nothingHeld();
  /** Earns, reports and board times sent and not answered yet (Exit to Hub waits for them briefly). */
  private readonly inFlight = new Set<Promise<unknown>>();
  /** Run ids whose board time is on its way. */
  private readonly scoresInFlight = new Set<string>();
  /**
   * This attempt was played, at least in part, while a pending visit counted as unranked (item
   * boxes and extra moves on). If the visit turns out Ranked, its time is not posted.
   */
  assisted = false;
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
    this.visitFailed = false;
    if (visit) this.save.hold();
    this.showProgress();
    this.hubUrl = opts.hubUrl ?? __HUB_URL__;
    this.wire();
    let sdk = opts.sdk ?? null;
    let hasHub = sdk !== null;
    if (!sdk && typeof window !== 'undefined') {
      // SDK 0.8.0 replays its outbox inside init() and drops writes the server refused for
      // good itself, so one undeliverable queued earn can no longer keep a launch offline.
      const serverKey = opts.serverKey ?? pageServerKey();
      hasHub = serverKey !== '';
      try {
        sdk = createHubSdk({ serverUrl: '', serverKey, hubUrl: this.hubUrl, requestTimeoutMs: HUB_REQUEST_TIMEOUT_MS });
      } catch (err) {
        console.warn('[Hub] SDK unavailable, playing standalone', err);
      }
    }
    this.sdk = sdk;
    this.watchAccount(hasHub ? sdk : null);
    if (!sdk) {
      this.reach = 'offline';
      this.visitFailed = visit;
      this.save.release();
      this.changed();
      return;
    }
    this.reach = 'pending';
    this.pendingExpired = false;
    this.held = nothingHeld();
    this.visitEnded = false;
    const stamp = ++this.initStamp;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (this.reach !== 'pending') return;
      this.pendingExpired = true;
      this.assisted = true;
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
    // Shut down or re-initialised meanwhile: this answer is stale.
    if (stamp !== this.initStamp || this.sdk !== sdk) return;
    // A timeout (SDK 0.12.0, code 'timeout') is a failed init like any other: play standalone.
    if (!ok && payload.code === 'timeout') console.warn('[Hub] init timed out; playing standalone for this page load');
    this.onInit(ok, payload);
  }

  /** Disconnects listeners (tests). */
  shutdown(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
    this.sdk = null;
    this.watchAccount(null);
    this.reach = 'offline';
    this.inSession = false;
    this.visitStarting = false;
    this.exiting = null;
    this.left = false;
    this.pendingExpired = false;
    this.pendingAct = '';
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.initStamp++;
    this.held = nothingHeld();
    this.inFlight.clear();
    this.scoresInFlight.clear();
    this.assisted = false;
    this.earnCapped = false;
    this.visitEnded = false;
    this.visitFailed = false;
    if (this.exitRetry) clearTimeout(this.exitRetry);
    this.exitRetry = null;
    this.playerId = null;
    this.relics = [];
    this.grantedItems = [];
    this.ranked = false;
    this.serverLoadout = {};
    this.initAnswer = {};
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

  /** True from Exit to Hub until the page unloads, or the game is given back. */
  get leaving(): boolean {
    return this.exiting !== null;
  }

  /**
   * Back to the hub. Waits for writes still on their way (at most EXIT_WRITES_MS, only when
   * there are any) and for the cloud save to flush (at most EXIT_FLUSH_MS: an account's
   * unsynced progress is also pushed on its next attach), sends whatever is still unsynced as a
   * keepalive save (it outlives the page; a no-op once the flush landed), then navigates once: the SDK's exit
   * when a session is live (it closes the session and navigates itself), else a plain
   * navigation. Navigating twice would abort the save still in flight, so a second press while
   * leaving joins the first. The game stands still meanwhile (the player chose to leave).
   */
  exitToHub(): Promise<void> {
    return this.leave(() => this.goToHub());
  }

  private leave(go: () => void): Promise<void> {
    if (this.exiting) return this.exiting;
    const wasSuspended = tree.suspended;
    tree.suspended = true;
    const leaving = this.landWrites().then(() => {
      this.left = true;
      go();
    }).finally(() => {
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
        }
        this.changed();
        this.exitAbandoned.emit();
      }, EXIT_RETRY_MS);
    });
    this.exiting = leaving;
    this.changed();
    return leaving;
  }

  /** Everything won so far on its way or saved, before the page goes. */
  private async landWrites(): Promise<void> {
    await Promise.all([
      atMost(this.save.flush().catch(() => undefined), EXIT_FLUSH_MS),
      this.writesOnTheirWay() ? atMost(this.writesLanded(), EXIT_WRITES_MS) : undefined,
    ]);
    this.save.flushKeepalive();
  }

  private goToHub(): void {
    const base = this.hubUrl.replace(/\/+$/, '');
    const target = `${base}/#from=${GAME_ID}`;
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

  // --- One login (SDK 0.17.0, sdk_next.ts): signing in from here, how a session ends, and the import ---

  /** How this page's hub session ended. Null while it has not, or with an SDK that cannot say. */
  sessionEnd: { reason: SessionEndReason; savesContinue: boolean; atLoad?: true } | null = null;
  /** The question on the title whether this browser's progress goes into the account, until it is answered. */
  importOffer: ImportOffer | null = null;
  private guest = false;
  private importAsked = false;
  private signInSdk: HubSdkNext | null = null;
  private unwatch: (() => void) | null = null;

  /** A new page load (init) or none (null): forgets the last account and listens for the end of the session. */
  private watchAccount(sdk: HubSdkNext | null): void {
    this.unwatch?.();
    this.sessionEnd = null;
    this.importOffer = null;
    this.guest = false;
    this.importAsked = false;
    this.reward.reset();
    this.signInSdk = sdk;
    this.unwatch = sdk?.onSessionState?.((state) => this.onSessionState(state)) ?? null;
  }

  private onSessionState(state: SessionState): void {
    if (state.status === 'ended') {
      this.sessionEnd = { reason: state.reason, savesContinue: state.savesContinue, atLoad: state.atLoad };
      this.visitEnded = true;
      if (this.signedOut) {
        this.inSession = false;
        this.importOffer = null;
        this.reward.reset();
      }
    } else if (state.status === 'live' && this.sessionEnd) {
      this.sessionEnd = null;
      this.visitEnded = false;
    } else return;
    this.changed();
  }

  /**
   * The login is over, not only the session. The SDK would keep rewards for the next session even now;
   * here a clear without a session never counts, now or later (docs/CONTRACTS.md), so none is sent.
   */
  private get signedOut(): boolean {
    return this.sessionEnd !== null && !this.sessionEnd.savesContinue;
  }

  /** SIGN IN is offered to a player with no session, a guest, and once a session has ended. */
  get canSignIn(): boolean {
    if (this.reach === 'pending' || typeof this.signInSdk?.signIn !== 'function') return false;
    return this.playerId === null || this.guest || this.visitEnded;
  }

  /** A guest in a session needs an account of their own. Once the session has ended they sign in again, like everyone. */
  get playsAsGuest(): boolean {
    return this.guest && this.playerId !== null && !this.visitEnded;
  }

  /** To the hub's sign-in and back to this page. Leaves like exitToHub, but keeps the session. */
  signIn(): Promise<void> {
    if (!this.canSignIn) return Promise.resolve();
    return this.leave(() => {
      try {
        this.signInSdk?.signIn?.('hpos10i');
      } catch (err) {
        console.warn('[Hub] could not go to the sign-in, leaving for the hub', err);
        this.goToHub();
      }
    });
  }

  /** Once per account and page load, and only on top of its cloud save: is there progress here to add? */
  private lookForImport(): void {
    if (this.importAsked || this.playerId === null || this.save.sync() !== 'synced') return;
    this.importAsked = true;
    const stamp = this.initStamp;
    void this.save.importOffer().then((offer) => {
      if (!offer || stamp !== this.initStamp || this.signedOut) return;
      this.importOffer = offer;
      this.changed();
    });
  }

  /**
   * The save of a hub account has every emerald, or the hub gave the item and no page has said so: asks for
   * it, unless the hub has answered. After the end of a session it only waits: an answer to a queued report
   * would reach nobody, the next visit's does. So does a page behind another one: when both ask, the hub's
   * answer can go to the page that nobody looks at.
   */
  private askForReward(): void {
    const sdk = this.sdk;
    if (!sdk || this.save.owner().kind !== 'account') return;
    if (this.save.emeralds.size < Emeralds.total() && !isUntold(this.initAnswer)) return;
    const asked = this.reward.check(sdk, this.initAnswer, this.canPay() && !this.visitEnded && !pageHidden());
    if (asked) this.track(asked.then((ids) => this.onEventResult({ granted_items: ids })));
  }

  /** The player has read what hubNotice() said about the new item. */
  rewardSeen(): void {
    this.reward.markSeen();
    this.changed();
  }

  /** Answers the question. `later` stores nothing: it comes back on the next visit. */
  async answerImport(answer: 'add' | 'not_mine' | 'later'): Promise<ImportResult | null> {
    const offer = this.importOffer;
    if (!offer) return null;
    this.importOffer = null;
    this.changed();
    if (answer === 'add') return offer.accept();
    if (answer === 'not_mine') await offer.decline();
    return null;
  }

  /** A write not answered yet, or a clear held for a visit whose init may still answer. */
  private writesOnTheirWay(): boolean {
    const h = this.held;
    return this.inFlight.size > 0 || (this.reach === 'pending' && h.earns.length + h.reports.length + h.scores.length > 0);
  }

  /** Settles once nothing is on its way (an answer can send a held or corrected write). May never settle. */
  private async writesLanded(): Promise<void> {
    while (this.writesOnTheirWay()) {
      if (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight]);
      else await new Promise<void>((resolve) => this.stateChanged.once(() => resolve()));
    }
  }

  /** Remembers a write until it is answered. */
  private track(write: Promise<unknown>): void {
    const done = write.catch(() => undefined).finally(() => this.inFlight.delete(done));
    this.inFlight.add(done);
  }

  /** The SDK while this visit's session is live, else null: src/items asks it for the player's items. */
  liveSdk(): HubSdk | null {
    return this.sdk && this.inSession && this.hasLiveSession(this.sdk) ? this.sdk : null;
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

  /**
   * A short notice for the hub chrome ('' when all is well) and what it means: progress is not
   * being saved anywhere, this visit never connected or ended, or the account's cloud save is not
   * synced (refused as stale, offline, or refused for good). With nothing wrong, a new item
   * (`good`) until the player has seen it.
   */
  hubNotice(): { text: string; detail: string; good?: true } {
    const issue = this.save.cloudIssue();
    const off = this.save.savingOff();
    // A hub account whose cloud save works loses nothing.
    if (off && (this.playerId === null || issue !== null || (this.visitEnded && !this.sessionEnd?.savesContinue))) {
      const why = 'This browser\'s storage is full or blocked, so new progress is lost when this page closes. Free some space, then reload.';
      if (this.visitEnded || issue === 'ended') return { text: 'NOT SAVING', detail: `This hub visit ended. ${why}` };
      return { text: 'NOT SAVING', detail: this.visitFailed ? `${why} The hub did not connect either: re-enter from the hub to earn Tickets.` : why };
    }
    if (this.visitFailed && !this.sessionEnd) {
      return { text: 'NOT CONNECTED', detail: 'The hub visit did not start, so clears earn no Tickets or Relics. Progress is kept in this browser only. Re-enter from the hub to connect.' };
    }
    if (this.visitEnded || issue === 'ended') {
      // Any cloud save problem means that the last progress is on this device only.
      const saved = issue === null && this.sessionEnd?.savesContinue !== false;
      return { text: 'VISIT ENDED', detail: sessionEndedText(saved, this.sessionEnd?.atLoad) || 'This hub visit ended. Re-enter from the hub to keep saving and earning Tickets.' };
    }
    if (issue === 'conflict') {
      return { text: 'SAVE NOT SYNCED', detail: 'Another device saved first. Your progress is kept on this device and merges on your next hub visit.' };
    }
    if (issue === 'offline') {
      return { text: 'SAVE OFFLINE', detail: 'The hub can\'t be reached. Your progress is kept on this device and syncs when it can.' };
    }
    if (issue === 'failed') {
      return { text: 'SAVE FAILED', detail: 'The hub refused this cloud save. Your progress is kept on this device only.' };
    }
    const news = this.reward.news();
    return news === '' ? { text: '', detail: '' } : { text: 'NEW ITEM', detail: news, good: true };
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
      this.lookForImport();
      this.askForReward();
      this.changed();
    });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (this.save.watches(e.key)) this.save.refresh();
      });
      window.addEventListener('pagehide', () => void this.save.flush());
      window.addEventListener('online', () => this.onOnline());
      // The browser's Back can bring the page back as it was left, with an account and a session that may
      // be over. Loaded again, it asks the hub who is here now.
      window.addEventListener('pageshow', (e) => {
        if (e.persisted && this.left) window.location.reload();
      });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!pageHidden()) this.askForReward();
      });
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
    const held = this.held;
    this.held = nothingHeld();
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    if (!ok) {
      this.reach = 'offline';
      this.inSession = false;
      this.playerId = null;
      this.visitFailed = this.visitStarting;
      // A clear held while the visit was pending was played without a session: it pays nothing.
      this.save.release();
      this.relics = [];
      this.ranked = false;
      this.serverLoadout = {};
      this.initAnswer = {};
      this.changed();
      return;
    }
    this.reach = 'ready';
    // 0.9.0 keeps Relic ids it does not type in `otherRelics`; they pass through unchanged.
    this.relics = stringList([...listOf(payload.relics), ...listOf(payload.otherRelics)]);
    this.ranked = payload.ranked === true;
    this.serverLoadout = loadoutFrom(payload);
    this.initAnswer = payload;
    this.ticketsCapLeft = Number(payload.ticketsCapLeft ?? 0);
    this.inSession = this.readSession();
    // Only a live session's account owns progress: a standalone init also answers a profile.
    const playerId = typeof payload.playerId === 'string' ? payload.playerId : '';
    this.playerId = this.inSession && playerId !== '' ? playerId : null;
    this.guest = (payload.account as { guest?: unknown } | undefined)?.guest === true;
    this.visitFailed = this.visitStarting && this.playerId === null;
    this.settleOwner();
    // Resend only with a session: a no-session call answers with a no-op and
    // must not clear the slot while the outbox may still drain the key.
    if (this.inSession) {
      this.resendPendingEarns();
      // Clears made while this visit's init was pending were played in this session.
      if (this.canPay()) {
        for (const h of held.earns) this.commitAndSend(h.runId, h.tickets);
        for (const report of held.reports) report();
        for (const s of held.scores) this.keepScore(s.runId, s.time, s.zone, s.act, s.assisted);
        // After the held times are saved: one post, the best of them and of earlier visits.
        this.resendScore();
      }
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
    // The SDK's own answer only: a leftover or damaged session in this tab's storage is no visit.
    return !!this.sdk && this.hasLiveSession(this.sdk);
  }

  /**
   * Back online: this page's unacked earns (saved ones, and one whose key storage could not
   * keep) go out again, each with its own key, and so do a failed act-time post and an unanswered
   * question for the emeralds' item. The SDK's outbox otherwise waits for the next init.
   */
  private onOnline(): void {
    if (!this.canPay()) return;
    this.resendPendingEarns();
    this.askForReward();
    const b = this.lastBanked;
    if (b?.runId && b.unsaved && !b.acked && (b.failure === 'queued' || b.failure === 'storage')) this.sendEarn(b.runId, b.amount);
    this.resendScore();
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
    this.assisted = this.reach === 'pending' && !this.visitPending;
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
      // One key per clear: the attempt's run id is part of the id, so two
      // attempts that clear the same act in the same time are two reports.
      if (!this.save.runMatches(zone, act)) this.save.beginAttempt(zone, act);
      const runId = this.save.currentRunId();
      // The board takes a clean run's honest time only (and only Zone 1 Act 1).
      // This run's own time: the saved best may come from an unclean run or the old rewinding clock.
      if (zone === BOARD_ZONE && act === BOARD_ACT && clean) this.postTime(runId, timeSec, zone, act);
      const eventKey = this.save.keyFor('relic', `${zone}:${act}:${runId}:${timeMs}`);
      this.report(() => {
        const sdk = this.sdk;
        void this.call(async () => {
          const res = await sdk!.reportEvent(EVENT_LEVEL_COMPLETE, { zone, act, time: timeSec }, eventKey);
          if (this.sdk === sdk) this.onEventResult(res as unknown as Payload);
        });
      });
    }
    if (tickets > 0 && !bossReplay) this.bankTickets(zone, act, tickets);
  }

  /** Sends a report now, or once a visit whose init is pending answers with a session. */
  private report(send: () => void): void {
    if (this.signedOut) return;
    if (this.reach === 'pending') this.held.reports.push(send);
    else send();
  }

  /** Posts this run's Zone 1 Act 1 time (only in a live session; held while the visit is pending). */
  private postTime(runId: string, time: number, zone: string, act: number): void {
    if (this.reach === 'pending') {
      if (!this.held.scores.some((s) => s.runId === runId)) this.held.scores.push({ runId, time, zone, act, assisted: this.assisted });
      return;
    }
    if (this.canPay() && this.keepScore(runId, time, zone, act, this.assisted)) this.sendScore({ runId, time, zone, act });
  }

  /** Saves a time to post under the account and kind of session it was played in. False: nothing to post. */
  private keepScore(runId: string, time: number, zone: string, act: number, assisted: boolean): boolean {
    if (this.playerId === null || (this.ranked && assisted)) return false;
    return this.save.commitScore(runId, { time, zone, act, owner: this.playerId, ranked: this.ranked });
  }

  /** Posts the best time still waiting for this account in this kind of session. */
  private resendScore(): void {
    if (!this.canPay() || this.playerId === null) return;
    const rec = this.save.pendingScore(this.playerId, this.ranked);
    if (rec) this.sendScore(rec);
  }

  private sendScore(rec: { runId: string; time: number; zone: string; act: number }): void {
    const sdk = this.sdk;
    if (!sdk || this.scoresInFlight.has(rec.runId)) return;
    this.scoresInFlight.add(rec.runId);
    this.track(
      sdk.submitScore(BOARD_ACT_TIME, rec.time, { zone: rec.zone, act: rec.act }).then(
        (res) => {
          this.scoresInFlight.delete(rec.runId);
          // Answered: on the board, or not eligible for it ({accepted: false}). Never sent again.
          // Anything else (an empty body) is no answer: it stays for the next visit.
          if (!res || Object.keys(res).length === 0) return;
          const accepted = (res as { accepted?: unknown }).accepted !== false;
          this.save.ackScore(rec.runId, accepted);
          if (this.sdk === sdk) this.scoreAnswered.emit(rec.runId, accepted);
        },
        (err: unknown) => {
          this.scoresInFlight.delete(rec.runId);
          const payload = errorPayload(err);
          console.info('[Hub] call failed', payload);
          if (FINAL_SCORE_ERRORS.includes(String(payload.code))) this.save.ackScore(rec.runId, false);
          if (this.sdk === sdk) this.noteEnded(payload);
        },
      ),
    );
  }

  /** A write answered with a closed session: the visit is over, and the chrome says so. */
  private noteEnded(payload: Payload): void {
    if (this.visitEnded || !sessionEnded(payload)) return;
    this.visitEnded = true;
    this.changed();
  }

  /**
   * Reports hpos10i.boss_defeated {boss}. The same key is reused per boss, so
   * a replay does not look like a second grant. The Life Medal is recorded
   * only when shouldGrantLifeMedal says this fight drops it.
   */
  reportBossDefeated(bossId: string): void {
    if (shouldGrantLifeMedal(bossId)) StoryFlags.grantLifeMedal();
    const eventKey = this.save.keyFor('boss', bossId);
    this.report(() => {
      const sdk = this.sdk;
      void this.call(async () => {
        await sdk!.reportEvent(EVENT_BOSS_DEFEATED, { boss: bossId }, eventKey);
      });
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
      if (!this.held.earns.some((h) => h.runId === runId)) this.held.earns.push({ runId, tickets });
      return;
    }
    // Standalone play (no live session) never pays, now or later.
    if (!this.canPay()) return;
    this.commitAndSend(runId, tickets);
  }

  /** What became of the Tickets of the act cleared last (the current attempt), for the exit question. */
  clearedTickets(): ClearedTickets {
    const runId = this.save.currentRunId();
    if (this.held.earns.some((h) => h.runId === runId)) return 'sending';
    const b = this.lastBanked;
    if (!b || !b.runId || b.runId !== runId) return 'none';
    if (b.acked) return 'banked';
    if (b.capped && !b.failure) return 'limit';
    if (b.failure === 'refused') return 'refused';
    if (b.failure === 'storage' || (b.failure && b.unsaved)) return 'unsure';
    return b.failure ? 'waiting' : 'sending';
  }

  /**
   * Saves the earn's key, then sends it. When browser storage is full (HPOS-ON-004) the key
   * stays in memory for this page and the earn goes anyway: the key is this clear's run id, so
   * nothing else can send this clear under another key, and the SDK's outbox (IndexedDB) keeps
   * the queued write with that key. The tally says so if it is not credited.
   */
  private commitAndSend(runId: string, tickets: number): void {
    let unsaved = false;
    if (runId === this.save.currentRunId() && !this.save.isRunOnDisk() && !this.save.persistRun()) {
      console.warn('[Hub] run id was not saved (browser storage full?); sending the earn with the key kept in memory');
      unsaved = true;
    }
    const existing = this.save.earnRecord(runId);
    const amount = existing ? existing.amount : Math.min(tickets, EARN_MAX_PER_ACT);
    if (!this.save.commitEarn(runId, amount, this.playerId)) {
      if (!unsaved) console.warn('[Hub] could not save the idempotency key (browser storage full?); sending the earn with the key kept in memory');
      unsaved = true;
    }
    const saved = this.save.earnRecord(runId) ?? { amount, acked: false };
    if (saved.acked || saved.amount <= 0) return;
    this.lastBanked = unsaved ? { amount: saved.amount, acked: false, runId, unsaved: true } : { amount: saved.amount, acked: false, runId };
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
    // Sent again: pending until this answer.
    if (this.lastBanked?.runId === runId && this.lastBanked.failure) this.lastBanked = { ...this.lastBanked, failure: undefined, capped: undefined };
    this.track(
      sdk.earnTickets(amount, EARN_REASON, runId).then(
        (res) => this.onEarn(true, (res ?? {}) as unknown as Payload, runId, sdk),
        (err: unknown) => this.onEarn(false, outboxFailed(err) ? { ...errorPayload(err), code: 'outbox_failed' } : errorPayload(err), runId, sdk),
      ),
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
      if (code === SESSION_CAP) {
        // Nothing was stored for it: the earn stays saved, and goes out again on the account's next visit.
        this.earnCapped = true;
        if (this.lastBanked?.runId === runId) this.lastBanked = { ...this.lastBanked, capped: true, failure: 'queued' };
        this.changed();
        return;
      }
      // Daily caps, mismatches and bad requests never succeed on retry.
      if (code === 'amount_over_rule' || FINAL_EARN_ERRORS.includes(code) || code.endsWith('_cap')) {
        this.save.ackEarn(runId);
        console.warn(`[Hub] dropped earn ${runId} (${code}): ${String(payload.message ?? '')}`);
        if (code.endsWith('_cap')) {
          this.earnCapped = true;
          if (this.lastBanked?.runId === runId) this.lastBanked = { ...this.lastBanked, capped: true };
        } else if (this.lastBanked?.runId === runId) {
          this.lastBanked = { ...this.lastBanked, failure: 'refused' };
        }
        this.changed();
        return;
      }
      // Anything else stays unacked: the same key goes out again (back online, or after the
      // account's next init; the SDK outbox keeps it too). A closed session ends this visit.
      if (this.lastBanked?.runId === runId && !this.lastBanked.acked) {
        this.lastBanked = { ...this.lastBanked, failure: sessionEnded(payload) ? 'ended' : code === 'outbox_failed' ? 'storage' : 'queued' };
      }
      if (this.sdk === sdk) this.noteEnded(payload);
      this.changed();
      return;
    }
    // Without a live SDK session earnTickets sends nothing and answers (SDK 0.12.0)
    // {ok: false, reason: 'no_session', balance: 0}: not a credit, so the earn stays pending and
    // no balance is shown. A server answer has no `ok`. An SDK double without the flag is
    // checked for a live session as before.
    if (payload.ok === false) {
      // Nothing went out: the record (saved with its account) goes on the account's next visit.
      if (this.lastBanked?.runId === runId && !this.lastBanked.acked) {
        this.lastBanked = { ...this.lastBanked, failure: 'ended' };
        this.changed();
      }
      return;
    }
    if (!('balance' in payload)) return;
    if (!this.hasLiveSession(sdk)) return;
    this.inSession = true;
    this.save.ackEarn(runId);
    this.earnCapped = payload.capped === true;
    if (this.lastBanked?.runId === runId) this.lastBanked = { ...this.lastBanked, acked: true, failure: undefined };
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
    const sdk = this.sdk;
    if (!sdk) return;
    const write = fn();
    this.track(write);
    try {
      await write;
    } catch (err) {
      const payload = errorPayload(err);
      console.info('[Hub] call failed', payload);
      if (this.sdk === sdk) this.noteEnded(payload);
    }
  }
}

/** Waits for `work`, but never longer than `ms`. */
async function atMost(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  if (timer) clearTimeout(timer);
}

/** Another tab, window or app is in front of this page. */
function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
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
