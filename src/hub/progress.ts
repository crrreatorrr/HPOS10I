// Progress per owner, kept and synced by the hub SDK's progress store
// (createProgressStore, SDK 0.8.0).
//
// One copy per owner: this browser outside a hub session ("device"), a hub
// visit whose account is not known yet ("pending", memory only), or a hub
// account (`<key>@<playerId>` in this browser plus the account's cloud save,
// so it follows the account to any device). One account never sees another's.
// Progress moves from the device into an account only when the player says yes
// to the question on the title, once per account (SDK 0.17.0): importProgress
// says what is added. The device copy is never changed by it.
//
// Progress only advances, so every copy (other tabs, other devices, the
// cloud) is combined with mergeProgress: cleared stages and won emeralds are
// unions, a best time is the lower one, a best rank the better one, and
// unlock_all is kept once any copy has it. That merge gives the same result
// in any order, so no copy overwrites another.
//
// A save from a newer build (a stale tab or a cached page can meet one in the cloud) keeps
// what this build does not know: its version, its extra fields and its extra ranks pass
// through normalize, merge and write. They are never shown. Only a save whose `v` is above
// STORE_VERSION gets this; in any other save an unknown field or rank is junk and is dropped.
//
// Not progress, and not in the store (they can go back, or are per device):
// write_keys.json (earn idempotency and the current run id), relic_slots.json,
// settings.json and controls.json.
//
// Older saves (the v0..v2 `hpos10i/progress.json`, which the Godot import
// also fills) are read into the device copy only (readLegacy) and never
// written again.

import { createProgressStore, type KeyValue, type ProgressModel, type ProgressStore, type ProgressStoreOptions } from '@hub-sdk';
import { Emeralds } from '../core/emeralds';
import { betterRank, isRank, type Rank } from '../core/rank';
import { ZoneRegistry } from '../core/zone_registry';
import type { ProgressImport } from './sdk_next';
import { SAVE_KEYS } from './storage';

/** The progress format this build writes under SAVE_KEYS.progress and to the cloud. */
export const STORE_VERSION = 3;

export interface Progress {
  /** STORE_VERSION, or the version of the newest build that wrote any part of this copy. */
  v: number;
  /** Cleared stages, `zone:act` (boss arenas are stage acts + 1). Sorted. */
  cleared: string[];
  /** Best (lowest) attempt time in seconds per act. */
  best_times: Record<string, number>;
  /** Best rank per act. In a newer build's save this can hold a rank this build does not know (isRank). */
  best_ranks: Record<string, Rank>;
  /** Emeralds.key of every emerald won. Sorted. */
  emeralds: string[];
  /** Every act open: only a save from before progress-based unlocking (legacy v0/v1, device only). */
  unlock_all: boolean;
}

type Json = Record<string, unknown>;

/**
 * A stage id: a zone id and a stage number. Ids this build does not know are
 * kept (a newer build may have written them) but never shown.
 */
const STAGE_ID = /^[a-z0-9_]{1,48}:[1-9][0-9]?$/;
/**
 * Shortest time kept, in seconds: no act can be cleared this fast. Older builds could save a
 * 0:00.00 (RESTART ACT at the goal), which no real run could beat; the clear and its emerald stay.
 */
const MIN_TIME_SEC = 1;
/** Longest time kept, in seconds (a day). Anything longer is junk. */
const MAX_TIME_SEC = 86_400;

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const isStageId = (v: unknown): v is string => typeof v === 'string' && STAGE_ID.test(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= MIN_TIME_SEC && v <= MAX_TIME_SEC;

function sortedKeys<V>(map: Map<string, V>): Record<string, V> {
  return Object.fromEntries([...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(isStageId))].sort() : [];
}

export function emptyProgress(): Progress {
  return { v: STORE_VERSION, cleared: [], best_times: {}, best_ranks: {}, emeralds: [], unlock_all: false };
}

// --- Parts of a newer save this build does not know ---------------------------------------

const KNOWN_FIELDS = ['v', 'cleared', 'best_times', 'best_ranks', 'emeralds', 'unlock_all'];
/** A newer build's rank: short, like the ones here. */
const NEWER_RANK = /^[A-Z0-9+-]{1,8}$/i;
/** Highest version believed. Anything above is junk. */
const MAX_VERSION = 9999;
/** Deepest nesting carried in an unknown field. */
const MAX_DEPTH = 12;

function versionOf(raw: Json): number {
  const v = raw.v;
  return typeof v === 'number' && Number.isInteger(v) && v > STORE_VERSION && v <= MAX_VERSION ? v : STORE_VERSION;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** An unknown value in one fixed form: object keys and lists of strings (sets, like `cleared`) sorted. */
function tidy(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'object' || depth >= MAX_DEPTH) return undefined;
  if (isTextList(value)) return [...new Set(value)].sort(byText);
  if (Array.isArray(value)) return value.map((x) => tidy(x, depth + 1) ?? null);
  const entries: [string, unknown][] = [];
  for (const [key, item] of Object.entries(value)) {
    const kept = tidy(item, depth + 1);
    if (kept !== undefined) entries.push([key, kept]);
  }
  return Object.fromEntries(entries.sort(([a], [b]) => byText(a, b)));
}

/** Kinds of unknown values, lowest first: of two different kinds the higher one is kept. */
function kindOf(value: unknown): number {
  if (value === null) return 0;
  if (typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 2;
  if (typeof value === 'string') return 3;
  if (isTextList(value)) return 4;
  return Array.isArray(value) ? 5 : 6;
}

/**
 * Two copies of an unknown (tidied) value as one. What it means is not known here, so it follows
 * the rule of the rest of the save (progress only advances): objects are joined key by key, lists
 * of strings are unions, a flag stays on, and of anything else the greater one is kept. The same
 * result in any order.
 */
function joinUnknown(a: unknown, b: unknown): unknown {
  const kind = kindOf(a);
  if (kind !== kindOf(b)) return kind > kindOf(b) ? a : b;
  if (kind === 6) return joinFields(a as Json, b as Json);
  if (kind === 4) return [...new Set([...(a as string[]), ...(b as string[])])].sort(byText);
  if (kind === 5) return byText(JSON.stringify(a), JSON.stringify(b)) >= 0 ? a : b;
  return (a as number) >= (b as number) ? a : b;
}

function joinFields(a: Json, b: Json): Json {
  const out = new Map(Object.entries(a));
  for (const [key, value] of Object.entries(b)) out.set(key, out.has(key) ? joinUnknown(out.get(key), value) : value);
  return sortedKeys(out);
}

/** The fields of a newer save this build does not know ({} for any other save). */
function unknownFields(raw: Json): Json {
  if (versionOf(raw) === STORE_VERSION) return {};
  return tidy(Object.fromEntries(Object.entries(raw).filter(([key]) => !KNOWN_FIELDS.includes(key)))) as Json;
}

/** True when rank `a` replaces `b`: a newer build's rank is kept over the ones known here. */
function rankWins(a: Rank, b: Rank | undefined): boolean {
  if (b === undefined) return true;
  if (isRank(a) && isRank(b)) return betterRank(a, b);
  return isRank(a) === isRank(b) ? byText(a, b) > 0 : isRank(b);
}

/** Any stored or cloud value as valid progress. Never throws; junk entries are dropped. */
export function normalizeProgress(raw: unknown): Progress {
  if (!isObj(raw)) return emptyProgress();
  const v = versionOf(raw);
  const newerRank = (r: unknown): r is Rank => v > STORE_VERSION && typeof r === 'string' && NEWER_RANK.test(r);
  const times = new Map<string, number>();
  if (isObj(raw.best_times)) for (const [id, t] of Object.entries(raw.best_times)) if (isStageId(id) && isTime(t)) times.set(id, t);
  const ranks = new Map<string, Rank>();
  if (isObj(raw.best_ranks)) for (const [id, r] of Object.entries(raw.best_ranks)) if (isStageId(id) && (isRank(r) || newerRank(r))) ranks.set(id, r);
  return {
    ...unknownFields(raw),
    v,
    cleared: ids(raw.cleared),
    best_times: sortedKeys(times),
    best_ranks: sortedKeys(ranks),
    emeralds: ids(raw.emeralds),
    unlock_all: raw.unlock_all === true,
  };
}

/** Keeps everything either copy earned. Commutative, associative and idempotent. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const times = new Map(Object.entries(a.best_times));
  for (const [id, t] of Object.entries(b.best_times)) {
    const mine = times.get(id);
    if (mine === undefined || t < mine) times.set(id, t);
  }
  const ranks = new Map(Object.entries(a.best_ranks));
  for (const [id, r] of Object.entries(b.best_ranks)) if (rankWins(r, ranks.get(id))) ranks.set(id, r);
  return {
    ...joinFields(unknownFields(a as unknown as Json), unknownFields(b as unknown as Json)),
    v: Math.max(a.v, b.v),
    cleared: [...new Set([...a.cleared, ...b.cleared])].sort(),
    best_times: sortedKeys(times),
    best_ranks: sortedKeys(ranks),
    emeralds: [...new Set([...a.emeralds, ...b.emeralds])].sort(),
    unlock_all: a.unlock_all || b.unlock_all,
  };
}

export const PROGRESS_MODEL: ProgressModel<Progress> = {
  empty: emptyProgress,
  normalize: normalizeProgress,
  // normalize first: the store passes stored copies through normalize, but a
  // hand-built value in an update may not be sorted or clean.
  merge: (a, b) => mergeProgress(normalizeProgress(a), normalizeProgress(b)),
};

// --- Adding this browser's progress to an account (SDK 0.17.0) ----------------------------

/** A boss arena is the stage after a zone's last act. */
function isBossArena(id: string): boolean {
  const [zoneId, stage] = id.split(':');
  const zone = ZoneRegistry.getZone(zoneId!);
  return !!zone && Number(stage) > zone.acts.length;
}

/**
 * The account's progress with this browser's added, or null when there is nothing to add. Everything
 * the account has stays; `v`, `unlock_all` and fields this build does not know are the account's own.
 *
 * Beaten boss arenas are left out: a boss pays its Tickets the first time an account beats it, so on
 * an account that mark means "already paid" (HubClient.onLevelCompleted), and no act waits for a boss.
 *
 * A save a newer build wrote is not added by this one, which would leave out what it does not know:
 * the question can be answered only once, so it waits for a page that knows it all.
 */
export function importProgress(device: Progress, account: Progress): Progress | null {
  const mine = normalizeProgress(device);
  if (mine.v !== STORE_VERSION) return null;
  const own = mergeProgress(normalizeProgress(account), emptyProgress());
  const next = mergeProgress(own, { ...mine, cleared: mine.cleared.filter((id) => !isBossArena(id)), unlock_all: false });
  return JSON.stringify(next) === JSON.stringify(own) ? null : next;
}

/** What importProgress adds, in short lines for the question: "3 acts", "1 best time". */
export function importSummary(device: Progress, account: Progress): string[] {
  const own = normalizeProgress(account);
  const next = importProgress(device, own);
  if (!next) return [];
  const count = (n: number, what: string) => (n > 0 ? [`${n} ${what}${n === 1 ? '' : 's'}`] : []);
  const changed = <V>(a: Record<string, V>, b: Record<string, V>) => Object.keys(b).filter((id) => a[id] !== b[id]).length;
  return [
    ...count(next.cleared.length - own.cleared.length, 'act'),
    ...count(next.emeralds.length - own.emeralds.length, Emeralds.NAME),
    ...count(changed(own.best_times, next.best_times), 'best time'),
    ...count(changed(own.best_ranks, next.best_ranks), 'best rank'),
  ];
}

const PROGRESS_IMPORT: ProgressImport<Progress> = { from: importProgress, summary: importSummary };

// --- Saves from before the store (`hpos10i/progress.json`) -------------------------------
//
// The old blob was versioned ({v: LEGACY_PROGRESS_VERSION, ...}); migrateProgress()
// brings an older one up step by step (no `v` = v0, before emeralds were saved; v1
// had no ranks). A blob from a newer version is read for what this build knows.

/** The last version of the old progress blob. */
export const LEGACY_PROGRESS_VERSION = 2;

/** One step per old version: PROGRESS_MIGRATIONS[n] turns a vn blob into v(n + 1). */
const PROGRESS_MIGRATIONS: Record<number, (old: Json) => Json> = {
  // v0 (no `v`): cleared and best_times only. v1 adds the won emeralds (none yet).
  0: (old) => ({ ...old, v: 1, emeralds: [] }),
  // v2 adds the best rank per act (none yet: old best times came from the
  // rewinding clock and earn no rank until the act is cleared again).
  // unlock_all: every act could be picked before v2, so a save from then keeps
  // every act open (progress-based unlocking is for saves that start on v2).
  1: (old) => ({ ...old, v: 2, best_ranks: {}, unlock_all: true }),
};

function progressVersion(blob: Json): number {
  const v = blob.v;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
}

/** Brings an old progress blob up to LEGACY_PROGRESS_VERSION (a newer one is returned as it is). */
export function migrateProgress(blob: Json): Json {
  let out = blob;
  for (let v = progressVersion(out); v < LEGACY_PROGRESS_VERSION; v = progressVersion(out)) {
    const step = PROGRESS_MIGRATIONS[v];
    if (!step) break;
    const next = step(out);
    if (progressVersion(next) <= v) break;
    out = next;
  }
  return out;
}

/**
 * The progress saved by builds before the store (`hpos10i/progress.json`, v0..v2,
 * including what the Godot import copied in). Read for the device copy only.
 * No file is a new player; any older file is migrated, so a v0 or v1 save
 * keeps every act open (unlock_all).
 */
export function readLegacyProgress(storage: KeyValue): Progress | null {
  let parsed: unknown;
  try {
    const raw = storage.getItem(SAVE_KEYS.legacyProgress);
    if (!raw) return null;
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(parsed) || Object.keys(parsed).length === 0) return null;
  return normalizeProgress(migrateProgress(parsed));
}

/** The game's progress store over `storage` (Storage.store, read through at each call). */
export function createHposProgress(storage: KeyValue, onError?: (error: unknown) => void): ProgressStore<Progress> {
  const options: ProgressStoreOptions<Progress> & { import: ProgressImport<Progress> } = {
    key: SAVE_KEYS.progress,
    model: PROGRESS_MODEL,
    storage,
    readLegacy: (s) => readLegacyProgress(s),
    onError: onError ?? ((error) => console.warn('[Save] progress could not sync with the hub', error)),
    // Only SDK 0.17.0 reads this.
    import: PROGRESS_IMPORT,
  };
  return createProgressStore<Progress>(options);
}
