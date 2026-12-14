import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../../src/core/audio';
import { Emeralds } from '../../src/core/emeralds';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { ENDING_SCENE, Scenes, STORY_SCENE } from '../../src/core/scenes';
import { EVENT_BOSS_DEFEATED, HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { STORY_DEFAULTS, shouldGrantLifeMedal } from '../../src/story/defaults';
import { StoryFlags } from '../../src/story/flags';
import {
  beatsFor,
  bossDefeat,
  bossIntro,
  countLine,
  deferredDeathbotLines,
  emeraldBark,
  lifeMedalLines,
  playableScript,
} from '../../src/story/lines';
import { installStory, onSecretWall, uninstallStory } from '../../src/story/present';
import { StoryScreen } from '../../src/ui/story/story_screen';
import { ScoreTally } from '../../src/ui/tally/score_tally';

class Dummy extends Node {
  constructor(readonly sceneId: string) {
    super(`Dummy:${sceneId}`);
  }
}

const Z1 = 'z1_retro_rush_hills';
const Z2 = 'z2_wizard_academy';
const Z4 = 'z4_neon_rush_remix';

function flush(): void {
  tree.physicsStep();
}

function sceneId(): string {
  return tree.currentScene instanceof Dummy ? tree.currentScene.sceneId : tree.currentScene instanceof StoryScreen ? STORY_SCENE : '';
}

function story(): StoryScreen {
  const scene = tree.currentScene;
  if (!(scene instanceof StoryScreen)) throw new Error(`expected a story card, got ${scene?.name ?? 'none'}`);
  return scene;
}

function registerStages(): void {
  Scenes.register(ENDING_SCENE, () => new Dummy(ENDING_SCENE));
  for (const zoneId of [Z1, Z2, Z4, 'test_zone']) {
    const zone = ZoneRegistry.getZone(zoneId);
    if (!zone) continue;
    for (let stage = 1; stage <= zone.acts.length + (zone.boss === '' ? 0 : 1); stage++) {
      const id = ZoneRegistry.stagePath(zoneId, stage);
      if (id !== '') Scenes.register(id, () => new Dummy(id));
    }
  }
}

beforeEach(() => {
  Storage.use(memoryStore());
  StoryFlags.reset();
  GameState.resetGame();
  GameState.clearEmeralds();
  Input.releaseAll();
  SceneRouter.freeScene = '';
  registerStages();
  installStory();
  // A previous case may have claimed the current frame. Move on so startZone is heard.
  tree.advance(1);
});

afterEach(() => {
  uninstallStory();
  StoryFlags.reset();
  GameState.resetGame();
  GameState.clearEmeralds();
  SceneRouter.freeScene = '';
  Input.releaseAll();
});

describe('story defaults', () => {
  it('ships the later door and the portal shards', () => {
    expect(STORY_DEFAULTS).toEqual({
      deathbot: 'later',
      emeralds: 'portal',
      afterExecutive: 'portal-tease',
      fullPortalCross: false,
      gameOverVoice: false,
    });
    expect(EVENT_BOSS_DEFEATED).toBe('hpos10i.boss_defeated');
    expect(shouldGrantLifeMedal('deathbot')).toBe(false);
    expect(shouldGrantLifeMedal('the_executive')).toBe(false);
  });

  it('keeps the creator unnamed and does not call a sproto a machine body', () => {
    const name = Emeralds.NAME.toLowerCase();
    const banned = ['robo' + 't', 'egreg' + 'ore', 'mak' + 'er', 'horc' + 'rux', 'deathbot'];
    for (const line of playableScript()) {
      const stripped = line.toLowerCase().split(name).join(' ');
      for (const word of banned) expect(stripped.includes(word), line).toBe(false);
    }
    expect(deferredDeathbotLines().some((line) => line.text.includes('Deathbot'))).toBe(true);
    expect(bossIntro('deathbot')).toEqual([]);
    expect(bossDefeat('deathbot')).toBeNull();
  });
});

describe('story lines', () => {
  it('uses the act line only when the count matches, otherwise the door pool, and the ring at eight', () => {
    expect(emeraldBark(Z1, 1, 1, true, false)).toEqual({ text: 'First one. Easy hills.', ring: false });
    expect(emeraldBark(Z1, 1, 4, true, false)?.text).toBe('One. The air just got thinner.');
    expect(emeraldBark(Z1, 1, 4, true)?.text).toBe('One. The air just got thinner.');
    expect(emeraldBark(Z2, 1, 2, true)?.text).toBe("Warm. Like it's still a door.");
    expect(emeraldBark(Z4, 1, 7, true, false)?.text).toBe('Seven. I can hear the sky pacing.');
    expect(emeraldBark(Z4, 2, 7, true, false)?.text).toBe("Eight would have been prettier. I'll come back.");
    expect(emeraldBark(Z4, 2, 8, true)?.text).toBe("That's the door. I knew it.");
    expect(StoryFlags.ringFormed).toBe(true);
    expect(emeraldBark(Z1, 1, 1, false)).toBeNull();
  });

  it('gives every boss an intro and a defeat line, including Broccoli Head leaving', () => {
    expect(bossIntro('rug_pull')[0]?.text).toContain('Hop on, little Sproto');
    expect(bossIntro('library_demon')[0]?.text).toContain('approved by the Bureau');
    expect(bossIntro('broccoli_head')[1]?.text).toBe("Portal's a pump, bro. Don't fade it.");
    expect(bossIntro('the_executive')[0]?.text).toContain('reclassified');
    expect(bossDefeat('rug_pull')?.text).toBe('Unravelled... by a Sproto...');
    expect(bossDefeat('rug_pull')?.text).toBe('I only lie where the Library tells me to lie...');
    expect(bossDefeat('broccoli_head')?.text).toBe("Later, bro. This isn't where I fall.");
    expect(bossDefeat('broccoli_head')?.text).toBe("Later, bro. This isn't where I fall.");
    expect(bossDefeat('the_executive')?.text).toBe('The Board will review this. Upstairs.');
  });

  it('speaks once at the two story walls and stays quiet at the other one', () => {
    expect(onSecretWall(Z2, 1)).toEqual([]);
    const hill = onSecretWall(Z1, 2).map((line) => line.text);
    expect(hill).toEqual(['The hill was hiding that.', 'A seam. Not a prize.']);
    expect(onSecretWall(Z1, 2)).toEqual([]);
    expect(onSecretWall(Z2, 2).map((line) => line.text)).toEqual(['Someone ripped this out. On purpose.']);
    expect(tree.paused).toBe(false);
  });

  it('remembers the opening and the broken door on the count line', () => {
    StoryFlags.markOpening();
    StoryFlags.reload();
    expect(StoryFlags.openingSeen).toBe(true);
    expect(countLine().includes('THE DOOR IS STILL BROKEN')).toBe(false);
    StoryFlags.markExecutive();
    expect(countLine()).toContain('THE DOOR IS STILL BROKEN');
    expect(countLine()).toContain(Emeralds.NAME.toUpperCase());
    for (const key of Emeralds.allKeys()) GameState.emeralds.add(key);
    expect(countLine().includes('THE DOOR IS STILL BROKEN')).toBe(false);
  });

  it('reports a boss defeat without granting the medal', () => {
    expect(lifeMedalLines().map((line) => line.text)).toContain('LIFE MEDAL OBTAINED');
    HubClient.reportBossDefeated('deathbot');
    HubClient.reportBossDefeated('rug_pull');
    expect(StoryFlags.lifeMedal).toBe(false);
  });
});

describe('story cards', () => {
  it('plays the opening once, and a skip starts the act', () => {
    SceneRouter.startZone(Z1, 1);
    flush();
    expect(story().cue.kind).toBe('opening');
    expect(story().lines()[0]?.text).toContain('Smaller. Faster.');
    expect(beatsFor(story().cue).some((beat) => beat.some((line) => line.text === "You shouldn't be this fast."))).toBe(true);
    tree.advance(30);
    Input.actionPress('jump', 'test');
    tree.advance(2);
    expect(sceneId()).toBe('level:z1_retro_rush_hills/act1');
    expect(StoryFlags.openingSeen).toBe(true);
    SceneRouter.startZone(Z1, 2);
    tree.advance(2);
    expect(sceneId()).toBe('level:z1_retro_rush_hills/act2');
  });

  it('follows a watched opening with the zone card, then the act', () => {
    SceneRouter.startZone(Z1, 1);
    flush();
    for (let i = 0; i < 700 && story().cue.kind !== 'card'; i++) tree.advance(1);
    expect(story().cue.kind).toBe('card');
    expect(story().lines().map((line) => line.text)).toContain('RETRO RUSH HILLS');
    expect(story().lines().map((line) => line.text)).toContain('The hills remember a door. Keep running.');
    for (let i = 0; i < 200 && sceneId() === STORY_SCENE; i++) tree.advance(1);
    expect(sceneId()).toBe('level:z1_retro_rush_hills/act1');
  });

  it('shows the hat once, even if the academy is entered on act 2', () => {
    StoryFlags.markOpening();
    SceneRouter.startZone(Z2, 2);
    flush();
    expect(story().lines().map((line) => line.text)).toEqual(['Wizard hat. Suits me.']);
    tree.advance(120);
    expect(sceneId()).toBe('level:z2_wizard_academy/act2');
    expect(StoryFlags.hatSeen).toBe(true);
    SceneRouter.startZone(Z2, 1);
    flush();
    const texts = story().lines().map((line) => line.text);
    expect(texts).toContain('WIZARD ACADEMY');
    expect(texts).not.toContain('Wizard hat. Suits me.');
  });

  it('branches after The Executive: a broken door under eight, a seam at eight, then the credits', () => {
    StoryFlags.markOpening();
    SceneRouter.startZone(Z4, 3);
    tree.advance(2);
    expect(sceneId()).toBe('boss:the_executive');
    SceneRouter.nextStage();
    flush();
    expect(story().cue.kind).toBe('incomplete');
    expect(story().lines()[0]?.text).toBe('Not all of them. The sky knows.');
    tree.advance(30);
    Input.actionPress('jump', 'test');
    tree.advance(2);
    Input.actionRelease('jump', 'test');
    expect(sceneId()).toBe(ENDING_SCENE);

    for (const key of Emeralds.allKeys()) GameState.emeralds.add(key);
    SceneRouter.startZone(Z4, 3);
    tree.advance(2);
    SceneRouter.nextStage();
    flush();
    expect(story().cue.kind).toBe('portal');
    const texts = story().lines().map((line) => line.text);
    expect(texts).toContain('Not all the way. Not yet.');
    expect(texts).toContain("You shouldn't be awake.");
    expect(texts).toContain("Don't stop. I'm already looking.");
    expect(StoryFlags.lifeMedal).toBe(false);
    for (let i = 0; i < 250 && sceneId() === STORY_SCENE; i++) tree.advance(1);
    expect(sceneId()).toBe(ENDING_SCENE);
  });

  it('sets the executive flag when that boss is cleared, and the tally says the first shard', () => {
    SceneRouter.zoneId = Z4;
    SceneRouter.stage = 3;
    GameState.startLevel(Z4, 3);
    GameState.completeLevel();
    expect(StoryFlags.executiveDown).toBe(true);
    expect(StoryFlags.lifeMedal).toBe(false);

    GameState.clearEmeralds();
    GameState.startLevel(Z1, 1);
    GameState.completeLevel();
    const tally = new ScoreTally(Z1);
    tree.root.addChild(tally);
    expect(tally.barkText()).toBe('First one. Easy hills.');
    expect(tally.showsRing()).toBe(false);
    tally.free();
  });

  it('leaves the test zone alone', () => {
    SceneRouter.startZone('test_zone', 1);
    tree.advance(2);
    expect(sceneId()).toBe('level:test_zone');
  });
});

describe('story card audio', () => {
  it('a card before a boss stage sets the boss stage context, so the approach uses that boss theme', () => {
    const setStage = vi.spyOn(Audio.director, 'setStage');
    const music = vi.spyOn(Audio, 'playMusic');
    try {
      SceneRouter.startZone(Z1, 3);
      flush();
      expect(sceneId()).toBe(STORY_SCENE);
      expect(setStage).toHaveBeenCalledWith(expect.objectContaining({ zoneId: Z1, stage: 3, bossId: 'rug_pull' }));
      // The stage context is set before the boss music request, never after it.
      expect(setStage.mock.invocationCallOrder[0]!).toBeLessThan(music.mock.invocationCallOrder[0]!);
    } finally {
      setStage.mockRestore();
      music.mockRestore();
    }
  });
});
