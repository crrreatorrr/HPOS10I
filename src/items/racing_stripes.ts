// Racing Stripes: two slanted red bands on Sproto's shoes, drawn over his sheet. A placeholder in
// code until there is art for it. It only looks at the frame on show, so it changes nothing in play.
//
// FEET says where the shoes are in every frame. The four skins have the same shoes in the same
// places (tests/items/racing_stripes.test.ts reads the sheets and checks each pixel). Where a leg
// covers part of a shoe, that part of the bands is left out, and a shoe that is mostly hidden gets
// none. Nothing at all is drawn while he is a ball, and on the
// frames of `hurt` and `dead` where the near shoe is covered: there a stripe would sit on his body.

import { Color } from '../runtime/color';
import type { Gfx } from '../runtime/gfx';
import { posmod } from '../runtime/math';
import { Node2D } from '../runtime/node';
import type { PlayerVisual } from '../player/player_visual';
import { Items, RACING_STRIPES, SLOT_FEET } from './items';

const NEAR = Color.hex('e74e5d');
/** The shoe on the far side of him is in shade, and so are its stripes. */
const FAR = Color.hex('9e4156');

/** The bands, two pixels wide: one letter for each row of each band, from the left end of the sole. */
const BANDS: Readonly<Record<string, readonly [x: number, y: number]>> = { a: [4, -3], b: [3, -2], c: [7, -2], d: [2, -1], e: [6, -1] };
const WHOLE = 'abcde';

interface Foot {
  /** The left end of the sole, in pixels of the 64x64 cell. */
  x: number;
  y: number;
  color: Color;
  bands: string;
}
const near = (x: number, y: number, bands = WHOLE): Foot => ({ x, y, color: NEAR, bands });
const far = (x: number, y: number, bands = WHOLE): Foot => ({ x, y, color: FAR, bands });

const STANDING: readonly Foot[] = [far(22, 59), near(32, 59)];
const CROUCHING: readonly Foot[] = [near(37, 59, 'de')];
const NONE: readonly Foot[] = [];

/** By animation of the sheet, then frame. An animation that is not here has no shoes to see. */
export const FEET: Readonly<Record<string, readonly (readonly Foot[])[]>> = {
  idle: [STANDING, STANDING, STANDING, STANDING],
  look_up: [STANDING, STANDING, STANDING],
  victory: [STANDING, STANDING, STANDING, STANDING],
  walk: [[far(20, 59), near(33, 58)], [near(30, 59)], [far(33, 58), near(20, 59)], [near(26, 57, 'bcde')]],
  run: [[far(16, 55, 'abde'), near(36, 59)], [far(20, 58), near(31, 58)], [far(26, 59)], [far(36, 59), near(16, 55, 'abde')], [far(32, 58, 'bde'), near(20, 58)], [near(26, 59)]],
  peelout: [[far(16, 55, 'bde'), near(36, 59)], [far(20, 58), near(31, 58)], [far(26, 59)], [far(36, 59), near(16, 55, 'bde')], [far(32, 58, 'bde'), near(20, 58)], [near(26, 59)]],
  skid: [[near(39, 57)], [near(38, 58)], [near(37, 57)], [near(36, 58)]],
  crouch: [CROUCHING, CROUCHING],
  spring: [[near(32, 58)], [far(23, 59), near(33, 58)], [near(32, 58)], [far(23, 59), near(33, 58)]],
  hurt: [NONE, NONE, [far(18, 56, 'bde'), near(33, 57)]],
  dead: [[near(19, 59)], [near(18, 59)], [near(17, 59, 'bcde')], NONE],
};

interface Stripe { x: number; y: number; color: Color; }
const PAINT = new Map<string, Stripe[][]>(
  Object.entries(FEET).map(([animation, frames]) => [
    animation,
    frames.map((feet) => feet.flatMap((foot) => [...foot.bands].map((band) => ({ x: foot.x + BANDS[band]![0], y: foot.y + BANDS[band]![1], color: foot.color })))),
  ]),
);

/** What is painted on a frame: the left one of two pixels each, in the cell. */
export function stripes(animation: string, frame: number): readonly Stripe[] {
  const frames = PAINT.get(animation);
  return frames ? frames[posmod(frame, frames.length)]! : [];
}

/** Child of the visual node, so the stripes turn, mirror and blink with him. */
export class RacingStripes extends Node2D {
  private broken = false;

  constructor(private readonly visual: PlayerVisual) {
    super('RacingStripes');
  }

  override draw(g: Gfx): void {
    if (this.broken || !Items.shows(SLOT_FEET, RACING_STRIPES)) return;
    try {
      this.paint(g);
    } catch (err) {
      this.broken = true;
      console.warn('[Items] no stripes in this level', err);
    }
  }

  private paint(g: Gfx): void {
    const sprite = this.visual.sprite;
    // No sheet, or not loaded yet: the stand-in drawing has other feet.
    if (!sprite?.visible || !sprite.loaded()) return;
    const { x, y } = sprite.position;
    const { cell } = sprite.frames;
    for (const s of stripes(sprite.animation, sprite.frame)) g.rect(x + s.x - cell.x / 2, y + s.y - cell.y / 2, 2, 1, s.color);
  }
}
