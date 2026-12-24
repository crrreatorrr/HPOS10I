// Ghost races through the hub (its contract ghosts.v1): who can be raced in Zone 1 Act 1, the rival the
// player chose, and handing the player's own runs to the hub so that others can race them. All of it is
// for the look of a race: it changes no run, no time and no reward, and nothing ever waits for it.
//
// Without a live session, with an SDK or a hub that has no ghosts, and until the hub has answered,
// `available` is false: then no menu has a RIVAL row, and only the best run on this device is raced.
//
// A rival counts from the next attempt on, once his ghost is here and can be read on this act. Until
// then, and when that fails, the own best run is raced. The choice is never saved. It goes with the
// lists when the session ends or another player comes: only an attempt already under way keeps the
// ghost it began with.
//
// The own run goes out after the board has taken its time, once, when it is faster than the ghost the
// hub has. A run that does not get there is lost, and the next one goes: there is no second try. GHOST off
// stops this as well: then nobody gets a new run of the player.

import { GameState } from '../core/game_state';
import { Settings } from '../core/settings';
import { BOARD_ACT, BOARD_ZONE, HubClient } from '../hub/hub_client';
import type { HubSdkNext } from '../hub/sdk_next';
import { decodeGhost, GHOST_VERSION, MAX_TICKS } from './ghost_codec';
import { runFinished, runStarted, type FinishedRun, type StartedRun } from './ghost_run';
import { GhostStore } from './ghost_store';
import { GhostRival } from './rival';

/** The one act with races, as the ghosts name it, and as the hub does. */
export const RACE_ACT = `${BOARD_ZONE}:${BOARD_ACT}`;
export const RACE_TRACK = 'z1a1';
/**
 * layoutOf() that act. The menu asks for rivals before the act was ever built, so the number stands here.
 * After a change of the act tests/ghost/race_layout.test.ts says the new one.
 */
export const RACE_LAYOUT = 0xbb4a0984;
const COURSE = { track: RACE_TRACK, course: RACE_LAYOUT.toString(16) };

/** The hub takes a ghost every 5 s, and answers 30 lists and 30 ghosts a minute. Refused calls count too. */
export const PUT_EVERY_MS = 5000;
export const ASKS_A_MINUTE = 30;
/**
 * The hub is asked about the chosen rival again when an attempt starts this long after the last time:
 * he may have blocked the player, have a faster ghost or be gone from the board.
 */
export const RIVAL_CHECK_MS = 120_000;
/** The most rows it sends. */
const MOST_FRIENDS = 20;
const MOST_BEST = 5;
const NAME_LENGTH = 24;

/** Somebody whose ghost can be raced. */
export interface Racer {
  userId: string;
  /** Ready to print (racerName). */
  name: string;
  /** The time of the ghost. */
  ticks: number;
}

/**
 * The chosen rival. `failed`: the hub did not answer. `gone`: it has no ghost of him any more, or one
 * that cannot be raced here. Only a `ready` one is raced.
 */
export type Rival = Racer & { state: 'loading' | 'ready' | 'failed' | 'gone' };

export interface RaceList {
  /** The time of the player's own ghost at the hub. */
  mine: number | null;
  friends: Racer[];
  /** Without the friends. */
  best: Racer[];
}

/** The attempt under way, when a rival was chosen for it. */
export interface Race {
  name: string;
  /** Null: his ghost was not here when it began, so the own best run is raced. */
  ticks: number | null;
  /** Ticks the player was faster at the goal (below 0: the rival won), null before it. */
  lead: number | null;
}

const isTicks = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_TICKS;

/**
 * A name from the hub in letters that every font of the game has: the hub's own alphabet for names, in
 * capitals (the small font's x is a times sign). One with nothing left becomes PLAYER and a bit of his id.
 */
export function racerName(raw: unknown, userId: string): string {
  const print = (text: string) => text.slice(0, 200).normalize('NFKD').toUpperCase().replace(/\s+/g, ' ').replace(/[^A-Z0-9 _.-]/g, '');
  const name = print(typeof raw === 'string' ? raw : '').replace(/ +/g, ' ').trim().slice(0, NAME_LENGTH).trim();
  return /[A-Z0-9]/.test(name) ? name : `PLAYER ${print(userId).slice(0, 4)}`.trim();
}

/** The readable rows of a part of the list, nobody twice. */
function racers(rows: unknown[], most: number, seen: Set<string>): Racer[] {
  const out: Racer[] = [];
  for (const row of rows.slice(0, most)) {
    const { userId, name, time } = (row ?? {}) as Record<string, unknown>;
    if (typeof userId !== 'string' || userId === '' || !isTicks(time) || seen.has(userId)) continue;
    seen.add(userId);
    out.push({ userId, name: racerName(name, userId), ticks: time });
  }
  return out;
}

class GhostRacesImpl {
  /** Bumped by every change, for a page that looks once a frame. */
  revision = 0;
  /** The last list that did load, kept when a later one does not. */
  list: RaceList | null = null;
  state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  rival: Rival | null = null;
  private current: (Race & { player: string | null }) | null = null;
  /** The init answer all of this belongs to; null without a live session. */
  private source: object | null = null;
  /** Bumped when the visit is over, and with every choice: an answer from before that is dropped. */
  private visit = 0;
  private pick = 0;
  /** The hub has switched the races off since the visit began. */
  private off = false;
  private loading: Promise<void> | null = null;
  /** The last run for the board, until its time is answered. */
  private waiting: { runId: string; text: string } | null = null;
  private sending: Promise<void> = Promise.resolve();
  private nextPut = 0;
  /** When the hub was last asked about the rival. */
  private checked = 0;
  /** The last stored run that was read for ownTicks. */
  private own: { text: string | null; ticks: number | null } = { text: null, ticks: null };
  private readonly asked = new Map<string, number[]>();

  constructor() {
    HubClient.stateChanged.connect(() => this.follow());
    HubClient.scoreAnswered.connect((runId, accepted) => this.onScore(runId, accepted));
    GameState.levelStarted.connect(() => (this.current = null));
    runStarted.connect((run) => this.onStart(run));
    runFinished.connect((run) => this.onFinish(run));
  }

  /** Whether rivals can be chosen now. Without it no menu has a RIVAL row. */
  get available(): boolean {
    return this.sdk() !== null;
  }

  /** Whether a run of this player can go to the hub, for others to race. */
  get shares(): boolean {
    return this.available && Settings.data.ghost && !HubClient.playsAsGuest;
  }

  /** The time of the own best run on this device, which is raced without a rival; null when there is none. */
  get ownTicks(): number | null {
    const text = GhostStore.text(RACE_ACT);
    // Read once: a menu asks on every frame.
    if (text !== this.own.text) this.own = { text, ticks: text === null ? null : (decodeGhost(text, RACE_ACT, RACE_LAYOUT)?.ticks ?? null) };
    return this.own.ticks;
  }

  /** The race of the attempt under way, for the words at the start and at the goal. Only its own player's. */
  get race(): Race | null {
    return this.current?.player === HubClient.playerId ? this.current : null;
  }

  /** Asks the hub who can be raced. The last list stays in use meanwhile, and if this fails. */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const visit = this.visit;
    this.checked = performance.now();
    this.set('loading');
    this.loading = this.ask('ghosts.list', { ...COURSE, format: GHOST_VERSION }).then((answer) => {
      if (visit !== this.visit) return;
      this.loading = null;
      if (!answer || !Array.isArray(answer.friends) || !Array.isArray(answer.best)) {
        this.set('failed');
        return;
      }
      const seen = new Set<string>();
      const mine = (answer.mine as { time?: unknown } | null | undefined)?.time;
      this.list = { mine: isTicks(mine) ? mine : null, friends: racers(answer.friends, MOST_FRIENDS, seen), best: racers(answer.best, MOST_BEST, seen) };
      const rival = this.rival;
      const row = [...this.list.friends, ...this.list.best].find((r) => r.userId === rival?.userId);
      // The name the hub gives him now, wherever the old one stood.
      if (rival && row) this.rival = { ...rival, name: row.name };
      this.set('ready');
      // He has a faster ghost by now, or none the player may race: the hub knows which.
      if (rival?.state === 'ready' && row?.ticks !== rival.ticks) void this.choose(row ?? rival);
    });
    return this.loading;
  }

  /** Races this player's ghost once it is here, from the next attempt on. Null: the own best run. */
  async choose(racer: Racer | null): Promise<void> {
    const pick = ++this.pick;
    GhostRival.choose(null);
    this.rival = racer && { ...racer, state: 'loading' };
    this.tell();
    if (!racer) return;
    this.checked = performance.now();
    const answer = await this.ask('ghosts.get', { ...COURSE, format: GHOST_VERSION, userId: racer.userId });
    if (pick !== this.pick) return;
    const text = typeof answer?.text === 'string' ? answer.text : null;
    const track = text === null ? null : decodeGhost(text, RACE_ACT, RACE_LAYOUT);
    if (track) GhostRival.choose(text);
    this.rival = { ...racer, name: this.rival?.name ?? racer.name, ticks: track?.ticks ?? racer.ticks, state: track ? 'ready' : answer ? 'gone' : 'failed' };
    this.tell();
  }

  private sdk(): HubSdkNext | null {
    if (this.off || HubClient.visitEnded) return null;
    const sdk = HubClient.liveSdk() as HubSdkNext | null;
    return typeof sdk?.rpc === 'function' && sdk.supports?.('ghosts.v1') === true ? sdk : null;
  }

  /** One call to the hub: its answer, or null when it refused or did not come. Never rejects. */
  private async ask(id: string, body: object): Promise<Record<string, unknown> | null> {
    const visit = this.visit;
    let answer: Record<string, unknown> | null = null;
    let why: unknown = 'no answer';
    try {
      const sdk = this.sdk();
      if (!sdk || !this.mayAsk(id)) return null;
      const given = await sdk.rpc!(id, body);
      if (typeof given === 'object') answer = given as Record<string, unknown> | null;
    } catch (err) {
      why = (err as { code?: unknown } | null)?.code ?? why;
    }
    if (answer && answer.error === undefined) return answer;
    why = answer?.error ?? why;
    console.info(`[Ghost] ${id} was not answered`, why);
    if (why === 'unsupported' && visit === this.visit) {
      this.off = true;
      this.forget();
    }
    return null;
  }

  /** One call more than the hub answers would only be refused, and make the wait longer. */
  private mayAsk(id: string): boolean {
    const now = performance.now();
    const last = (this.asked.get(id) ?? []).filter((at) => now - at < 60_000);
    if (last.length >= ASKS_A_MINUTE) return false;
    this.asked.set(id, [...last, now]);
    return true;
  }

  private onStart({ act, rival }: StartedRun): void {
    if (act !== RACE_ACT || !this.rival) return;
    this.current = { name: this.rival.name, ticks: rival, lead: null, player: HubClient.playerId };
    // For the next attempt, and nothing waits for it: this one has its ghost.
    if (this.rival.state === 'ready' && performance.now() - this.checked >= RIVAL_CHECK_MS) void this.load();
  }

  private onFinish({ text, against }: FinishedRun): void {
    if (this.current && against?.rival) this.current.lead = against.lead;
    // Only what the board takes: this act, without a death or a restart, in this visit.
    const clear = HubClient.lastClear;
    if (text === null || clear?.zone !== BOARD_ZONE || clear.act !== BOARD_ACT || !clear.clean) return;
    if (!this.shares || HubClient.assisted) return;
    this.waiting = { runId: HubClient.save.currentRunId(), text };
  }

  private onScore(runId: string, accepted: boolean): void {
    const run = this.waiting;
    if (run?.runId !== runId) return;
    this.waiting = null;
    const visit = this.visit;
    if (accepted) this.sending = this.sending.then(() => this.send(run.text, visit));
  }

  private async send(text: string, visit: number): Promise<void> {
    if (visit !== this.visit) return;
    if (!this.list) await this.load();
    const wait = this.nextPut - performance.now();
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    const [, , , time, course] = text.split('|');
    const { list } = this;
    // Without a list nobody knows whether it is faster. GHOST may be off by now.
    if (visit !== this.visit || !this.shares || !list || (list.mine !== null && Number(time) >= list.mine)) return;
    const answer = await this.ask('ghosts.put', { track: RACE_TRACK, course, text });
    this.nextPut = performance.now() + PUT_EVERY_MS;
    if (visit === this.visit && this.list && isTicks(answer?.time)) this.list.mine = answer.time;
  }

  /** A visit began or ended: what was known in the one before is not about this one. */
  private follow(): void {
    const source = HubClient.inSession && !HubClient.visitEnded ? HubClient.initAnswer : null;
    if (source === this.source) return;
    this.source = source;
    this.off = false;
    this.forget();
  }

  private forget(): void {
    this.visit++;
    this.pick++;
    this.list = null;
    this.loading = null;
    this.waiting = null;
    this.rival = null;
    GhostRival.choose(null);
    this.set('idle');
  }

  private set(state: GhostRacesImpl['state']): void {
    this.state = state;
    this.tell();
  }

  private tell(): void {
    this.revision++;
  }
}

export const GhostRaces = new GhostRacesImpl();
