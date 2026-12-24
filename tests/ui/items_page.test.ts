// The ITEMS page in the pause menu and in the title's settings: when its row is there, what a row
// says, putting on and taking off by keys, every refusal, 18+ rows, the items this game gives, and an
// inventory that did not load, which must never look like an empty one.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../../src/core/audio';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Settings } from '../../src/core/settings';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Items, type WearResult } from '../../src/items/items';
import { Fonts } from '../../src/runtime/font';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { Display } from '../../src/ui/display';
import { FullScreen } from '../../src/ui/fullscreen';
import { FAILED_HINT, ITEMS_LABEL, ItemsPage, lateLine, LOADING_HINT, OLD_LIST_HINT, REFUSED } from '../../src/ui/items/items_page';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { registerUiScenes } from '../../src/ui/setup';
import type { SheetView, TicketSheet } from '../../src/ui/ticket_press/press';
import { settingValue } from '../../src/ui/ticket_press/settings';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';
import { FOOTER_LINES, FOOTER_W } from '../../src/ui/ticket_press/press';
import { CATALOG, enter, ItemsHub, richHub, settle, type Trouble } from '../items/items_hub';

vi.mock('../../src/items/sdk_items', () => import('../items/usable_here'));
vi.mock('@hub-sdk', async (load) => (await import('../items/earned_text')).withEarnedText(await load<object>()));

const labels = (menu: MenuList) => menu.items.filter((it) => it.visible !== false).map(labelOf);
const rows = (page: ItemsPage) => Object.fromEntries(page.menu.items.map((it) => [labelOf(it), settingValue(it)]));

let pause: PauseMenu;
const scene = SceneRouter.currentId;
beforeEach(() => {
  registerUiScenes();
  Storage.use(memoryStore());
  Settings.reset();
  GameState.resetGame();
  Input.releaseAll();
  SceneRouter.zoneId = 'z1_retro_rush_hills';
  SceneRouter.stage = 2;
  SceneRouter.currentId = 'gameplay';
  tree.changeSceneNow(() => new Node('Empty'));
  pause = new PauseMenu();
  tree.addAutoload(pause);
  tree.advance(1);
});
afterEach(() => {
  pause.free();
  HubClient.shutdown();
  FullScreen.use(null, null);
  Input.releaseAll();
  Display.reset(false);
  tree.paused = false;
  SceneRouter.zoneId = '';
  SceneRouter.currentId = scene;
  vi.restoreAllMocks();
});

function key(action: Action): void {
  Input.actionPress(action, 'test');
  tree.advance(1);
  Input.actionRelease(action, 'test');
  tree.advance(1);
}

/** The game paused, on its ITEMS page, with the hub's answer in (or not, with `wait`). */
async function openPage(hub: ItemsHub, wait = false): Promise<ItemsPage> {
  await enter(hub);
  pause.openMenu();
  tree.advance(1);
  pause.main.setFocus(pause.main.items.findIndex((it) => labelOf(it) === ITEMS_LABEL), true);
  key('ui_accept');
  expect(pause.page).toBe('items');
  if (!wait) await arrive(READY);
  return pause.items;
}

function resume(): void {
  pause.requestResume();
  tree.advance(4);
  expect(tree.paused).toBe(false);
}

/** Lets the hub's answers arrive, and the page see them. */
async function arrive(frames = 2): Promise<void> {
  await settle();
  tree.advance(frames);
}
/** The page is up, and long enough for a press to count. */
const READY = 33;

function focusOn(page: ItemsPage, label: string): void {
  const index = page.menu.items.findIndex((it) => labelOf(it) === label);
  expect(index, label).toBeGreaterThanOrEqual(0);
  page.menu.setFocus(index, true);
  tree.advance(1);
}

describe('the row', () => {
  it('is the last of the pause list, only while the hub has items, and moves no other row', async () => {
    await enter(richHub(), true);
    pause.openMenu();
    const before = labels(pause.main);
    expect(before).not.toContain(ITEMS_LABEL);
    expect(before[0]).toBe('RESUME');
    await enter(richHub());
    tree.advance(1);
    expect(labels(pause.main)).toEqual([...before, ITEMS_LABEL]);
    // Up from the first row goes round to the last one printed.
    pause.main.reset(0);
    tree.advance(1);
    key('ui_up');
    expect(labelOf(pause.main.focused!)).toBe(ITEMS_LABEL);
    HubClient.shutdown();
    tree.advance(1);
    expect(labels(pause.main)).toEqual(before);
    expect(pause.main.isUsable(pause.main.focus)).toBe(true);
  });

  it('comes after FULL SCREEN where there is one', async () => {
    pause.free();
    FullScreen.use({ fullscreenEnabled: true, fullscreenElement: null, documentElement: { requestFullscreen: () => Promise.resolve() }, addEventListener: () => undefined }, null);
    pause = new PauseMenu();
    tree.addAutoload(pause);
    await enter(richHub());
    pause.openMenu();
    expect(labels(pause.main).slice(-2)).toEqual(['FULL SCREEN: OFF', ITEMS_LABEL]);
    const order = (pause as unknown as { mainOrder(): number[] }).mainOrder();
    expect(order.slice(-2)).toEqual([8, 9]);
    expect([...order].sort((a, b) => a - b)).toEqual([...pause.main.items.keys()]);
  });

  it('stands before the rows that leave, in the settings of the title and of the zone select', async () => {
    for (const title of [true, false]) {
      HubClient.shutdown();
      const screen = tree.changeSceneNow(() => new ZoneSelect(title)) as ZoneSelect;
      screen.showSettings();
      tree.advance(1);
      const before = labels(screen.options);
      expect(before).not.toContain(ITEMS_LABEL);
      await enter(richHub());
      tree.advance(1);
      const leave = title ? ['BACK'] : ['MAIN MENU', 'BACK'];
      expect(before.slice(-leave.length)).toEqual(leave);
      expect(labels(screen.options)).toEqual([...before.slice(0, -leave.length), ITEMS_LABEL, ...leave]);
    }
  });

  it('and SIGN IN are both there for a guest: the ways out come after it, and a D-pad reaches every row', async () => {
    const hub = new ItemsHub();
    hub.account = { name: null, guest: true };
    await enter(hub);
    for (const title of [true, false]) {
      const screen = tree.changeSceneNow(() => new ZoneSelect(title)) as ZoneSelect;
      screen.showSettings();
      tree.advance(READY);
      const all = labels(screen.options);
      expect(all.slice(all.indexOf('CONTROLS'))).toEqual(['CONTROLS', ITEMS_LABEL, ...(title ? [] : ['MAIN MENU']), 'CREATE ACCOUNT', 'BACK']);
      const met = [labelOf(screen.options.focused!)];
      for (let i = 1; i < all.length; i++) {
        key('ui_down');
        met.push(labelOf(screen.options.focused!));
      }
      expect(met).toEqual(all);
    }
    // In a run they are on two pages: ITEMS in the pause list, the sign-in in its settings.
    tree.changeSceneNow(() => new Node('Empty'));
    pause.openMenu();
    tree.advance(1);
    expect(labels(pause.main).at(-1)).toBe(ITEMS_LABEL);
    expect(labels(pause.main)).not.toContain('CREATE ACCOUNT');
    expect(labels(pause.options).slice(-2)).toEqual(['CREATE ACCOUNT', 'BACK']);
  });

  it('opens the same page there, and BACK returns to the row', async () => {
    await enter(richHub({ pet: 'pet_scrapjaw' }));
    const screen = tree.changeSceneNow(() => new ZoneSelect(true)) as ZoneSelect;
    screen.showSettings();
    tree.advance(1);
    screen.options.setFocus(screen.options.items.findIndex((it) => labelOf(it) === ITEMS_LABEL), true);
    key('ui_accept');
    await arrive();
    expect(screen.page).toBe('items');
    expect(rows(screen.items)).toMatchObject({ SCRAPJAW: 'WORN', 'RACING STRIPES': 'OWNED' });
    key('ui_cancel');
    expect(screen.page).toBe('settings');
    expect(labelOf(screen.options.focused!)).toBe(ITEMS_LABEL);
  });
});

describe('the list', () => {
  it('has the items with a use here and the title, with what they do or how to get them', async () => {
    const hub = new ItemsHub();
    hub.owned.add('pet_scrapjaw');
    const page = await openPage(hub);
    expect(rows(page)).toEqual({
      SCRAPJAW: 'OWNED', 'RACING STRIPES': 'LOCKED', 'TITLE: DUELIST': 'LOCKED', SPRINGS: 'LOCKED',
      'KENNEL PUP': 'LOCKED', 'HPOS10I CORE': 'LOCKED', 'SPEED TRAIL': 'LOCKED', BACK: '',
    });
    focusOn(page, 'SCRAPJAW');
    expect(page.hint()).toBe('FOLLOWS YOU. CHOOSE IT TO WEAR IT.');
    focusOn(page, 'RACING STRIPES');
    expect(page.hint()).toBe('WIN AN ONLINE RACE IN SPROTO RACER.');
    focusOn(page, 'TITLE: DUELIST');
    expect(page.hint()).toBe('WIN AN ONLINE DUEL IN SPROTO FIGHTER.');
    focusOn(page, 'BACK');
    expect(page.hint()).toBe('');
  });

  it('is walked to its end and back with a D-pad or the arrow keys, one row a press', async () => {
    const page = await openPage(richHub());
    const all = labels(page.menu);
    expect(all.length).toBeGreaterThan(6);
    const walk = (action: 'ui_down' | 'ui_up') => all.map(() => {
      const at = labelOf(page.menu.focused!);
      key(action);
      return at;
    });
    focusOn(page, all[0]!);
    expect(walk('ui_down')).toEqual(all);
    focusOn(page, 'BACK');
    expect(walk('ui_up')).toEqual([...all].reverse());
  });

  it('never has an 18+ row before the account said yes', async () => {
    const hub = richHub();
    for (const def of CATALOG) if (def.mature) hub.owned.add(def.id);
    for (const answer of [undefined, {}, { matureOk: false }, { matureOk: 'yes' }]) {
      hub.account = answer;
      const page = await openPage(hub);
      expect(Object.keys(rows(page)).filter((l) => l.includes('GROWN'))).toEqual([]);
      resume();
    }
    hub.account = { matureOk: true };
    const page = await openPage(hub);
    expect(Object.keys(rows(page)).filter((l) => l.includes('GROWN')).sort()).toEqual(['GROWN-UP PET', 'TITLE: GROWN-UP']);
  });

  it('shows the title with the player name, and says where it is chosen', async () => {
    const hub = richHub();
    hub.plaza = { title: 'fighter_duelist_title' };
    hub.account = { name: 'Mika', matureOk: false };
    const page = await openPage(hub);
    expect(rows(page)['TITLE: DUELIST']).toBe('WORN');
    expect(page.view({ action: () => undefined }).context).toBe('MIKA, DUELIST');
    focusOn(page, 'TITLE: DUELIST');
    expect(page.hint()).toBe('MIKA, DUELIST. TITLES ARE CHOSEN IN THE PLAZA.');
    hub.calls.length = 0;
    key('ui_accept');
    await arrive();
    expect(hub.calls).toEqual([]);
    expect(rows(page)['TITLE: DUELIST']).toBe('WORN');
  });

  it('calls a player without a name GUEST, and cuts a long name instead of the title', async () => {
    const hub = richHub();
    hub.plaza = { title: 'fighter_duelist_title' };
    hub.account = { name: null, guest: true };
    expect((await openPage(hub)).view({ action: () => undefined }).context).toBe('GUEST, DUELIST');
    resume();
    hub.account = { name: 'W'.repeat(60) };
    const { context } = (await openPage(hub)).view({ action: () => undefined });
    expect(context).toMatch(/^W+\.\.\., DUELIST$/);
    expect(Fonts.ink.measure(context)).toBeLessThanOrEqual(184);
  });

  it('says OFF NOW for a worn perk while the time counts, and WORN for a look', async () => {
    const hub = richHub({ pet: 'pet_scrapjaw', feet: 'test_perk' });
    hub.owned.add('test_perk');
    hub.ranked = true;
    expect(rows(await openPage(hub))).toMatchObject({ SCRAPJAW: 'WORN', SPRINGS: 'OFF NOW' });
  });
});

describe('the items this game gives', () => {
  const PLACES = 'USE IT IN THE PLAZA, NOBU: SAVIOUR DOG, SPROTO FIGHTER, SPROTO OPEN WORLD AND SPROTO RACER.';

  it('are there without a use here: how to win one and where it works, and WON HERE once it is won', async () => {
    const hub = new ItemsHub();
    let page = await openPage(hub);
    focusOn(page, 'SPEED TRAIL');
    expect(page.hint()).toBe(`COLLECT ALL 8 EMERALDS IN HPOS10I. ${PLACES}`);
    focusOn(page, 'HPOS10I CORE');
    expect(page.hint()).toBe('CLEAR RETRO RUSH HILLS, ACT 1.');
    // Won, and the page opened again.
    resume();
    for (const id of ['hpos_speed_trail', 'hpos10i_core']) hub.owned.add(id);
    page = await openPage(hub);
    expect(rows(page)).toMatchObject({ 'SPEED TRAIL': 'WON HERE', 'HPOS10I CORE': 'WON HERE', SCRAPJAW: 'LOCKED' });
    focusOn(page, 'SPEED TRAIL');
    expect(page.hint()).toBe(`YOU EARNED SPEED TRAIL. ${PLACES}`);
    focusOn(page, 'HPOS10I CORE');
    expect(page.hint()).toBe('YOU EARNED HPOS10I CORE.');
  });

  it('cannot be put on here: choosing one sends nothing', async () => {
    const hub = richHub();
    hub.owned.add('hpos_speed_trail');
    const page = await openPage(hub);
    const played = vi.spyOn(Audio, 'play');
    focusOn(page, 'SPEED TRAIL');
    key('ui_accept');
    await arrive();
    expect(hub.calls).toEqual(['getInventory']);
    expect(played).toHaveBeenCalledWith('ui_error');
    expect(rows(page)['SPEED TRAIL']).toBe('WON HERE');
  });
});

describe('a look the hub has for this game and the game cannot draw yet', () => {
  it('says so, and is not put on: that would take the pet off that does show', async () => {
    const hub = richHub({ pet: 'pet_scrapjaw' });
    hub.owned.add('pet_kennel_pup');
    const page = await openPage(hub);
    focusOn(page, 'KENNEL PUP');
    expect(page.hint()).toBe('FOLLOWS YOU. THIS GAME CANNOT SHOW IT YET.');
    key('ui_accept');
    await arrive();
    expect(hub.calls).toEqual(['getInventory']);
    expect(hub.row).toEqual({ pet: 'pet_scrapjaw' });
  });

  it('worn from the plaza, it can be taken off', async () => {
    const hub = richHub();
    hub.owned.add('pet_kennel_pup');
    hub.plaza = { pet: 'pet_kennel_pup' };
    const page = await openPage(hub);
    expect(rows(page)['KENNEL PUP']).toBe('WORN');
    focusOn(page, 'KENNEL PUP');
    key('ui_accept');
    await arrive();
    expect(hub.row).toEqual({ pet: null });
    expect(rows(page)['KENNEL PUP']).toBe('OWNED');
  });
});

describe('an inventory that did not load', () => {
  it('says so and offers another try: no row says the player has nothing', async () => {
    const hub = richHub();
    hub.trouble.getInventory = ['offline', { code: 'rate_limited' }];
    const page = await openPage(hub, true);
    expect(labels(page.menu)).toEqual(['LOADING', 'BACK']);
    expect(page.hint()).toBe(LOADING_HINT);
    await arrive();
    expect(labels(page.menu)).toEqual(['TRY AGAIN', 'BACK']);
    expect(page.hint()).toBe(FAILED_HINT);
    key('ui_accept');
    await arrive();
    expect(labels(page.menu)).toEqual(['TRY AGAIN', 'BACK']);
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('OWNED');
    expect(labelOf(page.menu.focused!)).toBe('SCRAPJAW');
  });

  it('shows the list from before, and that it is old', async () => {
    const hub = richHub({ pet: 'pet_scrapjaw' });
    const page = await openPage(hub);
    key('ui_cancel');
    expect(pause.page).toBe('main');
    hub.trouble.getInventory = ['offline'];
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('WORN');
    expect(page.hint()).toBe(OLD_LIST_HINT);
    key('ui_down');
    expect(page.hint()).not.toBe(OLD_LIST_HINT);
  });

  it('a slow answer keeps nobody waiting: BACK works, and the late list opens nothing', async () => {
    const hub = richHub();
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    await openPage(hub);
    key('ui_cancel');
    expect(pause.page).toBe('main');
    open();
    await arrive();
    expect(pause.page).toBe('main');
  });

  it('a list that arrives under a press chooses nothing', async () => {
    const hub = richHub();
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    const page = await openPage(hub);
    open();
    await settle();
    // The same frame the list appears, the player presses.
    Input.actionPress('ui_accept', 'test');
    tree.advance(1);
    Input.actionRelease('ui_accept', 'test');
    await arrive();
    expect(hub.calls).toEqual(['getInventory']);
    expect(rows(page).SCRAPJAW).toBe('OWNED');
  });

  it('a press meant for BACK a moment later puts nothing on, by keys or by touch; BACK itself still works', async () => {
    for (const [frames, touch] of [[1, false], [6, false], [25, false], [1, true], [25, true]] as const) {
      const where = `${frames} frames, ${touch ? 'touch' : 'keys'}`;
      const hub = richHub();
      let open: () => void = () => undefined;
      hub.gate = new Promise((done) => (open = done));
      const page = await openPage(hub, true);
      Display.setTouch(touch);
      tree.advance(1);
      expect(labelOf(page.menu.focused!), where).toBe('BACK');
      const { sheet, view } = pause as unknown as { sheet: TicketSheet; view(): SheetView };
      const box = (label: string) => sheet.targets(view.call(pause)).find((t) => t.name === label)!.rect.center;
      const back = touch ? box('BACK') : null;
      const press = () => {
        if (!back) return key('ui_accept');
        for (const phase of ['down', 'up'] as const) {
          Input.pointerEvent(back, phase, 1, true);
          tree.advance(1);
        }
      };
      open();
      await settle();
      tree.advance(frames);
      press();
      await arrive();
      expect(hub.calls, where).toEqual(['getInventory']);
      expect(hub.row, where).toEqual({});
      expect(pause.page, where).toBe('items');
      // Half a second later the same press counts.
      tree.advance(31);
      press();
      await arrive();
      expect(hub.calls, where).toEqual(['getInventory', 'equipItem']);
      resume();
      Display.setTouch(false);
    }
    // Only putting something on waits: the way back is open at once.
    const page = await openPage(richHub(), true);
    await arrive();
    expect(labelOf(page.menu.focused!)).toBe('SCRAPJAW');
    key('ui_cancel');
    expect(pause.page).toBe('main');
  });

  it('a visit that ends with the page open says so, without a list', async () => {
    const page = await openPage(richHub());
    HubClient.inSession = false;
    HubClient.stateChanged.emit();
    tree.advance(1);
    expect(labels(page.menu)).toEqual(['BACK']);
    expect(page.hint()).toBe(REFUSED.no_session);
    key('ui_accept');
    expect(pause.page).toBe('main');
    expect(labels(pause.main)).not.toContain(ITEMS_LABEL);
  });
});

it('a hub session that ends by itself leaves the item on: the row says WORN, and the line why it stays that way', async () => {
  const hub = richHub({ pet: 'pet_scrapjaw' });
  const page = await openPage(hub);
  hub.trouble.equipItem = [{ code: 'session_closed' }];
  focusOn(page, 'SCRAPJAW');
  key('ui_accept');
  await arrive();
  expect(rows(page).SCRAPJAW).toBe('WORN');
  expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);
  expect(page.hint()).toBe(REFUSED.no_session);
});

describe('putting on and taking off', () => {
  it('waits for the hub: SAVING, then WORN, and again to take it off', async () => {
    const hub = richHub();
    const page = await openPage(hub);
    const played = vi.spyOn(Audio, 'play');
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    focusOn(page, 'SCRAPJAW');
    key('ui_accept');
    expect(rows(page).SCRAPJAW).toBe('SAVING');
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(false);
    // Nothing else is sent meanwhile.
    focusOn(page, 'RACING STRIPES');
    key('ui_accept');
    expect(hub.calls).toEqual(['getInventory', 'equipItem']);
    open();
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('WORN');
    expect(hub.row).toEqual({ pet: 'pet_scrapjaw' });
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);
    expect(played).toHaveBeenCalledWith('ui_settings_toggle');
    // The focus stayed where the player had put it.
    expect(labelOf(page.menu.focused!)).toBe('RACING STRIPES');
    hub.gate = null;
    focusOn(page, 'SCRAPJAW');
    expect(page.hint()).toBe('FOLLOWS YOU. CHOOSE IT AGAIN TO TAKE IT OFF.');
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('OWNED');
    expect(hub.row).toEqual({ pet: null });
  });

  it('a locked item is not sent to the hub', async () => {
    const hub = new ItemsHub();
    const page = await openPage(hub);
    const played = vi.spyOn(Audio, 'play');
    focusOn(page, 'SCRAPJAW');
    key('ui_accept');
    await arrive();
    expect(hub.calls).toEqual(['getInventory']);
    expect(played).toHaveBeenCalledWith('ui_error');
    expect(rows(page).SCRAPJAW).toBe('LOCKED');
  });

  const refusals: [Exclude<WearResult, 'saved'>, Trouble[]][] = [
    ['bad_slot', [{ code: 'bad_slot' }]],
    ['stale_seq', [{ code: 'stale_seq' }]],
    ['no_session', [{ code: 'session_closed' }]],
    ['too_many', [{ code: 'rate_limited' }]],
    ['not_saved', ['offline']],
  ];
  it.each(refusals)('%s: the row stays as it was, with one line that says why', async (reason, trouble) => {
    const hub = richHub();
    const page = await openPage(hub);
    hub.trouble.equipItem = trouble;
    focusOn(page, 'SCRAPJAW');
    const played = vi.spyOn(Audio, 'play');
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('OWNED');
    expect(page.hint()).toBe(REFUSED[reason]);
    expect(played).toHaveBeenCalledWith('ui_error');
    // Gone with the next move, also when the player comes back.
    focusOn(page, 'RACING STRIPES');
    focusOn(page, 'SCRAPJAW');
    expect(page.hint()).toBe('FOLLOWS YOU. CHOOSE IT TO WEAR IT.');
  });

  it.each(['pet_scrapjaw', 'racer_racing_stripes'])('a refusal that comes after the player moved on names its item (%s)', async (id) => {
    const hub = richHub();
    const page = await openPage(hub);
    const [chosen, other] = id === 'pet_scrapjaw' ? ['SCRAPJAW', 'RACING STRIPES'] : ['RACING STRIPES', 'SCRAPJAW'];
    // Taken back by the hub after the list was read.
    hub.owned.delete(id);
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    focusOn(page, chosen!);
    key('ui_accept');
    expect(rows(page)[chosen!]).toBe('SAVING');
    key(chosen === 'SCRAPJAW' ? 'ui_down' : 'ui_up');
    const about = page.hint();
    open();
    await arrive();
    // The player is on an item that is his, and is told about the other one.
    expect(labelOf(page.menu.focused!)).toBe(other);
    expect(rows(page)).toMatchObject({ [chosen!]: 'LOCKED', [other!]: 'OWNED' });
    expect(page.hint()).toBe(`${chosen}: ${REFUSED.not_owned}`);
    // Said once: gone with the next move.
    focusOn(page, 'BACK');
    focusOn(page, other!);
    expect(page.hint()).toBe(about);
  });

  it('does not say NOT SAVED when both answers were lost: the hub may have saved it', async () => {
    const hub = richHub();
    const page = await openPage(hub);
    hub.trouble = { equipItem: ['lost_answer'], getInventory: ['offline'] };
    focusOn(page, 'SCRAPJAW');
    key('ui_accept');
    await arrive();
    expect(hub.row).toEqual({ pet: 'pet_scrapjaw' });
    expect(rows(page).SCRAPJAW).toBe('OWNED');
    expect(page.hint()).toBe(REFUSED.no_answer);
    expect(page.hint()).toContain('MAY BE SAVED');
    expect(page.hint()).not.toContain('NOT SAVED');
    // Trying again is right either way.
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('WORN');
  });

  it('an item that is gone from the account becomes a locked row', async () => {
    const hub = richHub();
    const page = await openPage(hub);
    hub.owned.delete('pet_scrapjaw');
    focusOn(page, 'SCRAPJAW');
    key('ui_accept');
    await arrive();
    expect(rows(page).SCRAPJAW).toBe('LOCKED');
    expect(page.hint()).toBe(REFUSED.not_owned);
  });

  it('an answer that comes after the player went on playing makes no sound', async () => {
    const hub = richHub();
    const page = await openPage(hub);
    let open: () => void = () => undefined;
    hub.gate = new Promise((done) => (open = done));
    focusOn(page, 'SCRAPJAW');
    key('ui_accept');
    resume();
    tree.advance(5);
    const played = vi.spyOn(Audio, 'play');
    open();
    await arrive();
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);
    expect(played).not.toHaveBeenCalled();
  });
});

it('every line fits the footer: what is said about an item in two lines, everything else in one', async () => {
  const hub = richHub();
  hub.owned.add('hpos_speed_trail');
  hub.account = { name: 'W'.repeat(60), matureOk: true };
  hub.plaza = { title: 'fighter_duelist_title' };
  const page = await openPage(hub);
  const lines = [LOADING_HINT, FAILED_HINT, OLD_LIST_HINT, ...Object.values(REFUSED)];
  let two = 0;
  for (let i = 0; i < page.menu.items.length; i++) {
    page.menu.setFocus(i, true);
    const wrapped = Fonts.small.wrap(page.hint(), FOOTER_W);
    expect(wrapped.length, page.hint()).toBeLessThanOrEqual(FOOTER_LINES);
    for (const line of wrapped) expect(Fonts.small.measure(line), line).toBeLessThanOrEqual(FOOTER_W);
    if (wrapped.length === 2) two++;
    // A cut line says so.
    if (labelOf(page.menu.items[i]!) === 'SPRINGS') expect(page.hint()).toMatch(/\.\.\.$/);
    if (labelOf(page.menu.items[i]!) === 'SPEED TRAIL') expect(page.hint()).toMatch(/SPROTO RACER\.$/);
  }
  expect(two).toBe(2);
  // The hub's longest name, in front of a refusal that came after the player had moved on.
  const long = { ...CATALOG.find((d) => d.id === 'pet_scrapjaw')!, name: 'W'.repeat(40) };
  for (const text of Object.values(REFUSED)) {
    lines.push(lateLine(long, text));
    expect(lines.at(-1)).toMatch(/^W+\.\.\.: /);
    expect(lines.at(-1)!.endsWith(text)).toBe(true);
  }
  for (const line of lines) expect(Fonts.small.measure(line), line).toBeLessThanOrEqual(FOOTER_W);
});
