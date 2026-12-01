# Cutscene index

27 stills. All of them are new pictures. The game has cards, panels, and a tally, and no story art. Acts are the saga's themes inside this run. The run itself is Act 3 of the saga. Later games own the real portal and the creator. Theme coverage is in [README.md](README.md).

Priority: **must** is the spine (the opening, the four zone cards that carry a door, the two secrets, the four boss pairs, the ring, the seam, Nobu, the shortfall). **should** is the set a full pass wants. **nice** is the empty capsule.

**Before the first stage:** CS-01 only. The first stage on a fresh save is Retro Rush Hills Act 1 (`isActUnlocked` in `src/ui/zone_select/course.ts`). The card is `prelude` in `src/story/present.ts`, scene `story`, while `StoryFlags.openingSeen` is false. Sproto may be in CS-01. Every other row is a boss, Nobu, a machine, or an object.

| ID | Player in frame |
| --- | --- |
| CS-01 | yes, Sproto, before the first stage |
| CS-02 through CS-27 | no |

**Leads.** One lead each, except pairs the plan ties to one beat: Rug Pull intro and fray (CS-05, CS-06), Library Demon intro and unbinding (CS-10, CS-11), Broccoli Head intro and exit (CS-14, CS-15), the Executive intro and the open case (CS-21, CS-22), the seam before the roll and behind it (CS-24, CS-27). Sproto leads only CS-01. Nobu leads only CS-25.

| ID | Title | Act | Lead | Where | Trigger | Priority | Hook |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | Smaller, Faster | 1 Waking | Sproto | Story card, before the first stage | `opening` false in `hpos10i/story.json` | must | EXTEND EX-03. Player allowed |
| CS-02 | Eight Sparks | 1 Waking | the sparks | Zone card, Retro Rush Hills Act 1 | `card`, stage 1, after the opening or on a later visit | must | EXTEND EX-04 |
| CS-03 | A Seam | 1 Waking | the wall | Retro Rush Hills Act 2, breakable wall | First break, `wallZ1` false, position `[8284, 0]` | must | EXTEND EX-08 |
| CS-04 | Staffed | 1 Waking | the walker pill | Retro Rush Hills Act 1, first loop | Once, beside the first loop, no new line | should | NEW |
| CS-05 | Hop On | 2 The lies | the Rug Pull | Rug Pull arena, camera lock | `onBossIntro('boss:rug_pull')` | must | EXTEND EX-06 |
| CS-06 | Unravelled | 2 The lies | the Rug Pull | Same arena, last hit | `onBossDefeat('boss:rug_pull')` | must | EXTEND EX-07 |
| CS-07 | Approved | 2 The lies | the shelves | Zone card, Wizard Academy Act 1 | `card`, stage 1, hat line if `hat` is false | should | EXTEND EX-04, EX-05 |
| CS-08 | On Purpose | 2 The lies | the blank page | Wizard Academy Act 2, breakable wall | First break, `wallZ2` false, position `[14156, -512]` | must | EXTEND EX-08 |
| CS-09 | Swept | 2 The lies | the broom | Wizard Academy Act 2, broom chase | Once, when the autoscroll starts, no new line | should | NEW |
| CS-10 | Shhh | 2 The lies | Library Demon | Library Demon arena, camera lock | `onBossIntro('boss:library_demon')` | must | EXTEND EX-06 |
| CS-11 | Every Book | 2 The lies | Library Demon | Same arena, last hit | `onBossDefeat('boss:library_demon')` | must | EXTEND EX-07 |
| CS-12 | Not the Way Out | 2 The lies | the sunglasses | Zone card, Capital Mansion Act 1 | `card`, stage 1, glasses line if `glasses` is false | should | EXTEND EX-04, EX-05 |
| CS-13 | Backwards | 2 The lies | the beams | Capital Mansion Act 2, leftward bunker | Once, at the leftward exit, no new line | should | NEW |
| CS-14 | On the Chart | 2 The lies | Broccoli Head | Broccoli Head arena, camera lock | `onBossIntro('boss:broccoli_head')` | must | EXTEND EX-06 |
| CS-15 | Where He Leaves | 2 The lies | Broccoli Head | Same arena, last hit | `onBossDefeat('boss:broccoli_head')` | must | EXTEND EX-07 |
| CS-16 | Printed Again | 3 Escape pieces | the doubled ridge | Zone card, Neon Rush Remix Act 1 | `card`, stage 1 | must | EXTEND EX-04 |
| CS-17 | Warm Knot | 3 Escape pieces | the Core | After the first Retro Rush Hills Act 1 tally | First win of that act, before Act 2 loads | should | NEW, beside EX-09 |
| CS-18 | First Shard | 3 Escape pieces | the shard | Tally, Retro Rush Hills Act 1 | `emeraldJustWon`, count 1 | should | EXTEND EX-09 |
| CS-19 | The Sky Pacing | 3 Escape pieces | the gap | Tally, Neon Rush Remix Act 1 | `emeraldJustWon` and count 7 | should | EXTEND EX-09 |
| CS-20 | The Ring | 3 Escape pieces | the ring | Tally, the clear that makes 8 | `emeraldBark` returns `ring: true` | must | EXTEND EX-09 |
| CS-21 | Reclassified | 3 Escape pieces | the Executive | Executive arena, camera lock | `onBossIntro('boss:the_executive')` | must | EXTEND EX-06 |
| CS-22 | The Case | 3 Escape pieces | the Executive | Same arena, last hit | `onBossDefeat('boss:the_executive')` | must | EXTEND EX-07 |
| CS-23 | Two Halves | 3 Escape pieces | the capsule | Any zone, first pill pop | Once per save, no new line | nice | NEW |
| CS-24 | Not All the Way | 4 Breakthrough | the seam | Story card after the Executive | Zone 4 boss clear and emerald count is 8 | must | EXTEND EX-10 |
| CS-25 | Already Looking | 4 Breakthrough | Nobu | Same card, second beat | Same portal cue | must | EXTEND EX-10 |
| CS-26 | The Sky Knows | 4 Breakthrough | the scattered lights | Story card after the Executive | Zone 4 boss clear and emerald count is under 8 | must | EXTEND EX-11 |
| CS-27 | Behind the Roll | 4 Breakthrough | the held seam | Credits | After CS-24, or after CS-26 with no seam | should | EXTEND EX-12 |

Counts: Act 1, 4. Act 2, 11. Act 3, 8. Act 4, 4.

Must: 17. Should: 9. Nice: 1.

CS-04, CS-09, CS-13, and CS-23 have no sentence. They are places. The others sit under a line that already ships.

Files: [act-1-waking.md](cutscenes/act-1-waking.md), [act-2-the-lies.md](cutscenes/act-2-the-lies.md), [act-3-escape-pieces.md](cutscenes/act-3-escape-pieces.md), [act-4-breakthrough.md](cutscenes/act-4-breakthrough.md).

Not illustrated, on purpose:

- The Ticket Press, the pause menu, the HUD, the game-over menu, and the dev label. They stay UI.
- A portrait of Sprotel, the inside of HUB Bar, the creator, a press with an operator, a hatchery room, Deathbot, the Life Medal, and the white-out crossing. Those are not this build (`src/story/defaults.ts`).
- The academy Act 1 wall, the test-zone wall, and every pill that is not CS-04 or CS-23.
- Emerald barks two through six. The tally icon covers them. CS-18, CS-19, and CS-20 are the three pictures.
- Sproto on a tally, in a boss arena, or on the credits. The credits may still say his name in type. The picture does not.
