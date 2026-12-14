// Hooks the story onto stages, bosses and secret walls.
// installStory() is what turns it on. Until then these functions do nothing,
// so a test that starts a stage still loads that stage.

import { GameState } from '../core/game_state';
import { SceneRouter } from '../core/scene_router';
import { RELEASED, ZoneRegistry } from '../core/zone_registry';
import { STORY_SCENE, Scenes } from '../core/scenes';
import { tree } from '../runtime/tree';
import { DEFEAT_BLIP_DB, StoryOverlay } from '../ui/story/story_overlay';
import { StoryScreen } from '../ui/story/story_screen';
import { currentCue, setCue } from './cue';
import { Emeralds } from '../core/emeralds';
import { LIFE_MEDAL_BOSS } from './defaults';
import { StoryFlags } from './flags';
import { bossDefeat, bossIntro, cardLines, lifeMedalLines, secretLines, type StoryLine } from './lines';

let active = false;
let hooked = false;
let overlay: StoryOverlay | null = null;

function bossId(sceneId: string): string {
  return sceneId.startsWith('boss:') ? sceneId.slice('boss:'.length) : '';
}

function prelude(zoneId: string, stage: number): string | null {
  if (!active || !RELEASED.includes(zoneId)) return null;
  if (!StoryFlags.openingSeen) {
    setCue({ kind: 'opening', zoneId, stage });
    return STORY_SCENE;
  }
  if (!cardLines(zoneId, stage)) return null;
  setCue({ kind: 'card', zoneId, stage });
  return STORY_SCENE;
}

function endingPrelude(): string | null {
  if (!active || SceneRouter.zoneId !== 'z4_neon_rush_remix') return null;
  const zone = ZoneRegistry.getZone(SceneRouter.zoneId);
  if (!zone || SceneRouter.stage !== zone.acts.length + 1) return null;
  StoryFlags.markExecutive();
  setCue(GameState.emeraldCount() >= Emeralds.total() ? { kind: 'portal' } : { kind: 'incomplete' });
  return STORY_SCENE;
}

function onLevelCleared(): void {
  if (!active) return;
  const zone = SceneRouter.currentZone();
  if (!zone || zone.boss === '' || GameState.act !== zone.acts.length + 1) return;
  const id = zone.boss.slice('boss:'.length);
  if (id === 'the_executive') StoryFlags.markExecutive();
  // The hub listener runs first and grants the medal only on the now path.
  if (id === LIFE_MEDAL_BOSS && StoryFlags.lifeMedal) overlay?.show(lifeMedalLines(), 2.6);
}

/** Camera lock: the intro lines. They do not hold the fight. */
export function onBossIntro(sceneId: string): void {
  if (!active) return;
  const lines = bossIntro(bossId(sceneId));
  if (lines.length > 0) overlay?.show(lines, 2.1);
}

/** The last hit, before the explosions finish. One line, then it goes (its blip 6 dB down). */
export function onBossDefeat(sceneId: string): void {
  if (!active) return;
  const line = bossDefeat(bossId(sceneId));
  if (line) overlay?.show([line], 2.2, DEFEAT_BLIP_DB);
}

/** First break of a story wall. Later breaks, and every other wall, say nothing. */
export function onSecretWall(zoneId: string, act: number): StoryLine[] {
  const lines = secretLines(zoneId, act);
  if (lines.length === 0) return lines;
  StoryFlags.markWall(zoneId === 'z1_retro_rush_hills' ? 'z1' : 'z2');
  if (active) overlay?.show(lines, 2.4);
  return lines;
}

/** Turns the cards, barks and ending branch on. Safe to call once at boot. */
export function installStory(): void {
  active = true;
  if (!hooked) {
    hooked = true;
    Scenes.register(STORY_SCENE, () => new StoryScreen(currentCue()));
    GameState.levelCompleted.connect(onLevelCleared);
  }
  SceneRouter.storyBeforeStage = prelude;
  SceneRouter.storyBeforeEnding = endingPrelude;
  if (!overlay || overlay.isFreed()) overlay = tree.addAutoload(new StoryOverlay());
}

/** Tests: stop intercepting stages. The scene registration stays. */
export function uninstallStory(): void {
  active = false;
  SceneRouter.storyBeforeStage = null;
  SceneRouter.storyBeforeEnding = null;
  if (overlay && !overlay.isFreed()) overlay.free();
  overlay = null;
}

export function storyOverlay(): StoryOverlay | null {
  return overlay;
}
