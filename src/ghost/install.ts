// The ghost of the player's best run or a rival's, wired into every act at boot: an attempt
// (GameState.levelStarted) gets one recording, every level built for it (the
// first and each respawn) a GhostNode, and the goal keeps the run when it is
// the best on this device. Acts only: a boss arena has no best time, and a
// ghost there would hide the warnings. See docs/CONTRACTS.md, "Ghost".

import { GameState } from '../core/game_state';
import { SceneRouter } from '../core/scene_router';
import { Settings } from '../core/settings';
import { Storage } from '../hub/storage';
import { LevelHooks, type LevelRoot } from '../levels/common/level_root';
import { GhostNode } from './ghost_node';
import { attemptTick, GhostRun, runStarted } from './ghost_run';
import { GhostStore } from './ghost_store';
import { layoutOf } from './layout';

/** The act being played ("zone:act"), or null in arenas, free scenes and playgrounds (the rule the hub uses). */
function currentAct(): string | null {
  const zone = SceneRouter.freeScene === '' ? SceneRouter.currentZone() : null;
  const { zoneId, act } = GameState;
  return zone && zone.id === zoneId && act >= 1 && act <= zone.acts.length ? `${zone.id}:${act}` : null;
}

let run: GhostRun | null = null;
let node: GhostNode | null = null;
let installed = false;

/** Whatever fails in here is the ghost's problem only. */
function quietly(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    if (run) run.closed = true;
    console.warn('[Ghost] off for this attempt', err);
  }
}

/** The attempt is over: the level being left may run for a tick or more, and must not record into the next one. */
function leaveAttempt(): void {
  if (run) run.closed = true;
  run = null;
  node = null;
}

function startAttempt(): void {
  leaveAttempt();
  if (!Storage.saving) GhostStore.makeRoom();
}

function enterLevel(root: LevelRoot): void {
  node = null;
  const act = currentAct();
  if (!act) return;
  if (!run) {
    run = new GhostRun(act, layoutOf(root));
    runStarted.emit({ act, rival: run.rivalTicks });
  }
  if (run.closed) return;
  // Read now, while the level is loading, rather than on its first tick.
  if (Settings.data.ghost) run.best();
  node = GhostNode.addTo(root, run);
}

function reachGoal(): void {
  if (run && run.act === currentAct()) run.goalTick = attemptTick();
}

/** Call once at boot, before the first level is built. */
export function installGhost(): void {
  if (installed) return;
  installed = true;
  Storage.spare = GhostStore.clear;
  GameState.levelStarted.connect(() => quietly(startAttempt));
  GameState.levelCompleted.connect(() => quietly(reachGoal));
  // Through its player the node holds the whole level and its pictures: menus must not keep them.
  SceneRouter.sceneChanged.connect(() => {
    if (!SceneRouter.inGameplay()) leaveAttempt();
  });
  Settings.changed.connect(() => quietly(() => node?.refresh()));
  LevelHooks.afterReady.push((root) => quietly(() => enterLevel(root)));
}
