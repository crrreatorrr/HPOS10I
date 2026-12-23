#!/usr/bin/env node
// End-to-end check of the web build against a real hub server (the hub
// repo's local Nakama stack: `docker compose up` in metaverse-hub/server).
// A hub guest opens a portal ticket for hpos10i, the game redeems it in a
// headless browser, clears Zone 1 Act 1 with tickets, and the server is
// checked: Ticket balance, the HPOS10I Core Relic, the act-time score, no
// double payment on a retry and a reload, the Act 2 pets (once each), and
// Exit to Hub.
//
//   HUB_DIR=../metaverse-hub NAKAMA_URL=http://127.0.0.1:<port> COMPOSE_PROJECT=<project> \
//     node tools/e2e/hub_e2e.mjs
//
// The stack is always named: NAKAMA_URL and exactly one database target
// (COMPOSE_PROJECT, PG_CONTAINER or DATABASE_URL; see hub_target.mjs). It refuses
// to start without them, and stops before any check when the database does not
// hold the user it just created through NAKAMA_URL (two different stacks).
// Needs: that stack running, docker or psql for the database, Playwright.

import { createServer, request as httpRequest } from 'node:http';
import { readFileSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { confirmSameStack, HubTargetError, psqlCommand, resolveHubTarget } from './hub_target.mjs';

const require = createRequire(import.meta.url);
const HUB = resolve(process.env.HUB_DIR ?? '../metaverse-hub');
let target;
try {
  target = resolveHubTarget(process.env, join(HUB, 'server/docker-compose.yml'));
} catch (err) {
  if (!(err instanceof HubTargetError)) throw err;
  console.error(`hub e2e: refused. ${err.message}`);
  process.exit(2);
}
const NAKAMA = target.nakamaUrl;
console.log(`hub e2e: Nakama ${NAKAMA}, database ${JSON.stringify(target.db)}`);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('hub e2e: Playwright is not installed. Run `npm ci` (it is a devDependency), then `npx playwright install chromium`.');
  process.exit(2);
}
const env = Object.fromEntries(
  readFileSync(join(HUB, 'server/.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const SERVER_KEY = env.NAKAMA_SERVER_KEY;
let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${label}`);
  if (!ok) failures++;
};

// 1. Build the game with the local server key, and the test hooks (window.hpos) this check drives.
// The local hub's usual key is Nakama's stock one. A build refuses that as its own key (vite.config.ts),
// and one without a key already uses it on this machine.
const out = mkdtempSync(join(tmpdir(), 'hpos-e2e-'));
const build = spawnSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], {
  env: { ...process.env, HPOS_NAKAMA_SERVER_KEY: SERVER_KEY === 'defaultkey' ? '' : SERVER_KEY, HPOS_HUB_URL: '/hub/', HPOS_TEST_BUILD: '1' },
  encoding: 'utf8',
});
if (build.status !== 0) {
  console.error(build.stderr || build.stdout);
  process.exit(2);
}

// 2. Serve it same-origin with /v2 proxied to Nakama (like the hub's dev server).
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml' };
const nakama = new URL(NAKAMA);
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/v2/')) {
    const proxied = httpRequest(
      { host: nakama.hostname, port: nakama.port, path: req.url, method: req.method, headers: { ...req.headers, host: nakama.host } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    proxied.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(proxied);
    return;
  }
  let p = url.pathname;
  if (p.startsWith('/hub')) {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>hub</title>hub');
    return;
  }
  if (p.endsWith('/')) p += 'index.html';
  const f = join(out, p);
  if (!existsSync(f) || !statSync(f).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// 3. A hub guest opens a ranked portal ticket for hpos10i.
const basic = `Basic ${Buffer.from(`${SERVER_KEY}:`).toString('base64')}`;
const auth = await (
  await fetch(`${NAKAMA}/v2/account/authenticate/device?create=true`, {
    method: 'POST',
    headers: { Authorization: basic, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: crypto.randomUUID() }),
  })
).json();
const userId = JSON.parse(Buffer.from(auth.token.split('.')[1], 'base64url').toString()).uid;
async function portalTicket() {
  const r = await fetch(`${NAKAMA}/v2/rpc/portal.enter?unwrap=true`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ game: 'hpos10i', ranked: true }),
  });
  const body = await r.json();
  if (!body.ticket) throw new Error(`portal.enter: ${JSON.stringify(body)}`);
  return body.ticket;
}

function sql(query) {
  const [cmd, args] = psqlCommand(target, query);
  return execFileSync(cmd, args, { encoding: 'utf8' }).trim();
}
// Before any check reads it: the database must be this Nakama's.
try {
  confirmSameStack(target, userId, sql);
} catch (err) {
  if (!(err instanceof HubTargetError)) throw err;
  console.error(`hub e2e: refused. ${err.message}`);
  server.close();
  process.exit(2);
}
const balance = () => Number(sql(`SELECT COALESCE((SELECT balance FROM game.tickets_balance WHERE user_id = '${userId}' AND game_id = 'hpos10i'), 0)`));
const relic = () => Number(sql(`SELECT count(*) FROM game.relic_claim WHERE user_id = '${userId}' AND relic_id = 'hpos10i_core'`));
const pets = () => sql(`SELECT string_agg(item_id, ',' ORDER BY item_id) FROM game.item_owned WHERE user_id = '${userId}'`);
const owns = (item) => pets().split(',').includes(item);
const score = () => sql(`SELECT value FROM game.ranked_score WHERE user_id = '${userId}' AND board_id = 'hpos10i_act_time'`);
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// 4. The game redeems the ticket and clears Zone 1 Act 1 with 23 tickets.
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('response', async (r) => {
  if (!r.url().includes('/v2/')) return;
  let body = '';
  try {
    body = (await r.text()).slice(0, 240);
  } catch {
    body = '?';
  }
  logs.push(`http ${r.status()} ${new URL(r.url()).pathname} <- ${(r.request().postData() ?? '').slice(0, 160)} -> ${body}`);
});
await page.goto(`${base}/?zone=z1_retro_rush_hills&stage=1&mute#t=${await portalTicket()}`);
await page.waitForFunction(() => window.hpos && window.hpos.hub.reach !== 'pending' && window.hpos.router.inGameplay(), null, { timeout: 20000 });
const hub = await page.evaluate(() => ({ reach: window.hpos.hub.reach, inSession: window.hpos.hub.inSession, ranked: window.hpos.hub.ranked }));
check(hub.reach === 'ready' && hub.inSession, `ticket redeemed: reach ${hub.reach}, session ${hub.inSession}, ranked ${hub.ranked}`);
check(!(await page.evaluate(() => location.hash.includes('t='))), 'the ticket is stripped from the URL');

// A forced clear takes no time, but the hub refuses an act time under 23 s (implausible_score)
// and the game keeps no best time under 1 s: the attempt clock is set to a time a player can run.
const CLEAR_SECONDS = 61;
async function clearAct(tickets) {
  await page.evaluate(
    ([n, seconds]) => {
      const h = window.hpos;
      h.state.addTickets(n);
      h.state.attemptTime = seconds;
      h.tree.getFirstNodeInGroup('level_root').completeLevel();
    },
    [tickets, CLEAR_SECONDS],
  );
}
await clearAct(23); // over the 20-per-act maximum: the game banks 20
check(await until(() => balance() === 20), `server balance after a 23-ticket clear: ${balance()} (want 20, the per-act maximum)`);
check(await until(() => page.evaluate(() => window.hpos.hub.balanceKnown && window.hpos.hub.ticketBalance === 20)), 'the game shows the server balance');
check(await until(() => relic() === 1), `HPOS10I Core granted for the Zone 1 Act 1 clear (claims: ${relic()})`);
check(await until(() => score() === String(CLEAR_SECONDS)), `act time posted to the board: ${score() || 'none'} (want ${CLEAR_SECONDS})`);
const saved = await page.evaluate(() => ({ cleared: window.hpos.hub.isCleared('z1_retro_rush_hills', 1), best: window.hpos.hub.bestTime('z1_retro_rush_hills', 1) }));
check(saved.cleared && saved.best === CLEAR_SECONDS, `the clear and its time are saved: ${JSON.stringify(saved)}`);

// 5. A retry of the same attempt and a reload never pay twice.
await page.evaluate(() => window.hpos.state.completeLevel());
await new Promise((r) => setTimeout(r, 2000));
check(balance() === 20, `a repeated clear of the same attempt pays nothing: ${balance()}`);
await page.reload();
await page.waitForFunction(() => window.hpos && window.hpos.hub.reach !== 'pending', null, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 2000));
const afterReload = await page.evaluate(() => ({ reach: window.hpos.hub.reach, inSession: window.hpos.hub.inSession, cached: Object.keys(sessionStorage) }));
check(afterReload.inSession, `the reload reuses the tab session (${JSON.stringify(afterReload)})`);
check(balance() === 20, `the reload resends nothing already paid: ${balance()}`);

// 6. A new attempt (the next act) pays again.
await page.evaluate(() => window.hpos.router.startZone('z1_retro_rush_hills', 2));
await page.waitForFunction(() => window.hpos.router.currentId === 'level:z1_retro_rush_hills/act2', null, { timeout: 20000 });
await clearAct(7);
check(await until(() => balance() === 27), `a new attempt pays: ${balance()} (want 27)`);

// 6b. Act 2 clears grant their pets (hub M6 item rules), once each.
check(await until(() => owns('pet_honk_sproto')), `Zone 1 Act 2 grants pet_honk_sproto (owned: ${pets() || 'none'})`);
await page.evaluate(() => window.hpos.router.startZone('z2_wizard_academy', 2));
await page.waitForFunction(() => window.hpos.router.currentId === 'level:z2_wizard_academy/act2', null, { timeout: 20000 });
await clearAct(0);
check(await until(() => owns('pet_spiral_sproto')), `Zone 2 Act 2 grants pet_spiral_sproto (owned: ${pets() || 'none'})`);
await page.evaluate(() => window.hpos.router.startZone('z1_retro_rush_hills', 2));
await page.waitForFunction(() => window.hpos.router.currentId === 'level:z1_retro_rush_hills/act2', null, { timeout: 20000 });
await clearAct(0);
await new Promise((r) => setTimeout(r, 2000));
check(pets() === 'pet_honk_sproto,pet_spiral_sproto', `a second Zone 1 Act 2 clear grants nothing new: ${pets()}`);
check(balance() === 27, `clears with no tickets pay nothing: ${balance()}`);

// 7. A player stuck by an older build: an over-cap earn queued in the SDK
//    outbox. The next launch must still reach the hub.
await page.evaluate(async () => {
  const token = JSON.parse(sessionStorage.getItem('hub:hpos10i:session')).token;
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('hub-outbox', 1);
    req.onsuccess = () => {
      const tx = req.result.transaction('writes', 'readwrite');
      tx.objectStore('writes').put({ key: crypto.randomUUID(), rpc: 'tickets.earn', body: { amount: 137, reason: 'level_end' }, token, gameId: 'hpos10i' });
      tx.oncomplete = () => resolve(null);
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
});
await page.reload();
await page.waitForFunction(() => window.hpos && window.hpos.hub.reach !== 'pending', null, { timeout: 20000 });
const stuck = await page.evaluate(() => ({ reach: window.hpos.hub.reach, inSession: window.hpos.hub.inSession }));
check(stuck.reach === 'ready' && stuck.inSession, `a launch with an undeliverable queued earn still reaches the hub (${JSON.stringify(stuck)})`);
check(balance() === 27, `and pays nothing for it: ${balance()}`);

// 8. Exit to Hub returns to the hub page with #from=hpos10i.
await page.evaluate(() => window.hpos.hub.exitToHub());
check(await until(() => page.url().includes('/hub/#from=hpos10i')), `Exit to Hub: ${page.url()}`);

// 9. A browser that blocks IndexedDB still pays a clear, once (HUB-2, SDK 0.16.0).
const blocked = await (await browser.newContext()).newPage();
blocked.on('pageerror', (e) => errors.push(String(e)));
await blocked.addInitScript(() => {
  Object.defineProperty(window, 'indexedDB', {
    get() {
      throw new DOMException('blocked', 'SecurityError');
    },
  });
});
await blocked.goto(`${base}/?zone=z2_wizard_academy&stage=1&mute#t=${await portalTicket()}`);
await blocked.waitForFunction(() => window.hpos && window.hpos.hub.reach !== 'pending' && window.hpos.router.inGameplay(), null, { timeout: 20000 });
await blocked.evaluate((seconds) => {
  const h = window.hpos;
  h.state.addTickets(5);
  h.state.attemptTime = seconds;
  h.tree.getFirstNodeInGroup('level_root').completeLevel();
}, CLEAR_SECONDS);
check(await until(() => balance() === 32), `with IndexedDB blocked a clear pays: ${balance()} (want 32)`);
await blocked.reload();
await blocked.waitForFunction(() => window.hpos && window.hpos.hub.reach !== 'pending', null, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 2000));
check(balance() === 32, `and a reload does not pay it again: ${balance()}`);

if (failures || process.env.E2E_VERBOSE) console.log(logs.filter((l) => !l.includes('Canvas2D')).join('\n'));
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
await browser.close();
server.close();
console.log(failures ? `hub e2e: ${failures} failure(s)` : 'hub e2e: all OK');
process.exit(failures ? 1 : 0);
