// A recorded run as bytes, and the bytes as a string for storage.
//
// The recorder sees where Sproto is on every tick of the attempt clock, but
// keeps only the points a straight line between them needs to stay within
// POSITION_TOLERANCE of every tick (and TURN_TOLERANCE of every angle). So a
// long flat run is a few points, a loop or a spring gets as many as it takes,
// and a corner, a new pose or a respawn is a point on its exact tick: nothing
// is smeared. It is done as the run goes (GhostWriter.add, a few comparisons
// a tick), so clearing an act has nothing left to work out.
//
// A point is: a number holding the ticks since the last point and three flags;
// then, when flagged, the new look and the turn; then how far the position is
// from where the last stretch was heading (falling included), in one byte
// when both numbers are small. The string is
//   HPOSGHOST|version|act|ticks|layout|base64 points|checksum
//
// Reading trusts nothing: lengths are checked before anything is decoded, every
// loop is bounded by them, and any surprise gives null.

/** First field of every ghost this game ever wrote. */
export const GHOST_MAGIC = 'HPOSGHOST';
export const GHOST_VERSION = 1;
/** Ten minutes, the length of the act clock. A longer attempt (it can be, with deaths) leaves no ghost. */
export const MAX_TICKS = 36000;
/** Bytes of points in one run: ten minutes of steady play. */
export const MAX_BYTES = 14000;
/** Longest string decoded: the points in base64 and the other fields. */
export const MAX_TEXT = Math.ceil(MAX_BYTES / 3) * 4 + 120;

/** How far (px, each way) the ghost may be from where the run really was. */
export const POSITION_TOLERANCE = 1.5;
/** One turn step in degrees, and how many steps the angle may be off. */
export const TURN_STEP = 360 / 64;
const TURN_TOLERANCE = 2;
/** Longest stretch between two points. */
const MAX_SPAN = 255;
/** Coordinates (px) past this are no level's; inside it every number fits the reader's four bytes. */
const FAR = 1 << 17;
/** Classic gravity (px per tick per tick): only a guess that keeps the numbers of a fall small. */
const FALL = 0.21875;

/** What Sproto looks like, in stored order: add new ones at the end, never reorder. */
export const LOOKS = [
  'idle', 'walk', 'run', 'jump', 'roll', 'spindash', 'airdash', 'skid', 'crouch', 'look_up', 'spring', 'hurt', 'dead', 'peelout', 'victory',
] as const;

const BALLS: ReadonlySet<number> = new Set((['jump', 'roll', 'spindash', 'airdash'] as const).map((l) => LOOKS.indexOf(l)));
const FALLS: ReadonlySet<number> = new Set((['jump', 'spring', 'hurt', 'dead'] as const).map((l) => LOOKS.indexOf(l)));

/** The ball looks are drawn upright whatever the ground does. */
export function isBallLook(look: number): boolean {
  return BALLS.has(look);
}

/** The stored number of an animation name (one this build does not list counts as idle). */
export function lookIndex(name: string): number {
  return Math.max((LOOKS as readonly string[]).indexOf(name === 'dropdash' ? 'jump' : name), 0);
}

const LEFT = 16;
const LOOK_FLAG = 1;
const TURN_FLAG = 2;
const SMALL_FLAG = 4;

/** Where the next point is expected, from the last two: straight on, plus gravity in the air. */
class Heading {
  private vx = 0;
  private vy = 0;
  private span = 0;

  aheadX(dt: number): number {
    return Math.round(this.vx * dt);
  }

  aheadY(dt: number, pose: number): number {
    return Math.round(this.vy * dt + (FALLS.has(pose & 15) ? (FALL * (this.span + dt) * dt) / 2 : 0));
  }

  moved(dx: number, dy: number, dt: number): void {
    this.vx = dx / dt;
    this.vy = dy / dt;
    this.span = dt;
  }
}

const zigzag = (v: number): number => (v < 0 ? -v * 2 - 1 : v * 2);
const unzigzag = (v: number): number => (v & 1 ? -(v + 1) / 2 : v / 2);

/** FNV-1a, 32 bits. */
export class Hash {
  private h = 0x811c9dc5;

  byte(v: number): void {
    this.h = Math.imul(this.h ^ (v & 255), 0x01000193);
  }

  int(v: number): void {
    this.byte(v);
    this.byte(v >> 8);
    this.byte(v >> 16);
    this.byte(v >> 24);
  }

  get value(): number {
    return this.h >>> 0;
  }
}

function checksum(text: string): string {
  const h = new Hash();
  for (let i = 0; i < text.length; i++) h.byte(text.charCodeAt(i));
  return h.value.toString(16);
}

/** Records one run, tick by tick. */
export class GhostWriter {
  /** The run is too long (or not a run at all): it keeps nothing any more. */
  full = false;
  private bytes = new Uint8Array(1024);
  private size = 0;
  private points = 0;
  // The last point written (before the first one: nowhere, on tick 0).
  private t0 = 0;
  private x0 = 0;
  private y0 = 0;
  private turn0 = 0;
  private pose0 = -1;
  private heading = new Heading();
  // The last tick seen, as given and as it would be written.
  private t = 0;
  private rawX = 0;
  private rawY = 0;
  private x = 0;
  private y = 0;
  /** Turn steps, counted on past a full turn so a loop is a steady climb. */
  private turn = 0;
  private pose = 0;
  // The slopes from the last point that stay within tolerance of every tick since.
  private minX = 0;
  private maxX = 0;
  private minY = 0;
  private maxY = 0;
  private minTurn = 0;
  private maxTurn = 0;

  /** Bytes of points so far. */
  get length(): number {
    return this.size;
  }

  /** Points so far. */
  get count(): number {
    return this.points;
  }

  get lastTick(): number {
    return this.t;
  }

  /** Sproto at the end of `tick`: standing centre, ground angle in degrees, look (LOOKS) and facing. */
  add(tick: number, x: number, y: number, angle: number, look: number, facing: number): void {
    if (this.full || tick <= this.t) return;
    if (tick > MAX_TICKS || !(Math.abs(x) < FAR) || !(Math.abs(y) < FAR) || !Number.isFinite(angle)) {
      this.drop();
      return;
    }
    // Ticks nobody saw (none in play): he was where he was last seen.
    while (this.points > 0 && this.t + 1 < tick) this.see(this.t + 1, this.rawX, this.rawY, this.turn, this.pose);
    let turn = this.turn;
    if (!isBallLook(look)) {
      const off = (Math.round(angle / TURN_STEP) - turn) & 63;
      turn += off > 32 ? off - 64 : off;
    }
    this.see(tick, x, y, turn, look | (facing < 0 ? LEFT : 0));
  }

  /** The finished run as a string, or null when there is nothing usable. */
  finish(act: string, ticks: number, layout: number): string | null {
    if (this.points === 0 || this.t > ticks) return null;
    this.add(ticks, this.rawX, this.rawY, this.turn * TURN_STEP, this.pose & 15, this.pose & LEFT ? -1 : 1);
    if (this.t0 < this.t) this.write();
    if (this.full) return null;
    let raw = '';
    for (let i = 0; i < this.size; i++) raw += String.fromCharCode(this.bytes[i]!);
    const text = [GHOST_MAGIC, GHOST_VERSION, act, ticks, layout.toString(16), btoa(raw)].join('|');
    return `${text}|${checksum(text)}`;
  }

  private drop(): void {
    this.full = true;
    this.bytes = new Uint8Array(0);
    this.size = 0;
  }

  private see(tick: number, x: number, y: number, turn: number, pose: number): void {
    const px = Math.round(x);
    const py = Math.round(y);
    if (this.points > 0) {
      if (tick - this.t0 > MAX_SPAN || !this.straight(tick, px, py, turn)) this.write();
      this.narrow(tick, x, y, turn);
    }
    this.t = tick;
    this.rawX = x;
    this.rawY = y;
    this.x = px;
    this.y = py;
    this.turn = turn;
    this.pose = pose;
    if (pose !== this.pose0) this.write();
  }

  /** True when a line from the last point to here passes close enough to every tick between. */
  private straight(tick: number, x: number, y: number, turn: number): boolean {
    const dt = tick - this.t0;
    const sx = (x - this.x0) / dt;
    const sy = (y - this.y0) / dt;
    const st = (turn - this.turn0) / dt;
    return sx >= this.minX && sx <= this.maxX && sy >= this.minY && sy <= this.maxY && st >= this.minTurn && st <= this.maxTurn;
  }

  private narrow(tick: number, x: number, y: number, turn: number): void {
    const dt = tick - this.t0;
    this.minX = Math.max(this.minX, (x - POSITION_TOLERANCE - this.x0) / dt);
    this.maxX = Math.min(this.maxX, (x + POSITION_TOLERANCE - this.x0) / dt);
    this.minY = Math.max(this.minY, (y - POSITION_TOLERANCE - this.y0) / dt);
    this.maxY = Math.min(this.maxY, (y + POSITION_TOLERANCE - this.y0) / dt);
    if (isBallLook(this.pose0 & 15)) return;
    this.minTurn = Math.max(this.minTurn, (turn - TURN_TOLERANCE - this.turn0) / dt);
    this.maxTurn = Math.min(this.maxTurn, (turn + TURN_TOLERANCE - this.turn0) / dt);
  }

  /** The last tick seen becomes a point. */
  private write(): void {
    if (this.full) return;
    if (this.size + 24 > this.bytes.length) {
      const more = new Uint8Array(this.bytes.length * 2);
      more.set(this.bytes);
      this.bytes = more;
    }
    const dt = this.t - this.t0;
    const dx = this.x - this.x0;
    const dy = this.y - this.y0;
    const offX = dx - this.heading.aheadX(dt);
    const offY = dy - this.heading.aheadY(dt, this.pose0);
    const small = offX >= -8 && offX < 8 && offY >= -8 && offY < 8;
    const looks = this.pose !== this.pose0;
    const turns = this.turn !== this.turn0;
    this.number(dt * 8 + (looks ? LOOK_FLAG : 0) + (turns ? TURN_FLAG : 0) + (small ? SMALL_FLAG : 0));
    if (looks) this.bytes[this.size++] = this.pose;
    if (turns) this.number(zigzag(this.turn - this.turn0));
    if (small) {
      this.bytes[this.size++] = (offX + 8) * 16 + offY + 8;
    } else {
      this.number(zigzag(offX));
      this.number(zigzag(offY));
    }
    this.heading.moved(dx, dy, dt);
    this.t0 = this.t;
    this.x0 = this.x;
    this.y0 = this.y;
    this.turn0 = this.turn;
    this.pose0 = this.pose;
    this.points += 1;
    this.minX = this.minY = this.minTurn = -Infinity;
    this.maxX = this.maxY = this.maxTurn = Infinity;
    if (this.size > MAX_BYTES) this.drop();
  }

  /** Seven bits a byte, low ones first. */
  private number(v: number): void {
    while (v > 127) {
      this.bytes[this.size++] = (v % 128) + 128;
      v = Math.floor(v / 128);
    }
    this.bytes[this.size++] = v;
  }
}

/** A run read back: seek() to a tick, then read where the ghost is. */
export class GhostTrack {
  x = 0;
  y = 0;
  /** Degrees, counted on past a full turn. */
  angle = 0;
  look = 0;
  facing = 1;
  private i = 0;

  /** @internal Use decodeGhost(). */
  constructor(
    readonly ticks: number,
    readonly count: number,
    private readonly at: Int32Array,
    private readonly xs: Int32Array,
    private readonly ys: Int32Array,
    private readonly turns: Int32Array,
    private readonly poses: Uint8Array,
  ) {}

  /** Where the run was at the end of `tick` (its first or last place outside the run). */
  seek(tick: number): void {
    const { at, xs, ys, turns, count } = this;
    let i = at[this.i]! <= tick ? this.i : 0;
    while (i + 1 < count && at[i + 1]! <= tick) i++;
    this.i = i;
    const j = Math.min(i + 1, count - 1);
    const f = j > i && tick > at[i]! ? (tick - at[i]!) / (at[j]! - at[i]!) : 0;
    this.x = xs[i]! + (xs[j]! - xs[i]!) * f;
    this.y = ys[i]! + (ys[j]! - ys[i]!) * f;
    this.angle = (turns[i]! + (turns[j]! - turns[i]!) * f) * TURN_STEP;
    this.look = this.poses[i]! & 15;
    this.facing = this.poses[i]! & LEFT ? -1 : 1;
  }
}

/** The format version of a stored string, or null when it is no ghost of ours. */
export function ghostVersion(text: string): number | null {
  if (!text.startsWith(`${GHOST_MAGIC}|`)) return null;
  const m = /^(\d{1,4})\|/.exec(text.slice(GHOST_MAGIC.length + 1, GHOST_MAGIC.length + 8));
  return m ? Number(m[1]) : 0;
}

/** Reads a stored run of `act` on `layout`. Null when it is anything else, damaged or edited. Never throws. */
export function decodeGhost(text: string, act: string, layout: number): GhostTrack | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  const fields = text.split('|');
  if (fields.length !== 7) return null;
  const [magic, version, ofAct, tickText, ofLayout, body, sum] = fields as [string, string, string, string, string, string, string];
  if (magic !== GHOST_MAGIC || version !== String(GHOST_VERSION) || ofAct !== act || ofLayout !== layout.toString(16)) return null;
  if (sum !== checksum(text.slice(0, text.length - sum.length - 1))) return null;
  const ticks = /^[1-9]\d{0,4}$/.test(tickText) ? Number(tickText) : 0;
  if (ticks < 1 || ticks > MAX_TICKS) return null;
  let raw: string;
  try {
    raw = atob(body);
  } catch {
    return null;
  }
  return raw.length <= MAX_BYTES ? readPoints(raw, ticks) : null;
}

function readPoints(raw: string, ticks: number): GhostTrack | null {
  // A point takes at least two bytes.
  const most = Math.floor(raw.length / 2);
  const at = new Int32Array(most);
  const xs = new Int32Array(most);
  const ys = new Int32Array(most);
  const turns = new Int32Array(most);
  const poses = new Uint8Array(most);
  const heading = new Heading();
  let pos = 0;
  let bad = false;
  const byte = (): number => {
    if (pos >= raw.length) bad = true;
    return bad ? 0 : raw.charCodeAt(pos++);
  };
  const number = (): number => {
    let v = 0;
    for (let unit = 1; unit <= 2097152; unit *= 128) {
      const b = byte();
      v += (b & 127) * unit;
      if (b < 128) return v;
    }
    bad = true;
    return 0;
  };
  let t = 0;
  let x = 0;
  let y = 0;
  let turn = 0;
  let pose = -1;
  let n = 0;
  while (pos < raw.length && n < most) {
    const head = number();
    const dt = Math.floor(head / 8);
    const before = pose;
    if (head & LOOK_FLAG) pose = byte();
    if (head & TURN_FLAG) turn += unzigzag(number());
    let offX: number;
    let offY: number;
    if (head & SMALL_FLAG) {
      const both = byte();
      offX = (both >> 4) - 8;
      offY = (both & 15) - 8;
    } else {
      offX = unzigzag(number());
      offY = unzigzag(number());
    }
    if (bad || dt < 1 || pose < 0 || pose > 31 || (pose & 15) >= LOOKS.length) return null;
    const dx = heading.aheadX(dt) + offX;
    const dy = heading.aheadY(dt, before) + offY;
    heading.moved(dx, dy, dt);
    t += dt;
    x += dx;
    y += dy;
    if (t > ticks || Math.abs(x) > FAR || Math.abs(y) > FAR || Math.abs(turn) > FAR) return null;
    at[n] = t;
    xs[n] = x;
    ys[n] = y;
    turns[n] = turn;
    poses[n] = pose;
    n++;
  }
  if (n === 0 || pos !== raw.length || t !== ticks) return null;
  return new GhostTrack(ticks, n, at, xs, ys, turns, poses);
}
