// The "turn your device sideways" hint for touch devices held in portrait
// (from core/display.gd), and the display watcher: it runs every frame
// (processMode ALWAYS) and feeds input to Display so touch mode follows the
// device the player is using. While the hint covers a running act the pause
// menu opens under it, so the act waits; turning back shows that menu.
// Upright, a phone shows the game at less than its own size, so the words are
// large.

import { SceneRouter } from '../core/scene_router';
import { Color } from '../runtime/color';
import type { Gfx } from '../runtime/gfx';
import { ProcessMode, type InputEventLike } from '../runtime/node';
import { tree, VIEW_H, VIEW_W } from '../runtime/tree';
import { Rect2 } from '../runtime/vec2';
import { COLORS, drawCentered, UiLayer } from './common/theme';
import { Display } from './display';
import type { PauseMenu } from './pause/pause_menu';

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

  constructor() {
    super('RotateHint', OVERLAY_LAYER + 10);
    this.processMode = ProcessMode.ALWAYS;
    this.visible = false;
  }

  override process(): void {
    Display.observeDevice();
    const portrait = this.portraitOverride ?? Display.isPortrait();
    this.visible = Display.isTouch && portrait;
    // As on losing focus: not in menus, not when already paused, not under the feedback window.
    if (this.visible && SceneRouter.inGameplay() && !tree.paused && !tree.suspended) tree.getFirstNodeInGroup<PauseMenu>('pause_menu')?.openMenu();
  }

  override input(ev: InputEventLike): void {
    Display.noteEvent(ev);
    // The menu under the hint can't be read, so a finger does not reach it. Lifting still does.
    const phase = (ev as { pointerPhase?: string | null }).pointerPhase ?? 'down';
    if (this.visible && ev.kind === 'pointer' && ev.pressed && phase === 'down') ev.handled = true;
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
