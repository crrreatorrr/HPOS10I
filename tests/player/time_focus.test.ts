// Time Focus and another slow motion (the Executive's final hit) at once: the slowest wins,
// and whichever ends first leaves the other's scale.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneRouter } from '../../src/core/scene_router';
import { RelicLoadout } from '../../src/hub/relic_loadout';
import { TimeFocus } from '../../src/player/time_focus';
import { GameState } from '../../src/core/game_state';
import { tree } from '../../src/runtime/tree';

let now = 1000;

/** One rendered frame `ms` later. */
function frame(ms = 16): number {
  now += ms;
  TimeFocus.process();
  return tree.timeScale;
}

beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const real = RelicLoadout.resolve.bind(RelicLoadout);
  vi.spyOn(RelicLoadout, 'resolve').mockImplementation(() => ({ ...real(), time_focus: true }));
  vi.spyOn(SceneRouter, 'inGameplay').mockReturnValue(true);
  TimeFocus.wire();
  tree.paused = false;
  tree.timeScale = 1;
  GameState.startLevel('z4_neon_rush_remix', 3);
});
afterEach(() => {
  TimeFocus.restore();
  tree.paused = false;
  tree.timeScale = 1;
  vi.restoreAllMocks();
});

describe('Time Focus with another slow motion', () => {
  it('alone: half speed for 3 s, then normal', () => {
    expect(TimeFocus.tryStart()).toBe(true);
    expect(tree.timeScale).toBe(0.5);
    expect(frame(2900)).toBe(0.5);
    expect(frame(200)).toBe(1);
    expect(TimeFocus.isActive()).toBe(false);
  });

  it('a slower one during it wins, and half speed is back when that ends', () => {
    TimeFocus.tryStart();
    frame();
    tree.timeScale = 0.3;
    expect(frame()).toBe(0.3);
    expect(frame()).toBe(0.3);
    tree.timeScale = 1;
    expect(frame()).toBe(0.5);
    expect(frame(3000)).toBe(1);
  });

  it('started during a slower one: that scale stays, and stays when Time Focus ends first', () => {
    tree.timeScale = 0.3;
    TimeFocus.tryStart();
    expect(tree.timeScale).toBe(0.3);
    expect(frame()).toBe(0.3);
    expect(frame(3000)).toBe(0.3);
    expect(TimeFocus.isActive()).toBe(false);
  });

  it('both end on the same frame: normal speed', () => {
    TimeFocus.tryStart();
    tree.timeScale = 0.3;
    frame();
    tree.timeScale = 1;
    expect(frame(3000)).toBe(1);
  });

  it('a pause during both: the other one ending on the first tick after it is not missed', () => {
    TimeFocus.tryStart();
    tree.timeScale = 0.3;
    frame();
    tree.paused = true;
    frame();
    frame(5000);
    tree.paused = false;
    tree.timeScale = 1; // that tick runs before the process pass
    expect(frame()).toBe(0.5);
    expect(frame(3000)).toBe(1);
  });

  it('death ends only Time Focus', () => {
    TimeFocus.tryStart();
    tree.timeScale = 0.3;
    TimeFocus.restore();
    expect(tree.timeScale).toBe(0.3);
  });
});
