// The options every menu offers besides its own: MAIN MENU (the title),
// HUB, CONTROLS (the controller settings screen, ui/controls) and FULL SCREEN
// (ui/fullscreen.ts; left out where the browser can't go full screen). SIGN IN
// is there only while the hub has something to sign in to. The screens place the
// items; this keeps the labels and actions the same everywhere.

import { HubClient } from '../../hub/hub_client';
import { Rect2 } from '../../runtime/vec2';
import { FullScreen } from '../fullscreen';
import type { MenuItem } from './menu';

export const MAIN_MENU_LABEL = 'MAIN MENU';
export const HUB_LABEL = 'HUB';
export const CONTROLS_LABEL = 'CONTROLS';

/** FULL SCREEN: ON/OFF, or null when the browser can't go full screen. */
export function fullScreenItem(rect = new Rect2()): MenuItem | null {
  if (!FullScreen.available()) return null;
  return { label: () => FullScreen.label(), rect, onSelect: () => FullScreen.toggle(), data: 'fullscreen' };
}

/** What the way to the hub's sign-in is called: a guest makes an account there, and keeps their things in it. */
export function signInLabel(): string {
  return HubClient.playsAsGuest ? 'CREATE ACCOUNT' : 'SIGN IN';
}

/** SIGN IN as a menu row. The hub bar's button is out of a gamepad's reach. */
export function signInItem(onSelect: () => void): MenuItem {
  return {
    label: signInLabel,
    rect: new Rect2(),
    get visible() {
      return HubClient.canSignIn;
    },
    onSelect,
  };
}

/** The labels of a menu's items, for tests and checks. */
export function menuLabels(items: readonly MenuItem[]): string[] {
  return items.filter((i) => i.visible !== false).map((i) => (typeof i.label === 'function' ? i.label() : i.label));
}
