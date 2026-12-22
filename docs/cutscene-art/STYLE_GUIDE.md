# HPOS10I style guide

Measured from the repo on 1 Dec 2026, commit `7896c5f1805d`. Every image prompt in `cutscenes/` pastes the style anchor from the bottom of this file, unchanged, so a new chat still matches the game.

The look to match is the **live canvas**, not a new illustration style. HPOS10I is a 2D momentum platformer drawn in software: nearest-neighbor pixels, no game engine, view `424×240` (`VIEW_W`, `VIEW_H` in `src/runtime/tree.ts`). `src/runtime/gfx.ts` sets `imageSmoothingEnabled = false`. `src/main.ts` scales that view to the window, integer when the fit is close (a 1280×720 window is about 3×). There is no shipped story illustration. Do not invent 3D, inked cartoons, soft paint, or a photograph.

`docs/DESIGN.md` asks for an early-1990s 16-bit console platformer: saturated, glossy, detailed, original. Shipped zone art is the painted PNG set under `assets/backgrounds/` and `assets/terrain/`. Code colours below are what the game draws when a sheet is missing, and what the UI always draws.

## Frame

| Fact | Value | Source |
| --- | --- | --- |
| View | **424×240** | `src/runtime/tree.ts` |
| Aspect | 53:30 (424:240) | Same view. Close to 16:9, not the same |
| Smoothing | Off | `src/runtime/gfx.ts` |
| Sprite cell, hero | 64×64, hero about 40 px tall | `docs/DESIGN.md`, `src/player/player_visual.ts` |
| Boss cell | 96×96 | `src/bosses/boss_sprites.ts` `ATLAS_CELL` |
| Pill remix cell | 48×48 | `src/levels/enemies/neon/remix_art.ts` |
| Outline | 1 px, dark, not pure black. Sprites only. Skies have none | `docs/DESIGN.md` |
| Master for these stills | **1696×960**, exactly 4× the view, then nearest-neighbor down to 424×240 if a plate is ever shown | Nothing loads these files |
| Inbox for generated PNGs | `art/cutscenes/` | Outside `assets/` and `public/`. Vite `publicDir` is `public/`. The web check scans `build/web` only |
| Future plate path | `assets/story/cutscenes/<file>.png` | Same path style as `assetImage` (`assets/sprites/...`). No module imports that folder. This set does not add the PNGs |

**Safe area.** Later text is typed by the game. It is not painted into the picture.

- Story cards (`src/ui/story/story_screen.ts`): lines start at y=78, centred on the 424-wide view. `JUMP OR TAP TO SKIP` sits at `VIEW_H - 16` (y=224). Opening, portal, and the shortfall draw a ring of 3×3 px lights around (212, 48). Put the subject in the left or right third, feet in the lower third. The centre column is sky or empty ground.
- In-level lines (`src/ui/story/story_overlay.ts`): a panel at y=46, about 402 px wide, centred (`WIDTH` 390). It does not pause the run today. A still that plays before the line keeps faces below that band.
- Tally bark (`src/ui/tally/score_tally.ts`): one gold line at y=227. The spinning emerald is the centre of the panel. A still before the tally keeps its subject on the left.
- Bottom 16 px of a card are the skip line. Do not put a face there.

## Palette pulled from code and from the PNGs

UI (`src/ui/common/theme.ts`, `src/ui/feedback.ts`, `src/ui/ticket_press/press.ts`):

| Hex | Role |
| --- | --- |
| `#ffdb57` | Gold labels. `COLORS.gold` is `(1, 0.86, 0.34)`. Feedback accent is the same hex |
| `#171430` | Label shadow `(0.09, 0.08, 0.19)`. Feedback title shadow |
| `#ccdbff` | Soft type `(0.8, 0.86, 1)` |
| `#9ea8d1` | Idle / muted |
| `#ff3d33` | Warning |
| `#0f1233` | Story and menu panel fill `(0.06, 0.07, 0.2)` |
| `#b8ccff` | Panel border |
| `#1c245c` | Button fill |
| `#181d53` | Ticket-press footer `BLUE` |
| `#17112f` | Ticket-press ink |
| `#ffdb71` | Ticket-press paper |
| `#b61a31` | Ticket-press red |
| `#05081a` | Menu dim `(0.02, 0.03, 0.1)` |
| `#59668c` | Shortfall lights on the story card `(0.35, 0.4, 0.55)` |
| `#fff6d6` | Hub chrome paper. Also the pale ripple of the Voice in these stills |

Shipped skies, sampled from `assets/backgrounds/<zone>/1_far.png` (832×240). These are what the parallax draws when the files load, which they do:

| Zone | Top of the far layer | Lower far layer |
| --- | --- | --- |
| Retro Rush Hills | `#2a647f` | `#9bc5b4` |
| Wizard Academy | `#242542` | `#736487` |
| Capital Mansion | `#614867` | `#cd9a84` |
| Neon Rush Remix | `#1d1834` | `#624561` |

Code placeholder skies (`src/levels/common/backdrop.ts`), used only when a layer file is missing:

| Style | Sky top | Sky bottom | Sun / accent |
| --- | --- | --- | --- |
| Hills | `#4f8ff2` | `#bde6ff` | Sun `#fff2b3`, grass mid `#3d945c` |
| Academy | `#140833` | `#664085` | Candle `#f2cc66` |
| Mansion | `#f58c57` | `#ffe099` | White stone `#f2f2e6` |
| Neon | `#080314` | `#420a4d` | Lip `#ff40bf`, cyan `#33f2ff` |

Menu ground, drawn if the hill PNGs are absent (`src/ui/common/menu_backdrop.ts`): sky bands `#3870e0`, `#4888ec`, `#60a0f4`, `#7cb8fa`, `#9cd0fc`, `#bce4ff`; sun `#ffec8c`; grass `#5cd048`; dirt `#d67834` / `#b05828`. Each story card uses its own zone's PNGs and ground, and the cards after The Executive and the ending use Zone 4's.

Terrain lip sampled from `assets/terrain/z1_retro_rush_hills/top.png`: `#84b859`, `#406343`, `#263f36`. Neon ground in code (`src/levels/z4/neon_terrain.ts`): fill `#120924`, lip `#ff38c7`, side glow `#2eebff`.

Hero sheet, first cell of `assets/sprites/common/sproto/sproto_sheet.png` (what the game draws when the sheet loads):

| Hex | Role |
| --- | --- |
| `#202239` | Outline |
| `#257ac4` | Blue body and the spiked half |
| `#244b8a` | Blue shade |
| `#51bce6` | Blue highlight |
| `#321f38` | Dark tuft |
| `#f8f5e9` | Eye |
| `#f6c653` | Gold face half and badge |
| `#efba43` | Gold shade |
| `#e74e5d` | Nose |

Code stand-in, only if that sheet is missing (`src/player/player_visual.ts`): blue `#3884ff`, yellow `#ffd633`, red `#ed2e33`, gold `#ffc729`, outline `#1a1c33`. **CS-01 uses the sheet colours.** The stand-in is not a second design.

Nobu skin sheet (`nobu_sproto_sheet.png`) is a costume on the hero: cream `#eed7b3`, tan `#c8a88e`. It is not the pet. Code tints for that costume: body `#f2e0bd`, face `#faede6`, shade `#8c5c33`. The pet, when a still names him, is a small mechanical hound in those creams with iron joints `#657991` (the suit grey on the Executive sheet). No screen. No tag.

Pill capsules (`src/levels/enemies/pill_art.ts`):

| Set | Coloured half | Shade | Other half |
| --- | --- | --- | --- |
| Hills | Mint `#78e6ad` | `#45a880` | White `#f7f7f2` |
| Academy | Purple `#9961db` | `#6b3da8` | Cream `#faedcc` |
| Mansion | Navy `#2e4285` | `#1a265c` | White `#f7f7f2` |
| Neon (`src/levels/z4/neon_pills.ts`) | Magenta `#ff42c2` | `#a31a80` | Night `#29194d` / `#140d2e`, glow `#2eebff` |

Visor `#171729`, eye `#ff4d3d`, outline `#1f1f33`. Sampled hills pill sheet: `#3ca99b`, `#c3dadc`, `#192d3f`.

Bosses. Code identity first (the colours the fight draws around the sheet), then the idle cell sampled from `assets/sprites/common/bosses/bosses_sheet.png`.

| Boss | Code (`Color.rgb8`) | Idle cell on the sheet |
| --- | --- | --- |
| The Rug Pull | Rug `#b02a42`, shade `#781834`, border `#f0be46`, pattern `#462882`, fringe `#fae296`, patch `#78e6be` | Coral `#f3816b`, red `#dc5860`, purple `#302645`, stitch `#ffe6ac` |
| Library Demon | Cover `#3a1e4a`, page `#f0e6c8`, smoke `#36284e`, smoke light `#604a82`, horn `#e2d6be`, eye `#b4ff78`, ink `#1a1430` | Purple `#bb81df`, dark `#302645`, page `#f9f3e5` |
| Broccoli Head | Hair `#46aa46` / `#22962e` / `#96dc6e`, skin `#ecc4a0`, hoodie `#f08232`, jeans `#3c508c`, board `#28c8d2`, can `#dc3cc8` | Hair `#76c478`, board `#88d7c6` |
| The Executive | Suit `#808490`, shade `#5c606c`, shirt `#f0f0ec`, tie `#d62832`, skin `#e2b896`, hair `#302828`, shades `#14141c`, case `#7a4e28`, arrow `#e22430`, phone `#78dcff` | Suit `#657991`, night `#202137` |

Wizard hat sheet: `#825da0`, `#9e78b0`, star `#f6cd8a`, outline `#202239`. Code stand-in `#8026bf`. Sunglasses sheet: `#253241`, `#475b74`, lens `#abc0ce`. Code stand-in lenses `#0a0a0f`.

Accessories are overlays (`src/player/accessory.ts`). In these stills a hat or a pair of sunglasses sits on a hook or a plinth. Nobody wears them, because the only person who wears them in game is the hero, and he is in one still.

## What a sproto is, in the picture

Sprotos are minds in a digital world. In this game the one who runs is **Sproto**: the sheet above, clown nose, blue and gold, soft spikes on the blue half only. `docs/DESIGN.md` forbids a frog-like face and swept-back quills. He is cheeky and small. He is not a pill, not a suit of armour, and not a machine.

These are machines, and they may look mechanical when a prompt names them:

- **Pill robots.** Capsules with a visor and an antenna. They do not speak. A popped capsule is two empty halves and a puff. That emptiness is a hollow machine. It is not a mind that failed to wake.
- **Nobu.** A talking mechanical pet. Not meshed. Draw him only as the hound above. He is not the Nobu costume.
- **The Rug Pull** is a carpet. **Library Demon** is smoke and ink from a plain book. **Broccoli Head** is a cartoon teen on a hoverboard. **The Executive** is a tall man in a grey suit. None of them is a sproto, and none of them is the maker.
- **Deathbot** is a machine in the saga notes. This build does not draw him (`src/story/defaults.ts` sets `deathbot: 'later'`). Do not put a wizard-machine, a cockpit, or a dark person in the seam.

The Voice is unnamed and faceless. If it is in frame, it is a horn with no grille, or a pale ripple `#fff6d6` with no source. It has no body, no mask, and no mouth. It does not recolour anyone's eyes.

No creator, no one at a desk, no face in the sky, no one standing outside the hills. Unease is a ring that will not finish, a page with nothing on it, a floor that vanishes, or a horn.

## Who may be in the picture

**CS-01 only.** It is the opening card, before the first stage (`StoryFlags.openingSeen` is false, `prelude` in `src/story/present.ts`, scene `story`). Sproto may be in that still, in the sheet colours above. Nobu may be ahead of him. No other still may show Sproto, the blue-and-gold head, the clown nose, his hands, his shadow, his silhouette, his reflection, or a view over his shoulder.

**Every other still.** Bosses, Nobu, pill machines, hats and sunglasses with nobody under them, gems, a carpet, a book, a broom, a seam. The near path is empty ground. There is no "without the player" alternate of CS-01, and no "with the player" alternate of anything else.

The hero can be reskinned (gold, Nobu costume, sea-green Tidebreaker). That is why no costume may stand in for him after CS-01. CS-01 uses the stock sheet, not a relic tint.

## Sheets to generate first

One chat per sheet. Plain backdrop `#171430`. Same pixel rules. No names, no arrows, no digits, no floor text.

Turnaround: three views on one 1696×960 sheet (front three-quarter, side, back three-quarter). Mouths closed on a sproto. A machine may have a visor.

- **Sproto, stock sheet. CS-01 only.** Do not attach this sheet to any later chat.
- **Nobu the pet.** Cream `#eed7b3`, tan `#c8a88e`, iron `#657991`, soft ears, peg joints, shoulder about half of Sproto's height. He leads CS-25. He may be small in CS-01. Do not design a second hound.
- **The Rug Pull.** Crimson carpet, gold border, stitched eyes, mint patch. Leads CS-05 and CS-06 only.
- **Library Demon.** Smoke, bone horns, plain book, green eyes. Leads CS-10 and CS-11 only.
- **Broccoli Head.** Floret hair, orange hoodie, cyan board. Leads CS-14 and CS-15 only.
- **The Executive.** Grey suit, dark shades, brown case, red tie. Leads CS-21 and CS-22 only.
- **One hills pill.** Mint and white capsule, visor, antenna, two stubby wheels. Leads CS-04 only. A popped pair of halves leads CS-23 and uses the same capsule, broken. Do not design a second robot.
- **The emerald shard.** A faceted green gem with a simple grin. **No digits.** The shipped icon (`assets/sprites/common/emerald/emerald.png`) is the director's portrait and includes a mark. These stills do not copy that mark. The tally keeps the real icon in the UI.

## Per-zone light, for the scene line

| Place | Light to name |
| --- | --- |
| Retro Rush Hills | Far sky `#2a647f` into `#9bc5b4`, grass `#84b859`, warm dirt, palms, a waterfall small in the distance |
| Wizard Academy | Night `#242542` into `#736487`, candle gold `#f2cc66`, purple stone |
| Capital Mansion | Dusk `#614867` into `#cd9a84`, white walls, green lawn `#5cd048` |
| Neon Rush Remix | Night `#1d1834`, magenta lip `#ff38c7`, cyan `#2eebff`, the same hills redrawn dark |
| The seam | A thin slit of daylight `#fff6d6` over the neon hills. It does not open into a room or a face |

## Signs

The ticket press, the tally, and the credits print words in code. New art does not copy that lettering. A goal post is a blank wooden post. A page is blank cream `#f0e6c8`. A ticket is blank gold paper `#f6c653` with a punched edge and no star that could be read as a mark. A gem has a grin and no digits.

## Style anchor (paste into every prompt)

```
16-bit pixel-art story still for HPOS10I, matching the live 424 by 240 canvas. Crisp pixels on a true grid, nearest-neighbor edges, no blur, no anti-aliasing, no painterly smear, no 3D render, no photograph. Sprites have a 1 px outline #202239. Backgrounds have no outline. Light comes from the top-left, three to five steps of colour on each material. Compose for the game view 424×240 and deliver the master at 1696×960, exactly four times that view. A sproto is a small conscious creature, not a machine: round head, two or three soft spikes only on the blue half, yellow face half smooth, huge eyes #f8f5e9, red nose #e74e5d, simple grin, blue body #257ac4, gold #f6c653, about the height of a 64 pixel cell at game size. The only small machines are pill capsules: two-tone body, dark visor, antenna, bolts. Colours to hold: outline #202239, blue #257ac4, gold #f6c653, nose #e74e5d, hills sky #2a647f into #9bc5b4, grass #84b859, academy night #242542 into #736487, mansion dusk #614867 into #cd9a84, neon night #1d1834, neon lip #ff38c7, neon side #2eebff, rug #b02a42, smoke #36284e. Tickets, signs, pages, and gems are blank: no letters and no digits. The Voice has no body and no mouth: a horn with no grille, or a pale ripple #fff6d6.
```

Add this sentence only inside the CS-01 prompt, after the anchor: "Sproto, when in frame: blue #257ac4, gold face #f6c653, nose #e74e5d, eyes #f8f5e9, spikes only on the blue half. Nobu beside him is a mechanical hound, cream #eed7b3 and iron #657991, not a sproto."

## Negative block

Every prompt except CS-01 ends with:

```
NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD, no score, no timer, no life icons. Do not depict sprotos as robots, androids, cyborgs, or metal people. Pill capsules may be machines. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. No player character, no hero, no protagonist, no Sproto, no blue-and-gold spiked head, no red clown nose, no hands of the player, no shadow of a person, no silhouette of a person, no reflection of a person, and no over-the-shoulder view. The near path is empty ground. The Voice has no mouth and no mask.
```

CS-01, and only CS-01, ends with:

```
NEGATIVE: no text, no letters, no numbers, no digits, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no HUD. Do not depict sprotos as robots, androids, cyborgs, or metal people. Nobu is a mechanical pet, not a sproto. No creator, no maker, no author, no face in the sky, no figure watching from outside the world. Sproto may be in frame, and only him. No second hero. The Voice has no mouth and no mask. Signs are blank.
```
