// Where the touch controls sit (src/ui/touch_controls/layout.ts): on real phone and tablet sizes
// they are big enough for a finger, clear of each other, the notch, the home bar, the HUD and the
// hub chrome, and out in the bars beside the game where there are any. And the D-pad must not
// cover Sproto where an act or a boss arena starts him (the camera holds still there until he moves).

import { afterEach, describe, expect, it } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { Prompts } from '../../src/core/prompts';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { tree, VIEW_H, VIEW_W } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { registerBosses } from '../../src/bosses/register';
import type { LevelRoot } from '../../src/levels/common/level_root';
import { registerNewContent } from '../../src/levels/content';
import { registerEnemies } from '../../src/levels/registry_enemies';
import { registerObjects } from '../../src/levels/registry_objects';
import { registerSetPieces } from '../../src/levels/registry_setpieces';
import { registerCoreTypes, registerLevelScenes } from '../../src/levels/scenes';
import { bossIntro } from '../../src/story/lines';
import { measure } from '../../src/ui/common/theme';
import { Display } from '../../src/ui/display';
import { chromeInset, chromePlacement } from '../../src/ui/hub_chrome';
import { Hud, HUD_RIGHT_X, RACE_Y, TOUCH_LIVES_POSITION } from '../../src/ui/hud/hud';
import { StoryOverlay } from '../../src/ui/story/story_overlay';
import { computeTouchLayout, GLASS_MARGIN, touchLayout, type Control, type TouchLayout } from '../../src/ui/touch_controls/layout';
import { overlayGrid } from '../../src/ui/touch_controls/overlay';
import { computeMetrics, NO_INSETS, Viewport, type Insets, type ViewMetrics } from '../../src/ui/viewport';
import { step } from '../helpers/world';

const ZONES = ['z1_retro_rush_hills', 'z2_wizard_academy', 'z3_capital_mansion', 'z4_neon_rush_remix'];
const BOSSES = ['boss:rug_pull', 'boss:library_demon', 'boss:broccoli_head', 'boss:the_executive'];
/** The least touch target phone makers ask for, in CSS px. */
const TARGET = 44;

const notch = (left: number, right: number, bottom = 21): Insets => ({ top: 0, right, bottom, left });
const WINDOWS: readonly [string, number, number, Insets][] = [
  ['667x375', 667, 375, NO_INSETS],
  ['740x360', 740, 360, NO_INSETS],
  ['740x360 camera hole left', 740, 360, notch(30, 0, 0)],
  ['740x360 camera hole right', 740, 360, notch(0, 30, 0)],
  ['844x390', 844, 390, NO_INSETS],
  ['844x390 notch', 844, 390, notch(47, 47)],
  ['932x430', 932, 430, NO_INSETS],
  ['932x430 notch', 932, 430, notch(59, 59)],
  ['1024x768', 1024, 768, NO_INSETS],
  ['1024x768 home bar', 1024, 768, notch(0, 0, 20)],
  ['1280x720', 1280, 720, NO_INSETS],
  ['very wide', 1200, 400, NO_INSETS],
];
const windows = WINDOWS.map(([name, w, h, insets]) => {
  const m = computeMetrics(w, h, insets, 2, true);
  return { name, m, l: computeTouchLayout(m) };
});

const controls = (l: TouchLayout): [string, Control][] => [['pad', l.pad], ['jump', l.jump], ['focus', l.focus], ['pause', l.pause]];
/** A control's box in CSS px. */
function box(m: ViewMetrics, c: Control, r = c.radius): { left: number; right: number; top: number; bottom: number } {
  const x = m.left + c.center.x * m.scale;
  const y = m.top + c.center.y * m.scale;
  return { left: x - r * m.scale, right: x + r * m.scale, top: y - r * m.scale, bottom: y + r * m.scale };
}
const far = (c: Control, r: Rect2): number => c.center.clamp(r.position, r.end).distanceTo(c.center);

const initial = Viewport.metrics;
afterEach(() => {
  Viewport.use(initial);
  Display.reset(false);
  Prompts.reset();
});

describe('touch layout', () => {
  it('every control is inside the safe area, off the swipe-back strip and big enough for a finger', () => {
    for (const { name, m, l } of windows) {
      for (const [what, c] of controls(l)) {
        const b = box(m, c);
        const at = `${what} at ${name}`;
        // Positions are whole game pixels: half of one is lost to rounding at most.
        expect(b.left, at).toBeGreaterThanOrEqual(m.insets.left - 0.5);
        expect(b.right, at).toBeLessThanOrEqual(m.winW - m.insets.right + 0.5);
        expect(b.top, at).toBeGreaterThanOrEqual(m.insets.top);
        expect(b.bottom, at).toBeLessThanOrEqual(m.winH - m.insets.bottom);
        expect(2 * c.hit * m.scale, at).toBeGreaterThanOrEqual(TARGET);
      }
      expect(2 * l.pad.radius * m.scale, name).toBeGreaterThanOrEqual(2 * TARGET);
      expect(2 * l.jump.radius * m.scale, name).toBeGreaterThanOrEqual(TARGET);
      expect(2 * l.focus.radius * m.scale, name).toBeGreaterThanOrEqual(TARGET);
      expect(box(m, l.pad).left, name).toBeGreaterThanOrEqual(GLASS_MARGIN - 0.5);
    }
  });

  it('no control touches another, and pause is far from the ones pressed in a hurry', () => {
    for (const { name, m, l } of windows) {
      const all = controls(l);
      all.forEach(([a, ca], i) => {
        for (const [b, cb] of all.slice(i + 1)) {
          const gap = ca.center.distanceTo(cb.center) - ca.radius - cb.radius;
          expect(gap * m.scale, `${a} and ${b} at ${name}`).toBeGreaterThanOrEqual(8);
        }
      });
      // TIME FOCUS is taken before JUMP: its reach must not cut into the JUMP disc.
      expect(l.focus.center.distanceTo(l.jump.center), name).toBeGreaterThan(l.focus.hit + l.jump.radius);
      expect(l.focus.center.distanceTo(l.pause.center) - l.focus.hit - l.pause.hit, name).toBeGreaterThanOrEqual(40);
    }
  });

  it('uses the bars: the wider they are, the less of the game is covered', () => {
    const covered = (l: TouchLayout) => Math.max(0, l.pad.center.x + l.pad.radius) + Math.max(0, VIEW_W - (l.jump.center.x - l.jump.radius));
    const at = (name: string) => windows.find((w) => w.name === name)!.l;
    expect(covered(at('740x360'))).toBeLessThan(covered(at('667x375')));
    expect(covered(at('844x390'))).toBeLessThan(covered(at('740x360')));
    expect(covered(at('very wide'))).toBe(0);
    for (const name of ['740x360', '844x390', '844x390 notch', '932x430', '932x430 notch']) {
      expect(at(name).pad.center.x - at(name).pad.radius, name).toBeLessThan(0);
      expect(at(name).jump.center.x + at(name).jump.radius, name).toBeGreaterThan(VIEW_W);
      expect(at(name).pause.center.x, name).toBeGreaterThan(VIEW_W);
    }
    // No bars at the sides: over the lower corners of the game.
    for (const name of ['667x375', '1024x768', '1280x720']) {
      expect(at(name).pad.center.x, name).toBeGreaterThanOrEqual(40);
      expect(at(name).pad.center.x, name).toBeLessThanOrEqual(48);
      expect(at(name).jump.center.x, name).toBeGreaterThanOrEqual(370);
      expect(at(name).jump.center.x + at(name).jump.radius, name).toBeLessThanOrEqual(VIEW_W);
    }
  });

  it('keeps clear of the HUD and the hub chrome', () => {
    const counters = new Rect2(0, 0, HUD_RIGHT_X, 40);
    const lives = new Rect2(TOUCH_LIVES_POSITION.x, TOUCH_LIVES_POSITION.y, 60, 18);
    for (const { name, m, l } of windows) {
      for (const [what, c] of controls(l)) {
        expect(far(c, counters), `${what} at ${name}`).toBeGreaterThan(c.radius);
        expect(far(c, lives), `${what} at ${name}`).toBeGreaterThan(c.radius);
      }
      Viewport.use(m);
      const size = { w: 210, h: 17 };
      const at = chromePlacement({ top: m.top, right: m.left + m.width, width: m.width }, m.winW, size.w, size.h, true);
      const right = m.winW - at.right;
      // The bar ends before the pause button's reach (half a CSS px of rounding).
      if (!at.above) expect(right, name).toBeLessThanOrEqual(box(m, l.pause, l.pause.hit).left + 0.5);
      expect(at.top + size.h, name).toBeLessThan(box(m, l.focus).top);
      expect(chromeInset(true), name).toBeGreaterThanOrEqual(4);
    }
  });

  it('prompts and the boss intro stay between the pad and JUMP', () => {
    Display.reset(true);
    const hud = new Hud();
    const story = new StoryOverlay();
    for (const { name, m, l } of windows) {
      Viewport.use(m);
      expect(touchLayout()).toEqual(l);
      for (const key of ['enemy', 'spindash', 'speed']) {
        Prompts.reset();
        Prompts.show(key);
        const { lines, x, width, y } = hud.promptBox();
        const w = Math.max(...lines.map((line) => measure(line, 'outline')));
        const text = new Rect2(x + (width - w) / 2, y, w, 11 * lines.length);
        expect(lines.join(' '), name).toBe(hud.promptText());
        expect(text.end.y, name).toBeLessThanOrEqual(VIEW_H);
        for (const [what, c] of controls(l)) expect(far(c, text), `${key} and ${what} at ${name}`).toBeGreaterThan(c.radius);
      }
      // The line that names the rival, however long.
      const race = new Rect2(0, RACE_Y, VIEW_W, 11);
      expect(race.y).toBeGreaterThanOrEqual(TOUCH_LIVES_POSITION.y + 18);
      for (const [what, c] of controls(l)) expect(far(c, race), `race line and ${what} at ${name}`).toBeGreaterThan(c.radius);
      for (const line of BOSSES.flatMap((id) => bossIntro(id.slice(5)))) {
        story.showLow([line], 2);
        const panel = story.panel();
        expect(panel.x, name).toBeGreaterThanOrEqual(0);
        expect(panel.end.x, name).toBeLessThanOrEqual(VIEW_W);
        for (const [what, c] of controls(l)) expect(far(c, panel), `intro and ${what} at ${name}`).toBeGreaterThan(c.radius);
      }
    }
    hud.free();
    story.free();
  });

  it("the overlay canvas continues the game's pixel grid over the whole window", () => {
    for (const { name, m } of windows) {
      const g = overlayGrid(m);
      const sx = m.width / VIEW_W;
      const sy = m.height / VIEW_H;
      expect(m.left - g.left * sx, name).toBeLessThanOrEqual(0);
      expect(m.top - g.top * sy, name).toBeLessThanOrEqual(0);
      expect(m.left + (g.cols - g.left) * sx, name).toBeGreaterThanOrEqual(m.winW - 1e-6);
      expect(m.top + (g.rows - g.top) * sy, name).toBeGreaterThanOrEqual(m.winH - 1e-6);
      expect(g.cols * g.rows, name).toBeLessThan(400_000);
    }
  });

  it('the D-pad clears Sproto at the start of every act and arena', async () => {
    registerCoreTypes();
    registerEnemies();
    registerObjects();
    registerSetPieces();
    registerLevelScenes();
    registerNewContent();
    registerBosses();
    const pads = [touchLayout().pad, ...windows.map((w) => w.l.pad)];
    for (const zone of ZONES) {
      for (const stage of [1, 2, 3]) {
        SceneRouter.zoneId = zone;
        SceneRouter.stage = stage;
        GameState.startLevel(zone, stage);
        const root = (await Scenes.factory(ZoneRegistry.stagePath(zone, stage))!()) as LevelRoot;
        root.useSceneRouter = false;
        tree.changeSceneNow(() => root);
        step(30);
        const view = root.camera!.viewRect();
        const p = root.player!;
        const sproto = Rect2.centered(p.globalPosition.sub(view.position), p.getRadii().mul(2));
        for (const pad of pads) expect(far(pad, sproto), `${zone} stage ${stage}, pad at ${pad.center.x}`).toBeGreaterThan(pad.radius + 2);
      }
    }
    SceneRouter.zoneId = '';
    GameState.resetGame();
  }, 60_000);
});

it('a point is measured from the corner of the view', () => {
  const { m, l } = windows.find((w) => w.name === '844x390')!;
  expect(box(m, { center: Vec2.ZERO, radius: 0, hit: 0 }).left).toBe(m.left);
  expect(l.pad.center.y).toBeLessThan(VIEW_H);
});
