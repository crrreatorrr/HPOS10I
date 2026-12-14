// Base for every standard enemy (docs/LEVELS.md roster). The enemy node is
// its own hurtbox: an area on layer 6 (enemies) with mask 5 (player). On
// contact with a live player:
//   - player.isAttacking() and not isHarmful(player) (spikes out, a shield in
//     the way), or any touch with the invincibility power-up, and the enemy is
//     open to it: the enemy is hit; by default destroyed: +100 score,
//     enemy_pop, player.bounceOff() and a pop;
//   - otherwise player.hurt(globalPosition) (ignored while invincible).
// Contact is re-checked every tick while touching. Several enemies destroyed
// in one tick each score, but the player only bounces once.
//
// Difficulty: never hard-code a speed, interval or telegraph. Use
// moveSpeed(pxPerFrame), intervalFrames(frames) and telegraphFrames(seconds):
// they apply the multipliers at this enemy's local difficulty.
//
// Writing a behaviour: extend this class, set `tier`, move in
// enemyPhysics(), draw in draw(), and override as needed: isOpenTo(player),
// isHarmful(player), onHit(player), pop(). Helpers: gravityStep(),
// floorBelow(), wallAhead(), nearestPlayer(). The origin is the enemy's feet.
// An enemy that falls past the level's Bounds (no floor below) is freed
// quietly by gravityStep(), with no score.

import { Audio } from '../../core/audio';
import { soundAt } from '../common/sound_at';
import { Difficulty } from '../../core/difficulty';
import { GameState } from '../../core/game_state';
import { Layers } from '../../core/layers';
import type { Player } from '../../player/player';
import { Signal } from '../../runtime/signal';
import { tree, VIEW_H, VIEW_W } from '../../runtime/tree';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { LevelDifficulty } from '../common/level_difficulty';
import { LevelFx } from '../common/level_fx';
import { PlayerArea } from '../common/player_area';
import type { Configurable, Props } from '../common/props';

export const TERRAIN_MASK = Layers.TERRAIN_SOLID | Layers.TERRAIN_PATH_A | Layers.TERRAIN_TOP_ONLY;
export const WALL_MASK = Layers.TERRAIN_SOLID | Layers.TERRAIN_PATH_A;

export class Enemy extends PlayerArea implements Configurable {
  /** The score of a single pop (chains pay more: GameState.chainScore()). */
  static readonly SCORE = 100;
  static readonly GRAVITY = 0.21875;
  static readonly MAX_FALL = 16.0;
  static readonly BOUNCE_META = 'enemy_bounce_frame';
  /** How far below the level's Bounds a falling enemy is freed. */
  static readonly FALL_MARGIN = 64;
  /** Without a level (or Bounds): freed below this y anyway. */
  static readonly FALL_LIMIT_Y = 100_000;

  readonly destroyed = new Signal();
  /** Emitted with every attack telegraph (the sound plays at the same time). */
  readonly telegraphed = new Signal();

  /** Roster tier, 1-4 (docs/LEVELS.md). The level lint reads it. */
  tier = 1;
  alive = true;
  /** The id playTelegraph() sounds (docs/audio/SOUND_MAP.md); the generic warning by default. */
  telegraphSound = 'sfx_enemy_telegraph';
  /** Vertical speed while airborne, px/frame (gravityStep()). */
  fallSpeed = 0;
  grounded = false;
  private localD = NaN;

  constructor(name?: string) {
    super(name);
    this.collisionLayer = Layers.ENEMIES;
    this.monitorable = true;
    this.addToGroup('enemies');
  }

  /** Subclasses call super.applyProps(p) and then read their own exports. */
  applyProps(p: Props): void {
    this.tier = p.int('tier', this.tier);
  }

  override physicsProcess(delta: number): void {
    if (!this.alive) return;
    this.enemyPhysics(delta);
    for (const player of this.playersInside()) {
      this.touch(player);
      if (!this.alive) return;
    }
  }

  /** Movement and behaviour, overridden by each enemy. */
  enemyPhysics(_delta: number): void {}

  // --- Contact ------------------------------------------------------------------

  touch(player: Player): void {
    if (!this.alive || !player || player.state === 'dead') return;
    // Invincibility (the power-up) destroys on touch, spikes and all (docs/DESIGN.md).
    if (player.isAttacking() && (player.moves.invincible() || !this.isHarmful(player))) {
      if (this.isOpenTo(player)) this.onHit(player);
      else {
        this.bounce(player);
        Audio.play('sfx_enemy_clang', soundAt(this.globalPosition));
      }
    } else {
      player.hurt(this.globalPosition);
    }
  }

  /** False when this enemy can't be hurt by `player` right now (a shield in the way). */
  isOpenTo(_player: Player): boolean {
    return true;
  }

  /** True when touching hurts even an attacking player (spikes out). */
  isHarmful(player: Player): boolean {
    void player;
    return false;
  }

  /** An accepted hit. Default: destroyed. */
  onHit(player: Player): void {
    this.destroy(player);
  }

  /** Destroys the enemy; `by` (optional) bounces off it. */
  destroy(by: Player | null = null): void {
    if (!this.alive) return;
    this.alive = false;
    // An air chain pays more for each enemy popped before Sproto touches the
    // ground again; a pop from the ground (a roll) starts from 100 every time.
    if (by?.grounded) GameState.resetChain();
    GameState.addScore(by ? GameState.chainScore() : Enemy.SCORE);
    // Pops rise 4% per air-chain step (chain is 1 for the first pop).
    Audio.play('sfx_enemy_pop', soundAt(this.globalPosition, { rate: by ? Enemy.popRate(GameState.chain) : 1 }));
    if (by) this.bounce(by);
    this.pop();
    this.monitoring = false;
    this.monitorable = false;
    this.destroyed.emit();
    this.hide();
    this.queueFree();
  }

  /** The defeat burst (subclasses draw their own pieces). */
  pop(): void {}

  /** player.bounceOff(), at most once per tick however many enemies he hits. */
  bounce(player: Player): void {
    const frame = tree.physicsFrames;
    if (player.getMeta<number>(Enemy.BOUNCE_META, -1) !== frame) {
      player.setMeta(Enemy.BOUNCE_META, frame);
      player.bounceOff(this.globalPosition.y);
    }
  }

  // --- Difficulty ---------------------------------------------------------------

  localDifficulty(): number {
    if (Number.isNaN(this.localD)) this.localD = LevelDifficulty.at(this);
    return this.localD;
  }

  moveSpeed(basePxPerFrame: number): number {
    return basePxPerFrame * Difficulty.speedMult(this.localDifficulty());
  }

  intervalFrames(baseFrames: number): number {
    return LevelDifficulty.intervalFrames(baseFrames, this.localDifficulty());
  }

  telegraphFrames(baseSeconds: number): number {
    return LevelDifficulty.telegraphFrames(baseSeconds, this.localDifficulty());
  }

  playTelegraph(): void {
    this.telegraphed.emit();
    LevelFx.playTelegraph(this.globalPosition, this.telegraphSound);
  }

  /** The pop's rate for air-chain step `chain` (1 = first): +4% a step, capped at +40%. */
  static popRate(chain: number): number {
    return 1 + 0.04 * Math.min(Math.max(chain - 1, 0), 10);
  }

  /** True when `at` (default: this enemy) is inside the view grown by `margin`. No camera: always. */
  onScreen(margin = 0, at: Vec2 | null = null): boolean {
    const cam = tree.camera;
    if (!cam || !cam.isInsideTree()) return true;
    const tl = cam.viewTopLeft(1);
    return new Rect2(tl.x, tl.y, VIEW_W, VIEW_H).grow(margin).hasPoint(at ?? this.globalPosition);
  }

  levelRoot(): ReturnType<typeof LevelDifficulty.levelRoot> {
    return LevelDifficulty.levelRoot(this);
  }

  // --- Movement and terrain -----------------------------------------------------

  /** Falls under gravity until it lands on a floor (sets `grounded`). */
  gravityStep(): void {
    this.fallSpeed = Math.min(this.fallSpeed + Enemy.GRAVITY, Enemy.MAX_FALL);
    if (this.fallSpeed > 0) {
      const floorY = this.floorBelow(0, 2, this.fallSpeed + 2);
      if (floorY !== Infinity && floorY <= this.globalPosition.y + this.fallSpeed + 0.01) {
        this.globalPosition = this.globalPosition.withY(floorY);
        this.fallSpeed = 0;
        this.grounded = true;
        return;
      }
    }
    this.globalPosition = this.globalPosition.withY(this.globalPosition.y + this.fallSpeed);
    this.grounded = false;
    if (this.globalPosition.y > this.fallLimit()) this.removeFallen();
  }

  /** Below this y an airborne enemy has left the level: the level's Bounds bottom plus a margin. */
  private fallLimit(): number {
    const root = this.levelRoot() as { getBounds?: () => Rect2 } | null;
    const bottom = root?.getBounds ? root.getBounds().bottom : Infinity;
    return Math.min(bottom, Enemy.FALL_LIMIT_Y) + Enemy.FALL_MARGIN;
  }

  /** Fell out of the level (no floor below): freed quietly, no score and no defeat. */
  private removeFallen(): void {
    if (!this.alive) return;
    this.alive = false;
    this.monitoring = false;
    this.monitorable = false;
    this.hide();
    this.queueFree();
  }

  /** The floor y under local x offset (searching `up` px above to `down` below the feet), or Infinity. */
  floorBelow(xOffset = 0, up = 8, down = 16): number {
    const from = this.globalPosition.add(new Vec2(xOffset, -up));
    const hit = this.ray(from, from.add(new Vec2(0, up + down)));
    return hit ? hit.position.y : Infinity;
  }

  /** True when there is a wall within `reach` px in direction dir (-1/1), `height` px above the feet. */
  wallAhead(dir: number, reach: number, height = 8): boolean {
    const from = this.globalPosition.add(new Vec2(0, -height));
    return this.ray(from, from.add(new Vec2(dir * reach, 0)), WALL_MASK) !== null;
  }

  /** The closest live player within `reach` px, or null. */
  nearestPlayer(reach = Infinity): Player | null {
    let best: Player | null = null;
    let bestD = reach;
    for (const p of tree.getNodesInGroup<Player>('player')) {
      if (p.state === 'dead') continue;
      const d = this.globalPosition.distanceTo(p.globalPosition);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  ray(from: Vec2, to: Vec2, mask: number = TERRAIN_MASK): { position: Vec2; normal: Vec2 } | null {
    return tree.physics.intersectRay(from, to, mask);
  }
}
