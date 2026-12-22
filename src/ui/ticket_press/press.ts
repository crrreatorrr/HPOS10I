import { ZoneRegistry } from '../../core/zone_registry';
import { assetImage } from '../../runtime/assets';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { InputEvent } from '../../runtime/input';
import type { InputEventLike } from '../../runtime/node';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { labelOf, MenuList } from '../common/menu';
import type { ButtonState } from '../common/theme';
import { Fonts } from '../../runtime/font';
import { settingValue } from './settings';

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
  if (ev instanceof InputEvent) return new InputEvent(ev.kind, ev.actions, ev.pressed, ev.echo, ev.code, p, ev.pointerId, ev.pointerPhase);
  return { ...ev, pointer: p };
}

export function footer(g: Gfx, top: number, left: string, right = '', second = ''): void {
  g.rect(0, top, 424, 240 - top, BLUE);
  g.rect(0, top, 424, 1, PAPER);
  Fonts.small.draw(g, left, new Vec2(5, top + 2), WHITE, right ? 'left' : 'center', 414);
  if (right) Fonts.small.draw(g, right, new Vec2(5, top + 2), PAPER, 'right', 414);
  if (second) Fonts.small.draw(g, second, new Vec2(2, top + 11), WHITE, 'center', 420);
}

const ROWS = 3;
const PREV = new Rect2(86, 95, 32, 15);
const NEXT = new Rect2(306, 95, 32, 15);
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

/** A three-line strip advances through the full list; off-strip rows remain reachable by keyboard. */
export class TicketSheet {
  private held = new Map<number, SheetAction>();
  private order(v: SheetView): number[] { return v.order ?? v.menu.items.map((_, i) => i).filter(i => v.menu.items[i]!.visible !== false); }
  private page(v: SheetView): number { return Math.floor(Math.max(0, this.order(v).indexOf(v.menu.focus)) / ROWS); }

  reset(): void { this.held.clear(); }

  turn(v: SheetView, step: number): void {
    const order = this.order(v);
    const pages = Math.ceil(order.length / ROWS);
    for (let hop = 1; hop <= pages; hop++) {
      const page = (this.page(v) + step * hop + pages) % pages;
      const index = order.slice(page * ROWS, (page + 1) * ROWS).find((i) => v.menu.isUsable(i));
      if (index !== undefined) { v.menu.setFocus(index); return; }
    }
  }

  layout(v: SheetView): void {
    const order = this.order(v);
    const start = this.page(v) * ROWS;
    v.menu.items.forEach((it) => { it.rect = new Rect2(); });
    order.slice(start, start + ROWS).forEach((index, row) => {
      v.menu.items[index]!.rect = new Rect2(91, 110 + row * 16, 241, 16);
    });
  }

  input(ev: InputEventLike, v: SheetView): void {
    this.layout(v);
    ev = machineEvent(ev, SHEET_HEIGHT);
    if (ev.kind !== 'pointer' || !ev.pointer || v.menu.isSettling()) return;
    const id = ev instanceof InputEvent ? ev.pointerId : 0;
    const phase = ev instanceof InputEvent ? ev.pointerPhase : ev.pressed ? 'down' : 'up';
    const pages = Math.ceil(this.order(v).length / ROWS);
    const hit = pages > 1 && PREV.hasPoint(ev.pointer) ? 'prev'
      : pages > 1 && NEXT.hasPoint(ev.pointer) ? 'next' : (LEVER.hasPoint(ev.pointer) || HANDLE.hasPoint(ev.pointer)) ? 'lever'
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

  draw(g: Gfx, v: SheetView): void {
    this.layout(v);
    machine(g, SHEET_HEIGHT, () => this.drawMachine(g, v));
    footer(g, SHEET_HEIGHT, v.hint || v.note || 'SELECT A ROW OR TURN THE PAGE');
  }

  private drawMachine(g: Gfx, v: SheetView): void {
    pressArt(g, SHEET_ART);
    drawStamp(g, v.stamp, true);
    print(g, v.title, new Rect2(90, 80, 244, 18), true);
    print(g, v.context, new Rect2(112, 95, 184, 15));
    const pages = Math.ceil(this.order(v).length / ROWS);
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
      let label = labelOf(it);
      if (v.title === 'PAUSED' && label === 'MAIN MENU') label = 'LEAVE ACT';
      if (label === 'OPTIONS') label = 'SETTINGS';
      if (label === 'RESTART') label = 'RESTART CHECKPOINT';
      if (it.data === 'fullscreen') label = 'FULL SCREEN';
      const value = settingValue(it);
      const ink = state === 'disabled' ? Color.hex('78563b') : INK;
      print(g, label, new Rect2(r.x + 15, r.y, r.w - 24, r.h), false, 'left', ink);
      if (value) print(g, value, new Rect2(r.x, r.y, r.w - 6, r.h), false, 'right', ink);
    }
    print(g, v.lever, new Rect2(80, 207, 165, 20), true);
    const chrome: Record<SheetAction, Rect2> = { prev: PREV, next: NEXT, lever: LEVER, settings: SETTINGS, hub: HUB };
    for (const key of this.held.values()) focusMarks(g, chrome[key], 'pressed');

  }
}
