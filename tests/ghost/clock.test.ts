// The ghost and the main loop (SceneTree.start with a hand-pumped
// requestAnimationFrame): it counts ticks of the attempt clock, so a pause,
// hit-stop, Time Focus's half speed and Comfort Motion's 0.8 need nothing of
// their own. The ghost on screen is on the run's own tick in every frame, and
// a run played through all of them is recorded like one played straight.

import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Settings } from '../../src/core/settings';
import { decodeGhost } from '../../src/ghost/ghost_codec';
import { installGhost } from '../../src/ghost/install';
import { memoryStore, Storage } from '../../src/hub/storage';
import { PHYSICS_DT, tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { press, release, releaseAll, step } from '../helpers/world';
import { ACT, attemptTicks, ghost, ghostText, KEY, reachGoal, setUpWorld, sproto, startAct, stored, storedLayout } from './ghost_world';

let queued: FrameRequestCallback[] = [];
let now = 1000;

/** One displayed frame, `ms` after the last. */
function frame(ms: number): void {
  const calls = queued;
  queued = [];
  now += ms;
  for (const fn of calls) fn(now);
}

function fakeCanvas(): HTMLCanvasElement {
  const ctx: unknown = new Proxy({}, { get: () => () => undefined, set: () => true });
  return { getContext: () => ctx } as unknown as HTMLCanvasElement;
}

beforeAll(() => {
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => queued.push(fn));
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  installGhost();
  setUpWorld();
});

afterAll(() => {
  tree.stop();
  tree.playbackRate = () => 1;
  tree.timeScale = 1;
  releaseAll();
  vi.unstubAllGlobals();
});

it('pauses, hit-stop and slow motion hold and slow the ghost with the game', () => {
  // The same inputs, tick for tick, played straight: what must be recorded.
  startAct();
  press('move_right');
  step(400 - attemptTicks());
  reachGoal();
  const straight = stored()!;

  // Something to watch: a ghost that moves 2 px a tick, far ahead.
  const at = (t: number): Vec2 => new Vec2(700 + 2 * t, -19);
  Storage.store.setItem(KEY, ghostText(3000, at, storedLayout()));
  release('move_right');
  startAct();
  press('move_right');
  tree.start(fakeCanvas());
  const seen = new Set<number>();
  // The level has not run a tick yet: the ghost takes its place on the next one.
  const first = attemptTicks();
  let frames = 0;
  while (attemptTicks() < 400 && frames < 5000) {
    const f = frames++;
    const before = attemptTicks();
    tree.playbackRate = () => (f % 300 < 150 ? 0.8 : 1);
    if (f % 200 === 50) tree.timeScale = 0.5;
    if (f % 200 === 120) tree.timeScale = 1;
    if (f % 90 === 30) tree.hitStop(6);
    if (f % 150 === 80) tree.paused = true;
    if (f % 150 === 100) tree.paused = false;
    const paused = tree.paused;
    // 60 Hz, 120 Hz, and now and then a slow frame; one tick at most, so none is stepped over at the end.
    frame((f % 3 === 0 ? 0.5 : 1) * PHYSICS_DT * 1000);
    const tick = attemptTicks();
    if (paused) expect(tick).toBe(before);
    if (tick === first) continue;
    expect(Math.abs(ghost()!.position.x - at(tick).x), `frame ${f}, tick ${tick}`).toBeLessThanOrEqual(1.5);
    seen.add(tick);
  }
  expect(frames).toBeGreaterThan(500);
  expect(seen.size).toBeGreaterThan(390);
  expect(attemptTicks()).toBe(400);
  tree.stop();
  tree.timeScale = 1;
  tree.paused = false;
  tree.hitStopTicks = 0;
  expect(sproto().globalPosition.x).toBeGreaterThan(1000);
  Storage.store.removeItem(KEY);
  reachGoal();
  expect(stored()).toBe(straight);
  expect(decodeGhost(stored()!, ACT, storedLayout())!.ticks).toBe(400);
});
