// A checkpoint post. The node origin is where Sproto respawns: his centre,
// 19 px above the floor (the post's base reaches down to the floor; LevelRoot
// also lifts a respawn point that is too low onto the floor). The first touch
// by a live player calls GameState.setCheckpoint(globalPosition) once, plays
// `checkpoint` and lights the lamp. A checkpoint to the left of the current
// respawn point never moves it back. A tall trigger catches runs at 16
// px/frame, jumps over the post and an upper route passing above it, but not
// one on the far side of solid ground (an earlier leg of a folded act). Layer
// 7 (objects), mask 5 (player).

import { drawPropSprite, PropSprite } from './prop_sprite';
import { Audio } from '../../core/audio';
import { GameState } from '../../core/game_state';
import { Layers } from '../../core/layers';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { rectShape } from '../../runtime/physics';
import { tree } from '../../runtime/tree';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { PlayerArea } from '../common/player_area';

const FEET = 19.0;
const POST_HEIGHT = 40.0;
const TRIGGER = new Vec2(32.0, 320.0);
/** Above this height over the floor, only a player with no solid ground between him and the post lights it. */
const NEAR = 160.0;
const GROUND_MASK = Layers.TERRAIN_SOLID | Layers.TERRAIN_PATH_A | Layers.TERRAIN_PATH_B;

const OUTLINE = new Color(0.12, 0.1, 0.18);
const POST = new Color(0.3, 0.36, 0.62);
const POST_LIGHT = new Color(0.46, 0.54, 0.84);
const LAMP_OFF = new Color(0.42, 0.48, 0.66);
const LAMP_ON = new Color(1.0, 0.82, 0.2);
const LAMP_GLOW = new Color(1.0, 0.95, 0.65);
const CULL = new Rect2(-8, FEET - POST_HEIGHT - 6, 16, POST_HEIGHT + 8);

export class Checkpoint extends PlayerArea {
  static readonly FEET = FEET;
  static readonly POST_HEIGHT = POST_HEIGHT;
  static readonly TRIGGER = TRIGGER;

  private active = false;
  private litFrames = 0;

  constructor(name = 'Checkpoint') {
    super(name);
    this.collisionLayer = PlayerArea.LAYER_OBJECTS;
    this.monitorable = false;
    this.addShape(rectShape(TRIGGER, new Vec2(0, FEET - TRIGGER.y / 2)));
  }

  override ready(): void {
    this.collisionLayer = PlayerArea.LAYER_OBJECTS;
    this.monitorable = false;
    // Already passed (respawned here or further on): show it lit.
    const current = GameState.checkpointPosition;
    if (current && current.x >= this.globalPosition.x - 1.0) {
      this.active = true;
      this.litFrames = 1000;
    }
  }

  isActive(): boolean {
    return this.active;
  }

  override physicsProcess(): void {
    if (this.active) {
      this.litFrames += 1;
      return;
    }
    for (const player of this.playersInside()) {
      if (player.state !== 'dead' && this.inReach(player.globalPosition)) {
        this.activate();
        return;
      }
    }
  }

  /** A player this far up the trigger may light the post: close to it, or in the open air above it. */
  private inReach(at: Vec2): boolean {
    const post = this.globalPosition;
    if (at.y >= post.y - NEAR) return true;
    return !tree.physics.intersectRay(at, new Vec2(at.x, post.y), GROUND_MASK);
  }

  activate(): void {
    if (this.active) return;
    this.active = true;
    this.litFrames = 0;
    const current = GameState.checkpointPosition;
    if (current && current.x > this.globalPosition.x + 1.0) return; // an earlier post: keep the later respawn point
    GameState.setCheckpoint(this.globalPosition);
    Audio.play('stg_checkpoint');
  }

  cullRect(): Rect2 {
    return CULL;
  }

  override draw(g: Gfx): void {
    const base = FEET;
    const top = FEET - POST_HEIGHT;
    const glow = this.active && this.litFrames < 40;
    if (drawPropSprite(g, this.active ? PropSprite.checkpoint : PropSprite.inactiveCheckpoint, new Vec2(0, base - 20))) {
      if (glow) drawPropSprite(g, PropSprite.sparkle, new Vec2(0, top + 4), Vec2.ONE, 0.45 + 0.45 * Math.abs(Math.sin(this.litFrames * 0.32)));
      return;
    }
    g.rect(-6, base - 3, 12, 3, OUTLINE);
    g.rect(-2.5, top + 6, 5, POST_HEIGHT - 8, OUTLINE);
    g.rect(-1.5, top + 6, 3, POST_HEIGHT - 8, POST);
    g.rect(-1.5, top + 6, 1, POST_HEIGHT - 8, POST_LIGHT);
    const lamp = new Vec2(0, top + 2.0);
    if (this.active) {
      // The lit lamp spins for a moment, then glows.
      const squash = this.litFrames < 40 ? Math.abs(Math.cos(this.litFrames * 0.35)) : 1.0;
      g.circle(lamp, 6.5, OUTLINE);
      g.setTransform(lamp, 0, new Vec2(Math.max(squash, 0.25), 1.0));
      g.circle(Vec2.ZERO, 5.0, LAMP_ON);
      g.circle(new Vec2(-1.5, -1.5), 2.0, LAMP_GLOW);
      g.resetTransform();
    } else {
      g.circle(lamp, 6.5, OUTLINE);
      g.circle(lamp, 5.0, LAMP_OFF);
      g.circle(lamp.add(new Vec2(-1.5, -1.5)), 1.5, POST_LIGHT);
    }
  }
}
