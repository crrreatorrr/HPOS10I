// The ghost in play (src/ghost): what is recorded and kept over deaths,
// RESTART and RESTART ACT, which run is the best, when the ghost shows and
// where, what a chosen rival changes, and that storage trouble or a fault in it
// never reaches the game.
// A flat act stands in for the test zone's (ghost_world.ts); real acts are in
// runs.test.ts and same_run.test.ts.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { decodeGhost, GHOST_VERSION, GhostTrack, GhostWriter } from '../../src/ghost/ghost_codec';
import { FAR, GHOST_ALPHA, type GhostNode } from '../../src/ghost/ghost_node';
import { runFinished, type FinishedRun } from '../../src/ghost/ghost_run';
import { GhostStore, ROOM } from '../../src/ghost/ghost_store';
import { installGhost } from '../../src/ghost/install';
import { layoutOf } from '../../src/ghost/layout';
import { GhostRival } from '../../src/ghost/rival';
import { SAVE_KEYS, Storage, memoryStore, type KeyValue } from '../../src/hub/storage';
import { Gfx } from '../../src/runtime/gfx';
import { CollisionObject2D } from '../../src/runtime/physics';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { press, release, releaseAll, step } from '../helpers/world';
import {
  ACT, attemptTicks, ghost, ghostText, KEY, level, mini, reachGoal, setUpWorld, sproto, startAct, stored, storedLayout, storedTicks,
} from './ghost_world';

beforeAll(() => {
  installGhost();
  setUpWorld();
});

beforeEach(() => {
  releaseAll();
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  GhostRival.choose(null);
  mini.width = 4000;
});

afterEach(() => {
  releaseAll();
  vi.restoreAllMocks();
  tree.paused = false;
});

/** Plays the act for `ticks` ticks, holding right, and clears it. */
function play(ticks: number): number {
  startAct();
  press('move_right');
  step(ticks - attemptTicks());
  release('move_right');
  return reachGoal();
}

const track = (): GhostTrack => decodeGhost(stored()!, ACT, storedLayout())!;

/** Stores a ghost standing still at `at` for `ticks` ticks (the act must have been cleared once here). */
function standIn(at: Vec2, ticks = 2000): void {
  Storage.store.setItem(KEY, ghostText(ticks, () => at, storedLayout()));
}

/** localStorage with a fixed number of characters. */
function smallStore(size: number): KeyValue & { used(): number; full: boolean } {
  const map = new Map<string, string>();
  const used = (): number => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    full: false,
    used,
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) {
      const before = map.get(k);
      const grows = v.length - (before?.length ?? -k.length);
      if (used() + grows > size) {
        this.full = true;
        throw new Error('QuotaExceededError');
      }
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
  };
}

describe('which run is kept', () => {
  it('the first clear is kept; a faster one replaces it, a slower one does not', () => {
    expect(play(200)).toBe(200);
    expect(storedTicks()).toBe(200);
    const first = stored();
    play(260);
    expect(stored()).toBe(first);
    play(150);
    expect(storedTicks()).toBe(150);
  });

  it('a tie keeps the old ghost', () => {
    play(200);
    standIn(new Vec2(900, -19), 200);
    const old = stored();
    play(200);
    expect(stored()).toBe(old);
  });

  it('it is recorded with the option off, so turning it on later has something to show', () => {
    Settings.data.ghost = false;
    play(200);
    expect(storedTicks()).toBe(200);
    expect(ghost()!.visible).toBe(false);
  });

  it('a run that never reaches the goal is not kept', () => {
    startAct();
    step(100);
    SceneRouter.goZoneSelect();
    step(5);
    expect(stored()).toBeNull();
  });

  it('it is there on the tick after the goal, long before the tally is over', () => {
    startAct();
    step(50);
    level().completeLevel();
    expect(stored()).toBeNull();
    step(1);
    expect(storedTicks()).toBe(attemptTicks());
  });

  it('it holds where Sproto was on every tick', () => {
    const seen: Vec2[] = [];
    startAct();
    seen[attemptTicks()] = sproto().globalPosition;
    press('move_right');
    for (let i = 0; i < 300; i++) {
      if (i === 120) press('jump');
      if (i === 140) release('jump');
      step(1);
      const p = sproto();
      seen[attemptTicks()] = p.globalPosition.add(new Vec2(0, p.getRadii().y - 19));
    }
    reachGoal();
    const t = track();
    for (let tick = 1; tick < seen.length; tick++) {
      t.seek(tick);
      expect(Math.abs(t.x - seen[tick]!.x), `x at ${tick}`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(t.y - seen[tick]!.y), `y at ${tick}`).toBeLessThanOrEqual(1.5);
    }
  });
});

describe('deaths and restarts', () => {
  /** Runs right, dies, waits for the respawn, runs on and clears; where he died and came back, by tick. */
  function playWithDeath(): { died: number; at: Vec2; back: number; start: Vec2; ticks: number } {
    startAct();
    press('move_right');
    step(200);
    const first = level();
    sproto().kill();
    let died = 0;
    let at = Vec2.ZERO;
    while (level() === first) {
      if (GameState.timerRunning) {
        died = attemptTicks();
        at = sproto().globalPosition;
      }
      step(1);
    }
    const back = attemptTicks() + 1;
    step(1);
    const start = sproto().globalPosition;
    step(120);
    return { died, at, back, start, ticks: reachGoal() };
  }

  it('a death is part of the run: the fall, the respawn on its own tick, then the rest', () => {
    const run = playWithDeath();
    expect(run.back - run.died).toBeLessThanOrEqual(2);
    expect(storedTicks()).toBe(run.ticks);
    expect(run.at.distanceTo(run.start)).toBeGreaterThan(200);
    const t = track();
    t.seek(run.back - 1);
    expect(new Vec2(t.x, t.y).distanceTo(run.at)).toBeLessThan(25);
    t.seek(run.back);
    expect(new Vec2(t.x, t.y).distanceTo(run.start)).toBeLessThan(3);
  });

  it('the ghost dies and comes back where it did, without a slide between', () => {
    const run = playWithDeath();
    startAct();
    step(run.back - 1 - attemptTicks());
    const g = ghost()!;
    const before = g.position;
    step(1);
    expect(before.distanceTo(run.at)).toBeLessThan(25);
    expect(g.position.distanceTo(run.start)).toBeLessThan(3);
    expect(g._interpReset).toBe(true);
    step(1);
    expect(g._interpReset).toBe(false);
  });

  it('after the player dies the ghost goes on from the same tick in the new level', () => {
    play(900);
    startAct();
    step(100);
    const first = level();
    sproto().kill();
    while (level() === first) step(1);
    const tick = attemptTicks();
    step(1);
    expect(attemptTicks()).toBe(tick + 1);
    const t = track();
    t.seek(tick + 1);
    expect(ghost()!.position.distanceTo(new Vec2(t.x, t.y))).toBe(0);
  });

  it('RESTART goes on with the same run, RESTART ACT starts a new one', () => {
    startAct();
    press('move_right');
    step(150);
    SceneRouter.restart();
    step(2);
    step(100);
    const total = reachGoal();
    expect(total).toBeGreaterThanOrEqual(250);
    expect(storedTicks()).toBe(total);

    step(1);
    startAct();
    step(150);
    SceneRouter.restartAct();
    step(2);
    step(90);
    const fresh = reachGoal();
    expect(fresh).toBeLessThan(100);
    expect(storedTicks()).toBe(fresh);
    const t = track();
    t.seek(1);
    expect(Math.abs(t.x - 200)).toBeLessThan(10);
  });

  it('an attempt of more than ten minutes leaves no ghost and shows the old one to its end', () => {
    play(200);
    const old = stored();
    startAct();
    GameState.attemptTime = 599.9;
    step(30);
    reachGoal();
    expect(stored()).toBe(old);
    Storage.store.removeItem(KEY);
    startAct();
    GameState.attemptTime = 599.9;
    step(30);
    reachGoal();
    expect(stored()).toBeNull();
  });
});

describe('showing it', () => {
  beforeEach(() => {
    play(60);
    standIn(new Vec2(420, -19));
  });

  it('shows at most as solid as GHOST_ALPHA, behind Sproto and every object, outside physics and groups', () => {
    startAct();
    step(30);
    const g = ghost()!;
    expect(g.visible && g.modulate.a).toBeCloseTo(GHOST_ALPHA, 5);
    const order = level().children;
    expect(order.indexOf(g)).toBeLessThan(order.indexOf(sproto()));
    expect(order.indexOf(g)).toBeGreaterThan(order.findIndex((c) => c.name === 'Terrain'));
    expect(g.zIndex).toBe(0);
    expect(g.groups.size).toBe(0);
    expect(g.children.length).toBe(0);
    expect(g instanceof CollisionObject2D).toBe(false);
  });

  it('fades out on top of Sproto and back in past him', () => {
    startAct();
    press('move_right');
    let hidden = 0;
    for (let i = 0; i < 400; i++) {
      step(1);
      const d = sproto().globalPosition.distanceTo(ghost()!.position);
      if (d < 8) {
        hidden++;
        expect(ghost()!.presence()).toBeLessThan(0.35);
      }
      if (ghost()!.presence() === 1) expect(d).toBeGreaterThan(FAR - 12);
    }
    expect(hidden).toBeGreaterThan(0);
    expect(sproto().globalPosition.x).toBeGreaterThan(420 + FAR);
    expect(ghost()!.presence()).toBe(1);
  });

  it('the option takes effect at once in the middle of an act, also while paused', () => {
    startAct();
    step(30);
    expect(ghost()!.visible).toBe(true);
    tree.paused = true;
    Settings.set('ghost', false);
    expect(ghost()!.visible).toBe(false);
    Settings.set('ghost', true);
    expect(ghost()!.presence()).toBe(1);
    expect(ghost()!._interpReset).toBe(true);
    Settings.set('ghost', false);
    tree.paused = false;
    step(20);
    expect(ghost()!.visible).toBe(false);
    Settings.set('ghost', true);
    expect(ghost()!.presence()).toBe(1);
  });

  it('turned on for the first time in the middle of an act, it is where it should be', () => {
    Storage.store.setItem(KEY, ghostText(2000, (t) => new Vec2(300 + t, -19), storedLayout()));
    Settings.data.ghost = false;
    startAct();
    step(99);
    expect(ghost()!.visible).toBe(false);
    Settings.set('ghost', true);
    expect(Math.abs(ghost()!.position.x - 300 - attemptTicks())).toBeLessThanOrEqual(1.5);
  });

  it('fades away where the old run ended, and at the goal', () => {
    standIn(new Vec2(420, -19), 100);
    startAct();
    step(90);
    expect(ghost()!.presence()).toBe(1);
    step(40);
    expect(ghost()!.visible).toBe(false);

    standIn(new Vec2(420, -19));
    startAct();
    step(50);
    expect(ghost()!.presence()).toBe(1);
    reachGoal();
    step(30);
    expect(ghost()!.visible).toBe(false);
  });

  it('draws with and without the sheet and never throws', () => {
    startAct();
    step(30);
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, key) => (...args: unknown[]) => void (args.length, calls.push(String(key))), set: () => true });
    ghost()!.draw(new Gfx(ctx as unknown as CanvasRenderingContext2D));
    expect(calls).toContain('arc');
    expect(ghost()!.visible).toBe(true);
  });
});

describe('where there is none', () => {
  it('no ghost and nothing kept in a boss arena, a free scene or a menu', () => {
    play(60);
    const before = stored();
    startAct('z1_retro_rush_hills', 3);
    expect(level().name).toBe('MiniLevel');
    expect(ghost()).toBeNull();
    step(20);
    reachGoal();
    expect(Storage.store.getItem(`${SAVE_KEYS.ghost}z1_retro_rush_hills:3`)).toBeNull();

    step(1);
    SceneRouter.openScene('level:test_zone');
    step(2);
    expect(level().name).toBe('MiniLevel');
    expect(ghost()).toBeNull();
    step(20);
    reachGoal();
    expect(stored()).toBe(before);
  });

  it('an act changed by an update drops the ghost of the old one and keeps the next', () => {
    play(100);
    const old = storedLayout();
    mini.width = 4400;
    startAct();
    step(20);
    expect(stored()).toBeNull();
    expect(ghost()!.visible).toBe(false);
    reachGoal();
    expect(storedLayout()).not.toBe(old);
  });
});

describe('a rival', () => {
  const OWN = new Vec2(420, -19);
  const RIVAL = new Vec2(700, -19);
  let layout = 0;

  /** A rival standing still for `ticks` ticks. */
  const rival = (ticks = 2000): string => ghostText(ticks, () => RIVAL, layout);

  /** Starts the act and returns where the ghost is once it shows. */
  function shownAt(): number {
    startAct();
    step(30);
    expect(ghost()!.presence()).toBe(1);
    return ghost()!.position.x;
  }

  beforeEach(() => {
    play(60);
    layout = storedLayout();
    standIn(OWN);
  });

  it('is raced in place of the own best until the choice ends', () => {
    GhostRival.choose(rival());
    expect(shownAt()).toBe(RIVAL.x);
    GhostRival.choose(null);
    expect(shownAt()).toBe(OWN.x);
  });

  it('is raced without an own best too', () => {
    Storage.store.removeItem(KEY);
    GhostRival.choose(rival());
    expect(shownAt()).toBe(RIVAL.x);
  });

  it('chosen during an attempt, it waits for the next one, over a respawn as well', () => {
    expect(shownAt()).toBe(OWN.x);
    GhostRival.choose(rival());
    step(30);
    expect(ghost()!.position.x).toBe(OWN.x);
    const first = level();
    sproto().kill();
    while (level() === first) step(1);
    step(30);
    expect(ghost()!.position.x).toBe(OWN.x);
    expect(shownAt()).toBe(RIVAL.x);
  });

  it('chosen during an attempt with GHOST off, it waits for the next one as well', () => {
    Settings.set('ghost', false);
    startAct();
    step(30);
    GhostRival.choose(rival());
    Settings.set('ghost', true);
    expect(ghost()!.position.x).toBe(OWN.x);
    expect(shownAt()).toBe(RIVAL.x);
  });

  const broken: [string, () => unknown][] = [
    ['cut short', () => rival().slice(0, -20)],
    ['one character changed', () => rival().replace('|2000|', '|1999|')],
    ['another format', () => rival().replace(/^HPOSGHOST\|1\|/, `HPOSGHOST|${GHOST_VERSION + 1}|`)],
    ["another act's", () => ghostText(2000, () => RIVAL, layout, 'z1_retro_rush_hills:1')],
    ['played on another layout', () => ghostText(2000, () => RIVAL, layout + 1)],
    ['megabytes of it', () => rival() + 'A'.repeat(3_000_000)],
    ['empty', () => ''],
    ['no text at all', () => ({ text: rival() })],
  ];
  for (const [what, text] of broken) {
    it(`${what}: the own best is raced, and stays stored`, () => {
      const own = stored();
      GhostRival.choose(text() as string);
      expect(shownAt()).toBe(OWN.x);
      expect(stored()).toBe(own);
    });
  }

  it('GHOST off hides it at once, and on again shows it', () => {
    GhostRival.choose(rival());
    expect(shownAt()).toBe(RIVAL.x);
    Settings.set('ghost', false);
    expect(ghost()!.visible).toBe(false);
    step(20);
    expect(ghost()!.visible).toBe(false);
    Settings.set('ghost', true);
    expect(ghost()!.presence()).toBe(1);
    expect(ghost()!.position.x).toBe(RIVAL.x);
  });

  it('is not in a boss arena, even with a run made for it', () => {
    startAct('z1_retro_rush_hills', 3);
    GhostRival.choose(ghostText(2000, () => RIVAL, layoutOf(level()), 'z1_retro_rush_hills:3'));
    startAct('z1_retro_rush_hills', 3);
    step(30);
    expect(ghost()).toBeNull();
  });

  // Ticks of the stored best, the rival and the run played, and which of them is stored after it.
  const kept: [string, number, number, number, number][] = [
    ['slower than the rival, faster than the own best', 200, 50, 150, 150],
    ['faster than the rival, slower than the own best', 100, 300, 200, 100],
    ['faster than both', 200, 300, 150, 150],
    ['slower than both', 100, 120, 200, 100],
  ];
  for (const [what, own, theirs, mine, best] of kept) {
    it(`${what}: the same is stored as without a rival, and never the rival`, () => {
      standIn(OWN, own);
      const before = Storage.store.getItem(KEY)!;
      play(mine);
      const without = stored();
      expect(storedTicks()).toBe(best);

      Storage.store.setItem(KEY, before);
      const writes = vi.spyOn(Storage.store, 'setItem');
      GhostRival.choose(rival(theirs));
      play(mine);
      expect(stored()).toBe(without);
      expect(writes.mock.calls.filter(([, text]) => text.includes(rival(theirs)))).toEqual([]);
    });
  }

  it("a stored ghost that can't be used is removed as without a rival", () => {
    Storage.store.setItem(KEY, stored()!.slice(0, -20));
    GhostRival.choose(rival());
    expect(shownAt()).toBe(RIVAL.x);
    expect(stored()).toBeNull();
  });
});

describe('what a cleared act hands out', () => {
  const at = new Vec2(420, -19);
  let layout = 0;
  let runs: FinishedRun[] = [];
  const keep = (run: FinishedRun): void => void runs.push(run);

  beforeEach(() => {
    play(200);
    layout = storedLayout();
    runs = [];
    runFinished.connect(keep);
  });
  afterEach(() => runFinished.disconnect(keep));

  it('is its own run, also when a faster one stays stored', () => {
    const best = stored();
    play(260);
    expect(stored()).toBe(best);
    expect(runs.length).toBe(1);
    expect(decodeGhost(runs[0]!.text!, ACT, layout)!.ticks).toBe(260);
    play(150);
    expect(runs.length).toBe(2);
    expect(runs[1]!.text).toBe(stored());
  });

  it('says who won, and by how many ticks', () => {
    play(260);
    play(150);
    GhostRival.choose(ghostText(180, () => at, layout));
    play(170);
    play(180);
    play(200);
    expect(runs.map((r) => r.against)).toEqual([
      { rival: false, lead: -60 },
      { rival: false, lead: 50 },
      { rival: true, lead: 10 },
      { rival: true, lead: 0 },
      { rival: true, lead: -20 },
    ]);
  });

  it('names no ghost when there was none, or with GHOST off', () => {
    Storage.store.removeItem(KEY);
    play(200);
    GhostRival.choose(ghostText(180, () => at, layout));
    Settings.set('ghost', false);
    play(200);
    startAct();
    Settings.set('ghost', true);
    step(50);
    Settings.set('ghost', false);
    reachGoal();
    expect(runs.map((r) => r.against)).toEqual([null, null, null]);
    expect(runs.every((r) => r.text !== null)).toBe(true);
  });

  it('a run too long to keep has no text, but still lost', () => {
    startAct();
    GameState.attemptTime = 599.9;
    step(30);
    const ticks = reachGoal();
    expect(runs).toEqual([{ text: null, against: { rival: false, lead: 200 - ticks } }]);
  });

  it('is nothing before the goal', () => {
    startAct();
    step(100);
    SceneRouter.goZoneSelect();
    step(5);
    expect(runs).toEqual([]);
  });
});

describe('damaged and foreign data', () => {
  beforeEach(() => play(100));

  const refused: [string, (good: string) => string, boolean][] = [
    ['cut short', (g) => g.slice(0, -20), true],
    ['one character changed', (g) => g.replace('|100|', '|101|'), true],
    ['an older format', (g) => g.replace(/^HPOSGHOST\|1\|/, 'HPOSGHOST|0|'), true],
    ["another act's", () => ghostText(50, () => new Vec2(0, 0), storedLayout(), 'z1_retro_rush_hills:1'), true],
    ['megabytes of it', (g) => g + 'A'.repeat(3_000_000), true],
    ['a newer format', (g) => g.replace(/^HPOSGHOST\|1\|/, `HPOSGHOST|${GHOST_VERSION + 1}|`), false],
    ['not a ghost at all', () => '{"v":3}', false],
    ['empty', () => '', false],
  ];
  for (const [what, spoil, removed] of refused) {
    it(`${what}: not shown, ${removed ? 'removed' : 'left alone'}`, () => {
      const text = spoil(stored()!);
      Storage.store.setItem(KEY, text);
      startAct();
      step(40);
      expect(ghost()!.visible).toBe(false);
      expect(stored()).toBe(removed ? null : text);
    });
  }

  it("a clear replaces what can't be read, but never a newer build's ghost", () => {
    Storage.store.setItem(KEY, 'junk');
    play(300);
    expect(storedTicks()).toBe(300);
    const newer = stored()!.replace(/^HPOSGHOST\|1\|/, `HPOSGHOST|${GHOST_VERSION + 1}|`);
    Storage.store.setItem(KEY, newer);
    play(50);
    expect(stored()).toBe(newer);
  });
});

describe('storage trouble', () => {
  it('full: the ghost gives way, progress still saves and NOT SAVING never shows', () => {
    const store = smallStore(ROOM + 100);
    Storage.use(store);
    play(300);
    expect(store.full).toBe(true);
    expect(stored()).toBeNull();
    expect(Storage.saving).toBe(true);
    expect(Storage.writeJson(SAVE_KEYS.progress, { cleared: ['x'.repeat(4000)] })).toBe(true);
    expect(Storage.saving).toBe(true);
    expect(store.getItem(`${SAVE_KEYS.ghost}room`)).toBeNull();
  });

  it('a better ghost that does not fit takes the old one with it, and the others only when that is not enough', () => {
    const other = `${SAVE_KEYS.ghost}z1_retro_rush_hills:1`;
    Storage.use(smallStore(ROOM + 1300));
    Storage.store.setItem(other, 'o'.repeat(600));
    Storage.store.setItem(KEY, 'k'.repeat(100));
    expect(GhostStore.save(ACT, 'g'.repeat(900))).toBe(false);
    expect(stored()).toBeNull();
    expect(Storage.store.getItem(other)).not.toBeNull();

    Storage.use(smallStore(ROOM + 500));
    Storage.store.setItem(other, 'o'.repeat(600));
    expect(GhostStore.save(ACT, 'g'.repeat(100))).toBe(false);
    expect(Storage.store.getItem(other)).toBeNull();
  });

  it('progress that does not fit takes the place of the ghosts at once', () => {
    const other = `${SAVE_KEYS.ghost}z2_wizard_academy:2`;
    Storage.use(smallStore(20000));
    Storage.store.setItem(other, 'o'.repeat(12000));
    expect(Storage.writeJson(SAVE_KEYS.progress, 'p'.repeat(9000))).toBe(true);
    expect(Storage.saving).toBe(true);
    expect(Storage.store.getItem(other)).toBeNull();
    expect(Storage.store.getItem(SAVE_KEYS.progress)).toContain('ppp');
  });

  it('a save too big even without the ghosts still fails as before', () => {
    Storage.use(smallStore(5000));
    Storage.store.setItem(KEY, 'k'.repeat(1000));
    expect(Storage.writeJson(SAVE_KEYS.progress, 'p'.repeat(9000))).toBe(false);
    expect(Storage.saving).toBe(false);
    expect(() => Storage.setItem(SAVE_KEYS.progress, 'p'.repeat(9000))).toThrow();
  });

  it('a store that throws on everything: the act plays and clears', () => {
    const fail = (): never => {
      throw new Error('SecurityError');
    };
    Storage.use({ getItem: fail, setItem: fail, removeItem: fail });
    expect(play(60)).toBe(60);
    expect(level().phase()).toBe('finishing');
  });
});

describe('a fault in the ghost', () => {
  const faults: [string, (g: GhostNode) => void][] = [
    ['reading', () => vi.spyOn(GhostTrack.prototype, 'seek').mockImplementation(() => { throw new Error('seek'); })],
    ['recording', () => vi.spyOn(GhostWriter.prototype, 'add').mockImplementation(() => { throw new Error('add'); })],
    ['drawing', (g) => g.draw(null as unknown as Gfx)],
  ];
  for (const [what, breakIt] of faults) {
    it(`${what}: off until the next attempt, and the game goes on`, () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      play(60);
      standIn(new Vec2(420, -19));
      const kept = stored();
      startAct();
      step(30);
      expect(ghost()!.visible).toBe(true);
      breakIt(ghost()!);
      step(30);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(ghost()!.visible).toBe(false);
      expect(GameState.timerRunning).toBe(true);
      const handed = vi.fn();
      runFinished.connect(handed);
      reachGoal();
      runFinished.disconnect(handed);
      expect(handed).not.toHaveBeenCalled();
      expect(stored()).toBe(kept);
      vi.restoreAllMocks();
      startAct();
      step(30);
      expect(ghost()!.visible).toBe(true);
    });
  }
});
