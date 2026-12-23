// The page under the game on a phone: where the canvas sits when a notch, a camera hole or a home
// bar takes part of the glass (src/ui/viewport.ts), which touches the page guard stops and which it
// leaves to the browser (src/ui/page_guard.ts), what index.html must keep saying, and FULL SCREEN
// asking the phone to stay sideways (src/ui/fullscreen.ts).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Display } from '../../src/ui/display';
import { FULL_SCREEN_REFUSED, FULL_SCREEN_REFUSED_TOUCH, FullScreen, type FullscreenDoc } from '../../src/ui/fullscreen';
import { guardPage, isBrowsersTouch } from '../../src/ui/page_guard';
import { computeMetrics, NO_INSETS, sameMetrics, type Insets } from '../../src/ui/viewport';

const notch = (left: number, right: number, bottom: number, top = 0): Insets => ({ top, right, bottom, left });

describe('the canvas box', () => {
  const PHONES: readonly [string, number, number, Insets][] = [
    ['667x375', 667, 375, NO_INSETS],
    ['740x360', 740, 360, NO_INSETS],
    ['740x360 camera hole', 740, 360, notch(32, 0, 0)],
    ['844x390 notch', 844, 390, notch(47, 47, 21)],
    ['932x430 notch', 932, 430, notch(59, 59, 21)],
    ['390x844 upright', 390, 844, notch(0, 0, 34, 47)],
  ];
  for (const [name, w, h, insets] of PHONES) {
    it(`${name}: fills one side of the safe area, centred in it, in the game's shape`, () => {
      const m = computeMetrics(w, h, insets, 3, true);
      const freeW = w - insets.left - insets.right;
      const freeH = h - insets.top - insets.bottom;
      expect(m.left).toBeGreaterThanOrEqual(insets.left);
      expect(m.top).toBeGreaterThanOrEqual(insets.top);
      expect(m.left + m.width).toBeLessThanOrEqual(w - insets.right);
      expect(m.top + m.height).toBeLessThanOrEqual(h - insets.bottom);
      expect(m.left - insets.left).toBeCloseTo((freeW - m.width) / 2);
      expect(m.top - insets.top).toBeCloseTo((freeH - m.height) / 2);
      expect(Math.min(freeW - m.width, freeH - m.height)).toBeLessThan(1);
      expect(m.width / m.height).toBeCloseTo(424 / 240, 1);
      expect(m.scale).toBeCloseTo(m.width / 424);
    });
  }

  it('a computer keeps whole device pixels where they nearly fit, a phone always fills', () => {
    expect(computeMetrics(1290, 730, NO_INSETS, 1, false).scale).toBe(3);
    expect(computeMetrics(1290, 730, NO_INSETS, 1, true).scale).toBeGreaterThan(3);
  });

  it('sees a changed inset or bar, and no change in the same window', () => {
    const a = computeMetrics(844, 390, notch(47, 47, 21), 3, true);
    expect(sameMetrics(a, computeMetrics(844, 390, notch(47, 47, 21), 3, true))).toBe(true);
    expect(sameMetrics(a, computeMetrics(844, 340, notch(47, 47, 21), 3, true))).toBe(false);
    expect(sameMetrics(a, computeMetrics(844, 390, notch(47, 47, 0), 3, true))).toBe(false);
  });
});

describe('the page guard', () => {
  type El = { tagName: string; scrollHeight?: number; clientHeight?: number; overflowY?: string; isContentEditable?: boolean };
  const body: El = { tagName: 'BODY', scrollHeight: 900, clientHeight: 300, overflowY: 'auto' };
  const canvas: El = { tagName: 'CANVAS', scrollHeight: 240, clientHeight: 240 };
  const overflow = (el: unknown) => (el as El).overflowY ?? 'visible';

  it('stops a drag on the game, and leaves scrolling and typing in a window to the browser', () => {
    const root = {}; // a shadow root or the document: no tag of its own
    expect(isBrowsersTouch([canvas, body, root], overflow)).toBe(false);
    expect(isBrowsersTouch([{ tagName: 'DIV', scrollHeight: 500, clientHeight: 200, overflowY: 'auto' }, root, body], overflow)).toBe(true);
    expect(isBrowsersTouch([{ tagName: 'P' }, { tagName: 'DIV', scrollHeight: 500, clientHeight: 200, overflowY: 'scroll' }, body], overflow)).toBe(true);
    // Nothing to scroll: a drag there would only bounce the page.
    expect(isBrowsersTouch([{ tagName: 'DIV', scrollHeight: 200, clientHeight: 200, overflowY: 'auto' }, body], overflow)).toBe(false);
    expect(isBrowsersTouch([{ tagName: 'DIV', scrollHeight: 500, clientHeight: 200, overflowY: 'hidden' }, body], overflow)).toBe(false);
    for (const tagName of ['TEXTAREA', 'INPUT', 'SELECT']) expect(isBrowsersTouch([{ tagName }, body], overflow)).toBe(true);
    expect(isBrowsersTouch([{ tagName: 'DIV', isContentEditable: true }, body], overflow)).toBe(true);
  });

  /** guardPage() on a page that only keeps its listeners; send() says whether an event was stopped. */
  function guarded() {
    const listeners = new Map<string, { fn: (e: unknown) => void; passive: unknown }>();
    const doc = {
      body,
      documentElement: { tagName: 'HTML' },
      addEventListener: (type: string, fn: (e: unknown) => void, opts?: { passive?: boolean }) => void listeners.set(type, { fn, passive: opts?.passive }),
    };
    const page = { ...canvas, ownerDocument: doc };
    const win = { document: doc, scrollX: 0, scrollY: 0, scrollTo: vi.fn(), getComputedStyle: (el: unknown) => ({ overflowY: overflow(el) }) };
    guardPage(page as unknown as HTMLCanvasElement, win as unknown as Window);
    const send = (type: string, target: unknown, fingers = 1, cancelable = true): boolean => {
      let stopped = false;
      listeners.get(type)!.fn({ target, cancelable, touches: { length: fingers }, composedPath: () => [target, body], preventDefault: () => (stopped = true) });
      return stopped;
    };
    return { listeners, page, win, send };
  }

  it('can stop touches at all (its listeners are not passive), and stops pinches everywhere', () => {
    const { listeners, page, send } = guarded();
    for (const type of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'gestureend']) expect(listeners.get(type)?.passive, type).toBe(false);
    const box = { tagName: 'TEXTAREA' };
    expect(send('gesturestart', box)).toBe(true);
    expect(send('touchmove', box, 2)).toBe(true);
    expect(send('touchmove', page, 2)).toBe(true);
  });

  it('stops taps and drags on the game only', () => {
    const { page, send } = guarded();
    const button = { tagName: 'BUTTON' };
    const note = { tagName: 'TEXTAREA' };
    expect(send('touchstart', page)).toBe(true);
    expect(send('touchmove', page)).toBe(true);
    expect(send('dblclick', page)).toBe(true);
    // A button made of HTML still gets its click, a note its caret and its scrolling.
    expect(send('touchstart', button)).toBe(false);
    expect(send('touchstart', note)).toBe(false);
    expect(send('touchmove', note)).toBe(false);
    // The browser is scrolling already: too late to stop, and saying so would only log an error.
    expect(send('touchmove', page, 1, false)).toBe(false);
  });

  it('puts the page back after a keyboard scrolled it', () => {
    const { win, send } = guarded();
    send('focusout', body);
    expect(win.scrollTo).not.toHaveBeenCalled();
    win.scrollY = 120;
    send('focusout', body);
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});

describe('index.html', () => {
  const html = readFileSync(join(__dirname, '../../index.html'), 'utf8');
  it('covers the glass, follows the sliding bars and never zooms, scrolls or selects', () => {
    const meta = /<meta[^>]*name="viewport"[^>]*>/.exec(html)?.[0] ?? '';
    for (const part of ['viewport-fit=cover', 'width=device-width', 'user-scalable=no', 'maximum-scale=1']) expect(meta).toContain(part);
    for (const rule of ['100dvh', 'overscroll-behavior: none', 'touch-action: none', '-webkit-touch-callout: none', '-webkit-user-select: none']) expect(html).toContain(rule);
    for (const side of ['top', 'right', 'bottom', 'left']) expect(html).toContain(`env(safe-area-inset-${side}`);
  });
});

describe('FULL SCREEN on a phone', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  function page(refuse = false): FullscreenDoc {
    const doc = {
      fullscreenEnabled: true,
      fullscreenElement: null as Element | null,
      documentElement: {
        requestFullscreen: () => {
          if (refuse) return Promise.reject(new Error('no'));
          doc.fullscreenElement = {} as Element;
          return Promise.resolve();
        },
      },
      exitFullscreen: () => {
        doc.fullscreenElement = null;
        return Promise.resolve();
      },
      addEventListener: () => undefined,
    };
    return doc;
  }
  afterEach(() => {
    FullScreen.use(null, null);
    Display.reset(false);
  });

  it('asks the phone to stay sideways once it is full, and only then', async () => {
    const lock = vi.fn(() => Promise.resolve());
    Display.reset(true);
    FullScreen.use(page(), { lock });
    FullScreen.toggle();
    await settle();
    expect(lock).toHaveBeenCalledExactlyOnceWith('landscape');
    FullScreen.toggle(); // out again
    await settle();
    expect(lock).toHaveBeenCalledTimes(1);
    Display.reset(false); // a computer
    FullScreen.toggle();
    await settle();
    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('stays full when the lock is refused, throws or is missing', async () => {
    Display.reset(true);
    const refusals = [
      { lock: () => Promise.reject(new Error('not supported')) },
      { lock: () => { throw new Error('not supported'); } },
      {},
      null,
    ];
    for (const orientation of refusals) {
      FullScreen.use(page(), orientation);
      FullScreen.toggle();
      await settle();
      expect(FullScreen.isOn()).toBe(true);
      expect(FullScreen.notice()).toBe('');
    }
  });

  it('a refusal says what to do with a finger, or with a key', async () => {
    FullScreen.use(page(true), null);
    FullScreen.toggle();
    await settle();
    Display.reset(true);
    expect(FullScreen.notice()).toBe(FULL_SCREEN_REFUSED_TOUCH);
    expect(FULL_SCREEN_REFUSED_TOUCH).not.toMatch(/KEY|CLICK/);
    Display.reset(false);
    expect(FullScreen.notice()).toBe(FULL_SCREEN_REFUSED);
  });

  it('is left out where the browser has no full screen', () => {
    FullScreen.use({ ...page(), fullscreenEnabled: false }, null);
    expect(FullScreen.available()).toBe(false);
    FullScreen.use({ ...page(), documentElement: {} }, null);
    expect(FullScreen.available()).toBe(false);
  });
});
