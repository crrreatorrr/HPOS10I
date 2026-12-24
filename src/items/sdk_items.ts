// What hub SDK 0.17.0 adds for items that count in several games, as far as this game uses it.
// The vendored 0.16.1 has none of it: every call is optional here and callers check for it, so
// without it nothing is worn and no menu shows ITEMS. Once 0.17.0 is vendored, the SDK's own
// types can replace these.

import * as sdk from '@hub-sdk';
import type { GameId, HubSdk } from '@hub-sdk';

/** How an item is used at one place. A perk changes play; a look and a title never do. */
export interface ItemUse {
  slot: string | null;
  kind: 'look' | 'perk' | 'key';
  text: string;
}

/** One row of the hub's catalog, for every game. It is not filtered: 18+ rows are marked `mature`. */
export interface ItemDef {
  id: string;
  name: string;
  /** The game that gives it, or `hub`. */
  sourceGame: string;
  howTo: string;
  uses: Readonly<Partial<Record<string, ItemUse>>>;
  mature: boolean;
  /** Only a signed-in player can win it, never a guest. */
  signedInOnly?: boolean;
  status: 'live' | 'unreleased' | 'retired';
  sort: number;
}

/** Slot to item id. */
export type Look = Readonly<Record<string, string>>;

export interface Inventory {
  defs: ReadonlyMap<string, ItemDef>;
  items: readonly { id: string }[];
  /** Each place's name as players read it, by the keys of `uses`. */
  targetNames?: Readonly<Record<string, string>>;
  /** The account's answer about 18+ items at the moment the hub was asked. */
  matureOk?: boolean;
  /** `game` is null without a session: then the rest is empty too, and says nothing about the player. */
  worn: { game: object | null };
  shown: Look;
}

export interface EquipAnswer {
  ok: boolean;
  /** The row as the hub has it now. Null: empty on purpose. */
  slots: Readonly<Record<string, string | null>>;
  reason?: string;
}

export type ItemsSdk = HubSdk & {
  supports?(feature: 'items.v1'): boolean;
  getInventory?(): Promise<Inventory>;
  equipItem?(input: { target: GameId; slot: string; itemId: string | null }): Promise<EquipAnswer>;
};

type SdkModule = { usableHere?(def: ItemDef, target: GameId, competitive: boolean): ItemUse | null };

/**
 * How `target` uses the item now, or null: no use there, or a perk while the run is `competitive`.
 * The rule is the SDK's own. An SDK that has none has no items either, so nothing is usable then.
 */
export function usableHere(def: ItemDef, target: GameId, competitive: boolean): ItemUse | null {
  // Read as `sdk.name` only: passing the namespace around would keep the whole SDK in the build.
  return (sdk as unknown as SdkModule).usableHere?.(def, target, competitive) ?? null;
}
