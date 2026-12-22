// Moves between title, zone select, acts and boss arenas. Scenes missing from
// the registry fall back to the dev menu so nothing hard-crashes; a scene that
// fails to load (a stage chunk after a deploy, a dropped connection) halts the
// game with the "Something broke / RETRY" panel instead. Only the first scene change
// requested in a frame takes effect, so a goal and a death landing on the same
// frame can't both fire.

import { crashGuard } from '../runtime/crash_guard';
import { ProcessMode } from '../runtime/node';
import { Signal } from '../runtime/signal';
import { tree } from '../runtime/tree';
import { Audio } from './audio';
import { GameState } from './game_state';
import { ENDING_SCENE, GAME_OVER_SCENE, MAIN_SCENE, MENU_SCENES, Scenes, TITLE_SCENE, ZONE_SELECT_SCENE } from './scenes';
import { ZoneRegistry, type Zone } from './zone_registry';
import { TimeFocus } from '../player/time_focus';

class SceneRouterImpl {
  readonly stageStarted = new Signal<[string, number]>();
  /** Fires when the new scene is in the tree. */
  readonly sceneChanged = new Signal<[string]>();
  zoneId = '';
  /** 1-based. Acts are 1..n, the boss arena is n + 1. */
  stage = 1;
  /** Scene opened directly (dev menu, sandboxes): respawn reloads it. */
  freeScene = '';
  /** Id of the scene now running. */
  currentId = '';
  private changeFrame = -1;
  private loadToken = 0;
  /**
   * Set at boot to HubClient.whenSettled: a promise while a hub visit's init is pending (capped),
   * else null. A stage start waits on it so Ranked and the Relics are settled first.
   */
  beforeStage: (() => Promise<void> | null) | null = null;
  /**
   * Story may play a registered scene before the stage loads. Null until
   * installStory(). Return a scene id, or null to load the stage now.
   */
  storyBeforeStage: ((zoneId: string, stage: number) => string | null) | null = null;
  /** Story may play a scene before the credits when the campaign has no next stage. */
  storyBeforeEnding: (() => string | null) | null = null;

  goTitle(): void {
    if (this.claim('goTitle')) this.changeTo(this.titleOrMain());
  }

  goZoneSelect(): void {
    if (this.claim('goZoneSelect')) this.changeTo(Scenes.exists(ZONE_SELECT_SCENE) ? ZONE_SELECT_SCENE : MAIN_SCENE);
  }

  /** Starts a zone at a stage (1 = act 1). Resets tickets and the checkpoint. */
  startZone(zoneId: string, stage = 1): void {
    if (!this.claim('startZone')) return;
    // From the title a run always begins: lives and score of the last one do not carry over.
    if (this.currentId === TITLE_SCENE || this.currentId === ZONE_SELECT_SCENE) GameState.resetGame();
    this.doStartZone(zoneId, stage);
  }

  /** Act 1 -> act 2 -> boss -> next zone (or the ending). */
  nextStage(): void {
    if (!this.claim('nextStage')) return;
    if (Scenes.exists(ZoneRegistry.stagePath(this.zoneId, this.stage + 1))) {
      this.doStartZone(this.zoneId, this.stage + 1);
      return;
    }
    let next = ZoneRegistry.nextZoneId(this.zoneId);
    while (next !== '' && !Scenes.exists(ZoneRegistry.stagePath(next, 1))) next = ZoneRegistry.nextZoneId(next);
    if (next !== '' && ZoneRegistry.isReleased(next)) this.doStartZone(next, 1);
    else if (this.playEndingPrelude()) return;
    else if (Scenes.exists(ENDING_SCENE)) this.changeTo(ENDING_SCENE);
    else this.changeTo(this.titleOrMain());
  }

  /** The story card is done: load the stage startZone already prepared. */
  resumeAfterStory(): void {
    if (!this.claim('resumeAfterStory')) return;
    this.loadStage();
  }

  /** The door card is done: the credits roll. */
  goEnding(): void {
    if (!this.claim('goEnding')) return;
    if (Scenes.exists(ENDING_SCENE)) this.changeTo(ENDING_SCENE);
    else this.changeTo(this.titleOrMain());
  }

  /** After a death: takes a life (not in sandboxes), then reloads from the checkpoint, or game over. */
  respawn(): void {
    if (!this.claim('respawn')) return;
    if (this.freeScene === '') GameState.loseLife();
    if (GameState.lives <= 0) {
      if (Scenes.exists(GAME_OVER_SCENE)) this.changeTo(GAME_OVER_SCENE);
      else {
        GameState.resetGame();
        this.changeTo(this.titleOrMain());
      }
      return;
    }
    GameState.restartFromCheckpoint();
    if (this.freeScene !== '') this.changeTo(this.freeScene);
    else this.loadStage();
  }

  /** The pause menu's Restart: from the checkpoint and with its score, no life lost. */
  restart(): void {
    if (!this.claim('restart')) return;
    GameState.restartFromCheckpoint(true);
    if (this.freeScene !== '') this.changeTo(this.freeScene);
    else this.loadStage();
  }

  /** True when a game over can retry the stage it happened in (not in sandboxes). */
  canRetryStage(): boolean {
    return this.freeScene === '' && this.zoneId !== '' && Scenes.exists(ZoneRegistry.stagePath(this.zoneId, this.stage));
  }

  /**
   * After a game over: a fresh game (lives and score reset) that starts again
   * at the stage where the last life went, act or boss arena. A fresh start,
   * so the hub attempt id is new; the failed attempt never paid.
   */
  retryStage(): void {
    if (!this.canRetryStage()) {
      GameState.resetGame();
      this.goTitle();
      return;
    }
    if (!this.claim('retryStage')) return;
    const zoneId = this.zoneId;
    const stage = this.stage;
    GameState.resetGame();
    this.doStartZone(zoneId, stage);
  }

  /** The pause menu's Restart Act: the whole stage from 0:00, lives kept, the score of the act start. */
  restartAct(): void {
    if (this.freeScene !== '' || this.zoneId === '') {
      this.restart();
      return;
    }
    if (this.claim('restartAct')) this.doStartZone(this.zoneId, this.stage);
  }

  /** Opens any scene directly (dev menu, sandboxes). Not tied to a zone. */
  openScene(id: string): void {
    if (!Scenes.exists(id)) {
      console.error(`[SceneRouter] openScene: no scene "${id}"`);
      return;
    }
    if (!this.claim('openScene')) return;
    this.zoneId = '';
    this.stage = 1;
    this.freeScene = id;
    GameState.startLevel('', 1);
    this.changeTo(id);
  }

  /** True while a level, boss arena or playground runs (not in menus). */
  inGameplay(): boolean {
    return this.currentId !== '' && !MENU_SCENES.includes(this.currentId);
  }

  currentZone(): Zone | null {
    return ZoneRegistry.getZone(this.zoneId);
  }

  private doStartZone(zoneId: string, stage: number): void {
    const wait = this.beforeStage?.() ?? null;
    if (wait) {
      // A menu keeps running meanwhile. An act or arena (RESTART ACT, RETRY, the next stage)
      // stands still, so the attempt being left can't be played on; changeTo unpauses.
      // A newer scene change cancels this one.
      if (this.inGameplay()) tree.paused = true;
      const token = ++this.loadToken;
      void wait.then(() => {
        if (token === this.loadToken) this.startZoneNow(zoneId, stage);
      });
      return;
    }
    this.startZoneNow(zoneId, stage);
  }

  private startZoneNow(zoneId: string, stage: number): void {
    this.zoneId = zoneId;
    this.stage = stage;
    this.freeScene = '';
    GameState.startLevel(zoneId, stage);
    const prelude = this.storyBeforeStage?.(zoneId, stage) ?? null;
    if (prelude && Scenes.exists(prelude)) {
      this.changeTo(prelude);
      return;
    }
    this.loadStage();
  }

  private playEndingPrelude(): boolean {
    const prelude = this.storyBeforeEnding?.() ?? null;
    if (!prelude || !Scenes.exists(prelude)) return false;
    this.changeTo(prelude);
    return true;
  }

  private loadStage(): void {
    const id = ZoneRegistry.stagePath(this.zoneId, this.stage);
    if (!Scenes.exists(id)) {
      console.warn(`[SceneRouter] stage not built yet: ${this.zoneId} stage ${this.stage}`);
      this.changeTo(MAIN_SCENE);
      return;
    }
    this.stageStarted.emit(this.zoneId, this.stage);
    this.stageAudio();
    this.changeTo(id);
  }

  /**
   * Audio for the stage startZone prepared: the stage context (boss themes, modifiers reset),
   * its sound scopes (loaded before the scene, so they overlap the level chunk) and its music.
   * The story card before a stage calls it too, so a boss card already plays the boss approach.
   */
  stageAudio(): void {
    const zone = this.currentZone();
    if (!zone) return;
    const id = ZoneRegistry.stagePath(this.zoneId, this.stage);
    const isBoss = this.stage > zone.acts.length;
    const bossId = isBoss && zone.boss.startsWith('boss:') ? zone.boss.slice(5) : null;
    Audio.director.setStage({ sceneId: id, zoneId: this.zoneId, stage: this.stage, bossId });
    Audio.loadScopesFor(this.zoneId, this.stage, { sceneId: id, bossId });
    Audio.playMusic(isBoss ? 'boss' : zone.music);
  }

  private titleOrMain(): string {
    return Scenes.exists(TITLE_SCENE) ? TITLE_SCENE : MAIN_SCENE;
  }

  private claim(request: string): boolean {
    const frame = tree.processFrames * 100000 + tree.physicsFrames;
    if (frame === this.changeFrame) {
      console.info(`[SceneRouter] ignored ${request}: a scene change is already pending this frame`);
      return false;
    }
    this.changeFrame = frame;
    return true;
  }

  /**
   * Switches scenes. Async factories (levels) load first: a menu keeps running meanwhile, an act or
   * arena stands still (GameState already belongs to the next attempt, so a goal, a death or a
   * checkpoint in the old one must not count).
   */
  changeTo(id: string): void {
    if (MENU_SCENES.includes(id)) GameState.timerRunning = false;
    tree.paused = false;
    TimeFocus.restore();
    tree.timeScale = 1;
    const factory = Scenes.factory(id) ?? Scenes.factory(MAIN_SCENE);
    if (!factory) return;
    const token = ++this.loadToken;
    const made = factory();
    const apply = (node: import('../runtime/node').Node) => {
      if (token !== this.loadToken) return;
      tree.changeScene(() => node);
      tree.callDeferred(() => {
        this.currentId = id;
        // Back to the title or the ending: no stage sounds are needed until the next stage.
        if (id === TITLE_SCENE || id === ENDING_SCENE) Audio.unloadStageScopes();
        this.sceneChanged.emit(id);
      });
    };
    if (made instanceof Promise) {
      // A level still loading (its chunk, then its art): none of that is act time.
      // LevelRoot.ready() starts the clock when the level is in.
      GameState.timerRunning = false;
      if (this.inGameplay() && tree.currentScene) tree.currentScene.processMode = ProcessMode.DISABLED;
      made.then(apply, (err: unknown) => {
        if (token !== this.loadToken) return;
        console.error(`[SceneRouter] could not load "${id}"`, err);
        // Players never see the dev menu: the crash panel offers RETRY (a reload).
        crashGuard.report(err, 'load');
      });
    } else {
      apply(made);
    }
  }
}

export const SceneRouter = new SceneRouterImpl();
