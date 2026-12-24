// Installs the UI: registers the menu scenes with the scene registry, gives
// every level its HUD and act-clear tally (LevelHooks), and builds the global
// overlays the boot code adds with tree.addAutoload(), in this order (the
// scene sees input before them, then later overlays before earlier ones; only
// the rotate hint, by its inputPriority, sees it before the scene; they draw by
// their layer): sound hint (99), pause menu (101), the CONTROLS screen (103,
// opened from any menu), touch controls (102 in tests; in a browser they draw
// on a canvas of their own above the game's, touch_controls/overlay.ts, and
// hide under menus), rotate hint / display watcher (110).
// The pause menu is also returned on its own: the hub chrome (a DOM bar the
// boot code adds, src/ui/hub_chrome.ts) asks its EXIT TO HUB? question mid-run.

import { ENDING_SCENE, GAME_OVER_SCENE, MAIN_SCENE, Scenes, TITLE_SCENE, ZONE_SELECT_SCENE } from '../core/scenes';
import { LevelHooks } from '../levels/common/level_root';
import type { Node } from '../runtime/node';
import { ControlsScreen } from './controls/controls_screen';
import { DevMenu } from './dev_menu';
import { Display } from './display';
import { EndingScreen } from './ending/ending';
import { GameOverScreen } from './game_over/game_over';
import { Hud } from './hud/hud';
import { PauseMenu } from './pause/pause_menu';
import { RotateHint } from './rotate_hint';
import { SoundHint } from './sound_hint/sound_hint';
import { ScoreTally } from './tally/score_tally';
import { TitleScreen } from './title/title_screen';
import { TouchControls } from './touch_controls/touch_controls';
import { ZoneSelect } from './zone_select/zone_select';

export function registerUiScenes(): void {
  Scenes.register(TITLE_SCENE, () => new TitleScreen());
  Scenes.register(ZONE_SELECT_SCENE, () => new ZoneSelect());
  Scenes.register(GAME_OVER_SCENE, () => new GameOverScreen());
  Scenes.register(ENDING_SCENE, () => new EndingScreen());
  Scenes.register(MAIN_SCENE, () => new DevMenu());
}

export function installUi(): { overlays: Node[]; pause: PauseMenu } {
  registerUiScenes();
  LevelHooks.hud = () => new Hud();
  LevelHooks.tally = (zoneId: string) => new ScoreTally(zoneId);
  ScoreTally.watchBanks();
  if (typeof window !== 'undefined') Display.attachDom(window);
  const pause = new PauseMenu();
  return { overlays: [new SoundHint(), pause, new ControlsScreen(), new TouchControls(), new RotateHint()], pause };
}
