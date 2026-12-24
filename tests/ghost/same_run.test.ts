// The ghost never touches the game: the same inputs on the same act give the
// same run, bit for bit on every tick, with no ghost in the build, with one on
// screen, with the option off, with a damaged one stored, and with a rival or a
// broken one. Played on the test zone (a loop, springs, a booster, enemies,
// tickets) and on a run that dies and goes on from a checkpoint, and drawn all
// the while.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Settings } from '../../src/core/settings';
import { decodeGhost, GhostWriter } from '../../src/ghost/ghost_codec';
import { GhostNode } from '../../src/ghost/ghost_node';
import { runFinished } from '../../src/ghost/ghost_run';
import { installGhost } from '../../src/ghost/install';
import { GhostRival } from '../../src/ghost/rival';
import { memoryStore, Storage } from '../../src/hub/storage';
import type { Enemy } from '../../src/levels/enemies/enemy_base';
import type { LevelRoot } from '../../src/levels/common/level_root';
import type { Player } from '../../src/player/player';
import { Gfx } from '../../src/runtime/gfx';
import { tree } from '../../src/runtime/tree';
import { actKey, playCourse, registerActs, TEST_ZONE, WITH_DEATH, type Course } from './real_run';

/** How far behind the stored ghost runs, so that it is seen and not hidden under Sproto. */
const BEHIND = 45;

interface Log {
  ticks: string[];
  /** Ticks on which the ghost could be seen. */
  seen: number;
  deaths: number;
  stored: string | null;
  /** This run's text, as handed out at the goal, and the ghost it raced. */
  text: string | null;
  against: { rival: boolean; lead: number } | null;
  /** Ticks from the goal until they were handed out. */
  wait: number;
}

const drawer = tree as unknown as { gfx: Gfx | null };

function blankContext(): CanvasRenderingContext2D {
  const anything: unknown = new Proxy(() => anything, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : anything) });
  return new Proxy({}, { get: () => () => anything, set: () => true }) as unknown as CanvasRenderingContext2D;
}

/** Everything that counts about a tick, unrounded. */
function snapshot(p: Player): string {
  const enemies = tree.getNodesInGroup<Enemy>('enemies').filter((e) => e.alive);
  return [
    `position ${p.globalPosition.x} ${p.globalPosition.y}`, `velocity ${p.velocity.x} ${p.velocity.y} ${p.groundSpeed}`, p.state, p.groundAngle, p.facing,
    `tickets ${GameState.tickets}`, `score ${GameState.score}`, `lives ${GameState.lives}`,
    `attemptTime ${GameState.attemptTime}`, `levelTime ${GameState.levelTime}`,
    `enemies ${enemies.length} ${enemies.reduce((sum, e) => sum + e.globalPosition.x + e.globalPosition.y * 3, 0)}`,
  ].join(', ');
}

async function play(course: Course, option: boolean, ghost: string | null, rival: string | null = null): Promise<Log> {
  Settings.reset();
  Settings.data.ghost = option;
  Storage.use(memoryStore());
  if (ghost !== null) Storage.store.setItem(actKey(course), ghost);
  GhostRival.choose(rival);
  drawer.gfx = new Gfx(blankContext());
  const log: Log = { ticks: [], seen: 0, deaths: 0, stored: null, text: null, against: null, wait: -1 };
  let goal = 0;
  GameState.levelCompleted.once(() => void (goal = tree.physicsFrames));
  runFinished.once(({ text, against }) => Object.assign(log, { text, against, wait: tree.physicsFrames - goal }));
  const result = await playCourse(course, (root: LevelRoot, player) => {
    log.ticks.push(snapshot(player));
    if ((root.findChildOfType(GhostNode)?.presence() ?? 0) > 0) log.seen++;
    if (log.ticks.length % 8 === 0) tree.render(0.5);
  });
  drawer.gfx = null;
  log.deaths = result.deaths.length;
  log.stored = Storage.store.getItem(actKey(course));
  return log;
}

function expectSame(plain: Log, other: Log, what: string): void {
  const at = plain.ticks.findIndex((line, i) => line !== other.ticks[i]);
  expect(at, `first difference, tick ${at}:\n  no ghost ${plain.ticks[at]}\n  ${what} ${other.ticks[at]}`).toBe(-1);
  expect(other.ticks.length).toBe(plain.ticks.length);
}

/** The same run, BEHIND ticks later: a rival that is slower but on the same road. */
function delayed(text: string, course: Course): string {
  const act = `${course.zone}:${course.stage}`;
  const layout = parseInt(text.split('|')[4]!, 16);
  const track = decodeGhost(text, act, layout)!;
  const w = new GhostWriter();
  const ticks = track.ticks + BEHIND;
  for (let t = 1; t <= ticks; t++) {
    track.seek(Math.max(t - BEHIND, 1));
    w.add(t, track.x, track.y, track.angle, track.look, track.facing);
  }
  return w.finish(act, ticks, layout)!;
}

const COURSES: [string, Course][] = [
  ['the test zone', TEST_ZONE],
  ['a run with a death', WITH_DEATH],
];
const plain = new Map<string, Log>();

beforeAll(async () => {
  registerActs();
  // Before the ghost is installed: the game without it.
  for (const [name, course] of COURSES) plain.set(name, await play(course, true, null));
  installGhost();
}, 600_000);

afterAll(() => {
  drawer.gfx = null;
  GhostRival.choose(null);
  Settings.reset();
});

describe('the same run with and without a ghost', () => {
  for (const [name, course] of COURSES) {
    it(name, async () => {
      const without = plain.get(name)!;
      expect(without.stored).toBeNull();
      expect(without.seen).toBe(0);
      expect(without.deaths).toBe(course === WITH_DEATH ? 1 : 0);
      expect(without.ticks.length).toBeGreaterThan(1500);

      const off = await play(course, false, null);
      expect(off.seen).toBe(0);
      expect(off.stored).not.toBeNull();
      expectSame(without, off, 'option off');

      const on = await play(course, true, delayed(off.stored!, course));
      expect(on.seen).toBeGreaterThan(without.ticks.length / 2);
      expect(on.stored).toBe(off.stored);
      expectSame(without, on, 'ghost on');

      const damaged = await play(course, true, off.stored!.slice(0, 200) + '~' + off.stored!.slice(201));
      expect(damaged.seen).toBe(0);
      expect(damaged.stored).toBe(off.stored);
      expectSame(without, damaged, 'damaged ghost');
    }, 600_000);

    it(`${name}, with a rival`, async () => {
      const without = plain.get(name)!;
      const own = (await play(course, true, null)).stored!;
      const slower = delayed(own, course);

      // The own best is this very run, so only the rival can be seen.
      const rival = await play(course, true, own, slower);
      expect(rival.seen).toBeGreaterThan(without.ticks.length / 2);
      expect(rival.against).toEqual({ rival: true, lead: BEHIND });
      expect(rival.stored).toBe(own);
      expect(rival.text).toBe(own);
      expect(rival.wait).toBe(0);
      expectSame(without, rival, 'rival');

      const broken = await play(course, true, slower, own.slice(0, 200) + '~' + own.slice(201));
      expect(broken.seen).toBeGreaterThan(without.ticks.length / 2);
      expect(broken.against).toEqual({ rival: false, lead: BEHIND });
      expect(broken.stored).toBe(own);
      expectSame(without, broken, 'broken rival');

      const alone = await play(course, true, null, own.slice(0, 200) + '~' + own.slice(201));
      expect(alone.seen).toBe(0);
      expect(alone.against).toBeNull();
      expect(alone.stored).toBe(own);
      expectSame(without, alone, 'broken rival and no own best');
    }, 600_000);
  }
});
