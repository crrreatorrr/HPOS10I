// The "turn your device sideways" hint for touch devices held in portrait
// (from core/display.gd), and the display watcher: it runs every frame
// (processMode ALWAYS) and feeds input to Display so touch mode follows the
// device the player is using. While the hint covers a running act the pause
// menu opens under it, so the act waits; turning back shows that menu.
// Upright, a phone shows the game at less than its own size, so the words are
// large.
//
// Nobody can read what is under the hint, so no finger reaches it, on any
// screen: the hint sees every event first (inputPriority) and keeps the
// pointers that land on it until they lift, also when the phone is turned
// before that. A finger already down when the hint comes up lifts there and
// then, on no button. Keys and gamepad buttons pass: the first one leaves
// touch mode, which puts the hint away.

import { SceneRouter } from '../core/scene_router';
import { Color } from '../runtime/color';
import type { Gfx } from '../runtime/gfx';
import { InputEvent } from '../runtime/input';
import { ProcessMode, type InputEventLike } from '../runtime/node';
import { tree, VIEW_H, VIEW_W } from '../runtime/tree';
import { Rect2 } from '../runtime/vec2';
import { COLORS, drawCentered, UiLayer } from './common/theme';
import { Display } from './display';
import type { PauseMenu } from './pause/pause_menu';
import { AWAY } from './pointer_input';

const OVERLAY_LAYER = 100;
const SHADE = new Color(0.07, 0.08, 0.12, 0.92);
const SCREEN = new Color(0.12, 0.15, 0.3);
export const ROTATE_LINES: readonly string[] = ['TURN YOUR DEVICE', 'SIDEWAYS TO PLAY'];
const TEXT_SCALE = 3;
const TEXT_Y = 128;
const LINE_STEP = 40;
/** The picture of a phone lying on its side, over the words. */
const PHONE = new Rect2(160, 48, 104, 56);

export class RotateHint extends UiLayer {
  /** Tests (and the boot code) can force the orientation; null = read the window. */
  portraitOverride: boolean | null = null;
  /** The pointers down in the game. */
  private readonly inGame = new Set<number>();
  /** The pointers that are the hint's until they lift. */
  private readonly taken = new Set<number>();

  constructor() {
    super('RotateHint', OVERLAY_LAYER + 10);
    this.processMode = ProcessMode.ALWAYS;
    this.inputPriority = 1;
    this.visible = false;
  }

  override process(): void {
    Display.observeDevice();
    this.visible = this.covers();
    // Before the menu below stops the act, which then hears nothing.
    if (this.visible) this.takeFingers();
    // As on losing focus: not in menus, not when already paused, not under the feedback window.
    if (this.visible && SceneRouter.inGameplay() && !tree.paused && !tree.suspended) tree.getFirstNodeInGroup<PauseMenu>('pause_menu')?.openMenu();
  }

  /** Whether the hint belongs over the screen as the phone is held now (`visible`: as last drawn). */
  private covers(): boolean {
    return Display.isTouch && (this.portraitOverride ?? Display.isPortrait());
  }

  override input(ev: InputEventLike): void {
    Display.noteEvent(ev);
    if (ev.kind !== 'pointer') return;
    // Still on the screen, though the phone is sideways by now or this click puts it away; or about to
    // come up, by the turn or by this very finger.
    const covered = this.visible || this.covers();
    if (covered) this.takeFingers();
    const id = ev instanceof InputEvent ? ev.pointerId : 0;
    const phase = ev instanceof InputEvent ? ev.pointerPhase : ev.pressed ? 'down' : 'up';
    if (phase === 'down') {
      if (covered) this.taken.add(id);
      else {
        this.taken.delete(id);
        this.inGame.add(id);
      }
    }
    if (this.taken.has(id)) ev.handled = true;
    if (phase === 'up') {
      this.taken.delete(id);
      this.inGame.delete(id);
    }
  }

  /** What is down in the game lifts there, on no button, and is the hint's from now on. */
  private takeFingers(): void {
    for (const id of this.inGame) {
      this.inGame.delete(id);
      this.tree.dispatchInput(new InputEvent('pointer', [], false, false, null, AWAY, id, 'up', true));
      this.taken.add(id);
    }
  }

  protected override paint(g: Gfx): void {
    g.rect(0, 0, VIEW_W, VIEW_H, SHADE);
    g.rect(PHONE.x, PHONE.y, PHONE.w, PHONE.h, COLORS.gold);
    const glass = PHONE.grow(-5);
    g.rect(glass.x, glass.y, glass.w, glass.h, SCREEN);
    g.rect(PHONE.right - 4, PHONE.center.y - 6, 2, 12, SCREEN);
    ROTATE_LINES.forEach((line, i) => drawCentered(g, line, TEXT_Y + i * LINE_STEP, 'hudValue', { scale: TEXT_SCALE }));
  }
}
