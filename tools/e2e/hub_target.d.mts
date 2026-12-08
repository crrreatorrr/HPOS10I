// Types for hub_target.mjs (the e2e script runs it in plain node; the unit test imports it).

export class HubTargetError extends Error {}

export type DbTarget =
  | { kind: 'compose'; project: string; file: string }
  | { kind: 'container'; name: string }
  | { kind: 'url'; url: string };

export interface HubTarget {
  nakamaUrl: string;
  db: DbTarget;
}

export function resolveHubTarget(env: Record<string, string | undefined>, composeFile?: string): HubTarget;
export function psqlCommand(target: HubTarget, query: string): [string, string[]];
export function confirmSameStack(target: HubTarget, userId: string, sql: (query: string) => string): void;
