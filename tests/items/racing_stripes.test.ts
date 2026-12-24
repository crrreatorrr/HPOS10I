// Racing Stripes sit on the shoes: every pixel that is painted lands on a shoe pixel of the sheet, in
// every frame and on all four skins. Nothing is painted on a ball, on the frames where a shoe is
// covered, before the sheet has loaded, or while the stripes are not worn.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubClient } from '../../src/hub/hub_client';
import { RelicLoadout } from '../../src/hub/relic_loadout';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Items } from '../../src/items/items';
import { FEET, RacingStripes, stripes } from '../../src/items/racing_stripes';
import { Player } from '../../src/player/player';
import { PlayerVisual, spriteJson } from '../../src/player/player_visual';
import { installPlayerVisuals } from '../../src/player/visuals_setup';
import { Gfx } from '../../src/runtime/gfx';
import { readPng } from '../helpers/png';
import { enter, richHub } from './items_hub';

/** The leather of the near and the far shoe on each skin. */
const SKINS: Record<string, [near: string, far: string]> = {
  sproto: ['efba43', 'a36b2e'],
  golden_sproto: ['edac42', '8a5033'],
  nobu_sproto: ['d9ae85', '8c6b76'],
  tidebreaker_sproto: ['55bf9e', '235468'],
};
const DIR = 'assets/sprites/common/sproto';
const BALLS = ['jump', 'roll', 'spindash', 'airdash'];
type Layout = { cell: [number, number]; animations: Record<string, { row: number; frames: number }> };
const layoutOf = (skin: string) => spriteJson(`${DIR}/${skin}_sheet.json`) as Layout;

beforeAll(() => installPlayerVisuals());
beforeEach(() => {
  Storage.use(memoryStore());
  RelicLoadout.reset();
});
afterEach(() => HubClient.shutdown());

describe('where the shoes are', () => {
  for (const [skin, [near, far]] of Object.entries(SKINS)) {
    it(`every stripe is on a shoe: ${skin}`, () => {
      const sheet = readPng(`${DIR}/${skin}_sheet.png`);
      const { cell, animations } = layoutOf(skin);
      expect(cell).toEqual([64, 64]);
      let painted = 0;
      for (const [name, { row, frames }] of Object.entries(animations)) {
        if (BALLS.includes(name)) {
          expect(FEET[name], name).toBeUndefined();
          continue;
        }
        expect(FEET[name]?.length, `${name}: one entry a frame`).toBe(frames);
        for (let f = 0; f < frames; f++) {
          for (const s of stripes(name, f)) {
            const leather = s.color.equals(stripes('idle', 0).at(-1)!.color) ? near : far;
            for (const x of [s.x, s.x + 1]) {
              expect(sheet.at(f * 64 + x, row * 64 + s.y), `${name} ${f} at ${x}, ${s.y}`).toBe(leather);
              painted++;
            }
          }
        }
      }
      expect(painted).toBeGreaterThan(550);
    });
  }

  it('every frame with a shoe in full view has its stripes, the rest none', () => {
    const bare: string[] = [];
    for (const [name, { frames }] of Object.entries(layoutOf('sproto').animations)) {
      for (let f = 0; f < frames; f++) if (stripes(name, f).length === 0) bare.push(`${name} ${f}`);
    }
    const balls = BALLS.flatMap((name) => Array.from({ length: 8 }, (_, f) => `${name} ${f}`));
    expect(bare).toEqual([...balls, 'hurt 0', 'hurt 1', 'dead 3']);
  });
});

/** The rectangles the stripes node draws now. */
function drawn(visual: PlayerVisual): number[][] {
  const g = new Gfx({} as CanvasRenderingContext2D);
  const out: number[][] = [];
  g.rect = (x, y, w, h) => void out.push([x, y, w, h]);
  visual.findChildOfType(RacingStripes)!.draw(g);
  return out;
}

function sprotoOnFrame(animation: string, frame: number): PlayerVisual {
  const visual = new Player().getNodeOrNull<PlayerVisual>('Visual')!;
  const sprite = visual.sprite!;
  sprite.loaded = () => true;
  sprite.play(animation);
  sprite.frame = frame;
  return visual;
}

describe('drawing', () => {
  it('paints them in the cell the sprite is drawn in, only while they are worn', async () => {
    const visual = sprotoOnFrame('idle', 0);
    await enter(richHub());
    expect(drawn(visual)).toEqual([]);
    await Items.wear('feet', 'racer_racing_stripes');
    // The middle of the cell is the sprite's own place, 9 px above the middle of a standing Sproto.
    visual.sprite!.position = visual.sprite!.position.withY(-9);
    const rects = drawn(visual);
    expect(rects.length).toBe(10);
    expect(rects[0]).toEqual([22 + 4 - 32, 59 - 3 - 32 - 9, 2, 1]);
    // A frame number that has run on is the frame the sheet shows for it.
    visual.sprite!.frame = 5;
    expect(drawn(visual)).toEqual(rects);
    await Items.wear('feet', null);
    expect(drawn(visual)).toEqual([]);
  });

  it('paints nothing on a ball, without a loaded sheet, and with another pair of shoes', async () => {
    const hub = richHub({ feet: 'racer_racing_stripes' });
    await enter(hub);
    expect(drawn(sprotoOnFrame('walk', 0)).length).toBe(10);
    for (const ball of BALLS) expect(drawn(sprotoOnFrame(ball, 0)), ball).toEqual([]);
    const visual = sprotoOnFrame('walk', 0);
    visual.sprite!.loaded = () => false;
    expect(drawn(visual)).toEqual([]);
    hub.owned.add('test_gone');
    hub.row = { feet: 'test_gone' };
    await enter(hub);
    expect(drawn(sprotoOnFrame('walk', 0))).toEqual([]);
  });

  it('that goes wrong stops the stripes, not the picture', async () => {
    await enter(richHub({ feet: 'racer_racing_stripes' }));
    const visual = sprotoOnFrame('walk', 0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    visual.sprite!.loaded = () => {
      throw new Error('broken');
    };
    expect(drawn(visual)).toEqual([]);
    expect(drawn(visual)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
