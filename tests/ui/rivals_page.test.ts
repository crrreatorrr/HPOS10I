// The RIVAL row and its page in the title's settings: there only on Zone 1 Act 1's ticket while the hub
// has ghosts, what the rows and the lines under them say, choosing by keys and by touch, a long list,
// and a list that is loading, empty, old or did not come.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { GhostRaces, RACE_ACT } from '../../src/ghost/races';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import { Fonts } from '../../src/runtime/font';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import type { Rect2 } from '../../src/runtime/vec2';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { Display } from '../../src/ui/display';
import { FullScreen } from '../../src/ui/fullscreen';
import { chosenHint, raceInstead, rivalHint, rivalValue } from '../../src/ui/rivals/race_words';
import * as page from '../../src/ui/rivals/rivals_page';
import { registerUiScenes } from '../../src/ui/setup';
import { BOX_W, ROW_W } from '../../src/ui/ticket_press/fit';
import { FOOTER_LINES, FOOTER_W, type SheetView, type TicketSheet } from '../../src/ui/ticket_press/press';
import { GHOST_SHARED_HELP, OPTION_ROWS, settingHint, settingItems, settingValue } from '../../src/ui/ticket_press/settings';
import { computeMetrics, NO_INSETS, Viewport } from '../../src/ui/viewport';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';
import { busyHub, enter, RaceHub, row, SAMPLE_TEXT, settle } from '../ghost/race_hub';

/** One clock for all tests that only goes forward, ten minutes on for each: no call of one counts for the next. */
let clock = 0;
/** Frames until rows that came up on their own take a press. */
const READY = 33;
const OWN_KEY = `${SAVE_KEYS.ghost}${RACE_ACT}`;
const GHOST_ROW = OPTION_ROWS.find((r) => r.key === 'ghost')!;

const labels = (menu: MenuList) => menu.items.filter((it) => it.visible !== false).map(labelOf);
const rows = (screen: ZoneSelect) => screen.rivals.menu.items.map((it) => [labelOf(it), settingValue(it)].filter(Boolean).join(' / '));
const parts = (screen: ZoneSelect) => screen as unknown as { sheet: TicketSheet; sheetView(): SheetView; index: number; browsed: boolean };

beforeAll(registerUiScenes);
beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime((clock += 600_000));
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  // Somebody who has a best run of the act on this device.
  Storage.use(memoryStore());
  Storage.store.setItem(OWN_KEY, SAMPLE_TEXT);
  Settings.reset();
  HubClient.shutdown();
  GameState.resetGame();
  Input.releaseAll();
  Display.reset(false);
  tree.changeSceneNow(() => new Node('Empty'));
  tree.advance(1);
});
afterEach(() => {
  tree.changeSceneNow(() => new Node('Empty'));
  HubClient.shutdown();
  FullScreen.use(null, null);
  Input.releaseAll();
  Display.reset(false);
  Viewport.use({ winW: 424, winH: 240, insets: NO_INSETS, left: 0, top: 0, width: 424, height: 240, scale: 1 });
  SceneRouter.zoneId = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function key(action: Action): void {
  Input.actionPress(action, 'test');
  tree.advance(1);
  Input.actionRelease(action, 'test');
  tree.advance(1);
}

function settings(title = true): ZoneSelect {
  const screen = tree.changeSceneNow(() => new ZoneSelect(title)) as ZoneSelect;
  screen.showSettings();
  tree.advance(1);
  return screen;
}

async function arrive(frames = 2): Promise<void> {
  await settle();
  tree.advance(frames);
}

function focusOn(menu: MenuList, label: string): void {
  const index = menu.items.findIndex((it) => labelOf(it) === label);
  expect(index, label).toBeGreaterThanOrEqual(0);
  menu.setFocus(index, true);
  tree.advance(1);
}

/** The title's settings with the RIVAL page open; with `wait` its list has not come yet. */
async function openPage(hub: RaceHub, wait = false): Promise<ZoneSelect> {
  await enter(hub);
  const screen = settings();
  focusOn(screen.options, 'RIVAL');
  key('ui_accept');
  expect(screen.page).toBe('rivals');
  if (!wait) await arrive(READY);
  return screen;
}

function tapOn(screen: ZoneSelect, name: string): void {
  const { sheet, sheetView } = parts(screen);
  const find = (): Rect2 | undefined => sheet.targets(sheetView.call(screen)).find((t) => t.name === name)?.rect;
  for (let i = 0; i < 20 && !find(); i++) sheet.turn(sheetView.call(screen), 1);
  const at = find();
  expect(at, name).toBeDefined();
  tree.advance(2);
  for (const phase of ['down', 'up'] as const) {
    Input.pointerEvent(at!.center, phase, 1, true);
    tree.advance(1);
  }
}

describe('the RIVAL row', () => {
  it('comes after GHOST while the hub has ghosts, and without them the settings are what they were', async () => {
    const hub = busyHub();
    // SIGN IN comes and goes with the session.
    const now = (title: boolean) => labels(settings(title).options).filter((l) => l !== 'SIGN IN');
    for (const title of [true, false]) {
      HubClient.shutdown();
      const before = now(title);
      expect(before).not.toContain('RIVAL');
      expect(before.length).toBeGreaterThan(5);
      hub.supports = false;
      for (const kind of ['old', 'norpc', 'new'] as const) {
        await enter(hub, kind);
        expect(now(title), kind).toEqual(before);
      }
      hub.supports = true;
      hub.session = false;
      await enter(hub);
      expect(now(title)).toEqual(before);
      hub.session = true;
      await enter(hub);
      const all = now(title);
      expect(all.filter((l) => l !== 'RIVAL')).toEqual(before);
      expect(all[all.indexOf('RIVAL') - 1]).toMatch(/^GHOST/);
      // Nothing was asked for before somebody opened the page.
      expect(hub.calls).toEqual([]);
    }
  });

  it('is on the ticket of Zone 1 Act 1 only, the one act with races', async () => {
    await enter(busyHub());
    const screen = settings();
    const shown: string[] = [];
    const { tickets } = screen as unknown as { tickets?: unknown[] };
    for (let i = 0; i < (tickets?.length ?? 12); i++) {
      parts(screen).index = i;
      const t = (screen as unknown as { selected(): { zone: { id: string }; act: number; boss: boolean } | undefined }).selected();
      if (!t) break;
      tree.advance(1);
      if (labels(screen.options).includes('RIVAL')) shown.push(`${t.zone.id}:${t.act}${t.boss ? ' boss' : ''}`);
    }
    expect(shown).toEqual(['z1_retro_rush_hills:1']);
  });

  it('goes when the session ends, and the focus stays on a row that is there', async () => {
    const hub = busyHub();
    await enter(hub);
    const screen = settings();
    focusOn(screen.options, 'RIVAL');
    hub.end();
    tree.advance(1);
    expect(labels(screen.options)).not.toContain('RIVAL');
    expect(screen.options.isUsable(screen.options.focus)).toBe(true);
    expect(labelOf(screen.options.focused!)).not.toBe('RIVAL');
  });

  it('says whom the player races, and why not the one he chose', async () => {
    const hub = busyHub();
    await enter(hub);
    expect([rivalValue(), rivalHint()]).toEqual(['MY BEST', 'YOU RACE YOUR BEST RUN ON THIS DEVICE. CHOOSE A FRIEND OR ONE OF THE BEST INSTEAD.']);
    const ann = { userId: 'ann', name: 'ANN', ticks: 3323 };
    const choosing = GhostRaces.choose(ann);
    expect([rivalValue(), rivalHint()]).toEqual(['ANN: LOADING', 'THE GHOST OF ANN IS LOADING. UNTIL IT IS HERE YOU RACE YOUR OWN BEST RUN.']);
    await choosing;
    expect([rivalValue(), rivalHint()]).toEqual(['ANN 0:55.38', 'YOU RACE ANN FROM THE NEXT START OF THIS ACT.']);
    Settings.data.ghost = false;
    expect([rivalValue(), rivalHint()]).toEqual(['GHOST IS OFF', 'TURN GHOST ON TO RACE ONE.']);
    Settings.data.ghost = true;
    hub.trouble['ghosts.get'] = ['offline'];
    await GhostRaces.choose(ann);
    expect([rivalValue(), rivalHint()]).toEqual(['MY BEST, NOT ANN', 'THE GHOST OF ANN DID NOT LOAD, SO YOU RACE YOUR OWN BEST RUN. CHOOSE IT AGAIN TO RETRY.']);
    hub.texts.delete('ann');
    await GhostRaces.choose(ann);
    expect([rivalValue(), rivalHint()]).toEqual(['MY BEST, NOT ANN', 'ANN HAS NO GHOST FOR THIS ACT NOW, SO YOU RACE YOUR OWN BEST RUN.']);
  });
});

describe('the page', () => {
  it('lists the own best, the friends and the best, nobody twice, and races the one that is chosen', async () => {
    const hub = busyHub();
    const screen = await openPage(hub);
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'ANN / FRIEND 0:55.38', 'BOB / FRIEND 1:00.00', 'ZOE / TOP 0:50.00', 'MAX / TOP 0:56.66', 'BACK']);
    expect(labelOf(screen.rivals.menu.focused!)).toBe('MY BEST');
    expect(screen.rivals.hint()).toBe(`YOUR BEST RUN ON THIS DEVICE. ${page.FIRST_HINT}`);
    key('ui_down');
    expect(screen.rivals.hint()).toBe('CHOOSE TO RACE ANN.');
    key('ui_accept');
    expect(rows(screen)[1]).toBe('ANN / LOADING');
    await arrive();
    expect(rows(screen).slice(0, 2)).toEqual(['MY BEST', 'ANN / CHOSEN 0:55.38']);
    expect(screen.rivals.hint()).toBe('YOU RACE ANN FROM THE NEXT START OF THIS ACT.');
    // Pressed again: he is here already.
    key('ui_accept');
    await arrive();
    expect(hub.of('ghosts.get').length).toBe(1);
    // Back on the settings the focus is on the row, which says it too.
    key('ui_cancel');
    expect(screen.page).toBe('settings');
    expect(labelOf(screen.options.focused!)).toBe('RIVAL');
    expect(settingValue(screen.options.focused!)).toBe('ANN 0:55.38');
    // Opened again, the focus is on the one who is raced, and MY BEST takes him back.
    key('ui_accept');
    await arrive(READY);
    expect(labelOf(screen.rivals.menu.focused!)).toBe('ANN');
    key('ui_up');
    key('ui_accept');
    expect(GhostRaces.rival).toBeNull();
    expect(rows(screen)[0]).toBe('MY BEST / CHOSEN');
  });

  it('says so when his ghost did not come, and tries again when he is chosen again', async () => {
    const hub = busyHub();
    const screen = await openPage(hub);
    hub.trouble['ghosts.get'] = ['offline'];
    focusOn(screen.rivals.menu, 'ZOE');
    key('ui_accept');
    await arrive();
    expect(rows(screen)[3]).toBe('ZOE / NOT HERE');
    expect(screen.rivals.hint()).toMatch(/^THE GHOST OF ZOE DID NOT LOAD, SO YOU RACE YOUR OWN BEST RUN/);
    key('ui_accept');
    await arrive();
    expect(rows(screen)[3]).toBe('ZOE / CHOSEN 0:55.38');
  });

  it('shows loading, failed, empty and old lists as what they are', async () => {
    const hub = busyHub();
    hub.trouble['ghosts.list'] = ['offline', { code: 'rate_limited' }];
    const screen = await openPage(hub, true);
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'LOADING', 'BACK']);
    expect(screen.rivals.hint()).toBe(page.LOADING_HINT);
    await arrive();
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'TRY AGAIN', 'BACK']);
    expect(screen.rivals.hint()).toBe(`${page.FAILED_HINT}, OR RACE YOUR OWN BEST RUN.`);
    focusOn(screen.rivals.menu, 'TRY AGAIN');
    key('ui_accept');
    await arrive();
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'TRY AGAIN', 'BACK']);
    key('ui_accept');
    await arrive(READY);
    expect(rows(screen).length).toBe(6);
    // Opened again without an answer: the list from before, and that it is.
    key('ui_cancel');
    hub.trouble['ghosts.list'] = ['offline'];
    key('ui_accept');
    await arrive();
    expect(rows(screen).length).toBe(6);
    expect(screen.rivals.hint()).toBe(page.OLD_LIST_HINT);

    const empty = await openPage(new RaceHub());
    expect(rows(empty)).toEqual(['MY BEST / CHOSEN', 'BACK']);
    expect(empty.rivals.hint()).toBe(`${page.EMPTY_HINT} ${page.FIRST_HINT}`);
    // A guest's run is not sent, so he is not told to make one.
    const guests = new RaceHub();
    guests.guest = true;
    expect((await openPage(guests)).rivals.hint()).toBe(page.EMPTY_HINT);
  });

  it('promises no own best run where this device has none', async () => {
    Storage.store.removeItem(OWN_KEY);
    const hub = busyHub();
    hub.trouble['ghosts.list'] = ['offline'];
    const ann = { userId: 'ann', name: 'ANN', ticks: 3323 };
    await enter(hub);
    expect([rivalValue(), rivalHint()]).toEqual(['MY BEST: NO RUN', 'YOU HAVE NO RUN ON THIS DEVICE YET. CHOOSE A FRIEND OR ONE OF THE BEST TO RACE.']);
    const screen = await openPage(hub);
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN, NO RUN', 'TRY AGAIN', 'BACK']);
    expect(screen.rivals.hint()).toBe(`${page.FAILED_HINT}.`);
    await GhostRaces.load();
    await arrive(READY);
    expect(screen.rivals.hint()).toBe(`YOU HAVE NO RUN ON THIS DEVICE YET. ${page.FIRST_HINT}`);
    focusOn(screen.rivals.menu, 'ANN');
    hub.trouble['ghosts.get'] = ['offline'];
    key('ui_accept');
    expect(screen.rivals.hint()).toBe('THE GHOST OF ANN IS LOADING. UNTIL IT IS HERE YOU RACE NO GHOST.');
    await arrive();
    expect(rows(screen).slice(0, 2)).toEqual(['MY BEST / NO RUN YET', 'ANN / NOT HERE']);
    expect(screen.rivals.hint()).toBe('THE GHOST OF ANN DID NOT LOAD, SO YOU RACE NO GHOST. CHOOSE IT AGAIN TO RETRY.');
    expect(rivalValue()).toBe('ANN: NOT HERE');
    hub.texts.delete('ann');
    await GhostRaces.choose(ann);
    expect([rivalValue(), rivalHint()]).toEqual(['ANN: NOT HERE', 'ANN HAS NO GHOST FOR THIS ACT NOW, SO YOU RACE NO GHOST.']);
    // A run that this version cannot race is none.
    Storage.store.setItem(OWN_KEY, SAMPLE_TEXT.replace('CQDA', 'CQDB'));
    expect(rivalValue()).toBe('ANN: NOT HERE');
    Storage.store.setItem(OWN_KEY, SAMPLE_TEXT);
    expect(rivalValue()).toBe('MY BEST, NOT ANN');
    Storage.store.removeItem(OWN_KEY);
    hub.end();
    tree.advance(1);
    expect(screen.rivals.hint()).toBe(`${page.ENDED_HINT} YOU RACE NO GHOST.`);
  });

  it('says that others can race the player\'s runs before the first one goes, and what GHOST off does', async () => {
    const hub = busyHub();
    const screen = await openPage(hub);
    const said = () => [settingHint(ghostRow()), screen.rivals.hint()];
    const ghostRow = () => settingItems().find((it) => it.data === GHOST_ROW)!;
    expect(said()).toEqual([GHOST_SHARED_HELP, `YOUR BEST RUN ON THIS DEVICE. ${page.FIRST_HINT}`]);
    Settings.data.ghost = false;
    expect(said()).toEqual([GHOST_SHARED_HELP, page.GHOST_OFF_HINT]);
    // One that went before stays at the hub.
    hub.mine = row('player', 3000);
    await GhostRaces.load();
    tree.advance(1);
    expect(screen.rivals.hint()).toBe(`${page.NOT_SENT_HINT} OTHERS CAN RACE YOUR RUN OF 0:50.00.`);
    focusOn(screen.rivals.menu, 'ANN');
    expect(screen.rivals.hint()).toBe(page.GHOST_OFF_HINT);
    focusOn(screen.rivals.menu, 'MY BEST');
    Settings.data.ghost = true;
    expect(screen.rivals.hint()).toBe('YOUR BEST RUN ON THIS DEVICE. OTHERS CAN RACE YOUR RUN OF 0:50.00.');
    // Nothing of a guest is sent, and without the hub nothing is: the words are what they were.
    const guests = busyHub();
    guests.guest = true;
    const guest = await openPage(guests);
    expect([settingHint(ghostRow()), guest.rivals.hint()]).toEqual([GHOST_ROW.help, 'YOUR BEST RUN ON THIS DEVICE.']);
    HubClient.shutdown();
    expect(settingHint(ghostRow())).toBe('RACE YOUR BEST RUN ON THIS DEVICE');
    guests.guest = false;
    await enter(guests, 'old');
    expect(settingHint(ghostRow())).toBe('RACE YOUR BEST RUN ON THIS DEVICE');
  });

  it('gives a rival one name: the one in the newest list', async () => {
    const hub = busyHub();
    const screen = await openPage(hub);
    focusOn(screen.rivals.menu, 'ANN');
    key('ui_accept');
    await arrive();
    key('ui_cancel');
    hub.friends = [row('ann', 3323, '')];
    key('ui_accept');
    await arrive(READY);
    expect(rows(screen)[1]).toBe('PLAYER ANN / CHOSEN 0:55.38');
    expect(screen.rivals.hint()).toBe('YOU RACE PLAYER ANN FROM THE NEXT START OF THIS ACT.');
    key('ui_cancel');
    expect(settingValue(screen.options.focused!)).toBe('PLAYER ANN 0:55.38');
  });

  it('a guest can choose a rival', async () => {
    const hub = busyHub();
    hub.guest = true;
    const screen = await openPage(hub);
    focusOn(screen.rivals.menu, 'ZOE');
    key('ui_accept');
    await arrive();
    expect(GhostRaces.rival).toMatchObject({ userId: 'zoe', state: 'ready' });
  });

  it('a press meant for what was there before the list came chooses nobody, BACK works at once', async () => {
    for (const frames of [1, 6, 25]) {
      const hub = busyHub();
      let open: () => void = () => undefined;
      hub.gate = new Promise((done) => (open = done));
      const screen = await openPage(hub, true);
      key('ui_down');
      open();
      await settle();
      tree.advance(frames);
      key('ui_down');
      key('ui_accept');
      await arrive();
      expect(hub.of('ghosts.get'), `${frames} frames`).toEqual([]);
      tree.advance(READY);
      key('ui_accept');
      await arrive();
      expect(hub.of('ghosts.get').length, `${frames} frames`).toBe(1);
      key('ui_cancel');
      expect(screen.page).toBe('settings');
    }
  });

  it('a slow list keeps nobody waiting: BACK works, and the late answer opens nothing', async () => {
    const hub = busyHub();
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    const screen = await openPage(hub, true);
    key('ui_cancel');
    expect(screen.page).toBe('settings');
    open();
    await arrive();
    expect(screen.page).toBe('settings');
  });

  it('is empty but for BACK once the session has ended, or the hub has switched races off', async () => {
    const hub = busyHub();
    let screen = await openPage(hub);
    focusOn(screen.rivals.menu, 'BOB');
    key('ui_accept');
    await arrive();
    hub.end();
    tree.advance(1);
    expect(rows(screen)).toEqual(['BACK']);
    expect(screen.rivals.hint()).toBe(`${page.ENDED_HINT} YOU RACE YOUR OWN BEST RUN.`);
    expect(GhostRaces.rival).toBeNull();
    key('ui_accept');
    expect(screen.page).toBe('settings');
    expect(labels(screen.options)).not.toContain('RIVAL');
    expect(screen.options.isUsable(screen.options.focus)).toBe(true);

    const off = busyHub();
    screen = await openPage(off);
    off.trouble['ghosts.get'] = [{ code: 'unsupported' }];
    focusOn(screen.rivals.menu, 'BOB');
    key('ui_accept');
    await arrive();
    expect(rows(screen)).toEqual(['BACK']);
    expect(screen.rivals.hint()).toBe(`${page.OFF_HINT} YOU RACE YOUR OWN BEST RUN.`);
  });

  it('asks the hub of a visit that begins under the open page: the session goes on, or another player comes', async () => {
    const hub = busyHub();
    const screen = await openPage(hub);
    hub.end('expired', true);
    tree.advance(1);
    expect(rows(screen)).toEqual(['BACK']);
    hub.resume();
    tree.advance(1);
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'LOADING', 'BACK']);
    await arrive();
    expect(rows(screen).length).toBe(6);

    hub.playerId = 'other';
    hub.friends = [row('kim', 3500, 'Kim')];
    hub.best = [];
    await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
    tree.advance(1);
    await arrive();
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'KIM / FRIEND 0:58.33', 'BACK']);

    // Once for each of them. A list that does not come is not asked for again and again.
    expect(hub.of('ghosts.list').length).toBe(3);
    hub.trouble['ghosts.list'] = ['offline', 'offline'];
    hub.playerId = 'third';
    await HubClient.init({ sdk: hub.sdk(), hubUrl: '/hub/', visitStarting: true });
    for (let i = 0; i < 5; i++) await arrive(60);
    expect(hub.of('ghosts.list').length).toBe(4);
    expect(rows(screen)).toEqual(['MY BEST / CHOSEN', 'TRY AGAIN', 'BACK']);
  });

  it('stays with its act: progress that arrives while it is open turns no ticket', async () => {
    const screen = await openPage(busyHub());
    const view = () => parts(screen).sheetView.call(screen);
    const [zone, next] = ZoneRegistry.allZones();
    const { context } = view();
    HubClient.save.recordStageClear(next!.id, 1);
    HubClient.stateChanged.emit();
    tree.advance(1);
    expect(view().context).toBe(context);
    key('ui_cancel');
    expect(labelOf(screen.options.focused!)).toBe('RIVAL');
    expect((screen as unknown as { selected(): { zone: { id: string }; act: number } }).selected()).toMatchObject({ zone: { id: zone!.id }, act: 1 });
  });

  it('keeps the one who is raced in the list when he is not among the best any more', async () => {
    const hub = busyHub();
    let screen = await openPage(hub);
    focusOn(screen.rivals.menu, 'MAX');
    key('ui_accept');
    await arrive();
    key('ui_cancel');
    hub.best = hub.best.filter((r) => r.userId !== 'max');
    key('ui_accept');
    await arrive(READY);
    screen = tree.currentScene as ZoneSelect;
    expect(rows(screen).slice(0, 3)).toEqual(['MY BEST', 'MAX / CHOSEN 0:55.38', 'ANN / FRIEND 0:55.38']);
  });
});

/** A hub with as many as the contract sends: 20 friends and 5 of the best, with the longest names. */
function fullHub(): RaceHub {
  const hub = new RaceHub();
  hub.mine = row('player', 3000);
  const name = (i: number) => (i % 2 ? `${'W'.repeat(22)}${String(i).padStart(2, '0')}` : `M ${i}`);
  hub.friends = Array.from({ length: 20 }, (_, i) => row(`f${i}`, 35_000 + i, name(i)));
  hub.best = Array.from({ length: 5 }, (_, i) => row(`b${i}`, 34_000 + i, name(i + 20)));
  for (const r of [...hub.friends, ...hub.best]) hub.texts.set(r.userId, SAMPLE_TEXT);
  return hub;
}

describe('a long list', () => {
  it('goes to its end and back by keys, one row a press, and round', async () => {
    const screen = await openPage(fullHub());
    const { menu } = screen.rivals;
    const all = labels(menu);
    expect(all.length).toBe(27);
    const walk = (action: Action) => all.map(() => {
      const at = labelOf(menu.focused!);
      key(action);
      return at;
    });
    expect(walk('ui_down')).toEqual(all);
    expect(labelOf(menu.focused!)).toBe('MY BEST');
    focusOn(menu, 'BACK');
    expect(walk('ui_up')).toEqual([...all].reverse());
  });

  it('is all there by touch, page by page, and a tap chooses', async () => {
    Display.setTouch(true);
    Viewport.use(computeMetrics(667, 375, NO_INSETS, 3, true));
    const screen = await openPage(fullHub());
    Display.setTouch(true);
    tree.advance(READY);
    const { sheet, sheetView } = parts(screen);
    // By who they are: two long names can be cut to the same letters.
    const met: unknown[] = [];
    for (let i = 0; i < 20; i++) {
      const view = sheetView.call(screen);
      for (const t of sheet.targets(view)) {
        const { scale } = Viewport.metrics;
        expect(Math.min(t.rect.w, t.rect.h) * scale, `${t.name} on page ${i + 1}`).toBeGreaterThanOrEqual(40);
      }
      const shown = view.menu.items.filter((it) => it.rect.w > 0).map((it) => it.data);
      if (met.includes(shown[0])) break;
      met.push(...shown);
      sheet.turn(view, 1);
      tree.advance(1);
    }
    expect(met).toEqual(screen.rivals.menu.items.map((it) => it.data));
    tapOn(screen, 'M 22');
    await arrive();
    expect(GhostRaces.rival).toMatchObject({ userId: 'b2', state: 'ready' });
    tapOn(screen, 'lever');
    expect(screen.page).toBe('settings');
  });

  it('cuts the names to the row and to a touch box, never the times', async () => {
    const hub = fullHub();
    const screen = await openPage(hub);
    for (const touch of [false, true]) {
      Display.setTouch(touch);
      for (const it of screen.rivals.menu.items) {
        const [label, value] = [labelOf(it), settingValue(it)];
        if (touch) for (const text of [label, value]) expect(Fonts.ink.measure(text), text).toBeLessThanOrEqual(BOX_W);
        else expect(Fonts.ink.measure(label) + Fonts.ink.measure(value) + 8, `${label} ${value}`).toBeLessThanOrEqual(ROW_W);
        if (/^W/.test(label)) expect(label).toMatch(/\.\.\.$/);
        if (/FRIEND|TOP/.test(value)) expect(value).toMatch(/ 9:\d\d\.\d\d$/);
      }
    }
  });

  it('never makes the RIVAL row or MY BEST wider than their places, with an own run and without', async () => {
    const hub = fullHub();
    const screen = await openPage(hub);
    const seen = new Set<string>();
    for (const own of [true, false]) {
      if (!own) Storage.store.removeItem(OWN_KEY);
      for (const trouble of [null, 'none', 'offline'] as const) {
        if (trouble === 'offline') hub.trouble['ghosts.get'] = ['offline'];
        await GhostRaces.choose(trouble && GhostRaces.list!.friends[1]!);
        for (const touch of [false, true]) {
          Display.setTouch(touch);
          for (const [label, value] of [['RIVAL', rivalValue()], ['MY BEST', settingValue(screen.rivals.menu.items[0]!)]] as const) {
            seen.add(value.replace(/W+/, 'W'));
            expect(Fonts.ink.measure(value) + (touch ? 0 : 8 + Fonts.ink.measure(label)), `${label} ${value}`).toBeLessThanOrEqual(touch ? BOX_W : ROW_W);
          }
        }
      }
    }
    expect([...seen].sort()).toEqual(['', 'CHOSEN', 'CHOSEN, NO RUN', 'MY BEST', 'MY BEST, NOT W...', 'MY BEST: NO RUN', 'NO RUN YET', 'W... 0:55.38', 'W...: NOT HERE'].sort());
  });
});

it('no text under the sheet is longer than its two lines, and every letter is in the font', async () => {
  const known = (font: typeof Fonts.ink, text: string) => {
    const { glyphs } = font as unknown as { glyphs: Map<number, unknown> };
    return [...text].every((c) => glyphs.has(c.codePointAt(0)!));
  };
  await enter(busyHub());
  const name = 'W'.repeat(24);
  const mine = 'OTHERS CAN RACE YOUR RUN OF 9:59.98.';
  const lines: string[] = [page.LOADING_HINT, page.OLD_LIST_HINT, page.GHOST_OFF_HINT, GHOST_SHARED_HELP, `${page.FAILED_HINT}, OR RACE YOUR OWN BEST RUN.`, `${page.NOT_SENT_HINT} ${mine}`];
  for (const about of [page.EMPTY_HINT, 'YOU HAVE NO RUN ON THIS DEVICE YET.', 'YOUR BEST RUN ON THIS DEVICE.']) lines.push(`${about} ${page.FIRST_HINT}`, `${about} ${mine}`);
  for (const own of [true, false]) {
    if (!own) Storage.store.removeItem(OWN_KEY);
    lines.push(rivalHint(), ...[page.ENDED_HINT, page.OFF_HINT].map((why) => `${why} ${raceInstead()}.`));
    for (const state of ['loading', 'ready', 'failed', 'gone'] as const) lines.push(chosenHint({ userId: 'w', name, ticks: 35_999, state }));
  }
  for (const text of lines) {
    const wrapped = Fonts.small.wrap(text, FOOTER_W);
    expect(wrapped.length, text).toBeLessThanOrEqual(FOOTER_LINES);
    for (const line of wrapped) expect(Fonts.small.measure(line), line).toBeLessThanOrEqual(FOOTER_W);
    expect(known(Fonts.small, text), text).toBe(true);
  }
  // Every letter a name can have.
  for (const font of [Fonts.ink, Fonts.small, Fonts.smallOutline]) expect(known(font, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-.:,!')).toBe(true);
});
