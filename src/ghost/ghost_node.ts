// The ghost in a level: records Sproto at the end of every tick and shows the
// run he races where it was at the same tick of the attempt clock.
//
// It only looks. It has no body, area or group, reads no random numbers, plays
// no sound and writes to nothing but itself and its run. It goes by the clock
// alone, so a pause, slow motion or hit-stop holds or slows it like the rest,
// and while the clock stands (a death, the goal) it stands too. Anything that
// goes wrong in here switches it off until the next attempt.
//
// It is Sproto's own sheet with a pale lavender wash, drawn over the terrain but
// behind every object, enemy and Sproto himself, and it fades away where it
// would be on top of him.

import { Settings } from '../core/settings';
import { Tuning } from '../core/tuning';
import type { LevelRoot } from '../levels/common/level_root';
import type { Player } from '../player/player';
import { CELL_FEET_OFFSET, lerpAngle, PlayerVisual, SheetFrames, SPROTO_SHEET } from '../player/player_visual';
import { Color } from '../runtime/color';
import { context2d, makeCanvas, type Gfx, type Texture } from '../runtime/gfx';
import { degToRad } from '../runtime/math';
import { Node2D } from '../runtime/node';
import { PHYSICS_FPS } from '../runtime/tree';
import { Rect2, Vec2 } from '../runtime/vec2';
import { isBallLook, lookIndex, LOOKS } from './ghost_codec';
import { attemptTick, type GhostRun } from './ghost_run';

/** How solid the ghost is, at most. */
export const GHOST_ALPHA = 0.45;
/** Closer to Sproto than NEAR px it is gone, from FAR px on it is all there. */
export const NEAR = 16;
export const FAR = 52;
/** Fade steps; it moves FADE_SPEED of them a tick, and one a tick when the run is over. */
const FADE_STEPS = 24;
const FADE_SPEED = 2;
/** A move of more px than this in one tick is a respawn, not running: drawn there at once. */
const JUMP = 48;
/** Share of the way the drawn body turns to the ground's angle each tick (PlayerVisual's easing). */
const TURN_EASE = 0.4;

const COLOR = new Color(0.86, 0.78, 1.0);
/** How much of the sheet's own colours the wash covers: more, and his dark outline is lost against the hills. */
const WASH = 0.35;
const SHADES: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) => new Color(1, 1, 1, (GHOST_ALPHA * i) / FADE_STEPS));
/** The ground turns him half a turn or more a second in a loop; he is about 40 px tall, whatever the angle. */
const CULL = new Rect2(-48, -48, 96, 96);

let sheet: SheetFrames | null = null;
let washed: { from: Texture; to: Texture } | null = null;

/** Sproto's own sheet, whatever skin he wears now. */
function sprotoSheet(): SheetFrames | null {
  sheet ??= SheetFrames.load(SPROTO_SHEET, []);
  return sheet;
}

/** The sheet in the ghost's colour, made once; null until its image has loaded. */
function ghostTexture(frames: SheetFrames): Texture | null {
  const img = frames.image();
  if (!img) return null;
  if (washed?.from === img) return washed.to;
  const canvas = makeCanvas(img.width, img.height);
  if (!canvas) return img;
  const ctx = context2d(canvas);
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = COLOR.withAlpha(WASH).css();
  ctx.fillRect(0, 0, img.width, img.height);
  washed = { from: img, to: canvas };
  return canvas;
}

export class GhostNode extends Node2D {
  private readonly player: Player;
  private visual: PlayerVisual | null = null;
  /** The attempt tick on show (-1: none yet). */
  private shownTick = -1;
  private fade = 0;
  private look = -1;
  /** Ticks in this look, and the frame of the cycles that step by speed. */
  private lookTicks = 0;
  private cycle = 0;
  private cycleWait = 0;
  private frame = 0;
  private cell: { look: number; frame: number; region: Rect2 | null } = { look: -1, frame: -1, region: null };
  private readonly atEndOfTick = (): void => {
    if (!this.isInsideTree()) return;
    this.quietly(() => this.record());
  };

  constructor(
    private readonly run: GhostRun,
    player: Player,
  ) {
    super('Ghost');
    this.player = player;
    this.topLevel = true;
    this.visible = false;
    // After Sproto has moved, before the camera.
    this.processPriority = 90;
  }

  /** Adds a ghost to a level that is ready: after its terrain, before its objects and enemies. */
  static addTo(root: LevelRoot, run: GhostRun): GhostNode | null {
    const player = root.player;
    if (!player) return null;
    const ghost = new GhostNode(run, player);
    const next = root.children.findIndex((c) => c.name === 'Objects' || c.name === 'Enemies' || c === player);
    return root.addChild(ghost, next);
  }

  override ready(): void {
    this.visual = this.player.getNodeOrNull<PlayerVisual>('Visual');
  }

  cullRect(): Rect2 {
    return CULL;
  }

  /** How much of the ghost shows, 0..1 (tests). */
  presence(): number {
    return this.visible ? this.fade / FADE_STEPS : 0;
  }

  override physicsProcess(): void {
    if (this.run.closed) {
      this.visible = false;
      return;
    }
    this.quietly(() => {
      // Moving platforms carry him once more after the tick, so he is recorded at its very end.
      if (this.run.recording) this.tree.callDeferred(this.atEndOfTick);
      this.play(false);
    });
  }

  /** The GHOST option changed: shows or hides it now, even while the game is paused. */
  refresh(): void {
    this.quietly(() => {
      if (!this.run.closed) this.play(true);
    });
  }

  private quietly(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.run.closed = true;
      this.visible = false;
      console.warn('[Ghost] off for this attempt', err);
    }
  }

  // --- Recording ------------------------------------------------------------------

  private record(): void {
    const { run, player } = this;
    if (!run.recording) return;
    const at = player.globalPosition;
    // Standing or curled up his feet are in one place: a ball's centre is lower, so count from the feet.
    const y = at.y + player.getRadii().y - Tuning.physics.height_radius;
    const look = lookIndex(this.visual?.wantedAnimation() ?? player.state);
    run.writer.add(attemptTick(), at.x, y, player.groundAngle, look, player.facing);
    if (run.goalTick > 0) run.save();
  }

  // --- Showing --------------------------------------------------------------------

  private play(now: boolean): void {
    const track = Settings.data.ghost ? this.run.best() : null;
    if (!track) {
      this.visible = false;
      this.fade = 0;
      return;
    }
    const tick = attemptTick();
    const wasHidden = !this.visible;
    if (tick !== this.shownTick) {
      const last = this.position;
      track.seek(tick);
      const at = new Vec2(track.x, track.y);
      const moved = at.distanceTo(last);
      const jumped = this.shownTick < 0 || moved > JUMP;
      this.position = at;
      if (jumped) this.resetPhysicsInterpolation();
      this.pose(track.look, track.facing, track.angle, tick < track.ticks, jumped ? 0 : moved, jumped);
      this.shownTick = tick;
    }
    // It ends where that run reached the goal, and when this one does.
    const over = tick >= track.ticks || this.run.goalTick > 0;
    const target = over ? 0 : this.room();
    const speed = now ? FADE_STEPS : over ? 1 : FADE_SPEED;
    this.fade += Math.min(Math.max(target - this.fade, -speed), speed);
    this.visible = this.fade > 0;
    this.modulate = SHADES[this.fade]!;
    if (wasHidden || now) this.resetPhysicsInterpolation();
  }

  /** The fade step its distance to Sproto allows. */
  private room(): number {
    const d = this.position.distanceTo(this.player.globalPosition);
    return Math.round(Math.min(Math.max((d - NEAR) / (FAR - NEAR), 0), 1) * FADE_STEPS);
  }

  private pose(look: number, facing: number, angle: number, moving: boolean, speed: number, jumped: boolean): void {
    if (facing !== this.scale.x) this.scale = new Vec2(facing, 1);
    const turn = isBallLook(look) ? 0 : -degToRad(angle);
    this.rotation = jumped || isBallLook(look) ? turn : lerpAngle(this.rotation, turn, TURN_EASE);
    if (look !== this.look) {
      this.look = look;
      this.lookTicks = 0;
    } else if (moving) {
      this.lookTicks += 1;
    }
    if (moving) this.stepFrame(speed);
  }

  /** The frame Sproto would be on: cycles step by his speed, the rest at the sheet's rate. */
  private stepFrame(speed: number): void {
    const name = LOOKS[this.look]!;
    const wait = name === 'peelout' ? 2 : PlayerVisual.frameTicks(name === 'walk' ? 'run' : name, speed);
    if (wait > 0) {
      if (this.cycleWait > 1) this.cycleWait -= 1;
      else {
        this.cycle += 1;
        this.cycleWait = wait;
      }
      this.frame = this.cycle;
      return;
    }
    const anim = sprotoSheet()?.anim(name);
    const step = Math.floor((this.lookTicks * (anim?.fps ?? 0)) / PHYSICS_FPS);
    this.frame = anim && !anim.loop ? Math.min(step, anim.frames - 1) : step;
  }

  override draw(g: Gfx): void {
    this.quietly(() => this.paint(g));
  }

  private paint(g: Gfx): void {
    const all = sprotoSheet();
    const tex = all && ghostTexture(all);
    const c = this.cell;
    if (all && tex && (c.look !== this.look || c.frame !== this.frame)) {
      c.look = this.look;
      c.frame = this.frame;
      c.region = all.region(LOOKS[this.look]!, this.frame);
    }
    // Sproto's cell: its feet line is CELL_FEET_OFFSET below its middle.
    const feet = Tuning.physics.height_radius;
    if (all && tex && c.region) {
      g.texture(tex, new Vec2(-all.cell.x / 2, feet - CELL_FEET_OFFSET - all.cell.y / 2), { region: c.region });
    } else if (isBallLook(this.look)) {
      g.circle(new Vec2(0, feet - 13), 13, COLOR);
    } else {
      g.circle(new Vec2(1, feet - 23), 8.5, COLOR);
      g.circle(new Vec2(0, feet - 9), 5.5, COLOR);
    }
  }
}
