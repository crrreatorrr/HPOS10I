// Sanity checks for the core singletons (port of tests/core/test_core.gd):
// physics constants and units, GameState, SceneRouter, Difficulty,
// ZoneRegistry, Emeralds, input actions and timelines. Godot-only checks
// (project layer names, display stretch, the boot menu scene, the export
// presets, InputMap focus-out handling) have no counterpart in the runtime.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseTimeline } from '../../src/core/dev';
import { Difficulty } from '../../src/core/difficulty';
import { Emeralds } from '../../src/core/emeralds';
import { CHAIN_SCORES, GameState, START_LIVES } from '../../src/core/game_state';
import { Vec2 } from '../../src/runtime/vec2';
import { Layers } from '../../src/core/layers';
import { accel, defaultPhysics, frames, speed } from '../../src/core/physics_constants';
import { SceneRouter } from '../../src/core/scene_router';
import { GAME_OVER_SCENE, MAIN_SCENE, MENU_SCENES, Scenes, TITLE_SCENE } from '../../src/core/scenes';
import { Tuning } from '../../src/core/tuning';
import { ZoneRegistry, ZONES } from '../../src/core/zone_registry';
import { ACTIONS, PAD_AXES } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { crashGuard, type CrashInfo } from '../../src/runtime/crash_guard';
import { checked } from '../helpers/check';

/** A dummy scene that remembers which id built it. */
class Dummy extends Node {
  constructor(readonly sceneId: string) {
    super(`Dummy:${sceneId}`);
  }
}

const Z1 = 'z1_retro_rush_hills';
const Z2 = 'z2_wizard_academy';

/** Registers dummy scenes for the menus and Zone 1 (acts and boss). */
function registerDummies(): void {
  for (const id of [MAIN_SCENE, TITLE_SCENE, GAME_OVER_SCENE, ...ZoneRegistry.getZone(Z1)!.acts, ZoneRegistry.getZone(Z1)!.boss]) {
    Scenes.register(id, () => new Dummy(id));
  }
}

/** Flushes pending scene changes (they apply at the end of a tick). */
function flush(): void {
  tree.physicsStep();
}

function sceneId(): string {
  return tree.currentScene instanceof Dummy ? tree.currentScene.sceneId : '';
}

beforeEach(() => {
  GameState.resetGame();
  GameState.clearEmeralds();
  flush();
});

afterEach(() => {
  GameState.resetGame();
});

describe('physics constants', () => {
  it(
    'match the Guide',
    checked((c) => {
      const p = defaultPhysics();
      c.eq(p.acceleration, 0.046875, 'acceleration');
      c.eq(p.deceleration, 0.5, 'deceleration');
      c.eq(p.friction, 0.046875, 'friction');
      c.eq(p.top_speed, 6, 'top speed');
      c.eq(p.air_acceleration, 0.09375, 'air acceleration');
      c.eq(p.gravity, 0.21875, 'gravity');
      c.eq(p.jump_force, 6.5, 'jump force');
      c.eq(p.jump_release_speed, 4, 'jump release');
      c.eq(p.slope_factor_normal, 0.125, 'slope factor');
      c.eq(p.slope_factor_roll_up, 0.078125, 'roll uphill');
      c.eq(p.slope_factor_roll_down, 0.3125, 'roll downhill');
      c.eq(p.roll_friction, 0.0234375, 'roll friction');
      c.eq(p.roll_deceleration, 0.125, 'roll deceleration');
    }),
  );

  it(
    'unit conversion',
    checked((c) => {
      c.eq(speed(6), 360, 'top speed px/s');
      c.eq(accel(0.21875), 787.5, 'gravity px/s^2');
      c.eq(frames(120), 2, '120 frames');
    }),
  );

  it(
    'Tuning holds a live copy that resets to the shipped values',
    checked((c) => {
      Tuning.physics.top_speed = 9;
      c.eq(defaultPhysics().top_speed, 6, 'the defaults are not edited through Tuning');
      Tuning.reset();
      c.eq(Tuning.physics.top_speed, 6, 'reset restores them');
    }),
  );

  it(
    'collision layer bits follow the contract',
    checked((c) => {
      const expected: [number, number][] = [
        [Layers.TERRAIN_SOLID, 1],
        [Layers.TERRAIN_PATH_A, 2],
        [Layers.TERRAIN_PATH_B, 3],
        [Layers.TERRAIN_TOP_ONLY, 4],
        [Layers.PLAYER, 5],
        [Layers.ENEMIES, 6],
        [Layers.OBJECTS, 7],
        [Layers.HAZARDS, 8],
        [Layers.BOSS, 9],
      ];
      for (const [bit, index] of expected) c.eq(bit, 1 << (index - 1), `layer ${index}`);
    }),
  );
});

describe('input', () => {
  it(
    'has the game actions',
    checked((c) => {
      for (const a of ['move_left', 'move_right', 'move_up', 'move_down', 'jump', 'pause', 'debug_overlay']) c.true((ACTIONS as readonly string[]).includes(a), `missing input action ${a}`);
    }),
  );

  it(
    'stick diagonals read as horizontal',
    checked((c) => {
      c.true(PAD_AXES.move_down![2] > 0.71, '45-degree push must not press down');
      c.true(PAD_AXES.move_up![2] > 0.71, '45-degree push must not press up');
      c.true(PAD_AXES.move_right![2] < 0.71, '45-degree push still runs');
    }),
  );

  it(
    'an input timeline parses',
    checked((c) => {
      const events = parseTimeline(JSON.parse(readFileSync(new URL('../inputs/run_right.json', import.meta.url), 'utf8')));
      c.true(events.length >= 2, 'timeline has events');
      c.eq(events[0]?.[1], 'move_right', 'first action');
    }),
  );

  it(
    'bad timeline events are skipped',
    checked((c) => {
      const events = parseTimeline({ events: [[0, 'jump', true], ['oops'], [5, 'jump', false]] });
      c.eq(events.length, 2, 'the malformed event is skipped');
      c.eq(events[1]?.[0], 5, 'second event frame');
    }),
  );
});

describe('zones', () => {
  it(
    'stage order',
    checked((c) => {
      const z1 = ZoneRegistry.getZone(Z1)!;
      c.eq(ZoneRegistry.stagePath(Z1, 1), z1.acts[0], 'act 1');
      c.eq(ZoneRegistry.stagePath(Z1, 1), 'level:z1_retro_rush_hills/act1', 'act 1 scene id');
      c.eq(ZoneRegistry.stagePath(Z1, 3), 'boss:rug_pull', 'the boss arena after the acts');
      c.eq(ZoneRegistry.stagePath(Z1, 4), '', 'nothing after the boss');
      c.eq(ZoneRegistry.nextZoneId(Z1), Z2, 'next zone');
      c.eq(ZoneRegistry.nextZoneId('z4_neon_rush_remix'), '', 'no zone after the last');
      c.eq(ZoneRegistry.getZone(Z2)?.accessory, 'wizard_hat', 'zone 2 accessory');
      c.eq(ZoneRegistry.getZone('z3_capital_mansion')?.accessory, 'sunglasses', 'zone 3 accessory');
    }),
  );

  it(
    'release state',
    checked((c) => {
      c.true(ZoneRegistry.isReleased(Z1), 'Zone 1 released');
      c.true(ZoneRegistry.isReleased('test_zone'), 'the test zone is always open');
      c.true(ZoneRegistry.isReleased('z3_capital_mansion') && ZoneRegistry.isReleased('z4_neon_rush_remix'), 'Zones 3 and 4 released');
      c.true(!ZoneRegistry.isReleased('z9_unknown'), 'unknown zones are not');
    }),
  );
});

describe('difficulty', () => {
  it(
    'rises through the game',
    checked((c) => {
      const order: [string, number][] = [
        ['test_zone', 1],
        [Z1, 1],
        [Z1, 2],
        [Z2, 1],
        [Z2, 2],
        ['z3_capital_mansion', 1],
        ['z3_capital_mansion', 2],
        ['z4_neon_rush_remix', 1],
        ['z4_neon_rush_remix', 2],
      ];
      let previous = -1;
      for (const [zone, act] of order) {
        const d = Difficulty.forStage(zone, act);
        c.true(d > previous, `${zone} act ${act} should be harder than the act before`);
        previous = d;
      }
      c.eq(Difficulty.forStage(Z2, 3), Difficulty.BOSSES[Z2]!.d, "the boss stage uses the boss's own difficulty");
      c.eq(Difficulty.forStage('', 1), Difficulty.DEFAULT, 'playgrounds use the default');
    }),
  );

  it(
    'par is 1.5 x the best deathless bot clear, rounded up to 5 s, for every act',
    checked((c) => {
      c.eq(Difficulty.parFromBot(29.1), 45, '29.1 s -> 45');
      c.eq(Difficulty.parFromBot(30), 45, 'an exact multiple is not rounded further');
      c.eq(Difficulty.parFromBot(30.01), 50, 'rounds up');
      c.eq(Difficulty.parFromBot(110.9), 170, '110.9 s -> 170');
      for (let d = 0; d <= Difficulty.MAX; d++) {
        const frames = Difficulty.BEST_BOT_FRAMES[d]!;
        c.true(frames > 0, `a recorded bot clear for D${d}`);
        const par = Difficulty.targets(d).par_seconds;
        c.eq(par, Difficulty.parFromBot(frames / 60), `D${d}: par follows the formula`);
        c.eq(par % Difficulty.PAR_STEP, 0, `D${d}: a multiple of 5 s`);
        c.true(frames / 60 <= 0.7 * par + 1e-9, `D${d}: the bot's own clear earns S`);
      }
    }),
  );

  it(
    'targets never get easier',
    checked((c) => {
      for (let d = 1; d <= Difficulty.MAX; d++) {
        const a = Difficulty.targets(d - 1);
        const b = Difficulty.targets(d);
        c.true(b.enemies_per_screen >= a.enemies_per_screen, `enemy density at D${d}`);
        c.true(b.direction >= a.direction, `direction difficulty at D${d}`);
        c.true(b.screens >= a.screens, `length at D${d}`);
        c.true(b.tickets_per_screen <= a.tickets_per_screen, `ticket generosity at D${d}`);
        c.eq(
          Object.values(b.tiers).reduce((s, v) => s + v, 0),
          100,
          `tier mix at D${d} adds to 100`,
        );
      }
    }),
  );

  it(
    'multipliers',
    checked((c) => {
      c.eq(Difficulty.speedMult(1), 1, 'D1 speed');
      c.near(Difficulty.speedMult(8), 1.42, 0.001, 'D8 speed');
      c.near(Difficulty.intervalMult(8), 0.65, 0.001, 'D8 interval');
      c.eq(Difficulty.speedMult(0), 1, 'test zone is not easier than D1 for enemies');
      c.eq(Difficulty.telegraph(0.4, 8), Difficulty.MIN_TELEGRAPH, 'telegraph floor');
      c.near(Difficulty.telegraph(1, 8), 0.72, 0.001, 'D8 telegraph');
    }),
  );

  it(
    'ramps up within each act',
    checked((c) => {
      c.near(Difficulty.ramp(0, false), -0.5, 0.001, 'easier opening');
      c.eq(Difficulty.ramp(0.5, false), 0, "middle is the act's own difficulty");
      c.near(Difficulty.ramp(1, false), 0.75, 0.001, 'harder finale');
      c.near(Difficulty.ramp(1, true), 1.5, 0.001, 'steepest before a boss');
      let previous = -Infinity;
      for (let i = 0; i <= 20; i++) {
        const value = Difficulty.ramp(i / 20, true);
        c.true(value >= previous, `never gets easier as the act goes on (at ${i * 5}%)`);
        previous = value;
      }
      c.true(Difficulty.isPreBossAct(Z1, 2), 'Z1 act 2 leads to the boss');
      c.true(!Difficulty.isPreBossAct(Z1, 1), "Z1 act 1 doesn't");
      c.true(!Difficulty.isPreBossAct('test_zone', 1), 'the test zone has no boss');
      c.true(Difficulty.speedMult(0.75 + 8) > Difficulty.speedMult(8), "a pre-boss finale is faster than the act's middle");
    }),
  );

  it(
    'the last two bosses are the hardest',
    checked((c) => {
      let previous: ReturnType<typeof Difficulty.boss> = null;
      for (const zoneId of [Z1, Z2, 'z3_capital_mansion', 'z4_neon_rush_remix']) {
        const boss = Difficulty.boss(zoneId);
        c.true(boss !== null, `${zoneId} has boss tuning`);
        if (boss && previous) {
          c.true(boss.d > previous.d, `${zoneId} boss harder than the one before`);
          c.true(boss.weak_window <= previous.weak_window, `${zoneId} weak window not longer`);
          c.true(boss.attacks_per_cycle >= previous.attacks_per_cycle, `${zoneId} attack chain not shorter`);
        }
        previous = boss;
      }
      for (const zoneId of ['z3_capital_mansion', 'z4_neon_rush_remix']) {
        const hard = Difficulty.boss(zoneId)!;
        c.true(hard.d > Difficulty.MAX - 1, `${zoneId} boss is harder than its zone's acts`);
        c.true(hard.desperation, `${zoneId} has a desperation phase`);
        c.true(hard.ticket_refills <= 1, `${zoneId} gives almost no tickets`);
        c.true(Difficulty.telegraph(hard.telegraph, hard.d) >= Difficulty.MIN_TELEGRAPH, `${zoneId} still telegraphs every attack`);
      }
    }),
  );
});

describe('emeralds and GameState', () => {
  it(
    'one emerald per zone act',
    checked((c) => {
      c.eq(Emeralds.total(), 2 * ZONES.length, 'every act of every zone');
      c.eq(Emeralds.total(), 8, '4 zones x 2 acts');
      c.true(Emeralds.isEmeraldAct(Z1, 1), 'Z1 act 1 has one');
      c.true(Emeralds.isEmeraldAct('z4_neon_rush_remix', 2), 'Z4 act 2 has one');
      c.true(!Emeralds.isEmeraldAct(Z1, 3), 'the boss arena has none');
      c.true(!Emeralds.isEmeraldAct('test_zone', 1), 'the test zone has none');
      c.true(!Emeralds.isEmeraldAct('', 1), 'no zone, none');
    }),
  );

  it(
    'completing a level wins the act emerald once',
    checked((c) => {
      const won: string[] = [];
      const onWon = (zoneId: string, act: number) => won.push(Emeralds.key(zoneId, act));
      GameState.emeraldWon.connect(onWon);
      GameState.startLevel(Z2, 2);
      GameState.completeLevel();
      c.true(GameState.emeraldJustWon, 'first clear wins it');
      c.true(GameState.hasEmerald(Z2, 2), 'kept');
      c.eq(GameState.emeraldCount(), 1, 'count');
      GameState.startLevel(Z2, 2);
      GameState.completeLevel();
      c.true(!GameState.emeraldJustWon, "a replay doesn't win it again");
      GameState.startLevel('test_zone', 1);
      GameState.completeLevel();
      c.true(!GameState.emeraldJustWon, 'the test zone gives none');
      c.eq(won.join(), 'z2_wizard_academy:2', 'one signal');
      GameState.emeraldWon.disconnect(onWon);
      GameState.resetGame();
      c.eq(GameState.emeraldCount(), 1, 'a new run keeps the emeralds won on this save (HPOS-DEC-02)');
      GameState.clearEmeralds();
      c.eq(GameState.emeraldCount(), 0, 'clearEmeralds forgets them');
    }),
  );

  it(
    'tickets, lives and the level timer',
    checked((c) => {
      GameState.startLevel(Z1, 1);
      c.true(GameState.timerRunning, 'the timer runs from the act start');
      GameState.tick(1);
      c.eq(GameState.levelTime, 1, 'counted on ticks');
      GameState.addTickets(99);
      c.eq(GameState.lives, START_LIVES, 'no life at 99');
      GameState.addTickets(1);
      c.eq(GameState.lives, START_LIVES + 1, 'a life at 100 tickets');
      c.eq(GameState.loseTickets(), 100, 'all tickets lost');
      c.eq(GameState.tickets, 0, 'none left');
      GameState.addTickets(100);
      c.eq(GameState.lives, START_LIVES + 1, 'the 100 life is once per act');
      GameState.completeLevel();
      c.true(!GameState.timerRunning, 'the goal stops the timer');
    }),
  );
});

describe('lives and score pay once per run', () => {
  beforeEach(() => GameState.resetGame());

  it('the 100-ticket life does not pay again after RESTART or RESTART ACT, but does after a death', () => {
    GameState.startLevel(Z1, 1);
    GameState.addTickets(100);
    expect(GameState.lives).toBe(START_LIVES + 1);
    GameState.restartFromCheckpoint(true); // RESTART
    GameState.addTickets(100);
    GameState.startLevel(Z1, 1); // RESTART ACT
    GameState.addTickets(100);
    expect(GameState.lives).toBe(START_LIVES + 1);
    GameState.restartFromCheckpoint(); // a death (which took a life)
    GameState.addTickets(100);
    expect(GameState.lives).toBe(START_LIVES + 2);
    GameState.startLevel(Z1, 2); // another act
    GameState.addTickets(100);
    expect(GameState.lives).toBe(START_LIVES + 3);
  });

  it("RESTART puts the score back to the checkpoint's, RESTART ACT to the act start's; a death keeps it", () => {
    GameState.startLevel(Z1, 1);
    GameState.addScore(500);
    GameState.startLevel(Z1, 2);
    const shown: number[] = [];
    const onScore = (score: number): void => void shown.push(score);
    GameState.scoreChanged.connect(onScore);
    GameState.addScore(100);
    GameState.restartFromCheckpoint(true); // RESTART before any checkpoint
    expect(GameState.score).toBe(500);
    GameState.addScore(200);
    GameState.setCheckpoint(new Vec2(100, 0));
    for (let i = 0; i < 3; i++) {
      GameState.addScore(100); // the same enemy, back after each RESTART
      GameState.restartFromCheckpoint(true);
      expect(GameState.score).toBe(700);
    }
    expect(shown.at(-1), 'the HUD is told').toBe(700);
    GameState.addScore(100);
    GameState.restartFromCheckpoint(); // a death (which took a life)
    expect(GameState.score).toBe(800);
    GameState.startLevel(Z1, 2); // RESTART ACT
    expect(GameState.score).toBe(500);
    expect(shown.at(-1)).toBe(500);
    GameState.addScore(300);
    GameState.startLevel(Z1, 3); // the next stage
    expect(GameState.score).toBe(800);
    GameState.resetGame();
    GameState.startLevel(Z1, 1);
    GameState.restartFromCheckpoint(true);
    expect(GameState.score, 'nothing of the last run comes back').toBe(0);
    GameState.scoreChanged.disconnect(onScore);
  });

  it('what a box paid stays after both restarts, since it pays only once', () => {
    GameState.startLevel(Z1, 1);
    GameState.setCheckpoint(new Vec2(100, 0));
    GameState.addScore(100);
    expect(GameState.payBox('200,0', 10)).toBe(true);
    GameState.restartFromCheckpoint(true);
    expect(GameState.score).toBe(10);
    expect(GameState.payBox('200,0', 10)).toBe(false);
    expect(GameState.score).toBe(10);
    GameState.startLevel(Z1, 1);
    expect(GameState.score).toBe(10);
  });

  it('a box pays once per act and run; a new run pays again', () => {
    GameState.startLevel(Z1, 1);
    expect(GameState.isBoxPaid('100,0')).toBe(false);
    expect(GameState.payBox('100,0')).toBe(true);
    expect(GameState.payBox('100,0')).toBe(false);
    GameState.restartFromCheckpoint(true);
    GameState.startLevel(Z1, 1);
    expect(GameState.isBoxPaid('100,0')).toBe(true);
    GameState.startLevel(Z1, 2);
    expect(GameState.payBox('100,0')).toBe(true);
    GameState.resetGame();
    GameState.startLevel(Z1, 1);
    expect(GameState.payBox('100,0')).toBe(true);
  });
});

describe('attempt clock, clean runs and the chain score', () => {
  it('the attempt clock counts with the act clock and is never rewound; a restart makes the run unclean', () => {
    GameState.resetGame();
    GameState.startLevel(Z1, 1);
    expect(GameState.attemptTime).toBe(0);
    expect(GameState.cleanRun).toBe(true);
    GameState.tick(12);
    GameState.setCheckpoint(new Vec2(50, 0));
    GameState.tick(8);
    expect(GameState.levelTime).toBe(20);
    expect(GameState.attemptTime).toBe(20);
    GameState.restartFromCheckpoint();
    expect(GameState.levelTime).toBe(12);
    expect(GameState.attemptTime).toBe(20);
    expect(GameState.cleanRun).toBe(false);
    GameState.tick(3);
    GameState.completeLevel();
    GameState.tick(5); // the clock is stopped
    expect(GameState.levelTime).toBe(15);
    expect(GameState.attemptTime).toBe(23);
    // A fresh start resets both and is clean again.
    GameState.startLevel(Z1, 1);
    expect(GameState.attemptTime).toBe(0);
    expect(GameState.cleanRun).toBe(true);
  });

  it('chain score: 100, 200, 400, 800, then 1000 each, until the chain is reset', () => {
    GameState.resetGame();
    expect(CHAIN_SCORES).toEqual([100, 200, 400, 800, 1000]);
    expect([1, 2, 3, 4, 5, 6].map(() => GameState.chainScore())).toEqual([100, 200, 400, 800, 1000, 1000]);
    GameState.resetChain();
    expect(GameState.chainScore()).toBe(100);
    GameState.startLevel(Z1, 1);
    expect(GameState.chain).toBe(0);
  });
});

describe('SceneRouter', () => {
  beforeEach(() => {
    registerDummies();
    flush();
  });

  it(
    'menus are not gameplay',
    checked((c) => {
      c.true(MENU_SCENES.includes(MAIN_SCENE), 'main is a menu');
      c.true(MENU_SCENES.includes(TITLE_SCENE), 'title is a menu');
      SceneRouter.goTitle();
      flush();
      c.eq(SceneRouter.currentId, TITLE_SCENE, 'on the title');
      c.true(!SceneRouter.inGameplay(), 'the title is not gameplay');
    }),
  );

  it(
    'openScene rejects missing scenes',
    checked((c) => {
      const before = tree.currentScene;
      const errors: unknown[] = [];
      const original = console.error;
      console.error = (...args: unknown[]) => errors.push(args);
      try {
        SceneRouter.openScene('level:does/not/exist');
        flush();
        tree.processStep(1 / 60);
      } finally {
        console.error = original;
      }
      c.eq(tree.currentScene, before, 'no scene change');
      c.eq(errors.length, 1, 'one error logged');
    }),
  );

  it(
    'startZone goes through the acts, the boss and on',
    checked((c) => {
      const started: string[] = [];
      const onStage = (zone: string, stage: number) => started.push(`${zone}:${stage}`);
      SceneRouter.stageStarted.connect(onStage);
      SceneRouter.startZone(Z1, 1);
      flush();
      c.eq(sceneId(), 'level:z1_retro_rush_hills/act1', 'act 1 loaded');
      c.eq(SceneRouter.currentId, 'level:z1_retro_rush_hills/act1', 'currentId');
      c.true(SceneRouter.inGameplay(), 'in gameplay');
      c.eq(GameState.zoneId, Z1, 'GameState zone');
      c.eq(GameState.act, 1, 'GameState act');
      SceneRouter.nextStage();
      flush();
      c.eq(sceneId(), 'level:z1_retro_rush_hills/act2', 'act 2');
      SceneRouter.nextStage();
      flush();
      c.eq(sceneId(), 'boss:rug_pull', 'the boss arena');
      SceneRouter.nextStage();
      flush();
      // Zone 2 has no scene registered here: the ending is missing too, so the title.
      c.eq(sceneId(), TITLE_SCENE, 'no next zone built: back to the title');
      c.eq(started.join(), 'z1_retro_rush_hills:1,z1_retro_rush_hills:2,z1_retro_rush_hills:3', 'stageStarted per stage');
      SceneRouter.stageStarted.disconnect(onStage);
    }),
  );

  it('START on the title is a new run: lives and score do not carry over (after LEAVE ACT or the ending)', () => {
    SceneRouter.startZone(Z1, 1);
    flush();
    GameState.addScore(1234);
    GameState.loseLife();
    GameState.loseLife();
    SceneRouter.goTitle();
    flush();
    SceneRouter.startZone(Z1, 2);
    flush();
    expect(GameState.lives).toBe(START_LIVES);
    expect(GameState.score).toBe(0);
    // Within the run both are kept.
    GameState.addScore(50);
    GameState.addLife();
    SceneRouter.nextStage();
    flush();
    expect(GameState.lives).toBe(START_LIVES + 1);
    expect(GameState.score).toBe(50);
  });

  it(
    'only the first scene change of a frame is taken',
    checked((c) => {
      SceneRouter.startZone(Z1, 1);
      flush();
      const logs: unknown[] = [];
      const original = console.info;
      console.info = (...args: unknown[]) => logs.push(args);
      try {
        // A goal and a death on the same tick: the first request wins.
        SceneRouter.nextStage();
        SceneRouter.respawn();
        flush();
      } finally {
        console.info = original;
      }
      c.eq(sceneId(), 'level:z1_retro_rush_hills/act2', 'the first request (next stage) wins');
      c.eq(GameState.lives, START_LIVES, 'the ignored respawn took no life');
      c.eq(logs.length, 1, 'the ignored request is logged');
      // The next frame takes requests again.
      SceneRouter.respawn();
      flush();
      c.eq(GameState.lives, START_LIVES - 1, 'a later respawn takes a life');
      c.eq(sceneId(), 'level:z1_retro_rush_hills/act2', 'and reloads the act');
    }),
  );

  it(
    'respawn with no lives left is game over',
    checked((c) => {
      SceneRouter.startZone(Z1, 1);
      flush();
      GameState.lives = 1;
      SceneRouter.respawn();
      flush();
      c.eq(sceneId(), GAME_OVER_SCENE, 'game over');
      c.eq(GameState.lives, 0, 'no lives');
    }),
  );

  it(
    'an unbuilt stage falls back to the dev menu',
    checked((c) => {
      const warnings: unknown[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args);
      try {
        SceneRouter.startZone(Z2, 1);
        flush();
      } finally {
        console.warn = original;
      }
      c.eq(sceneId(), MAIN_SCENE, 'main');
      c.eq(warnings.length, 1, 'warned');
    }),
  );

  it('restart keeps the lives', () => {
    SceneRouter.startZone(Z1, 2);
    flush();
    GameState.tickets = 12;
    SceneRouter.restart();
    flush();
    expect(sceneId()).toBe('level:z1_retro_rush_hills/act2');
    expect(GameState.lives).toBe(START_LIVES);
    expect(GameState.tickets).toBe(0);
  });

  it('retryStage after a game over keeps the zone and stage and resets lives and score', () => {
    const started: string[] = [];
    const onStart = (zone: string, act: number) => started.push(`${zone}:${act}`);
    GameState.levelStarted.connect(onStart);
    SceneRouter.startZone(Z1, 3);
    flush();
    GameState.addScore(700);
    GameState.lives = 1;
    SceneRouter.respawn();
    flush();
    expect(sceneId()).toBe(GAME_OVER_SCENE);
    expect(SceneRouter.canRetryStage()).toBe(true);
    SceneRouter.retryStage();
    flush();
    expect(sceneId()).toBe('boss:rug_pull');
    expect(SceneRouter.zoneId).toBe(Z1);
    expect(SceneRouter.stage).toBe(3);
    expect(GameState.zoneId).toBe(Z1);
    expect(GameState.act).toBe(3);
    expect(GameState.lives).toBe(START_LIVES);
    expect(GameState.score).toBe(0);
    // One fresh attempt per start: the first start and the retry.
    expect(started).toEqual([`${Z1}:3`, `${Z1}:3`]);
    GameState.levelStarted.disconnect(onStart);
  });

  it('retryStage from a sandbox scene falls back to the title', () => {
    SceneRouter.openScene('level:z1_retro_rush_hills/act1');
    flush();
    expect(SceneRouter.canRetryStage()).toBe(false);
    GameState.lives = 0;
    SceneRouter.retryStage();
    flush();
    expect(sceneId()).toBe(TITLE_SCENE);
    expect(GameState.lives).toBe(START_LIVES);
  });
});

describe('the act clock while a level loads', () => {
  /** What GameClock does once per physics tick in the game (src/main.ts). */
  function runClock(ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      GameState.tick(1 / 60);
      tree.physicsStep();
    }
  }

  it('does not count the load: the act starts at 0:00 however long its files take', async () => {
    registerDummies();
    const act1 = ZoneRegistry.getZone(Z1)!.acts[0]!;
    let arrive: (scene: Node) => void = () => {};
    // A level scene loads its data and art first (a lazy chunk, then the art preload).
    Scenes.register(act1, () => new Promise<Node>((resolve) => (arrive = resolve)));
    SceneRouter.goTitle();
    flush();
    SceneRouter.startZone(Z1, 1);
    // Two seconds of download: the title is still the scene, its ticks are not act time.
    runClock(120);
    expect(sceneId()).toBe(TITLE_SCENE);
    expect(GameState.levelTime).toBe(0);
    expect(GameState.attemptTime).toBe(0);
    arrive(new Dummy(act1));
    await Promise.resolve();
    flush();
    expect(sceneId()).toBe(act1);
    expect(GameState.levelTime).toBe(0);
    expect(GameState.attemptTime).toBe(0);
  });

  it('RESTART ACT while a hub visit is pending freezes the old act until the restart lands', async () => {
    registerDummies();
    SceneRouter.startZone(Z1, 1);
    flush();
    const act1 = ZoneRegistry.getZone(Z1)!.acts[0]!;
    expect(sceneId()).toBe(act1);
    SceneRouter.currentId = act1;
    let settle: () => void = () => undefined;
    SceneRouter.beforeStage = () => new Promise<void>((r) => (settle = r));
    try {
      flush();
      SceneRouter.restartAct();
      expect(tree.paused, 'the old act stands still while the stage start waits').toBe(true);
      settle();
      for (let i = 0; i < 3; i++) await Promise.resolve();
      flush();
      expect(tree.paused).toBe(false);
      expect(sceneId()).toBe(act1);
    } finally {
      SceneRouter.beforeStage = null;
      tree.paused = false;
    }
  });

  it('a stage that fails to load halts with the "Something broke / RETRY" panel, never the dev menu', async () => {
    registerDummies();
    const act1 = ZoneRegistry.getZone(Z1)!.acts[0]!;
    Scenes.register(act1, () => Promise.reject(new Error('chunk failed')));
    const halts: CrashInfo[] = [];
    const off = crashGuard.onHalt((info) => halts.push(info));
    const errors = console.error;
    console.error = () => undefined;
    try {
      SceneRouter.goTitle();
      flush();
      SceneRouter.startZone(Z1, 1);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      flush();
      expect(sceneId()).not.toBe(MAIN_SCENE);
      expect(crashGuard.halted).toBe(true);
      expect(halts.map((h) => h.source)).toEqual(['load']);
    } finally {
      console.error = errors;
      off();
      crashGuard.resume();
    }
  });

  it('a respawn that has to load does not add the load to the attempt either', async () => {
    registerDummies();
    const act1 = ZoneRegistry.getZone(Z1)!.acts[0]!;
    SceneRouter.startZone(Z1, 1);
    flush();
    GameState.timerRunning = true;
    runClock(60);
    const played = GameState.attemptTime;
    expect(played).toBeCloseTo(1, 5);
    let arrive: (scene: Node) => void = () => {};
    Scenes.register(act1, () => new Promise<Node>((resolve) => (arrive = resolve)));
    GameState.timerRunning = false; // LevelRoot stops the clock at Player.died
    SceneRouter.respawn();
    runClock(90);
    expect(GameState.attemptTime).toBe(played);
    arrive(new Dummy(act1));
    await Promise.resolve();
    flush();
    expect(GameState.attemptTime).toBe(played);
  });
});
