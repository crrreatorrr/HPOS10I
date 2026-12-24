#!/usr/bin/env node
// Phone check in a real browser: opens the test build in headless Chromium as phones held
// sideways and plays it with real multi-touch events (CDP Input.dispatchTouchEvent), the way
// fingers arrive on a phone. Every size runs at the same time, so it takes about a minute.
//
//   HPOS_TEST_BUILD=1 npx vite build --outDir build/web-test && node tools/qa/touch_check.mjs [build_dir]
//
// On each size: the title held upright, where no tap may reach it, the title and the pause menu by
// taps, run + jump with two fingers, a finger that slides over the pad, spin dash, Time Focus with
// a third finger, a cancelled touch, lost focus, turning the phone, and pinches and drags that must
// not move the page. Then, on two sizes, the ghost: one run to the goal, and the next one beside it.
// And a computer with a touch screen, where a mouse click puts the touch controls away and a tap
// brings them back.
//
// TOUCH_SHOTS=<dir> also saves a screenshot per step. CHROMIUM_PATH picks a browser binary.
// Exit: 0 all passed, 1 any FAIL, 2 usage error.

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const dir = process.argv[2] ?? 'build/web-test';
if (!existsSync(join(dir, 'index.html'))) {
  console.error(`touch_check: no test build at ${dir} (HPOS_TEST_BUILD=1 npx vite build --outDir ${dir})`);
  process.exit(2);
}
const shots = process.env.TOUCH_SHOTS ?? '';
if (shots) mkdirSync(shots, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (size, name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${size.padEnd(9)} ${name}${detail === '' ? '' : ` (${detail})`}`);
};

/**
 * Fingers on the glass. A press or a move sends every finger that is down; touchEnd takes the
 * one that leaves (Chromium lifts the points it is given, and the rest stay down).
 */
class Hand {
  constructor(cdp) {
    this.cdp = cdp;
    this.down = new Map();
  }
  points() {
    return [...this.down].map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 }));
  }
  async press(id, p) {
    this.down.set(id, p);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: this.points() });
  }
  async move(id, p) {
    this.down.set(id, p);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: this.points() });
  }
  async lift(id) {
    const leaving = this.points().filter((p) => p.id === id);
    this.down.delete(id);
    if (leaving.length > 0) await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: leaving });
  }
  async cancel() {
    this.down.clear();
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  }
  async tap(p, hold = 60) {
    await this.press(9, p);
    await new Promise((r) => setTimeout(r, hold));
    await this.lift(9);
  }
}

/** Phones held sideways (CSS px) and a tablet; `insets` is what the notch and the home bar cover. */
const SIZES = [
  { name: '667x375', width: 667, height: 375, dpr: 2 },
  { name: '740x360', width: 740, height: 360, dpr: 3 },
  { name: '844x390', width: 844, height: 390, dpr: 3, insets: { top: 0, right: 47, bottom: 21, left: 47 }, ghost: true },
  { name: '932x430', width: 932, height: 430, dpr: 3, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
  { name: '1024x768', width: 1024, height: 768, dpr: 2, ghost: true },
];
const ACT = 'z1_retro_rush_hills';
/** Long, for a busy machine: every wait ends as soon as what it waits for is there. */
const WAIT = 60_000;
/** What is held or slid stays this far from the glass: a swipe from there means "back" on a phone (layout.ts). */
const GLASS = 24;
/** ...and what is only tapped, this far. */
const TAP_GLASS = 12;

/** In the page: what the checks read. Everything the fingers do goes through real touch events. */
function installProbe() {
  const { tree, router } = window.hpos;
  const group = (name) => tree.getFirstNodeInGroup(name);
  const css = (x, y) => {
    const r = document.getElementById('game').getBoundingClientRect();
    return { x: r.left + (x * r.width) / 424, y: r.top + (y * r.height) / 240 };
  };
  window.probe = {
    /** Speeds in px a tick. */
    player: () => {
      const p = group('player');
      return { x: p.globalPosition.x, y: p.globalPosition.y, vx: p.velocity.x, vy: p.velocity.y, ground: p.grounded, state: p.state };
    },
    held: () => group('touch_controls').heldActions().slice().sort().join('+'),
    control: (name, dx = 0, dy = 0) => {
      const c = group('touch_controls').layout[name];
      return css(c.center.x + dx, c.center.y + dy);
    },
    /** Each control's box on the glass. */
    boxes: () => {
      const l = group('touch_controls').layout;
      const names = ['pad', 'jump', 'pause', ...(group('touch_controls').focusState() === 'off' ? [] : ['focus'])];
      return names.map((name) => {
        const c = l[name];
        const a = css(c.center.x - c.radius, c.center.y - c.radius);
        const b = css(c.center.x + c.radius, c.center.y + c.radius);
        return { name, left: a.x, top: a.y, right: b.x, bottom: b.y };
      });
    },
    /** What a finger can hit on the menu on show: name -> its middle on the glass. */
    targets: () => {
      const pause = group('pause_menu');
      const scene = tree.currentScene;
      const middle = (r, k = 1) => css(r.x + r.w / 2, (r.y + r.h / 2) * k);
      if (pause?.isOpen()) return pause.sheet.targets(pause.view()).map((t) => ({ name: t.name, at: middle(t.rect) }));
      if (router.inGameplay() || !scene?.menu) return [];
      if (scene.page === 'settings') return scene.sheet.targets(scene.settingsView()).map((t) => ({ name: t.name, at: middle(t.rect) }));
      return scene.menu.items.map((it) => ({ name: typeof it.label === 'function' ? it.label() : it.label, at: middle(it.rect, 219 / 240) }));
    },
    turnHint: () => tree.root.findChildren((n) => n.name === 'RotateHint')[0]?.visible === true,
    ghost: () => {
      const g = tree.currentScene?.findChildren((n) => n.name === 'Ghost')[0];
      return g ? { visible: g.visible, presence: g.presence(), x: g.globalPosition.x } : null;
    },
  };
}

async function open(browser, size, query) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.dpr, isMobile: !size.desktop, hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const cdp = await context.newCDPSession(page);
  if (size.insets) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: size.insets });
  await page.goto(`${base}?${query}`);
  await page.waitForFunction(() => !!window.hpos && window.hpos.router.currentId !== '');
  await page.evaluate(installProbe);
  const hand = new Hand(cdp);
  const kit = {
    page, context, errors, hand, size,
    check: (name, ok, detail) => check(size.name, name, ok, detail),
    until: (fn, arg, timeout = WAIT) => page.waitForFunction(fn, arg, { polling: 'raf', timeout }).then(() => true, () => false),
    ticks: async (n) => {
      const end = (await page.evaluate(() => window.hpos.tree.physicsFrames)) + n;
      await page.waitForFunction((at) => window.hpos.tree.physicsFrames >= at, end, { polling: 'raf' });
    },
    frames: (n) => page.evaluate((count) => new Promise((done) => {
      const step = () => (--count <= 0 ? done(null) : requestAnimationFrame(step));
      requestAnimationFrame(step);
    }), n),
    held: () => page.evaluate(() => window.probe.held()),
    player: () => page.evaluate(() => window.probe.player()),
    at: (name, dx, dy) => page.evaluate(([n, x, y]) => window.probe.control(n, x, y), [name, dx, dy]),
    shot: async (name) => {
      if (shots) await page.screenshot({ path: join(shots, `${size.name}_${name}.png`) });
    },
    /** Taps a menu target by name, turning pages until it is there. */
    tapTarget: async (name) => {
      for (let page_ = 0; page_ < 12; page_++) {
        await kit.frames(20); // past the menu's own grace against stray taps
        const all = await page.evaluate(() => window.probe.targets());
        const hit = all.find((t) => t.name.startsWith(name));
        if (hit) {
          await hand.tap(hit.at);
          return hit.name;
        }
        const next = all.find((t) => t.name === 'next');
        if (!next) break;
        await hand.tap(next.at);
      }
      throw new Error(`no ${name} on the menu: ${JSON.stringify((await page.evaluate(() => window.probe.targets())).map((t) => t.name))}`);
    },
    paused: () => page.evaluate(() => window.hpos.tree.paused),
    resume: async () => {
      await kit.tapTarget('RESUME');
      return kit.until(() => !window.hpos.tree.paused);
    },
  };
  return kit;
}

const slide = async (hand, id, from, to, steps = 6) => {
  for (let i = 1; i <= steps; i++) await hand.move(id, { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
};

/** Title to pause menu and back, with the play between them. */
async function playByTouch(browser, size) {
  const k = await open(browser, size, 'mute');
  const { page, hand } = k;
  try {
    await k.until(() => window.hpos.router.currentId === 'title');
    // Upright first: nothing under "turn your device" answers, but the first tap still brings the sound.
    await page.setViewportSize({ width: size.height, height: size.width });
    await k.until(() => window.probe.turnHint());
    await k.frames(20);
    const title = () => page.evaluate(() => {
      const { router, tree } = window.hpos;
      const { page, index, busy, menu } = tree.currentScene;
      return JSON.stringify([router.currentId, page, index, busy, menu?.focus]);
    });
    const asItWas = await title();
    const answered = [];
    for (const t of await page.evaluate(() => window.probe.targets())) {
      await hand.tap(t.at);
      await k.frames(4);
      if ((await title()) !== asItWas) answered.push(t.name);
    }
    k.check('upright: no tap reaches the title', answered.length === 0, answered.join(', '));
    k.check('upright: a tap unlocks the sound', await k.until(() => window.hpos.audio.debug().context === 'running', undefined, 10_000));
    await k.shot('0_upright_title');
    await page.setViewportSize({ width: size.width, height: size.height });
    await k.until((w) => innerWidth === w && !window.probe.turnHint(), size.width);
    await k.shot('1_title');
    await k.tapTarget('START ACT');
    k.check('title: a tap starts the act', await k.until(() => window.hpos.router.inGameplay() && !!window.hpos.tree.getFirstNodeInGroup('player')));
    await k.until(() => window.probe.player().ground);

    const boxes = await page.evaluate(() => window.probe.boxes());
    const inside = (b) => {
      const glass = b.name === 'pause' ? TAP_GLASS : GLASS;
      const { left = 0, right: cut = 0, bottom = 0 } = size.insets ?? {};
      return b.left >= Math.max(glass, left) - 1 && b.right <= size.width - Math.max(glass, cut) + 1 && b.top >= 0 && b.bottom <= size.height - bottom + 1;
    };
    const outside = boxes.filter((b) => !inside(b));
    k.check('controls clear of the notch, the edges and the home bar', outside.length === 0, JSON.stringify(outside));

    // Run and jump: two fingers.
    const right = await k.at('pad', 22, 0);
    const from = await k.player();
    await hand.press(1, right);
    await k.ticks(60);
    const ran = await k.player();
    k.check('pad: runs right', ran.x > from.x + 40, `${Math.round(from.x)} -> ${Math.round(ran.x)}`);
    await hand.press(2, await k.at('jump'));
    const up = await k.until(() => !window.probe.player().ground && window.probe.player().vy < 0, undefined, 10_000);
    k.check('jump with the pad held', up && (await k.held()) === 'jump+move_right', await k.held());
    await k.shot('2_run_jump');
    await hand.lift(2);
    await k.frames(3);
    k.check('jump let go, the pad stays', (await k.held()) === 'move_right', await k.held());

    // The same finger over the pad: left, down, up.
    const left = await k.at('pad', -22, 0);
    await slide(hand, 1, right, left);
    await k.frames(3);
    const wentLeft = await k.held();
    const down = await k.at('pad', 0, 24);
    await slide(hand, 1, left, down);
    await k.frames(3);
    const wentDown = await k.held();
    const above = await k.at('pad', 0, -24);
    await slide(hand, 1, down, above);
    await k.frames(3);
    k.check('a finger slides over the pad', wentLeft === 'move_left' && wentDown === 'move_down' && (await k.held()) === 'move_up', `${wentLeft}, ${wentDown}, ${await k.held()}`);
    await hand.lift(1);
    await k.frames(3);
    k.check('lifting lets go', (await k.held()) === '', await k.held());

    // Spin dash: from a standstill hold down, tap JUMP, let go of down.
    await k.until(() => window.probe.player().ground && window.probe.player().vx === 0);
    await hand.press(1, down);
    await k.ticks(8);
    for (let i = 0; i < 3; i++) {
      await hand.press(2, await k.at('jump'));
      await k.ticks(4);
      await hand.lift(2);
      await k.ticks(4);
    }
    const charged = (await k.player()).state;
    await hand.lift(1);
    await k.ticks(6);
    const dashed = await k.player();
    k.check('spin dash', charged === 'spindash' && Math.abs(dashed.vx) > 5, `${charged}, ${dashed.vx.toFixed(1)} px a tick`);

    // Time Focus: there only with the cape, and reachable while running and jumping.
    const without = (await page.evaluate(() => window.probe.boxes())).some((b) => b.name === 'focus');
    await page.evaluate(() => {
      const { hub } = window.hpos;
      hub.relics = ['tinubu_crown'];
      hub.reach = 'ready';
      hub.revision += 1;
    });
    await k.frames(3);
    const withCape = (await page.evaluate(() => window.probe.boxes())).find((b) => b.name === 'focus');
    k.check('TIME FOCUS shows only with the cape', !without && !!withCape && inside(withCape));
    await hand.press(1, right);
    await hand.press(2, await k.at('jump'));
    await k.frames(3);
    await hand.press(3, await k.at('focus'));
    await k.frames(4);
    const three = await k.held();
    const slow = await page.evaluate(() => window.hpos.tree.timeScale);
    k.check('TIME FOCUS with a third finger', three === 'focus+jump+move_right' && slow === 0.5, `${three}, time x${slow}`);
    await k.shot('3_time_focus');
    // The phone takes the touches away (a call, a system gesture): everything lets go.
    await hand.cancel();
    await k.frames(3);
    k.check('a cancelled touch lets go of everything', (await k.held()) === '', await k.held());

    // Pinch, double tap, drags from the bars and over the canvas: the page stays put.
    const mid = { x: size.width / 2, y: size.height / 2 };
    await hand.press(1, { x: mid.x - 30, y: mid.y });
    await hand.press(2, { x: mid.x + 30, y: mid.y });
    for (let i = 1; i <= 8; i++) {
      await hand.move(1, { x: mid.x - 30 - i * 12, y: mid.y });
      await hand.move(2, { x: mid.x + 30 + i * 12, y: mid.y });
    }
    await hand.lift(2);
    await hand.lift(1);
    for (const p of [mid, { x: 12, y: size.height / 3 }]) {
      await hand.tap(p, 30);
      await hand.tap(p, 30);
      await hand.press(1, p);
      await slide(hand, 1, p, { x: p.x + 5, y: Math.max(4, p.y - 120) });
      await hand.lift(1);
    }
    await k.frames(20);
    const view = await page.evaluate(() => ({ zoom: visualViewport.scale, x: scrollX + visualViewport.offsetLeft, y: scrollY + visualViewport.offsetTop }));
    k.check('no page zoom or scroll', view.zoom === 1 && view.x === 0 && view.y === 0, JSON.stringify(view));

    // Pause, its settings, and back.
    await hand.tap(await k.at('pause'));
    k.check('pause button', await k.until(() => window.hpos.tree.paused));
    await k.frames(20);
    await k.shot('4_pause');
    await k.tapTarget('OPTIONS');
    const graphics = () => page.evaluate(() => /"graphics":"(\w+)"/.exec(Object.values(localStorage).join(' '))?.[1] ?? 'auto');
    const before = await graphics();
    await k.tapTarget('GRAPHICS');
    await k.frames(6);
    k.check('settings: a tap changes GRAPHICS', before === 'auto' && (await graphics()) === 'full', `${before} -> ${await graphics()}`);
    await k.shot('5_settings');
    await k.tapTarget('BACK');
    k.check('RESUME by a tap', await k.resume());

    // Focus lost with two fingers down.
    await hand.press(1, right);
    await hand.press(2, await k.at('jump'));
    await k.frames(3);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await k.frames(3);
    k.check('losing focus lets go and pauses', (await k.held()) === '' && (await k.paused()), await k.held());
    await hand.lift(2);
    await hand.lift(1);
    await k.resume();

    // Turned upright with a finger down, and back.
    await hand.press(1, right);
    await k.frames(3);
    await page.setViewportSize({ width: size.height, height: size.width });
    await k.until(() => window.hpos.tree.paused);
    await k.frames(3);
    k.check('turning the phone lets go and pauses', (await k.held()) === '' && (await k.paused()), await k.held());
    await k.shot('6_upright');
    await page.setViewportSize({ width: size.width, height: size.height });
    await k.until((w) => innerWidth === w, size.width);
    await k.frames(10);
    await hand.move(1, left);
    await k.frames(3);
    k.check('a finger from before the turn does nothing', (await k.held()) === '', await k.held());
    await hand.lift(1);
    await k.resume();
    await hand.press(1, await k.at('pad', 22, 0));
    await k.frames(3);
    k.check('the pad works again', (await k.held()) === 'move_right', await k.held());
    await hand.lift(1);
  } catch (e) {
    k.check('played through', false, String(e).split('\n')[0]);
    await k.shot('failed');
  }
  k.check('no page errors', k.errors.length === 0, k.errors.slice(0, 3).join(' | '));
  await k.context.close();
}

/** One run to the goal, then the next one beside its ghost. */
async function raceGhost(browser, size) {
  const k = await open(browser, { ...size, name: `${size.name} ghost` }, `zone=${ACT}&stage=1&mute&touch`);
  const { page, hand } = k;
  const key = () => page.evaluate(() => Object.keys(localStorage).filter((n) => n.includes('/ghost/')).map((n) => ({ key: n, size: localStorage.getItem(n).length })));
  const playing = () => k.until(() => window.hpos.router.inGameplay() && window.hpos.tree.getFirstNodeInGroup('player')?.grounded);
  try {
    await playing();
    k.check('no ghost on the first run', (await page.evaluate(() => window.probe.ghost()))?.visible !== true && (await key()).length === 0);
    await hand.press(1, await k.at('pad', 22, 0));
    await k.ticks(90);
    // The middle of the act is skipped: he is put down shortly before the goal.
    await page.evaluate(() => {
      const { tree } = window.hpos;
      const goal = tree.getFirstNodeInGroup('goal_sign').globalPosition;
      tree.getFirstNodeInGroup('player').globalPosition = goal.sub({ x: 120, y: 30 });
    });
    const cleared = await k.until(() => Object.keys(localStorage).some((n) => n.includes('/ghost/')));
    await hand.lift(1);
    const [saved] = await key();
    k.check('the goal keeps the run', cleared, saved ? `${saved.key}, ${saved.size} characters` : 'nothing stored');
    await page.evaluate((zone) => window.hpos.router.startZone(zone, 1), ACT);
    await k.until(() => window.hpos.state.attemptTime < 1 && window.hpos.tree.getFirstNodeInGroup('player')?.grounded);
    const shown = await k.until(() => window.probe.ghost()?.visible && window.probe.ghost().presence === 1 && window.probe.ghost().x > window.probe.player().x + 50);
    k.check('the next run has the ghost ahead', shown, JSON.stringify(await page.evaluate(() => window.probe.ghost())));
    await k.shot('ghost');
    await hand.tap(await k.at('pause'));
    await k.until(() => window.hpos.tree.paused);
    await k.tapTarget('OPTIONS');
    await k.tapTarget('GHOST');
    await k.frames(3);
    k.check('GHOST off hides it at once', (await page.evaluate(() => window.probe.ghost())).visible === false);
  } catch (e) {
    k.check('ran twice', false, String(e).split('\n')[0]);
    await k.shot('failed');
  }
  k.check('no page errors', k.errors.length === 0, k.errors.slice(0, 3).join(' | '));
  await k.context.close();
}

/** A computer with a touch screen: fingers get the phone's controls, a mouse click the computer's. */
async function mouseAndFinger(browser) {
  const size = { name: 'touch PC', width: 1280, height: 600, dpr: 1, desktop: true };
  const k = await open(browser, size, `zone=${ACT}&stage=1&mute`);
  const { page, hand } = k;
  const touchMode = () => page.evaluate(() => document.querySelector('[data-touch]')?.dataset.touch === 'on');
  const tapSky = async () => {
    await hand.tap({ x: 640, y: 200 });
    await k.frames(5);
  };
  const click = async (p) => {
    await page.mouse.click(p.x, p.y, { delay: 60 });
    await k.frames(5);
  };
  const resumeRow = () => page.evaluate(() => window.probe.targets().find((t) => t.name === 'RESUME').at);
  try {
    await k.until(() => window.hpos.router.inGameplay() && window.probe.player().ground);
    await tapSky();
    k.check('a tap keeps the touch controls', await touchMode());
    await click({ x: 20, y: 300 });
    k.check('a click beside the picture puts them away, and does nothing else', !(await touchMode()) && !(await k.paused()));
    await tapSky();
    k.check('a tap brings them back', await touchMode());
    await hand.tap(await k.at('pause'));
    await k.until(() => window.hpos.tree.paused);
    await k.frames(20);
    await click(await resumeRow());
    k.check('the click that brings back the rows chooses nothing', !(await touchMode()) && (await k.paused()));
    await k.frames(20);
    await click(await resumeRow());
    k.check('the next click does', await k.until(() => !window.hpos.tree.paused, undefined, 10_000));
    await page.setViewportSize({ width: 600, height: 900 });
    await tapSky();
    const hinted = await page.evaluate(() => window.probe.turnHint());
    await click({ x: 300, y: 450 });
    k.check('in a tall window a click puts the "turn your device" hint away', hinted && !(await page.evaluate(() => window.probe.turnHint())));
  } catch (e) {
    k.check('played through', false, String(e).split('\n')[0]);
    await k.shot('failed');
  }
  k.check('no page errors', k.errors.length === 0, k.errors.slice(0, 3).join(' | '));
  await k.context.close();
}

/** The same pinch on a page that allows it does zoom: the "no page zoom" check can fail. */
async function pinchZoomsPlainPage(browser) {
  const context = await browser.newContext({ viewport: { width: 740, height: 360 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.setContent('<meta name="viewport" content="width=device-width"><body style="height:2000px">plain');
  const hand = new Hand(await context.newCDPSession(page));
  await hand.press(1, { x: 340, y: 180 });
  await hand.press(2, { x: 400, y: 180 });
  for (let i = 1; i <= 8; i++) {
    await hand.move(1, { x: 340 - i * 12, y: 180 });
    await hand.move(2, { x: 400 + i * 12, y: 180 });
  }
  await hand.lift(2);
  await hand.lift(1);
  const zoomed = await page.waitForFunction(() => visualViewport.scale > 1.2, undefined, { timeout: 10_000 }).then(() => true, () => false);
  check('plain', 'the pinch zooms a page that allows it (self-test)', zoomed);
  await context.close();
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
await Promise.all([
  pinchZoomsPlainPage(browser),
  mouseAndFinger(browser),
  ...SIZES.map((size) => playByTouch(browser, size)),
  ...SIZES.filter((size) => size.ghost).map((size) => raceGhost(browser, size)),
]);
await browser.close();
server.close();
console.log(failures ? `touch_check: ${failures} failure(s)` : `touch_check: ${SIZES.length} sizes OK`);
process.exit(failures ? 1 : 0);
