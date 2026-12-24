// Progress and idempotency keys (localStorage, one JSON value per former
// user:// file). Relic ownership and Ticket balances are server-side and are
// never written here.
//
// Progress (cleared acts and boss arenas, stage acts + 1; best act times; best
// act ranks; won emeralds) lives in the hub SDK's progress store
// (src/hub/progress.ts): one copy per owner (this browser outside the hub, or
// each hub account, synced with its cloud save). It advances only through
// recordClear, recordStageClear and recordEmerald, each one store.update.
//
// write_keys holds idempotency keys and the current run id only. It stays per
// browser: it is not progress (an ack and a run id are not earned, and a run
// can be abandoned).
//
// An earn key is the attempt's run id (one UUIDv7 per startLevel). It is
// saved before earnTickets, only for a clear played in a live hub session
// (standalone clears pay nothing and are not queued). A failed save does not mint a replacement.
// Another tab may have written since this one loaded, so every write folds
// the stored copy in instead of replacing it, and an ack never comes undone.
// Each clear adds an event key and an earn record, so every write then prunes
// (pruneKeys): the newest RELIC_KEYS_KEPT event keys and ACKED_EARNS_KEPT
// acked earns stay, and a pending earn is never dropped.
//
// score_by_run holds the act-time posts the same way (one record per run id, acked once the hub
// answered), so a post that failed is sent on the account's next visit. The post itself has no
// idempotency key: the board keeps each player's best time, so a post sent twice is still one
// row. A record is sent only in a session of the kind it was played in (Ranked or not), because
// the hub files a time under the session that posts it.
//
// Cloud save problems (SDK 0.13.0) are kept as cloudIssue() so the game can show them: a
// write refused because another device saved first (`save_conflict`: this copy stays
// unsynced and merges on the next push or visit, it is never written over the newer save),
// a visit whose session ended (`session_closed`: saving stops), a save the hub refused for
// good, or a hub that can't be reached (retried). A sync that lands clears it.

import type { ProgressCloud, ProgressOwner, ProgressStore, ProgressSync } from '@hub-sdk';
import { Emeralds } from '../core/emeralds';
import { isRank, type Rank } from '../core/rank';
import { mintUuidV7 } from '../core/uuid_v7';
import { createHposProgress, normalizeProgress, type Progress } from './progress';
import type { ImportOffer, ProgressStoreNext } from './sdk_next';
import { SAVE_KEYS, Storage, type KeyValue } from './storage';

export { LEGACY_PROGRESS_VERSION, migrateProgress } from './progress';

type Json = Record<string, unknown>;

/** level_complete event keys kept (the newest); an older clear's key is never asked for again. */
export const RELIC_KEYS_KEPT = 24;
/** Acked earn records kept for the cross-tab merge; pending (unacked) earns are always kept. */
export const ACKED_EARNS_KEPT = 24;

/** Act-time posts kept, acked ones and waiting ones each (of the waiting ones, the fastest). */
export const SCORES_KEPT = 24;

/** An act time to post, and whose it is. */
export interface ScoreRecord {
  time: number;
  zone: string;
  act: number;
  /** Hub account that played it. */
  owner: string;
  /** Played in a Ranked session: posted only in one, and an unranked time never is. */
  ranked: boolean;
}

/** A cloud save problem the player should see (null: none, or not an account's progress). */
export type CloudIssue = 'offline' | 'conflict' | 'ended' | 'failed';

/** The error code of a cloud save failure ('' when it has none, e.g. a network error). */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
}

/** What a progress store error means for the player. */
export function cloudIssueFor(error: unknown): CloudIssue {
  switch (errorCode(error)) {
    case 'save_conflict':
      return 'conflict';
    case 'session_closed':
      return 'ended';
    case 'bad_save':
    case 'save_too_large':
      return 'failed';
    default:
      return 'offline';
  }
}

export interface EarnRecord {
  amount: number;
  acked: boolean;
  /** Hub account that earned it. Absent only on records from older builds (never resent). */
  owner?: string;
}

/** The record's owner, or undefined for an earn made outside a hub session. */
function ownerOf(rec: Json): string | undefined {
  return typeof rec.owner === 'string' && rec.owner !== '' ? rec.owner : undefined;
}

/** A stored record with `fields` changed and its owner kept. */
function withOwner(rec: EarnRecord, fields: Json): Json {
  const out: Json = { amount: rec.amount, acked: rec.acked, ...fields };
  if (rec.owner) out.owner = rec.owner;
  return out;
}

function isObj(v: unknown): v is Json {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Storage.store, read at each call, so the store follows Storage.use (tests). */
const liveStorage: KeyValue = {
  getItem: (k) => Storage.store.getItem(k),
  setItem: (k, v) => Storage.setItem(k, v),
  removeItem: (k) => Storage.store.removeItem(k),
};

/** What the game reads from the current progress, rebuilt when the store's copy changes. */
interface View {
  source: Progress;
  cleared: ReadonlySet<string>;
  bestTimes: ReadonlyMap<string, number>;
  bestRanks: ReadonlyMap<string, Rank>;
  emeralds: ReadonlySet<string>;
}

export class HubSave {
  private store: ProgressStore<Progress> = this.openStore();
  private unsubscribe: () => void = () => {};
  private issue: CloudIssue | null = null;
  private readonly listeners = new Set<() => void>();
  private view: View | null = null;
  private keys: Json = {};
  private runId = '';
  private runZone = '';
  private runAct = 0;
  private runOnDisk = false;

  constructor() {
    this.watch();
  }

  /**
   * Opens the device's progress (play outside a hub session) and the write keys
   * from storage. Call hold() for a hub visit that is starting and attach() once
   * its account is known.
   */
  loadAll(): void {
    this.unsubscribe();
    // A push still waiting for the cloud stops; its account keeps the "unsynced"
    // mark, so the next attach pushes it.
    if (this.store.owner().kind === 'account') this.store.release();
    this.store = this.openStore();
    this.issue = null;
    this.watch();
    this.keys = Storage.readJson(SAVE_KEYS.writeKeys);
    this.runId = String(this.keys.run_id ?? '');
    this.runZone = String(this.keys.run_zone ?? '');
    this.runAct = Number(this.keys.run_act ?? 0);
    this.runOnDisk = this.runId !== '' && String(Storage.readJson(SAVE_KEYS.writeKeys).run_id ?? '') === this.runId;
    this.emit();
  }

  // --- Progress ----------------------------------------------------------------------

  /** The current owner's progress. Read-only. */
  progress(): Progress {
    return this.store.get();
  }

  /** Cleared stages (`zone:act`), including ids this build does not know. */
  get cleared(): ReadonlySet<string> {
    return this.current().cleared;
  }

  get bestTimes(): ReadonlyMap<string, number> {
    return this.current().bestTimes;
  }

  get bestRanks(): ReadonlyMap<string, Rank> {
    return this.current().bestRanks;
  }

  /** Emeralds.key of every emerald won by the current owner (known emeralds only). */
  get emeralds(): ReadonlySet<string> {
    return this.current().emeralds;
  }

  /** True for a device save from before acts unlocked by progress (v0, v1): every act stays open. */
  get unlockAll(): boolean {
    return this.store.get().unlock_all;
  }

  isCleared(zone: string, act: number): boolean {
    return this.cleared.has(`${zone}:${act}`);
  }

  bestTime(zone: string, act: number): number | null {
    return this.bestTimes.get(`${zone}:${act}`) ?? null;
  }

  bestRank(zone: string, act: number): Rank | null {
    return this.bestRanks.get(`${zone}:${act}`) ?? null;
  }

  /** Records a cleared act, its best (lowest) time and, when given, its best rank. Returns that best time. */
  recordClear(zone: string, act: number, timeSec: number, rank: Rank | null = null): number {
    const id = `${zone}:${act}`;
    this.store.update((p) => ({
      ...p,
      cleared: [...p.cleared, id],
      best_times: { ...p.best_times, [id]: Math.min(p.best_times[id] ?? timeSec, timeSec) },
      best_ranks: rank ? { ...p.best_ranks, [id]: rank } : p.best_ranks,
    }));
    return this.bestTime(zone, act) ?? timeSec;
  }

  /** Records a cleared stage that keeps no time (a boss arena: stage acts + 1). */
  recordStageClear(zone: string, stage: number): void {
    const id = `${zone}:${stage}`;
    if (this.isCleared(zone, stage)) return;
    this.store.update((p) => ({ ...p, cleared: [...p.cleared, id] }));
  }

  /** Saves a won emerald (acts without one are ignored). */
  recordEmerald(zone: string, act: number): void {
    if (!Emeralds.isEmeraldAct(zone, act)) return;
    const key = Emeralds.key(zone, act);
    this.store.update((p) => ({ ...p, emeralds: [...p.emeralds, key] }));
  }

  /** Whose progress this is: the browser, a hub visit still starting, or a hub account. */
  owner(): ProgressOwner {
    return this.store.owner();
  }

  /** The account's cloud state (`local` for the device or a visit still starting). */
  sync(): ProgressSync {
    return this.store.sync();
  }

  /** False when the last progress write failed: progress lasts only for this visit. */
  persistent(): boolean {
    return this.store.persistent();
  }

  /**
   * True when what is earned now is not kept in this browser: its storage is full or blocked.
   * Not asked of a visit still starting, whose progress waits in memory anyway.
   */
  savingOff(): boolean {
    return this.store.owner().kind !== 'pending' && !(Storage.saving && this.persistent());
  }

  /**
   * The account's cloud save problem, for the player to see: null when there is none (or the
   * progress is not an account's). Cleared when a sync lands or the owner changes.
   */
  cloudIssue(): CloudIssue | null {
    return this.store.owner().kind === 'account' ? this.issue : null;
  }

  /** A hub visit is starting: progress is held in memory until attach() or release(). */
  hold(): void {
    this.issue = null;
    this.store.hold();
  }

  /** Shows and saves `playerId`'s progress, synced with their cloud save. Held progress goes to them. */
  attach(cloud: ProgressCloud, playerId: string): Promise<void> {
    this.issue = null;
    return this.store.attach(cloud, playerId);
  }

  /** Back to this browser's progress (no hub session). Held progress goes to the device. */
  release(): void {
    this.issue = null;
    this.store.release();
  }

  /** Pushes unsynced account progress now. */
  flush(): Promise<void> {
    return this.store.flush();
  }

  /**
   * For page exit: sends unsynced account progress as one keepalive save, so it outlives the
   * page. Feature-detected (SDK 0.9.0's ProgressStore.flushKeepalive); false when nothing was
   * sent, the store has no keepalive path, or it threw. From SDK 0.13.0 the save names the cloud
   * version this copy last synced with, so when another device saved since (a slow read at
   * exit) the hub refuses it (`save_conflict`, see cloudIssue) instead of writing over that
   * save; the copy stays unsynced here and merges on the next visit.
   */
  flushKeepalive(): boolean {
    const store = this.store as ProgressStore<Progress> & { flushKeepalive?: () => boolean };
    if (typeof store.flushKeepalive !== 'function') return false;
    try {
      return store.flushKeepalive() === true;
    } catch (err) {
      console.warn('[Hub] keepalive save failed', err);
      return false;
    }
  }

  /**
   * The question whether this browser's progress goes into the account, or null when there is nothing
   * to ask (SDK 0.17.0; it answers only once the cloud save was read). Never rejects.
   */
  async importOffer(): Promise<ImportOffer | null> {
    const offer = await (this.store as ProgressStoreNext<Progress>).importOffer?.();
    this.settleIssue();
    if (!offer) return null;
    return {
      ...offer,
      accept: async () => {
        const result = await offer.accept();
        this.settleIssue();
        return result;
      },
    };
  }

  /** The store reports a failed import call like a failed save. With everything synced, no save failed. */
  private settleIssue(): void {
    if (this.issue === null || this.store.sync() !== 'synced') return;
    this.issue = null;
    this.emit();
  }

  /** True when a `storage` event for this key may change the progress shown. */
  watches(key: string | null): boolean {
    return this.store.watches(key) || (key === SAVE_KEYS.legacyProgress && this.store.owner().kind === 'device');
  }

  /** Re-reads storage, for progress another tab saved. */
  refresh(): void {
    this.store.refresh();
  }

  /** Called after every progress change (an update, a refresh, a new owner). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private openStore(): ProgressStore<Progress> {
    return createHposProgress(liveStorage, (error) => this.onCloudError(error));
  }

  private onCloudError(error: unknown): void {
    console.warn('[Save] progress could not sync with the hub', error);
    if (this.store.owner().kind !== 'account') return;
    const issue = cloudIssueFor(error);
    // A refused page-exit save that arrives after a push already synced everything is moot.
    if (issue === 'conflict' && this.store.sync() === 'synced') return;
    // A visit that ended stays ended; a later network error does not hide it.
    if (this.issue === 'ended') return;
    this.issue = issue;
    this.emit();
  }

  private watch(): void {
    this.view = null;
    this.unsubscribe = this.store.subscribe(() => {
      if (this.store.sync() === 'synced') this.issue = null;
      this.emit();
    });
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private current(): View {
    const source = this.store.get();
    if (this.view && this.view.source === source) return this.view;
    const p = normalizeProgress(source);
    const known = new Set(Emeralds.allKeys());
    this.view = {
      source,
      cleared: new Set(p.cleared),
      bestTimes: new Map(Object.entries(p.best_times)),
      bestRanks: new Map(Object.entries(p.best_ranks).filter(([, r]) => isRank(r))),
      emeralds: new Set(p.emeralds.filter((k) => known.has(k))),
    };
    return this.view;
  }

  // --- Write keys --------------------------------------------------------------------

  /** A stored key per id in a bucket; a retry of the same id reuses it. */
  keyFor(bucket: string, id: string): string {
    const map = this.bucket(bucket);
    const known = map[id];
    if (typeof known === 'string' && known !== '') return known;
    const key = mintUuidV7();
    map[id] = key;
    this.keys[bucket] = map;
    this.writeKeys();
    return key;
  }

  /** One id per level attempt, saved before any earn. False: only in memory, don't send. */
  beginAttempt(zone: string, act: number): boolean {
    this.runId = mintUuidV7();
    this.runZone = zone;
    this.runAct = act;
    this.runOnDisk = false;
    return this.persistRun();
  }

  currentRunId(): string {
    return this.runId;
  }

  runMatches(zone: string, act: number): boolean {
    return this.runId !== '' && this.runZone === zone && this.runAct === act;
  }

  isRunOnDisk(): boolean {
    return this.runOnDisk;
  }

  persistRun(): boolean {
    if (this.runId === '') return false;
    this.keys.run_id = this.runId;
    this.keys.run_zone = this.runZone;
    this.keys.run_act = this.runAct;
    if (!this.writeKeys()) {
      this.runOnDisk = false;
      return false;
    }
    this.runOnDisk = String(Storage.readJson(SAVE_KEYS.writeKeys).run_id ?? '') === this.runId;
    return this.runOnDisk;
  }

  earnRecord(runId: string): EarnRecord | null {
    const rec = this.earnMap()[runId];
    if (!isObj(rec) || !('amount' in rec)) return null;
    const owner = ownerOf(rec);
    return owner ? { amount: Number(rec.amount), acked: rec.acked === true, owner } : { amount: Number(rec.amount), acked: rec.acked === true };
  }

  /**
   * Saves {amount, acked: false} for this run id. An existing amount is kept,
   * so a second completion cannot change the body that belongs to the key.
   * `owner` is the hub account playing; only that account resends it
   * (unackedEarns). False means it is not stored; do not send.
   */
  commitEarn(runId: string, amount: number, owner: string | null = null): boolean {
    if (runId === '' || amount <= 0) return false;
    if (this.earnOnDisk(runId)) return true;
    const earns = this.earnMap();
    const existing = this.earnRecord(runId);
    const fresh: Json = { amount, acked: false };
    if (owner) fresh.owner = owner;
    earns[runId] = existing ? withOwner(existing, {}) : fresh;
    this.keys.earn_by_run = earns;
    if (!this.writeKeys()) return false;
    return this.earnOnDisk(runId);
  }

  /**
   * Lowers an unacked earn's amount to `max` (only for earns the server refused
   * as over its per-event maximum, which it never stores). Returns the amount now saved.
   */
  capEarn(runId: string, max: number): number {
    const rec = this.earnRecord(runId);
    if (!rec) return 0;
    if (rec.acked || rec.amount <= max) return rec.amount;
    const earns = this.earnMap();
    earns[runId] = withOwner(rec, { amount: max, acked: false, capped: true });
    this.keys.earn_by_run = earns;
    this.writeKeys();
    return this.earnRecord(runId)?.amount ?? max;
  }

  ackEarn(runId: string): void {
    if (runId === '') return;
    const earns = this.earnMap();
    let rec: EarnRecord | null = this.earnRecord(runId);
    if (!rec) {
      const disk = Storage.readJson(SAVE_KEYS.writeKeys).earn_by_run;
      if (isObj(disk) && isObj(disk[runId]) && 'amount' in (disk[runId] as Json)) {
        const d = disk[runId] as Json;
        const owner = ownerOf(d);
        rec = owner ? { amount: Number(d.amount), acked: d.acked === true, owner } : { amount: Number(d.amount), acked: d.acked === true };
      }
    }
    if (!rec) return;
    earns[runId] = withOwner(rec, { acked: true });
    this.keys.earn_by_run = earns;
    this.writeKeys();
  }

  /**
   * Unacked earns that were actually stored: {runId, amount}. With `account`,
   * only that account's own earns: another account's stay for it, and a record
   * with no owner (a standalone clear queued by an older build) is never sent,
   * since standalone clears pay no hub Tickets. Without `account`: every one (tests).
   */
  unackedEarns(account?: string | null): { runId: string; amount: number }[] {
    const out: { runId: string; amount: number }[] = [];
    for (const [runId, rec] of Object.entries(this.earnMap())) {
      if (!isObj(rec) || rec.acked === true || !this.earnOnDisk(runId)) continue;
      const owner = ownerOf(rec);
      if (account !== undefined && (owner === undefined || owner !== account)) continue;
      const amount = Number(rec.amount ?? 0);
      if (amount > 0) out.push({ runId, amount });
    }
    return out;
  }

  /** Saves an act time to post for this run. False when it was already answered (nothing to send). */
  commitScore(runId: string, rec: ScoreRecord): boolean {
    const scores = this.scoreMap();
    const known = scores[runId];
    if (isObj(known)) return known.acked !== true;
    scores[runId] = { ...rec, acked: false };
    this.keys.score_by_run = scores;
    this.writeKeys();
    return true;
  }

  /**
   * The hub answered this run's post. `kept`: its time is on the board, which keeps one best time
   * per player, so slower ones still waiting for the same account and kind of session are done too.
   */
  ackScore(runId: string, kept: boolean): void {
    const scores = this.scoreMap();
    const rec = scores[runId];
    if (!isObj(rec)) return;
    scores[runId] = { ...rec, acked: true };
    if (kept) {
      for (const [id, other] of Object.entries(scores)) {
        if (!isObj(other) || other.acked === true || other.owner !== rec.owner || other.ranked !== rec.ranked) continue;
        if (Number(other.time) >= Number(rec.time)) scores[id] = { ...other, acked: true };
      }
    }
    this.keys.score_by_run = scores;
    this.writeKeys();
  }

  /** The fastest act time still to be posted for `owner` in this kind of session, or null. */
  pendingScore(owner: string, ranked: boolean): (ScoreRecord & { runId: string }) | null {
    let best: (ScoreRecord & { runId: string }) | null = null;
    for (const [runId, rec] of Object.entries(this.scoreMap())) {
      if (!isObj(rec) || rec.acked === true || rec.owner !== owner || rec.ranked !== ranked) continue;
      const time = Number(rec.time);
      const act = Number(rec.act);
      if (!(time > 0) || !Number.isFinite(time) || typeof rec.zone !== 'string' || !Number.isInteger(act)) continue;
      if (!best || time < best.time) best = { runId, time, zone: rec.zone, act, owner, ranked };
    }
    return best;
  }

  /** The act-time posts, with what another tab saved (an ack there sticks here). */
  private scoreMap(): Json {
    return mergeEarnMap(Storage.readJson(SAVE_KEYS.writeKeys).score_by_run, this.keys.score_by_run);
  }

  /** Raw key file (tests, migration). */
  rawKeys(): Json {
    return this.keys;
  }

  private earnMap(): Json {
    const earns = this.keys.earn_by_run;
    if (!isObj(earns)) {
      const fresh: Json = {};
      this.keys.earn_by_run = fresh;
      return fresh;
    }
    return earns;
  }

  private earnOnDisk(runId: string): boolean {
    const earns = Storage.readJson(SAVE_KEYS.writeKeys).earn_by_run;
    if (!isObj(earns)) return false;
    const rec = earns[runId];
    if (!isObj(rec) || !('amount' in rec)) return false;
    const mem = this.earnRecord(runId);
    if (!mem) return true;
    return Number(rec.amount) === mem.amount;
  }

  private bucket(name: string): Json {
    const map = this.keys[name];
    return isObj(map) ? map : {};
  }

  private writeKeys(): boolean {
    const disk = Storage.readJson(SAVE_KEYS.writeKeys);
    if (Object.keys(disk).length > 0) this.keys = mergeKeys(disk, this.keys);
    // After the merge, which would otherwise bring back what an earlier write pruned.
    this.keys = pruneKeys(this.keys);
    return Storage.writeJson(SAVE_KEYS.writeKeys, this.keys);
  }
}

export function mergeKeys(disk: Json, local: Json): Json {
  const merged: Json = structuredClone(disk);
  for (const [key, value] of Object.entries(local)) {
    if (key === 'earn_by_run' || key === 'score_by_run') merged[key] = mergeEarnMap(disk[key], value);
    else if (key === 'relic' || key === 'earn' || key === 'event') merged[key] = mergeIdMap(disk[key], value);
    else if (key === 'exchange_pending') merged[key] = disk[key] ?? value;
    else merged[key] = value;
  }
  return merged;
}

/**
 * Bounds the key file. Entries are in the order they were first written (the merge keeps the
 * stored order and appends), so the oldest come first. `relic` keeps its newest RELIC_KEYS_KEPT
 * event keys: one is minted per clear (its id carries the run id) and only that clear's own
 * report ever uses it. `earn_by_run` keeps every pending earn (the outbox) and the newest
 * ACKED_EARNS_KEPT acked ones (a stale tab's unacked copy of a pruned one could come back
 * unacked; the server's idempotency key still credits it once).
 */
export function pruneKeys(keys: Json): Json {
  const relic = keys.relic;
  if (isObj(relic)) {
    const ids = Object.keys(relic);
    if (ids.length > RELIC_KEYS_KEPT) {
      const kept: Json = {};
      for (const id of ids.slice(ids.length - RELIC_KEYS_KEPT)) kept[id] = relic[id];
      keys.relic = kept;
    }
  }
  const earns = keys.earn_by_run;
  if (isObj(earns)) {
    const done = Object.keys(earns).filter((id) => !isObj(earns[id]) || (earns[id] as Json).acked === true);
    if (done.length > ACKED_EARNS_KEPT) {
      const drop = new Set(done.slice(0, done.length - ACKED_EARNS_KEPT));
      const kept: Json = {};
      for (const [id, rec] of Object.entries(earns)) if (!drop.has(id)) kept[id] = rec;
      keys.earn_by_run = kept;
    }
  }
  const scores = keys.score_by_run;
  if (isObj(scores)) {
    const ids = Object.keys(scores);
    const done = ids.filter((id) => !isObj(scores[id]) || (scores[id] as Json).acked === true);
    const waiting = ids.filter((id) => !done.includes(id));
    const timeOf = (id: string) => Number((scores[id] as Json).time);
    const drop = new Set([
      ...done.slice(0, Math.max(0, done.length - SCORES_KEPT)),
      ...waiting.sort((a, b) => timeOf(a) - timeOf(b)).slice(SCORES_KEPT),
    ]);
    if (drop.size > 0) keys.score_by_run = Object.fromEntries(Object.entries(scores).filter(([id]) => !drop.has(id)));
  }
  return keys;
}

function mergeEarnMap(diskValue: unknown, localValue: unknown): Json {
  const merged: Json = isObj(diskValue) ? structuredClone(diskValue) : {};
  if (!isObj(localValue)) return merged;
  for (const [runId, localRec] of Object.entries(localValue)) {
    if (!(runId in merged)) {
      merged[runId] = localRec;
      continue;
    }
    const diskRec = merged[runId];
    const localAcked = isObj(localRec) && localRec.acked === true;
    const diskAcked = isObj(diskRec) && diskRec.acked === true;
    // An ack must stick. A stale unacked copy must not bring it back or
    // change the amount the other tab already saved, except a cap to the
    // server's maximum (capEarn), which only ever lowers an unacked amount.
    if (localAcked && !diskAcked) merged[runId] = localRec;
    else if (
      !localAcked &&
      !diskAcked &&
      isObj(localRec) &&
      isObj(diskRec) &&
      localRec.capped === true &&
      Number(localRec.amount) < Number(diskRec.amount)
    ) {
      merged[runId] = localRec;
    }
  }
  return merged;
}

function mergeIdMap(diskValue: unknown, localValue: unknown): Json {
  const merged: Json = isObj(diskValue) ? structuredClone(diskValue) : {};
  if (isObj(localValue)) for (const [id, v] of Object.entries(localValue)) if (!(id in merged)) merged[id] = v;
  return merged;
}
