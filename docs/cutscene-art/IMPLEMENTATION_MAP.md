# Implementation map

Every still, the moment it would show, the function that already owns that moment, the file a later change would load, and whether the picture extends a surface or needs a new hook. No file in `src/` is changed by this set. Paths below are the future plate locations. The generated inbox is `art/cutscenes/`.

Asset path pattern: `assets/story/cutscenes/<file>`. Nothing imports that folder today. A later change would load it the way `assetImage` loads `assets/sprites/...`, from the story screen or the overlay, and would nearest-neighbor the 1696×960 master down to the 424×240 view.

Save file for the one-shot flags that already exist: `hpos10i/story.json` (`SAVE_KEYS.story`). Fields: `opening`, `hat`, `glasses`, `wallZ1`, `wallZ2`, `ring`, `executive`, `lifeMedal`, `emeraldBark`, `defeat`.

| ID | Trigger | Hook | Future asset | Neighbour | New or re-art |
| --- | --- | --- | --- | --- | --- |
| CS-01 | `opening` false. First `startZone` of a released zone | `prelude` → scene `story`, cue `opening`. `StoryScreen` in `src/ui/story/story_screen.ts`. `openingBeats` in `src/story/lines.ts` | `cs-01-smaller-faster.png` | Chains to the zone card if not skipped. Fresh save: Retro Rush Hills Act 1 | EXTEND EX-03 |
| CS-02 | Zone card, `z1_retro_rush_hills`, stage 1 | `cardLines` → `StoryScreen` | `cs-02-eight-sparks.png` | Then `loadStage` of Act 1 | EXTEND EX-04 |
| CS-03 | First break of the Act 2 wall at `[8284, 0]`, `wallZ1` false | `BreakableWall.breakWall` → `onSecretWall` → `StoryOverlay.show` 2.4 s | `cs-03-a-seam.png` | Two Sproto lines. He is not drawn | EXTEND EX-08 |
| CS-04 | First walker on screen in hills Act 1. Flag does not exist yet | New once-plate. No line | `cs-04-staffed.png` | The act continues | NEW |
| CS-05 | Camera lock in `boss:rug_pull` | `Arena.engage` → `onBossIntro` → overlay 2.1 s | `cs-05-hop-on.png` | Then the fight. Intro lines EX-06 | EXTEND EX-06 |
| CS-06 | `defeated` on that boss | `onBossDefeat` → overlay 2.2 s | `cs-06-unravelled.png` | Explosions, tally, no emerald. Next zone in a linear run | EXTEND EX-07 |
| CS-07 | Academy Act 1 card. Hat line if `hat` is false | `cardLines`, `markWear` | `cs-07-approved.png` | Then Act 1. Hat overlay in play is separate and stays on the hero | EXTEND EX-04, EX-05 |
| CS-08 | First break of the academy Act 2 wall at `[14156, -512]` | `onSecretWall` → overlay 2.4 s | `cs-08-on-purpose.png` | One line. Act 1's wall at `[31900, 0]` stays silent | EXTEND EX-08 |
| CS-09 | First frame of the academy Act 2 broom push. Flag does not exist yet | New once-plate. No line | `cs-09-swept.png` | The chase continues. Checkpoint before it is unchanged | NEW |
| CS-10 | Camera lock in `boss:library_demon` | `onBossIntro` | `cs-10-shhh.png` | Then the fight | EXTEND EX-06 |
| CS-11 | `defeated` on that boss | `onBossDefeat` | `cs-11-every-book.png` | Tally, then Capital Mansion in a linear run | EXTEND EX-07 |
| CS-12 | Mansion Act 1 card. Glasses line if `glasses` is false | `cardLines`, `markWear` | `cs-12-not-the-way-out.png` | Then Act 1. Sunglasses overlay in play stays on the hero | EXTEND EX-04, EX-05 |
| CS-13 | First arrival at the leftward bunker exit. Flag does not exist yet | New once-plate. No line | `cs-13-backwards.png` | The act continues. Emerald is still the goal tally | NEW |
| CS-14 | Camera lock in `boss:broccoli_head` | `onBossIntro` | `cs-14-on-the-chart.png` | Then the fight. Intro text: EX-06, one proposed replacement | EXTEND EX-06 |
| CS-15 | `defeated` on that boss | `onBossDefeat` | `cs-15-where-he-leaves.png` | Exit bark. Tally, then Neon Rush Remix | EXTEND EX-07 |
| CS-16 | Neon Act 1 card | `cardLines` | `cs-16-printed-again.png` | Then `src/levels/z4/act1.ts` | EXTEND EX-04 |
| CS-17 | First win of hills Act 1, after that tally, before Act 2. Flag does not exist yet | New plate in the gap where `nextStage` loads Act 2 with no card. No second Core grant | `cs-17-warm-knot.png` | Neighbour is the Act 1 tally (CS-18) and then Act 2 | NEW, beside EX-09 |
| CS-18 | Hills Act 1 tally, `emeraldJustWon`, count is 1 | `ScoreTally` / `emeraldBark` specific row | `cs-18-first-shard.png` | Bark at y=227. Icon stays the shipped icon | EXTEND EX-09 |
| CS-19 | Neon Act 1 tally, `emeraldJustWon`, count is 7 | `emeraldBark` specific row | `cs-19-the-sky-pacing.png` | Other counts on this act use the pool and skip the still | EXTEND EX-09 |
| CS-20 | Any first-win tally where `emeraldBark` returns `ring: true` | `markRing`, `paintRing` | `cs-20-the-ring.png` | On a straight run this is neon Act 2, before the Executive | EXTEND EX-09 |
| CS-21 | Camera lock in `boss:the_executive` | `onBossIntro` | `cs-21-reclassified.png` | Then the fight. Current final boss | EXTEND EX-06 |
| CS-22 | `defeated` on that boss | `onBossDefeat`. `markExecutive` in `onLevelCleared` and again in `endingPrelude` | `cs-22-the-case.png` | Tally, then the portal card or the shortfall card | EXTEND EX-07 |
| CS-23 | First pill destroyed, any zone. Flag does not exist yet | New once-plate. No line | `cs-23-two-halves.png` | The run continues. Pills stay silent | NEW |
| CS-24 | Executive down, count is 8, first half of the portal beat | `endingPrelude` → cue `portal` → `StoryScreen` | `cs-24-not-all-the-way.png` | Three lines. Sproto's line is type only. Then CS-25 if not skipped | EXTEND EX-10 |
| CS-25 | Same card, Nobu's line | Same `StoryScreen` beat, `PORTAL_SECONDS` 3.2 | `cs-25-already-looking.png` | Then `goEnding` | EXTEND EX-10 |
| CS-26 | Executive down, count under 8 | `endingPrelude` → cue `incomplete` | `cs-26-the-sky-knows.png` | One line, then the credits. Later, zone select may show the door label | EXTEND EX-11 |
| CS-27 | Credits after CS-24 | `EndingScreen` backdrop | `cs-27-behind-the-roll.png` | Credit strings stay in `creditLines()`. After CS-26, reuse the CS-26 picture instead | EXTEND EX-12 |

## Order on a straight fresh save

1. Ticket Press, hills Act 1. No still.
2. CS-01, then CS-02, then the act. CS-04 once, inside the act.
3. Act 1 tally: CS-18, then CS-17, then Act 2.
4. Act 2: CS-03 once if the wall breaks. Tally, no plate. Then CS-05 and, on the last hit, CS-06.
5. CS-07, academy Act 1. CS-09 and CS-08 if those moments happen. Tally, no plate. Then CS-10 and CS-11.
6. CS-12, mansion Act 1. CS-13 if the bunker exit is reached. Tally, no plate. Then CS-14 and CS-15.
7. CS-16, neon Act 1. Tally CS-19 if the count is 7. Act 2 tally CS-20 when the count hits 8. Then CS-21 and CS-22.
8. CS-24 and CS-25, then CS-27 behind the credits, then the title.
9. CS-23 whenever the first pill pops. It is not on this spine's clock.
10. CS-26 replaces CS-24 and CS-25 if the Executive falls short of 8. The credits then reuse CS-26.

Boss stills can also fire from the zone select once `isBossUnlocked` is true (the zone's last act is cleared). The opening still has already played by then on a normal save.

## Flags a later change would add

Only for the four new plates. Do not put them in the hub progress blob. Story flags already live beside it so the Core grant and the emerald merge stay put.

| Flag | Still | Set when |
| --- | --- | --- |
| `pillSeen` | CS-04 | First hills walker shown |
| `broomSeen` | CS-09 | Broom chase starts |
| `bunkerSeen` | CS-13 | Leftward exit reached |
| `coreSeen` | CS-17 | First hills Act 1 tally has finished |
| `popSeen` | CS-23 | First pill destroyed |

Names are proposals. They are not in `StoryFlags` today.
