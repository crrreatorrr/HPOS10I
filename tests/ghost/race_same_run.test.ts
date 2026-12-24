// A rival chosen from the hub never touches the game: the recorded run of Zone 1 Act 1 is the same bit for
// bit on every tick, with the same time, Tickets and progress and the same things told to the hub, with a
// rival, with a broken one, with one who is still on his way, and with none. The HUD and the tally are
// drawn all the while.

import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Settings } from '../../src/core/settings';
import { runFinished, type FinishedRun } from '../../src/ghost/ghost_run';
import { installGhost } from '../../src/ghost/install';
import { GhostRaces } from '../../src/ghost/races';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import type { Player } from '../../src/player/player';
import { Fonts } from '../../src/runtime/font';
import { Gfx } from '../../src/runtime/gfx';
import { tree } from '../../src/runtime/tree';
import { Hud } from '../../src/ui/hud/hud';
import { ScoreTally } from '../../src/ui/tally/score_tally';
import { busyHub, enter, settle, type RaceHub } from './race_hub';
import { playCourse, registerActs, Z1_ACT1 } from './real_run';

const drawer = tree as unknown as { gfx: Gfx | null };
const ANN = { userId: 'ann', name: 'ANN', ticks: 3323 };

interface Log { ticks: string[]; after: string; words: Set<string>; race: FinishedRun['against']; puts: number }

function blankContext(): CanvasRenderingContext2D {
  const anything: unknown = new Proxy(() => anything, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : anything) });
  return new Proxy({}, { get: () => () => anything, set: () => true }) as unknown as CanvasRenderingContext2D;
}

const snapshot = (p: Player): string => [
  p.globalPosition.x, p.globalPosition.y, p.velocity.x, p.velocity.y, p.groundSpeed, p.state, p.groundAngle, p.facing,
  GameState.tickets, GameState.score, GameState.lives, GameState.attemptTime, GameState.levelTime,
].join();

/** Ten minutes on for each run: the pause the hub wants between two ghosts is over. */
const now = performance.now.bind(performance);
let later = 0;

async function play(prepare: (hub: RaceHub) => Promise<void>): Promise<Log> {
  later += 600_000;
  Settings.reset();
  Storage.use(memoryStore());
  GameState.resetGame();
  const hub = busyHub();
  await enter(hub);
  hub.gate = null;
  await prepare(hub);
  const hud = new Hud();
  tree.root.addChild(hud);
  const log: Log = { ticks: [], after: '', words: new Set(), race: null, puts: 0 };
  const spy = vi.spyOn(Fonts.smallOutline, 'draw').mockImplementation((_g, text) => void log.words.add(text));
  drawer.gfx = new Gfx(blankContext());
  runFinished.once(({ against }) => (log.race = against));
  await playCourse(Z1_ACT1, (_root, player) => {
    log.ticks.push(snapshot(player));
    if (log.ticks.length % 8 === 0) tree.render(0.5);
  });
  const tally = new ScoreTally('z1_retro_rush_hills');
  tree.root.addChild(tally);
  tree.advance(30);
  tree.render(0.5);
  await settle();
  log.after = JSON.stringify({
    clear: HubClient.lastClear, scores: hub.scores, told: hub.told, bonus: [tally.timeBonus, tally.ticketBonus, tally.rank],
    ghost: Storage.store.getItem(`${SAVE_KEYS.ghost}z1_retro_rush_hills:1`), best: HubClient.bestTime('z1_retro_rush_hills', 1),
  });
  log.puts = hub.of('ghosts.put').length;
  tally.free();
  hud.free();
  spy.mockRestore();
  drawer.gfx = null;
  return log;
}

beforeAll(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + later);
  registerActs();
  installGhost();
  ScoreTally.watchBanks();
});
afterAll(() => {
  drawer.gfx = null;
  HubClient.shutdown();
  Settings.reset();
  vi.restoreAllMocks();
});

it('the same run, time and rewards with a rival, a broken one, a late one and none', async () => {
  const none = await play(async () => undefined);
  expect(none.ticks.length).toBeGreaterThan(1500);
  expect(none.race).toBeNull();
  expect(none.puts).toBe(1);
  const plain = JSON.parse(none.after) as { scores: number[]; told: string[]; ghost: string | null };
  expect(plain.scores.length).toBe(1);
  expect(plain.told.length).toBeGreaterThan(0);
  expect(plain.ghost).not.toBeNull();
  expect([...none.words].filter((w) => /ANN/.test(w))).toEqual([]);

  const cases: [string, RegExp, (hub: RaceHub) => Promise<void>][] = [
    ['a rival', /^RACING ANN  0:55\.38$/, () => GhostRaces.choose(ANN)],
    ['a broken rival', /^ANN IS NOT IN THIS RACE$/, (hub) => {
      hub.texts.set('ann', hub.texts.get('ann')!.replace('CQDA', 'CQDB'));
      return GhostRaces.choose(ANN);
    }],
    ['a rival on his way', /^ANN IS NOT IN THIS RACE$/, async (hub) => {
      hub.trouble['ghosts.get'] = ['silence'];
      void GhostRaces.choose(ANN);
    }],
  ];
  for (const [name, start, prepare] of cases) {
    const other = await play(prepare);
    const at = none.ticks.findIndex((line, i) => line !== other.ticks[i]);
    expect(at, `${name}, first difference on tick ${at}:\n  ${none.ticks[at]}\n  ${other.ticks[at]}`).toBe(-1);
    expect(other.ticks.length, name).toBe(none.ticks.length);
    expect(other.after, name).toBe(none.after);
    // The words were there, so this did compare a race with a run alone.
    expect([...other.words].some((w) => start.test(w)), `${name}: ${[...other.words].join(' | ')}`).toBe(true);
    const goal = [...other.words].filter((w) => /ANN WON BY|YOU BEAT ANN|THE SAME TIME/.test(w));
    expect(goal.length, name).toBe(name === 'a rival' ? 1 : 0);
    expect(other.race?.rival ?? null, name).toBe(name === 'a rival' ? true : null);
    expect(other.puts, name).toBe(1);
  }
}, 600_000);
