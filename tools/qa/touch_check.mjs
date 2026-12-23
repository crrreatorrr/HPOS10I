#!/usr/bin/env node
// Phone check in a real browser: opens the test build in headless Chromium as phones held
// sideways and plays it with real multi-touch events (CDP Input.dispatchTouchEvent), the way
// fingers arrive on a phone. Every size runs at the same time, so it takes about a minute.
//
//   HPOS_TEST_BUILD=1 npx vite build --outDir build/web-test && node tools/qa/touch_check.mjs [build_dir]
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

/** Fingers on the glass. Every change sends the whole set, as a browser reports it. */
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
    this.down.delete(id);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: this.points() });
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
