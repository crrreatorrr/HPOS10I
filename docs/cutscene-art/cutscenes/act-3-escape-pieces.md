# Act 3 — Pieces of the escape

This is the saga act the game belongs to. The hills come back printed in neon. The shards are pieces of a door. The Executive carries a case and does not run a press. Sproto is in none of these stills. When a bark is his, the picture is the object he is talking about.

Shared presentation, unless a still says otherwise: one full-screen picture, 1696×960, view 424×240. Subject left or right. Centre clear. Bottom 16 px clear.

---

## CS-16 — Printed Again

**Act 3. Must. Extends EX-04.**

**Player in frame: no.**

**Lead: the doubled ridge.**

**Story beat.** Same hills, darker sky. The last lights are here. The world can reprint itself. Plan: `NEW-TITLE-Z4`; quest-map Neon Rush Remix. The Printer is geography. There is no operator and no machine with a face.

**Where it is implemented.**

- Point: story card, zone `z4_neon_rush_remix`, stage 1.
- Trigger: `cardLines` returns the zone name and the subtitle. No accessory on this zone.
- Hook: `StoryScreen`, music `z4`, 1.5 s, skippable. Replays with the card.
- Before: zone select or the Broccoli Head tally. After: `level:z4_neon_rush_remix/act1`, built in `src/levels/z4/act1.ts`.
- The doubled ridge is the right half: one hill in grass colours, the same hill again in neon, slightly offset, like a bad print. The near platform is empty and its edge glows, then stops, a vanishing floor. Centre is night sky.
- Existing card.

**Image spec.** `cs-16-printed-again.png`. Future path `assets/story/cutscenes/cs-16-printed-again.png`. 1696×960, view 424×240.

**Motif.** A ridge printed twice. Night `#1d1834`. Magenta lip `#ff38c7`. Cyan side `#2eebff`. No signage.

**Shot.** The sunny hill is a ghost of itself behind the neon one. A platform in the foreground fades to nothing. No runner on it.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the first zone's hills printed again at night. Sky #1d1834. One ridge is a faint memory of green. The same ridge sits in front of it, dark, with a magenta lip #ff38c7 and a cyan edge #2eebff. A foreground platform glows and then simply stops, a floor that is vanishing. No signs. The near edge is empty. Motif: the hills were printed again. There is no one at a press.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** Seven sparks over this sky are CS-19. The closed ring is CS-20. Do not draw either here.

---

## CS-17 — Warm Knot

**Act 3. Should. New picture beside the first tally.**

**Player in frame: no.**

**Lead: the Core.**

**Story beat.** The HPOS10I Core is a warm, dense knot of this world's code. Knowledge: speed is a tool, not only a sport. Plan: `HUB-SESSION`. The grant is server-side on Retro Rush Hills Act 1 and must not change. This still is flavour. It does not show a hand taking the knot.

**Where it is implemented.**

- Point: after the first-win tally of `level:z1_retro_rush_hills/act1`, before Act 2 loads.
- Trigger: `GameState.emeraldJustWon` for that zone and act, and a new once-flag. The grant itself is `hpos10i.level_complete` in `src/hub/hub_client.ts`. Do not add a second grant. The still is local and silent.
- Hook: new. `SceneRouter.nextStage` currently loads Act 2 with no card (`cardLines` is null for Z1 Act 2). A plate here would sit in that gap, once, then `nextStage` continues.
- Presentation: one still, about 1.4 s, skippable. Once per save. No sentence. If a line is added later, it is not in this build.
- The knot sits on the grass, left of centre. The right is open hill. No gem in this frame. The shard is CS-18, and it plays on the tally before this plate.
- New picture.

**Image spec.** `cs-17-warm-knot.png`. Future path `assets/story/cutscenes/cs-17-warm-knot.png`. 1696×960, view 424×240.

**Motif.** A small dense knot of warm gold light `#ffdb57` and deep blue `#244b8a`, like a tangle of thread, sitting on the grass. It is not a gem, not a ticket, and not a medal.

**Shot.** Sunny hills, the knot no bigger than a fist at game size, soft pixel glow, no characters, no pedestal text.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: sunny hills, empty grass #84b859. A small knot of warm gold #ffdb57 and deep blue #244b8a sits on the ground, dense, like tangled thread, glowing softly. It is not a gem and not a coin. No pedestal, no hands, no person. Motif: a warm knot of this world's code, left where the first run ended.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The emerald shard is a green gem with a grin. Do not use that shape here.

---

## CS-18 — First Shard

**Act 3. Should. Extends EX-09.**

**Player in frame: no.**

**Lead: the shard.**

**Story beat.** The first emerald is a piece of a door, and the hills made it look easy. Plan: `level:z1_retro_rush_hills/act1`, `NEW-EMERALD-BARKS`, the specific line for count 1. The tally still shows the real icon, which carries a mark. This picture does not copy that mark.

**Where it is implemented.**

- Point: the act-clear tally of Retro Rush Hills Act 1, the first time it is won.
- Trigger: `ScoreTally` reads `emeraldBark` (`src/ui/tally/score_tally.ts`). `GameState.emeraldJustWon` is set in `completeLevel`. For this zone and act, when the count is 1, the bark is the specific first-shard line. The emerald spins in the centre. The bark draws at y=227 in gold.
- Hook: show the still for one beat (1.4 s) as the tally opens, then the existing tally, icon included. Skip with the tally's continue. Once, on `emeraldJustWon`. A replay uses the quiet icon and no bark and no still.
- The gem is left of centre, in the grass, so the tally's icon can occupy the middle afterwards. No hand.
- Existing tally. New picture in front of it.

**Image spec.** `cs-18-first-shard.png`. Future path `assets/story/cutscenes/cs-18-first-shard.png`. 1696×960, view 424×240.

**Motif.** A faceted green gem with a simple cartoon grin, sitting in sunny grass. No digits, no portrait mark, no setting that could be read as a letter.

**Shot.** Hills, blank goal post far right, the gem small and bright, grin, no eyes that copy the hero. Empty grass in front.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: sunny hills. A small faceted green gem with a simple grin rests in the grass on the left. No digits, no letters, no portrait mark. A blank wooden post stands far right. The foreground grass is empty. Motif: the first piece of a door, left in the easy hills.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** Middle barks (counts two through six) get no extra plate. CS-19 is seven. CS-20 is eight.

---

## CS-19 — The Sky Pacing

**Act 3. Should. Extends EX-09.**

**Player in frame: no.**

**Lead: the gap.**

**Story beat.** Seven shards are up. The sky is pacing. One place in the ring is dark. Plan: the specific line for Neon Rush Remix Act 1 when the count is 7. If the count is not 7, this still does not play. The pool bark and the short line for a late Act 2 stay on the tally with no new picture.

**Where it is implemented.**

- Point: tally of `level:z4_neon_rush_remix/act1`, first win, and `GameState.emeraldCount()` is 7.
- Trigger: `emeraldBark` returns the Act 1 specific line only when `specific.at === count`. That match is the trigger for this still. Other counts on this act use the pool and skip the still.
- Hook: one beat before the tally, as CS-18. Once for that win.
- Seven green grins in an arc. The eighth place is a dark gap. A pale ripple `#fff6d6` moves in the gap and has no source. No horn required. The near rooftop is empty.
- Existing tally.

**Image spec.** `cs-19-the-sky-pacing.png`. Future path `assets/story/cutscenes/cs-19-the-sky-pacing.png`. 1696×960, view 424×240.

**Motif.** An unfinished arc. The missing place is the subject. It is empty dark, not a silhouette.

**Shot.** Neon night `#1d1834`, magenta lips on a distant ridge, seven small green gems, one gap. No figure in the gap.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: neon night #1d1834 over a dark ridge with a magenta lip. Seven small green gems with simple grins hang in an arc. One place in the arc is a dark gap. A pale ripple #fff6d6 moves in the gap and has no source and no body. The foreground rooftop is empty. Nothing stands in the gap. Motif: the sky is pacing, and one light is still missing.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-20 fills the gap. Do not close it here.

---

## CS-20 — The Ring

**Act 3. Must. Extends EX-09.**

**Player in frame: no.**

**Lead: the ring.**

**Story beat.** Eight shards lock into a ring. On a straight run this is the Neon Rush Remix Act 2 tally, before the Executive. Plan: `NEW-EMERALD-8-RING`, `level:z4_neon_rush_remix/act2`. The live line is the ring line whenever the count first hits 8, whichever act did it. The picture is the ring over empty neon, not a person under it.

**Where it is implemented.**

- Point: the tally whose `emeraldBark` returns `ring: true`.
- Trigger: `emeraldJustWon` and `count >= Emeralds.total()` (8). `StoryFlags.markRing()` runs inside `emeraldBark` on that commit. The tally also calls `paintRing`: eight 3×3 gold pixels around the spinning icon.
- Hook: one beat before that tally. The still's ring is the picture. The tally's pixel ring can stay as UI after the still. Once, the first time the count completes. Later 8/8 screens do not replay the bark (`emeraldJustWon` is false on a replay).
- Eight green grins in a thin ring, upper right. Empty neon rooftop in the foreground. No one standing under the ring.
- Existing tally.

**Image spec.** `cs-20-the-ring.png`. Future path `assets/story/cutscenes/cs-20-the-ring.png`. 1696×960, view 424×240.

**Motif.** A thin ring of eight grinning green shards. It is a door-shaped absence, not a portal yet. The seam opening is CS-24, after the Executive.

**Shot.** Neon hills, the ring small against `#1d1834`, cyan edges on the roof, foreground empty.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: neon hills at night. Eight small green gems with simple grins lock into a thin ring in the upper right. No digits on the gems. The ring is not yet a doorway. A dark rooftop with a cyan edge fills the lower half and is empty. Motif: the pieces have found each other, and no one is standing under them.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-24 is this ring trying to open, and stopping. Do not open it here.

---

## CS-21 — Reclassified

**Act 3. Must. Extends EX-06.**

**Player in frame: no.**

**Lead: the Executive.**

**Story beat.** A tall man in a grey suit says the zone has been reclassified. He wants the speed to stop. He is the Board's courier. He is not the maker. Plan: `boss:the_executive` intro.

**Where it is implemented.**

- Point: `boss:the_executive`, camera lock, rooftop arena.
- Trigger: `Arena.engage` → `onBossIntro`. Two lines in `INTRO.the_executive`.
- Hook: overlay 2.1 s. The still holds that window, then the fight. Replays with the intro.
- Before: the calm corridor at the end of Neon Rush Remix Act 2. After: the fight. Weak point is the head, only while he checks a phone. Final boss of this build (`docs/LEVELS.md` and `zone_registry` list no fifth boss).
- He stands right of centre, briefcase closed, sunglasses on, phone dark. The left roof is empty. No chart arrows yet. Those are the fight.
- Existing hook. Colours in `src/bosses/the_executive/the_executive.ts`.

**Image spec.** `cs-21-reclassified.png`. Future path `assets/story/cutscenes/cs-21-reclassified.png`. 1696×960, view 424×240.

**Motif.** Grey suit `#808490`, white shirt `#f0f0ec`, red tie `#d62832`, brown case `#7a4e28`, dark shades `#14141c`, neat hair `#302828`, skin `#e2b896`. A neon rooftop. The sky still holds a thin ring, small, not the subject.

**Shot.** Night, magenta lip on the roof edge, he is tall and still. Empty roof in the foreground. No second person.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a neon rooftop at night, magenta lip #ff38c7 along the edge. A tall generic businessman stands right of centre in a grey suit #808490, white shirt, red tie #d62832, dark sunglasses #14141c, brown briefcase closed #7a4e28, neat dark hair, skin #e2b896. A thin ring of tiny green gems is far up in the sky and is not the subject. The foreground roof is empty. Motif: the zone has been reclassified, and the roof in front of him is bare.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-22 opens the case. The tie stays on here.

---

## CS-22 — The Case

**Act 3. Must. Extends EX-07.**

**Player in frame: no.**

**Lead: the Executive.**

**Story beat.** He carries the briefcase. He does not print the money. Upstairs does not accept sprotos, and upstairs is an office, not a face. Plan: defeat pool. The code's final hit includes a pose by Sproto. This still leaves that pose out. The tie flies. The case is open on blank paper.

**Where it is implemented.**

- Point: same arena, last hit, slow motion already in `the_executive.ts`.
- Trigger: `onBossDefeat('boss:the_executive')`, one line from the pool, index in `defeat.the_executive`. Overlay 2.2 s, then explosions and the tally. No emerald. `onLevelCleared` and `endingPrelude` both call `StoryFlags.markExecutive()` when this boss falls.
- After the tally, `SceneRouter.nextStage` finds no next zone and calls `playEndingPrelude`. That card is CS-24 or CS-26, not this picture.
- He is right of centre, tie off and in the air `#d62832`, case open, papers `#f6f6f0` blank. No press. No stack of bills with marks. Foreground roof empty.
- Existing hook.

**Image spec.** `cs-22-the-case.png`. Future path `assets/story/cutscenes/cs-22-the-case.png`. 1696×960, view 424×240.

**Motif.** An open case of blank paper. The man is the courier. The paper is not money and not a letter.

**Shot.** Neon roof, split platforms far, he staggers, tie separate, case open toward the camera so the blank sheets read. No other person.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: the neon rooftop. The businessman in the grey suit staggers, sunglasses still on, red tie #d62832 flying off to the side. His brown briefcase is open and full of blank cream paper #f6f6f0. No printing press, no bills, no writing. The foreground roof is empty. Motif: he carries the case. He does not run the press.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The seam after this fight is CS-24 when the count is 8, and CS-26 when it is not. He is not in those frames.

---

## CS-23 — Two Halves

**Act 3. Nice. New picture on the first popped pill.**

**Player in frame: no.**

**Lead: the capsule.**

**Story beat.** A pill robot pops into two empty halves. There is no mind inside. Plan: the enemy chorus, and the rule that hollow machines are not sprotos. No line. Pill robots stay silent.

**Where it is implemented.**

- Point: the first time any pill enemy is destroyed, any zone.
- Trigger: a new once-flag. The pop already plays as capsule halves and a puff in the level FX. This still is one look at that pop with the near ground empty.
- Hook: new, about 1.4 s, skippable, once per save. Then the run continues. No bark.
- Two mint halves (or the zone's palette if the first pop is later; the brief uses the hills palette so the sheet matches CS-04). Visor dark and empty. Antenna snapped. Puff `#d9d9e6`. No face in the cavity.
- New picture.

**Image spec.** `cs-23-two-halves.png`. Future path `assets/story/cutscenes/cs-23-two-halves.png`. 1696×960, view 424×240.

**Motif.** A machine opened, and the inside is air. That is the contrast with a sproto: a capsule can be hollow.

**Shot.** Hills or a neutral grass patch, the two halves apart, nothing between them. No hero silhouette in the puff.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: sunny grass. A mint-and-white pill capsule has popped into two empty halves, visor dark, antenna snapped, a small pale puff between the halves. The cavity is empty air. No face inside, no tiny person, no soul-light. The foreground is empty grass. Motif: a machine can be hollow. Nothing in it wakes.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** This is the only popped capsule. CS-04 is the same kind of machine, whole, on a loop.
