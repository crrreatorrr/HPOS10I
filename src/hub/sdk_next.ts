// What hub SDK 0.17.0 adds and this game uses: signing in from a game, how a session ended, and
// adding progress made before sign-in to an account. The vendored 0.16.1 has none of it, so every
// member is optional here and callers check for it: without it there is no SIGN IN, no question, and
// the texts of before. Once 0.17.0 is vendored, the SDK's own types can replace these.
//
// Read the module as `sdk.name` only. Passing the namespace around would keep the whole SDK in the build.

import * as sdk from '@hub-sdk';
import type { HubSdk, ProgressStore } from '@hub-sdk';

/** Why a hub session ended. Only `signed_out` stops cloud saves. */
export type SessionEndReason = 'expired' | 'superseded' | 'signed_out' | 'closed';

export type SessionState =
  | { status: 'none' }
  | { status: 'live'; leaseUntil?: number }
  | { status: 'ended'; reason: SessionEndReason; savesContinue: boolean };

/** The members of the SDK itself. */
export type HubSdkNext = HubSdk & {
  signIn?(gameId: 'hpos10i'): void;
  onSessionState?(listener: (state: SessionState) => void): () => void;
};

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

/** How a game adds a browser's progress to an account (createProgressStore's `import`). */
export interface ProgressImport<T> {
  from(device: T, account: T): T | null;
  summary?(device: T, account: T): string[];
}

export type ProgressStoreNext<T> = ProgressStore<T> & { importOffer?(): Promise<ImportOffer | null> };

type SdkModule = {
  beginHubVisit?(gameId: 'hpos10i', env: { hubUrl: string }): unknown;
  SESSION_ENDED_TEXT?: Readonly<Record<'saved' | 'device', string>>;
};

/** The SDK looks at how this page load began, and puts back the address a sign-in left from. */
export function beginVisit(hubUrl: string): void {
  (sdk as unknown as SdkModule).beginHubVisit?.('hpos10i', { hubUrl });
}

/** The words every game shows when a session ends ('' with an SDK that has none). */
export function sessionEndedText(savesContinue: boolean): string {
  return (sdk as unknown as SdkModule).SESSION_ENDED_TEXT?.[savesContinue ? 'saved' : 'device'] ?? '';
}
