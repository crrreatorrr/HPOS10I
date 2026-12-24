// Whether an item may be used now is the hub SDK's rule. The game asks the SDK it is built with, so
// a release that changes the rule changes the game too, and it has no rule of its own.

import { expect, it, vi } from 'vitest';
import type { ItemDef } from '../../src/items/sdk_items';

const sdk = vi.hoisted(() => ({ usableHere: undefined as ((...args: unknown[]) => unknown) | undefined }));
vi.mock('@hub-sdk', () => sdk);

const { usableHere } = await import('../../src/items/sdk_items');
const def: ItemDef = {
  id: 'pet_scrapjaw', name: 'Scrapjaw', sourceGame: 'sproto-open-world', howTo: '', mature: false, status: 'live', sort: 1,
  uses: { hpos10i: { slot: 'pet', kind: 'look', text: 'Follows you.' } },
};

it('is what the SDK answers, whatever that is', () => {
  const answer = { slot: 'hat', kind: 'perk', text: 'Another rule.' };
  sdk.usableHere = vi.fn(() => answer);
  expect(usableHere(def, 'hpos10i', true)).toBe(answer);
  expect(sdk.usableHere).toHaveBeenCalledWith(def, 'hpos10i', true);
  sdk.usableHere = () => null;
  expect(usableHere(def, 'hpos10i', false)).toBeNull();
});

it('is null with an SDK that has none: that one has no items either', () => {
  sdk.usableHere = undefined;
  expect(usableHere(def, 'hpos10i', false)).toBeNull();
});
