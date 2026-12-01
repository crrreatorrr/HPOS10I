# Act 1 — Waking up

Inside this run, waking is the feeling of a body that is smaller and faster than it should be, and a door the hills still remember. The saga's Act 1 belongs to Fighter and Arcade. These stills are the first stir on the hills, before a shard is understood.

CS-01 is the only still with Sproto. It plays before the first stage. Every other prompt in this file refuses a player figure.

Shared presentation, unless a still says otherwise: one full-screen picture, 1696×960, shown at the 424×240 view. Centre column empty for type. Bottom 16 px clear. Once per save.

---

## CS-01 — Smaller, Faster

**Act 1. Must. Extends EX-03.**

**Player in frame: yes. This is the only still where that is allowed.**

**Lead: Sproto.**

**Story beat.** He is already running. A ring of light over the ridges breaks into eight sparks. Nobu, the mechanical pet, is ahead and does not explain. A horn with no mouth says he should not be this fast. Plan: story draft opening "Full Speed"; dialogue ids `NEW-OPENING-SHATTER`, `NEW-NOBU-ZIP`, `NEW-VOICE-OPEN`; quest-map `TITLE`. The on-screen name is Sproto. "High Sproto" is a saga reading and is not a second character.

**Where it is implemented.**

- Point in the game: a story card, scene id `story` (`STORY_SCENE` in `src/core/scenes.ts`), after the player commits a stage and before that stage loads.
- Trigger: `StoryFlags.openingSeen` is false. The flag is the `opening` field of `hpos10i/story.json` (`SAVE_KEYS.story` in `src/hub/storage.ts`, shape in `src/story/flags.ts`). `installStory` in `src/story/present.ts` sets `SceneRouter.storyBeforeStage` to `prelude`. `prelude` returns `story` when the zone is in `RELEASED` and the flag is off, and `setCue({ kind: 'opening', zoneId, stage })`.
- Call chain: Ticket Press `choose` → `SceneRouter.startZone` (`src/ui/zone_select/zone_select.ts`) → `startZoneNow` (`src/core/scene_router.ts`) → `storyBeforeStage` → `changeTo('story')`. `StoryScreen.ready` calls `StoryFlags.markOpening()`, so a skip still counts as seen.
- Before: the Ticket Press on the title or the zone select, hills behind the machine. After: if the player watches the opening through, `finish` offers the zone card for the stage they picked (`setCue` kind `card`). If they skip, `resumeAfterStory` loads the stage at once. On a fresh save that stage is Retro Rush Hills Act 1.
- Presentation: one full-screen still behind the existing card. Not a pan. Not panels. The card already draws eight 3×3 gold lights around (212, 48). The still's sparks sit in the upper right so they do not fight those pixels, or the still replaces that doodle for this one card.
- Duration / skip: five beats at `BEAT_SECONDS` (1.4 s) in `openingBeats()`. Skip after `INPUT_GRACE` (0.35 s) with jump, accept, pause, or a tap (`StoryScreen.process` and `input`).
- Once. Later boots do not show it. `opening` stays true across `resetGame` because story flags are not part of progress.
- Later text sits centred from y=78: Sproto, then Nobu, then Sproto, then the unnamed line, then the find-all card. Keep Sproto on the left third. The right third is the horn and the sparks. Bottom 16 px are the skip line.
- Reuse of the opening cue. New picture. `StoryScreen` today paints only the menu backdrop and the light dots (`paintSky`).

**Image spec.** `cs-01-smaller-faster.png`. Future path `assets/story/cutscenes/cs-01-smaller-faster.png`. Aspect 53:30. Master 1696×960. View 424×240. Nothing in `src/` loads it.

**Motif.** A start that is already a run. The ring breaks into eight sparks with no one catching them. A horn on a post has no mouth.

**Shot.** Retro Rush Hills, far sky `#2a647f` into `#9bc5b4`, grass `#84b859`, palms small. Sproto is left of centre, small, stock sheet: blue `#257ac4`, gold face `#f6c653`, nose `#e74e5d`, eyes `#f8f5e9`, two soft spikes on the blue half only, mouth a simple grin, feet on the grass. Nobu, a mechanical hound of cream `#eed7b3` and iron `#657991`, is further up the path, small, looking back, no screen and no tag. Eight green sparks hang where a ring just split, upper right. A metal horn on a wooden post, no grille, with a thin ripple `#fff6d6` that has no source. No second person. No digits in the sparks.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Sproto, when in frame: blue #257ac4, gold face #f6c653, nose #e74e5d, eyes #f8f5e9, spikes only on the blue half. Nobu beside him is a mechanical hound, cream #eed7b3 and iron #657991, not a sproto.

Scene: sunny hills before the first stage. Sproto runs on the left third, small, already in motion, stock colours, spikes only on the blue half, mouth a simple grin. A small mechanical hound, Nobu, is farther up the path. Eight green sparks hang in the upper right where a ring of light has just split. A horn on a post has no mouth, and a pale ripple #fff6d6 hangs with no source. Palms and a waterfall are small and far. The centre column is open sky. Motif: he is smaller and faster, and the door has already broken.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD. Do not depict sprotos as robots, androids, cyborgs, or metal people. Nobu is a mechanical pet, not a sproto. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. Sproto may be in frame, and only him. No second hero. The Voice has no mouth and no mask. Signs are blank.

**Continuity.** He does not appear again. Nobu's only lead still is CS-25, at the seam. The eight sparks return as objects in CS-02, CS-19, and CS-20, with nobody under them.

---

## CS-02 — Eight Sparks

**Act 1. Must. Extends EX-04.**

**Player in frame: no.**

**Lead: the sparks.**

**Story beat.** The hills remember a door. The card names the zone and says the hills remember. Plan: `NEW-TITLE-Z1`; quest-map `level:z1_retro_rush_hills/act1`. No one is on the path. The sparks are the same eight from CS-01, already scattered.

**Where it is implemented.**

- Point: story card, scene `story`, kind `card`, zone `z1_retro_rush_hills`, stage 1.
- Trigger: `cardLines` (`src/story/lines.ts`) returns the zone name and the subtitle when `stage === 1`. `prelude` sends the card when the opening has already been seen. If the player watched CS-01 through, `StoryScreen.finish` chains this card before `resumeAfterStory`.
- Hook: `StoryScreen` for that cue. `playZoneMusic` plays `z1`.
- Before: the opening card, or the Ticket Press on a later visit. After: `resumeAfterStory` → `loadStage` → scene `level:z1_retro_rush_hills/act1`.
- Presentation: one full-screen still, then the existing two lines. Not a pan.
- Duration / skip: `CARD_SECONDS` is 1.5 s. Same skip as CS-01. Once per visit to Act 1, because the card has no one-shot flag of its own. The picture can replay with the card. That is the live card's behaviour.
- Later text is the zone name and the subtitle, centred from y=78. The sparks occupy the upper right. The left third is empty grass. Bottom 16 px stay clear.
- Reuse of the zone card. New picture.

**Image spec.** `cs-02-eight-sparks.png`. Future path `assets/story/cutscenes/cs-02-eight-sparks.png`. 1696×960, view 424×240.

**Motif.** Eight green sparks over an empty tropical ridge. The path toward them is bare.

**Shot.** Same hills as CS-01, no runner, no hound, no horn. Eight sparks, uneven, not a finished ring. A blank wooden post in the left distance, no mark. Grass `#84b859`. Waterfall far. Centre is sky.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: empty Retro Rush Hills. Eight green sparks hang over the ridge, not yet a ring. The foreground path is bare grass #84b859. A blank wooden post stands far left with nothing written on it. Palms and a small waterfall. No person, no hound, no horn. Motif: the hills remember a door, and nobody is on the trail yet.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-20 is these sparks locked into a ring, over neon. Do not draw the ring closed here.

---

## CS-03 — A Seam

**Act 1. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the wall.**

**Story beat.** A wall only speed can break hides a pocket. The live lines call it a seam, not a prize. Plan: `SECRET-z1a2-wall`, `NEW-SECRET-HILLS-MEMORY`; quest-map same id. The picture is the pocket after the break, with nobody in it.

**Where it is implemented.**

- Point: Retro Rush Hills Act 2, during play, the moment the wall breaks.
- Trigger: `BreakableWall.breakWall` (`src/levels/objects/breakable_wall.ts`) calls `onSecretWall(GameState.zoneId, GameState.act)`. `secretLines` returns the two Sproto lines only when the zone is `z1_retro_rush_hills`, the act is 2, and `StoryFlags.wallZ1` is false. `onSecretWall` then sets `wallZ1`. The wall node is `BreakableWall1` at `[8284, 0]` in `src/levels/data/z1_retro_rush_hills/act2.json`.
- Hook: `StoryOverlay.show(lines, 2.4)`. The overlay does not pause the run. This still is a full-screen plate for that same 2.4 s, which does hold the view, then the run continues and the two lines play in the overlay if they were not already read on the plate. One presentation, not two copies of the sentence.
- Before: the act, the player (not shown) hitting the wall in a roll or at speed. After: the opened pocket and the rest of Act 2. The boss gate is later.
- Presentation: one still, full screen, skippable with jump or accept after 0.2 s (`StoryOverlay` grace). Once, with `wallZ1`.
- Later text is the two short lines in the top panel (y=46). The cracked wall is the centre-left mass. The pocket is dark on the right. The near grass is empty.
- Existing hook. New picture. Today the break is debris and a sound (`break_wall`) and the overlay.

**Image spec.** `cs-03-a-seam.png`. Future path `assets/story/cutscenes/cs-03-a-seam.png`. 1696×960, view 424×240.

**Motif.** A cracked dirt wall and a dark pocket with a thin green glint, not a gem in the hand, not a prize pile. The glint is the idea of a seam.

**Shot.** Diamond-checker dirt, grass lip `#84b859`, a broken slab, black-green pocket. No coins, no digits, no person. A mint pill is not in this frame. That pill is CS-04.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a cracked dirt wall on the sunny hills, grass lip #84b859, diamond-checker soil. The break opens a small dark pocket with one thin green glint and nothing else inside. The foreground grass is empty. No prize pile, no coins, no person. Motif: the map was hiding a seam, not a prize.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** The academy's blank page is CS-08. Do not put a book in this pocket.

---

## CS-04 — Staffed

**Act 1. Should. New picture beside the first loop.**

**Player in frame: no.**

**Lead: the walker pill.**

**Story beat.** The easy hills are occupied by silent machines. Plan: quest-map enemy chorus, walker. No new line. Pill robots stay machines and stay mute.

**Where it is implemented.**

- Point: Retro Rush Hills Act 1, the first loop, once per save.
- Trigger: a new once-flag, not in `StoryFlags` today. Set the first time a walker is on screen in `z1_retro_rush_hills` act 1. No grant. The Core and the emerald stay on the tally (CS-17, CS-18).
- Hook: there is no sentence. A still would interrupt once, skippable, then the run continues. `StoryOverlay` can show an empty hold, or a one-shot full-screen plate in the level root. New code either way. Name the flag `hpos_pill_seen` only when that code is written. This document does not add it.
- Before and after: the same act.
- Presentation: one still, about 1.4 s, skip with jump. Once.
- No caption. The pill is right of centre. The near lane is empty grass. Bottom 16 px are ground.
- New picture. No existing sentence.

**Image spec.** `cs-04-staffed.png`. Future path `assets/story/cutscenes/cs-04-staffed.png`. 1696×960, view 424×240.

**Motif.** One mint-and-white capsule on two stubby wheels, visor lit, antenna up, patrolling a loop of grass. It is equipment. It is not a person in a shell.

**Shot.** Hills sky `#2a647f`. One walker, mint `#78e6ad` and white `#f7f7f2`, outline `#1f1f33`, red eye-dot `#ff4d3d`. The loop's near side is empty. No second pill. No rider.

### Prompt

16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.

Scene: a sunny grass loop. One small pill robot, a capsule of mint #78e6ad and white #f7f7f2, dark visor, one red eye-dot, a short antenna, two stubby wheels. It patrols the far side of the loop. The near grass is empty. No rider, no face on the capsule, no markings. Motif: the easy hills are staffed by machines.

NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.

**Continuity.** CS-23 is this capsule popped into two empty halves, in any zone, once. Do not show the pop here.
