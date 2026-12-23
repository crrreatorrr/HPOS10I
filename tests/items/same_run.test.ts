// Items from other games are looks: the same inputs on the same act give the same run, bit for bit on
// every tick, with no items in the build, with both worn, with none worn, with a pet and stripes that
// break, and with the pet put on and taken off again and again. Played on the test zone (a loop,
// springs, a booster, enemies, tickets), in Zone 1 Act 1 (the act whose time goes on the hub's board)
// and on a run that dies and goes on from a checkpoint, and drawn all the while. The pattern is
// tests/ghost/same_run.test.ts.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Settings } from '../../src/core/settings';
import { memoryStore, Storage } from '../../src/hub/storage';
import { HubClient } from '../../src/hub/hub_client';
import { installItems } from '../../src/items/install';
import { Items } from '../../src/items/items';
import { RacingStripes } from '../../src/items/racing_stripes';
import { Scrapjaw } from '../../src/items/scrapjaw';
import type { Enemy } from '../../src/levels/enemies/enemy_base';
import type { LevelRoot } from '../../src/levels/common/level_root';
import type { Player } from '../../src/player/player';
import type { PlayerVisual } from '../../src/player/player_visual';
import { Gfx } from '../../src/runtime/gfx';
import { tree } from '../../src/runtime/tree';
import { playCourse, registerActs, TEST_ZONE, WITH_DEATH, Z1_ACT1, type Course } from '../ghost/real_run';
import { enter, richHub } from './items_hub';

const BOTH = { pet: 'pet_scrapjaw', feet: 'racer_racing_stripes' };

interface Log {
  ticks: string[];
  /** Ticks on which the pet could be seen. */
  seen: number;
  /** Frames on which stripes were painted. */
  striped: number;
  deaths: number;
}
type Before = (root: LevelRoot, tick: number) => void;

const drawer = tree as unknown as { gfx: Gfx | null };

function blankContext(): CanvasRenderingContext2D {
  const anything: unknown = new Proxy(() => anything, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : anything) });
  return new Proxy({}, { get: () => () => anything, set: () => true }) as unknown as CanvasRenderingContext2D;
}

const visualOf = (p: Player): PlayerVisual => p.getNodeOrNull<PlayerVisual>('Visual')!;

function hubSays(row: Record<string, string | null>): void {
  (Items as unknown as { applyRow(row: Record<string, string | null>): void }).applyRow(row);
  Items.changed.emit();
}

/** Everything that counts about a tick, unrounded. */
function snapshot(root: LevelRoot, p: Player): string {
  const enemies = tree.getNodesInGroup<Enemy>('enemies').filter((e) => e.alive);
  const camera = root.camera!.globalPosition;
  return [
    `position ${p.globalPosition.x} ${p.globalPosition.y}`, `velocity ${p.velocity.x} ${p.velocity.y} ${p.groundSpeed}`, p.state, p.groundAngle, p.facing, p.collisionPath,
    `tickets ${GameState.tickets}`, `score ${GameState.score}`, `lives ${GameState.lives}`,
    `attemptTime ${GameState.attemptTime}`, `levelTime ${GameState.levelTime}`, `camera ${camera.x} ${camera.y}`,
    `enemies ${enemies.length} ${enemies.reduce((sum, e) => sum + e.globalPosition.x + e.globalPosition.y * 3, 0)}`,
  ].join(', ');
}

async function play(course: Course, before: Before = () => undefined): Promise<Log> {
  Settings.reset();
  Settings.data.ghost = false;
  drawer.gfx = new Gfx(blankContext());
  const log: Log = { ticks: [], seen: 0, striped: 0, deaths: 0 };
  const paint = vi.spyOn(Gfx.prototype, 'rect');
  const result = await playCourse(course, (root, player) => {
    log.ticks.push(snapshot(root, player));
    before(root, log.ticks.length);
    if (root.findChildOfType(Scrapjaw)?.visible) log.seen++;
    if (log.ticks.length % 8 !== 0) return;
    // The bot runs ticks only: this gives the sprite its animation and frame, as a drawn frame does.
    visualOf(player).process(8 / 60);
    paint.mockClear();
    player.findChildOfType(RacingStripes)?.draw(drawer.gfx!);
    if (paint.mock.calls.length > 0) log.striped++;
    tree.render(0.5);
  });
  paint.mockRestore();
  drawer.gfx = null;
  log.deaths = result.deaths.length;
  return log;
}

function expectSame(plain: Log, other: Log, what: string): void {
  const at = plain.ticks.findIndex((line, i) => line !== other.ticks[i]);
  expect(at, `first difference, tick ${at}:\n  no items ${plain.ticks[at]}\n  ${what} ${other.ticks[at]}`).toBe(-1);
  expect(other.ticks.length).toBe(plain.ticks.length);
}

const COURSES: [string, Course][] = [
  ['the test zone', TEST_ZONE],
  ['Zone 1 Act 1', Z1_ACT1],
  ['a run with a death', WITH_DEATH],
];
const plain = new Map<string, Log>();

beforeAll(async () => {
  Storage.use(memoryStore());
  registerActs();
  // Before the pet is installed and with nothing worn: the game without items.
  for (const [name, course] of COURSES) plain.set(name, await play(course));
  installItems();
}, 600_000);

afterAll(() => {
  drawer.gfx = null;
  HubClient.shutdown();
  Settings.reset();
});

describe('the same run with and without items', () => {
  for (const [name, course] of COURSES) {
    it(name, async () => {
      const without = plain.get(name)!;
      expect([without.seen, without.striped]).toEqual([0, 0]);
      expect(without.deaths).toBe(course === WITH_DEATH ? 1 : 0);
      expect(without.ticks.length).toBeGreaterThan(1500);

      // There are no images in these tests: with the sheet "loaded" the stripes are painted for real.
      const sheetReady: Before = (root) => {
        visualOf(root.player!).sprite!.loaded = () => true;
      };
      await enter(richHub());
      const off = await play(course, sheetReady);
      expect([off.seen, off.striped]).toEqual([0, 0]);
      expectSame(without, off, 'nothing worn');

      await enter(richHub(BOTH));
      const on = await play(course, sheetReady);
      expect(on.seen).toBeGreaterThan(without.ticks.length * 0.95);
      expect(on.striped).toBeGreaterThan(without.ticks.length / 8 / 4);
      expectSame(without, on, 'both worn');

      const changing = await play(course, (root, tick) => {
        sheetReady(root, tick);
        // As the hub's answer to a change does it; the bot leaves no time for a real one to arrive.
        if (tick % 97 === 0) hubSays({ pet: Items.worn('pet') ? null : 'pet_scrapjaw' });
        if (tick % 61 === 0) hubSays({ feet: Items.worn('feet') ? null : 'racer_racing_stripes' });
      });
      expect(changing.seen).toBeGreaterThan(without.ticks.length / 4);
      expect(changing.seen).toBeLessThan(without.ticks.length * 0.8);
      expectSame(without, changing, 'put on and off');

      await enter(richHub(BOTH));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const broken = await play(course, (root, tick) => {
        sheetReady(root, tick);
        const stripes = root.player!.findChildOfType(RacingStripes) as unknown as { paint(): void };
        stripes.paint = () => {
          throw new Error('broken stripes');
        };
        if (tick % 400 === 0) {
          (root.findChildOfType(Scrapjaw) as unknown as { follow(): void }).follow = () => {
            throw new Error('broken pet');
          };
        }
      });
      expect(warn.mock.calls.some((c) => String(c[1]).includes('broken pet'))).toBe(true);
      expect(warn.mock.calls.some((c) => String(c[1]).includes('broken stripes'))).toBe(true);
      warn.mockRestore();
      expect(broken.seen).toBeLessThan(without.ticks.length / 2);
      expectSame(without, broken, 'broken items');
    }, 600_000);
  }
});
