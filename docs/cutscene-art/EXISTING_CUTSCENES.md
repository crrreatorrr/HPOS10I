# Existing story surfaces

Every card, panel, crawl, banner, and ending the live game already plays, checked on `7896c5f1805d`. Verdicts:

- **KEEP** — leave the words. No picture, or the picture is UI chrome.
- **EXTEND** — keep the words. Add the still named here. Do not edit the line in this pull request.
- **REPLACE** — a proposed line, for later. The shipped string stays until Ken asks for the edit.

Proposed lines are proposals only. This set changes no game text and no code.

The playable character is Sproto. He is drawn only in CS-01. Several lines are spoken by him on later beats. Those lines stay. His body does not enter those pictures.

## EX-01 — Ticket Press title

**KEEP.**

What plays: boot and return-to-title construct `TitleScreen`, which is `ZoneSelect` with `title === true` (`src/ui/title/title_screen.ts`). The machine draws the selected zone name, `ACT 1` or `BOSS`, and `START ACT` or `LOCKED` (`zone_select.ts` `drawMachine`). The footer is `DISCLAIMER`: "A free, non-commercial fan parody. All characters and art are original." Music `title`. Jump or the start control calls `SceneRouter.startZone`.

The writer draft described a title card reading `HPOS10I`, `STARRING SPROTO`, and `PRESS JUMP OR TAP TO START`. That card is not what ships. `STARRING SPROTO` is on the credits (EX-12). The game name is the window title and the dev label, not this screen's headline.

No replacement. CS-01 is a new card after the player commits a stage, not a repaint of the press.

## EX-02 — Zone select

**KEEP.**

Same machine, `title === false`. Footer is `countLine()` (`src/story/lines.ts`): the emerald display name through `Emeralds.NAME`, then the count out of 8. After `StoryFlags.executiveDown`, if the count is short, it appends `THE DOOR IS STILL BROKEN`. Hint and best-time strings stay operational.

No still. The door label is type. The shortfall picture is CS-26, on the card before the credits, not on this menu.

## EX-03 — Opening card

**EXTEND** with CS-01.

What plays: scene `story`, cue `opening`, once, while `opening` is false in `hpos10i/story.json`. `StoryScreen` shows five beats from `openingBeats()`:

1. Sproto: "Okay. Smaller. Faster. I can work with that."
2. Nobu: "Door's in the hills. Eight lights. Keep up!"
3. Sproto: "Eight. Got it."
4. Unnamed: "You shouldn't be this fast."
5. Unnamed: `FIND ALL` plus the total, then `Emeralds.NAME` in capitals.

`paintSky` draws eight gold pixels. Dim on the backdrop is 0.12. Skip after 0.35 s. Watching it through chains the zone card. Skipping loads the stage.

**KEEP** every line. The unnamed beat is the Voice and must stay unnamed. No replacement.

## EX-04 — Zone cards

**EXTEND** with CS-02, CS-07, CS-12, and CS-16.

What plays: cue `card` when `cardLines` returns text. Act 1 of each zone prints the zone name and one subtitle:

- Retro Rush Hills: "The hills remember a door. Keep running."
- Wizard Academy: "The books were approved. The door was not."
- Capital Mansion: "Lots of money. None of it's the way out."
- Neon Rush Remix: "Same hills. Darker sky. The last lights are here."

Act 2 has no name card. Duration 1.5 s. Music is the zone's, or `boss` if the stage index is past the acts.

**KEEP** the four subtitles. They already match the approved draft.

## EX-05 — Hat and glasses

**EXTEND** inside CS-07 and CS-12. The pictures show the objects unworn.

What plays: on the Act 1 card, if the zone accessory is `wizard_hat` or `sunglasses` and the flag is false, one more line:

- "Wizard hat. Suits me."
- "Sunglasses. Cute. I can feel the cameras."

`markWear` sets `hat` or `glasses` in the story save. The overlay on the hero in the level is unchanged (`src/player/accessory.ts`).

**KEEP** both lines. Sproto says them. He is not drawn.

## EX-06 — Boss intro panels

**EXTEND** with CS-05, CS-10, CS-14, and CS-21.

What plays: `Arena.engage` locks the camera and calls `onBossIntro`. `StoryOverlay` shows both intro lines for 2.1 s. It does not pause the fight today. The stills hold that window, then the fight starts. Jump or accept clears the overlay after 0.2 s.

Shipped intros (`INTRO` in `src/story/lines.ts`):

- Rug Pull: "Hop on, little Sproto! Comfy, isn't it? ...Isn't it?" and "That door's a rumor. Rugs don't lie."
- Library Demon: "SHHH. This is a library. Every page here was approved by the Bureau." and "If there was a door, it would be in the catalogue. It isn't."
- Broccoli Head: "Yo. Up four hundred percent today. Hoverboard? Bought it with my first 100x. You're standing on my chart." and "Portal's a pump, bro. Don't fade it."
- Executive: "I'm afraid this zone has been reclassified. Please step out of the speed." and "That ring in the sky is not a door. It's a compliance issue. Hand the pieces over."

**KEEP** the Rug Pull, the Library Demon, the Executive, and Broccoli Head's second line.

**REPLACE** (proposal only) Broccoli Head's first line. It states a rate. The house rule for this saga keeps rates out of story text. Proposed line:

"Yo. Hoverboard's mine. You're standing on my chart."

The chart joke stays. The percentages go. Do not ship this until Ken asks. The still has no digits either way.

## EX-07 — Boss defeat panels

**EXTEND** with CS-06, CS-11, CS-15, and CS-22.

What plays: `boss.defeated` calls `onBossDefeat`. One line, 2.2 s, then the explosions and the tally `BOSS DEFEATED!`. Bosses award no emerald. The defeat index is stored so the next clear skips the line just used. Broccoli Head's pool has one line, so it does not rotate.

Shipped pool:

- Rug Pull: "Unravelled... by a Sproto..." / "I only lie where the Library tells me to lie..." / "The book said... you'd trip..." / "He said I'd never unravel. He lies a lot."
- Library Demon: "My chapters... unbound..." / "The footnotes... point to the Mansion... ask the boy with the broccoli hair..." / "Overdue... forever... overdue..." / "His name's been torn out of every book. Every single one."
- Broccoli Head: "Later, bro. This isn't where I fall."
- Executive: "The Board will review this. Upstairs." / "You think I print the money? Son, I carry the briefcase." / "Upstairs... does not... accept... Sprotos..." / "If that door opens, it's above my pay grade."

**KEEP** the pools. The draft asked for no Broccoli Head defeat line. This build added an exit bark. Follow the build. CS-15 shows him leaving, not falling. "He" in the rug line and the torn-out name in the demon line stay holes. No replacement that fills them.

The Executive's code also poses Sproto on the last hit. That pose stays in the fight. CS-22 does not draw it.

## EX-08 — Secret walls

**EXTEND** with CS-03 and CS-08.

What plays: `BreakableWall.breakWall` calls `onSecretWall`. Lines only for:

- Retro Rush Hills Act 2, wall at `[8284, 0]`, once: "The hill was hiding that." / "A seam. Not a prize."
- Wizard Academy Act 2, wall at `[14156, -512]`, once: "Someone ripped this out. On purpose."

Overlay 2.4 s. The academy Act 1 wall at `[31900, 0]` and the test-zone wall stay silent.

**KEEP** the three lines. Sproto says them. He is not drawn. The pocket and the blank page are.

## EX-09 — Tally, emerald, barks, ring

**EXTEND** with CS-18, CS-19, and CS-20. CS-17 sits after the first of these tallies and is a new plate, not a change to the tally.

What plays: `ScoreTally` (`src/ui/tally/score_tally.ts`). Heading `ACT n CLEAR!` or `BOSS DEFEATED!` or `STAGE CLEAR!`. On `emeraldJustWon`, the big icon spins, `Emeralds.NAME` and `N / 8` show, and `emeraldBark` adds one gold line at y=227. On the clear that completes 8, the line is "That's the door. I knew it." and `paintRing` draws eight gold pixels around the icon. A replay shows a quiet small icon and no bark.

Specific barks when the count matches a straight run:

- 1, hills Act 1: "First one. Easy hills."
- 2, hills Act 2: "Two. Something's already annoyed. Good."
- 3, academy Act 1: "Three. Nice hat. Still not in the catalogue."
- 4, academy Act 2: "Four. Halfway is a hallway."
- 5, mansion Act 1: "Five. The mansion's got money written all over it. Not mine."
- 6, mansion Act 2: "Six. Even the exit was backwards."
- 7, neon Act 1: "Seven. I can hear the sky pacing."

Neon Act 2, if it is not the completing clear: "Eight would have been prettier. I'll come back." Otherwise the pool in `PORTAL_POOL`.

**KEEP** every bark. Counts two through six, the pool, and the short Act 2 line get no new plate. The shipped icon stays on the tally. It includes a mark the director chose. Cutscene gems do not copy that mark, because a picture in this set cannot carry a digit. That is a picture rule, not a change to the icon.

## EX-10 — Unfinished seam

**EXTEND** with CS-24 and CS-25.

What plays: cue `portal`, 3.2 s, dim 0.28, title music, eight gold pixels on an open arc. Lines, one beat:

- Sproto: "Not all the way. Not yet."
- Unnamed: "You shouldn't be awake."
- Nobu: "Don't stop. I'm already looking."

Then `goEnding`. `markRing` runs in `ready`. The full crossing, the white-out, and the Life Medal do not run (`fullPortalCross: false`, `shouldGrantLifeMedal` is false while `deathbot` is `'later'`).

**KEEP** the three lines. Sproto's line stays in type. CS-24 does not draw him. CS-25 draws Nobu. The unnamed line stays unnamed. No dark person behind the slit.

## EX-11 — Shortfall

**EXTEND** with CS-26.

What plays: cue `incomplete` when the Executive falls and the count is under 8. Dim 0.62, 1.8 s, five dull pixels. One line: "Not all of them. The sky knows." Then the credits.

**KEEP** the line. He says it. He is not drawn.

## EX-12 — Credits

**EXTEND** with CS-27 as the backdrop only.

What plays: scene `ending`. Scroll at 24 px/s over a dim hills backdrop. Lines from `creditLines()`: `HPOS10I`, `STARRING SPROTO`, `ZONES`, the four zone names, the emerald name and count, `BEST RANKS`, per-zone rank letters, `FINAL SCORE`, the score, `MADE BY THE HPOS10I CREW`, the disclaimer, `THANKS FOR PLAYING!`. Skip after 0.5 s. Hold 4 s. Then the title. Music on this screen is `title` (the file comment mentions `ending`; `ready` calls `Audio.playMusic('title')`).

**KEEP** every credit line, including the starring credit. None of those words are painted into CS-27. The crew stays a credit. They are not characters in the hills.

## EX-13 — Game over

**KEEP.**

What plays: scene `game_over` when the last life is lost (`SceneRouter.respawn`). "GAME OVER", the score, then RETRY STAGE, MAIN MENU, HUB, CONTROLS, FULL SCREEN. `src/story/defaults.ts` sets `gameOverVoice: false`. The draft allowed a rare unnamed line. This build does not play one.

No still. No proposed line. A picture of a fallen hero would put Sproto back on screen.

## EX-14 — Time over, pause, HUD

**KEEP.**

`TIME OVER` is a title-style label in `src/ui/hud/hud.ts`. Pause is the Ticket Press sheet (`PAUSED`, settings, leave-act confirm). Life icons, score, and the ticket count stay HUD. No stills.

## EX-15 — Dev label

**KEEP.** Not a story surface. `src/ui/dev_menu.ts` prints an early-build label. Leave it.

## Not a surface

These were in the drafts and are not played. No verdict, because there is nothing on screen to keep or replace.

- Deathbot's lines in `deferredDeathbotLines()`. Not selected. No arena, no register entry.
- `lifeMedalLines()` and the `LIFE MEDAL OBTAINED` card. `shouldGrantLifeMedal` is false.
- A game-over Voice.
- Sprotel's sendoff. He is not in this executable.
- A white-out into the hub, a dog that is not Nobu, a hatchery, a press with an operator, and any creator.

`tests/story/story.test.ts` locks the playable script, including the rule that the Voice has an empty speaker and that deferred lines are absent from `playableScript()`. A later text edit has to update that test. This pull request does not.
