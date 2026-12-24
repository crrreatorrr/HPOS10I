// What is worn and what is owned: read from the hub, never invented here. The cases that must not go
// wrong: an inventory that did not load looking empty, 18+ rows, the player's own skins going blank
// because something is worn, and a change the hub refused or never confirmed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneRouter } from '../../src/core/scene_router';
import { HubClient } from '../../src/hub/hub_client';
import { RELIC_CONES, RelicLoadout } from '../../src/hub/relic_loadout';
import { memoryStore, Storage } from '../../src/hub/storage';
import { competitiveNow, Items } from '../../src/items/items';
import { enter, ItemsHub, richHub, settle } from './items_hub';

vi.mock('../../src/items/sdk_items', () => import('./usable_here'));

const listed = () => Items.listed().map((d) => d.id);
const BOTH = { pet: 'pet_scrapjaw', feet: 'racer_racing_stripes' };

beforeEach(() => {
  Storage.use(memoryStore());
  RelicLoadout.reset();
});
afterEach(() => HubClient.shutdown());

describe('what is worn', () => {
  it('comes with init, before anyone asked for the inventory', async () => {
    const hub = richHub(BOTH);
    hub.plaza = { title: 'fighter_duelist_title' };
    await enter(hub);
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);
    expect(Items.shows('feet', 'racer_racing_stripes')).toBe(true);
    expect(Items.worn('title')).toBe('fighter_duelist_title');
    expect(hub.calls).toEqual([]);
  });

  it('is nothing offline, without a session, and with an older SDK or hub', async () => {
    const hub = richHub(BOTH);
    await enter(hub, true);
    expect([Items.worn('pet'), Items.available]).toEqual(['', false]);
    hub.supports = false;
    await enter(hub);
    expect(Items.available).toBe(false);
    hub.supports = true;
    await enter(hub);
    expect([Items.worn('pet'), Items.available]).toEqual(['pet_scrapjaw', true]);
    // An Exit to Hub that never left the page: the session is over, the game goes on without it.
    HubClient.inSession = false;
    HubClient.stateChanged.emit();
    expect([Items.worn('pet'), Items.available]).toEqual(['', false]);
    hub.session = false;
    await enter(hub);
    expect([Items.worn('pet'), Items.available]).toEqual(['', false]);
    HubClient.shutdown();
    expect([Items.worn('pet'), Items.available]).toEqual(['', false]);
  });

  it('stays on when the hub session ends by itself in the middle of a visit: only changing it is over', async () => {
    // The SDK says it with no session at all, or keeps the session for the saves and refuses the change.
    for (const end of [(hub: ItemsHub) => (hub.session = false), (hub: ItemsHub) => (hub.trouble.equipItem = [{ code: 'session_closed' }])]) {
      const hub = richHub(BOTH);
      await enter(hub);
      await Items.load();
      end(hub);
      expect(await Items.wear('pet', null)).toBe('no_session');
      // Any news from the hub client, as when a balance arrives.
      HubClient.stateChanged.emit();
      expect([Items.shows('pet', 'pet_scrapjaw'), Items.shows('feet', 'racer_racing_stripes')]).toEqual([true, true]);
    }
  });

  it('never reaches the skins: what Sproto wears from his Relics stays', async () => {
    const hub = richHub(BOTH);
    hub.relics = [RELIC_CONES];
    await enter(hub);
    expect(HubClient.initAnswer.worn).toEqual(BOTH);
    expect(HubClient.serverLoadout).toEqual({});
    expect(RelicLoadout.resolve().skin).toBe('nobu');
    expect(RelicLoadout.cycleBody(1)).toBe(true);
    expect(RelicLoadout.resolve().skin).toBe('');
  });

  it('is only what the hub answers with an item id', async () => {
    const init = (await richHub().sdk().init('hpos10i')) as object;
    for (const [worn, pet] of [[{ pet: 'pet_scrapjaw', feet: 7, title: null }, 'pet_scrapjaw'], [['pet_scrapjaw'], ''], ['pet', ''], [null, ''], [undefined, '']] as const) {
      HubClient.shutdown();
      await HubClient.init({ sdk: { ...richHub().sdk(), init: async () => ({ ...init, worn }) } as never, hubUrl: '/hub/', visitStarting: true });
      expect([Items.worn('pet'), Items.worn('feet'), Items.worn('title')], JSON.stringify(worn)).toEqual([pet, '', '']);
    }
  });
});

describe('the inventory', () => {
  it('lists what has a use here and the titles, then what this game cannot draw yet, then what it gives, each in the hub\'s order', async () => {
    await enter(richHub());
    await Items.load();
    expect(Items.state).toBe('ready');
    expect(listed()).toEqual(['pet_scrapjaw', 'racer_racing_stripes', 'fighter_duelist_title', 'test_perk', 'pet_kennel_pup', 'hpos10i_core', 'hpos_speed_trail']);
  });

  it('offers a guest nothing that only a signed-in player can win, but shows it to a guest who has it', async () => {
    const hub = new ItemsHub();
    hub.account = { name: null, guest: true, matureOk: false };
    await enter(hub);
    await Items.load();
    expect(listed()).toEqual(['pet_scrapjaw', 'test_perk', 'pet_kennel_pup', 'hpos10i_core', 'hpos_speed_trail']);
    hub.owned.add('racer_racing_stripes');
    await enter(hub);
    await Items.load();
    expect(listed()).toEqual(['pet_scrapjaw', 'racer_racing_stripes', 'test_perk', 'pet_kennel_pup', 'hpos10i_core', 'hpos_speed_trail']);
  });

  it('shows no 18+ row until the account said yes, and takes an unreadable answer for a no', async () => {
    const hub = richHub();
    hub.owned.add('test_mature_pet');
    for (const [account, want] of [
      [{ name: 'Player', guest: false, matureOk: false }, false], [undefined, false], [{ matureOk: 'yes' }, false], [{ name: null, guest: true, matureOk: true }, true],
    ] as const) {
      hub.account = account;
      await enter(hub);
      await Items.load();
      expect(listed().includes('test_mature_pet'), JSON.stringify(account)).toBe(want);
      expect(listed().includes('test_mature_title'), JSON.stringify(account)).toBe(want);
    }
  });

  it('goes by the hub\'s last word on 18+ items, also in a page that stays open', async () => {
    const hub = richHub();
    hub.owned.add('test_mature_pet');
    hub.row = { pet: 'test_mature_pet' };
    hub.account = { name: 'Player', guest: false, matureOk: true };
    await enter(hub);
    for (const matureOk of [true, false, true]) {
      hub.account = { name: 'Player', guest: false, matureOk };
      await Items.load();
      expect(listed().includes('test_mature_pet'), `${matureOk}`).toBe(matureOk);
      expect(Items.shows('pet', 'test_mature_pet'), `${matureOk}`).toBe(matureOk);
    }
  });

  it('keeps items that are not out yet, or no longer, to their owners', async () => {
    const hub = richHub();
    hub.owned.add('test_gone');
    await enter(hub);
    await Items.load();
    expect(listed()).toContain('test_gone');
    expect(listed()).not.toContain('test_soon');
  });

  it('without a single item is a read that failed: every account has some from the start', async () => {
    const hub = richHub(BOTH);
    await enter(hub);
    await Items.load();
    hub.starters = [];
    hub.owned.clear();
    await Items.load();
    expect(Items.state).toBe('failed');
    expect(Items.owns('pet_scrapjaw')).toBe(true);
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);
    // A new player's own list is no failure.
    hub.starters = ['pet_starter'];
    await Items.load();
    expect(Items.state).toBe('ready');
    expect(Items.owns('pet_scrapjaw')).toBe(false);
  });

  it('that did not load is failed, never empty, and the last copy stays', async () => {
    const hub = richHub(BOTH);
    await enter(hub);
    hub.trouble.getInventory = ['offline', { code: 'inventory_unavailable' }, { code: 'unsupported' }];
    for (let i = 0; i < 3; i++) {
      await Items.load();
      expect([Items.state, Items.inventory]).toEqual(['failed', null]);
      expect(Items.worn('pet')).toBe('pet_scrapjaw');
    }
    await Items.load();
    expect(Items.state).toBe('ready');
    hub.trouble.getInventory = ['offline'];
    await Items.load();
    expect(Items.state).toBe('failed');
    expect(Items.owns('pet_scrapjaw')).toBe(true);
  });

  it('that came without a session is not the player\'s: nothing is taken from it', async () => {
    const hub = richHub(BOTH);
    await enter(hub);
    await Items.load();
    const sdk = HubClient.liveSdk()!;
    hub.session = false;
    // The session ends between the question and the answer.
    HubClient.liveSdk = () => sdk;
    try {
      await Items.load();
    } finally {
      delete (HubClient as { liveSdk?: unknown }).liveSdk;
    }
    expect(Items.state).toBe('failed');
    expect(Items.owns('pet_scrapjaw')).toBe(true);
    expect(Items.worn('pet')).toBe('pet_scrapjaw');
  });

  it('of one player is never shown to the next', async () => {
    const hub = richHub(BOTH);
    await enter(hub);
    let open = (): void => undefined;
    hub.gate = new Promise((done) => (open = done));
    const slow = Items.load();
    const other = new ItemsHub();
    other.playerId = 'other';
    await enter(other);
    open();
    await slow;
    await settle();
    expect([Items.inventory, Items.state, Items.worn('pet')]).toEqual([null, 'idle', '']);
  });
});

describe('putting something on', () => {
  it('is worn once the hub has saved it, and not before', async () => {
    const hub = richHub();
    await enter(hub);
    await Items.load();
    let open = (): void => undefined;
    hub.gate = new Promise((done) => (open = done));
    const done = Items.wear('pet', 'pet_scrapjaw');
    expect([Items.saving, Items.worn('pet')]).toEqual(['pet_scrapjaw', '']);
    expect(await Items.wear('feet', 'racer_racing_stripes')).toBe('too_many');
    open();
    expect(await done).toBe('saved');
    expect([Items.saving, Items.worn('pet'), hub.row.pet]).toEqual([null, 'pet_scrapjaw', 'pet_scrapjaw']);
  });

  it('taken off is off, also when the plaza wears it', async () => {
    const hub = richHub();
    hub.plaza = { pet: 'pet_scrapjaw' };
    await enter(hub);
    expect(Items.worn('pet')).toBe('pet_scrapjaw');
    expect(await Items.wear('pet', null)).toBe('saved');
    expect([Items.worn('pet'), hub.row.pet]).toEqual(['', null]);
    // The shoes were not touched by that.
    expect(await Items.wear('feet', 'racer_racing_stripes')).toBe('saved');
    expect(Items.worn('feet')).toBe('racer_racing_stripes');
  });

  it('refused changes nothing, and says why', async () => {
    const hub = new ItemsHub();
    await enter(hub);
    await Items.load();
    expect(await Items.wear('pet', 'pet_scrapjaw')).toBe('not_owned');
    expect(await Items.wear('title', 'fighter_duelist_title')).toBe('bad_slot');
    hub.owned.add('pet_scrapjaw');
    for (const [code, want] of [['session_closed', 'no_session'], ['unauthorized', 'no_session'], ['rate_limited', 'too_many']] as const) {
      hub.trouble.equipItem = [{ code }];
      expect(await Items.wear('pet', 'pet_scrapjaw'), code).toBe(want);
    }
    expect([Items.worn('pet'), Items.saving]).toEqual(['', null]);
  });

  it('takes over what another device chose meanwhile', async () => {
    const hub = richHub();
    await enter(hub);
    await Items.load();
    hub.row = { feet: 'racer_racing_stripes' };
    expect(await Items.wear('title', 'fighter_duelist_title')).toBe('bad_slot');
    expect(Items.worn('feet')).toBe('racer_racing_stripes');
  });

  it('without an answer asks the hub what it has', async () => {
    const hub = richHub();
    await enter(hub);
    await Items.load();
    hub.trouble.equipItem = ['lost_answer', 'offline'];
    expect(await Items.wear('pet', 'pet_scrapjaw')).toBe('saved');
    expect(Items.worn('pet')).toBe('pet_scrapjaw');
    expect(await Items.wear('pet', null)).toBe('not_saved');
    expect(Items.worn('pet')).toBe('pet_scrapjaw');
    // Nobody knows when that did not come either.
    hub.trouble = { equipItem: ['lost_answer'], getInventory: ['offline'] };
    expect(await Items.wear('pet', null)).toBe('no_answer');
    expect([Items.worn('pet'), Items.state, Items.saving]).toEqual(['pet_scrapjaw', 'failed', null]);
  });
});

describe('Ranked', () => {
  it('keeps looks and switches perks off, also in Zone 1 Act 1 and while a visit is starting', async () => {
    const hub = richHub(BOTH);
    hub.owned.add('test_perk');
    await enter(hub);
    await Items.load();
    expect(competitiveNow()).toBe(false);
    expect(await Items.wear('feet', 'test_perk')).toBe('saved');
    expect(Items.shows('feet', 'test_perk')).toBe(true);
    expect(Items.shows('pet', 'pet_scrapjaw')).toBe(true);

    const { zoneId, stage, currentId } = SceneRouter;
    Object.assign(SceneRouter, { zoneId: 'z1_retro_rush_hills', stage: 1, currentId: 'level:z1' });
    try {
      expect(competitiveNow()).toBe(true);
      expect([Items.shows('feet', 'test_perk'), Items.shows('pet', 'pet_scrapjaw')]).toEqual([false, true]);
      SceneRouter.stage = 2;
      expect(competitiveNow()).toBe(false);
    } finally {
      Object.assign(SceneRouter, { zoneId, stage, currentId });
    }

    hub.ranked = true;
    await enter(hub);
    await Items.load();
    expect([Items.shows('feet', 'test_perk'), Items.shows('pet', 'pet_scrapjaw')]).toEqual([false, true]);

    HubClient.shutdown();
    void HubClient.init({ sdk: { ...hub.sdk(), init: () => new Promise<never>(() => undefined) }, hubUrl: '/hub/', visitStarting: true });
    expect(competitiveNow()).toBe(true);
  });
});
