// What hub SDK 0.17.0 adds and this game uses: signing in from a game, how a session ended, adding
// progress made before sign-in to an account, and the item for a reached goal. The vendored 0.16.1
// has none of it, so every member is optional here and callers check for it: without it there is no
// SIGN IN, no question, no item, and the texts of before. Once 0.17.0 is vendored, the SDK's own
// types can replace these.
//
// Read the module as `sdk.name` only. Passing the namespace around would keep the whole SDK in the build.

import * as sdk from '@hub-sdk';
import type { HubSdk, ProgressStore } from '@hub-sdk';

/** Why a hub session ended. Only `signed_out` stops cloud saves. */
export type SessionEndReason = 'expired' | 'superseded' | 'signed_out' | 'closed';

export type SessionState =
  | { status: 'none' }
  | { status: 'live'; leaseUntil?: number }
  /** `atLoad`: signed out before this page loaded, so it shows this browser's own progress. */
  | { status: 'ended'; reason: SessionEndReason; savesContinue: boolean; atLoad?: true };

/** The members of the SDK itself. */
export type HubSdkNext = HubSdk & {
  signIn?(gameId: 'hpos10i'): void;
  onSessionState?(listener: (state: SessionState) => void): () => void;
  supports?(feature: 'items.v1' | 'ghosts.v1'): boolean;
  getInventory?(): Promise<Inventory>;
  /** Any call of the hub by its name: answers or rejects, and never waits in the outbox. */
  rpc?(id: string, body?: object): Promise<unknown>;
};

/** A row of the hub's item catalog: its name, and what it does at each place. */
export interface ItemDef {
  id: string;
  name: string;
  uses: Readonly<Partial<Record<string, { text: string }>>>;
}

export interface Inventory {
  defs: ReadonlyMap<string, ItemDef>;
  items: readonly { id: string }[];
  /** Each place's name as players read it, by the keys of `uses`. */
  targetNames?: Readonly<Record<string, string>>;
}

/** What became of "Add it". `pending`: added here, the next visit finishes the job. `failed`: nothing changed. */
export type ImportResult = 'imported' | 'pending' | 'failed';

/** The one question an account is asked about this browser's progress. The SDK owns the rules. */
export interface ImportOffer {
  accountName: string;
  summary: string[];
  accept(): Promise<ImportResult>;
  /** "Not mine": this browser does not ask this account again. */
  decline(): Promise<void>;
}

type ImportWords = { question(offer: Pick<ImportOffer, 'accountName' | 'summary'>): string } & Record<'accept' | 'decline' | 'later' | ImportResult, string>;

/** How a game adds a browser's progress to an account (createProgressStore's `import`). */
export interface ProgressImport<T> {
  from(device: T, account: T): T | null;
  summary?(device: T, account: T): string[];
}

export type ProgressStoreNext<T> = ProgressStore<T> & { importOffer?(): Promise<ImportOffer | null> };

type SdkModule = {
  beginHubVisit?(gameId: 'hpos10i', env: { hubUrl: string }): unknown;
  SESSION_ENDED_TEXT?: Readonly<Partial<Record<'saved' | 'device' | 'loaded', string>>>;
  IMPORT_TEXT?: Readonly<Partial<ImportWords>>;
  reportGoal?(sdk: HubSdk, init: object, goal: 'hpos10i.emeralds_complete'): Promise<string[]>;
  earnedText?(def: ItemDef, targetNames: Readonly<Record<string, string>>): string;
};

/** The SDK looks at how this page load began, and puts back the address a sign-in left from. */
export function beginVisit(hubUrl: string): void {
  (sdk as unknown as SdkModule).beginHubVisit?.('hpos10i', { hubUrl });
}

/**
 * The words every game shows when a session ends ('' with an SDK that has none). `saved`: the progress is
 * with the account. `atLoad`: the session was gone when this page loaded; an SDK without words for that
 * says `device`.
 */
export function sessionEndedText(saved: boolean, atLoad = false): string {
  const text = (sdk as unknown as SdkModule).SESSION_ENDED_TEXT;
  return text?.[saved ? 'saved' : atLoad ? 'loaded' : 'device'] ?? text?.device ?? '';
}

/**
 * The items init() itself brought: rewards that waited in the browser and went out while it ran. They
 * are in `init.items` too, but the player has not been told about them. The only reader of the field.
 */
export function newItems(init: Readonly<Record<string, unknown>>): string[] {
  return Array.isArray(init.newItems) ? init.newItems.filter((id): id is string => typeof id === 'string') : [];
}

/** The SDK's words about an import, for an SDK that lacks some of them. */
const IMPORT_WORDS: ImportWords = {
  question({ accountName, summary }) {
    const what = summary.length ? ` ${summary.join(', ')}.` : '';
    return `Add progress from this device to ${accountName}?${what} You can do this once for each game. If you choose Not mine, we will not ask again on this device.`;
  },
  accept: 'Add it',
  decline: 'Not mine',
  later: 'Ask me later',
  imported: 'Added to your account.',
  pending: 'Added on this device. The hub does not have all of it yet. The game tries again by itself.',
  failed: 'Nothing was added. Try again later.',
};

/** The question every game asks about an import, its three buttons, and what became of "Add it". */
export function importWords(): ImportWords {
  return { ...IMPORT_WORDS, ...(sdk as unknown as SdkModule).IMPORT_TEXT };
}

/** Whether this SDK can tell the hub about a reached goal. */
export function canReportGoals(): boolean {
  return typeof (sdk as unknown as SdkModule).reportGoal === 'function';
}

/**
 * Tells the hub that the account has every emerald, and resolves with the items this call was given.
 * The SDK sends it once per page load, and again under the same key only when no answer came. It never
 * rejects, and `[]` has many meanings: no answer, no session, owned already, or an older hub.
 */
export async function reportEmeralds(hub: HubSdk, init: object): Promise<string[]> {
  return (await (sdk as unknown as SdkModule).reportGoal?.(hub, init, 'hpos10i.emeralds_complete')) ?? [];
}

/** "You earned X. Use it in ..." in the SDK's words; without `places`, only the first sentence. */
export function earnedText(def: ItemDef, places: Readonly<Record<string, string>> = {}): string {
  return (sdk as unknown as SdkModule).earnedText?.(def, places) ?? `You earned ${def.name}.`;
}

/**
 * Where an item works: the SDK's "Use it in ..." of the text above. Without the names of the places, the
 * catalog's words for the plaza. '' when it has no use anywhere.
 */
export function placesText(def: ItemDef, places: Readonly<Record<string, string>> = {}): string {
  const [first, all] = [earnedText(def), earnedText(def, places)];
  return (all.startsWith(first) && all.slice(first.length).trim()) || (def.uses.hub?.text ?? '');
}
