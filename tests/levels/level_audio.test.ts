// LevelAudio (docs/audio/SOUND_ARCHITECTURE.md §2.11 and the low-health
// modifier in §2.8): the bed per stage, the emitters registered at ready, the
// director calls on death and the goal, and the low-health rules (on when the
// tickets reach 0 by a loss, off on a gain or a new attempt; a shielded hit or
// the 0 every act starts with never counts).

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio, type LoopHandle } from '../../src/core/audio';
import { GameState } from '../../src/core/game_state';
import {
  ACT_AMBIENCE,
  addLevelAudio,
  AMBIENCE_IDS,
  ambiencePlan,
  ARENA_AMBIENCE,
  ARENA_BED_DB,
  LevelAudio,
  LowHealth,
} from '../../src/levels/common/level_audio';
import { LevelHooks, type LevelRoot } from '../../src/levels/common/level_root';
import { FluidWell } from '../../src/levels/objects/hazards/fluid_well';
import { Waterfall } from '../../src/levels/objects/z1/waterfall';
import { Candle } from '../../src/levels/objects/z2/candle';
import { AutoscrollSection } from '../../src/levels/objects/z2/autoscroll_section';
import { Vec2 } from '../../src/runtime/vec2';
import { step } from '../helpers/world';
import { miniLevel, place, resetRun } from './level_world';

const Z1 = 'z1_retro_rush_hills';
const Z2 = 'z2_wizard_academy';
const Z3 = 'z3_capital_mansion';
const Z4 = 'z4_neon_rush_remix';

describe('level audio: beds per stage', () => {
  it('picks each act bed, act 2 variants by gain and filter', () => {
    expect(ambiencePlan(Z1, 1, 2)).toMatchObject({ bed: 'amb_z1_hills', gainDb: 0 });
    expect(ambiencePlan(Z1, 2, 2)).toMatchObject({ bed: 'amb_z1_hills', gainDb: -2, lowpassHz: 3000 });
    expect(ambiencePlan(Z1, 2, 2).distant).toEqual({ id: 'amb_z1_waterfall', gainDb: -14, lowpassHz: 1500 });
    expect(ambiencePlan(Z2, 1, 2)).toMatchObject({ bed: 'amb_z2_academy', gainDb: 0 });
    expect(ambiencePlan(Z2, 2, 2)).toMatchObject({ bed: 'amb_z2_academy', gainDb: -2, lowpassHz: 2000 });
    expect(ambiencePlan(Z3, 1, 2).bed).toBe('amb_z3_mansion');
    expect(ambiencePlan(Z3, 2, 2).bed).toBe('amb_z3_bunker');
    expect(ambiencePlan(Z4, 1, 2)).toMatchObject({ bed: 'amb_z4_neon', gainDb: 0, neon: true });
    expect(ambiencePlan(Z4, 2, 2)).toMatchObject({ bed: 'amb_z4_neon', gainDb: 1, neon: true });
    expect(ambiencePlan('test_zone', 1, 1).bed).toBe('amb_z1_hills');
  });

  it('arenas get the zone bed under the music; Capital Mansion indoors through 1.2 kHz', () => {
    for (const z of [Z1, Z2, Z4]) expect(ambiencePlan(z, 3, 2).gainDb).toBe(ARENA_BED_DB);
    expect(ambiencePlan(Z3, 3, 2)).toMatchObject({ bed: 'amb_z3_mansion', gainDb: ARENA_BED_DB, lowpassHz: 1200 });
  });

  it('an unknown zone is silent', () => {
    expect(ambiencePlan('nowhere', 1, 0).bed).toBeNull();
  });

  it('every id in the tables is a manifest id', () => {
    const manifest = JSON.parse(readFileSync('audio/sound_manifest.json', 'utf8')) as { sounds: { id: string }[] };
    const ids = new Set(manifest.sounds.map((s) => s.id));
    const used = [
      ...Object.values(AMBIENCE_IDS),
      ...[...Object.values(ACT_AMBIENCE), ...Object.values(ARENA_AMBIENCE)].flatMap((p) => [p.bed, p.distant?.id]),
    ].filter((id): id is string => !!id);
    for (const id of used) expect(ids.has(id), id).toBe(true);
  });
});

describe('level audio: low health rules', () => {
  it('turns on only when a loss empties the tickets', () => {
    const calls: boolean[] = [];
    const lh = new LowHealth((on) => calls.push(on));
    lh.reset();
    expect(calls).toEqual([false]);
    lh.tickets(0); // every act starts at 0
    expect(lh.on).toBe(false);
    lh.hurt(true, 0); // a shield took the hit
    expect(lh.on).toBe(false);
    lh.hurt(false, 0);
    expect(lh.on).toBe(true);
    lh.hurt(false, 0); // no repeat
    lh.tickets(1);
    expect(lh.on).toBe(false);
    expect(calls).toEqual([false, true, false]);
  });
});

describe('level audio: in a level', () => {
  let setBed: ReturnType<typeof vi.spyOn>;
  let emitted: { key: string; id: string; at: Vec2 }[];
  let lowHealth: boolean[];

  beforeEach(() => {
    resetRun();
    emitted = [];
    lowHealth = [];
    LevelHooks.afterReady.push(addLevelAudio);
    setBed = vi.spyOn(Audio.ambience, 'setBed').mockImplementation(() => {});
    const handle: LoopHandle = { setRate() {}, setGain() {}, setPos() {}, setX() {}, setLowpass() {}, stop() {}, active: true };
    vi.spyOn(Audio.ambience, 'emitter').mockImplementation((key, id, at) => {
      emitted.push({ key, id, at: at as Vec2 });
      return handle;
    });
    vi.spyOn(Audio.director, 'setLowHealth').mockImplementation((on: boolean) => {
      lowHealth.push(on);
    });
  });

  afterEach(() => {
    LevelHooks.afterReady.splice(LevelHooks.afterReady.indexOf(addLevelAudio), 1);
    vi.restoreAllMocks();
  });

  function level(beforeReady?: (root: LevelRoot) => void): LevelRoot {
    return miniLevel(new Vec2(64, -19), 0, 2000, beforeReady);
  }

  it('sets the bed and registers an emitter per waterfall, candle and well', () => {
    const root = level((r) => {
      const fall = place(r, new Waterfall(), new Vec2(400, -200));
      fall.size = new Vec2(48, 128);
      place(r, new Candle(), new Vec2(600, 0));
      place(r, new FluidWell(), new Vec2(800, 0), { fluid: 'poison' });
    });
    expect(root.findChildOfType(LevelAudio)).not.toBeNull();
    expect(setBed).toHaveBeenCalledWith('amb_z1_hills', expect.objectContaining({ gainDb: 0 }));
    const ids = emitted.map((e) => e.id).sort();
    expect(ids).toEqual([AMBIENCE_IDS.well, AMBIENCE_IDS.waterfall, AMBIENCE_IDS.candle].sort());
    const fall = emitted.find((e) => e.id === AMBIENCE_IDS.waterfall)!;
    expect(fall.at.x).toBe(424);
    expect(fall.at.y).toBe(-136);
  });

  it('low health: a hit that empties the tickets turns it on, a ticket turns it off', () => {
    const root = level();
    const player = root.player!;
    expect(lowHealth).toEqual([false]); // reset at the start of the attempt
    GameState.addTickets(5);
    player.hurt(player.globalPosition.add(new Vec2(-10, 0)));
    expect(GameState.tickets).toBe(0);
    expect(lowHealth).toEqual([false, true]);
    GameState.addTickets(1);
    expect(lowHealth).toEqual([false, true, false]);
  });

  it('low health: a shielded hit at 0 tickets does not count', () => {
    const root = level();
    const player = root.player!;
    player.moves.give('shield');
    player.hurt(player.globalPosition.add(new Vec2(-10, 0)));
    expect(player.state).toBe('hurt');
    expect(lowHealth).toEqual([false]);
  });

  it('the broom loop is asked every tick with one key and one options object, and stops after', () => {
    const asked: { key: string; opts: unknown }[] = [];
    const stops: string[] = [];
    vi.spyOn(Audio, 'loop').mockImplementation((key, _id, opts) => {
      asked.push({ key, opts });
      return { setRate() {}, setGain() {}, setPos() {}, setX() {}, setLowpass() {}, stop() {}, active: true };
    });
    vi.spyOn(Audio, 'stopLoop').mockImplementation((key) => void stops.push(key));
    let section: AutoscrollSection | null = null;
    const root = level((r) => {
      section = place(r, new AutoscrollSection(), new Vec2(200, 0));
    });
    const la = root.findChildOfType(LevelAudio)!;
    asked.length = 0;
    section!.active = true;
    la.physicsProcess();
    la.physicsProcess();
    la.physicsProcess();
    const broom = asked.filter((a) => a.key.endsWith(':broom'));
    expect(broom).toHaveLength(3);
    expect(broom[1]!.key).toBe(broom[0]!.key);
    expect(broom[2]!.opts).toBe(broom[0]!.opts);
    section!.active = false;
    la.physicsProcess();
    expect(stops).toContain(broom[0]!.key);
  });

  it('an arena bed stays at its base through the fight (the director makes the only fight dip)', () => {
    const root = level();
    const la = root.findChildOfType(LevelAudio)!;
    Object.defineProperty(la, 'arena', { value: true });
    setBed.mockClear();
    vi.spyOn(Audio.director, 'state', 'get').mockReturnValue('boss_p1');
    for (let i = 0; i < 5; i++) la.physicsProcess();
    expect(setBed).not.toHaveBeenCalled();
  });

  it('tells the director about a death and the goal', () => {
    const died = vi.spyOn(Audio.director, 'playerDied').mockImplementation(() => {});
    const goal = vi.spyOn(Audio.director, 'goal').mockImplementation(() => {});
    let root = level();
    root.completeLevel();
    expect(goal).toHaveBeenCalledTimes(1);
    root = level();
    root.player!.kill();
    step(1);
    expect(died).toHaveBeenCalledTimes(1);
  });
});
