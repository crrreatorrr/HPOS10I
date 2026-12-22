// What a player sees between stages: the rotate hint pauses the act, a slow load says so, leftover
// taps do not skip the credits, the title opens where the player left off, story cards show
// their own zone, and a boss's intro stays clear of the boss.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { ENDING_SCENE, Scenes, STORY_SCENE } from '../../src/core/scenes';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { StoryFlags } from '../../src/story/flags';
import { bossIntro } from '../../src/story/lines';
import { installStory, onBossIntro, storyOverlay, uninstallStory } from '../../src/story/present';
import { MenuBackdrop, menuArtUrls } from '../../src/ui/common/menu_backdrop';
import { Display } from '../../src/ui/display';
import { EndingScreen } from '../../src/ui/ending/ending';
import { LOADING_DELAY, LoadingSign } from '../../src/ui/loading_sign';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { RotateHint } from '../../src/ui/rotate_hint';
import { registerUiScenes } from '../../src/ui/setup';
import { StoryScreen } from '../../src/ui/story/story_screen';
import { TitleScreen } from '../../src/ui/title/title_screen';

const Z = ZoneRegistry.allZones(false);
const PLAY = 'test:flow_play';
let overlays: Node[] = [];
const frames = (n: number) => tree.advance(n);
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function add<T extends Node>(node: T): T {
  tree.addAutoload(node);
  overlays.push(node);
  return node;
}

function tap(): void {
  Input.actionPress('jump', 'test');
  frames(2);
  Input.actionRelease('jump', 'test');
  frames(1);
}

beforeEach(() => {
  Storage.use(memoryStore());
  HubClient.save.loadAll();
  StoryFlags.reset();
  registerUiScenes();
  Scenes.register(PLAY, () => new Node('Play'));
  for (const zone of Z) [1, 2, 3].forEach((s) => Scenes.register(ZoneRegistry.stagePath(zone.id, s), () => new Node('Stage')));
  Input.releaseAll();
  Input.lastDevice = 'keyboard';
  Display.reset(false);
  tree.paused = false;
  tree.suspended = false;
  GameState.resetGame();
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
  SceneRouter.freeScene = '';
  frames(1);
});

afterEach(() => {
  uninstallStory();
  for (const o of overlays) o.free();
  overlays = [];
  Input.releaseAll();
  Display.reset(false);
  tree.paused = false;
  tree.suspended = false;
  vi.restoreAllMocks();
});

describe('rotate hint', () => {
  function turned(scene: string) {
    const pause = add(new PauseMenu());
    const hint = add(new RotateHint());
    hint.portraitOverride = false;
    SceneRouter.openScene(scene);
    frames(3);
    return { pause, hint };
  }

  it('turning a phone upright in an act opens the pause menu; turning back leaves it open', () => {
    const { pause, hint } = turned(PLAY);
    Display.reset(true);
    frames(2);
    expect(pause.isOpen()).toBe(false);
    hint.portraitOverride = true;
    frames(2);
    expect(hint.visible).toBe(true);
    expect(pause.isOpen()).toBe(true);
    expect(tree.paused).toBe(true);
    hint.portraitOverride = false;
    frames(30);
    expect(hint.visible).toBe(false);
    expect(pause.isOpen()).toBe(true);
  });

  it('not on a desktop, not in a menu, not under the feedback window', () => {
    const { pause, hint } = turned(PLAY);
    hint.portraitOverride = true;
    frames(2);
    expect(pause.isOpen()).toBe(false);
    Display.reset(true);
    tree.suspended = true;
    hint.process();
    expect(hint.visible).toBe(true);
    expect(pause.isOpen()).toBe(false);
    tree.suspended = false;
    SceneRouter.goTitle();
    frames(3);
    expect(pause.isOpen()).toBe(false);
    expect(tree.paused).toBe(false);
  });
});

describe('a slow stage download', () => {
  const id = ZoneRegistry.stagePath(Z[0]!.id, 2);

  it('the skipped card says LOADING in place of the skip hint', async () => {
    let arrive: (n: Node) => void = () => {};
    Scenes.register(id, () => new Promise<Node>((r) => (arrive = r)));
    SceneRouter.startZone(Z[0]!.id, 2);
    const card = new StoryScreen({ kind: 'card', zoneId: Z[0]!.id, stage: 2 });
    tree.changeSceneNow(() => card);
    frames(40);
    expect(card.hintText()).toBe('JUMP OR TAP TO SKIP');
    tap();
    expect(card.isLeaving()).toBe(true);
    expect(card.hintText()).toBe('LOADING');
    arrive(new Node('Stage'));
    await settle();
    frames(2);
    expect(tree.currentScene?.name).toBe('Stage');
  });

  it('a restart that takes long shows the sign after a moment, until the act is in', async () => {
    const sign = add(new LoadingSign());
    SceneRouter.startZone(Z[0]!.id, 2);
    frames(60);
    expect(sign.visible).toBe(false);
    let arrive: (n: Node) => void = () => {};
    Scenes.register(id, () => new Promise<Node>((r) => (arrive = r)));
    SceneRouter.restart();
    frames(Math.floor(LOADING_DELAY * 60) - 3);
    expect(sign.visible).toBe(false);
    frames(6);
    expect(sign.visible).toBe(true);
    arrive(new Node('Stage'));
    await settle();
    frames(2);
    expect(sign.visible).toBe(false);
  });
});

describe('tapping through the last tally', () => {
  it('skips neither the ending card nor the credits; a press after a pause does', () => {
    Scenes.register(ENDING_SCENE, () => new EndingScreen());
    const go = vi.spyOn(SceneRouter, 'goTitle').mockImplementation(() => undefined);
    const card = new StoryScreen({ kind: 'incomplete' });
    tree.changeSceneNow(() => card);
    // About three taps a second.
    for (let i = 0; i < 5; i++) {
      tap();
      frames(15);
    }
    expect(card.isLeaving()).toBe(false);
    frames(40);
    const end = tree.currentScene as EndingScreen;
    expect(end).toBeInstanceOf(EndingScreen); // the card ran out on its own
    for (let i = 0; i < 20; i++) {
      tap();
      frames(15);
    }
    expect(end.isRolled()).toBe(false);
    expect(go).not.toHaveBeenCalled();
    frames(65);
    tap();
    expect(end.isRolled()).toBe(true);
    tap();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('the same for finger taps', () => {
    vi.spyOn(SceneRouter, 'goTitle').mockImplementation(() => undefined);
    const end = new EndingScreen();
    tree.changeSceneNow(() => end);
    const finger = () => end.input({ kind: 'pointer', pressed: true, echo: false } as never);
    for (let i = 0; i < 10; i++) {
      finger();
      frames(18);
    }
    expect(end.isRolled()).toBe(false);
    frames(65);
    finger();
    expect(end.isRolled()).toBe(true);
  });
});

describe('the ticket the title opens on', () => {
  const clear = (...ids: string[]) => ids.forEach((id) => HubClient.save.recordStageClear(id.split(':')[0]!, Number(id.split(':')[1])));
  const at = (title: TitleScreen) => `${title.selected().zone.id.slice(0, 2)}:${title.selected().act}`;
  const open = () => {
    const title = new TitleScreen();
    tree.changeSceneNow(() => title);
    frames(1);
    return title;
  };

  it('a new player: Zone 1 Act 1', () => expect(at(open())).toBe('z1:1'));

  it('the newest open one: after the furthest cleared stage', () => {
    clear('z1_retro_rush_hills:1');
    expect(at(open())).toBe('z1:2');
    clear('z1_retro_rush_hills:2');
    expect(at(open())).toBe('z1:3');
    clear('z1_retro_rush_hills:3');
    expect(at(open())).toBe('z2:1');
  });

  it('the first one again once everything is cleared', () => {
    clear(...Z.flatMap((z) => [1, 2, 3].map((s) => `${z.id}:${s}`)));
    expect(at(open())).toBe('z1:1');
  });

  it('the stage played last this visit, unless it is locked', () => {
    clear('z1_retro_rush_hills:1', 'z1_retro_rush_hills:2');
    SceneRouter.zoneId = Z[0]!.id;
    SceneRouter.stage = 1;
    expect(at(open())).toBe('z1:1');
    SceneRouter.zoneId = Z[3]!.id;
    expect(at(open())).toBe('z1:3');
  });

  it('follows progress that arrives after the title is up, but not once the player browsed', () => {
    const title = open();
    clear('z1_retro_rush_hills:1');
    HubClient.stateChanged.emit();
    expect(at(title)).toBe('z1:2');
    frames(20);
    title.menu.items[4]!.onSelect!(); // NEXT TICKET
    expect(at(title)).toBe('z1:3');
    HubClient.stateChanged.emit();
    expect(at(title)).toBe('z1:3');
  });
});

describe('story card backdrops', () => {
  const zoneOf = (screen: Node) => (screen.children.find((n) => n instanceof MenuBackdrop) as MenuBackdrop).zoneId;

  it('each card shows its own zone; the ending is in the last one', () => {
    for (const zone of Z) expect(zoneOf(new StoryScreen({ kind: 'card', zoneId: zone.id, stage: 1 }))).toBe(zone.id);
    expect(zoneOf(new StoryScreen({ kind: 'opening', zoneId: Z[0]!.id, stage: 1 }))).toBe(Z[0]!.id);
    for (const kind of ['incomplete', 'portal'] as const) expect(zoneOf(new StoryScreen({ kind }))).toBe(Z[3]!.id);
    expect(zoneOf(new EndingScreen())).toBe(Z[3]!.id);
    for (const zone of Z.slice(1)) expect(menuArtUrls(zone.id)).toHaveLength(6);
    expect(menuArtUrls(Z[0]!.id)).toHaveLength(4);
  });

  it('the art is in before the card shows, and a hanging request does not hold the card back', async () => {
    vi.useFakeTimers();
    const loads: { onload: (() => void) | null }[] = [];
    vi.stubGlobal('Image', class { onload = null; onerror = null; decoding = ''; src = ''; constructor() { loads.push(this); } });
    try {
      installStory();
      StoryFlags.markOpening();
      SceneRouter.startZone(Z[1]!.id, 1);
      frames(2);
      expect(tree.currentScene).not.toBeInstanceOf(StoryScreen);
      expect(loads).toHaveLength(6);
      for (const img of loads) img.onload!();
      await vi.advanceTimersByTimeAsync(0);
      frames(2);
      expect(SceneRouter.currentId).toBe(STORY_SCENE);
      SceneRouter.startZone(Z[2]!.id, 1);
      await vi.advanceTimersByTimeAsync(1600);
      frames(2);
      expect((tree.currentScene as StoryScreen).cue).toMatchObject({ zoneId: Z[2]!.id });
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('boss intro panel', () => {
  /** The arena floor on screen (camera locked). */
  const FLOOR_Y = 192;

  it('every line stays under the floor, beside the lives box and between the touch controls', () => {
    installStory();
    for (const touch of [false, true]) {
      Display.reset(touch);
      for (const zone of Z) {
        onBossIntro(zone.boss);
        const overlay = storyOverlay()!;
        for (const line of bossIntro(zone.boss.slice(5))) {
          expect(overlay.current()).toEqual([line]);
          const r = overlay.panel();
          expect(r.y, `${line.speaker} touch ${touch}`).toBeGreaterThanOrEqual(FLOOR_Y);
          expect(r.end.y).toBeLessThanOrEqual(240);
          expect(r.x).toBeGreaterThanOrEqual(touch ? 84 : 68);
          expect(r.end.x).toBeLessThanOrEqual(touch ? 340 : 424);
          frames(Math.ceil(2.1 * 60) + 1);
        }
        expect(overlay.current()).toEqual([]);
      }
    }
  });

  it('jump dismisses the whole intro', () => {
    installStory();
    onBossIntro(Z[0]!.boss);
    frames(20);
    tap();
    expect(storyOverlay()!.current()).toEqual([]);
    frames(200);
    expect(storyOverlay()!.current()).toEqual([]);
  });
});
