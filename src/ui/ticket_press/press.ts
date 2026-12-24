// The Ticket Press: the machine the title, the zone select, the pause menu and
// their settings are printed on. TicketSheet is its paper strip with a list of
// options: three rows a page for keys, a pad or a mouse. In touch mode a page is
// four big boxes, two by two, with an arrow at each side of the paper to turn it,
// and a volume box has its own minus and plus: a finger needs about 40 CSS px,
// and on a small phone held sideways a game pixel is about 1.5.

import { ZoneRegistry } from '../../core/zone_registry';
import { assetImage } from '../../runtime/assets';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { InputEvent } from '../../runtime/input';
import type { InputEventLike } from '../../runtime/node';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { labelOf, type MenuItem, MenuList } from '../common/menu';
import type { ButtonState } from '../common/theme';
import { Fonts } from '../../runtime/font';
import { Display } from '../display';
import { isLevelItem, settingValue } from './settings';

export const COURSE_ART = 'assets/ui/ticket_press/course.png';
export const SHEET_ART = 'assets/ui/ticket_press/sheet.png';
export const STAMP_ART = 'assets/ui/ticket_press/stamps.png';

export interface Stamp { zoneId: string; act: number; }
const courseWindow = [122,121, 127,77, 138,71, 144,65, 201,63, 214,76, 220,76, 230,63, 293,64, 303,71, 308,73, 308,119, 251,117, 182,117];
const sheetWindow = [88,80, 90,58, 106,55, 113,51, 195,51, 208,59, 215,60, 227,51, 308,51, 322,54, 331,58, 334,80, 251,78, 175,78];
const zones = ZoneRegistry.allZones();

export function drawStamp(g: Gfx, stamp: Stamp | undefined, sheet = false): void {
  if (!stamp) return;
  const row = zones.findIndex(z => z.id === stamp.zoneId);
  const col = stamp.act - 1;
  if (row < 0 || col < 0 || col > 2 || (row === 0 && col === 0)) return;
  const img = assetImage(STAMP_ART);
  if (!img) return;
  const path = sheet ? sheetWindow : courseWindow;
  const box = sheet ? new Rect2(87, 49, 248, 33) : new Rect2(120, 61, 190, 62);
  const ctx = g.ctx;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(path[0]!, path[1]!);
  for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i]!, path[i + 1]!);
  ctx.closePath();
  ctx.clip();
  g.texture(img, box.position, { region: new Rect2(col * 240, row * 80, 240, 80), size: box.size });
  ctx.restore();
}

const INK = Color.hex('17112f');
const RED = Color.hex('b61a31');
const PAPER = Color.hex('ffdb71');
const LIGHT = Color.hex('fff4af');
const WHITE = Color.hex('fff9e1');
const BLUE = Color.hex('181d53');
const FADED = Color.hex('78563b');
const HELD = Color.hex('ffb93a');
const BRIGHT = Color.hex('e8303c');

export function pressArt(g: Gfx, path: string): void {
  const img = assetImage(path);
  if (img) g.texture(img, Vec2.ZERO);
  else g.rect(0, 0, 424, 240, BLUE);
}

/** The machine's upright squeeze while it is being drawn (machine()). */
let squeeze = 1;

/**
 * Solid, shadow-free ink for the paper and enamel plates, centred on `box`. The letters keep their
 * full height on whole pixels: squeezed with the art they would lose rows of pixels.
 */
export function print(g: Gfx, text: string, box: Rect2, large = false, align: 'left' | 'center' | 'right' = 'center', color = INK): void {
  const face = Fonts.ink;
  const scaleY = large ? 2 : 1;
  const scaleX = large ? Math.min(2, box.w / Math.max(1, face.measure(text))) : 1;
  const y = Math.floor((box.y + box.h / 2) * squeeze - (face.lineHeight * scaleY) / 2) + 1;
  g.ctx.save();
  g.ctx.scale(1, 1 / squeeze);
  g.ctx.translate(box.x, y);
  g.ctx.scale(scaleX, scaleY);
  face.draw(g, text, Vec2.ZERO, color, align, box.w / scaleX);
  g.ctx.restore();
}

export function focusMarks(g: Gfx, r: Rect2, state: ButtonState): void {
  if (state !== 'focus' && state !== 'pressed') return;
  const color = state === 'pressed' ? PAPER : WHITE;
  for (const x of [r.x, r.right - 1]) for (const y of [r.y, r.bottom - 1]) {
    const right = x === r.x;
    const top = y === r.y;
    g.rect(right ? x : x - 6, y, 7, 2, INK);
    g.rect(x, top ? y : y - 5, 2, 6, INK);
    g.rect(right ? x : x - 6, y, 7, 1, color);
    g.rect(x, top ? y : y - 5, 1, 6, color);
  }
}

export const COURSE_HEIGHT = 219;
const SHEET_HEIGHT = 227;
/** A line of the footer in px, and how many a sheet's footer has room for. */
export const FOOTER_W = 414;
export const FOOTER_LINES = 2;

export function machine(g: Gfx, height: number, draw: () => void): void {
  g.ctx.save();
  squeeze = height / 240;
  g.ctx.scale(1, squeeze);
  draw();
  squeeze = 1;
  g.ctx.restore();
}

/** Convert a letterbox-free canvas hit back to the illustrated machine's coordinates. */
export function machineEvent(ev: InputEventLike, height: number): InputEventLike {
  if (!ev.pointer) return ev;
  const p = new Vec2(ev.pointer.x, ev.pointer.y * 240 / height);
  if (ev instanceof InputEvent) return new InputEvent(ev.kind, ev.actions, ev.pressed, ev.echo, ev.code, p, ev.pointerId, ev.pointerPhase, ev.touch);
  return { ...ev, pointer: p };
}

export function footer(g: Gfx, top: number, left: string, right = '', second = ''): void {
  g.rect(0, top, 424, 240 - top, BLUE);
  g.rect(0, top, 424, 1, PAPER);
  Fonts.small.draw(g, left, new Vec2(5, top + 2), WHITE, right ? 'left' : 'center', FOOTER_W);
  if (right) Fonts.small.draw(g, right, new Vec2(5, top + 2), PAPER, 'right', FOOTER_W);
  if (second) Fonts.small.draw(g, second, new Vec2(2, top + 11), WHITE, 'center', 420);
}

const ROWS = 3;
const PREV = new Rect2(86, 95, 32, 15);
const NEXT = new Rect2(306, 95, 32, 15);
/** Touch mode: a page of 2 x 2 boxes between two arrows as tall as the page. */
const BOXES = 4;
const BOX_X = [92, 213] as const;
const BOX_Y = [97, 129] as const;
const BOX_W = 119;
const BOX_H = 31;
const TOUCH_PREV = new Rect2(38, 97, 50, 63);
const TOUCH_NEXT = new Rect2(336, 97, 50, 63);
/** The minus and plus at the two ends of a volume box. */
const STEP_W = 32;
const LEVER = new Rect2(50, 184, 238, 52);
const HANDLE = new Rect2(195, 160, 94, 39);
const SETTINGS = new Rect2(292, 173, 66, 48);
const HUB = new Rect2(358, 173, 65, 48);

export type SheetAction = 'prev' | 'next' | 'lever' | 'settings' | 'hub';
export interface SheetView {
  menu: MenuList;
  title: string;
  context: string;
  stamp?: Stamp;
  lever: string;
  hint?: string;
  note?: string;
  order?: number[];
  action: (key: SheetAction) => void;
}

/** A finger on a volume box: which one, and on its minus (-1), its plus (1) or between them (0). */
interface StepHold { index: number; step: number; }

/** The minus (-1), the plus (1) or the middle (0) of a volume box. */
export function levelPart(box: Rect2, x: number): number {
  return x < box.x + STEP_W ? -1 : x >= box.right - STEP_W ? 1 : 0;
}

/** A strip advances through the full list a page at a time; off-strip rows remain reachable by keyboard. */
export class TicketSheet {
  private held = new Map<number, SheetAction>();
  private steps = new Map<number, StepHold>();
  private pageSize(): number { return Display.isTouch ? BOXES : ROWS; }
  private pages(v: SheetView): number { return Math.ceil(this.order(v).length / this.pageSize()); }
  /** The page arrows as they are now, in the machine's coordinates. */
  private arrows(): { prev: Rect2; next: Rect2 } {
    return Display.isTouch ? { prev: TOUCH_PREV, next: TOUCH_NEXT } : { prev: PREV, next: NEXT };
  }
  private order(v: SheetView): number[] { return v.order ?? v.menu.items.map((_, i) => i).filter(i => v.menu.items[i]!.visible !== false); }
  private page(v: SheetView): number { return Math.floor(Math.max(0, this.order(v).indexOf(v.menu.focus)) / this.pageSize()); }

  reset(): void { this.held.clear(); this.steps.clear(); }

  /** Everything a finger or the mouse can hit now, in game pixels (tests, checks). */
  targets(v: SheetView): { name: string; rect: Rect2 }[] {
    this.layout(v);
    const k = SHEET_HEIGHT / 240;
    const onScreen = (r: Rect2) => new Rect2(r.x, r.y * k, r.w, r.h * k);
    const { prev, next } = this.arrows();
    const out: { name: string; rect: Rect2 }[] = [{ name: 'settings', rect: onScreen(SETTINGS) }, { name: 'hub', rect: onScreen(HUB) }];
    if (this.pages(v) > 1) out.push({ name: 'prev', rect: onScreen(prev) }, { name: 'next', rect: onScreen(next) });
    for (const it of v.menu.items) {
      const r = it.rect;
      if (!r.w) continue;
      if (Display.isTouch && isLevelItem(it)) {
        out.push({ name: `${labelOf(it)} -`, rect: onScreen(new Rect2(r.x, r.y, STEP_W, r.h)) });
        out.push({ name: `${labelOf(it)} +`, rect: onScreen(new Rect2(r.right - STEP_W, r.y, STEP_W, r.h)) });
      } else out.push({ name: labelOf(it), rect: onScreen(r) });
    }
    out.push({ name: 'lever', rect: onScreen(LEVER) }, { name: 'lever', rect: onScreen(HANDLE) });
    return out;
  }

  turn(v: SheetView, step: number): void {
    const order = this.order(v);
    const size = this.pageSize();
    const pages = this.pages(v);
    for (let hop = 1; hop <= pages; hop++) {
      const page = (this.page(v) + step * hop + pages) % pages;
      const index = order.slice(page * size, (page + 1) * size).find((i) => v.menu.isUsable(i));
      if (index !== undefined) { v.menu.setFocus(index); return; }
    }
  }

  layout(v: SheetView): void {
    const order = this.order(v);
    const size = this.pageSize();
    const start = this.page(v) * size;
    v.menu.items.forEach((it) => { it.rect = new Rect2(); });
    order.slice(start, start + size).forEach((index, i) => {
      v.menu.items[index]!.rect = Display.isTouch
        ? new Rect2(BOX_X[i % 2]!, BOX_Y[i >> 1]!, BOX_W, BOX_H)
        : new Rect2(91, 110 + i * 16, 241, 16);
    });
  }

  input(ev: InputEventLike, v: SheetView): void {
    this.layout(v);
    ev = machineEvent(ev, SHEET_HEIGHT);
    if (ev.kind !== 'pointer' || !ev.pointer || v.menu.isSettling()) return;
    const id = ev instanceof InputEvent ? ev.pointerId : 0;
    const phase = ev instanceof InputEvent ? ev.pointerPhase : ev.pressed ? 'down' : 'up';
    const pages = this.pages(v);
    const { prev, next } = this.arrows();
    if (this.stepLevel(v, ev.pointer, id, phase)) return;
    const hit = pages > 1 && prev.hasPoint(ev.pointer) ? 'prev'
      : pages > 1 && next.hasPoint(ev.pointer) ? 'next' : (LEVER.hasPoint(ev.pointer) || HANDLE.hasPoint(ev.pointer)) ? 'lever'
      : SETTINGS.hasPoint(ev.pointer) ? 'settings' : HUB.hasPoint(ev.pointer) ? 'hub' : undefined;
    if (phase === 'down') {
      this.held.delete(id);
      if (hit) this.held.set(id, hit);
    }
    if (phase === 'up') {
      const was = this.held.get(id);
      this.held.delete(id);
      if (hit && was === hit) {
        if (hit === 'prev' || hit === 'next') this.turn(v, hit === 'prev' ? -1 : 1);
        else v.action(hit);
        return;
      }
    }
    v.menu.handleEvent(ev);
  }

  /** Touch mode: a volume box goes down by its minus and up by its plus. True when the finger is the box's. */
  private stepLevel(v: SheetView, at: Vec2, id: number, phase: string | null): boolean {
    if (!Display.isTouch) return false;
    const index = v.menu.itemAt(at);
    const item = v.menu.items[index];
    const on = item && isLevelItem(item) ? { index, step: levelPart(item.rect, at.x) } : null;
    if (phase === 'down') {
      this.steps.delete(id);
      if (!on) return false;
      v.menu.setFocus(on.index, on.step !== 0);
      this.steps.set(id, on);
      return true;
    }
    const was = this.steps.get(id);
    if (phase === 'up') this.steps.delete(id);
    if (!was) return false;
    if (phase === 'up' && on && was.index === on.index && was.step === on.step && on.step !== 0) {
      v.menu.setFocus(on.index, true);
      v.menu.step(on.step < 0 ? 'left' : 'right');
    }
    return true;
  }

  draw(g: Gfx, v: SheetView): void {
    this.layout(v);
    machine(g, SHEET_HEIGHT, () => this.drawMachine(g, v));
    const how = Display.isTouch ? (this.pages(v) > 1 ? 'TAP A BOX, OR AN ARROW FOR MORE' : 'TAP A BOX') : 'SELECT A ROW OR TURN THE PAGE';
    // A second line covers a little more of the machine's edge, where nothing is printed.
    const [first = '', second = ''] = Fonts.small.wrap(v.hint || v.note || how, FOOTER_W);
    footer(g, second ? COURSE_HEIGHT : SHEET_HEIGHT, first, '', second);
  }

  /** What an option is called on the paper. */
  private printedLabel(v: SheetView, it: MenuItem): string {
    const label = labelOf(it);
    if (it.data === 'fullscreen') return 'FULL SCREEN';
    if (v.title === 'PAUSED' && label === 'MAIN MENU') return 'LEAVE ACT';
    if (label === 'OPTIONS') return 'SETTINGS';
    return label === 'RESTART' ? 'RESTART CHECKPOINT' : label;
  }

  private drawMachine(g: Gfx, v: SheetView): void {
    pressArt(g, SHEET_ART);
    drawStamp(g, v.stamp, true);
    print(g, v.title, new Rect2(90, 80, 244, 18), true);
    if (Display.isTouch) this.drawBoxes(g, v);
    else this.drawRows(g, v);
    print(g, v.lever, new Rect2(80, 207, 165, 20), true);
    const { prev, next } = this.arrows();
    const chrome: Record<SheetAction, Rect2> = { prev, next, lever: LEVER, settings: SETTINGS, hub: HUB };
    for (const key of this.held.values()) focusMarks(g, chrome[key], 'pressed');
  }

  private drawRows(g: Gfx, v: SheetView): void {
    print(g, v.context, new Rect2(112, 95, 184, 15));
    const pages = this.pages(v);
    if (pages > 1) {
      print(g, '<', PREV);
      print(g, `${this.page(v) + 1}/${pages} >`, new Rect2(296, 95, 40, 15));
    }
    for (const [i, it] of v.menu.items.entries()) {
      const r = it.rect;
      if (!r.w) continue;
      const state = v.menu.stateOf(i);
      const focused = state === 'focus' || state === 'pressed';
      if (focused) {
        g.rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, state === 'pressed' ? PAPER : LIGHT);
        g.polygonXY([r.x + 3,r.y + 3,r.x + 10,r.y + 8,r.x + 3,r.y + 13], RED);
      }
      g.rect(r.x + 13, r.bottom - 1, r.w - 19, 1, focused ? RED : INK);
      const label = this.printedLabel(v, it);
      const value = settingValue(it);
      const ink = state === 'disabled' ? FADED : INK;
      print(g, label, new Rect2(r.x + 15, r.y, r.w - 24, r.h), false, 'left', ink);
      if (value) print(g, value, new Rect2(r.x, r.y, r.w - 6, r.h), false, 'right', ink);
    }
  }

  /** Touch mode: the page as four boxes, the option on one line and what it is set to under it. */
  private drawBoxes(g: Gfx, v: SheetView): void {
    const pages = this.pages(v);
    if (pages > 1) {
      print(g, `${this.page(v) + 1}/${pages}`, new Rect2(300, 82, 32, 14), false, 'right');
      pageArrow(g, TOUCH_PREV, -1);
      pageArrow(g, TOUCH_NEXT, 1);
    }
    for (const [i, it] of v.menu.items.entries()) {
      const r = it.rect;
      if (!r.w) continue;
      const state = v.menu.stateOf(i);
      const focused = state === 'focus' || state === 'pressed';
      const ink = state === 'disabled' ? FADED : INK;
      crispBox(g, r, focused ? RED : ink, state === 'pressed' ? HELD : focused ? LIGHT : PAPER, focused ? 2 : 1);
      const level = isLevelItem(it);
      if (level) {
        const held = [...this.steps.values()].find((s) => s.index === i)?.step ?? 0;
        stepButton(g, new Rect2(r.x, r.y, STEP_W, r.h), -1, held === -1);
        stepButton(g, new Rect2(r.right - STEP_W, r.y, STEP_W, r.h), 1, held === 1);
      }
      const text = level ? new Rect2(r.x + STEP_W, r.y, r.w - 2 * STEP_W, r.h) : r;
      const label = this.printedLabel(v, it);
      const value = settingValue(it);
      const lines = value ? [label, value] : Fonts.ink.wrap(label, r.w - 6).slice(0, 2);
      const lineH = 13;
      const top = r.y + (r.h - lines.length * lineH) / 2;
      lines.forEach((line, n) => print(g, line, new Rect2(text.x, top + n * lineH, text.w, lineH), false, 'center', n > 0 && value && focused ? RED : ink));
    }
  }
}

/** A filled box whose edges land on whole pixels of the squeezed machine. */
function crispRect(g: Gfx, r: Rect2, color: Color): void {
  const row = (y: number) => Math.round(y * squeeze) / squeeze;
  g.rect(r.x, row(r.y), r.w, row(r.bottom) - row(r.y), color);
}

/** The same with a border `line` screen pixels thick on all four sides. */
function crispBox(g: Gfx, r: Rect2, border: Color, fill: Color, line = 1): void {
  crispRect(g, r, border);
  const y0 = Math.round(r.y * squeeze) + line;
  const y1 = Math.round(r.bottom * squeeze) - line;
  g.rect(r.x + line, y0 / squeeze, r.w - 2 * line, (y1 - y0) / squeeze, fill);
}

function stepButton(g: Gfx, r: Rect2, step: number, held: boolean): void {
  crispBox(g, r.grow(-3), held ? RED : INK, held ? HELD : LIGHT);
  const c = r.center;
  crispRect(g, new Rect2(c.x - 5, c.y - 1.5, 10, 3), RED);
  if (step > 0) crispRect(g, new Rect2(c.x - 1.5, c.y - 5, 3, 10), RED);
}

/** The course's red page arrow, drawn over the punched edge of the paper. */
function pageArrow(g: Gfx, r: Rect2, dir: number): void {
  const cy = r.center.y;
  const arrow = (x: number, w: number, h: number, color: Color) =>
    g.polygonXY([x + (dir * w) / 2, cy, x - (dir * w) / 2, cy - h / 2, x - (dir * w) / 2, cy + h / 2], color);
  const x = dir < 0 ? r.right - 15 : r.x + 15;
  arrow(x, 29, 46, INK);
  arrow(x, 24, 38, WHITE);
  arrow(x, 20, 32, RED);
  // Lit from above, like the painted ones.
  g.polygonXY([x + dir * 10, cy, x - dir * 10, cy, x - dir * 10, cy - 16], BRIGHT);
}
