// This game's own item on the hub, for an account that has every emerald: hpos_speed_trail, the Speed
// Trail (the hub's docs/contracts/items-rewards.md, section 5). HubClient calls check() on every change
// of the account's save, so it does not matter how the last emerald got there: won just now, in an old
// save, read from the cloud after the start, or added from this browser.
//
// The hub gives the item once, whatever is sent. What this class decides is what the player is told:
// "earned" only when the hub's answer or the hub's inventory has the item. An answer that got lost is
// found in the inventory. A report that waited in the browser goes out while the next page's init() runs:
// its item is in `init.items` like an old one, and init().newItems says that it is new. After a lost answer
// both can happen, so this browser remembers which account it has told.
//
// The name and the places where it works come from the hub's catalog. It has no use in this game.

import type { HubSdk } from '@hub-sdk';
import { canReportGoals, earnedText, newItems, placesText, reportEmeralds, type HubSdkNext, type Inventory } from './sdk_next';
import { SAVE_KEYS, Storage } from './storage';

export const REWARD_ITEM = 'hpos_speed_trail';
export const REWARD_ASKING = 'Asking the hub for your item';
export const REWARD_WAITING = 'Item not confirmed yet. We will ask again.';
/** The hub gave the item, but its catalog did not load. */
export const REWARD_NO_NAME = 'You earned a new item.';
export const REWARD_NO_NAME_WHERE = 'You earned a new item. You find it with your items in the plaza.';

/**
 * `asking`: no answer yet. `waiting`: not confirmed (no answer, no session, or a hub that gave nothing),
 * so it is asked again. `earned`: the hub confirmed that it is new. `owned`: the account had it before.
 */
export type RewardState = 'none' | 'asking' | 'waiting' | 'earned' | 'owned';

export class EmeraldReward {
  state: RewardState = 'none';
  /** "You earned X.", once the hub said so. */
  private short = '';
  /** The same, with every place where the item works. */
  private full = '';
  private seen = false;
  /** Bumped by reset(): an answer for the visit before is dropped. */
  private visit = 0;

  /** Another account or none: what was known is not about this one. */
  reset(): void {
    this.state = 'none';
    this.short = '';
    this.full = '';
    this.seen = false;
    this.visit++;
  }

  /** The tally's line ('' when there is nothing to say). */
  line(): string {
    if (this.state === 'asking') return REWARD_ASKING;
    if (this.state === 'waiting') return REWARD_WAITING;
    return this.short;
  }

  /** What the hub bar tells the player until they have seen it in a menu ('' for nothing new). */
  news(): string {
    return this.seen ? '' : this.full;
  }

  markSeen(): void {
    this.seen = true;
  }

  /**
   * The account has every emerald: asks the hub, unless it has answered already. `live`: there is a
   * session to ask in; without one nothing is sent, and the account's next visit asks. Resolves with
   * the item ids to add to what this page was granted; null when nothing was asked.
   */
  check(sdk: HubSdk, init: Readonly<Record<string, unknown>>, live: boolean): Promise<string[]> | null {
    if (!canReportGoals() || (this.state !== 'none' && this.state !== 'waiting')) return null;
    const before = Array.isArray(init.items) ? (init.items as unknown[]) : [];
    if (before.includes(REWARD_ITEM) && !broughtByInit(init)) {
      this.state = 'owned';
      return null;
    }
    this.state = live ? 'asking' : 'waiting';
    // Every account has items from the start. An empty list means that the hub could not read them.
    return live ? this.ask(sdk, init, before.length > 0) : null;
  }

  private async ask(sdk: HubSdkNext, init: Readonly<Record<string, unknown>>, knewItems: boolean): Promise<string[]> {
    const visit = this.visit;
    const granted = broughtByInit(init) || (await reportEmeralds(sdk, init)).includes(REWARD_ITEM);
    const inventory = visit === this.visit ? await readInventory(sdk) : null;
    if (visit !== this.visit) return [];
    if (!granted && !inventory?.items.some((item) => item.id === REWARD_ITEM)) {
      this.state = 'waiting';
      return [];
    }
    if (!granted && !knewItems) {
      this.state = 'owned';
      return [];
    }
    const def = inventory?.defs.get(REWARD_ITEM);
    this.short = def ? earnedText(def) : REWARD_NO_NAME;
    this.full = def ? `${this.short} ${placesText(def, inventory?.targetNames)}`.trim() : REWARD_NO_NAME_WHERE;
    this.state = 'earned';
    remember(init.playerId);
    return [REWARD_ITEM];
  }
}

/** init() itself brought the item, and nobody has told this player yet. */
export function broughtByInit(init: Readonly<Record<string, unknown>>): boolean {
  return newItems(init).includes(REWARD_ITEM) && Storage.readJson(SAVE_KEYS.rewardTold)[String(init.playerId)] !== true;
}

/** Straight to the store: when it is full the player may be told twice, and nothing of the save is lost. */
function remember(playerId: unknown): void {
  try {
    Storage.store.setItem(SAVE_KEYS.rewardTold, JSON.stringify({ ...Storage.readJson(SAVE_KEYS.rewardTold), [String(playerId)]: true }));
  } catch {
    // Full or blocked.
  }
}

async function readInventory(sdk: HubSdkNext): Promise<Inventory | null> {
  try {
    return sdk.supports?.('items.v1') ? ((await sdk.getInventory?.()) ?? null) : null;
  } catch (err) {
    console.info('[Hub] the inventory did not load', err);
    return null;
  }
}
