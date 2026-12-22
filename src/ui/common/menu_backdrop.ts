// The backdrop of the story cards, the ending and game over: a zone's four
// background layers over that zone's ground. Zone 1 (the default) has its
// ground drawn in code (grass lip over argyle dirt), and until its layers are
// in, a stand-in: banded sky, sun, drifting clouds, two hill layers. Another
// zone shows a plain dark screen until then (never the wrong hills).
// `groundY` sets the horizon of the ground; `dim` darkens it for menus.
// Everything but the clouds is drawn once into a cached canvas (when there
// is a DOM); the clouds never overlap the hills, so they go on top.

import { assetImage, assetUrl } from '../../runtime/assets';
import { backdropPaths } from '../../levels/common/backdrop';
import { materialPath } from '../../terrain/terrain_art';
import { Color } from '../../runtime/color';
import { context2d, Gfx, makeCanvas } from '../../runtime/gfx';
import { fposmod } from '../../runtime/math';
import { Node2D } from '../../runtime/node';
import { VIEW_H, VIEW_W } from '../../runtime/tree';
import { Vec2 } from '../../runtime/vec2';
import { pixelDisc } from './pixel_art';

const HILLS = 'z1_retro_rush_hills';
const LAYERS = 4;

/** Repository paths of a zone's menu backdrop: the four layers, then (not Zone 1) the ground's fill and top strip. */
function menuArt(zoneId: string): string[] {
  const layers = backdropPaths(zoneId, '');
  return zoneId === HILLS ? layers : [...layers, materialPath(zoneId, 'fill'), materialPath(zoneId, 'top')];
}

/** URLs to load before a screen with this zone's backdrop shows. */
export function menuArtUrls(zoneId: string): string[] {
  return menuArt(zoneId).map(assetUrl).filter((u): u is string => !!u);
}

const SKY = [
  Color.rgb8(56, 112, 224),
  Color.rgb8(72, 136, 236),
  Color.rgb8(96, 160, 244),
  Color.rgb8(124, 184, 250),
  Color.rgb8(156, 208, 252),
  Color.rgb8(188, 228, 255),
];
const SUN = Color.rgb8(255, 236, 140);
const SUN_CORE = Color.rgb8(255, 250, 210);
const CLOUD = Color.rgb8(255, 255, 255);
const CLOUD_SHADE = Color.rgb8(206, 226, 250);
const HILL_FAR = Color.rgb8(120, 196, 200);
const HILL_FAR_SHADE = Color.rgb8(100, 172, 184);
const HILL_NEAR = Color.rgb8(70, 172, 84);
const HILL_NEAR_SHADE = Color.rgb8(52, 140, 70);
const GRASS = Color.rgb8(92, 208, 72);
const GRASS_LIGHT = Color.rgb8(170, 240, 110);
const GRASS_DARK = Color.rgb8(40, 128, 48);
const DIRT_A = Color.rgb8(214, 120, 52);
const DIRT_B = Color.rgb8(176, 88, 40);
const DIRT_SHADE = Color.rgb8(120, 58, 30);
const NIGHT = Color.rgb8(18, 20, 40);

/** [x, y, scale] */
const CLOUDS: readonly [number, number, number][] = [
  [40, 46, 1.0],
  [170, 30, 0.8],
  [300, 54, 1.1],
  [410, 24, 0.7],
];

export class MenuBackdrop extends Node2D {
  groundY = 196;
  /** 0..1: darkens the whole backdrop (menus). */
  dim = 0;
  /** Cloud drift, pixels per second. */
  cloudSpeed = 6;

  private time = 0;
  private cached: HTMLCanvasElement | null = null;
  private cachedGround = -1;
  private cachedArt = false;

  private readonly art: string[];

  constructor(
    groundY = 196,
    dim = 0,
    readonly zoneId = HILLS,
  ) {
    super('Backdrop');
    this.art = menuArt(zoneId);
    this.groundY = groundY;
    this.dim = dim;
  }

  override process(delta: number): void {
    this.time += delta;
  }

  override draw(g: Gfx): void {
    const w = VIEW_W;
    const h = VIEW_H;
    const layers = this.art.map(assetImage);
    const hasArt = layers.every((layer) => layer !== null);
    const still = this.staticLayer(hasArt ? layers : null);
    if (still) g.ctx.drawImage(still, 0, 0);
    else this.drawStatic(g, w, h, hasArt ? layers : null);
    if (!hasArt && this.zoneId === HILLS) {
      for (const [cx, cy, s] of CLOUDS) {
        const x = fposmod(cx + this.time * this.cloudSpeed * s, w + 80) - 40;
        this.cloud(g, Math.round(x), cy, s);
      }
    }
    if (this.dim > 0) g.rect(0, 0, w, h, new Color(0.02, 0.03, 0.1, this.dim));
  }

  private staticLayer(art: HTMLImageElement[] | null): HTMLCanvasElement | null {
    if (this.cached && this.cachedGround === this.groundY && this.cachedArt === !!art) return this.cached;
    const canvas = makeCanvas(VIEW_W, VIEW_H);
    if (!canvas) return null;
    this.drawStatic(new Gfx(context2d(canvas)), VIEW_W, VIEW_H, art);
    this.cachedArt = !!art;
    this.cached = canvas;
    this.cachedGround = this.groundY;
    return canvas;
  }

  private drawStatic(g: Gfx, w: number, h: number, art: HTMLImageElement[] | null): void {
    const groundY = this.groundY;
    if (art) {
      for (const [i, layer] of art.slice(0, LAYERS).entries()) {
        const y = i === 0 ? 0 : groundY - layer.height;
        g.texture(layer, new Vec2(-115, y));
      }
    } else if (this.zoneId === HILLS) {
      this.drawPlaceholder(g, w, groundY);
    } else {
      g.rect(0, 0, w, h, NIGHT);
      return;
    }
    if (art && this.zoneId !== HILLS) {
      const [fill, top] = [art[LAYERS]!, art[LAYERS + 1]!];
      for (let y = groundY; y < h; y += fill.height) for (let x = 0; x < w; x += fill.width) g.texture(fill, new Vec2(x, y));
      for (let x = 0; x < w; x += top.width) g.texture(top, new Vec2(x, groundY - 2));
      return;
    }

    // Ground: argyle dirt with a shaded bottom, then the grass lip on top.
    const top = groundY;
    g.rect(0, top, w, h - top, DIRT_B);
    const cell = 12;
    const rows = Math.floor((h - top) / cell) + 2;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < Math.floor(w / cell) + 2; col++) {
        if ((row + col) % 2 !== 0) continue;
        const c = new Vec2(col * cell, top + 6 + row * cell);
        g.polygon([c.add(new Vec2(0, -cell * 0.5)), c.add(new Vec2(cell * 0.5, 0)), c.add(new Vec2(0, cell * 0.5)), c.add(new Vec2(-cell * 0.5, 0))], DIRT_A);
      }
    }
    g.rect(0, h - 8, w, 8, DIRT_SHADE.withAlpha(0.6));
    g.rect(0, top - 3, w, 7, GRASS);
    g.rect(0, top - 3, w, 1, GRASS_LIGHT);
    g.rect(0, top + 4, w, 1, GRASS_DARK);
    for (let x = 0; x < w; x += 6) {
      // Hanging tufts under the lip.
      g.rect(x + 2, top + 5, 2, 2 + (Math.floor(x / 6) % 2), GRASS_DARK);
    }
  }

  private drawPlaceholder(g: Gfx, w: number, groundY: number): void {
    // Sky in flat bands, lighter toward the horizon (atmospheric depth).
    const band = Math.ceil(groundY / SKY.length);
    for (let i = 0; i < SKY.length; i++) g.rect(0, i * band, w, band + 1, SKY[i]!);
    pixelDisc(g, w - 70, 44, 20, SUN);
    pixelDisc(g, w - 70, 44, 14, SUN_CORE);
    // Far hills (light, bluish), then near hills (rich green).
    for (let i = 0; i < 6; i++) {
      const cx = fposmod(i * 92 - 20, w + 100) - 20;
      pixelDisc(g, cx, groundY + 26, 70 + (i % 2) * 18, HILL_FAR);
      pixelDisc(g, cx + 8, groundY + 30, 62 + (i % 2) * 18, HILL_FAR_SHADE);
    }
    for (let i = 0; i < 5; i++) {
      const cx = i * 110 + 30;
      pixelDisc(g, cx, groundY + 34, 52 + (i % 3) * 8, HILL_NEAR);
      pixelDisc(g, cx + 10, groundY + 40, 46 + (i % 3) * 8, HILL_NEAR_SHADE);
    }
  }

  private cloud(g: Gfx, x: number, y: number, scale: number): void {
    const r = 9 * scale;
    for (const [px, py] of [
      [-r * 1.4, 2],
      [r * 1.4, 2],
      [0, -r * 0.4],
    ] as const) {
      pixelDisc(g, x + px, y + py + 2, r, CLOUD_SHADE);
    }
    for (const [px, py] of [
      [-r * 1.4, 0],
      [r * 1.4, 0],
      [0, -r * 0.6],
    ] as const) {
      pixelDisc(g, x + px, y + py, r, CLOUD);
    }
    g.rect(x - r * 2.2, y, r * 4.4, r * 0.9, CLOUD);
  }
}
