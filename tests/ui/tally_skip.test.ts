// The act-clear tally: one press skips the count, and only a fresh press continues. A finger on
// the touch JUMP button is both a tap and a jump press (one frame apart); it must count once.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { Input } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { Display } from '../../src/ui/display';
import { registerUiScenes } from '../../src/ui/setup';
import { HOLD_SECONDS, ScoreTally } from '../../src/ui/tally/score_tally';
import { touchLayout } from '../../src/ui/touch_controls/layout';
import { TouchControls } from '../../src/ui/touch_controls/touch_controls';

const PLAY_SCENE = 'test:tally_skip_play';
const JUMP_CENTER = touchLayout().jump.center;
let overlays: Node[] = [];
const frames = (n: number) => tree.advance(n);
const finger = (x: number, y: number, phase: 'down' | 'up', id = 1) => Input.pointerEvent(new Vec2(x, y), phase, id, true);

beforeEach(() => {
  Scenes.register(PLAY_SCENE, () => new Node('Play'));
  registerUiScenes();
  Input.releaseAll();
  Input.lastDevice = 'keyboard';
  tree.paused = false;
  tree.timeScale = 1;
  Display.reset(false);
  GameState.resetGame();
  Settings.reset();
  HubClient.lastBanked = null;
  HubClient.lastClear = null;
  tree.changeSceneNow(() => new Node('Empty'));
  frames(1);
});

afterEach(() => {
  for (const o of overlays) o.free();
  overlays = [];
  Input.releaseAll();
  Display.reset(false);
});

/** A cleared act's tally, past its input grace and still counting. */
function countingTally(): { tally: ScoreTally; finished: () => number } {
  SceneRouter.openScene(PLAY_SCENE);
  frames(2);
  GameState.startLevel('z1_retro_rush_hills', 1);
  GameState.attemptTime = 400;
  GameState.tickets = 50;
  GameState.completeLevel();
  const tally = new ScoreTally();
  let finished = 0;
  tally.finished.connect(() => finished++);
  tree.currentScene!.addChild(tally);
  frames(60);
  expect(tally.isCountingDone()).toBe(false);
  return { tally, finished: () => finished };
}

describe('ScoreTally skip and continue', () => {
  it('one finger on the touch JUMP button skips the count and stays on the tally', () => {
    Display.reset(true);
    const touch = new TouchControls();
    tree.addAutoload(touch);
    overlays.push(touch);
    const { tally, finished } = countingTally();
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'down');
    frames(4);
    expect(tally.isCountingDone()).toBe(true);
    expect(finished()).toBe(0);
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'up');
    frames(2);
    expect(finished()).toBe(0);
    // A second tap on JUMP continues.
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'down');
    frames(2);
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'up');
    frames(1);
    expect(finished()).toBe(1);
  });

  it('a tap on JUMP that comes and goes within one frame counts once', () => {
    Display.reset(true);
    const touch = new TouchControls();
    tree.addAutoload(touch);
    overlays.push(touch);
    const { tally, finished } = countingTally();
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'down');
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'up');
    frames(4);
    expect(tally.isCountingDone()).toBe(true);
    expect(finished()).toBe(0);
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'down');
    finger(JUMP_CENTER.x, JUMP_CENTER.y, 'up');
    frames(2);
    expect(finished()).toBe(1);
  });

  it('a tap away from the buttons skips, and a second tap continues', () => {
    Display.reset(true);
    const touch = new TouchControls();
    tree.addAutoload(touch);
    overlays.push(touch);
    const { tally, finished } = countingTally();
    finger(200, 80, 'down');
    frames(2);
    finger(200, 80, 'up');
    frames(1);
    expect(tally.isCountingDone()).toBe(true);
    expect(finished()).toBe(0);
    finger(200, 80, 'down');
    frames(1);
    finger(200, 80, 'up');
    frames(1);
    expect(finished()).toBe(1);
  });

  it('a held jump key skips once; the next press continues', () => {
    const { tally, finished } = countingTally();
    Input.keyDown('KeyZ', false);
    frames(10);
    expect(tally.isCountingDone()).toBe(true);
    expect(finished()).toBe(0);
    Input.keyUp('KeyZ');
    frames(1);
    Input.keyDown('KeyZ', false);
    frames(1);
    Input.keyUp('KeyZ');
    frames(1);
    expect(finished()).toBe(1);
  });

  it('a press held through the whole hold still finishes on its own (no softlock)', () => {
    const { finished } = countingTally();
    Input.keyDown('KeyZ', false);
    frames(Math.ceil(HOLD_SECONDS * 60) + 10);
    expect(finished()).toBe(1);
    Input.keyUp('KeyZ');
  });
});
