// GRAPHICS changes drawing only (src/ui/graphics.ts): the same inputs in FULL and in LIGHT give the
// same game, tick by tick. A recorded run of a whole act (dust, tickets, enemies, a goal) and a boss
// fight up to the last explosion are played once in each mode, drawn all the while, and compared:
// where Sproto is, how fast, his state, the clock, the score, the tickets, the enemies and the boss.
// Speed effects are on, so everything LIGHT leaves out is there to be left out.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BOSS_ARENAS } from '../../src/bosses/register';
import { GameState } from '../../src/core/game_state';
import { Settings, type GraphicsMode } from '../../src/core/settings';
import type { Enemy } from '../../src/levels/enemies/enemy_base';
import { installBackdrop } from '../../src/levels/common/backdrop';
import { registerNewContent } from '../../src/levels/content';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerCoreTypes } from '../../src/levels/scenes';
import type { Player } from '../../src/player/player';
import { installPlayerVisuals } from '../../src/player/visuals_setup';
import { Gfx } from '../../src/runtime/gfx';
import { tree } from '../../src/runtime/tree';
import { Graphics } from '../../src/ui/graphics';
import { loadLevelData, zoneActs } from '../../tools/qa/level_lint';
import { playAct } from '../../tools/qa/playtest_bot';
import { enterArena, landHit, openArena } from '../bosses/helpers';
import { releaseAll, step } from '../helpers/world';

/** A drawing context that takes every call and draws nothing, but counts what would show. */
let pictures = 0;
let marks = 0;
function blankContext(): CanvasRenderingContext2D {
  const shows = new Set(['fillRect', 'drawImage', 'fill', 'stroke']);
  const anything: unknown = new Proxy(() => anything, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : anything) });
  return new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (): unknown => { if (shows.has(k)) marks++; return anything; }),
  }) as unknown as CanvasRenderingContext2D;
}
function draw(): void {
  pictures++;
  tree.render(0.5);
}

const drawer = tree as unknown as { gfx: Gfx | null };

beforeAll(() => {
  registerCoreTypes();
  registerObjects();
  registerEnemies();
  registerNewContent();
  installPlayerVisuals();
  installBackdrop();
});
afterEach(() => {
  drawer.gfx = null;
  releaseAll();
  Settings.reset();
  Graphics.useHints(null);
});

function setUp(mode: GraphicsMode): void {
  Settings.reset();
  Settings.data.comfortMotion = false;
  Settings.data.speedEffects = true;
  Settings.data.graphics = mode;
  expect(Settings.speedEffectsEnabled).toBe(true);
  expect(Graphics.light).toBe(mode === 'light');
  drawer.gfx = new Gfx(blankContext());
  pictures = 0;
  marks = 0;
}

/** Everything that counts about one tick. Plain numbers, unrounded: equal means bit for bit. */
function snapshot(p: Player): string {
  const enemies = tree.getNodesInGroup<Enemy>('enemies');
  const alive = enemies.filter((e) => e.alive);
  const at = alive.reduce((sum, e) => sum + e.globalPosition.x + e.globalPosition.y * 3, 0);
  return [
    p.globalPosition.x, p.globalPosition.y, p.velocity.x, p.velocity.y, p.groundSpeed, p.state,
    GameState.levelTime, GameState.score, GameState.tickets, GameState.lives, alive.length, at,
  ].join(' ');
}

function expectSame(full: string[], light: string[]): void {
  const at = full.findIndex((line, i) => line !== light[i]);
  expect(at, `first difference at tick ${at}:\n  FULL  ${full[at]}\n  LIGHT ${light[at]}`).toBe(-1);
  expect(light.length).toBe(full.length);
}

describe('the same game in FULL and in LIGHT', () => {
  it('Zone 1 Act 1, a whole recorded run', async () => {
    const act = zoneActs().find((a) => a.zone === 'z1_retro_rush_hills' && a.stage === 1)!;
    const timeline: unknown = JSON.parse(readFileSync(join(__dirname, '../levels/inputs/z1_act1_run.json'), 'utf8'));
    const play = async (mode: GraphicsMode) => {
      setUp(mode);
      const log: string[] = [];
      const result = await playAct({
        data: loadLevelData(act.file), zone: act.zone, stage: act.stage, timeline, itemBoxes: false, stopOnDeath: true, frames: 4200,
        onTick: (frame, _root, player) => {
          log.push(snapshot(player));
          if (frame % 4 === 0) draw();
        },
      });
      return { log, result, marks: marks / pictures };
    };
    const full = await play('full');
    const light = await play('light');
    expect(full.result.completed).toBe(true);
    expect(full.log.length).toBeGreaterThan(3000);
    expectSame(full.log, light.log);
    expect(light.result.completedFrame).toBe(full.result.completedFrame);
    expect(light.result.levelTime).toBe(full.result.levelTime);
    // Both runs really were drawn, and LIGHT drew less.
    expect(light.marks).toBeGreaterThan(0);
    expect(light.marks).toBeLessThan(full.marks);
  }, 300_000);

  it('a boss fight, down to the last explosion', async () => {
    const play = async (mode: GraphicsMode) => {
      setUp(mode);
      const w = await openArena(() => Promise.resolve(BOSS_ARENAS['boss:rug_pull']()));
      enterArena(w);
      const log: string[] = [];
      const note = () => log.push(`${snapshot(w.player)} ${w.boss.hitsTaken} ${w.boss.position.x} ${w.boss.position.y} ${w.hurts}`);
      for (let hit = 0; hit < 12 && !w.boss.isDefeated; hit++) {
        expect(landHit(w)).toBe(true);
        note();
        for (let i = 0; i < 40; i++) {
          step(1);
          note();
          if (i % 4 === 0) draw();
        }
      }
      expect(w.boss.isDefeated).toBe(true);
      for (let i = 0; i < 300; i++) {
        step(1);
        note();
        if (i % 4 === 0) draw();
      }
      return log;
    };
    const full = await play('full');
    const light = await play('light');
    expectSame(full, light);
  }, 300_000);
});
