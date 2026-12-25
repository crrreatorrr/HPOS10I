// The hub chrome (src/ui/hub_chrome.ts): the hub Ticket balance shows '--'
// with no hub session and the server balance with one (a mocked SDK), it is
// display only, and RETURN TO HUB asks only mid-run. Node has no DOM, so a
// tiny stand-in document records what the chrome builds.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk, HubSessionInfo, TicketBalanceResult } from '@hub-sdk';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import type { ImportResult } from '../../src/hub/sdk_next';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree, VIEW_W } from '../../src/runtime/tree';
import { Display } from '../../src/ui/display';
import { CHROME_ID, CHROME_MARGIN, chromeInset, chromePlacement, DETAIL_MS, exitNeedsConfirm, HubChrome, LEAVING_LABEL, RETURN_LABEL, requestHubExit, TOUCH_PAD, TOUCH_REACH, type ExitAsker } from '../../src/ui/hub_chrome';
import { HUD_RIGHT_X } from '../../src/ui/hud/hud';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { registerUiScenes } from '../../src/ui/setup';
import { touchLayout } from '../../src/ui/touch_controls/layout';
import { computeMetrics, NO_INSETS, Viewport } from '../../src/ui/viewport';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

const PLAY_SCENE = 'test:hub_chrome_play';

// --- A stand-in DOM -----------------------------------------------------------------

type Listener = (e: { key?: string; preventDefault(): void; stopPropagation(): void }) => void;

class FakeElement {
  id = '';
  className = '';
  type = '';
  textContent: string | null = '';
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly attrs: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly listeners: Record<string, Listener[]> = {};
  focused = 0;

  constructor(readonly tag: string) {}

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, fn: Listener): void {
    (this.listeners[type] ??= []).push(fn);
  }

  /** Fires `type`; returns whether a listener called preventDefault / stopPropagation. */
  fire(type: string, key?: string): { prevented: boolean; stopped: boolean } {
    const out = { prevented: false, stopped: false };
    for (const fn of this.listeners[type] ?? []) {
      fn({ key, preventDefault: () => (out.prevented = true), stopPropagation: () => (out.stopped = true) });
    }
    return out;
  }

  /** All text below this element, like innerText. */
  text(): string {
    return (this.textContent ?? '') + this.children.map((c) => c.text()).join('');
  }

  focus(): void {
    this.focused++;
  }
}

function fakeDom(canvasRect = { top: 0, right: VIEW_W * 2, width: VIEW_W * 2 }) {
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const doc = {
    head,
    body,
    documentElement: { clientWidth: canvasRect.right },
    createElement: (tag: string) => new FakeElement(tag),
  };
  const canvas = Object.assign(new FakeElement('canvas'), { getBoundingClientRect: () => canvasRect });
  return { doc, canvas, head, body };
}

function makeChrome(asker: ExitAsker = { confirmExitToHub: () => undefined, confirmSignIn: () => undefined }) {
  const dom = fakeDom();
  const chrome = new HubChrome(dom.doc as unknown as Document, dom.canvas as unknown as HTMLCanvasElement, asker);
  return { ...dom, chrome, root: chrome.root as unknown as FakeElement, button: chrome.button as unknown as FakeElement };
}

const shownButtons = (root: FakeElement) => root.children.filter((c) => c.tag === 'button' && c.style.display !== 'none').map((b) => b.textContent);

// --- A hub SDK double -----------------------------------------------------------------

class BalanceSdk {
  sessionOn = true;
  balanceCalls = 0;
  private answers: ((v: TicketBalanceResult) => void)[] = [];
  readonly spends: unknown[] = [];

  init = () => Promise.resolve({ effects: {}, ticketsCapLeft: 40 });
  getSession = (): HubSessionInfo | null =>
    this.sessionOn ? { token: 'token', playerId: 'player', game: GAME_ID, ranked: false, expiresAt: Date.now() + 3_600_000 } : null;
  getTicketBalance = () => {
    this.balanceCalls++;
    return new Promise<TicketBalanceResult>((resolve) => this.answers.push(resolve));
  };
  spendTickets = (...args: unknown[]) => {
    this.spends.push(args);
    return Promise.reject(new Error('not used'));
  };
  exchange = (...args: unknown[]) => {
    this.spends.push(args);
    return Promise.reject(new Error('not used'));
  };
  earnTickets = () => new Promise(() => undefined);
  exit = () => undefined;

  async answer(balance: number, index = 0): Promise<void> {
    this.answers[index]!({ balance, sessionCapLeft: 0, dailyCapLeft: 0, serverTime: 0 });
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
}

async function connect(sdk: BalanceSdk): Promise<void> {
  await HubClient.init({ sdk: sdk as unknown as HubSdk, hubUrl: '/hub/' });
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

beforeEach(() => {
  Storage.use(memoryStore());
  globalThis.sessionStorage?.clear?.();
  HubClient.shutdown();
  registerUiScenes();
  Scenes.register(PLAY_SCENE, () => new Node('Play'));
  Input.releaseAll();
  tree.paused = false;
  Display.reset(false);
  SceneRouter.changeTo('title');
  tree.advance(2);
});

afterEach(() => {
  HubClient.shutdown();
  tree.paused = false;
  vi.restoreAllMocks();
});

// --- Tests ----------------------------------------------------------------------------

describe('hub Ticket counter', () => {
  it('shows -- with no hub session (standalone)', async () => {
    const { root, chrome } = makeChrome();
    expect(chrome.value.textContent).toBe('--');
    expect(root.dataset.session).toBe('off');
    const sdk = new BalanceSdk();
    sdk.sessionOn = false;
    await connect(sdk);
    // No session: the standalone SDK's 0 is not a balance, so it is never asked.
    expect(sdk.balanceCalls).toBe(0);
    expect(HubClient.ticketText()).toBe('--');
    expect(chrome.value.textContent).toBe('--');
    expect(root.dataset.session).toBe('off');
  });

  it('shows the server balance from getTicketBalance once there is a session', async () => {
    const { root, chrome } = makeChrome();
    const sdk = new BalanceSdk();
    await connect(sdk);
    expect(sdk.balanceCalls).toBe(1);
    expect(chrome.value.textContent).toBe('--'); // not known yet
    await sdk.answer(137);
    expect(HubClient.ticketText()).toBe('137');
    expect(chrome.value.textContent).toBe('137');
    expect(root.dataset.session).toBe('on');
    expect(root.text()).toContain('HUB TICKETS');
    // Display only: nothing was spent or exchanged.
    expect(sdk.spends).toEqual([]);
    // Back to standalone: '--' again.
    HubClient.shutdown();
    expect(chrome.value.textContent).toBe('--');
  });

  it('a balance read that answers after a newer value is dropped', async () => {
    const sdk = new BalanceSdk();
    await connect(sdk);
    const late = HubClient.refreshBalance(); // a second read
    await sdk.answer(50, 1); // the newer read answers first
    await sdk.answer(10, 0); // the stale boot read answers last
    await late;
    expect(HubClient.ticketText()).toBe('50');
  });

  it('the chrome has no buy or exchange control: only the counter and RETURN TO HUB', () => {
    const { root, body, head } = makeChrome();
    expect(root.id).toBe(CHROME_ID);
    expect(body.children).toContain(root);
    expect(head.children.length).toBe(1); // its <style>
    expect(shownButtons(root)).toEqual([RETURN_LABEL]);
    expect(root.text()).not.toMatch(/EXCHANGE|BUY|SPEND|VERSE/);
  });
});

describe('hub notice (HPOS-ON-003/005)', () => {
  it('is hidden while all is well, says VISIT ENDED after a closed session, and SAVE NOT SYNCED after a refused stale save', async () => {
    const { root, chrome } = makeChrome();
    const notice = chrome.notice as unknown as FakeElement;
    expect(notice.style.display).toBe('none');
    expect(notice.textContent).toBe('');
    const sdk = new BalanceSdk();
    await connect(sdk);
    expect(notice.style.display).toBe('none');

    HubClient.visitEnded = true;
    HubClient.stateChanged.emit();
    expect(notice.style.display).toBe('');
    expect(notice.textContent).toBe('VISIT ENDED');
    expect(notice.attrs['aria-label']).toMatch(/Re-enter from the hub|Sign in again/);
    expect(root.text()).toContain('VISIT ENDED');

    HubClient.visitEnded = false;
    vi.spyOn(HubClient.save, 'cloudIssue').mockReturnValue('conflict');
    HubClient.stateChanged.emit();
    expect(notice.textContent).toBe('SAVE NOT SYNCED');
    expect(notice.attrs.title).toMatch(/kept on this device/);
    // Still display only.
    expect(shownButtons(root)).toEqual([RETURN_LABEL]);
  });
});

describe('a new item in the hub bar', () => {
  it('says what it is by itself on the next menu, never over a run, and goes when the next run starts', () => {
    vi.useFakeTimers();
    try {
      const { root, chrome } = makeChrome();
      const { notice, detail } = chrome as unknown as { notice: FakeElement; detail: FakeElement };
      const seen = vi.spyOn(HubClient, 'rewardSeen');
      SceneRouter.openScene(PLAY_SCENE);
      tree.advance(2);
      const told = vi.spyOn(HubClient, 'hubNotice').mockReturnValue({ text: 'NEW ITEM', detail: 'You earned a thing.', good: true });
      HubClient.stateChanged.emit();
      expect(notice.textContent).toBe('NEW ITEM');
      expect(root.dataset.notice).toBe('good');
      expect(detail.style.display).toBe('none');
      // Straight on to the next act: nobody has read it yet.
      SceneRouter.openScene(PLAY_SCENE);
      tree.advance(2);
      expect(seen).not.toHaveBeenCalled();

      SceneRouter.changeTo('title');
      tree.advance(2);
      expect(detail.style.display).toBe('');
      expect(detail.textContent).toBe('You earned a thing.');
      vi.advanceTimersByTime(DETAIL_MS);
      expect(detail.style.display).toBe('none');
      expect(notice.style.display).toBe('');
      expect(seen).not.toHaveBeenCalled();
      SceneRouter.openScene(PLAY_SCENE);
      tree.advance(2);
      expect(seen).toHaveBeenCalled();

      told.mockReturnValue({ text: 'VISIT ENDED', detail: 'why' });
      HubClient.stateChanged.emit();
      expect(root.dataset.notice).toBe('bad');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('an explanation while the title asks about this device\'s progress', () => {
  const question = () => (tree.currentScene as ZoneSelect).question!;
  const press = (label: string) => question().menu.items.find((i) => i.label === label)!.onSelect!();
  const offer = (accept: () => Promise<ImportResult> = async () => 'imported') => {
    HubClient.importOffer = { accountName: 'kenji', summary: ['3 acts'], accept, decline: async () => undefined };
    tree.advance(2);
    expect(question().isOpen()).toBe(true);
  };
  /** The hub has just given an item. */
  const news = () => {
    vi.spyOn(HubClient, 'hubNotice').mockReturnValue({ text: 'NEW ITEM', detail: 'You earned a thing.', good: true });
    HubClient.stateChanged.emit();
  };
  const shown = (el: HTMLElement) => el.style.display !== 'none';

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('stays closed over the question, and opens once that is answered', () => {
    const { chrome } = makeChrome();
    offer();
    news();
    expect(shown(chrome.notice)).toBe(true);
    expect(shown(chrome.detail)).toBe(false);
    press('ASK ME LATER');
    expect(shown(chrome.detail)).toBe(true);
    vi.advanceTimersByTime(DETAIL_MS);
    expect(shown(chrome.detail)).toBe(false);
  });

  it('open already, it makes way for the question and comes back after it for its whole time', () => {
    const { chrome } = makeChrome();
    news();
    expect(shown(chrome.detail)).toBe(true);
    vi.advanceTimersByTime(DETAIL_MS - 100);
    offer();
    expect(shown(chrome.detail)).toBe(false);
    vi.advanceTimersByTime(DETAIL_MS);
    press('NOT MINE');
    expect(shown(chrome.detail)).toBe(true);
    vi.advanceTimersByTime(DETAIL_MS - 100);
    expect(shown(chrome.detail)).toBe(true);
  });

  it('read to the end before the question, it does not come back', () => {
    const { chrome } = makeChrome();
    news();
    vi.advanceTimersByTime(DETAIL_MS);
    offer();
    press('ASK ME LATER');
    expect(shown(chrome.detail)).toBe(false);
  });

  it('waits for the word on what became of ADD IT, too', async () => {
    const { chrome } = makeChrome();
    let added: (r: ImportResult) => void = () => {};
    offer(() => new Promise((done) => (added = done)));
    press('ADD IT');
    news();
    expect(shown(chrome.detail)).toBe(false);
    added('imported');
    await vi.advanceTimersByTimeAsync(0);
    expect(question().menu.items.map((i) => i.label)).toEqual(['OK']);
    expect(shown(chrome.detail)).toBe(false);
    press('OK');
    expect(shown(chrome.detail)).toBe(true);
  });

  it('a title that goes with its question holds nothing up, also when the answer comes later', async () => {
    const { chrome } = makeChrome();
    let added: (r: ImportResult) => void = () => {};
    offer(() => new Promise((done) => (added = done)));
    press('ADD IT');
    SceneRouter.changeTo('zone_select');
    tree.advance(2);
    added('imported');
    await vi.advanceTimersByTimeAsync(0);
    news();
    expect(shown(chrome.detail)).toBe(true);
  });
});

describe('SIGN IN and the notice on a phone', () => {
  const canSignIn = (yes: boolean) => vi.spyOn(HubClient, 'canSignIn', 'get').mockReturnValue(yes);
  const ended = (yes: boolean) => {
    HubClient.visitEnded = yes;
    HubClient.stateChanged.emit();
  };

  it('SIGN IN shows only when there is something to sign in to, asks the pause menu, and gives focus back', () => {
    const asker = { confirmExitToHub: vi.fn(), confirmSignIn: vi.fn() };
    const { root, chrome, canvas } = makeChrome(asker);
    expect(shownButtons(root)).toEqual([RETURN_LABEL]);
    const can = canSignIn(true);
    chrome.render();
    expect(shownButtons(root)).toEqual(['SIGN IN', RETURN_LABEL]);
    const button = chrome.signIn as unknown as FakeElement;
    expect(button.fire('pointerdown').prevented).toBe(true);
    button.fire('click');
    expect(asker.confirmSignIn).toHaveBeenCalledTimes(1);
    expect(asker.confirmExitToHub).not.toHaveBeenCalled();
    expect(canvas.focused).toBe(1);
    // A guest in a session: an account of their own is how they keep their things.
    vi.spyOn(HubClient, 'playsAsGuest', 'get').mockReturnValue(true);
    chrome.render();
    expect(shownButtons(root)).toEqual(['CREATE ACCOUNT', RETURN_LABEL]);
    can.mockReturnValue(false);
    chrome.render();
    expect(shownButtons(root)).toEqual([RETURN_LABEL]);
  });

  it('the counter makes way for SIGN IN only where the bar has no room', () => {
    const { root, chrome } = makeChrome();
    // As the browser measures it: 280 px with the counter, 170 without.
    Object.defineProperty(root, 'offsetWidth', { get: () => (root.dataset.tight === 'on' ? 170 : 280) });
    const rect = (width: number) => vi.spyOn(chrome['canvas'], 'getBoundingClientRect').mockReturnValue({ top: 0, right: width, width } as DOMRect);
    Display.setTouch(true);
    rect(662);
    chrome.place();
    expect(root.dataset.tight).toBe('off'); // no SIGN IN: as ever
    canSignIn(true);
    chrome.render();
    chrome.place();
    expect(root.dataset.tight).toBe('on');
    Display.setTouch(false);
    rect(1272);
    chrome.place();
    expect(root.dataset.tight).toBe('off');
  });

  it('a click on the notice opens and closes what it means, under the bar', () => {
    const { chrome } = makeChrome();
    const { notice, detail } = chrome as unknown as { notice: FakeElement; detail: FakeElement };
    ended(true);
    expect(detail.style.display).toBe('none'); // a mouse has the tooltip
    notice.fire('click');
    expect(detail.style.display).toBe('');
    expect(detail.textContent).toBe(notice.attrs.title);
    notice.fire('click');
    expect(detail.style.display).toBe('none');
    notice.fire('click');
    ended(false);
    expect(detail.style.display).toBe('none');
  });

  it('in touch mode a new notice explains itself once, on the next menu, never over a run', () => {
    vi.useFakeTimers();
    try {
      const { chrome } = makeChrome();
      const detail = chrome.detail as unknown as FakeElement;
      Display.setTouch(true);
      SceneRouter.openScene(PLAY_SCENE);
      tree.advance(2);
      ended(true);
      expect(detail.style.display).toBe('none');
      SceneRouter.changeTo('title');
      tree.advance(2);
      expect(detail.style.display).toBe('');
      expect(detail.textContent).not.toBe('');
      vi.advanceTimersByTime(DETAIL_MS);
      expect(detail.style.display).toBe('none');
      SceneRouter.changeTo('zone_select');
      tree.advance(2);
      expect(detail.style.display).toBe('none');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a bar too wide for the HUD even without the counter', () => {
  it('in a run SIGN IN makes way as well (the pause menu has it), and comes back on the next menu', () => {
    vi.spyOn(HubClient, 'canSignIn', 'get').mockReturnValue(true);
    const { chrome, root } = makeChrome();
    let narrow = 600;
    Object.defineProperty(root, 'offsetWidth', { get: () => ({ off: 700, on: narrow, run: 100 })[root.dataset.tight!] });
    chrome.place();
    expect(root.dataset.tight).toBe('on'); // a menu: there is no HUD to cover
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    expect(root.dataset.tight).toBe('run');
    SceneRouter.changeTo('zone_select');
    tree.advance(2);
    expect(root.dataset.tight).toBe('on');
    narrow = 300; // room enough
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    expect(root.dataset.tight).toBe('on');
  });
});

describe('an open explanation when a run starts', () => {
  for (const [how, open] of [
    ['opened by itself', (chrome: HubChrome) => {
      Display.setTouch(true);
      HubClient.visitEnded = true;
      HubClient.stateChanged.emit();
      expect(chrome.detail.style.display).toBe('');
    }],
    ['opened by the player', (chrome: HubChrome) => {
      HubClient.visitEnded = true;
      HubClient.stateChanged.emit();
      (chrome.notice as unknown as FakeElement).fire('click');
      expect(chrome.detail.style.display).toBe('');
    }],
  ] as const) {
    it(`${how} on the title: it closes, and the notice stays`, () => {
      const { chrome } = makeChrome();
      open(chrome);
      SceneRouter.changeTo('zone_select');
      tree.advance(2);
      expect(chrome.detail.style.display).toBe(''); // still a menu
      SceneRouter.openScene(PLAY_SCENE);
      tree.advance(2);
      expect(chrome.detail.style.display).toBe('none');
      expect(chrome.notice.style.display).toBe('');
    });
  }
});

describe('RETURN TO HUB', () => {
  it('from a menu goes straight to the hub, with no question', () => {
    const exit = vi.spyOn(HubClient, 'exitToHub').mockImplementation(async () => undefined);
    const asker = { confirmExitToHub: vi.fn(), confirmSignIn: vi.fn() };
    for (const scene of ['title', 'zone_select', 'game_over', 'ending']) {
      SceneRouter.changeTo(scene);
      tree.advance(2);
      expect(exitNeedsConfirm()).toBe(false);
      expect(requestHubExit(asker)).toBe('left');
    }
    expect(exit).toHaveBeenCalledTimes(4);
    expect(asker.confirmExitToHub).not.toHaveBeenCalled();
  });

  it('mid-run asks first and does not leave', () => {
    const exit = vi.spyOn(HubClient, 'exitToHub').mockImplementation(async () => undefined);
    const asker = { confirmExitToHub: vi.fn(), confirmSignIn: vi.fn() };
    const { button, canvas } = makeChrome(asker);
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    expect(exitNeedsConfirm()).toBe(true);
    button.fire('click');
    expect(asker.confirmExitToHub).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    expect(canvas.focused).toBe(1); // focus goes back to the game
  });

  it('mid-run with the real pause menu: the button opens EXIT TO HUB? and pauses', () => {
    const exit = vi.spyOn(HubClient, 'exitToHub').mockImplementation(async () => undefined);
    const pm = new PauseMenu();
    tree.addAutoload(pm);
    const { button } = makeChrome(pm);
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    button.fire('click');
    expect(pm.isOpen()).toBe(true);
    expect(pm.page).toBe('confirm');
    expect(tree.paused).toBe(true);
    expect(exit).not.toHaveBeenCalled();
    pm.free();
  });

  it('mid-run on a phone held upright the buttons are away: the question would open under the notice to turn it', () => {
    const { root, chrome, head } = makeChrome();
    expect(head.children[0]!.textContent).toContain(`#${CHROME_ID}[data-turn='on'] button {\n  visibility: hidden;`);
    const upright = vi.spyOn(Display, 'isPortrait').mockReturnValue(true);
    Display.setTouch(true);
    // The menus leave at once, with no question.
    chrome.place();
    expect(root.dataset.turn).toBe('off');
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    expect(root.dataset.turn).toBe('on');
    // Turned: main.ts places the bar again with the new window.
    upright.mockReturnValue(false);
    chrome.place();
    expect(root.dataset.turn).toBe('off');
    // A tall window with a mouse has no notice.
    upright.mockReturnValue(true);
    Display.setTouch(false);
    expect(root.dataset.turn).toBe('off');
  });

  it('a click never takes focus, and Enter on the button does not reach the game', () => {
    const { button } = makeChrome();
    expect(button.fire('pointerdown').prevented).toBe(true);
    expect(button.fire('mousedown').prevented).toBe(true);
    expect(button.fire('keydown', 'Enter').stopped).toBe(true);
    expect(button.fire('keydown', 'ArrowLeft').stopped).toBe(false);
  });

  it('the zone select HUB button leaves at once', () => {
    const exit = vi.spyOn(HubClient, 'exitToHub').mockImplementation(async () => undefined);
    const zs = tree.changeSceneNow(() => new ZoneSelect()) as ZoneSelect;
    tree.advance(20);
    const hub = zs.menu.items.find(it => it.label === 'HUB')!;
    expect(hub.label).toBe('HUB');
    hub.onSelect!();
    hub.onSelect!();
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe('placement', () => {
  it('in touch mode the button takes taps from around it, short of the pause button (EDG-5)', () => {
    const { root, chrome, head } = makeChrome();
    expect(root.dataset.touch).toBe('off');
    Display.setTouch(true);
    chrome.place();
    expect(root.dataset.touch).toBe('on');
    // At its smallest (10 px words) the button is 28 CSS px high: with the reach it passes 40, even cut off at the top.
    const pad = /\[data-touch='on'\] button \{[^}]*padding-block: ([\d.]+)em;/.exec(head.children[0]!.textContent!);
    expect(Number(pad?.[1])).toBe(TOUCH_PAD);
    expect(10 * (1 + 2 * TOUCH_PAD) + TOUCH_REACH).toBeGreaterThanOrEqual(40);
    const rule = /\[data-touch='on'\] button::after \{[^}]*inset: -(\d+)px -(\d+)px;/.exec(head.children[0]!.textContent!);
    expect(Number(rule?.[1])).toBe(TOUCH_REACH);
    // Sideways it stays inside the gap to the pause button's own hit circle, on the smallest phone too.
    expect(Number(rule?.[2])).toBeLessThanOrEqual(CHROME_MARGIN * (568 / VIEW_W));
  });

  it('says it is leaving while an exit waits for the last writes (HUB-7)', async () => {
    const { chrome } = makeChrome();
    let left: () => void = () => {};
    await connect(new BalanceSdk());
    vi.spyOn(HubClient.save, 'flush').mockImplementation(() => new Promise<void>((r) => (left = r)));
    const done = HubClient.exitToHub();
    expect(chrome.button.textContent).toBe(LEAVING_LABEL);
    left();
    await done;
    HubClient.shutdown();
    tree.suspended = false;
    expect(chrome.button.textContent).toBe(RETURN_LABEL);
  });

  it('follows the canvas and clears the touch pause button', () => {
    expect(chromeInset(false)).toBe(4);
    const { center, hit } = touchLayout().pause;
    expect(VIEW_W - chromeInset(true)).toBeLessThan(center.x - hit);
    const { root, chrome } = makeChrome();
    expect(root.style.top).toBe('8px'); // 4 game px at 2x
    expect(root.style.right).toBe('8px');
    Display.setTouch(true);
    chrome.place();
    expect(root.style.right).toBe(`${chromeInset(true) * 2}px`);
  });

  it('with bars beside the canvas the pause button leaves it, and the bar moves towards the corner', () => {
    const before = Viewport.metrics;
    const inset = chromeInset(true);
    try {
      Viewport.use(computeMetrics(932, 430, NO_INSETS, 3, true));
      const { center, hit } = touchLayout().pause;
      expect(VIEW_W - chromeInset(true)).toBeLessThan(center.x - hit);
      expect(chromeInset(true)).toBeLessThan(inset);
      expect(chromeInset(true)).toBeGreaterThanOrEqual(CHROME_MARGIN);
      expect(chromeInset(false)).toBe(CHROME_MARGIN);
    } finally {
      Viewport.use(before);
    }
  });

  it('on a narrow window (300 x 900) it moves above the canvas instead of covering the HUD', () => {
    Display.setTouch(false);
    // 300 px wide: the canvas is 300 x 170, centred, with 365 px of page above it.
    const canvas = { top: 365, right: 300, width: 300 };
    const scale = 300 / VIEW_W;
    // The chrome at its 10 px minimum font: about 200 x 17 CSS px.
    const beside = chromePlacement(canvas, 300, 200, 17, false);
    expect(beside.above).toBe(true);
    expect(beside.top + 17).toBeLessThanOrEqual(canvas.top);
    // Beside the canvas it would have reached left past the HUD's counters and power-ups.
    expect(VIEW_W - chromeInset(false) - 200 / scale).toBeLessThan(HUD_RIGHT_X);
    // A wide window keeps it on the canvas, clear of the HUD.
    const wide = chromePlacement({ top: 0, right: 1272, width: 1272 }, 1272, 220, 20, false);
    expect(wide.above).toBe(false);
    expect(VIEW_W - chromeInset(false) - 220 / 3).toBeGreaterThanOrEqual(HUD_RIGHT_X);
    // No room above (a short, narrow window): it stays on the canvas.
    expect(chromePlacement({ top: 0, right: 300, width: 300 }, 300, 200, 17, false).above).toBe(false);
  });
});
