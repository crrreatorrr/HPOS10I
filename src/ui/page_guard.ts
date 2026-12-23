// Keeps the page still under the game on a phone: no pinch or double-tap zoom,
// no scroll, edge bounce or pull-to-refresh, no text selection and no long-press
// menu. index.html does most of it in CSS (touch-action, overscroll-behavior,
// user-select). This adds what CSS can't do in some phone browsers, which still zoom
// on a pinch, select on a long press and bounce a page that has nothing to scroll.
//
// The windows made of HTML (the feedback window, the crash panel) keep their own
// scrolling, typing and text selection: a finger on something that scrolls or
// takes text is left to the browser. Only zooming is stopped there too, because
// the page would stay zoomed in once the window is gone.

/** The part of an element these checks read (a fake in tests). */
interface PageElement {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly scrollHeight?: number;
  readonly clientHeight?: number;
}

const TEXT_TAGS = ['INPUT', 'TEXTAREA', 'SELECT'];

function takesText(el: PageElement): boolean {
  return el.isContentEditable === true || TEXT_TAGS.includes(el.tagName ?? '');
}

/** Whether a finger that landed on `path` (innermost first) is the browser's to scroll or type with. */
export function isBrowsersTouch(path: readonly unknown[], overflowY: (el: PageElement) => string): boolean {
  for (const node of path as PageElement[]) {
    // The page itself never scrolls.
    if (node.tagName === undefined || node.tagName === 'BODY' || node.tagName === 'HTML') continue;
    if (takesText(node)) return true;
    if ((node.scrollHeight ?? 0) > (node.clientHeight ?? 0) + 1 && /auto|scroll/.test(overflowY(node))) return true;
  }
  return false;
}

/** The game itself: its canvas and the bare page around it, but no HTML control or window. */
function isGame(target: EventTarget | null, canvas: HTMLCanvasElement): boolean {
  const doc = canvas.ownerDocument;
  return target === canvas || target === doc.body || target === doc.documentElement;
}

export function guardPage(canvas: HTMLCanvasElement, win: Window = window): void {
  const doc = win.document;
  const stop = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };
  const active = { passive: false } as const;
  // The pinch events only some phone browsers send.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) doc.addEventListener(type, stop, active);
  // No loupe, callout or tap-to-click on the game. The game reads pointer events, which still come.
  doc.addEventListener('touchstart', (e) => {
    if (isGame(e.target, canvas)) stop(e);
  }, active);
  doc.addEventListener('touchmove', (e) => {
    // Path, not target: the feedback window lives in a shadow root.
    if (e.touches.length > 1 || !isBrowsersTouch(e.composedPath(), (el) => win.getComputedStyle(el as Element).overflowY)) stop(e);
  }, active);
  doc.addEventListener('dblclick', (e) => {
    if (isGame(e.target, canvas)) stop(e);
  });
  // Some phones scroll the page to show a text box above the keyboard and leave it there afterwards.
  doc.addEventListener('focusout', () => {
    if (win.scrollX !== 0 || win.scrollY !== 0) win.scrollTo(0, 0);
  });
}
