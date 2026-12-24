// The menu asks the hub for ghosts of Zone 1 Act 1 before the act is built, so the number of its layout
// stands in the code (RACE_LAYOUT). This plays the real act and compares.

import { afterAll, beforeAll, expect, it } from 'vitest';
import { decodeGhost } from '../../src/ghost/ghost_codec';
import { installGhost } from '../../src/ghost/install';
import { RACE_ACT, RACE_LAYOUT } from '../../src/ghost/races';
import { memoryStore, Storage } from '../../src/hub/storage';
import { COURSE, SAMPLE_TEXT, SHORT_TEXT, TEXT_OF_ANOTHER_ACT } from './race_hub';
import { measure, registerActs, Z1_ACT1 } from './real_run';

beforeAll(() => {
  registerActs();
  Storage.use(memoryStore());
  installGhost();
});
afterAll(() => Storage.use(memoryStore()));

it('is the one of the act as it is built now, and of the hub\'s own sample', async () => {
  const run = await measure(Z1_ACT1);
  const layout = run.text.split('|')[4];
  expect(RACE_LAYOUT.toString(16), `Zone 1 Act 1 has changed: RACE_LAYOUT in src/ghost/races.ts must be 0x${layout}`).toBe(layout);
  expect(COURSE).toBe(layout);
  expect(decodeGhost(SAMPLE_TEXT, RACE_ACT, RACE_LAYOUT)?.ticks).toBe(3323);
}, 120_000);

it('reads the hub\'s texts as the hub does: the hub keeps only what this game can read', () => {
  expect(decodeGhost(SHORT_TEXT, RACE_ACT, RACE_LAYOUT)?.ticks).toBe(3323);
  expect(decodeGhost(TEXT_OF_ANOTHER_ACT, RACE_ACT, RACE_LAYOUT)).toBeNull();
});
