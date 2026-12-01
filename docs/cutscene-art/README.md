# Cutscene artwork briefs — HPOS10I

Artwork planning only. No gameplay code, no dialogue wired in, no captions inside pictures. Ken generates the stills from these prompts. A later change can show them. This pull request does not.

This game is Act 3 of the saga, *Pieces of the escape*. The job is to reach the portal: eight emerald shards of a door that was broken so the run would never end. The index still sorts stills by the four saga themes, because a hill can wake a mind, a library can lie, a shard can be a piece of the way out, and the seam can still fail to finish. Later games own the real portal and the creator. Nothing here names or draws that.

The playable character is **Sproto** (`src/player/player.ts`, credits line `STARRING SPROTO`). He is in **CS-01 only**.

## What this folder is

| File | Job |
| --- | --- |
| [STYLE_GUIDE.md](STYLE_GUIDE.md) | Measured look, palette, sheets, the style anchor |
| [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md) | Every story surface the game already plays, with KEEP / EXTEND / REPLACE, and a proposed line only where shipped text fights the story |
| [CUTSCENE_INDEX.md](CUTSCENE_INDEX.md) | The set, by saga act, with the lead |
| [IMPLEMENTATION_MAP.md](IMPLEMENTATION_MAP.md) | Hook, file, asset path, and whether it extends a surface or is new |
| [cutscenes/](cutscenes/) | One file per saga act. Every still has a shot, a hook, and a prompt |

`art/cutscenes/` is an empty inbox (`.gitkeep` only). It is not under `assets/` or `public/`. Vite copies `public/` into the web build, and `tools/qa/web_check.mjs` scans that build. A placeholder in `public/` or `assets/` would be the wrong place. Finished masters can be dropped in the inbox. The path a later change would load is `assets/story/cutscenes/<id>.png`, the same kind of path as `assetImage`. Nothing in `src/` reads either folder. This pull request adds no PNG and no import.

## How to generate

1. Read [STYLE_GUIDE.md](STYLE_GUIDE.md). Generate the sheets first, one chat per sheet: Sproto (CS-01 only), Nobu, the Rug Pull, Library Demon, Broccoli Head, the Executive, one hills pill, the emerald shard. Do not attach the Sproto sheet to any later chat.
2. New chat per still. Attach only the sheets for whoever is in frame. Paste the style anchor, then **one** scene prompt. Do not paste two scenes into the same message.
3. Ask for one picture, 1696×960, which is 424×240 at four times. The game view is `424×240`.
4. If a sign, a ticket, a page, a gem, or a post comes back with writing or a digit, reject it and send the same prompt again with the negative block repeated.
5. Save the PNG under `art/cutscenes/<id>-<slug>.png`. Do not put it in `assets/` or `public/` until a later change is ready to show it. This pull request does not.

The caption is not part of the picture. Today the line is drawn by `StoryScreen`, `StoryOverlay`, or the tally. Each brief keeps the subject out of the centre column and out of the top band where those lines sit.

## Rules that bind every prompt

- Sprotos are consciousnesses in a digital world. Draw Sproto from the stock sheet. Pill robots, Nobu, and a carpet or a suit are not sprotos. Deathbot is a machine and is not in this build, so he is not in these pictures.
- Do not depict, name, or hint at a creator. No face in the sky. Unease is a ring that stops, a blank page, a vanishing floor, or a horn with no mouth.
- The Voice is an unnamed alarm. It is a horn with no grille, or a pale ripple `#fff6d6`. It has no body and no mask.
- No text, letters, numbers, captions, bubbles, logos, watermarks, or UI in the picture. The live tally, the ticket press, and the credits have words. The stills do not copy them. The shipped emerald icon carries a mark. The shard in these stills has a grin and no digits.
- **No player character in frame** except CS-01. No Sproto, no blue-and-gold head, no clown nose, no hand, no shadow, no silhouette, no reflection, no over-the-shoulder view. The near path is empty ground.
- **CS-01 Smaller, Faster** is the opening card, before the first stage. Sproto may be in that still. There is no second version of it.

## Story decisions

The writer drafts were read against this tree. Where they differ, the still follows the repo. Each difference is named here.

Checked on `main` at `7896c5f1805d`:

- The story is in the game. `src/story/lines.ts`, `src/story/present.ts`, `src/story/flags.ts`, `src/ui/story/story_screen.ts`, and `src/ui/story/story_overlay.ts` already play the opening, the zone cards, the boss lines, the secret walls, the emerald barks, the unfinished seam, and the shortfall. The drafts that say the web build has no lines are stale. The stills extend these hooks. They do not add a second story.
- There is no illustrated cutscene. Story is a card over the hills, or a panel over the run. See [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md).
- `src/story/defaults.ts` is the later path: `deathbot: 'later'`, `emeralds: 'portal'`, `afterExecutive: 'portal-tease'`, `fullPortalCross: false`, `gameOverVoice: false`. The emerald is a shard of a broken door. Deathbot's lines exist in `deferredDeathbotLines()` and are not selected. No Last Tower, no Life Medal, no white-out, no game-over Voice. The draft's dark shape behind the seam is not drawn here. A silhouette would read as a person. The seam is a slit that stops.
- Broccoli Head has an exit bark in this build: "Later, bro. This isn't where I fall." The draft asked for silence on defeat. The still follows the live bark. He leaves on the board. He does not confess, and the picture does not show a fall. His intro still names a rate ("four hundred percent", "100x"). That fights the house rule against rates. [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md) proposes a replacement. This pull request does not edit the line.
- The title is the Ticket Press (`src/ui/title/title_screen.ts` is a `ZoneSelect`). It does not print "STARRING SPROTO". That credit is on the ending roll (`src/ui/ending/ending.ts`). The opening art is a new card, not a repaint of the press.
- The opening runs once, when `StoryFlags.opening` is false, saved at `hpos10i/story.json`. `prelude` fires from `SceneRouter.startZoneNow` before the stage loads. A fresh save can start only Retro Rush Hills Act 1 (`isActUnlocked` in `src/ui/zone_select/course.ts`). The opening script is the hills either way. An old save that unlocks every act still sees this card once, before whichever stage they pick, and the picture stays the hills because `openingBeats()` does not change with the zone.
- Zone name cards are Act 1 only. Act 2 has no card unless a hat or sunglasses line is still unseen. Z1 has no accessory. The hat and the glasses are spoken by Sproto and drawn here as objects on a hook and a plinth.
- The Executive's last hit in code is slow motion, the tie leaves, and Sproto poses (`src/bosses/the_executive/the_executive.ts`). CS-22 shows the tie and the open case. It does not show the pose.
- Secret lines fire only for Retro Rush Hills Act 2 at `[8284, 0]` and Wizard Academy Act 2 at `[14156, -512]` (`secretLines`). The academy Act 1 wall at `[31900, 0]` stays silent. No still for it.
- Sprotel is not in this executable. He is not drawn. The hub ring is not drawn. CS-25 stops at Nobu on the far side of a thin seam.
- "High Sproto" is a saga reading. The sprite and the credits say Sproto. CS-01 uses that name and that sheet.

## Theme coverage

A loop is a lap of hills, a tally, a ticket, a floor that comes back. Waking is the first run feeling smaller and faster, and a wall that was hiding a seam. The Voice is a horn or a ripple. A knowledge object is a shard, a blank page, or the warm knot of the Core. The local exit is a seam into the next layer, not the real world. The Printer is the neon hills printed again. A hollow echo is an empty capsule, a machine with nothing inside. The creator is not in this set.

| Id | Lead | Waking | Loop | Voice | Knowledge | Wall / exit | Printer, Hatchery, or hollow echo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | Sproto | smaller, faster | the start is already a run | a horn, no mouth | eight sparks | the ring breaks over the hills | |
| CS-02 | the sparks | the hills remember a door | | | eight lights, no one under them | | |
| CS-03 | the wall | a pocket the map hid | | | a seam, not a prize | the wall | |
| CS-04 | the walker pill | | the loop is staffed | | | | a machine, not a mind |
| CS-05 | the Rug Pull | | comfort, stay still | | | the trail stops on a carpet | |
| CS-06 | the Rug Pull | | the lie frays | | a closed book, far | | |
| CS-07 | the shelves | | approved rooms that move | | a hat on a hook, unworn | | |
| CS-08 | the blank page | | | | a name was torn out | a page behind the shelf | the hole stays empty |
| CS-09 | the broom | | the hall herds you | | | | the broom is equipment |
| CS-10 | Library Demon | | the catalogue is the cage | | a plain book | | |
| CS-11 | Library Demon | | chapters come loose | | a blank ribbon | the footnotes point at a house | |
| CS-12 | the sunglasses | | a house that watches | | glasses on a plinth, unworn | money is not a door | |
| CS-13 | the beams | | the exit runs left | | | the bunker | |
| CS-14 | Broccoli Head | | the chase as a chart | | | | |
| CS-15 | Broccoli Head | | he leaves, the chart stays | | | | |
| CS-16 | the doubled ridge | | the first hills, printed again | | | a floor that vanishes | the Printer as geography |
| CS-17 | the Core | speed is a tool | | | a warm knot of this world's code | | |
| CS-18 | the shard | the first piece of a door | | | a gem with a grin, no digits | | |
| CS-19 | the gap | | seven lights, one missing | the sky paces | | | |
| CS-20 | the ring | the door, felt | eight shards lock | | the ring | | |
| CS-21 | the Executive | | the zone, reclassified | | | step out of the speed | |
| CS-22 | the Executive | | upstairs is an office | | blank paper in a case | | he carries the case; he is not a press |
| CS-23 | the capsule | | | | | | two empty halves, no mind |
| CS-24 | the seam | | the door starts and holds | a ripple at the edge | | further, not out | |
| CS-25 | Nobu | he is already looking | | the ripple cannot cross | | a thin seam, empty near side | he is a machine; the seam is not |
| CS-26 | the scattered lights | | the count is short | | the door does not start | | |
| CS-27 | the held seam | | the roll, then the title | | | the seam stays behind the credits | |

Counts: Act 1, 4. Act 2, 11. Act 3, 8. Act 4, 4. 27 stills. 17 must, 9 should, 1 nice. All of them are new pictures. Several extend a card, a panel, or a tally. None replace a picture, because the game has no story pictures.

Player in frame: **CS-01 only.**

## Leads

One lead each, except pairs tied to one fight: the Rug Pull before and after he frays (CS-05, CS-06), Library Demon before and after the book comes unbound (CS-10, CS-11), Broccoli Head before and after he leaves (CS-14, CS-15), the Executive before and after the case opens (CS-21, CS-22), and the seam before the credits and behind them (CS-24, CS-27). Sproto leads only CS-01. Nobu leads only CS-25. The Voice is never a person and is never the lead. A horn or a ripple may sit in CS-01 and CS-24 as weather.

The walker leads only CS-04. The popped capsule leads only CS-23. They are the same machine family, two different objects, not one portrait repeated.
