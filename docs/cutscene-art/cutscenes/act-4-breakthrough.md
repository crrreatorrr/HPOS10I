# Act 4 — Breakthrough

In this game, breakthrough is a seam that starts and does not finish. The real door, and whoever holds it, belong to a later game. These stills stop at an unfinished slit, a mechanical hound on the far side, a short count, and the credits. Sproto is in none of them.

The portal card is one cue with three speakers. CS-24 is the first look (the seam and the ripple). CS-25 is the second look (Nobu). They are two stills on one card, not two versions of one still.

---

## CS-24 — Not All the Way

**Act 4. Must. Extends EX-10.**

**Player in frame: no.**

**Lead: the seam.**

**Story beat.** With all eight shards, after the Executive, a seam starts over the neon hills and holds. It is a way into the next layer, not the real world. The Voice, unnamed, says he should not be awake. Plan: `NEW-PORTAL-TEASE`, `NEW-VOICE-THRESHOLD`. The draft's dark shape behind the slit is not drawn. A shape there would read as a person. The slit is empty dark on the far side of a thin daylight edge.

**Where it is implemented.**

- Point: story card, kind `portal`, after the Executive in Zone 4.
- Trigger: `endingPrelude` in `src/story/present.ts` runs only when `SceneRouter.zoneId` is `z4_neon_rush_remix` and `stage` is `acts.length + 1` (the boss). It calls `StoryFlags.markExecutive()`. If `GameState.emeraldCount() >= Emeralds.total()` it sets the cue to `portal`. Otherwise `incomplete` (CS-26).
- Call chain: boss tally continue → `SceneRouter.nextStage` → no next released zone → `playEndingPrelude` → scene `story`.
- `StoryScreen.ready` calls `StoryFlags.markRing()` for a portal cue and plays the title music. Duration `PORTAL_SECONDS` is 3.2 s for the whole beat, which contains three lines. This still is the first half of that beat (about 1.6 s), then CS-25. Skip (jump, accept, pause, tap, after 0.35 s) leaves at once to the credits via `goEnding` and does not require the second still.
- `paintSky` draws eight gold pixels on an open arc at y=48. The still can replace that doodle for this card.
- The seam is upper centre, a thin vertical slit of `#fff6d6`, not wide enough to walk through, edges jagged like torn pixels. A horn with no grille sits on the left roof. A ripple `#fff6d6` has no source. The near roof is empty. Nobu is not in this frame. He is CS-25.
- Existing card. New picture.

**Image spec.** `cs-24-not-all-the-way.png`. Future path `assets/story/cutscenes/cs-24-not-all-the-way.png`. 1696×960, view 424×240.

**Motif.** A door that starts and stops. Daylight is a slit. The far side is dark and empty, not a room and not a face.

**Shot.** Neon hills `#1d1834`, the thin ring of CS-20 now pulled into the slit, eight tiny grins along the tear. Foreground roof empty, magenta lip.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: neon hills at night. A thin vertical slit of pale daylight #fff6d6 hangs in the sky and does not open into a room. The far side of the slit is empty dark, with no figure in it. Eight tiny green gems with simple grins sit along the tear. A horn on the left roof has no mouth. A pale ripple hangs nearby with no source. The foreground roof is empty, magenta lip #ff38c7. Motif: the seam starts, and it holds. It is not a way out.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-25 puts Nobu on the far side of this same slit. Do not draw him here. CS-27 is this slit held behind the credits.

---

## CS-25 — Already Looking

**Act 4. Must. Extends EX-10.**

**Player in frame: no.**

**Lead: Nobu.**

**Story beat.** Nobu is already on the far side, looking for the next place. A dog's bark in the script is his. He is a mechanical pet, not a sproto, and not a second animal. Plan: the portal beat's Nobu line. The near side of the seam stays empty so the hero is not implied by a shadow on the roof.

**Where it is implemented.**

- Point: the same portal card, second half of the 3.2 s beat.
- Trigger: same as CS-24. This still shows when the card reaches Nobu's line. If the player skips during CS-24, this still does not play. Once per save, with the portal cue. `markRing` has already run.
- Hook: same `StoryScreen`. After the beat, `finish` calls `SceneRouter.goEnding()`.
- Nobu stands small on the far side of the slit, cream `#eed7b3`, iron joints `#657991`, soft ears, no screen, no tag. The near roof is empty. The horn from CS-24 is out of frame or tiny. The ripple does not cross the slit.
- Existing card. New picture. Nobu has no mesh in the repo. This is the only lead portrait of the pet.

**Image spec.** `cs-25-already-looking.png`. Future path `assets/story/cutscenes/cs-25-already-looking.png`. 1696×960, view 424×240.

**Motif.** A mechanical hound beyond a slit of daylight, already ahead. The near side is bare neon roof.

**Shot.** The slit is left of centre, narrow. Nobu is right of it, small, in a paler air that is still digital, not a photograph of a beach. No salt, no club, no bar. Those are the hub, and they are not this game.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the same neon roof and the same thin daylight slit. On the far side of the slit, a small mechanical hound stands looking ahead: cream body #eed7b3, tan #c8a88e, iron joints #657991, soft ears, no screen, no collar tag. The near roof is empty. The far air is a paler pixel sky, still a digital place, not a real shoreline. Motif: the hound is already looking. The near side has nobody on it.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** He stood ahead of Sproto in CS-01. He does not appear again. Do not draw a second dog.

---

## CS-26 — The Sky Knows

**Act 4. Must. Extends EX-11.**

**Player in frame: no.**

**Lead: the scattered lights.**

**Story beat.** The Executive is down and the count is short. The door does not even start. Plan: `NEW-INCOMPLETE-RING`. The live line is one sentence from Sproto. He is not drawn. The lights stay apart and dull.

**Where it is implemented.**

- Point: story card, kind `incomplete`, same gate as CS-24 but `emeraldCount() < Emeralds.total()`.
- Trigger: `endingPrelude` sets `{ kind: 'incomplete' }`. `StoryScreen` uses dim 0.62, `INCOMPLETE_SECONDS` 1.8, and `paintSky` draws five dull pixels `(0.35, 0.4, 0.55)` `#59668c`, not a ring.
- After: `goEnding`, the credits. The zone select, on a later visit, appends the door label via `countLine` when `executiveDown` is true and the count is short. That label is UI. This still is the card before the roll.
- Five dull sparks, separate, over neon. No slit. No hound. No horn. The roof is empty.
- Existing card. New picture. Once per arrival at this ending. Replaying the Executive with the count still short shows the card again, because the cue is computed, not flagged. The still follows the card.

**Image spec.** `cs-26-the-sky-knows.png`. Future path `assets/story/cutscenes/cs-26-the-sky-knows.png`. 1696×960, view 424×240.

**Motif.** Lights that will not gather. Dull blue-grey `#59668c`, not the green of a live shard. The sky is neon and unmoved.

**Shot.** Same rooftop as CS-24 without the slit. Five dim sparks far apart. Empty roof.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a neon rooftop at night. Five dull blue-grey sparks #59668c hang far apart in the sky. They do not form a ring and they do not open a slit. No horn, no hound, no gems with grins. The foreground roof is empty, magenta lip. Motif: the count is short, and the sky knows. The door does not start.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** If the player later collects the missing shards, the ring still is CS-20 on that tally, and a later Executive clear can show CS-24. This picture stays the shortfall.

---

## CS-27 — Behind the Roll

**Act 4. Should. Extends EX-12.**

**Player in frame: no.**

**Lead: the held seam.**

**Story beat.** The credits roll, then the title returns. The roll is type. This picture is the slit from CS-24, held and unfinished, behind that type. After the shortfall card, the roll keeps the CS-26 picture instead. There is no second design.

**Where it is implemented.**

- Point: scene `ending`, `EndingScreen` in `src/ui/ending/ending.ts`.
- Trigger: `goEnding` after the portal card or the incomplete card. Also if a story install were off, the Executive tally would reach the ending directly. With story on, the card always comes first.
- Hook: the roll already uses `MenuBackdrop` (the Zone 4 hills) at dim 0.45. This still replaces that backdrop for the roll: neon hills and the held seam after CS-24, or the dull sparks after CS-26. The credit strings stay in code and are not painted. Scroll `SCROLL_SPEED` 24 px/s. Skip with jump, accept, or pause after `INPUT_GRACE` 0.5 s (1 s without a press when the player was still tapping, `PressGate`) jumps to the end of the roll. Hold `HOLD_SECONDS` 4, then the title.
- The centre column stays empty so the credit lines, which are centred, cross sky. The seam or the sparks sit in the upper right. No names in the art. The starring credit remains type.
- Existing roll. New backdrop. Replays whenever the ending plays.

**Image spec.** `cs-27-behind-the-roll.png`. Future path `assets/story/cutscenes/cs-27-behind-the-roll.png`. 1696×960, view 424×240. One file: the held slit. After CS-26, reuse that still as the roll's backdrop. Do not generate a second plate.

**Motif.** A seam that survives the credits and does not become a door. The loop of the title is what comes next. The picture does not show the title.

**Shot.** Neon hills, the thin slit from CS-24, smaller, still unfinished, no hound, no horn, empty roof. Quiet.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: neon hills at night, quiet, no characters. A thin slit of daylight #fff6d6 remains in the upper right, unfinished, with empty dark behind it and no figure in the dark. The centre of the sky is clear. The foreground roof is empty. Motif: the seam is still there while the credits pass, and it has not become a door.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** This is the last picture in the set. The title that follows is the Ticket Press, and it stays UI.
