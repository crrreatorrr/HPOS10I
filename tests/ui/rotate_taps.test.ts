// A phone held upright: "TURN YOUR DEVICE SIDEWAYS TO PLAY" (src/ui/rotate_hint.ts) covers whatever
// is on the screen, so no finger does anything there, on any screen. A finger that was down when
// the phone turned lets go of what it held and chooses nothing, and sideways again the first tap
// counts. The overlays are the game's own, in the boot order, under them the real scenes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../../src/core/audio';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Items } from '../../src/items/items';
import { ACTIONS, Input } from '../../src/runtime/input';
import { Node, type InputEventLike } from '../../src/runtime/node';
import { SceneTree, tree } from '../../src/runtime/tree';
import { Vec2 } from '../../src/runtime/vec2';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { controlsScreen, openControls } from '../../src/ui/controls/controls_screen';
import { DevMenu } from '../../src/ui/dev_menu';
import { Display } from '../../src/ui/display';
import { EndingScreen } from '../../src/ui/ending/ending';
import { GameOverScreen } from '../../src/ui/game_over/game_over';
import { ITEMS_LABEL } from '../../src/ui/items/items_page';
import type { PauseMenu } from '../../src/ui/pause/pause_menu';
import { RotateHint } from '../../src/ui/rotate_hint';
import { installUi } from '../../src/ui/setup';
import { StoryScreen } from '../../src/ui/story/story_screen';
import { ScoreTally } from '../../src/ui/tally/score_tally';
import type { SheetView, TicketSheet } from '../../src/ui/ticket_press/press';
import { touchLayout } from '../../src/ui/touch_controls/layout';
import { TouchControls } from '../../src/ui/touch_controls/touch_controls';
import { QUESTION_GRACE } from '../../src/ui/zone_select/import_question';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

/** A sandbox, so the dev menu lists it. */
const PLAY = 'sandbox:rotate_taps';
/** Points all over the picture, the bars beside it included. */
const POINTS = Array.from({ length: 16 * 11 }, (_, i) => new Vec2(-36 + (i % 16) * 32, 8 + Math.floor(i / 16) * 22));

let overlays: Node[] = [];
let pause: PauseMenu;
let hint: RotateHint;
let touch: TouchControls;
let upright = false;

const frames = (n: number) => tree.advance(n);
const send = (at: Vec2, phase: 'down' | 'move' | 'up', id = 1, finger = true) => Input.pointerEvent(at, phase, id, finger);
function finger(at: Vec2, phase: 'down' | 'move' | 'up', id = 1): void {
  send(at, phase, id);
  frames(1);
}
function tap(at: Vec2, id = 1): void {
  finger(at, 'down', id);
  finger(at, 'up', id);
}
/** The phone in the player's hand. The frame after it is not run: the caller decides what comes first. */
function turn(up: boolean): void {
  upright = up;
}
/** Sideways again, and the notice is off the screen. */
function turnBack(): void {
  turn(false);
  frames(1);
  expect(hint.visible).toBe(false);
}

/** Every item of a menu now only writes down that it was chosen or stepped. */
function spyOnItems(menu: MenuList, log: string[]): void {
  for (const it of menu.items) {
    it.onSelect = () => void log.push(labelOf(it).split(':')[0]!);
    if (it.onStep) it.onStep = () => (log.push(`step ${labelOf(it)}`), true);
  }
}
/** Where a sheet (settings, items, pause) has this item now. */
function onSheet(screen: ZoneSelect | PauseMenu, name: string): Vec2 {
  const s = screen as unknown as { sheet: TicketSheet; view?: () => SheetView; sheetView?: () => SheetView };
  const view = s.sheetView ? s.sheetView() : s.view!();
  return s.sheet.targets(view).find((t) => t.name.startsWith(name))!.rect.center;
}
/** The title draws its machine squeezed over the footer: a point on the machine, on the screen. */
const onCourse = (screen: ZoneSelect, label: string): Vec2 => {
  const { center } = screen.menu.items.find((i) => i.label === label)!.rect;
  return new Vec2(center.x, (center.y * 219) / 240);
};

/** A screen to try: how it opens, and what tells that a finger did something on it. */
interface Screen {
  name: string;
  open(log: string[]): void;
  /** One tap that must work as soon as the phone is sideways, and what it leaves in the log. */
  first(): Vec2;
  does: string;
  /** Frames it takes no press for once the phone is sideways. */
  waits?: number;
}

const SCREENS: Screen[] = [
  ...[true, false].flatMap((title): Screen[] => {
    const name = title ? 'the title' : 'the zone select';
    let screen: ZoneSelect;
    const open = () => {
      if (title) SceneRouter.goTitle();
      else SceneRouter.changeTo('zone_select');
      frames(30);
      screen = tree.currentScene as ZoneSelect;
      expect(screen).toBeInstanceOf(ZoneSelect);
    };
    return [
      { name, does: 'START ACT', first: () => onCourse(screen, 'START ACT'), open: (log) => { open(); spyOnItems(screen.menu, log); } },
      {
        name: `the settings of ${name}`, does: 'SOUND', first: () => onSheet(screen, 'SOUND'),
        open: (log) => {
          open();
          screen.showSettings();
          frames(2);
          spyOnItems(screen.options, log);
        },
      },
      {
        // The hub did not answer: two rows, and no list that comes in later.
        name: `the items of ${name}`, does: 'TRY AGAIN', first: () => onSheet(screen, 'TRY AGAIN'),
        open: (log) => {
          vi.spyOn(Items, 'available', 'get').mockReturnValue(true);
          vi.spyOn(Items, 'load').mockResolvedValue();
          Items.state = 'failed';
          open();
          screen.showSettings();
          frames(2);
          screen.options.items.find((it) => it.label === ITEMS_LABEL)!.onSelect!();
          frames(2);
          expect(screen.page).toBe('items');
          spyOnItems(screen.items.menu, log);
        },
      },
    ];
  }),
  {
    name: 'the question about this device\'s progress', does: 'ADD IT', waits: Math.ceil(QUESTION_GRACE * 60) + 1,
    first: () => (tree.currentScene as ZoneSelect).question!.menu.items[0]!.rect.center,
    open: (log) => {
      HubClient.importOffer = { accountName: 'kenji', summary: ['3 acts'], accept: async () => 'imported', decline: async () => undefined };
      SceneRouter.goTitle();
      frames(90);
      const question = (tree.currentScene as ZoneSelect).question!;
      expect(question.isOpen()).toBe(true);
      spyOnItems(question.menu, log);
    },
  },
  {
    name: 'CONTROLS over the title', does: 'BACK', first: () => controlsScreen().menu.items[0]!.rect.center,
    open: (log) => {
      SceneRouter.goTitle();
      frames(30);
      openControls({});
      frames(2);
      spyOnItems(controlsScreen().menu, log);
    },
  },
  {
    name: 'game over', does: 'RETRY STAGE', first: () => (tree.currentScene as GameOverScreen).menu!.items[0]!.rect.center,
    open: (log) => {
      vi.spyOn(SceneRouter, 'canRetryStage').mockReturnValue(true);
      SceneRouter.changeTo('game_over');
      frames(120);
      spyOnItems((tree.currentScene as GameOverScreen).menu!, log);
    },
  },
  {
    name: 'game over with nothing to retry', does: 'title', first: () => new Vec2(212, 120),
    open: (log) => {
      vi.spyOn(SceneRouter, 'canRetryStage').mockReturnValue(false);
      SceneRouter.changeTo('game_over');
      frames(120);
      vi.spyOn(SceneRouter, 'goTitle').mockImplementation(() => void log.push('title'));
    },
  },
  {
    name: 'the ending', does: 'skip', first: () => new Vec2(212, 120),
    open: (log) => {
      SceneRouter.goEnding();
      frames(60);
      const ending = tree.currentScene as EndingScreen;
      vi.spyOn(ending, 'skip').mockImplementation(() => void log.push('skip'));
    },
  },
  {
    name: 'a story card', does: 'finish', first: () => new Vec2(212, 120),
    open: (log) => {
      SceneRouter.currentId = 'story';
      const card = tree.changeSceneNow(() => new StoryScreen({ kind: 'card', zoneId: 'z1_retro_rush_hills', stage: 1 })) as StoryScreen;
      frames(60);
      // Its time runs out on its own too: that is no skip.
      vi.spyOn(card, 'finish').mockImplementation((skipped) => void (skipped && log.push('finish')));
    },
  },
  {
    name: 'the dev menu', does: 'start', first: () => (tree.currentScene as DevMenu).menu.items[0]!.rect.center,
    open: (log) => {
      SceneRouter.changeTo('main');
      frames(30);
      for (const it of (tree.currentScene as DevMenu).menu.items) it.onSelect = () => void log.push('start');
    },
  },
];

let sounds: string[] = [];

beforeEach(() => {
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  Input.releaseAll();
  tree.paused = false;
  tree.suspended = false;
  upright = false;
  vi.spyOn(Display, 'isPortrait').mockImplementation(() => upright);
  vi.spyOn(HubClient, 'exitToHub').mockImplementation(async () => undefined);
  Scenes.register(PLAY, () => new Node('Play'));
  tree.changeSceneNow(() => new Node('Empty'));
  const ui = installUi();
  overlays = ui.overlays;
  for (const o of overlays) tree.addAutoload(o);
  pause = ui.pause;
  hint = overlays.find((o) => o instanceof RotateHint) as RotateHint;
  touch = overlays.find((o) => o instanceof TouchControls) as TouchControls;
  Display.reset(true);
  frames(1);
  sounds = [];
  vi.spyOn(Audio, 'play').mockImplementation(((id: string) => void sounds.push(id)) as unknown as typeof Audio.play);
});
afterEach(() => {
  controlsScreen().close();
  for (const o of overlays) o.free();
  overlays = [];
  HubClient.importOffer = null;
  Items.state = 'idle';
  Input.releaseAll();
  Display.reset(false);
  Settings.reset();
  tree.paused = false;
  SceneRouter.currentId = '';
  vi.restoreAllMocks();
});

for (const { name, open, first, does, waits = 0 } of SCREENS) {
  describe(`upright over ${name}`, () => {
    let log: string[];
    beforeEach(() => {
      log = [];
      open(log);
      // Only what the fingers do from here on.
      log.length = 0;
      sounds = [];
    });

    it('no tap does anything, wherever it lands', () => {
      const focus = () => [tree.currentScene!.id, controlsScreen().isOpen(), (tree.currentScene as { menu?: MenuList }).menu?.focus, (tree.currentScene as { page?: string }).page];
      const before = focus();
      turn(true);
      frames(2);
      expect(hint.visible).toBe(true);
      for (const p of [first(), ...POINTS]) {
        tap(p);
        expect([log, sounds], `${p.x}, ${p.y}`).toEqual([[], []]);
      }
      expect(focus()).toEqual(before);
      expect(HubClient.exitToHub).not.toHaveBeenCalled();
    });

    it('nor does a drag, nor a second finger', () => {
      turn(true);
      frames(2);
      const at = first();
      finger(at, 'down');
      finger(at.add(new Vec2(30, 4)), 'move');
      finger(at, 'down', 2);
      finger(at, 'move');
      finger(at, 'up', 2);
      finger(at, 'up');
      expect([log, sounds]).toEqual([[], []]);
    });

    it('sideways again, the first tap works', () => {
      turn(true);
      frames(5);
      tap(first());
      turnBack();
      frames(waits);
      tap(first());
      expect(log).toEqual([does]);
    });

    it('a tap on the notice that the game hears only after the phone was turned back is still on the notice', () => {
      turn(true);
      frames(2);
      send(first(), 'down');
      send(first(), 'up');
      turnBack();
      expect([log, sounds]).toEqual([[], []]);
      frames(waits);
      tap(first());
      expect(log).toEqual([does]);
    });

    it('the tap that comes with the turn is on the notice already', () => {
      turn(true);
      send(first(), 'down');
      send(first(), 'up');
      frames(1);
      expect([log, sounds]).toEqual([[], []]);
    });

    it('a finger that lands on the notice chooses nothing when the phone is turned before it lifts; the next tap does', () => {
      turn(true);
      frames(2);
      finger(first(), 'down');
      turn(false);
      finger(first(), 'move');
      finger(first(), 'up');
      expect([log, sounds]).toEqual([[], []]);
      frames(waits);
      tap(first());
      expect(log).toEqual([does]);
    });
  });
}

describe('a finger that is down when the phone is turned', () => {
  const start = () => onCourse(tree.currentScene as ZoneSelect, 'START ACT');
  let log: string[];
  beforeEach(() => {
    log = [];
    SceneRouter.goTitle();
    frames(30);
    spyOnItems((tree.currentScene as ZoneSelect).menu, log);
  });

  for (const back of [false, true]) {
    it(`lets go of START and does not choose it, lifting ${back ? 'after the phone was turned back' : 'on the notice'}`, () => {
      const { menu } = tree.currentScene as ZoneSelect;
      finger(start(), 'down');
      expect(menu.isPressed(0)).toBe(true);
      turn(true);
      frames(1);
      expect(menu.isPressed(0)).toBe(false);
      if (back) {
        turn(false);
        frames(1);
      }
      finger(start(), 'move');
      finger(start(), 'up');
      expect(log).toEqual([]);
      turnBack();
      tap(start());
      expect(log).toEqual(['START ACT']);
    });
  }

  it('lifting in the same frame as the turn chooses nothing either', () => {
    finger(start(), 'down');
    turn(true);
    finger(start(), 'up');
    expect(log).toEqual([]);
  });

  it('every node hears each finger lift once, on nothing', () => {
    const seen: string[] = [];
    class Listener extends Node {
      override input(ev: InputEventLike): void {
        const { pointerId, pointerPhase } = ev as unknown as { pointerId: number; pointerPhase: string };
        if (ev.pointer) seen.push(`${pointerPhase} ${pointerId}${ev.pointer.x < -1000 ? ' away' : ''}`);
      }
    }
    tree.currentScene!.addChild(new Listener('Listener'));
    for (const id of [1, 2, 3]) finger(start(), 'down', id);
    finger(start(), 'up', 2);
    turn(true);
    frames(3);
    for (const id of [1, 3]) finger(start(), 'up', id);
    expect(seen.slice(0, 4)).toEqual(['down 1', 'down 2', 'down 3', 'up 2']);
    expect(seen.slice(4).sort()).toEqual(['up 1 away', 'up 3 away']);
  });
});

describe('in an act', () => {
  const play = () => {
    SceneRouter.openScene(PLAY);
    frames(3);
    expect(touch.visible).toBe(true);
  };

  it('turning with the pad and JUMP held lets go of both; only fingers that land again press', () => {
    play();
    const { pad, jump } = touchLayout();
    const right = pad.center.add(new Vec2(22, 0));
    finger(right, 'down', 1);
    finger(jump.center, 'down', 2);
    expect(touch.heldActions().sort()).toEqual(['jump', 'move_right']);
    turn(true);
    frames(1);
    const nothingHeld = () => {
      expect(touch.heldActions()).toEqual([]);
      expect(ACTIONS.filter((a) => Input.isActionHeldNow(a))).toEqual([]);
    };
    nothingHeld();
    expect(pause.isOpen()).toBe(true);
    finger(pad.center.add(new Vec2(-22, 0)), 'move', 1);
    // A tap where the pad and the pause button are.
    tap(touchLayout().pause.center, 3);
    tap(right, 3);
    nothingHeld();
    turn(false);
    finger(right, 'move', 1);
    finger(jump.center, 'move', 2);
    nothingHeld();
    tap(onSheet(pause, 'RESUME'), 4);
    frames(5);
    expect(tree.paused).toBe(false);
    finger(right, 'move', 1);
    nothingHeld();
    finger(right, 'up', 1);
    finger(right, 'down', 1);
    expect(touch.heldActions()).toEqual(['move_right']);
    finger(right, 'up', 1);
    nothingHeld();
  });

  it('the results: no tap skips the count, and the finger that was down there does not block the next tap', () => {
    play();
    GameState.startLevel('z1_retro_rush_hills', 1);
    GameState.attemptTime = 400;
    GameState.tickets = 50;
    GameState.completeLevel();
    const tally = new ScoreTally();
    tree.currentScene!.addChild(tally);
    frames(60);
    expect(tally.isCountingDone()).toBe(false);
    const middle = new Vec2(212, 120);
    turn(true);
    tap(middle, 1);
    tap(middle, 1);
    expect(tally.isCountingDone()).toBe(false);
    expect(pause.isOpen()).toBe(true);
    turnBack();
    tap(onSheet(pause, 'RESUME'));
    frames(5);
    expect(tree.paused).toBe(false);
    expect(tally.isCountingDone()).toBe(false);
    // Now with a finger on the results while the phone turns.
    finger(middle, 'down', 5);
    expect(tally.isCountingDone()).toBe(true);
    turn(true);
    frames(2);
    finger(middle, 'up', 5);
    turnBack();
    tap(onSheet(pause, 'RESUME'), 6);
    frames(5);
    expect(tree.paused).toBe(false);
    const finished = vi.fn();
    tally.finished.connect(finished);
    tap(middle, 7);
    expect(finished).toHaveBeenCalledTimes(1);
  });
});

describe('what puts the notice up and away', () => {
  let log: string[];
  let title: ZoneSelect;
  const start = () => onCourse(title, 'START ACT');
  beforeEach(() => {
    log = [];
    SceneRouter.goTitle();
    frames(30);
    title = tree.currentScene as ZoneSelect;
    spyOnItems(title.menu, log);
    turn(true);
    frames(2);
  });

  it('a click in a tall window puts it away and does nothing under it; the next click works', () => {
    for (const phase of ['down', 'up'] as const) {
      send(start(), phase, 1, false);
      frames(1);
    }
    expect(hint.visible).toBe(false);
    expect(log).toEqual([]);
    for (const phase of ['down', 'up'] as const) {
      send(start(), phase, 1, false);
      frames(1);
    }
    expect(log).toEqual(['START ACT']);
  });

  it('a finger after a key brings it back and does nothing under it', () => {
    Display.setTouch(false);
    frames(2);
    expect(hint.visible).toBe(false);
    // Not even the press may get there: a story card, for one, leaves on it.
    const heard = vi.spyOn(title, 'input');
    tap(start());
    expect(hint.visible).toBe(true);
    tap(start());
    expect(heard).not.toHaveBeenCalled();
    expect([log, sounds]).toEqual([[], []]);
  });

  it('a key or a controller button puts it away and counts at once, as before', () => {
    Input.keyDown('Enter', false);
    frames(1);
    Input.keyUp('Enter');
    frames(1);
    expect(hint.visible).toBe(false);
    expect(log).toEqual(['START ACT']);

    tap(start());
    expect(hint.visible).toBe(true);
    const pad = (pressed: boolean) => ({ index: 0, id: 'pad', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed && i === 0, touched: false, value: pressed && i === 0 ? 1 : 0 })) });
    Input.feedPads([pad(false)]);
    frames(1);
    Input.feedPads([pad(true)]);
    frames(1);
    Input.feedPads([pad(false)]);
    frames(1);
    expect(hint.visible).toBe(false);
    expect(log).toEqual(['START ACT', 'START ACT']);
    Input.feedPads([]);
  });
});

describe('inputPriority', () => {
  it('the higher node sees an event first, and what it handled goes no further; the rest last in tree order first', () => {
    const own = new SceneTree();
    const seen: string[] = [];
    class Probe extends Node {
      constructor(name: string, priority = 0, private readonly takes = false) {
        super(name);
        this.inputPriority = priority;
      }
      override input(ev: InputEventLike): void {
        seen.push(this.name);
        if (this.takes && ev.pressed) ev.handled = true;
      }
    }
    own.root.addChild(new Probe('first', 1, true));
    own.changeSceneNow(() => new Probe('scene'));
    own.addAutoload(new Probe('overlay'));
    const press = (down: boolean) => {
      if (down) Input.keyDown('KeyZ', false);
      else Input.keyUp('KeyZ');
      own.processStep(1 / 60);
    };
    press(true);
    expect(seen.splice(0)).toEqual(['first']);
    press(false);
    expect([...new Set(seen)]).toEqual(['first', 'scene', 'overlay']);
  });
});
