// Ghost races through the hub, without menus: when there are any, who is in the list, choosing a rival,
// what is forgotten when a visit ends, and sending the own run (after the board's answer, once, only a
// faster one, at the contract's pace, and in silence when it does not work).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { runFinished } from '../../src/ghost/ghost_run';
import { installGhost } from '../../src/ghost/install';
import { ASKS_A_MINUTE, GhostRaces, PUT_EVERY_MS, RACE_ACT, RACE_LAYOUT, racerName, RIVAL_CHECK_MS } from '../../src/ghost/races';
import { GhostRival } from '../../src/ghost/rival';
import { HubClient, VISIT_PENDING_LIMIT_MS } from '../../src/hub/hub_client';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import { Vec2 } from '../../src/runtime/vec2';
import { buildMiniLevel } from '../levels/level_world';
import { step } from '../helpers/world';
import { ghostText, reachGoal, setUpWorld, startAct } from './ghost_world';
import { busyHub, COURSE, enter, RaceHub, row, SAMPLE_EMPTY, SAMPLE_LIST, SAMPLE_PUT, SAMPLE_TEXT, settle, type Trouble } from './race_hub';

const Z1 = 'z1_retro_rush_hills';
/** The chosen rival's time, as the next attempt at Zone 1 Act 1 would race him. */
const raced = () => GhostRival.load(RACE_ACT, RACE_LAYOUT)?.ticks ?? null;
const people = () => ({ friends: GhostRaces.list?.friends.map((r) => r.name), best: GhostRaces.list?.best.map((r) => r.name) });

/** One clock for all tests that only goes forward, ten minutes on for each: no call of one counts for the next. */
let clock = 0;

beforeAll(() => {
  installGhost();
  setUpWorld();
  for (const id of ['level:z1_retro_rush_hills/act1', 'level:z1_retro_rush_hills/act2']) {
    Scenes.register(id, () => {
      const level = buildMiniLevel(new Vec2(200, -19), 0);
      level.useSceneRouter = true;
      level.zoneId = Z1;
      return level;
    });
  }
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime((clock += 600_000));
  Storage.use(memoryStore());
  Settings.reset();
  HubClient.shutdown();
  GameState.resetGame();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  HubClient.shutdown();
  SceneRouter.zoneId = '';
  vi.restoreAllMocks();
});

/** A clean run of `ticks` ticks, handed out; its text. */
async function finish(ticks: number, opts: { act?: number; zone?: string; death?: boolean } = {}): Promise<string | null> {
  let text: string | null = null;
  runFinished.once((run) => (text = run.text));
  startAct(opts.zone ?? Z1, opts.act ?? 1);
  if (opts.death) GameState.cleanRun = false;
  step(ticks - 1);
  reachGoal();
  await settle();
  return text;
}

describe('whether there are races', () => {
  it('only with a live session, a hub that has ghosts.v1 and an SDK that can ask', async () => {
    expect(GhostRaces.available).toBe(false);
    const hub = busyHub();
    await enter(hub, 'old');
    expect(GhostRaces.available).toBe(false);
    await enter(hub, 'norpc');
    expect(GhostRaces.available).toBe(false);
    hub.supports = false;
    await enter(hub);
    expect(GhostRaces.available).toBe(false);
    hub.supports = true;
    hub.session = false;
    await enter(hub);
    expect(GhostRaces.available).toBe(false);
    hub.session = true;
    await enter(hub);
    expect(GhostRaces.available).toBe(true);
    // Nobody has asked for anything, so nothing was sent.
    expect(hub.calls).toEqual([]);
  });

  it('not before the hub has answered, and a run made then sends nothing', async () => {
    const hub = busyHub();
    const sdk = hub.sdk();
    const init = sdk.init;
    let answer: () => void = () => undefined;
    const wait = new Promise<void>((done) => (answer = done));
    sdk.init = async (...args) => {
      await wait;
      return init(...args);
    };
    void HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: true });
    expect(GhostRaces.available).toBe(false);
    await finish(60);
    answer();
    await settle();
    // The time that waited goes to the board. The ghost is lost.
    expect(hub.scores.length).toBe(1);
    expect(GhostRaces.available).toBe(true);
    expect(hub.calls).toEqual([]);
  });

  it('no more once the hub says that they are off', async () => {
    const hub = busyHub();
    await enter(hub);
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    expect(raced()).toBe(3323);
    hub.trouble['ghosts.list'] = [{ code: 'unsupported' }];
    await GhostRaces.load();
    expect(GhostRaces.available).toBe(false);
    expect([GhostRaces.rival, GhostRaces.list, raced()]).toEqual([null, null, null]);
    // The next visit asks the hub anew.
    await enter(hub);
    expect(GhostRaces.available).toBe(true);
  });
});

describe('the list', () => {
  it('asks as the contract says and reads its answers', async () => {
    const hub = new RaceHub();
    hub.trouble['ghosts.list'] = [{ answer: SAMPLE_LIST.answer }, { answer: SAMPLE_EMPTY.answer }];
    await enter(hub);
    const loading = GhostRaces.load();
    expect(GhostRaces.state).toBe('loading');
    await loading;
    expect(hub.calls.map((c) => [c.id, c.body])).toEqual([['ghosts.list', { track: 'z1a1', course: 'bb4a0984', format: 1 }]]);
    expect(GhostRaces.state).toBe('ready');
    // Cat and Ann are friends and among the best: there once.
    expect(people()).toEqual({ friends: ['CAT', 'ANN'], best: ['BOB'] });
    expect(GhostRaces.list?.friends[0]).toEqual({ userId: 'cat', name: 'CAT', ticks: 30000 });
    await GhostRaces.load();
    expect(GhostRaces.list).toEqual({ mine: null, friends: [], best: [] });
  });

  it('that did not load is failed, never empty, and the last one stays', async () => {
    const hub = busyHub();
    await enter(hub);
    const bad: Trouble[] = ['offline', { code: 'rate_limited' }, { answer: { error: 'rate_limited' } }, { answer: null }, { answer: {} }, { answer: 'x' }, { answer: { friends: [], best: {} } }];
    hub.trouble['ghosts.list'] = [...bad];
    for (const what of bad) {
      await GhostRaces.load();
      expect([GhostRaces.state, GhostRaces.list], JSON.stringify(what)).toEqual(['failed', null]);
    }
    await GhostRaces.load();
    hub.trouble['ghosts.list'] = ['offline'];
    await GhostRaces.load();
    expect(GhostRaces.state).toBe('failed');
    expect(people()).toEqual({ friends: ['ANN', 'BOB'], best: ['ZOE', 'MAX'] });
  });

  it('leaves out rows that make no sense, and more rows than the contract has', async () => {
    const hub = new RaceHub();
    const junk = [null, 7, {}, { userId: 'a' }, { userId: '', name: 'x', time: 5 }, { userId: 'a', name: 'x', time: 0 }, { userId: 'a', name: 'x', time: 1.5 }, { userId: 'a', name: 'x', time: '9' }, { userId: 'a', name: 'x', time: 36001 }, { userId: 'ok', name: 'Ok', time: 9 }];
    hub.trouble['ghosts.list'] = [{ answer: { mine: { time: 'soon' }, friends: junk, best: Array.from({ length: 40 }, (_, i) => row(`p${i}`, 100 + i)) } }];
    await enter(hub);
    await GhostRaces.load();
    expect(GhostRaces.list?.mine).toBeNull();
    expect(people()).toEqual({ friends: ['OK'], best: ['P0', 'P1', 'P2', 'P3', 'P4'] });
  });

  it('asks once for two who want it at once, and never more often than the hub answers', async () => {
    const hub = busyHub();
    await enter(hub);
    vi.advanceTimersByTime(60_001);
    await Promise.all([GhostRaces.load(), GhostRaces.load()]);
    expect(hub.of('ghosts.list').length).toBe(1);
    for (let i = 0; i < 50; i++) await GhostRaces.load();
    expect(hub.of('ghosts.list').length).toBe(ASKS_A_MINUTE);
    expect(GhostRaces.state).toBe('failed');
    vi.advanceTimersByTime(60_001);
    await GhostRaces.load();
    expect(GhostRaces.state).toBe('ready');
  });
});

describe('names from the hub', () => {
  it('are printed in letters every font has, in one line, cut, and never empty', () => {
    expect(racerName('Ann', 'u')).toBe('ANN');
    expect(racerName('x_X-1.2', 'u')).toBe('X_X-1.2');
    expect(racerName('Jos\u00e9 \u00c5str\u00f6m', 'u')).toBe('JOSE ASTROM');
    expect(racerName(' a\n\tb\u0000\u200b\u202e  c ', 'u')).toBe('A B C');
    expect(racerName('<b>Ann</b>', 'u')).toBe('BANNB');
    expect(racerName('Ken \u{1F525}\u{1F468}\u200d\u{1F469}', 'u')).toBe('KEN');
    expect(racerName('W'.repeat(5000), 'u')).toBe('W'.repeat(24));
    for (const nothing of ['', '   ', '\u6e08\u307f', '...', '---', null, undefined, 7, {}, ['Ann']]) expect(racerName(nothing, '3f2a-99'), String(nothing)).toBe('PLAYER 3F2A');
    expect(racerName('', '\u6e08')).toBe('PLAYER');
  });
});

describe('choosing a rival', () => {
  it('asks for his ghost as the contract says, and races it once it is here', async () => {
    const hub = busyHub();
    await enter(hub);
    await GhostRaces.load();
    const [ann] = GhostRaces.list!.friends;
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    const chosen = GhostRaces.choose(ann!);
    expect(GhostRaces.rival).toEqual({ userId: 'ann', name: 'ANN', ticks: 3323, state: 'loading' });
    expect(raced()).toBeNull();
    expect(hub.of('ghosts.get').map((c) => c.body)).toEqual([{ track: 'z1a1', course: 'bb4a0984', format: 1, userId: 'ann' }]);
    open();
    await chosen;
    expect(GhostRaces.rival?.state).toBe('ready');
    expect(raced()).toBe(3323);
    await GhostRaces.choose(null);
    expect([GhostRaces.rival, raced()]).toEqual([null, null]);
  });

  it('means the own best when his ghost is not there, not readable, of another course or did not load', async () => {
    const hub = busyHub();
    await enter(hub);
    const other = ghostText(200, (t) => new Vec2(200 + t * 3, -19), 0xbb4a0985, RACE_ACT);
    const elsewhere = ghostText(200, (t) => new Vec2(200 + t * 3, -19), RACE_LAYOUT, `${Z1}:2`);
    const cases: [Trouble, string][] = [
      [{ answer: { time: null, text: null } }, 'gone'], [{ answer: { time: null } }, 'gone'], [{ answer: { time: 200, text: other } }, 'gone'],
      [{ answer: { time: 200, text: elsewhere } }, 'gone'], [{ answer: { time: 3323, text: SAMPLE_TEXT.replace('CQDA', 'CQDB') } }, 'gone'],
      [{ answer: { time: 3323, text: 'x'.repeat(200_000) } }, 'gone'], [{ answer: { time: 3323, text: { length: 3 } } }, 'gone'],
      ['offline', 'failed'], [{ code: 'rate_limited' }, 'failed'], [{ answer: { error: 'rate_limited' } }, 'failed'], [{ answer: null }, 'failed'],
    ];
    for (const [trouble, state] of cases) {
      await GhostRaces.choose({ userId: 'max', name: 'MAX', ticks: 3400 });
      expect(raced()).toBe(3323);
      hub.trouble['ghosts.get'] = [trouble];
      await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
      expect([GhostRaces.rival?.state, raced()], JSON.stringify(trouble).slice(0, 90)).toEqual([state, null]);
    }
    // The next try works.
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    expect([GhostRaces.rival?.state, raced()]).toEqual(['ready', 3323]);
  });

  it('drops the answer about somebody who is not the choice any more', async () => {
    const hub = busyHub();
    await enter(hub);
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    const first = GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    const second = GhostRaces.choose({ userId: 'nobody', name: 'NOBODY', ticks: 99 });
    open();
    await Promise.all([first, second]);
    expect(GhostRaces.rival).toMatchObject({ userId: 'nobody', state: 'gone' });
    expect(raced()).toBeNull();
    const third = GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    void GhostRaces.choose(null);
    await third;
    expect([GhostRaces.rival, raced()]).toEqual([null, null]);
  });

  it('asks again when a new list has another time for him, or not him: a block takes his ghost away', async () => {
    const hub = busyHub();
    await enter(hub);
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    await GhostRaces.load();
    await settle();
    expect(hub.of('ghosts.get').length).toBe(1);
    hub.friends = hub.friends.filter((r) => r.userId !== 'ann');
    hub.best = hub.best.filter((r) => r.userId !== 'ann');
    hub.texts.delete('ann');
    await GhostRaces.load();
    await settle();
    expect(hub.of('ghosts.get').length).toBe(2);
    expect([GhostRaces.rival?.state, raced()]).toEqual(['gone', null]);
  });

  it('is called what the hub calls him now, whatever his time is', async () => {
    const hub = busyHub();
    await enter(hub);
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    const call = (name: string) => (hub.friends = [row('ann', 3323, name)]);
    call('');
    await GhostRaces.load();
    expect(GhostRaces.rival).toEqual({ userId: 'ann', name: 'PLAYER ANN', ticks: 3323, state: 'ready' });
    // The same ghost as before: nothing to ask for.
    expect(hub.of('ghosts.get').length).toBe(1);
    expect(raced()).toBe(3323);
    startAct(Z1, 1);
    expect(GhostRaces.race?.name).toBe('PLAYER ANN');
    // Also while his ghost is on its way, and when it did not come.
    call('Eve');
    let open: () => void = () => undefined;
    const list = GhostRaces.load();
    hub.gate = new Promise((done) => (open = done));
    const chosen = GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    await list;
    expect(GhostRaces.rival).toMatchObject({ name: 'EVE', state: 'loading' });
    open();
    await chosen;
    expect(GhostRaces.rival).toMatchObject({ name: 'EVE', state: 'ready' });
    hub.trouble['ghosts.get'] = ['offline'];
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    await GhostRaces.load();
    expect(GhostRaces.rival).toMatchObject({ name: 'EVE', state: 'failed' });
  });

  it('is asked about again as an attempt starts, now and then: a rival who is gone is not raced on and on', async () => {
    const hub = busyHub();
    await enter(hub);
    await GhostRaces.load();
    await GhostRaces.choose(GhostRaces.list!.friends[0]!);
    const attempt = async (act = 1) => {
      startAct(Z1, act);
      await settle();
      return [hub.of('ghosts.list').length, hub.of('ghosts.get').length, raced()];
    };
    expect(await attempt()).toEqual([1, 1, 3323]);
    // A block, or a row that is deleted: the hub has no ghost of her for this player.
    for (const rows of ['friends', 'best'] as const) hub[rows] = hub[rows].filter((r) => r.userId !== 'ann');
    const text = hub.texts.get('ann')!;
    hub.texts.delete('ann');
    vi.advanceTimersByTime(RIVAL_CHECK_MS - 1000);
    expect(await attempt()).toEqual([1, 1, 3323]);
    vi.advanceTimersByTime(1000);
    // Not for another act, and not when the hub cannot be asked: he stays then, and the next try comes later.
    expect(await attempt(2)).toEqual([1, 1, 3323]);
    hub.trouble['ghosts.list'] = ['offline'];
    expect(await attempt()).toEqual([2, 1, 3323]);
    expect(await attempt()).toEqual([2, 1, 3323]);
    vi.advanceTimersByTime(RIVAL_CHECK_MS);
    expect(await attempt()).toEqual([3, 2, null]);
    expect(GhostRaces.rival).toMatchObject({ name: 'ANN', state: 'gone' });
    vi.advanceTimersByTime(RIVAL_CHECK_MS);
    expect(await attempt()).toEqual([3, 2, null]);
    expect(GhostRaces.race).toMatchObject({ name: 'ANN', ticks: null });
    // Chosen just now is known well enough, and without a rival nobody is asked about.
    hub.texts.set('ann', text);
    await GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 3323 });
    expect(await attempt()).toEqual([3, 3, 3323]);
    await GhostRaces.choose(null);
    vi.advanceTimersByTime(RIVAL_CHECK_MS);
    expect(await attempt()).toEqual([3, 3, null]);
  });
});

describe('the own best run on this device', () => {
  const keep = (text: string) => Storage.store.setItem(`${SAVE_KEYS.ghost}${RACE_ACT}`, text);

  it('is known before the act is built, when it is one that would be raced, and the look removes nothing', () => {
    expect(GhostRaces.ownTicks).toBeNull();
    keep(SAMPLE_TEXT);
    expect(GhostRaces.ownTicks).toBe(3323);
    const others = [SAMPLE_TEXT.replace('CQDA', 'CQDB'), 'x', ghostText(200, (t) => new Vec2(200 + t, -19), 0xbb4a0985, RACE_ACT), SAMPLE_TEXT.replace('|1|', '|2|')];
    for (const text of others) {
      keep(text);
      expect(GhostRaces.ownTicks, text.slice(0, 40)).toBeNull();
      expect(Storage.store.getItem(`${SAVE_KEYS.ghost}${RACE_ACT}`)).toBe(text);
    }
    keep(ghostText(200, (t) => new Vec2(200 + t, -19), RACE_LAYOUT, RACE_ACT));
    expect(GhostRaces.ownTicks).toBe(200);
    Storage.use(memoryStore());
    expect(GhostRaces.ownTicks).toBeNull();
  });
});

describe('the end of a visit', () => {
  for (const [what, end] of [
    ['the session ends', async (hub: RaceHub) => hub.end()],
    ['the session ends, and getSession() still has it', async (hub: RaceHub) => hub.end('expired', true)],
    ['the player signs out somewhere', async (hub: RaceHub) => hub.end('signed_out')],
    ['another player signs in on the same page', async (hub: RaceHub) => {
      hub.playerId = 'other';
      await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
    }],
  ] as const) {
    it(`${what}: the rival and the lists are gone, and late answers change nothing`, async () => {
      const hub = busyHub();
      await enter(hub);
      await GhostRaces.load();
      await GhostRaces.choose(GhostRaces.list!.best[0]!);
      expect(raced()).toBe(3323);
      let open: () => void = () => undefined;
      hub.gate = new Promise((done) => (open = done));
      const late = [GhostRaces.load(), GhostRaces.choose(GhostRaces.list!.friends[1]!)];
      await end(hub);
      expect(GhostRaces.available).toBe(what === 'another player signs in on the same page');
      expect([GhostRaces.list, GhostRaces.rival, GhostRaces.state, raced()]).toEqual([null, null, 'idle', null]);
      open();
      await Promise.all(late);
      await settle();
      expect([GhostRaces.list, GhostRaces.rival, GhostRaces.state, raced()]).toEqual([null, null, 'idle', null]);
    });
  }

  it('a run of the visit before is not sent in the next one', async () => {
    const hub = busyHub();
    let answer: (v: unknown) => void = () => undefined;
    hub.scoreAnswer = () => new Promise((done) => (answer = done));
    await enter(hub);
    await finish(60);
    expect(hub.scores.length).toBe(1);
    hub.playerId = 'other';
    await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
    answer({ accepted: true });
    await settle();
    expect(hub.of('ghosts.put')).toEqual([]);
  });
});

it('a run that waits for its turn does not go out in the name of the next player', async () => {
  const hub = new RaceHub();
  await enter(hub);
  await finish(90);
  await finish(80);
  expect(hub.of('ghosts.put').length).toBe(1);
  // Another one comes on the same page, and his list is there before the pause is over.
  hub.playerId = 'other';
  hub.mine = null;
  await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
  await GhostRaces.load();
  expect(GhostRaces.state).toBe('ready');
  await vi.advanceTimersByTimeAsync(PUT_EVERY_MS * 3);
  expect(hub.of('ghosts.put').length).toBe(1);
});

describe('sending the own run', () => {
  it('after the answer of the board, once, as the contract says', async () => {
    const hub = new RaceHub();
    let answer: (v: unknown) => void = () => undefined;
    hub.scoreAnswer = () => new Promise((done) => (answer = done));
    await enter(hub);
    const text = await finish(80);
    expect(hub.scores).toEqual([1.333]);
    expect(hub.calls).toEqual([]);
    answer({ accepted: true, posted: true, value: 1 });
    await settle();
    // It has to know the time of the ghost there first.
    expect(hub.calls.map((c) => c.id)).toEqual(['ghosts.list', 'ghosts.put']);
    expect(hub.calls[1]!.body).toEqual({ track: 'z1a1', course: text!.split('|')[4], text });
    expect(Object.keys(hub.calls[1]!.body)).toEqual(Object.keys(SAMPLE_PUT.request));
    expect(GhostRaces.list?.mine).toBe(80);
    await settle();
    expect(hub.of('ghosts.put').length).toBe(1);
  });

  it('only when it is faster than the one there', async () => {
    const hub = new RaceHub();
    hub.mine = row('player', 70);
    await enter(hub);
    await finish(80);
    await finish(70);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hub.of('ghosts.list').length).toBe(1);
    expect(hub.of('ghosts.put')).toEqual([]);
    await finish(69);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hub.of('ghosts.put').length).toBe(1);
    // The hub had a faster one meanwhile, from another device: its answer counts from now on.
    hub.mine = row('player', 50);
    await finish(65);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(GhostRaces.list?.mine).toBe(50);
    await finish(60);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hub.of('ghosts.put').length).toBe(2);
  });

  it('never without a board time: refused, no answer, a death, another act, an arena or a guest', async () => {
    const hub = new RaceHub();
    const answers: [string, () => Promise<unknown>][] = [
      ['not eligible', async () => ({ accepted: false, reason: 'guest' })],
      ['an empty answer', async () => ({})],
      ['a refusal', async () => { throw Object.assign(new Error('x'), { code: 'implausible_score' }); }],
      ['no network', async () => { throw new TypeError('no network'); }],
    ];
    for (const [what, scoreAnswer] of answers) {
      hub.scoreAnswer = scoreAnswer;
      await enter(hub);
      expect(await finish(60), what).not.toBeNull();
      expect(hub.calls, what).toEqual([]);
    }
    hub.scoreAnswer = async () => ({ accepted: true });
    Storage.use(memoryStore());
    await enter(hub);
    for (const opts of [{ death: true }, { act: 2 }, { act: 3 }, { zone: 'test_zone' }]) await finish(60, opts);
    expect(hub.calls).toEqual([]);
    // The board takes a guest's time in Ranked.
    hub.guest = true;
    hub.ranked = true;
    await enter(hub);
    await finish(60);
    expect(hub.scores.at(-1)).toBe(1);
    expect(hub.calls).toEqual([]);
  });

  it('not with GHOST off: at the goal, or when it is its turn to go', async () => {
    const hub = new RaceHub();
    let answer: (v: unknown) => void = () => undefined;
    hub.scoreAnswer = () => new Promise((done) => (answer = done));
    await enter(hub);
    expect(GhostRaces.shares).toBe(true);
    Settings.data.ghost = false;
    expect(GhostRaces.shares).toBe(false);
    expect(await finish(90)).not.toBeNull();
    // On again before the board has answered: that run was made with it off.
    Settings.data.ghost = true;
    answer({ accepted: true });
    await settle();
    expect([hub.scores.length, hub.calls]).toEqual([1, []]);
    hub.scoreAnswer = async () => ({ accepted: true });
    await finish(80);
    await finish(70);
    expect(hub.of('ghosts.put').length).toBe(1);
    // The faster one waits for the pause between two ghosts.
    Settings.data.ghost = false;
    await vi.advanceTimersByTimeAsync(PUT_EVERY_MS * 3);
    expect(hub.of('ghosts.put').length).toBe(1);
    Settings.data.ghost = true;
    await finish(60);
    await vi.advanceTimersByTimeAsync(PUT_EVERY_MS * 3);
    expect(hub.of('ghosts.put').map((c) => Number(String(c.body.text).split('|')[3]))).toEqual([80, 60]);
  });

  it('has no second try, whatever the board says again', async () => {
    const hub = new RaceHub();
    await enter(hub);
    hub.trouble['ghosts.put'] = ['offline'];
    await finish(60);
    expect(hub.of('ghosts.put').length).toBe(1);
    HubClient.scoreAnswered.emit(HubClient.save.currentRunId(), true);
    await vi.advanceTimersByTimeAsync(PUT_EVERY_MS * 3);
    expect(hub.of('ghosts.put').length).toBe(1);
  });

  it('never a run that was played while nobody knew whether the visit is Ranked', async () => {
    const hub = new RaceHub();
    const sdk = hub.sdk();
    const init = sdk.init;
    let answer: () => void = () => undefined;
    const wait = new Promise<void>((done) => (answer = done));
    sdk.init = async (...args) => {
      await wait;
      return init(...args);
    };
    void HubClient.init({ sdk, hubUrl: '/hub/', visitStarting: true });
    startAct(Z1, 1);
    await vi.advanceTimersByTimeAsync(VISIT_PENDING_LIMIT_MS + 1);
    answer();
    await settle();
    expect(GhostRaces.available).toBe(true);
    step(60);
    reachGoal();
    await settle();
    // The open board takes such a time.
    expect(hub.scores.length).toBe(1);
    expect(hub.calls).toEqual([]);
  });

  it('is lost in silence when the hub refuses or does not answer, or the list does not come', async () => {
    const hub = new RaceHub();
    await enter(hub);
    const warn = vi.spyOn(console, 'warn');
    hub.trouble['ghosts.list'] = ['offline'];
    await finish(60);
    expect(hub.calls.map((c) => c.id)).toEqual(['ghosts.list']);
    hub.trouble['ghosts.put'] = [{ code: 'no_score' }, { answer: { error: 'bad_ghost' } }, 'offline', { code: 'rate_limited' }];
    for (let i = 1; i <= 4; i++) {
      const { revision } = GhostRaces;
      await finish(60);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(hub.of('ghosts.put').length).toBe(i);
      if (i > 1) expect(GhostRaces.revision).toBe(revision);
    }
    expect(warn).not.toHaveBeenCalled();
    await finish(60);
    expect(GhostRaces.list?.mine).toBe(60);
  });

  it('waits until the hub takes the next one', async () => {
    const hub = new RaceHub();
    await enter(hub);
    await finish(90);
    await finish(80);
    await finish(70);
    expect(hub.of('ghosts.put').length).toBe(1);
    await vi.advanceTimersByTimeAsync(PUT_EVERY_MS - 10);
    expect(hub.of('ghosts.put').length).toBe(1);
    await vi.advanceTimersByTimeAsync(PUT_EVERY_MS * 3);
    const puts = hub.of('ghosts.put');
    expect(puts.map((c) => Number(String(c.body.text).split('|')[3]))).toEqual([90, 80, 70]);
    for (let i = 1; i < puts.length; i++) expect(puts[i]!.at - puts[i - 1]!.at).toBeGreaterThanOrEqual(PUT_EVERY_MS);
  });

  it('goes with the time of an earlier failure once the board answers', async () => {
    const hub = new RaceHub();
    hub.scoreAnswer = async () => { throw new TypeError('no network'); };
    await enter(hub);
    const text = await finish(60);
    expect(hub.calls).toEqual([]);
    hub.scoreAnswer = async () => ({ accepted: true });
    (HubClient as unknown as { onOnline(): void }).onOnline();
    await settle();
    expect(hub.of('ghosts.put').map((c) => c.body.text)).toEqual([text]);
    expect(COURSE).toBe(RACE_LAYOUT.toString(16));
  });
});
