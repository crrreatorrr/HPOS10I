// In place of src/items/sdk_items for tests with items: the vendored SDK's own usableHere, or until it
// has one (0.17.0) a stand-in by the hub's contract (items-rewards, section 8: looks stay on, perks
// turn off in competitive play). Use it with
//   vi.mock('../../src/items/sdk_items', () => import('./usable_here'));

import * as sdk from '@hub-sdk';
import type { ItemDef, ItemUse } from '../../src/items/sdk_items';

type Rule = (def: ItemDef, target: string, competitive: boolean) => ItemUse | null;

const standIn: Rule = (def, target, competitive) => {
  const use = def.uses[target] ?? null;
  return use?.kind === 'perk' && competitive ? null : use;
};

export const usableHere: Rule = (sdk as unknown as { usableHere?: Rule }).usableHere ?? standIn;
