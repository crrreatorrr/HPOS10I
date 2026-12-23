// Where the touch controls sit, in game pixels, for any window. Pure: the
// numbers come from Viewport.metrics alone.
//
// A phone is wider than the 424x240 view, so bars are left over at its sides,
// where thumbs rest. The controls move out into them (x below 0 or above 424)
// as far as they can while staying clear of the notch and corners (the safe
// area) and of the strip along the glass where a swipe means "back" to the
// phone. With no bars they sit over the lower corners of the game, low and
// left enough to clear Sproto where every act and arena starts him (screen x
// 96 and up). The HUD, the story line and the hub chrome read this layout to
// keep out from under the controls.

import { VIEW_W } from '../../runtime/tree';
import { Vec2 } from '../../runtime/vec2';
import { Viewport, type ViewMetrics } from '../viewport';

export interface Control {
  readonly center: Vec2;
  /** Half its drawn size. */
  readonly radius: number;
  /** A finger landing this close to the centre takes it. */
  readonly hit: number;
}

export interface TouchLayout {
  readonly pad: Control;
  readonly jump: Control;
  /** Only there while Time Focus is (touch_controls.ts). */
  readonly focus: Control;
  readonly pause: Control;
  /** Left and right edge of the part of the view no control covers, near the bottom. */
  readonly clear: readonly [number, number];
}

/** The least distance from a control to the edge of the glass (CSS px): past the swipe-back strip. */
export const GLASS_MARGIN = 24;
/** ...and to the edge of the safe area. */
export const SAFE_MARGIN = 6;

const PAD_RADIUS = 34;
const PAD_HIT = 56;
const JUMP_RADIUS = 25;
const JUMP_HIT = 50;
const FOCUS_RADIUS = 18;
const FOCUS_HIT = 21;
const PAUSE_HIT = 24;
export const PAUSE_SIZE = new Vec2(22, 18);

/** Furthest in a control ever sits (a window with no bars). */
const PAD_X = 48;
const PAD_Y = 186;
const JUMP_X = 370;
const JUMP_Y = 182;
const FOCUS_Y = 129;
const PAUSE_X = 404;
const PAUSE_Y = 18;
/** In a very wide bar a control stops this far outside the view: further out is only further from the thumb. */
const VIEW_GAP = 4;
/** Text keeps this far from the pad and JUMP. */
const TEXT_GAP = 10;
/** The view's own margin for text. */
const TEXT_EDGE = 6;

export function computeTouchLayout(m: ViewMetrics): TouchLayout {
  const right = m.left + m.width;
  const outerLeft = (Math.max(GLASS_MARGIN, m.insets.left + SAFE_MARGIN) - m.left) / m.scale;
  const outerRight = VIEW_W + (m.winW - Math.max(GLASS_MARGIN, m.insets.right + SAFE_MARGIN) - right) / m.scale;
  // Whole game pixels, rounded towards the view.
  const padX = Math.min(PAD_X, Math.max(-PAD_RADIUS - VIEW_GAP, Math.ceil(outerLeft + PAD_RADIUS)));
  const jumpX = Math.max(JUMP_X, Math.min(VIEW_W + JUMP_RADIUS + VIEW_GAP, Math.floor(outerRight - JUMP_RADIUS)));
  // One line down the right side: TIME FOCUS and pause end where JUMP does.
  const edge = jumpX + JUMP_RADIUS;
  return {
    pad: { center: new Vec2(padX, PAD_Y), radius: PAD_RADIUS, hit: PAD_HIT },
    jump: { center: new Vec2(jumpX, JUMP_Y), radius: JUMP_RADIUS, hit: JUMP_HIT },
    focus: { center: new Vec2(edge - FOCUS_RADIUS, FOCUS_Y), radius: FOCUS_RADIUS, hit: FOCUS_HIT },
    pause: { center: new Vec2(Math.max(PAUSE_X, edge - PAUSE_SIZE.x / 2), PAUSE_Y), radius: PAUSE_SIZE.x / 2, hit: PAUSE_HIT },
    clear: [Math.max(TEXT_EDGE, padX + PAD_RADIUS + TEXT_GAP), Math.min(VIEW_W - TEXT_EDGE, jumpX - JUMP_RADIUS - TEXT_GAP)],
  };
}

let current: TouchLayout | null = null;
let currentFor: ViewMetrics | null = null;

/** The layout for the window as it is now. */
export function touchLayout(): TouchLayout {
  if (!current || currentFor !== Viewport.metrics) {
    currentFor = Viewport.metrics;
    current = computeTouchLayout(currentFor);
  }
  return current;
}
