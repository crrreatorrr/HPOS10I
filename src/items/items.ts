// The player's items from the hub: what is worn in this game, and the inventory behind the ITEMS
// page. What is worn comes with init(), so a level never waits for it. The inventory is asked for
// only when the page opens. The hub owns all of it: nothing here goes into this game's save or into
// HubClient.serverLoadout (that one would switch the player's own skins off).
//
// Without a hub visit nothing is worn; a session that ends in the middle of one leaves the look on
// (docs/CONTRACTS.md, "Items from other games"). An inventory that did not load is `failed`, never empty.

import { BOARD_ZONE, GAME_ID, HubClient } from '../hub/hub_client';
import { SceneRouter } from '../core/scene_router';
import { Signal } from '../runtime/signal';
import { usableHere, type Inventory, type ItemDef, type ItemsSdk, type Look } from './sdk_items';

export const SLOT_PET = 'pet';
export const SLOT_FEET = 'feet';
export const SLOT_TITLE = 'title';
/** The two items this game draws. A slot can hold an item from a later release: that one is left out. */
export const PET_SCRAPJAW = 'pet_scrapjaw';
export const RACING_STRIPES = 'racer_racing_stripes';
const DRAWN: readonly string[] = [PET_SCRAPJAW, RACING_STRIPES];

/**
 * `saved`, a refusal of the hub, or its answer got lost: `not_saved` when its list, asked for next, is
 * without the change, and `no_answer` when that did not come either, so nobody knows.
 */
export type WearResult = 'saved' | 'not_owned' | 'bad_slot' | 'stale_seq' | 'no_session' | 'too_many' | 'not_saved' | 'no_answer';
const REFUSALS: Readonly<Record<string, WearResult>> = {
  not_owned: 'not_owned',
  bad_slot: 'bad_slot',
  stale_seq: 'stale_seq',
  no_session: 'no_session',
  session_closed: 'no_session',
  unauthorized: 'no_session',
  rate_limited: 'too_many',
};

/**
 * Perks are off here: in Ranked, while a visit may still turn out Ranked, and in Zone 1 Act 1,
 * whose time goes on the hub's board outside Ranked too.
 */
export function competitiveNow(): boolean {
  return HubClient.ranked || HubClient.visitPending || (SceneRouter.inGameplay() && SceneRouter.zoneId === BOARD_ZONE && SceneRouter.stage === 1);
}

/** What is in each slot. A slot that is empty on purpose is null, and left out like anything that is no id. */
function lookOf(slots: unknown): Look {
  const worn = Object.entries((slots ?? {}) as object).filter(([, id]) => typeof id === 'string');
  return Object.fromEntries(worn) as Look;
}

class ItemsImpl {
  /** What is worn, the inventory or how loading it goes has changed. */
  readonly changed = new Signal();
  /** Bumped with it, for a page that looks once a frame. */
  revision = 0;
  /** The last inventory that did load, kept when a later one does not. */
  inventory: Inventory | null = null;
  state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  /** The item being put on or taken off, until the hub has answered. */
  saving: string | null = null;
  private look: Look = {};
  /** The init answer all of this belongs to; null without a session. */
  private source: object | null = null;
  /** Bumped by a new visit and by every change: an inventory asked for before that is dropped. */
  private stamp = 0;

  constructor() {
    HubClient.stateChanged.connect(() => this.follow());
  }

  /** Whether the hub and the SDK have items at all. Without it no menu has an ITEMS row. */
  get available(): boolean {
    return this.sdk()?.supports?.('items.v1') === true;
  }

  /**
   * 18+ items may be shown. Anything but a clear yes is a no. The hub's last word counts: a player can
   * take the yes back in the plaza while this page is open.
   */
  get matureOk(): boolean {
    const answer = this.inventory ?? (HubClient.initAnswer.account as { matureOk?: unknown } | undefined);
    return answer?.matureOk === true;
  }

  private get guest(): boolean {
    return (HubClient.initAnswer.account as { guest?: unknown } | undefined)?.guest === true;
  }

  /** The account's name, or null for a guest and with an SDK that does not say. */
  get playerName(): string | null {
    const name = (HubClient.initAnswer.account as { name?: unknown } | undefined)?.name;
    return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
  }

  /** The item worn in a slot ('' for none), whether or not it does anything now. */
  worn(slot: string): string {
    return this.look[slot] ?? '';
  }

  /**
   * Whether this game draws `id` now. Before the ITEMS page was opened there is no catalog to ask,
   * and none is needed: what this game can draw are looks, which stay on in Ranked.
   */
  shows(slot: string, id: string): boolean {
    if (this.worn(slot) !== id) return false;
    const def = this.inventory?.defs.get(id);
    return !def || (usableHere(def, GAME_ID, competitiveNow()) !== null && this.mayShow(def));
  }

  /** The title worn with the player's name ('' for none, and before the inventory is here: init only has its id). */
  get title(): string {
    const def = this.inventory?.defs.get(this.worn(SLOT_TITLE));
    return def && this.mayShow(def) ? def.name : '';
  }

  owns(id: string): boolean {
    return this.inventory?.items.some((item) => item.id === id) === true;
  }

  /**
   * What the ITEMS page lists: everything with a use in this game, the titles, which are for every
   * game, and last what this game gives for use elsewhere. 18+ items only after the account said yes.
   * An item the player cannot get (not out yet, gone, or not for guests) is there for its owners only.
   */
  listed(): ItemDef[] {
    const defs = [...(this.inventory?.defs.values() ?? [])];
    const canGet = (def: ItemDef) => def.status === 'live' && !(def.signedInOnly && this.guest);
    return defs
      .filter((def) => (usableHere(def, GAME_ID, false) || isTitle(def) || isGivenHere(def)) && this.mayShow(def) && (canGet(def) || this.owns(def.id)))
      .sort((a, b) => group(a) - group(b) || a.sort - b.sort);
  }

  /** Asks the hub for the inventory. The last copy stays in use meanwhile, and if this fails. */
  async load(): Promise<void> {
    if (this.state === 'loading' || this.saving !== null) return;
    const stamp = ++this.stamp;
    this.set('loading');
    const inventory = await this.ask();
    if (stamp === this.stamp) this.take(inventory);
  }

  /** Puts an item on (`id`), or takes off what is in the slot (null). It is worn once the hub has saved it. */
  async wear(slot: string, id: string | null): Promise<WearResult> {
    const sdk = this.sdk();
    if (!sdk?.equipItem) return 'no_session';
    if (this.saving !== null) return 'too_many';
    const stamp = ++this.stamp;
    this.saving = id ?? this.worn(slot);
    this.set(this.inventory ? 'ready' : 'idle');
    let result: WearResult;
    try {
      const answer = await sdk.equipItem({ target: GAME_ID, slot, itemId: id });
      result = answer.ok ? 'saved' : (REFUSALS[answer.reason ?? ''] ?? 'no_answer');
      // The answer has the hub's own row also when it refused: another device may have changed it.
      if (stamp === this.stamp && result !== 'no_session') this.applyRow(answer.slots);
    } catch (err) {
      result = REFUSALS[String((err as { code?: unknown } | null)?.code)] ?? 'no_answer';
    }
    if (stamp !== this.stamp) return 'no_session';
    if (result === 'no_answer' || result === 'not_owned') {
      // Saved with the answer lost, or this list is old: the hub knows.
      const inventory = await this.ask();
      if (stamp !== this.stamp) return 'no_session';
      this.saving = null;
      this.take(inventory);
      if (!inventory || result !== 'no_answer') return result;
      return this.worn(slot) === (id ?? '') ? 'saved' : 'not_saved';
    }
    this.saving = null;
    this.tell();
    return result;
  }

  /** 18+ items wait for the account's yes. */
  private mayShow(def: ItemDef): boolean {
    return !def.mature || this.matureOk;
  }

  private sdk(): ItemsSdk | null {
    return HubClient.liveSdk() as ItemsSdk | null;
  }

  /**
   * The inventory, or null when there is none to trust: no answer, no session behind it, or a player with
   * nothing at all. Every account has items from the start, so that is a read that failed.
   */
  private async ask(): Promise<Inventory | null> {
    try {
      const inventory = (await this.sdk()?.getInventory?.()) ?? null;
      return inventory?.worn.game && inventory.defs.size > 0 && inventory.items.length > 0 ? inventory : null;
    } catch (err) {
      console.info('[Items] the inventory did not load', err);
      return null;
    }
  }

  private take(inventory: Inventory | null): void {
    if (inventory) {
      this.inventory = inventory;
      this.look = lookOf(inventory.shown);
    }
    this.set(inventory ? 'ready' : 'failed');
  }

  private applyRow(slots: Readonly<Record<string, string | null>>): void {
    const look: Record<string, string> = { ...this.look };
    // A slot the row does not have still shows what is worn in the plaza.
    for (const slot of Object.keys(slots)) delete look[slot];
    this.look = { ...look, ...lookOf(slots) };
  }

  /** A visit began or ended: what was known about the player before is not about this one. */
  private follow(): void {
    const source = HubClient.inSession ? HubClient.initAnswer : null;
    if (source === this.source) return;
    this.source = source;
    this.stamp++;
    this.inventory = null;
    this.saving = null;
    this.look = lookOf((source as { worn?: unknown } | null)?.worn);
    this.set('idle');
  }

  private set(state: ItemsImpl['state']): void {
    this.state = state;
    this.tell();
  }

  private tell(): void {
    this.revision++;
    this.changed.emit();
  }
}

/** Titles are worn in the plaza and shown with the player's name everywhere. */
export function isTitle(def: ItemDef): boolean {
  return def.uses.hub?.slot === SLOT_TITLE;
}

/** An item this game gives for use elsewhere, or for nothing but having it. */
export function isGivenHere(def: ItemDef): boolean {
  return def.sourceGame === GAME_ID && !def.uses[GAME_ID] && !isTitle(def);
}

/** A look for this game that it has no drawing for: the hub's catalog can be ahead of the game. */
export function isNotDrawnYet(def: ItemDef): boolean {
  return def.uses[GAME_ID]?.kind === 'look' && !DRAWN.includes(def.id);
}

/** The order of the ITEMS page: what shows in this game, what it cannot draw yet, what it gives. */
function group(def: ItemDef): number {
  return isGivenHere(def) ? 2 : isNotDrawnYet(def) ? 1 : 0;
}

export const Items = new ItemsImpl();
