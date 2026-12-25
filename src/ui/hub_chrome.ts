// The hub chrome: a small DOM bar over the top-right corner of the canvas, on
// every screen. It shows the hub Ticket balance (HubClient.ticketText(): the
// server balance, or '--' with no hub session) and a RETURN TO HUB button.
// The balance is display only: nothing here spends, exchanges or earns.
// When something went wrong with the hub, a notice sits before them
// (HubClient.hubNotice(): NOT CONNECTED, NOT SAVING, VISIT ENDED, SAVE NOT
// SYNCED, SAVE OFFLINE or SAVE FAILED), with what it means as its tooltip and accessible name.
// A click or tap on it shows that under the bar. A phone has no tooltips, so in touch mode a new
// notice also opens it once by itself, on the next menu (never over a run, and not over the title's question
// about this device's progress: then it opens once that is answered). It closes when a run starts.
// With nothing wrong the same place tells of a new item (NEW ITEM, in green): what it is and where it
// works opens by itself on every device, and the notice goes when the next run starts from that menu.
//
// SIGN IN (HubClient.canSignIn) takes a player without a session, a guest (CREATE ACCOUNT), or one
// whose session ended to the hub's sign-in and back. Like RETURN TO HUB it asks first mid-run (SIGN
// IN?). Where the bar has no room for both buttons beside the HUD, the counter makes way; in a run,
// where that is not enough, SIGN IN too (the pause menu's settings have it).
//
// RETURN TO HUB goes to the hub at once from the menus (title, zone select,
// game over, ending). Mid-run (SceneRouter.inGameplay()) it asks first,
// through the pause menu's EXIT TO HUB? page, because the act's tickets are
// banked only when it is cleared.
//
// CSS and DOM only (no art). It follows the canvas size and position. In touch
// mode it keeps left of the touch pause button (which sits beside the canvas
// where there is room, so the bar can go right up to the corner), and the
// button is higher (TOUCH_PAD) and takes taps from a little around it (TOUCH_REACH), never as far as the
// pause button. In a run on a phone held upright both buttons are away: what they ask would open under
// "TURN YOUR DEVICE SIDEWAYS" (rotate_hint.ts). When the canvas is so
// narrow that the bar (its font never goes under 10 px) would reach over the
// HUD's top rows, it moves into the page above the canvas if there is room. A mouse click or tap
// never moves keyboard focus off the canvas; Tab can still reach the button.

import { SceneRouter } from '../core/scene_router';
import { HubClient } from '../hub/hub_client';
import { VIEW_W } from '../runtime/tree';
import { signInLabel } from './common/standard_items';
import { Display } from './display';
import { HUD_RIGHT_X } from './hud/hud';
import { touchLayout } from './touch_controls/layout';
import { ImportQuestion } from './zone_select/import_question';

export const CHROME_ID = 'hub-chrome';
export const RETURN_LABEL = 'RETURN TO HUB';
/** The button's label while the game leaves (it waits up to a few seconds for the last writes). */
export const LEAVING_LABEL = 'LEAVING...';
export const TICKETS_LABEL = 'HUB TICKETS';
/** Gap to the canvas edges, in game pixels. */
export const CHROME_MARGIN = 4;

/** In touch mode, how far above and below itself the button takes a tap, in CSS px. */
export const TOUCH_REACH = 14;

/** In touch mode, the space over and under the button's words, in em: 28 CSS px high at the smallest font. */
export const TOUCH_PAD = 0.9;

/** How long a notice explains itself in touch mode, in ms. */
export const DETAIL_MS = 8000;

/** What asks "EXIT TO HUB?" and "SIGN IN?" mid-run (the pause menu). */
export interface ExitAsker {
  confirmExitToHub(): void;
  /** Goes at once from a menu. */
  confirmSignIn(): void;
}

/** Leaving for the hub asks first only during a run; menus go straight away. */
export function exitNeedsConfirm(): boolean {
  return SceneRouter.inGameplay();
}

/** The RETURN TO HUB button: asks mid-run, leaves at once from a menu. */
export function requestHubExit(asker: ExitAsker): 'asked' | 'left' {
  if (exitNeedsConfirm()) {
    asker.confirmExitToHub();
    return 'asked';
  }
  void HubClient.exitToHub();
  return 'left';
}

/** Right inset in game pixels: clear of the touch pause button in touch mode. */
export function chromeInset(touch: boolean): number {
  if (!touch) return CHROME_MARGIN;
  const { center, hit } = touchLayout().pause;
  return Math.max(0, VIEW_W - (center.x - hit)) + CHROME_MARGIN;
}

/** How wide the bar may be beside the HUD, in CSS px, on a canvas drawn at `scale`. */
function chromeRoom(scale: number, touch: boolean): number {
  return (VIEW_W - chromeInset(touch) - HUD_RIGHT_X) * scale;
}

/**
 * Where the bar goes, in CSS px: on the canvas's top-right corner, or above the canvas when
 * there it would reach left past the HUD (HUD_RIGHT_X) and the page has room above.
 * `chromeW` / `chromeH`: the bar's size (0 when unknown: it stays on the canvas).
 */
export function chromePlacement(
  canvas: { top: number; right: number; width: number },
  viewW: number,
  chromeW: number,
  chromeH: number,
  touch: boolean,
): { top: number; right: number; above: boolean } {
  const scale = canvas.width / VIEW_W;
  const inset = chromeInset(touch);
  const right = Math.round(viewW - canvas.right + inset * scale);
  const onCanvas = Math.round(canvas.top + CHROME_MARGIN * scale);
  const gap = Math.max(4, Math.round(CHROME_MARGIN * scale));
  if (chromeW > chromeRoom(scale, touch) && chromeH > 0 && canvas.top >= chromeH + 2 * gap) {
    return { top: Math.round(canvas.top - chromeH - gap), right, above: true };
  }
  return { top: onCanvas, right, above: false };
}

const STYLE = `
#${CHROME_ID} {
  position: fixed;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 0.45em;
  font: 700 12px/1 ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
  letter-spacing: 0.05em;
  color: #ffdb57;
  pointer-events: none;
  -webkit-user-select: none;
  user-select: none;
}
#${CHROME_ID} .hub-tickets {
  padding: 0.32em 0.55em;
  border-radius: 0.3em;
  background: rgba(18, 20, 31, 0.74);
  box-shadow: inset 0 0 0 1px rgba(255, 219, 87, 0.45);
  white-space: nowrap;
}
#${CHROME_ID} .hub-tickets b {
  margin-left: 0.4em;
  color: #fff6d6;
}
#${CHROME_ID}[data-session='off'] .hub-tickets b {
  color: #8d8fa3;
}
#${CHROME_ID}[data-tight='on'] .hub-tickets,
#${CHROME_ID}[data-tight='run'] .hub-tickets,
#${CHROME_ID}[data-tight='run'] .hub-sign-in {
  display: none;
}
#${CHROME_ID} .hub-notice {
  pointer-events: auto;
  cursor: help;
  padding: 0.32em 0.55em;
  border-radius: 0.3em;
  background: rgba(70, 18, 24, 0.86);
  box-shadow: inset 0 0 0 1px rgba(255, 140, 120, 0.7);
  color: #ffd2c8;
  white-space: nowrap;
}
#${CHROME_ID} .hub-detail {
  position: absolute;
  top: calc(100% + 0.6em);
  right: 0;
  width: max-content;
  max-width: 26em;
  padding: 0.6em 0.8em;
  border-radius: 0.3em;
  background: rgba(18, 20, 31, 0.95);
  box-shadow: inset 0 0 0 1px rgba(255, 140, 120, 0.7);
  color: #ffd2c8;
  font-weight: 400;
  line-height: 1.4;
  letter-spacing: 0;
}
#${CHROME_ID}[data-notice='good'] .hub-notice,
#${CHROME_ID}[data-notice='good'] .hub-detail {
  background: rgba(14, 52, 34, 0.95);
  box-shadow: inset 0 0 0 1px rgba(120, 230, 160, 0.7);
  color: #d2ffe0;
}
#${CHROME_ID} button {
  pointer-events: auto;
  font: inherit;
  letter-spacing: inherit;
  color: #12141f;
  background: #ffdb57;
  border: 0;
  border-radius: 0.3em;
  padding: 0.32em 0.6em;
  cursor: pointer;
  box-shadow: 0 0.15em 0 #a8791a;
  touch-action: manipulation;
}
#${CHROME_ID}[data-touch='on'] .hub-notice,
#${CHROME_ID}[data-touch='on'] button {
  position: relative;
  padding-block: ${TOUCH_PAD}em;
}
#${CHROME_ID}[data-turn='on'] button {
  visibility: hidden;
}
#${CHROME_ID}[data-touch='on'] .hub-notice::after,
#${CHROME_ID}[data-touch='on'] button::after {
  content: '';
  position: absolute;
  inset: -${TOUCH_REACH}px -4px;
}
#${CHROME_ID} button:hover {
  background: #ffe88a;
}
#${CHROME_ID} button:active {
  transform: translateY(0.1em);
  box-shadow: 0 0.05em 0 #a8791a;
}
#${CHROME_ID} button:focus-visible {
  outline: 2px solid #fff6d6;
  outline-offset: 2px;
}
`;

export class HubChrome {
  readonly root: HTMLElement;
  readonly value: HTMLElement;
  readonly button: HTMLButtonElement;
  /** NOT CONNECTED / NOT SAVING / VISIT ENDED / SAVE NOT SYNCED / ... or NEW ITEM: else hidden. */
  readonly notice: HTMLElement;
  /** What the notice means, under the bar: hidden until it is asked for. */
  readonly detail: HTMLElement;
  /** Hidden while there is nothing to sign in to, or no need. */
  readonly signIn: HTMLButtonElement;
  private readonly tickets: HTMLElement;
  /** A new notice still has to explain itself (touch mode, and a new item everywhere). */
  private unread = false;
  private detailTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly doc: Document,
    private readonly canvas: HTMLCanvasElement,
    private readonly asker: ExitAsker,
  ) {
    const style = doc.createElement('style');
    style.textContent = STYLE;
    doc.head.appendChild(style);

    this.root = doc.createElement('div');
    this.root.id = CHROME_ID;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Hub');

    this.notice = doc.createElement('span');
    this.notice.className = 'hub-notice';
    this.notice.setAttribute('role', 'status');
    this.notice.addEventListener('pointerdown', (e) => e.preventDefault());
    this.notice.addEventListener('mousedown', (e) => e.preventDefault());
    this.notice.addEventListener('click', () => this.showDetail(this.detail.style.display === 'none'));

    this.detail = doc.createElement('div');
    this.detail.className = 'hub-detail';
    // The notice's accessible name already says it.
    this.detail.setAttribute('aria-hidden', 'true');
    this.detail.style.display = 'none';

    this.tickets = doc.createElement('span');
    this.tickets.className = 'hub-tickets';
    this.tickets.setAttribute('role', 'status');
    this.tickets.textContent = TICKETS_LABEL;
    this.value = doc.createElement('b');
    this.tickets.appendChild(this.value);

    this.signIn = this.makeButton('hub-sign-in', signInLabel(), () => {
      this.asker.confirmSignIn();
      this.canvas.focus();
    });
    this.button = this.makeButton('hub-return', RETURN_LABEL, () => this.press());

    this.root.appendChild(this.notice);
    this.root.appendChild(this.tickets);
    this.root.appendChild(this.signIn);
    this.root.appendChild(this.button);
    this.root.appendChild(this.detail);
    doc.body.appendChild(this.root);

    HubClient.stateChanged.connect(() => {
      this.render();
      // The balance text changes the bar's width, which can change where it fits.
      this.place();
    });
    Display.touchModeChanged.connect(() => this.place());
    SceneRouter.sceneChanged.connect(() => {
      if (SceneRouter.inGameplay()) {
        if (!this.unread && HubClient.hubNotice().good) HubClient.rewardSeen();
        // Whoever opened it, in a menu: it would cover the run.
        this.showDetail(false);
      }
      this.explain();
      this.place();
    });
    ImportQuestion.changed.connect(() => {
      if (ImportQuestion.onScreen()) {
        // Opened by itself and still open: nobody has read it to the end.
        if (this.detailTimer) this.unread = true;
        this.showDetail(false);
      } else this.explain();
    });
    this.render();
    this.place();
  }

  private makeButton(className: string, label: string, onPress: () => void): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    // A click keeps focus on the canvas, so Space and Enter still play the game afterwards.
    button.addEventListener('pointerdown', (e) => e.preventDefault());
    button.addEventListener('mousedown', (e) => e.preventDefault());
    // Enter or Space on the button (reached with Tab) presses it, not the game.
    button.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    });
    button.addEventListener('click', onPress);
    return button;
  }

  private showDetail(on: boolean): void {
    if (this.detailTimer) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    this.detail.style.display = on ? '' : 'none';
  }

  /** A new notice opens its explanation for a while, once there is no run and no question under it. */
  private explain(): void {
    if (!this.unread || SceneRouter.inGameplay() || ImportQuestion.onScreen()) return;
    this.unread = false;
    this.showDetail(true);
    this.detailTimer = setTimeout(() => this.showDetail(false), DETAIL_MS);
  }

  /** The button: asks mid-run, leaves from a menu. Focus goes back to the game. */
  press(): 'asked' | 'left' {
    const result = requestHubExit(this.asker);
    this.canvas.focus();
    return result;
  }

  /** Balance text, whether there is a session (greys the '--'), and the notice. */
  render(): void {
    const text = HubClient.ticketText();
    this.value.textContent = text;
    this.root.dataset.session = HubClient.inSession ? 'on' : 'off';
    this.tickets.setAttribute('aria-label', text === '--' ? `${TICKETS_LABEL}: no hub session` : `${TICKETS_LABEL}: ${text}`);
    this.button.textContent = HubClient.leaving ? LEAVING_LABEL : RETURN_LABEL;
    this.signIn.textContent = signInLabel();
    this.signIn.style.display = HubClient.canSignIn && !HubClient.leaving ? '' : 'none';
    const notice = HubClient.hubNotice();
    this.notice.textContent = notice.text;
    this.notice.style.display = notice.text === '' ? 'none' : '';
    this.root.dataset.notice = notice.good ? 'good' : 'bad';
    this.notice.setAttribute('title', notice.detail);
    this.notice.setAttribute('aria-label', notice.detail);
    if (this.detail.textContent !== notice.detail) {
      this.detail.textContent = notice.detail;
      this.unread = notice.detail !== '' && (Display.isTouch || notice.good === true);
      this.showDetail(false);
      this.explain();
    }
  }

  /** Follows the canvas: call after every canvas refit. */
  place(): void {
    const r = this.canvas.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const scale = r.width / VIEW_W;
    const viewW = this.doc.documentElement.clientWidth || r.right;
    // Font first: the placement depends on the bar's size at that font.
    this.root.style.fontSize = `${Math.max(10, Math.round(5 * scale))}px`;
    const size = this.root as { offsetWidth?: number; offsetHeight?: number };
    const fit = () => chromePlacement(r, viewW, size.offsetWidth ?? 0, size.offsetHeight ?? 0, Display.isTouch);
    this.root.dataset.touch = Display.isTouch ? 'on' : 'off';
    this.root.dataset.turn = Display.isTouch && Display.isPortrait() && SceneRouter.inGameplay() ? 'on' : 'off';
    this.root.dataset.tight = 'off';
    let at = fit();
    for (const tight of SceneRouter.inGameplay() ? ['on', 'run'] : ['on']) {
      if (at.above || this.signIn.style.display === 'none' || (size.offsetWidth ?? 0) <= chromeRoom(scale, Display.isTouch)) break;
      this.root.dataset.tight = tight;
      at = fit();
    }
    this.root.style.top = `${at.top}px`;
    this.root.style.right = `${at.right}px`;
    this.root.dataset.place = at.above ? 'above' : 'canvas';
  }
}
