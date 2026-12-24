// Reads a PNG's pixels (8 bits a channel, RGB, RGBA or a palette, not interlaced: what the sprite
// sheets are), for tests that check drawing against the art. Node has no image decoder of its own.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

export interface Pixels {
  width: number;
  height: number;
  /** 'rrggbb', or '' where it is see-through. */
  at(x: number, y: number): string;
}

const CHANNELS: Readonly<Record<number, number>> = { 2: 3, 3: 1, 6: 4 };

/** `path` from the repository's root. */
export function readPng(path: string): Pixels {
  const file = readFileSync(join(__dirname, '../..', path));
  let width = 0;
  let height = 0;
  let kind = 0;
  let palette = Buffer.alloc(0);
  let clear = Buffer.alloc(0);
  const parts: Buffer[] = [];
  for (let p = 8; p < file.length; ) {
    const size = file.readUInt32BE(p);
    const name = file.toString('latin1', p + 4, p + 8);
    const data = file.subarray(p + 8, p + 8 + size);
    if (name === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      kind = data[9]!;
      if (data[8] !== 8 || !(kind in CHANNELS) || data[12] !== 0) throw new Error(`${path}: a kind of PNG this reader does not know`);
    } else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') clear = data;
    else if (name === 'IDAT') parts.push(data);
    p += size + 12;
  }
  const n = CHANNELS[kind]!;
  const raw = inflateSync(Buffer.concat(parts));
  const line = width * n;
  const px = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)]!;
    for (let i = 0; i < line; i++) {
      const left = i >= n ? px[y * line + i - n]! : 0;
      const up = y > 0 ? px[(y - 1) * line + i]! : 0;
      const corner = i >= n && y > 0 ? px[(y - 1) * line + i - n]! : 0;
      const guess = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter]!;
      px[y * line + i] = raw[y * (line + 1) + 1 + i]! + guess;
    }
  }
  return {
    width,
    height,
    at(x, y) {
      const i = y * line + x * n;
      if (kind === 3) return (clear[px[i]!] ?? 255) === 0 ? '' : palette.toString('hex', px[i]! * 3, px[i]! * 3 + 3);
      return n === 4 && px[i + 3] === 0 ? '' : px.toString('hex', i, i + 3);
    },
  };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
