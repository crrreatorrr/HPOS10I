// A pretend hub with ghosts for the tests: `supports` and `rpc` as hub SDK 0.17.0 has them, answered by
// the rules of the hub's contract ghosts.v1 for one player in Zone 1 Act 1. Its answers have the shape of
// the contract's own samples (hub_samples.json, copied from there).

import type { HubSdk } from '@hub-sdk';
import { HubClient } from '../../src/hub/hub_client';
import samples from './hub_samples.json';

export interface Row { userId: string; name: string; time: number }
export interface Call { id: string; body: Record<string, unknown>; at: number }
/** `silence`: no answer ever. An object is what the hub answers instead. */
export type Trouble = 'offline' | 'silence' | { code: string } | { answer: unknown };

const sample = (name: string) => samples.find((s) => s.name === name)!;
/** A real clean run of Zone 1 Act 1 in 3,323 ticks, as the contract has it. */
export const SAMPLE_PUT = sample('the ghost of a clean run of Zone 1 Act 1 has ticks, 60 a second');
export const SAMPLE_GET = sample('a ghost of Zone 1 Act 1 to race');
export const SAMPLE_LIST = sample('friends and the best, each with the fastest ghost first');
export const SAMPLE_EMPTY = sample('nobody has a ghost here yet');
export const SAMPLE_NOBODY = sample('a player without a ghost');
export const SAMPLE_TEXT = SAMPLE_GET.answer.text as string;
/** The shortest text of such a run that both sides read, and one that the hub refuses. */
export const SHORT_TEXT = sample('a ghost without a time on the board is not kept').request.text as string;
export const TEXT_OF_ANOTHER_ACT = sample('no ghost: another act').request.text as string;
export const COURSE = SAMPLE_GET.request.course as string;

export class RaceHub {
  session = true;
  supports = true;
  ranked = false;
  guest = false;
  playerId = 'player';
  mine: Row | null = null;
  friends: Row[] = [];
  best: Row[] = [];
  /** The ghosts by player. */
  readonly texts = new Map<string, string>();
  /** The next calls go wrong like this, one each. */
  readonly trouble: Record<string, Trouble[]> = {};
  /** While set, every call waits for it. */
  gate: Promise<void> | null = null;
  readonly calls: Call[] = [];
  /** The times sent to the board, and how each is answered: at once unless a test holds the answer back. */
  readonly scores: number[] = [];
  scoreAnswer: () => Promise<unknown> = async () => ({ accepted: true, posted: true });
  /** Everything else the game told the hub: Tickets earned and events. */
  readonly told: string[] = [];
  private readonly listeners = new Set<(state: object) => void>();

  of(id: string): Call[] {
    return this.calls.filter((c) => c.id === id);
  }

  private async rpc(id: string, body: Record<string, unknown> = {}): Promise<unknown> {
    this.calls.push({ id, body: { ...body }, at: performance.now() });
    if (this.gate) await this.gate;
    const trouble = this.trouble[id]?.shift();
    if (trouble === 'offline') throw new TypeError('no network');
    if (trouble === 'silence') return new Promise(() => undefined);
    if (trouble && 'code' in trouble) throw Object.assign(new Error(trouble.code), { code: trouble.code });
    if (trouble) return trouble.answer;
    if (body.track !== 'z1a1') return { error: 'bad_track' };
    const here = body.course === COURSE;
    if (id === 'ghosts.list') return here && body.format === 1 ? { mine: this.mine, friends: this.friends, best: this.best } : SAMPLE_EMPTY.answer;
    if (id === 'ghosts.get') {
      const text = here && body.format === 1 ? this.texts.get(String(body.userId)) : undefined;
      return text === undefined ? SAMPLE_NOBODY.answer : { time: Number(text.split('|')[3]), text };
    }
    if (id === 'ghosts.put') {
      if (this.guest) return { error: 'sign_in_required' };
      const time = Number(String(body.text).split('|')[3]);
      const kept = this.mine === null || time < this.mine.time;
      if (kept) this.mine = { userId: this.playerId, name: 'Player', time };
      return { kept, time: this.mine!.time };
    }
    throw new Error(`no such rpc: ${id}`);
  }

  /** The session is over, as the SDK tells the game. With `kept` its getSession() still answers. */
  end(reason = 'expired', kept = false): void {
    this.session = kept;
    for (const tell of this.listeners) tell({ status: 'ended', reason, savesContinue: reason !== 'signed_out' });
  }

  /** It goes on after all, as the SDK says it when the hub still has the session. */
  resume(): void {
    this.session = true;
    for (const tell of this.listeners) tell({ status: 'live' });
  }

  /** `old`: an SDK like the vendored 0.16.1, without `supports` and `rpc`. `norpc`: only `supports`. */
  sdk(kind: 'new' | 'old' | 'norpc' = 'new'): HubSdk {
    const never = () => new Promise<never>(() => undefined);
    const base = {
      init: async () => ({ effects: {}, ticketsCapLeft: 40, playerId: this.playerId, relics: [], ranked: this.ranked, account: { name: 'Player', guest: this.guest } }),
      getSession: () => (this.session ? { token: 't', playerId: this.playerId, game: 'hpos10i', ranked: this.ranked, expiresAt: Date.now() + 3_600_000 } : null),
      getTicketBalance: async () => ({ balance: 0 }),
      submitScore: (_board: string, value: number) => {
        this.scores.push(value);
        return this.scoreAnswer();
      },
      exit: () => undefined,
      earnTickets: async (amount: number, reason: string) => {
        this.told.push(`earn ${amount} ${reason}`);
        return { granted: amount, balance: amount };
      },
      reportEvent: async (id: string, data: unknown) => {
        this.told.push(`event ${id} ${JSON.stringify(data)}`);
        return {};
      },
      exchange: never, spendTickets: never, sellItem: never, redeemTicket: never,
    };
    const next = {
      onSessionState: (tell: (state: object) => void) => {
        this.listeners.add(tell);
        return () => this.listeners.delete(tell);
      },
      // It keeps its answer when the session ends: the game has to know that itself.
      supports: (feature: string) => this.supports && feature === 'ghosts.v1',
    };
    const rpc = { rpc: (id: string, body?: Record<string, unknown>) => this.rpc(id, body) };
    return { ...base, ...(kind === 'old' ? {} : next), ...(kind === 'new' ? rpc : {}) } as unknown as HubSdk;
  }
}

/** Lets the answers that are ready arrive. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

/** The game opened from this hub. */
export async function enter(hub: RaceHub, kind: 'new' | 'old' | 'norpc' = 'new'): Promise<void> {
  HubClient.shutdown();
  await HubClient.init({ sdk: hub.sdk(kind), hubUrl: '/hub/', visitStarting: hub.session });
  await settle();
}

export const row = (userId: string, time: number, name = userId): Row => ({ userId, name, time });

/** A hub with two friends and three of the best, one of them a friend, who all ran the contract's run. */
export function busyHub(): RaceHub {
  const hub = new RaceHub();
  hub.friends = [row('ann', 3323, 'Ann'), row('bob', 3600, 'Bob')];
  hub.best = [row('zoe', 3000, 'Zoe'), row('ann', 3323, 'Ann'), row('max', 3400, 'Max')];
  for (const id of ['ann', 'bob', 'zoe', 'max']) hub.texts.set(id, SAMPLE_TEXT);
  return hub;
}
