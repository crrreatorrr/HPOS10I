// Real acts for the ghost tests: plays one with its recorded inputs
// (tests/levels/inputs) or with the QA bot, and measures how close the ghost
// it leaves comes to where Sproto really was.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Tuning } from '../../src/core/tuning';
import { decodeGhost, isBallLook, lookIndex, type GhostTrack } from '../../src/ghost/ghost_codec';
import { SAVE_KEYS, Storage } from '../../src/hub/storage';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { registerNewContent } from '../../src/levels/content';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerCoreTypes } from '../../src/levels/scenes';
import type { Player } from '../../src/player/player';
import { PlayerVisual } from '../../src/player/player_visual';
import { installPlayerVisuals } from '../../src/player/visuals_setup';
import { loadLevelData, zoneActs, type ActInfo } from '../../tools/qa/level_lint';
import { playAct, type BotResult } from '../../tools/qa/playtest_bot';
import { step } from '../helpers/world';
import { attemptTicks } from './ghost_world';

export function registerActs(): void {
  registerCoreTypes();
  registerObjects();
  registerEnemies();
  registerNewContent();
  installPlayerVisuals();
}

/** A run to play: recorded inputs by file name, or the bot's runner jumping every `runner` frames. */
export interface Course {
  zone: string;
  stage: number;
  inputs?: string;
  runner?: number;
  /** Sproto dies on this tick, and goes on from the last checkpoint. */
  dieAt?: number;
}

export const TEST_ZONE: Course = { zone: 'test_zone', stage: 1, inputs: 'test_zone_run' };
export const Z1_ACT1: Course = { zone: 'z1_retro_rush_hills', stage: 1, inputs: 'z1_act1_run' };
export const WITH_DEATH: Course = { zone: 'z1_retro_rush_hills', stage: 1, runner: 90, dieAt: 2000 };

export const actKey = (c: Course): string => `${SAVE_KEYS.ghost}${c.zone}:${c.stage}`;

export function actOf(c: Course): ActInfo {
  return zoneActs().find((a) => a.zone === c.zone && a.stage === c.stage)!;
}

/** Plays it from a fresh attempt, plus the tick after the goal. */
export async function playCourse(c: Course, onTick: (root: LevelRoot, player: Player) => void): Promise<BotResult> {
  const timeline: unknown = c.inputs && JSON.parse(readFileSync(join(__dirname, `../levels/inputs/${c.inputs}.json`), 'utf8'));
  const result = await playAct({
    data: loadLevelData(actOf(c).file), zone: c.zone, stage: c.stage, itemBoxes: false,
    ...(timeline ? { timeline } : { policy: 'runner' as const, jumpEvery: c.runner }),
    onTick: (frame, root, player) => {
      onTick(root, player);
      if (frame === c.dieAt) player.kill();
    },
  });
  step(1);
  return result;
}

export interface Fit {
  result: BotResult;
  text: string;
  track: GhostTrack;
  ticks: number;
  /** The farthest the ghost is from Sproto on any tick, px per axis, and the most its angle is off, degrees (balls aside). */
  px: number;
  degrees: number;
  /** Ticks on which it wears another pose or faces the other way. */
  wrongLook: number;
  /** Moves of more than 100 px in one tick: respawns. */
  respawns: number;
}

/** Plays a course on an empty store and compares the stored ghost with every tick of the run. */
export async function measure(c: Course): Promise<Fit> {
  const seen: { tick: number; x: number; y: number; angle: number; look: number; facing: number }[] = [];
  Storage.store.removeItem(actKey(c));
  const result = await playCourse(c, (_root, p) => {
    // The clock stands while he falls after a death: the ghost waits where that began.
    if (seen[seen.length - 1]?.tick === attemptTicks()) return;
    const look = p.getNodeOrNull<PlayerVisual>('Visual')!.wantedAnimation();
    const at = p.globalPosition;
    seen.push({ tick: attemptTicks(), x: at.x, y: at.y + p.getRadii().y - Tuning.physics.height_radius, angle: p.groundAngle, look: lookIndex(look), facing: p.facing });
  });
  const text = Storage.store.getItem(actKey(c));
  if (text === null) throw new Error(`no ghost kept (completed: ${result.completed})`);
  const track = decodeGhost(text, `${c.zone}:${c.stage}`, parseInt(text.split('|')[4]!, 16))!;
  const fit: Fit = { result, text, track, ticks: track.ticks, px: 0, degrees: 0, wrongLook: 0, respawns: 0 };
  seen.forEach((s, i) => {
    track.seek(s.tick);
    fit.px = Math.max(fit.px, Math.abs(track.x - s.x), Math.abs(track.y - s.y));
    // A ball is drawn upright, so its angle is not kept.
    const turn = isBallLook(s.look) ? 0 : Math.abs(((((track.angle - s.angle) % 360) + 540) % 360) - 180);
    fit.degrees = Math.max(fit.degrees, turn);
    if (track.look !== s.look || track.facing !== s.facing) fit.wrongLook++;
    const last = seen[i - 1];
    if (last && Math.hypot(s.x - last.x, s.y - last.y) > 100) fit.respawns++;
  });
  return fit;
}

export function fitLine(c: Course, f: Fit): string {
  const seconds = f.ticks / 60;
  return `${c.zone}:${c.stage} ${c.inputs ? 'recorded' : `runner ${c.runner}`}: ${seconds.toFixed(1)} s, ${f.track.count} points, ${f.text.length} characters (${(f.text.length / seconds).toFixed(1)} a second), off by at most ${f.px.toFixed(2)} px and ${f.degrees.toFixed(1)} degrees, wrong pose on ${f.wrongLook} ticks, ${f.respawns} respawns`;
}
