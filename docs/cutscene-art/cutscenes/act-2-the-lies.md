# Act 2 — The lies

The hills were comfortable. The academy approves every page. The mansion has money and cameras. None of that is the door. These stills are the cages. Sproto is in none of them. The lines he speaks on the hat and the glasses stay in type. The pictures show the hat and the glasses with nobody under them.

Shared presentation, unless a still says otherwise: one full-screen picture at 1696×960, shown on the 424×240 view. Subject in the left or right third. Centre column clear for type. Bottom 16 px clear.

---

## CS-05 — Hop On

**Act 2. Must. Extends EX-06.**

**Player in frame: no.**

**Lead: the Rug Pull.**

**Story beat.** A magic carpet with stitched eyes offers a place to stop. Plan: `boss:rug_pull` intro; story draft Story Pack 1. The ride is empty. Comfort is the leash.

**Where it is implemented.**

- Point: boss arena `boss:rug_pull`, the moment the camera locks, before the first attack.
- Trigger: `Arena.engage` (`src/bosses/arena.ts`) when the runner crosses `ENTER_DEPTH`. It closes the entry gate, `GameCamera.lockTo` over 0.6 s, calls `boss.engage()`, then `onBossIntro(SceneRouter.currentId)`.
- Hook: `onBossIntro` → `bossIntro('rug_pull')` → `StoryOverlay.show(lines, 2.1)`. Two lines, the cheery offer and the claim that the door is a rumour. The overlay does not pause today. This still holds the view for those 2.1 s, then the fight starts and the lines are already spent. One showing.
- Before: the calm corridor and checkpoint at the end of Retro Rush Hills Act 2. After: the fight. Eight hits, no emerald.
- Presentation: one full-screen still. Skip with jump or accept after 0.2 s. The arena can replay, and `bossIntro` shows the lines again. The still follows that: it can replay with the intro. It is not a save flag.
- Later text is the top panel at y=46. The carpet sits right of centre, low, so the panel misses the stitched eyes. The left foreground is empty floor.
- Existing hook. New picture. The fight already draws the carpet from `bosses_sheet.png` and the code colours in `src/bosses/rug_pull/rug_pull.ts`.

**Image spec.** `cs-05-hop-on.png`. Future path `assets/story/cutscenes/cs-05-hop-on.png`. 1696×960, view 424×240.

**Motif.** A crimson carpet hovering over an empty patch of hill floor, gold border, angry stitched eyes, a mint patch glowing, fringe down. No rider.

**Shot.** Rug `#b02a42`, border `#f0be46`, pattern `#462882`, fringe `#fae296`, patch `#78e6be`, stitch `#ffe6ac`. Hills arena dirt. The near floor is bare. No hand on the fringe.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a boss arena of sunny hills. A magic carpet hovers right of centre, crimson #b02a42, gold border #f0be46, purple pattern #462882, cream fringe #fae296, a glowing mint patch #78e6be, angry eyes stitched in cream #ffe6ac. The near floor is empty dirt. No rider. Motif: a soft place to stop, and nobody has taken it.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-06 is this carpet coming apart. Do not fray it here.

---

## CS-06 — Unravelled

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the Rug Pull.**

**Story beat.** The carpet comes apart and the lie points at a library. Plan: `boss:rug_pull` defeat pool. He does not name a maker. "He" in one live line is a hole. The picture does not fill it. A closed book sits far away, plain cover, no title.

**Where it is implemented.**

- Point: same arena, the last hit, before the explosions finish.
- Trigger: `this.boss.defeated` in `Arena.ready` calls `onBossDefeat`. `bossDefeat('rug_pull')` picks one line from the pool and remembers the index in `defeat.rug_pull` so the next clear skips it.
- Hook: `StoryOverlay.show` for 2.2 s. The still holds that window, then the explosion and the tally (`BOSS DEFEATED!`, no emerald).
- Before: the dizzy carpet on the floor. After: the gate and the tally, then Wizard Academy in a linear run.
- Presentation: one still. Skippable. Replays with the fight, a different line, the same picture. One picture, no variants.
- The fraying carpet is right of centre. The closed book is small, upper left. Near floor empty. Top band clear for the line.
- Existing hook.

**Image spec.** `cs-06-unravelled.png`. Future path `assets/story/cutscenes/cs-06-unravelled.png`. 1696×960, view 424×240.

**Motif.** Threads pulling out of the crimson carpet. The stitched eyes are loose. A plain closed book in the distance, no letters on the cover.

**Shot.** Same arena, carpet collapsed and fraying, mint patch dim. Book cover `#3a1e4a`, small. No reader.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the same hill arena. The crimson carpet has collapsed and is unravelling, threads loose, stitched eyes slack, mint patch dim. Far upper left, a small plain closed book, dark cover #3a1e4a, no title. The near floor is empty. Motif: the comfortable lie comes apart, and it points at a book.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The book opens as Library Demon in CS-10. Do not draw the demon here.

---

## CS-07 — Approved

**Act 2. Should. Extends EX-04 and EX-05.**

**Player in frame: no.**

**Lead: the shelves.**

**Story beat.** The books were approved. The door was not. The wizard hat is a costume the school hangs up. Plan: `NEW-TITLE-Z2`, `NEW-HAT-BARK`. Sproto's hat line ships. His body does not.

**Where it is implemented.**

- Point: story card, kind `card`, zone `z2_wizard_academy`, stage 1.
- Trigger: `cardLines` pushes the zone name and the subtitle, and, when `zone.accessory === 'wizard_hat'` and `StoryFlags.hatSeen` is false, the hat line. `StoryScreen.markWear` sets `hat` if that line is in the card.
- Hook: `StoryScreen`. Music `z2`.
- Before: the zone select, or the Rug Pull tally in a linear run. After: `level:z2_wizard_academy/act1`, and the hat overlay appears on the hero in play. The still does not show that overlay on a person.
- Presentation: one still, 1.5 s, skippable. Replays with the card. The hat line itself is once.
- Text from y=78. Shelves fill the right. The hat hangs on the left, empty underneath. Centre is candle-lit air.
- Existing card.

**Image spec.** `cs-07-approved.png`. Future path `assets/story/cutscenes/cs-07-approved.png`. 1696×960, view 424×240.

**Motif.** Moving bookshelves in a candle-lit hall. A purple wizard hat `#825da0` with a gold star `#f6cd8a` hangs on a hook. The space under the brim is empty.

**Shot.** Academy sky `#242542` into `#736487`. Stone, candles `#f2cc66`. One spellbook pill, small, far, purple and cream, riding a flapping book. It is not the lead. No one under the hat.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a candle-lit magic-school hall, night sky #242542 into #736487. Tall bookshelves, some shifted, books with blank spines. A purple wizard hat #825da0 with one gold star #f6cd8a hangs on a hook at the left. The space under the brim is empty. Far down the hall, one small purple-and-cream capsule rides a flapping book. No person. Motif: the shelves were approved. The hat is a costume waiting on a hook.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The torn page is CS-08. Do not show a ripped sheet in this hall.

---

## CS-08 — On Purpose

**Act 2. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the blank page.**

**Story beat.** Someone ripped a page out. The hole is the clue. Plan: `SECRET-z2a2-wall`, `NEW-SECRET-BLANK-PAGE`. Do not write a name into the tear.

**Where it is implemented.**

- Point: Wizard Academy Act 2, the breakable wall in the hall maze.
- Trigger: `onSecretWall` when zone is `z2_wizard_academy`, act is 2, and `wallZ2` is false. Wall node `BreakableWall1` at `[14156, -512]` in `src/levels/data/z2_wizard_academy/act2.json`. The Act 1 wall at `[31900, 0]` returns no lines and gets no still.
- Hook: `StoryOverlay.show` for 2.4 s, one line. The still holds that window.
- Before: the maze. After: the pocket, then the broom chase is elsewhere in the act.
- Once, with `wallZ2`. Skip as the overlay.
- The page is the centre-left subject, below the top panel. Near floor empty.
- Existing hook.

**Image spec.** `cs-08-on-purpose.png`. Future path `assets/story/cutscenes/cs-08-on-purpose.png`. 1696×960, view 424×240.

**Motif.** A cream page `#f0e6c8` torn from a plain book, the tear ragged, the sheet blank. Stone dust. No handwriting, no seal.

**Shot.** Academy dark, one shelf cracked open, the page hanging in the gap, blank. Candle light. No reader.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a dark academy shelf, cracked open. A cream page #f0e6c8 hangs in the gap, torn along one edge, completely blank. Candle light #f2cc66. Stone dust. The foreground floor is empty. No reader, no writing, no seal. Motif: a page was ripped out on purpose, and the hole is the clue.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** Library Demon speaks this hole in CS-11, as a blank ribbon. Do not draw him here.

---

## CS-09 — Swept

**Act 2. Should. New picture beside the broom chase.**

**Player in frame: no.**

**Lead: the broom.**

**Story beat.** The hall herds the runner. An enchanted broom sweeps the left edge of a moving window. Plan: quest-map Wizard Academy Act 2, the broom autoscroll. No speaker. The broom is equipment.

**Where it is implemented.**

- Point: Wizard Academy Act 2, the broom autoscroll, the frame the camera starts to push.
- Trigger: a new once-flag the first time that chase trigger fires. No line in `lines.ts`. The still interrupts once, skippable, then the chase continues. The checkpoint before the chase is unchanged.
- Hook: new. The level already has the broom as a visual. This plate is the one look at it with the near floor empty.
- Presentation: one still, about 1.4 s, skip with jump. Once per save.
- No caption. The broom is left of centre. The right side of the hall is empty stone.
- New picture.

**Image spec.** `cs-09-swept.png`. Future path `assets/story/cutscenes/cs-09-swept.png`. 1696×960, view 424×240.

**Motif.** A wooden broom, bristles glowing candle-gold, sweeping an empty corridor from the left. No rider. No hands.

**Shot.** Tall hall, stairs in the distance, broom large in the left third, motion lines as pixels, not blur. Floor empty.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a tall academy corridor. An enchanted broom sweeps in from the left, wooden handle, bristles lit candle-gold #f2cc66, no rider and no hands. The right side of the floor is empty stone. Stairs recede. Motif: the building sweeps the hall whether anyone is in it or not.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** Library Demon is the next room's speaker, not this broom.

---

## CS-10 — Shhh

**Act 2. Must. Extends EX-06.**

**Player in frame: no.**

**Lead: Library Demon.**

**Story beat.** Smoke and ink rise from a Bureau-approved book. The catalogue has no door in it. Plan: `boss:library_demon` intro. The cover is plain. No crest, no symbol.

**Where it is implemented.**

- Point: `boss:library_demon`, camera lock.
- Trigger: `Arena.engage` → `onBossIntro`. Lines from `INTRO.library_demon`.
- Hook: overlay 2.1 s. The still holds that window, then the fight. Replays with the intro.
- Before: the Act 2 checkpoint outside the arena. After: the fight. Weak point is the horned head. No emerald.
- The demon and the book are right of centre, below the panel. Near floor empty.
- Existing hook. Colours in `src/bosses/library_demon/library_demon.ts`.

**Image spec.** `cs-10-shhh.png`. Future path `assets/story/cutscenes/cs-10-shhh.png`. 1696×960, view 424×240.

**Motif.** A horned shape of smoke `#36284e` rising from an open plain book. Bone horns `#e2d6be`. Green eyes `#b4ff78`. Pages `#f0e6c8` with nothing on them.

**Shot.** Library arena, candles, the book floating, smoke torso, no one else. Ink `#1a1430` dripping, not writing.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a library arena at night. An open book with a plain dark cover #3a1e4a and blank cream pages #f0e6c8 floats right of centre. Smoke #36284e and #604a82 rises from it into a horned shape, bone horns #e2d6be, two green eyes #b4ff78. Ink drips #1a1430 and forms no letters. The near floor is empty. Motif: every page here was approved, and none of them is a door.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-11 is this demon sunk and unbound. Do not collapse him here.

---

## CS-11 — Every Book

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: Library Demon.**

**Story beat.** The chapters come unbound. A blank ribbon points toward a white mansion. A name was torn out of every book. The ribbon stays blank. Plan: defeat pool. Do not draw the boy with the broccoli hair. He has his own stills.

**Where it is implemented.**

- Point: same arena, last hit.
- Trigger: `onBossDefeat('boss:library_demon')`, one line from the pool, index stored in `defeat.library_demon`.
- Hook: overlay 2.2 s, then explosions and the tally. No emerald. Linear run continues to Capital Mansion.
- The sunk demon is right of centre. The blank ribbon trails left toward a small white mansion in the far dusk. Near floor empty.
- Existing hook. One picture for every defeat line.

**Image spec.** `cs-11-every-book.png`. Future path `assets/story/cutscenes/cs-11-every-book.png`. 1696×960, view 424×240.

**Motif.** Loose blank pages, a demon of smoke slumped into the book, a blank ribbon aimed at a distant white mansion. The ribbon has no letters.

**Shot.** Smoke low, horns dim, pages scattered and blank. Mansion `#f2f2e6` tiny on the horizon `#cd9a84`. No figure on the lawn.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the library arena after the fight. The horned smoke has sunk into the book. Blank cream pages lie loose. A blank ribbon trails toward a tiny white mansion on a dusk horizon #cd9a84. No writing on the ribbon or the pages. The near floor is empty. Motif: a name was torn out, and the picture does not put it back.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** Broccoli Head is CS-14, in the mansion, not in this ribbon.

---

## CS-12 — Not the Way Out

**Act 2. Should. Extends EX-04 and EX-05.**

**Player in frame: no.**

**Lead: the sunglasses.**

**Story beat.** Lots of money. None of it is the way out. The sunglasses are the costume of a watched house. Plan: `NEW-TITLE-Z3`, `NEW-GLASSES-BARK`. The glasses sit on a plinth. Nobody wears them.

**Where it is implemented.**

- Point: story card, zone `z3_capital_mansion`, stage 1.
- Trigger: `cardLines` adds the glasses line when `accessory === 'sunglasses'` and `glasses` is false. `markWear` sets the flag.
- Hook: `StoryScreen`, music `z3`, 1.5 s, skippable. Replays with the card. The glasses line is once.
- Before: zone select or the library tally. After: `level:z3_capital_mansion/act1`.
- Sunglasses on the left plinth, below the type. A white mansion fills the right. One camera pill is small on a roof, not the lead. Centre is dusk sky.
- Existing card.

**Image spec.** `cs-12-not-the-way-out.png`. Future path `assets/story/cutscenes/cs-12-not-the-way-out.png`. 1696×960, view 424×240.

**Motif.** Black sunglasses `#253241` on a white plinth, lenses `#abc0ce`, nobody behind them. Lawn, money as marble and gold trim with no seals and no crests. A small navy camera capsule on a roof.

**Shot.** Dusk `#614867` into `#cd9a84`. Lawn `#5cd048`. The near path is empty gravel.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a grand white mansion at dusk, sky #614867 into #cd9a84, green lawn. A pair of dark sunglasses #253241 with pale lenses #abc0ce rests on a white plinth at the left. No one stands behind them. A small navy-and-white camera capsule watches from a roof, far. No crests, no flags, no portraits. The near gravel is empty. Motif: the house is wealthy and watched, and the glasses are a costume on a stand.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The bunker under this house is CS-13. Broccoli Head is CS-14. Do not put him on the lawn.

---

## CS-13 — Backwards

**Act 2. Should. New picture at the leftward exit.**

**Player in frame: no.**

**Lead: the beams.**

**Story beat.** The way out of the mansion runs left, against the usual direction. Plan: quest-map Capital Mansion Act 2, `LeftwardBunkerExit`. No new line.

**Where it is implemented.**

- Point: Capital Mansion Act 2, the designed leftward exit in the bunker.
- Trigger: a new once-flag the first time the camera reaches that exit corridor. No sentence. The goal sign of the act is unchanged and still awards the emerald on the tally.
- Hook: new plate, about 1.4 s, skippable, once. Then the run continues.
- Beams cross an empty corridor that runs to the left. The right foreground is bare.
- New picture.

**Image spec.** `cs-13-backwards.png`. Future path `assets/story/cutscenes/cs-13-backwards.png`. 1696×960, view 424×240.

**Motif.** Timed red security beams across a concrete bunker. The open way is to the left. No guard with a face. A navy security capsule may stand far, small, not the lead.

**Shot.** Underground, beams `#ff3d33` at low opacity as light, not as UI. Blank metal door. Empty floor.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: an underground bunker corridor. Red security beams cross the hall. The open passage runs to the left. A blank metal door. The near floor is empty concrete. No guard with a face. Motif: the way out runs against the usual direction.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** This is not the neon reverse-run. That geography is CS-16.

---

## CS-14 — On the Chart

**Act 2. Must. Extends EX-06.**

**Player in frame: no.**

**Lead: Broccoli Head.**

**Story beat.** A cartoon teen with broccoli-floret hair treats the arena like a chart. He is a rugger passing through. Plan: `boss:broccoli_head` intro. His fall is in another game. This picture is the brag, with an empty floor where an opponent would stand.

**Where it is implemented.**

- Point: `boss:broccoli_head`, camera lock.
- Trigger: `Arena.engage` → `onBossIntro`. Two lines in `INTRO.broccoli_head`. The first names a rate. [EXISTING_CUTSCENES.md](../EXISTING_CUTSCENES.md) proposes a rate-free replacement. The still does not depend on which sentence ships. It shows no numbers.
- Hook: overlay 2.1 s. The still holds that window. Replays with the intro.
- Before: the Act 2 checkpoint. After: the fight. Weak point is the hair, only during the hair-fix pause.
- He and the hoverboard are right of centre. A faint grid of light on the floor suggests a chart and contains no digits and no axes labels. Near floor empty.
- Existing hook. Colours in `src/bosses/broccoli_head/broccoli_head.ts`.

**Image spec.** `cs-14-on-the-chart.png`. Future path `assets/story/cutscenes/cs-14-on-the-chart.png`. 1696×960, view 424×240.

**Motif.** Floret hair `#46aa46`, orange hoodie `#f08232`, cyan board `#28c8d2` with a pale glow `#a0fff0`. Cans are not in this still. Those are the fight.

**Shot.** Mansion arena, chandelier far, he hovers, grinning, mouth closed enough that no words form. Empty floor left.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a mansion arena. A cartoon teen hovers right of centre on a cyan hoverboard #28c8d2, huge green broccoli-floret hair #46aa46, orange hoodie #f08232, blue jeans #3c508c, skin #ecc4a0. A faint unmarked grid of light lies on the floor, with no digits and no labels. The near floor is empty. No cans, no opponent. Motif: he treats the room like a chart, and the chart has no one else on it.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-15 is him leaving. He is not defeated into a pile.

---

## CS-15 — Where He Leaves

**Act 2. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: Broccoli Head.**

**Story beat.** He does not fall here. The live exit bark says this is not where he falls. Plan: the draft asked for silence. The build added one exit line. The still follows the build. He rides off. A puff of green floret-shaped dust stays. No body on the floor.

**Where it is implemented.**

- Point: same arena, last hit.
- Trigger: `onBossDefeat('boss:broccoli_head')`. The pool is one line, so the index does not rotate. Overlay 2.2 s, then explosions and `BOSS DEFEATED!`. No emerald. Linear run goes to Neon Rush Remix.
- The board is already at the right edge, small, leaving. The dust is centre-left. Near floor empty. Do not draw a corpse, a crack in the board, or a fallen teen.
- Existing hook.

**Image spec.** `cs-15-where-he-leaves.png`. Future path `assets/story/cutscenes/cs-15-where-he-leaves.png`. 1696×960, view 424×240.

**Motif.** A cyan board exiting the right edge, a cloud of green floret dust where he combed his hair, the chart-light on the floor still unmarked and still empty.

**Shot.** Mansion arena, chandelier dim, dust `#96dc6e`, board glow leaving. No second character.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the mansion arena as a cartoon teen on a cyan hoverboard leaves at the right edge, seen from the side, broccoli-floret hair still on his head. A puff of green floret-shaped dust hangs where he was. The floor's faint grid has no digits. The near floor is empty. He is leaving, not fallen. Motif: this is not where he falls.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** He does not return in this set. The neon hills are next, and they do not include him.
