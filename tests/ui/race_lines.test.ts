// The words of a race against a chosen rival: the HUD's line while an attempt begins, and the tally's at
// the goal. None of them without a rival, none for another player, and none that does not fit.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prompts } from '../../src/core/prompts';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { GhostRaces, RACE_ACT, RACE_LAYOUT } from '../../src/ghost/races';
import { GhostRival } from '../../src/ghost/rival';
import { installGhost } from '../../src/ghost/install';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { lineHeight, measure, PANEL_MARGIN_X } from '../../src/ui/common/theme';
import { Display } from '../../src/ui/display';
import { Hud, RACE_SECONDS, RACE_Y } from '../../src/ui/hud/hud';
import { startLine } from '../../src/ui/rivals/race_words';
import { PROMPT_KEYS } from '../../src/ui/hud/prompt_line';
import { PANEL_BOTTOM, PANEL_TOP, ScoreTally } from '../../src/ui/tally/score_tally';
import { touchLayout } from '../../src/ui/touch_controls/layout';
import { computeMetrics, NO_INSETS, Viewport } from '../../src/ui/viewport';
import { buildMiniLevel } from '../levels/level_world';
import { step } from '../helpers/world';
import { ghost, ghostText, reachGoal, setUpWorld, startAct } from '../ghost/ghost_world';
import { enter, RaceHub, row, settle } from '../ghost/race_hub';
import { layoutOf } from '../../src/ghost/layout';

const Z1 = 'z1_retro_rush_hills';
const LONG = 'W'.repeat(24);
let clock = 0;
let nodes: { free(): void }[] = [];

beforeAll(() => {
  installGhost();
  setUpWorld();
  for (const id of ['level:z1_retro_rush_hills/act1', 'level:z1_retro_rush_hills/act2']) {
    Scenes.register(id, () => {
      const level = buildMiniLevel(new Vec2(200, -19), 0);
      level.useSceneRouter = true;
      level.zoneId = Z1;
      return level;
    });
  }
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime((clock += 600_000));
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  Storage.use(memoryStore());
  Settings.reset();
  HubClient.shutdown();
  GameState.resetGame();
  Display.reset(false);
});
afterEach(() => {
  for (const n of nodes) n.free();
  nodes = [];
  Prompts.reset();
  HubClient.shutdown();
  Display.reset(false);
  SceneRouter.zoneId = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function hud(): Hud {
  const h = new Hud();
  tree.root.addChild(h);
  nodes.push(h);
  return h;
}
function tally(): ScoreTally {
  const t = new ScoreTally(Z1);
  tree.root.addChild(t);
  nodes.push(t);
  return t;
}

/** A rival with a run of `ticks` on the flat act of these tests, chosen as from the menu. */
async function chooseRival(ticks: number, name = 'Ann', hub = new RaceHub()): Promise<RaceHub> {
  await enter(hub);
  hub.friends = [row('ann', ticks, name)];
  await GhostRaces.load();
  await GhostRaces.choose(GhostRaces.list!.friends[0]!);
  // The hub's ghosts are of the real act: this act is another one, so the same choice is made for it.
  startAct(Z1, 1);
  const layout = layoutOf(tree.currentScene as never);
  GhostRival.choose(ghostText(ticks, (t) => new Vec2(200 + t, -19), layout, RACE_ACT));
  return hub;
}

/** The line for the longest name when his ghost was not here. */
function startLineWithout(width: number): string {
  const { race } = GhostRaces;
  const ticks = race!.ticks;
  race!.ticks = null;
  const line = startLine(width);
  race!.ticks = ticks;
  expect(line).toMatch(/^W+(\.\.\.)? IS NOT IN THIS RACE$/);
  return line;
}

describe('the line at the start', () => {
  it('names the rival and his time for the first seconds of an attempt, then it is gone', async () => {
    await chooseRival(100);
    const h = hud();
    startAct(Z1, 1);
    expect(ghost()).not.toBeNull();
    expect(h.raceText()).toBe('RACING ANN  0:01.66');
    step(RACE_SECONDS * 60 - 10);
    expect(h.raceText()).toBe('RACING ANN  0:01.66');
    step(10);
    expect(h.raceText()).toBe('');
  });

  it('says that he is not in it when his ghost was not here at the start', async () => {
    const hub = new RaceHub();
    await enter(hub);
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    void GhostRaces.choose({ userId: 'ann', name: 'ANN', ticks: 100 });
    const h = hud();
    startAct(Z1, 1);
    expect(h.raceText()).toBe('ANN IS NOT IN THIS RACE');
    // He comes a moment later: this attempt stays as it began.
    hub.texts.set('ann', ghostText(100, (t) => new Vec2(200 + t, -19), RACE_LAYOUT, RACE_ACT));
    open();
    await settle();
    expect(GhostRaces.rival?.state).toBe('ready');
    step(2);
    expect(h.raceText()).toBe('ANN IS NOT IN THIS RACE');
    // And the goal has nothing to say about a race that was none.
    reachGoal();
    expect(tally().raceLine()).toBe('');
  });

  it('is not there without a rival, on another act, in the arena, and with GHOST off', async () => {
    const h = hud();
    startAct(Z1, 1);
    expect(h.raceText()).toBe('');
    await chooseRival(100);
    startAct(Z1, 1);
    expect(h.raceText()).not.toBe('');
    for (const act of [2, 3]) {
      startAct(Z1, act);
      expect(h.raceText(), `act ${act}`).toBe('');
    }
    startAct(Z1, 1);
    Settings.data.ghost = false;
    expect(h.raceText()).toBe('');
    Settings.data.ghost = true;
    await GhostRaces.choose(null);
    startAct(Z1, 1);
    expect(h.raceText()).toBe('');
  });

  it('stays clear of the prompt and of the touch controls, with the longest name', async () => {
    const { metrics } = Viewport;
    for (const [touch, w, ht] of [[false, 1280, 720], [true, 568, 320], [true, 667, 375], [true, 320, 568], [true, 390, 844]] as const) {
      await chooseRival(35_999, LONG);
      Display.setTouch(touch);
      Viewport.use(computeMetrics(w, ht, NO_INSETS, 3, touch));
      const h = hud();
      startAct(Z1, 1);
      const [left, right] = touch ? touchLayout().clear : [0, 424];
      // The longest name there is has room in full, here and when he is not in the race.
      expect(h.raceText()).toBe(`RACING ${LONG}  9:59.98`);
      expect(measure(h.raceText(), 'outline')).toBeLessThanOrEqual(right! - left!);
      expect(measure(startLineWithout(right! - left!), 'outline')).toBeLessThanOrEqual(right! - left!);
      for (const key of PROMPT_KEYS) {
        Prompts.reset();
        expect(Prompts.show(key)).toBe(true);
        expect(h.promptText(), key).not.toBe('');
        expect(h.promptBox().y, `${key} at ${w}x${ht}`).toBeGreaterThanOrEqual(RACE_Y + lineHeight('outline'));
      }
      Viewport.use(metrics);
    }
  });
});

describe('the line at the goal', () => {
  /** A run of `ticks` against a rival's 100, to the goal; the tally's line. */
  async function raced(ticks: number, name = 'Ann'): Promise<string> {
    await chooseRival(100, name);
    startAct(Z1, 1);
    step(ticks - 1);
    expect(reachGoal()).toBe(ticks);
    return tally().raceLine();
  }

  it('says who won and by how much, as the two times on screen say it', async () => {
    expect(await raced(60)).toBe('YOU BEAT ANN BY 0:00.66');
    expect(await raced(145)).toBe('ANN WON BY 0:00.75');
    expect(await raced(100)).toBe('ANN HAD THE SAME TIME');
  });

  it('is not there without a rival, also when the own best was raced, and not in the next act', async () => {
    const run = (act: number) => {
      startAct(Z1, act);
      step(60);
      reachGoal();
      return tally().raceLine();
    };
    expect(run(1)).toBe('');
    expect(run(1)).toBe('');
    await chooseRival(100);
    expect(run(1)).not.toBe('');
    expect(run(2)).toBe('');
  });

  it('fits with the longest name and with every other line there is, inside the panel\'s place', async () => {
    const won = await raced(60, LONG);
    expect(won).toMatch(/^YOU BEAT W{15,}\.\.\. BY 0:00\.66$/);
    const line = await raced(145, LONG);
    expect(line).toBe(`${LONG} WON BY 0:00.75`);
    // The panel is no wider for it than without a race.
    const width = tally().panelRect().w;
    for (const text of [line, won]) expect(measure(text, 'outline'), text).toBeLessThanOrEqual(width - 2 * PANEL_MARGIN_X);
    type Inside = Pick<ScoreTally, 'panelRect'> & { race: string; layout(): void; rows: { key: string; y: number }[] };
    const t = tally() as unknown as Inside;
    // The last emerald, a new best, Tickets for the hub and the reward, all on one tally.
    Object.assign(t, { mode: 'won', banked: 12, showsReward: true, clear: { ...HubClient.lastClear, time: 65, previousBest: 80, newBest: true, newRank: true } });
    t.layout();
    expect(t.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['title', 'emerald', 'times', 'race', 'rows', 'banked', 'reward', 'continue']));
    expect(t.panelRect().y).toBeGreaterThanOrEqual(PANEL_TOP);
    expect(t.panelRect().end.y).toBeLessThanOrEqual(PANEL_BOTTOM);
    // Nothing gave way that would not be missed without a race.
    t.race = '';
    t.layout();
    expect(t.rows.map((r) => r.key)).toContain('emeraldLine');
    expect(t.panelRect().y).toBeGreaterThanOrEqual(PANEL_TOP);
  });
});

it('nobody else on this page reads the name: not after the session ended, not the next player', async () => {
  const hub = await chooseRival(100);
  const h = hud();
  startAct(Z1, 1);
  expect(h.raceText()).not.toBe('');
  hub.playerId = 'other';
  await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
  expect(HubClient.playerId).toBe('other');
  expect(h.raceText()).toBe('');
  step(60);
  reachGoal();
  expect(tally().raceLine()).toBe('');
  startAct(Z1, 1);
  expect(h.raceText()).toBe('');
});
