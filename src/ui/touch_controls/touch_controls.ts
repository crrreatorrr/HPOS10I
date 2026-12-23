// On-screen controls for phones and tablets. installUi() returns it as a
// global overlay; it shows itself only in touch mode, during gameplay, with
// the device held sideways. Display.touchModeChanged hides it on the first
// key, gamepad or mouse press and shows it again on the next touch (touch
// laptops). With ?touch a mouse is one finger instead (testing on a computer).
//
// Left: a D-pad (left/right run, down rolls/crouches/spin dashes, up looks).
// Right: one big JUMP button; above it TIME FOCUS, only while the Duelist
// cape offers it (gold while it runs, grey once used); top-right a small
// pause button, which on the pause menu resumes. layout.ts places them,
// outside the 424x240 view where the window leaves room. They are drawn on a
// canvas of their own over the page (overlay.ts), only when something
// changed; without a DOM (tests) on the game's canvas.
//
// Every finger is tracked on its own (pointer id), so holding right and
// tapping jump work together. A finger that lands on the pad keeps steering
// while it slides (left <-> right switches without lifting) until it moves
// well away. Sliding onto the pad or JUMP presses it; pause and TIME FOCUS
// take only a finger that lands on them. The node presses the normal input
// actions with Input.actionPress(action, 'touch'), exactly like a keyboard would.
//
// Letting go: when the game pauses or resumes, leaves gameplay or touch mode,
// the window changes shape or loses focus, or anything else calls
// Input.releaseAll() (the feedback window), every action is released and
// every finger forgotten: one still down does nothing until it lifts and
// lands again. A respawn is none of these, so a held pad runs on through it.

import { SceneRouter } from '../../core/scene_router';
import { TimeFocus, type FocusState } from '../../player/time_focus';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { Input, InputEvent, type Action } from '../../runtime/input';
import { radToDeg, TAU } from '../../runtime/math';
import { ProcessMode, type InputEventLike } from '../../runtime/node';
import { tree } from '../../runtime/tree';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { pixelDisc } from '../common/pixel_art';
import { drawText, UiLayer } from '../common/theme';
import { ControlsScreen } from '../controls/controls_screen';
import { Display } from '../display';
import type { PauseMenu } from '../pause/pause_menu';
import { Viewport, type ViewMetrics } from '../viewport';
import { PAUSE_SIZE, touchLayout, type Control, type TouchLayout } from './layout';
import { TouchOverlay } from './overlay';

export enum Zone {
  NONE,
  PAD,
  JUMP,
  FOCUS,
  PAUSE,
}

/** A finger anywhere left of this line (game pixels) and below ZONE_TOP is on the pad too... */
export const PAD_ZONE_RIGHT = 96;
/** ...and one right of this line is on JUMP. */
export const JUMP_ZONE_LEFT = 330;
export const ZONE_TOP = 104;
/** A finger already on the pad keeps steering until it is this far away. */
export const PAD_HOLD_RADIUS = 84;
export const PAD_DEAD_ZONE = 7;
/** Angle from horizontal (degrees): below MIN pure left/right, above MAX pure up/down, between both. */
export const PAD_DIAGONAL_MIN = 35;
export const PAD_DIAGONAL_MAX = 58;

/** A finger that slides out of a button is released once it is this much outside the hit area. */
export const LEAVE_MARGIN = 8;

const ALL_ACTIONS: readonly Action[] = ['move_left', 'move_right', 'move_up', 'move_down', 'jump', 'focus', 'pause'];

const COLOR_BASE = new Color(0.05, 0.06, 0.18, 0.4);
const COLOR_RIM = new Color(1, 1, 1, 0.5);
const COLOR_OUTLINE = new Color(0.06, 0.05, 0.14, 0.75);
const COLOR_ARM = new Color(0.24, 0.3, 0.6, 0.6);
const COLOR_PRESSED = new Color(1, 0.8, 0.22, 0.85);
const COLOR_ICON = new Color(1, 1, 1, 0.92);
const COLOR_JUMP = new Color(0.14, 0.2, 0.5, 0.55);
const COLOR_FOCUS = new Color(0.42, 0.16, 0.56, 0.65);
const COLOR_USED = new Color(0.2, 0.21, 0.28, 0.45);
const COLOR_USED_TEXT = new Color(0.62, 0.64, 0.72, 0.6);
const SOURCE = 'touch';

interface Finger {
  zone: Zone;
  pos: Vec2;
}

/** Directions for a finger on the pad, from its offset to the pad centre. */
export function padActions(offset: Vec2): Action[] {
  const out: Action[] = [];
  if (offset.length() < PAD_DEAD_ZONE) return out;
  const angle = radToDeg(Math.atan2(Math.abs(offset.y), Math.abs(offset.x)));
  if (angle < PAD_DIAGONAL_MAX) out.push(offset.x > 0 ? 'move_right' : 'move_left');
  if (angle > PAD_DIAGONAL_MIN) out.push(offset.y > 0 ? 'move_down' : 'move_up');
  return out;
}

export class TouchControls extends UiLayer {
  private fingers = new Map<number, Finger>();
  /** Every action this node holds down right now. */
  private held = new Set<Action>();
  private wasPaused = false;
  private overlay: TouchOverlay | null = null;
  private overlayTried = false;
  /** What the overlay shows now ('' = hidden). */
  private drawn = '';
  /** The window the fingers' positions were measured in. */
  private metrics = Viewport.metrics;
  private dom: { win: Window; doc: Document } | null = null;

  constructor() {
    super('TouchControls', 102);
    this.processMode = ProcessMode.ALWAYS;
    this.addToGroup('touch_controls');
    this.visible = TouchControls.isActive();
  }

  /** Shown and listening: touch mode, during gameplay, held sideways (else the rotate hint covers the screen). */
  static isActive(): boolean {
    return Display.isTouch && SceneRouter.inGameplay() && !Display.isPortrait();
  }

  /** Where the controls are now, in game pixels. */
  get layout(): TouchLayout {
    return touchLayout();
  }

  override enterTree(): void {
    Display.touchModeChanged.connect(this.settle, { owner: this });
    SceneRouter.sceneChanged.connect(this.settle, { owner: this });
    Viewport.changed.connect(this.settle, { owner: this });
    if (!this.dom && typeof window !== 'undefined' && typeof document !== 'undefined') {
      this.dom = { win: window, doc: document };
      window.addEventListener('blur', this.onAway);
      window.addEventListener('pagehide', this.onAway);
      document.addEventListener('visibilitychange', this.onAway);
    }
  }

  override exitTree(): void {
    this.releaseAll();
    Display.touchModeChanged.disconnect(this.settle);
    SceneRouter.sceneChanged.disconnect(this.settle);
    Viewport.changed.disconnect(this.settle);
    this.dom?.win.removeEventListener('blur', this.onAway);
    this.dom?.win.removeEventListener('pagehide', this.onAway);
    this.dom?.doc.removeEventListener('visibilitychange', this.onAway);
    this.dom = null;
    this.overlay?.remove();
    this.overlay = null;
    this.overlayTried = false;
    this.drawn = '';
  }

  override process(): void {
    this.settle();
    this.redraw();
  }

  override input(ev: InputEventLike): void {
    if (ev.kind !== 'pointer' || !ev.pointer) return;
    // A real touch while in keyboard mode counts at once: touch mode switches on this same event.
    if (!Display.isTouch && SceneRouter.inGameplay()) Display.noteEvent(ev);
    this.settle();
    if (!this.visible) return;
    const id = ev instanceof InputEvent ? ev.pointerId : 0;
    const phase = ev instanceof InputEvent ? ev.pointerPhase : ev.pressed ? 'down' : 'up';
    if (phase === 'down') {
      this.fingers.set(id, { zone: this.zoneAt(ev.pointer, true), pos: ev.pointer });
    } else if (phase === 'up') {
      this.fingers.delete(id); // lifted or cancelled
    } else {
      const finger = this.fingers.get(id);
      if (!finger) return; // forgotten by a release, or a mouse moving with no button down
      finger.pos = ev.pointer;
      finger.zone = this.zoneAfterSlide(finger.zone, ev.pointer);
    }
    this.sync();
  }

  private readonly onAway = (): void => this.releaseAll();

  /** Lets go of everything if the game moved on since the last look (see the top of this file). */
  private readonly settle = (): void => {
    const active = TouchControls.isActive();
    const paused = tree.paused;
    const metrics = Viewport.metrics;
    // Somebody else emptied Input: what is held here is no longer held there.
    const dropped = [...this.held].some((a) => !Input.isActionHeldNow(a));
    const moved = !sameWindow(metrics, this.metrics);
    if ((!active && this.visible) || paused !== this.wasPaused || moved || dropped) this.releaseAll();
    this.visible = active;
    this.wasPaused = paused;
    this.metrics = metrics;
  };

  /** Releases everything this node holds and forgets every finger. */
  releaseAll(): void {
    this.fingers.clear();
    this.sync();
  }

  /** Actions currently held by touch (tests and debugging). */
  heldActions(): Action[] {
    return [...this.held];
  }

  fingerZone(id: number): Zone {
    return this.fingers.get(id)?.zone ?? Zone.NONE;
  }

  /** What TIME FOCUS shows: 'off' leaves it out (its place is then part of JUMP). */
  focusState(): FocusState {
    return TimeFocus.state();
  }

  /** Which control a finger at `pos` belongs to; `landed`: it just came down there (it did not slide in). */
  zoneAt(pos: Vec2, landed: boolean): Zone {
    const l = this.layout;
    if (ControlsScreen.blocking()) return Zone.NONE;
    if (landed && on(l.pause, pos)) return Zone.PAUSE;
    if (tree.paused) return Zone.NONE;
    if (this.focusState() !== 'off' && on(l.focus, pos)) return landed ? Zone.FOCUS : Zone.NONE;
    if (this.inJump(pos, 0)) return Zone.JUMP;
    if (this.inPad(pos)) return Zone.PAD;
    return Zone.NONE;
  }

  private zoneAfterSlide(zone: Zone, pos: Vec2): Zone {
    const l = this.layout;
    switch (zone) {
      case Zone.PAD:
        if (pos.distanceTo(l.pad.center) <= PAD_HOLD_RADIUS || this.inPad(pos)) return Zone.PAD;
        break;
      case Zone.JUMP:
        if (this.inJump(pos, LEAVE_MARGIN)) return Zone.JUMP;
        break;
      case Zone.FOCUS:
        if (on(l.focus, pos, LEAVE_MARGIN)) return Zone.FOCUS;
        break;
      case Zone.PAUSE:
        return on(l.pause, pos, LEAVE_MARGIN) ? Zone.PAUSE : Zone.NONE;
      default:
        break;
    }
    return this.zoneAt(pos, false);
  }

  private inPad(pos: Vec2): boolean {
    return on(this.layout.pad, pos) || (pos.x <= PAD_ZONE_RIGHT && pos.y >= ZONE_TOP);
  }

  private inJump(pos: Vec2, margin: number): boolean {
    return on(this.layout.jump, pos, margin) || (pos.x >= JUMP_ZONE_LEFT - margin && pos.y >= ZONE_TOP - margin);
  }

  /** Presses and releases actions so that exactly the wanted ones are held. */
  private sync(): void {
    const wanted = new Set<Action>();
    for (const finger of this.fingers.values()) {
      switch (finger.zone) {
        case Zone.PAD:
          for (const a of padActions(finger.pos.sub(this.layout.pad.center))) wanted.add(a);
          break;
        case Zone.JUMP:
          wanted.add('jump');
          break;
        case Zone.FOCUS:
          wanted.add('focus');
          break;
        case Zone.PAUSE:
          wanted.add('pause');
          break;
        default:
          break;
      }
    }
    for (const action of ALL_ACTIONS) {
      if (this.held.has(action) && !wanted.has(action)) {
        this.held.delete(action);
        Input.actionRelease(action, SOURCE);
      }
    }
    for (const action of ALL_ACTIONS) {
      if (wanted.has(action) && !this.held.has(action)) {
        this.held.add(action);
        Input.actionPress(action, SOURCE);
      }
    }
  }

  // --- Drawing (simple pixel shapes at native resolution, so they scale up crisp) ---

  /** Everything the picture depends on, as text ('' = nothing to show). */
  private look(): string {
    if (!this.visible || ControlsScreen.blocking()) return '';
    // Standing still without the pause menu (the next act waits for the hub): there is nothing to resume.
    if (tree.paused && tree.getFirstNodeInGroup<PauseMenu>('pause_menu')?.isOpen() === false) return '';
    const m = this.metrics;
    const where = [m.left, m.top, m.width, m.height, m.winW, m.winH, m.insets.left, m.insets.right].join();
    return tree.paused ? `paused ${this.held.has('pause')} ${where}` : `${[...this.held].sort().join()} ${this.focusState()} ${where}`;
  }

  /** The overlay canvas: made the first time there is something to show, redrawn when the look changed. */
  private redraw(): void {
    const look = this.look();
    if (look !== '' && !this.overlayTried) {
      this.overlayTried = true;
      this.overlay = TouchOverlay.create();
    }
    if (!this.overlay || look === this.drawn) return;
    this.drawn = look;
    if (look === '') this.overlay.hide();
    else this.overlay.draw(this.metrics, (g) => this.drawControls(g));
  }

  protected override paint(g: Gfx): void {
    if (!this.overlay && this.look() !== '') this.drawControls(g);
  }

  private drawControls(g: Gfx): void {
    // Over the pause menu only the way back: nothing sits on the menu.
    if (!tree.paused) {
      this.drawPad(g);
      this.drawJump(g);
      this.drawFocus(g);
    }
    this.drawPause(g, tree.paused);
  }

  private drawPad(g: Gfx): void {
    const { center: c, radius } = this.layout.pad;
    pixelDisc(g, c.x, c.y, radius, COLOR_BASE);
    g.arc(c, radius, 0, TAU, COLOR_RIM);
    const arm = 9;
    const reach = radius - 5;
    // Dark outline under the cross, then the cross, then the pressed arms.
    g.rect(c.x - reach - 1, c.y - arm - 1, reach * 2 + 2, arm * 2 + 2, COLOR_OUTLINE);
    g.rect(c.x - arm - 1, c.y - reach - 1, arm * 2 + 2, reach * 2 + 2, COLOR_OUTLINE);
    g.rect(c.x - reach, c.y - arm, reach * 2, arm * 2, COLOR_ARM);
    g.rect(c.x - arm, c.y - reach, arm * 2, reach * 2, COLOR_ARM);
    const arms: [Action, Rect2][] = [
      ['move_left', new Rect2(c.x - reach, c.y - arm, reach - arm, arm * 2)],
      ['move_right', new Rect2(c.x + arm, c.y - arm, reach - arm, arm * 2)],
      ['move_up', new Rect2(c.x - arm, c.y - reach, arm * 2, reach - arm)],
      ['move_down', new Rect2(c.x - arm, c.y + arm, arm * 2, reach - arm)],
    ];
    for (const [action, r] of arms) if (this.held.has(action)) g.rectR(r, COLOR_PRESSED);
    const tip = reach - 4;
    this.arrow(g, c.add(new Vec2(-tip, 0)), Vec2.LEFT);
    this.arrow(g, c.add(new Vec2(tip, 0)), Vec2.RIGHT);
    this.arrow(g, c.add(new Vec2(0, -tip)), Vec2.UP);
    this.arrow(g, c.add(new Vec2(0, tip)), Vec2.DOWN);
  }

  private drawJump(g: Gfx): void {
    const pressed = this.held.has('jump');
    const c = this.drawButton(g, this.layout.jump, pressed, pressed ? COLOR_PRESSED : COLOR_JUMP);
    drawText(g, 'JUMP', c.x - 30, c.y - 4, 'hudValue', { align: 'center', width: 60, color: COLOR_ICON });
  }

  private drawFocus(g: Gfx): void {
    const state = this.focusState();
    if (state === 'off') return;
    const used = state === 'used';
    const pressed = this.held.has('focus') && !used;
    const c = this.drawButton(g, this.layout.focus, pressed, used ? COLOR_USED : pressed || state === 'active' ? COLOR_PRESSED : COLOR_FOCUS);
    const color = used ? COLOR_USED_TEXT : COLOR_ICON;
    drawText(g, 'TIME', c.x - 20, c.y - 8, 'label', { align: 'center', width: 40, color });
    drawText(g, 'FOCUS', c.x - 20, c.y + 1, 'label', { align: 'center', width: 40, color });
  }

  /** A round button, one pixel lower while pressed. Returns its centre as drawn. */
  private drawButton(g: Gfx, button: Control, pressed: boolean, fill: Color): Vec2 {
    const c = pressed ? button.center.add(new Vec2(0, 1)) : button.center;
    pixelDisc(g, c.x, c.y, button.radius + 1, COLOR_OUTLINE);
    pixelDisc(g, c.x, c.y, button.radius, fill);
    g.arc(c, button.radius, 0, TAU, COLOR_RIM);
    g.arc(c, button.radius - 3, 0, TAU, new Color(1, 1, 1, 0.18));
    return c;
  }

  private drawPause(g: Gfx, paused: boolean): void {
    const pressed = this.held.has('pause');
    const c = this.layout.pause.center;
    const rect = Rect2.centered(c, PAUSE_SIZE);
    g.rectR(rect.grow(1), COLOR_OUTLINE);
    g.rectR(rect, pressed ? COLOR_PRESSED : COLOR_JUMP);
    g.rectR(rect, COLOR_RIM, false, 1);
    if (paused) {
      // A "play" triangle: tap again to resume.
      g.polygon([c.add(new Vec2(-3, -5)), c.add(new Vec2(4, 0)), c.add(new Vec2(-3, 5))], COLOR_ICON);
    } else {
      g.rect(c.x - 5, c.y - 5, 3, 10, COLOR_ICON);
      g.rect(c.x + 2, c.y - 5, 3, 10, COLOR_ICON);
    }
  }

  private arrow(g: Gfx, tip: Vec2, dir: Vec2): void {
    const side = new Vec2(-dir.y, dir.x);
    const back = tip.sub(dir.mul(5));
    g.polygon([tip, back.add(side.mul(5)), back.sub(side.mul(5))], COLOR_ICON);
  }
}

/** Whether a finger at `pos` is on a control (or within `margin` of it). */
function on(control: Control, pos: Vec2, margin = 0): boolean {
  return pos.distanceTo(control.center) <= control.hit + margin;
}

/** The same canvas box in the same window: no control moved. */
function sameWindow(a: ViewMetrics, b: ViewMetrics): boolean {
  if (a === b) return true;
  const canvas = a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
  return canvas && a.winW === b.winW && a.winH === b.winH && a.insets.left === b.insets.left && a.insets.right === b.insets.right;
}
