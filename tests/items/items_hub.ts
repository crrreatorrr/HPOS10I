// A pretend hub with items for the tests: the calls hub SDK 0.17.0 adds (init's `worn` and
// `account`, signIn, supports, getInventory, equipItem) answered by the rules of the hub's contract, for one
// account. The hub's own mock is not in this repository.

import type { HubSdk } from '@hub-sdk';
import { HubClient } from '../../src/hub/hub_client';
import type { EquipAnswer, Inventory, ItemDef, ItemUse } from '../../src/items/sdk_items';

const look = (slot: string, text: string): ItemUse => ({ slot, kind: 'look', text });
const def = (row: Partial<ItemDef> & Pick<ItemDef, 'id' | 'name' | 'sort'>): ItemDef => ({ sourceGame: 'nobu', howTo: '', uses: {}, mature: false, status: 'live', ...row });

/** Rows as the hub has them, and made-up ones for the cases it has none of today. */
export const CATALOG: readonly ItemDef[] = [
  def({ id: 'fighter_duelist_title', name: 'Duelist', sort: 260, howTo: 'Win an online duel in Sproto Fighter.', signedInOnly: true, uses: { hub: look('title', 'Shown with your name in the plaza, and in games that draw titles.') } }),
  def({ id: 'racer_racing_stripes', name: 'Racing Stripes', sort: 250, howTo: 'Win an online race in Sproto Racer.', signedInOnly: true, uses: { hpos10i: look('feet', 'Striped shoes.'), nobu: look('raft', 'A striped raft.') } }),
  def({ id: 'pet_scrapjaw', name: 'Scrapjaw', sort: 240, howTo: 'Beat Scrapjaw in Sproto Open World.', uses: { hub: look('pet', 'Follows you.'), hpos10i: look('pet', 'Follows you.') } }),
  // This game's own: no use here, and one with no use at all.
  def({ id: 'hpos_speed_trail', name: 'Speed Trail', sort: 200, sourceGame: 'hpos10i', howTo: 'Collect all 8 emeralds in HPOS10I.', uses: {
    hub: look('trail', 'A speed trail behind you in the plaza.'), 'sproto-racer': look('trail', 'A speed trail behind your kart.'), 'sproto-open-world': look('trail', 'A speed trail when you run.'),
    nobu: look('trail', 'A speed trail behind Nobu.'), 'sproto-fighter': look('nameplate', 'A speed trail on your nameplate.'),
  } }),
  def({ id: 'hpos10i_core', name: 'HPOS10I Core', sort: 100, sourceGame: 'hpos10i', howTo: 'Clear Retro Rush Hills, act 1.' }),
  // The hub has a use for it here, and this game no drawing yet.
  def({ id: 'pet_kennel_pup', name: 'Kennel Pup', sort: 210, howTo: 'Free every dog in NOBU: Saviour Dog.', uses: { hub: look('pet', 'Follows you.'), hpos10i: look('pet', 'Follows you.') } }),
  // Nothing to do in this game: not on its page.
  def({ id: 'duel_warlock_robe', name: 'Warlock Robe', sort: 230, howTo: 'Clear the Boss Gauntlet.', uses: { hub: look('outfit', 'Wear the robe.') } }),
  // 18+.
  def({ id: 'test_mature_pet', name: 'Grown-up Pet', sort: 241, howTo: 'Somewhere else.', mature: true, uses: { hpos10i: look('pet', 'Follows you.') } }),
  def({ id: 'test_mature_title', name: 'Grown-up', sort: 261, howTo: 'Somewhere else.', mature: true, uses: { hub: look('title', 'A title.') } }),
  // Not out yet, and gone.
  def({ id: 'test_soon', name: 'Soon', sort: 270, howTo: 'Nobody knows.', status: 'unreleased', uses: { hpos10i: look('feet', 'New shoes.') } }),
  def({ id: 'test_gone', name: 'Gone', sort: 271, howTo: 'Too late.', status: 'retired', uses: { hpos10i: look('feet', 'Old shoes.') } }),
  // Changes play, so it is off whenever a time counts.
  def({ id: 'test_perk', name: 'Springs', sort: 280, howTo: `Try${' and try again'.repeat(12)}.`, uses: { hpos10i: { slot: 'feet', kind: 'perk', text: 'Higher jumps.' } } }),
];

/** The places as the hub names them. */
export const PLACES = { hub: 'the plaza', hpos10i: 'HPOS10I', nobu: 'NOBU: Saviour Dog', 'sproto-fighter': 'Sproto Fighter', 'sproto-open-world': 'Sproto Open World', 'sproto-racer': 'Sproto Racer' };

export type Trouble = 'offline' | 'lost_answer' | { code: string };

export class ItemsHub {
  readonly owned = new Set<string>();
  /** What every account has from the start. The hub never leaves this out of an answer that worked. */
  starters = ['pet_starter'];
  /** What the player chose for this game; null is empty on purpose. */
  row: Record<string, string | null> = {};
  /** What is worn in the plaza. */
  plaza: Record<string, string> = {};
  session = true;
  supports = true;
  ranked = false;
  account: Record<string, unknown> | undefined = { name: 'Player', guest: false, matureOk: false };
  playerId = 'player';
  relics: string[] = [];
  /** The next calls go wrong like this, one each. */
  trouble: { getInventory: Trouble[]; equipItem: Trouble[] } = { getInventory: [], equipItem: [] };
  /** While set, getInventory and equipItem wait for it. */
  gate: Promise<void> | null = null;
  readonly calls: string[] = [];

  shown(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const slot of ['feet', 'pet', 'title']) {
      const id = slot in this.row && slot !== 'title' ? this.row[slot] : this.plaza[slot];
      if (id && this.owned.has(id)) out[slot] = id;
    }
    return out;
  }

  private async answer<T>(call: 'getInventory' | 'equipItem', work: () => T): Promise<T> {
    this.calls.push(call);
    if (this.gate) await this.gate;
    const trouble = this.trouble[call].shift();
    if (trouble === 'offline') throw new TypeError('no network');
    if (typeof trouble === 'object') throw Object.assign(new Error(trouble.code), { code: trouble.code });
    const result = work();
    if (trouble === 'lost_answer') throw Object.assign(new Error('timeout'), { code: 'timeout' });
    return result;
  }

  private inventory(): Inventory {
    // Without a session the SDK resolves, with nothing in it.
    if (!this.session) return { defs: new Map(), items: [], worn: { game: null }, shown: {} };
    return { defs: new Map(CATALOG.map((d) => [d.id, d])), targetNames: PLACES, matureOk: this.account?.matureOk === true, items: [...this.starters, ...this.owned].map((id) => ({ id })), worn: { game: { slots: this.row } }, shown: this.shown() };
  }

  private equip(slot: string, itemId: string | null): EquipAnswer {
    if (!this.session) return { ok: false, slots: {}, reason: 'no_session' };
    const fits = slot !== 'title' && (itemId === null || CATALOG.find((d) => d.id === itemId)?.uses.hpos10i?.slot === slot);
    if (!fits) return { ok: false, slots: { ...this.row }, reason: 'bad_slot' };
    if (itemId !== null && !this.owned.has(itemId)) return { ok: false, slots: { ...this.row }, reason: 'not_owned' };
    this.row = { ...this.row, [slot]: itemId };
    return { ok: true, slots: { ...this.row } };
  }

  /** `old`: an SDK like the vendored 0.16.1, without any of the new members. */
  sdk(old = false): HubSdk {
    const never = () => new Promise<never>(() => undefined);
    const base = {
      init: async () => ({
        effects: {}, ticketsCapLeft: 40, playerId: this.playerId, relics: this.relics, ranked: this.ranked,
        ...(old ? {} : { worn: this.session ? this.shown() : undefined, account: this.account, items: [...this.owned] }),
      }),
      getSession: () => (this.session ? { token: 't', playerId: this.playerId, game: 'hpos10i', ranked: this.ranked, expiresAt: Date.now() + 3_600_000 } : null),
      getTicketBalance: async () => ({ balance: 0 }),
      exit: () => undefined,
      reportEvent: never, submitScore: never, earnTickets: never, exchange: never, spendTickets: never, sellItem: never, redeemTicket: never,
    };
    const items = {
      signIn: () => void this.calls.push('signIn'),
      supports: (feature: string) => this.session && this.supports && feature === 'items.v1',
      getInventory: () => this.answer('getInventory', () => this.inventory()),
      equipItem: (input: { slot: string; itemId: string | null }) => this.answer('equipItem', () => this.equip(input.slot, input.itemId)),
    };
    return { ...base, ...(old ? {} : items) } as unknown as HubSdk;
  }
}

/** Lets the answers that are ready arrive. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

/** The game opened from this hub (or, with `old`, on an SDK that knows nothing of items). */
export async function enter(hub: ItemsHub, old = false): Promise<void> {
  HubClient.shutdown();
  await HubClient.init({ sdk: hub.sdk(old), hubUrl: '/hub/', visitStarting: hub.session });
  await settle();
}

/** An account that owns the three shared items. */
export function richHub(worn: Record<string, string | null> = {}): ItemsHub {
  const hub = new ItemsHub();
  for (const id of ['pet_scrapjaw', 'racer_racing_stripes', 'fighter_duelist_title']) hub.owned.add(id);
  hub.row = { ...worn };
  return hub;
}
