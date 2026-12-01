// Playable story lines for this build.
//
// Defaults (see src/story/defaults.ts): emeralds are shards of a broken door,
// and Deathbot's fight is not in the build. Lines that name him, or that
// treat an emerald as a piece of him, are not selected. Pill enemies have
// no lines. The Voice is never named. The creator is never named.
//
// Story Pack 1 intros and defeats are the parked copy, kept almost verbatim.
// Broccoli Head's pack left defeat empty. This build adds one exit bark,
// because the approved implementation asked for a defeat line: he leaves on
// the board. He does not confess.

import { Emeralds } from '../core/emeralds';
import { GameState } from '../core/game_state';
import { ZoneRegistry } from '../core/zone_registry';
import type { StoryCue } from './cue';
import { LIFE_MEDAL_BOSS } from './defaults';
import { StoryFlags } from './flags';

export interface StoryLine {
  /** '' is an unnamed line (the Voice, or a card). Never print a name for the Voice. */
  speaker: string;
  text: string;
}

export const DOOR_LABEL = 'THE DOOR IS STILL BROKEN';

/** How long one opening beat stays. A card is one beat of CARD_SECONDS. */
export const BEAT_SECONDS = 1.4;
export const CARD_SECONDS = 1.5;
export const PORTAL_SECONDS = 3.2;
export const INCOMPLETE_SECONDS = 1.8;
export const INPUT_GRACE = 0.35;

const SUBTITLE: Record<string, string> = {
  z1_retro_rush_hills: 'The hills remember a door. Keep running.',
  z2_wizard_academy: 'The books were approved. The door was not.',
  z3_capital_mansion: "Lots of money. None of it's the way out.",
  z4_neon_rush_remix: 'Same hills. Darker sky. The last lights are here.',
};

const PORTAL_POOL = [
  'One. The air just got thinner.',
  "Warm. Like it's still a door.",
  "That grin's watching me. Fine.",
  'Another one. The sky got a little lighter.',
  'Shiny. Probably cursed. Keep running.',
  "That's a piece of the way out. I can feel it.",
];

const RING_LINE = "That's the door. I knew it.";

/** First-win line when the clear count matches a straight run through the acts. */
const SPECIFIC: Record<string, { at: number; text: string }> = {
  'z1_retro_rush_hills:1': { at: 1, text: 'First one. Easy hills.' },
  'z1_retro_rush_hills:2': { at: 2, text: "Two. Something's already annoyed. Good." },
  'z2_wizard_academy:1': { at: 3, text: 'Three. Nice hat. Still not in the catalogue.' },
  'z2_wizard_academy:2': { at: 4, text: 'Four. Halfway is a hallway.' },
  'z3_capital_mansion:1': { at: 5, text: "Five. The mansion's got money written all over it. Not mine." },
  'z3_capital_mansion:2': { at: 6, text: 'Six. Even the exit was backwards.' },
  'z4_neon_rush_remix:1': { at: 7, text: 'Seven. I can hear the sky pacing.' },
};

const Z4_SHORT = "Eight would have been prettier. I'll come back.";

const HAT_LINE = 'Wizard hat. Suits me.';
const GLASSES_LINE = 'Sunglasses. Cute. I can feel the cameras.';

const INTRO: Record<string, StoryLine[]> = {
  rug_pull: [
    { speaker: 'THE RUG PULL', text: "Hop on, little Sproto! Comfy, isn't it? ...Isn't it?" },
    { speaker: 'THE RUG PULL', text: "That door's a rumor. Rugs don't lie." },
  ],
  library_demon: [
    { speaker: 'LIBRARY DEMON', text: 'SHHH. This is a library. Every page here was approved by the Bureau.' },
    { speaker: 'LIBRARY DEMON', text: "If there was a door, it would be in the catalogue. It isn't." },
  ],
  broccoli_head: [
    { speaker: 'BROCCOLI HEAD', text: "Yo. Up four hundred percent today. Hoverboard? Bought it with my first 100x. You're standing on my chart." },
    { speaker: 'BROCCOLI HEAD', text: "Portal's a pump, bro. Don't fade it." },
  ],
  the_executive: [
    { speaker: 'THE EXECUTIVE', text: "I'm afraid this zone has been reclassified. Please step out of the speed." },
    { speaker: 'THE EXECUTIVE', text: "That ring in the sky is not a door. It's a compliance issue. Hand the pieces over." },
  ],
};

const DEFEAT: Record<string, string[]> = {
  rug_pull: [
    'Unravelled... by a Sproto...',
    'I only lie where the Library tells me to lie...',
    "The book said... you'd trip...",
    "He said I'd never unravel. He lies a lot.",
  ],
  library_demon: [
    'My chapters... unbound...',
    'The footnotes... point to the Mansion... ask the boy with the broccoli hair...',
    'Overdue... forever... overdue...',
    "His name's been torn out of every book. Every single one.",
  ],
  // Exit, not a confession. His fall is not this fight.
  broccoli_head: ["Later, bro. This isn't where I fall."],
  the_executive: [
    'The Board will review this. Upstairs.',
    'You think I print the money? Son, I carry the briefcase.',
    'Upstairs... does not... accept... Sprotos...',
    "If that door opens, it's above my pay grade.",
  ],
};

const SPEAKER: Record<string, string> = {
  rug_pull: 'THE RUG PULL',
  library_demon: 'LIBRARY DEMON',
  broccoli_head: 'BROCCOLI HEAD',
  the_executive: 'THE EXECUTIVE',
};

const HILL_SECRET: StoryLine[] = [
  { speaker: 'SPROTO', text: 'The hill was hiding that.' },
  { speaker: 'SPROTO', text: 'A seam. Not a prize.' },
];

const PAGE_SECRET: StoryLine[] = [{ speaker: 'SPROTO', text: 'Someone ripped this out. On purpose.' }];

/**
 * Deathbot's portal-path lines. Not selected while his fight is deferred.
 * He is a machine jailer. He is not a mind, and he does not name a creator.
 */
export function deferredDeathbotLines(): StoryLine[] {
  return [
    { speaker: 'DEATHBOT', text: 'Eight. You actually found all eight.' },
    { speaker: 'DEATHBOT', text: "Without those, you couldn't scratch me. You couldn't open it either." },
    { speaker: 'DEATHBOT', text: 'I hid them in hills, books, mansions and neon. And you just... ran.' },
    { speaker: 'SPROTO', text: 'Who are you?' },
    { speaker: 'DEATHBOT', text: 'Deathbot. The one who keeps the door broken.' },
    { speaker: 'DEATHBOT', text: 'Eight pieces... I split the door so nobody could ever...' },
    { speaker: 'DEATHBOT', text: "...You weren't supposed to be fast enough." },
    { speaker: 'DEATHBOT', text: "Go on, then. The other side still isn't out. Just further." },
    { speaker: 'SPROTO', text: '...Still beating.' },
    { speaker: '', text: 'LIFE MEDAL OBTAINED' },
  ];
}

export function lifeMedalLines(): StoryLine[] {
  return [
    { speaker: 'SPROTO', text: '...Still beating.' },
    { speaker: '', text: 'LIFE MEDAL OBTAINED' },
  ];
}

export function beatSeconds(kind: StoryCue['kind']): number {
  if (kind === 'card') return CARD_SECONDS;
  if (kind === 'portal') return PORTAL_SECONDS;
  if (kind === 'incomplete') return INCOMPLETE_SECONDS;
  return BEAT_SECONDS;
}

export function openingBeats(): StoryLine[][] {
  return [
    [{ speaker: 'SPROTO', text: 'Okay. Smaller. Faster. I can work with that.' }],
    [{ speaker: 'NOBU', text: "Door's in the hills. Eight lights. Keep up!" }],
    [{ speaker: 'SPROTO', text: 'Eight. Got it.' }],
    [{ speaker: '', text: "You shouldn't be this fast." }],
    [
      { speaker: '', text: `FIND ALL ${Emeralds.total()}` },
      { speaker: '', text: Emeralds.NAME.toUpperCase() },
    ],
  ];
}

/** Zone card, plus a first-wear line when this zone dresses him and he has not worn it yet. */
export function cardLines(zoneId: string, stage: number): StoryLine[] | null {
  const zone = ZoneRegistry.getZone(zoneId);
  if (!zone || stage < 1 || stage > zone.acts.length) return null;
  const lines: StoryLine[] = [];
  if (stage === 1) {
    lines.push({ speaker: '', text: zone.name.toUpperCase() });
    const sub = SUBTITLE[zoneId];
    if (sub) lines.push({ speaker: '', text: sub });
  }
  if (zone.accessory === 'wizard_hat' && !StoryFlags.hatSeen) lines.push({ speaker: 'SPROTO', text: HAT_LINE });
  if (zone.accessory === 'sunglasses' && !StoryFlags.glassesSeen) lines.push({ speaker: 'SPROTO', text: GLASSES_LINE });
  return lines.length > 0 ? lines : null;
}

export function beatsFor(cue: StoryCue): StoryLine[][] {
  switch (cue.kind) {
    case 'opening':
      return openingBeats();
    case 'card':
      return [cardLines(cue.zoneId, cue.stage) ?? []];
    case 'incomplete':
      return [[{ speaker: 'SPROTO', text: 'Not all of them. The sky knows.' }]];
    case 'portal':
      return [
        [
          { speaker: 'SPROTO', text: 'Not all the way. Not yet.' },
          { speaker: '', text: "You shouldn't be awake." },
          { speaker: 'NOBU', text: "Don't stop. I'm already looking." },
        ],
      ];
  }
}

/** First-win tally bark. Null on a replay, a boss, or the test zone. At 8/8 the ring line replaces the act line. */
export function emeraldBark(zoneId: string, act: number, count: number, won: boolean, commit = true): { text: string; ring: boolean } | null {
  if (!won) return null;
  if (count >= Emeralds.total()) {
    if (commit) StoryFlags.markRing();
    return { text: RING_LINE, ring: true };
  }
  if (zoneId === 'z4_neon_rush_remix' && act === 2) return { text: Z4_SHORT, ring: false };
  const specific = SPECIFIC[`${zoneId}:${act}`];
  if (specific && specific.at === count) return { text: specific.text, ring: false };
  const index = StoryFlags.nextEmerald(PORTAL_POOL.length, commit);
  return { text: PORTAL_POOL[index] ?? PORTAL_POOL[0]!, ring: false };
}

export function bossIntro(bossId: string): StoryLine[] {
  if (bossId === LIFE_MEDAL_BOSS) return [];
  return INTRO[bossId] ? [...INTRO[bossId]] : [];
}

/** One defeat line. Broccoli Head has the single exit bark. Deathbot has none until his fight ships. */
export function bossDefeat(bossId: string, commit = true): StoryLine | null {
  const pool = DEFEAT[bossId];
  if (!pool || pool.length === 0) return null;
  const index = StoryFlags.nextDefeat(bossId, pool.length, commit);
  const text = pool[index] ?? pool[0]!;
  return { speaker: SPEAKER[bossId] ?? '', text };
}

/** First break of the hill seam or the torn page. Any other wall, including the academy's earlier one, is silent. */
export function secretLines(zoneId: string, act: number): StoryLine[] {
  if (zoneId === 'z1_retro_rush_hills' && act === 2 && !StoryFlags.wallZ1) return [...HILL_SECRET];
  if (zoneId === 'z2_wizard_academy' && act === 2 && !StoryFlags.wallZ2) return [...PAGE_SECRET];
  return [];
}

/** Zone-select count. The door label sits on that line only after The Executive, and only while a shard is missing. */
export function countLine(): string {
  const count = `${Emeralds.NAME.toUpperCase()}  ${GameState.emeraldCount()} / ${Emeralds.total()}`;
  if (StoryFlags.executiveDown && GameState.emeraldCount() < Emeralds.total()) return `${count}   ${DOOR_LABEL}`;
  return count;
}

/** Every line this build can show. Deferred fight copy is not included. */
export function playableScript(): string[] {
  const out: string[] = [];
  const push = (lines: StoryLine[]) => {
    for (const line of lines) out.push(line.text);
  };
  for (const beat of openingBeats()) push(beat);
  for (const text of Object.values(SUBTITLE)) out.push(text);
  out.push(HAT_LINE, GLASSES_LINE, RING_LINE, Z4_SHORT, DOOR_LABEL);
  out.push(...PORTAL_POOL);
  for (const row of Object.values(SPECIFIC)) out.push(row.text);
  for (const id of Object.keys(INTRO)) push(bossIntro(id));
  for (const pool of Object.values(DEFEAT)) out.push(...pool);
  push(HILL_SECRET);
  push(PAGE_SECRET);
  push(beatsFor({ kind: 'incomplete' })[0] ?? []);
  push(beatsFor({ kind: 'portal' })[0] ?? []);
  return out;
}
