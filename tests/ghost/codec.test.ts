// The stored form of a run (src/ghost/ghost_codec.ts): it comes back within
// tolerance on every tick, stays small and under its cap, and nothing that is
// not a whole, current ghost of the same act and layout is ever read.

import { describe, expect, it } from 'vitest';
import {
  decodeGhost, GHOST_MAGIC, GHOST_VERSION, ghostVersion, GhostWriter, Hash, isBallLook, LOOKS, lookIndex, MAX_BYTES, MAX_TEXT, MAX_TICKS,
  POSITION_TOLERANCE, TURN_STEP,
} from '../../src/ghost/ghost_codec';

const ACT = 'z1_retro_rush_hills:2';
const LAYOUT = 0xdeadbeef;
const EPS = 1e-9;

interface Tick {
  x: number;
  y: number;
  angle: number;
  look: string;
  facing: number;
}

/** A small random source of its own (same numbers every run). */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Runs, falls, loops, springs, stops and respawns, like play but rougher. */
function wildRun(ticks: number, seed: number): Tick[] {
  const rnd = random(seed);
  const out: Tick[] = [];
  let x = 200;
  let y = 300;
  let vx = 0;
  let vy = 0;
  let angle = 0;
  let look = 'idle';
  let spin = 0;
  let left = 0;
  for (let t = 1; t <= ticks; t++) {
    if (left-- <= 0) {
      left = 10 + Math.floor(rnd() * 60);
      look = LOOKS[Math.floor(rnd() * LOOKS.length)]!;
      vx = (rnd() - 0.35) * 24;
      vy = rnd() < 0.5 ? 0 : (rnd() - 0.7) * 16;
      spin = rnd() < 0.3 ? (rnd() - 0.5) * 24 : 0;
      if (rnd() < 0.05) {
        x -= 3000 * rnd();
        y += 400 * (rnd() - 0.5);
      }
    }
    if (vy !== 0) vy = Math.min(vy + 0.21875, 16);
    x = Math.min(Math.max(x + vx, 0), 36000);
    y = Math.min(Math.max(y + vy, -2000), 3000);
    angle = (((angle + spin) % 360) + 360) % 360;
    out.push({ x, y, angle, look, facing: vx < 0 ? -1 : 1 });
  }
  return out;
}

function write(run: Tick[]): GhostWriter {
  const w = new GhostWriter();
  run.forEach((p, i) => w.add(i + 1, p.x, p.y, p.angle, lookIndex(p.look), p.facing));
  return w;
}

/** `text` with one field changed and a checksum that fits. */
function edited(text: string, field: number, value: string): string {
  const fields = text.split('|').slice(0, 6);
  fields[field] = value;
  const h = new Hash();
  const body = fields.join('|');
  for (let i = 0; i < body.length; i++) h.byte(body.charCodeAt(i));
  return `${body}|${h.value.toString(16)}`;
}

describe('a run written and read back', () => {
  it('is within tolerance on every tick, with the look and facing of that tick', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const run = wildRun(3000, seed);
      const track = decodeGhost(write(run).finish(ACT, run.length, LAYOUT)!, ACT, LAYOUT)!;
      expect(track.ticks).toBe(run.length);
      let worst = 0;
      let worstTurn = 0;
      run.forEach((p, i) => {
        track.seek(i + 1);
        worst = Math.max(worst, Math.abs(track.x - p.x), Math.abs(track.y - p.y));
        if (!isBallLook(lookIndex(p.look))) {
          const off = Math.abs((((track.angle - p.angle) % 360) + 540) % 360 - 180);
          worstTurn = Math.max(worstTurn, off);
        }
        expect([LOOKS[track.look], track.facing]).toEqual([p.look, p.facing]);
      });
      expect(worst).toBeLessThanOrEqual(POSITION_TOLERANCE + EPS);
      expect(worstTurn).toBeLessThanOrEqual(2.5 * TURN_STEP + EPS);
    }
  });

  it('can be read in any order, and stands still before its start and after its end', () => {
    const run = wildRun(500, 3);
    const track = decodeGhost(write(run).finish(ACT, 500, LAYOUT)!, ACT, LAYOUT)!;
    const at = (t: number): [number, number] => {
      track.seek(t);
      return [track.x, track.y];
    };
    const forward = run.map((_, i) => at(i + 1));
    for (const t of [400, 3, 499, 250, 1, 500]) expect(at(t)).toEqual(forward[t - 1]);
    expect(at(0)).toEqual(forward[0]);
    expect(at(90000)).toEqual(forward[499]);
  });

  it('a jump to another place is on its own tick: no tick is in between', () => {
    const w = new GhostWriter();
    for (let t = 1; t <= 100; t++) w.add(t, t < 60 ? 5000 + t * 6 : 300, 100, 0, lookIndex('run'), 1);
    const track = decodeGhost(w.finish(ACT, 100, LAYOUT)!, ACT, LAYOUT)!;
    track.seek(59);
    expect(Math.abs(track.x - 5354)).toBeLessThanOrEqual(POSITION_TOLERANCE);
    track.seek(60);
    expect(Math.abs(track.x - 300)).toBeLessThanOrEqual(POSITION_TOLERANCE);
  });

  it('ticks nobody recorded are filled with the last place', () => {
    const w = new GhostWriter();
    w.add(1, 10, 20, 0, 0, 1);
    w.add(500, 4000, 20, 0, 0, 1);
    const track = decodeGhost(w.finish(ACT, 600, LAYOUT)!, ACT, LAYOUT)!;
    track.seek(499);
    expect(track.x).toBe(10);
    track.seek(500);
    expect(track.x).toBe(4000);
    track.seek(600);
    expect(track.x).toBe(4000);
  });

  it('standing still for minutes takes almost nothing', () => {
    const w = new GhostWriter();
    for (let t = 1; t <= 18000; t++) w.add(t, 100, 100, 0, 0, 1);
    expect(w.finish(ACT, 18000, LAYOUT)!.length).toBeLessThan(500);
  });
});

describe('caps', () => {
  it('a run past ten minutes, or one with too much in it, keeps nothing', () => {
    const long = new GhostWriter();
    for (let t = 1; t <= MAX_TICKS + 1; t++) long.add(t, t % 1000, 0, 0, 2, 1);
    expect(long.full).toBe(true);
    expect(long.finish(ACT, MAX_TICKS + 1, LAYOUT)).toBeNull();

    const rnd = random(5);
    const noisy = new GhostWriter();
    let most = 0;
    for (let t = 1; t <= MAX_TICKS; t++) {
      noisy.add(t, rnd() * 30000, rnd() * 2000, rnd() * 360, Math.floor(rnd() * LOOKS.length), 1);
      most = Math.max(most, noisy.length);
    }
    expect(noisy.full).toBe(true);
    expect(most).toBeLessThanOrEqual(MAX_BYTES);
    expect(noisy.finish(ACT, MAX_TICKS, LAYOUT)).toBeNull();
  });

  it('the longest string is one that is still read', () => {
    const rnd = random(9);
    const w = new GhostWriter();
    let t = 0;
    while (w.length < MAX_BYTES - 40) w.add(++t, rnd() * 30000, rnd() * 2000, 0, 2, 1);
    const text = w.finish('z4_neon_rush_remix:2', t, 0xffffffff)!;
    expect(text.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(decodeGhost(text, 'z4_neon_rush_remix:2', 0xffffffff)!.ticks).toBe(t);
  });

  it('numbers that are no place end the recording', () => {
    for (const bad of [NaN, Infinity, -Infinity, 1e9]) {
      const w = new GhostWriter();
      w.add(1, 0, 0, 0, 0, 1);
      w.add(2, bad, 0, 0, 0, 1);
      expect(w.full).toBe(true);
      expect(w.finish(ACT, 2, LAYOUT)).toBeNull();
    }
    const turned = new GhostWriter();
    turned.add(1, 0, 0, NaN, 0, 1);
    expect(turned.finish(ACT, 1, LAYOUT)).toBeNull();
    expect(new GhostWriter().finish(ACT, 0, LAYOUT)).toBeNull();
  });
});

describe('what is not read', () => {
  const run = wildRun(900, 11);
  const good = write(run).finish(ACT, run.length, LAYOUT)!;

  it('reads the untouched string, and says which version it is', () => {
    expect(decodeGhost(good, ACT, LAYOUT)).not.toBeNull();
    expect(edited(good, 0, GHOST_MAGIC)).toBe(good);
    expect(ghostVersion(good)).toBe(GHOST_VERSION);
    expect(ghostVersion(edited(good, 1, '7'))).toBe(7);
    expect(ghostVersion(`${GHOST_MAGIC}|x`)).toBe(0);
    for (const other of ['', 'HPOSGHO', '{"v":1}', `${GHOST_MAGIC}2|1|`]) expect(ghostVersion(other)).toBeNull();
  });

  it('another act, another layout, another version', () => {
    expect(decodeGhost(good, 'z1_retro_rush_hills:1', LAYOUT)).toBeNull();
    expect(decodeGhost(good, ACT, LAYOUT + 1)).toBeNull();
    for (const v of ['0', '2', '01', '1.0', '', 'NaN']) expect(decodeGhost(edited(good, 1, v), ACT, LAYOUT), v).toBeNull();
  });

  it('truncated anywhere', () => {
    for (let n = 0; n < good.length; n++) expect(decodeGhost(good.slice(0, n), ACT, LAYOUT), `${n} characters`).toBeNull();
  });

  it('any one character changed', () => {
    const rnd = random(21);
    for (let i = 0; i < good.length; i++) {
      const c = String.fromCharCode(32 + Math.floor(rnd() * 95));
      if (c === good[i]) continue;
      expect(decodeGhost(good.slice(0, i) + c + good.slice(i + 1), ACT, LAYOUT), `character ${i}`).toBeNull();
    }
  });

  it('ticks that are no number of ticks, or not those of the points, even with a right checksum', () => {
    for (const t of ['0', '-900', '899', '901', '9e2', '0900', '900.0', 'NaN', 'Infinity', '99999', '900 ', '']) {
      expect(decodeGhost(edited(good, 3, t), ACT, LAYOUT), t).toBeNull();
    }
  });

  it('points that are cut, garbage or absurdly long, even with a right checksum: null, at once and without a throw', () => {
    const body = good.split('|')[5]!;
    for (const b of ['', '*', 'A', 'AAAA', '////', '/'.repeat(400), body.slice(0, -4), `${body}AAAA`, body.slice(4)]) {
      expect(decodeGhost(edited(good, 5, b), ACT, LAYOUT), b.slice(0, 12)).toBeNull();
    }
    const t0 = performance.now();
    expect(decodeGhost(edited(good, 5, 'A'.repeat(4_000_000)), ACT, LAYOUT)).toBeNull();
    expect(decodeGhost('|'.repeat(4_000_000), ACT, LAYOUT)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('thousands of random points with a right checksum: null or a track with every number in range', () => {
    const rnd = random(77);
    for (let i = 0; i < 4000; i++) {
      let raw = '';
      const n = Math.floor(rnd() * 60);
      for (let k = 0; k < n; k++) raw += String.fromCharCode(Math.floor(rnd() * (i % 2 ? 256 : 40)));
      const track = decodeGhost(edited(edited(good, 5, btoa(raw)), 3, String(1 + Math.floor(rnd() * 200))), ACT, LAYOUT);
      if (!track) continue;
      for (let t = 0; t <= track.ticks; t++) {
        track.seek(t);
        expect(Number.isFinite(track.x + track.y + track.angle) && track.look < LOOKS.length).toBe(true);
      }
    }
  });

  it('things that are not strings', () => {
    for (const v of [null, undefined, 12, {}, [], NaN]) expect(decodeGhost(v as unknown as string, ACT, LAYOUT)).toBeNull();
  });
});
