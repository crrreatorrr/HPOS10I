// Scrapjaw, the pet that follows Sproto: the Quarry Beast of Sproto Open World as a small
// placeholder, drawn in code until there is art for it.
//
// It only looks and walks. It has no body, area or group, reads no random numbers, plays no sound and
// writes to nothing but itself, so a run is the same with and without it. It goes where Sproto went:
// it keeps his last steps and walks them GAP px behind, up slopes, through loops and over jumps. A
// hop on the spot it waits out. It is drawn over the terrain but behind every object, enemy and
// Sproto, so it hides no danger. Anything that goes wrong in here switches it off for the level.

import type { LevelRoot } from '../levels/common/level_root';
import type { Player } from '../player/player';
import { lerpAngle } from '../player/player_visual';
import { terrainMask } from '../player/sensors';
import { Color } from '../runtime/color';
import { context2d, makeCanvas, type Gfx } from '../runtime/gfx';
import { degToRad } from '../runtime/math';
import { Node2D } from '../runtime/node';
import { Rect2, Vec2 } from '../runtime/vec2';
import { Items, PET_SCRAPJAW, SLOT_PET } from './items';

/** How far behind Sproto it walks, px. The faster he is, the longer the gap. */
export const GAP = 26;
/** Where it stops when it makes room: a little closer, so that it does not start again at once. */
const ASIDE = GAP - 3;
/** Closer than this it is hidden behind him. */
const HIDDEN = 18;
/** Sproto may hop this high on the spot before it comes after him. */
const HOP = 110;
/** A move of more px than this in one tick is a respawn, not running. */
const JUMP = 64;
/** Ticks he has to stand before it looks for a better place. */
const SETTLE = 12;
/** Steps kept: about four seconds. It is never that far behind. */
const STEPS = 256;
/** Share of the way it turns to the ground's angle each tick. */
const TURN_EASE = 0.4;

// --- The drawing ------------------------------------------------------------------

const W = 24;
const H = 21;
const INK: Readonly<Record<string, string>> = {
  o: '202239', k: '4a4352', K: '6d6475', d: '342e3f', f: 'ff8a2b', F: 'ffd35c', r: 'c93f3b', R: 'ea6a4f',
  m: '8d2a38', t: 'f8f5e9', y: 'ffd35c', w: 'fff6cf', g: '8b93a8', G: '5c6479', e: '3f8f86',
};
/** Black rock with glowing cracks, a teal patch and an exhaust pipe, and a red car bonnet for a head. */
const BODY = [
  '......oo................',
  '.....ogGo...............',
  '.....ogGo..o............',
  '......oGo.oKo...oooo....',
  '...oo.oGooKkkooorrrroo..',
  '..oKkooooKkkdorRRRRRRro.',
  '..oKkkkoKkkkdorRRooooRro',
  '.oKkkkkkkfkkdorRRoyywoRo',
  '.oKkkfkkkFfkdorrRoyyyoro',
  '.okkfFfkkkfkdomrrrooorro',
  '.oeeefkkkkkkdommrrrrrrro',
  '.oeeeekkfkkkdotmtomtomto',
  '.oeeeekfFfkkdootoototot.',
  '..oeekkkfkkkdo.ooooooooo',
  '..okkkkkkkkkdoottottoto.',
  '..odkkkkkkkkddorrrrrrro.',
  '...oddddddddddoommmmoo..',
];
const LEGS = [
  ['...okkdo..okkdookkdo....', '...okkdo..okkdo.okkdo...', '..oggGGo.oggGGooggGGo...', '..oooooo.oooooooooooo...'],
  ['..okkdo....okkdokkdo....', '.okkdo.....okkdo.okkdo..', 'oggGGo.....oggGGoggGGo..', 'oooooo.....ooooooooooo..'],
  ['....okkdo.okkdookkdo....', '....okkdookkdo.okkdo....', '....oggGGoggGGoggGGo....', '....oooooooooooooooo....'],
  ['..okkdo....okkdokkdo....', '.oggGo......oggGooggGo..', '.ooooo......oooooooooo..', ''],
] as const;
const STAND = 0;
const LEAP = 3;
/** The frames of a walk, one for every STRIDE px. */
const WALK = [1, STAND, 2, STAND];
const STRIDE = 6;

/** The four frames side by side, made once. Null without a canvas to draw on (node tests). */
let sheet: HTMLCanvasElement | null = null;
function frames(): HTMLCanvasElement | null {
  if (sheet) return sheet;
  sheet = makeCanvas(W * LEGS.length, H);
  if (!sheet) return null;
  const ctx = context2d(sheet);
  LEGS.forEach((legs, n) => {
    [...BODY, ...legs].forEach((row, y) => {
      for (let x = 0; x < Math.min(row.length, W); x++) {
        const ink = INK[row[x]!];
        if (!ink) continue;
        ctx.fillStyle = `#${ink}`;
        ctx.fillRect(n * W + x, y, 1, 1);
      }
    });
  });
  return sheet;
}
const REGIONS = LEGS.map((_, n) => new Rect2(n * W, 0, W, H));
/** Its feet are the node's own place. */
const CORNER = new Vec2(-W / 2, -H);
const STAND_IN = Color.hex('4a4352');
/** It can be turned any way in a loop. */
const CULL = new Rect2(-W, -W, 2 * W, 2 * W);

// --- Following --------------------------------------------------------------------

export class Scrapjaw extends Node2D {
  /** Sproto's last steps, by step number modulo STEPS: where his feet were, how the ground lay, and whether he was on it. */
  private readonly xs = new Float64Array(STEPS);
  private readonly ys = new Float64Array(STEPS);
  private readonly angles = new Float64Array(STEPS);
  private readonly onGround = new Uint8Array(STEPS);
  /** The newest step (-1: none yet), and the one it walks to now. */
  private last = -1;
  private next = 0;
  private x = 0;
  private y = 0;
  private angle = 0;
  private leaping = false;
  /** Ticks Sproto has stood where he is. */
  private standing = 0;
  /** It has looked for a better place since he stopped, and the one it found. */
  private settled = false;
  private place: { x: number; y: number } | null = null;
  private walked = 0;
  private frame = STAND;
  private broken = false;

  constructor(private readonly player: Player) {
    super('Scrapjaw');
    this.topLevel = true;
    this.visible = false;
    // After Sproto has moved, before the camera.
    this.processPriority = 90;
  }

  /** Adds it to a level that is ready: after the terrain, before the objects and enemies. */
  static addTo(root: LevelRoot): Scrapjaw | null {
    const player = root.player;
    if (!player) return null;
    const next = root.children.findIndex((c) => c.name === 'Objects' || c.name === 'Enemies' || c === player);
    return root.addChild(new Scrapjaw(player), next);
  }

  cullRect(): Rect2 {
    return CULL;
  }

  override physicsProcess(): void {
    this.quietly(() => this.tick());
  }

  /** It was put on or taken off: shows or hides it now, even while the game is paused. */
  refresh(): void {
    this.quietly(() => {
      if (this.wanted() && this.last < 0) this.appear();
    });
  }

  private quietly(fn: () => void): void {
    if (this.broken) return;
    try {
      fn();
    } catch (err) {
      this.broken = true;
      this.visible = false;
      console.warn('[Items] no pet in this level', err);
    }
  }

  private wanted(): boolean {
    if (Items.shows(SLOT_PET, PET_SCRAPJAW)) return true;
    this.visible = false;
    this.last = -1;
    return false;
  }

  private tick(): void {
    if (!this.wanted()) return;
    const p = this.player;
    // He falls out of the picture: it stays where that began.
    if (p.isDead()) return;
    if (this.last < 0) {
      this.appear();
      return;
    }
    const at = this.last % STEPS;
    const fromX = this.xs[at]!;
    const fromY = this.ys[at]!;
    this.remember();
    const now = this.last % STEPS;
    const movedX = this.xs[now]! - fromX;
    const movedY = this.ys[now]! - fromY;
    if (Math.hypot(movedX, movedY) > JUMP || this.last - this.next >= STEPS) {
      this.appear();
      return;
    }
    const stands = p.grounded && p.groundSpeed === 0;
    this.standing = stands ? this.standing + 1 : 0;
    if (!stands) {
      this.settled = false;
      this.place = null;
    }
    // He stood already, so the ground carries him, and it with him.
    else if (this.standing > 1 && !this.leaping && Math.abs(this.xs[now]! - this.x) < 2 * GAP) this.shift(movedX, movedY);
    const wasX = this.x;
    const wasY = this.y;
    if (this.standing >= SETTLE && !this.settled && this.frame === STAND) {
      this.settled = true;
      this.place = this.betterPlace();
    }
    if (this.place) this.walkTo(this.place);
    else this.follow(now);
    this.pose(this.x - wasX, this.y - wasY);
  }

  /** Next to him at once: at the start, after a respawn, and when it has just been put on. */
  private appear(): void {
    this.last = -1;
    this.remember();
    this.next = this.last;
    this.standing = 0;
    this.settled = false;
    this.place = null;
    const p = this.player;
    const x = this.xs[0]!;
    const y = this.ys[0]!;
    const behind = p.grounded ? this.floorAt(x - p.facing * ASIDE, y) : null;
    this.x = behind === null ? x : x - p.facing * ASIDE;
    this.y = behind ?? y;
    this.angle = this.angles[0]!;
    this.leaping = !p.grounded;
    this.frame = this.leaping ? LEAP : STAND;
    this.scale = new Vec2(p.facing, 1);
    this.rotation = -degToRad(this.angle);
    this.position = new Vec2(this.x, this.y);
    this.visible = true;
    this.resetPhysicsInterpolation();
  }

  private remember(): void {
    const p = this.player;
    const i = ++this.last % STEPS;
    const pos = p.globalPosition;
    const angle = p.grounded ? p.groundAngle : 0;
    const reach = p.getRadii().y;
    this.xs[i] = pos.x + Math.sin(degToRad(angle)) * reach;
    this.ys[i] = pos.y + Math.cos(degToRad(angle)) * reach;
    this.angles[i] = angle;
    this.onGround[i] = p.grounded ? 1 : 0;
  }

  private shift(x: number, y: number): void {
    this.x += x;
    this.y += y;
    if (this.place) this.place = { x: this.place.x + x, y: this.place.y + y };
  }

  /** Walks his steps until it is GAP px behind. In the air it never stops: it comes down where he did. */
  private follow(now: number): void {
    const dx = Math.abs(this.xs[now]! - this.x);
    const dy = Math.abs(this.ys[now]! - this.y);
    const his = this.onGround[now] === 1;
    if (!this.leaping) {
      // Close by on the same ground: straight to him, not first along the way he went back and forth.
      if (his && dx <= 1.5 * GAP && dy <= dx + 8) this.next = this.last;
      else if (!his && dx <= GAP && dy <= HOP) return;
    }
    const left = this.wayLeft();
    const excess = left - GAP;
    let budget = excess <= 0 ? 0 : Math.max(excess / 4, Math.min(excess, 1));
    if (this.leaping && his) budget = Math.max(budget, 4);
    while (budget > 0 || (this.leaping && his)) {
      const i = this.next % STEPS;
      const stepX = this.xs[i]! - this.x;
      const stepY = this.ys[i]! - this.y;
      const step = Math.hypot(stepX, stepY);
      this.leaping = this.onGround[i] === 0;
      this.angle = this.angles[i]!;
      if (step > budget) {
        this.x += (stepX * budget) / step;
        this.y += (stepY * budget) / step;
        this.walked += budget;
        return;
      }
      this.x = this.xs[i]!;
      this.y = this.ys[i]!;
      this.walked += step;
      budget -= step;
      if (this.next === this.last) return;
      this.next++;
    }
  }

  /** The way to Sproto along his steps. */
  private wayLeft(): number {
    let x = this.x;
    let y = this.y;
    let sum = 0;
    for (let n = this.next; n <= this.last; n++) {
      const i = n % STEPS;
      sum += Math.hypot(this.xs[i]! - x, this.ys[i]! - y);
      x = this.xs[i]!;
      y = this.ys[i]!;
    }
    return sum;
  }

  /** He has come to rest: where it can stand on the floor and be seen. Null: it stays. */
  private betterPlace(): { x: number; y: number } | null {
    const now = this.last % STEPS;
    const x = this.xs[now]!;
    const y = this.ys[now]!;
    const back = -this.player.facing * ASIDE;
    const hidden = Math.abs(this.x - x) < HIDDEN && Math.abs(this.y - y) < H;
    for (const [tryX, nearY] of [...(hidden ? [] : [[this.x, this.y] as const]), [x + back, y] as const, [x - back, y] as const]) {
      const floor = this.floorAt(tryX, nearY);
      if (floor !== null) return { x: tryX, y: floor };
    }
    return null;
  }

  /** The top of the floor within 12 px of `y`, or null: a wall, or nothing to stand on. Only asks. */
  private floorAt(x: number, y: number): number | null {
    const mask = terrainMask(this.player.collisionPath, true);
    const solid = (dy: number): boolean => this.tree.physics.intersectPoint(new Vec2(x, y + dy), mask, 1).length > 0;
    let floor = -12;
    while (floor <= 12 && !solid(floor)) floor++;
    if (floor === -12 || floor > 12) return null;
    // It is somewhere in the last pixel.
    for (let part = 0.5; part > 0.05; part /= 2) if (solid(floor - part)) floor -= part;
    return y + floor;
  }

  private walkTo(to: { x: number; y: number }): void {
    const dx = to.x - this.x;
    const dy = to.y - this.y;
    const step = Math.hypot(dx, dy);
    const share = step <= 1 ? 1 : 1 / step;
    this.x += dx * share;
    this.y += dy * share;
    this.walked += Math.min(step, 1);
    this.next = this.last;
  }

  private pose(dx: number, dy: number): void {
    const turn = degToRad(this.angle);
    // Along the ground as it lies, so it runs head first through a loop as well.
    const ahead = dx * Math.cos(turn) - dy * Math.sin(turn);
    const toHim = this.xs[this.last % STEPS]! - this.x;
    if (Math.abs(ahead) > 0.3) this.face(Math.sign(ahead));
    else if (Math.abs(toHim) > 4 && this.player.grounded && Math.abs(turn) < 0.8) this.face(Math.sign(toHim));
    this.rotation = lerpAngle(this.rotation, -turn, TURN_EASE);
    const moves = Math.hypot(dx, dy) > 0.05;
    this.frame = this.leaping ? LEAP : moves ? WALK[Math.floor(this.walked / STRIDE) % WALK.length]! : STAND;
    this.position = new Vec2(this.x, this.y);
  }

  private face(way: number): void {
    if (way !== this.scale.x) this.scale = new Vec2(way, 1);
  }

  override draw(g: Gfx): void {
    this.quietly(() => {
      const tex = frames();
      if (tex) g.texture(tex, CORNER, { region: REGIONS[this.frame] });
      else g.rect(CORNER.x, CORNER.y, W, H, STAND_IN);
    });
  }
}
