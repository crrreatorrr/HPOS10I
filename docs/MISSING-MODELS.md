# Missing models: HPOS10I

- **Date:** 2026-12-10
- **Checked on `main` at:** `90cbb1c75efcce8492c18529f4b45c2da676a094` ("Hub SDK 0.13.0: no blind save at exit, refused saves and earns shown", #58)
- **What "model" means here:** HPOS10I is a 2D Canvas game, so a "model" is the sprite art for a
  character, boss, enemy, NPC, prop, pickup, hazard or projectile, or its animation frames. 3D
  models do not exist in this repo.
- **Art prompts:** image-generation prompts for every item are in [2D-ART-PROMPTS.md](2D-ART-PROMPTS.md).

## How this was searched

Every image path in `src/`, `ui/`, `index.html` and the tools was listed with grep, and each path was
checked on disk. That covers literal paths and the `${zone}` patterns (boss arenas, terrain, tiles,
backdrops). Each file that draws a character or object was then read: every class with a `draw(g)`
under `src/levels/enemies`, `src/levels/objects`, `src/levels/z4`, `src/bosses` and `src/player`. For
each one I noted whether it draws a sprite-atlas cell (`drawPillSprite`, `drawPropSprite`,
`drawRemixSprite`, `drawHazardFrame`, `drawBossFrame`, `drawBossAttack`, `SheetFrames`) and whether
it falls back to canvas shapes or always draws them. Every atlas was opened with Pillow, and each
cell the code indexes was checked for opaque pixels. Cells were also hashed to find rows that are
byte-identical copies standing in for another state. The sheet JSON layouts and `boss_moves.json`
were compared against the animation states and attack ids the code asks for. Finally the art claims
in `docs/`, `prompts.md`, `qa/` and the `CLAUDE_*` handoff files were read and checked against the
files. The game was not run in a browser for this audit.

Repo rule used to call canvas drawing a placeholder: "until art is approved, draw simple shapes in
`draw(g)`" (`docs/CONTRACTS.md:54`). Most sprite users draw shapes only while their image is still
loading (`docs/CONTRACTS.md:46-48`, `src/runtime/assets.ts:1-6`). Those fallbacks are not listed. An
item is listed only when the shapes, or a reused sprite, are what the player sees after the art has
loaded.

## Summary

No image or sheet path the code refers to is missing from the repo. Every listed item is a
placeholder or a partial set of frames.

| # | Item | Kind | Status | Where it appears |
|---|---|---|---|---|
| 1 | Scattered golden tickets | pickup | placeholder | Any act or arena: the tickets Sproto drops when hurt |
| 2 | Neon floater | enemy | placeholder (reused Zone 1 sprite) | Neon Rush Remix Act 1 |
| 3 | Neon pellet pill | enemy | placeholder (reused Zone 1 sprite) | Neon Rush Remix Act 1 |
| 4 | Broccoli Head hair-fix (exposed) pose | boss | partial | `boss:broccoli_head`, each weak-point opening |
| 5 | Boss special-attack poses (12 moves) | boss | partial | All four boss arenas |
| 6 | Boss special-attack projectiles (8 of the 12 specials) | projectile | placeholder | All four boss arenas |
| 7 | Ballroom chandelier | prop | placeholder | `boss:broccoli_head`, the whole fight |
| 8 | The Executive's chart-arrow mount | prop | placeholder | `boss:the_executive`, phase 2 and later |
| 9 | The Executive's flying tie | prop | placeholder | `boss:the_executive`, the final hit |
| 10 | Wizard Academy candle (holder and wax) | hazard | placeholder (only the flame has art) | Wizard Academy Acts 1 and 2 |
| 11 | Enchanted broom | prop | placeholder | Wizard Academy Act 2, the broom chase |
| 12 | Duelist cape | other (Sproto's back-slot Relic) | placeholder | Any act, while the cape Relic is equipped |

Counts: **0 file missing, 10 placeholder, 2 partial.**

### How to look at any item

Start a local Vite server on a free port that is not the plaza's 5173, for example
`npx vite --port 5180`. Add `&mute` to every URL. `?scene=<id>` and `?zone=<id>&stage=<n>` only
work in dev and test builds (`src/core/dev.ts:1-11`). Scene ids are `level:<zone>/act1`,
`level:<zone>/act2` and `boss:<id>` (`src/core/zone_registry.ts:26-59`). In a normal build, pick the
act on the Ticket Press. The boss arena is the stage after Act 2.

---

## 1. Scattered golden tickets (pickup, placeholder)

- **Expected art:** the ticket frames that placed tickets already use. In
  `assets/sprites/common/props/props_sheet.png` these are `PropSprite.ticket` (0), `ticketTurn` (1)
  and `ticketEdge` (2): 48×48 cells, 4 per row, drawn centred
  (`src/levels/objects/prop_sprite.ts:6-15`, `:22-33`). `drawTicket()` picks one of the three from
  the spin squash (`src/levels/objects/ticket_art.ts:48-50`). All three cells have pixels.
- **Drawn today instead:** `ScatteredTicket.draw()` calls its own `ScatteredTicket.drawTicket()`.
  That draws a 10×6 notched polygon card with a polygon star and never calls a sprite
  (`src/player/scattered_ticket.ts:145-181`). So a dropped ticket looks different from a placed one,
  although the placed ticket's header says they look alike (`src/levels/objects/ticket.ts:3-4`).
  The art exists. Only the scatter path does not use it.
- **How to see it:** in any act, collect a few tickets and touch an enemy without attacking. The fan
  of tickets is spawned at `src/player/scattered_ticket.ts:85`.
- **Evidence:** `grep -n "drawTicket" src/player/scattered_ticket.ts src/levels/objects/ticket_art.ts src/levels/objects/ticket.ts`

## 2. Neon floater (enemy, placeholder: reused Zone 1 sprite)

- **Expected art:** the repo names no key for it. The pill atlas format is
  `assets/sprites/common/pills/pills_sheet.png`: 48×48 cells, one row per enemy, 6 columns (4 motion
  frames, then 2 charge-flash frames), faces right, bottom anchor at y = 40
  (`src/levels/enemies/pill_sprite.ts:6-9`, `:20-29`). Six other kinds have neon rows
  (`neonChaser` 14, `neonArmored` 16, `neonSpike` 17, `neonDive` 18, `neonSniper` 19, `neonDropper` 20,
  `pill_sprite.ts:11-18`). There is no neon floater row.
- **Drawn today instead:** Zone 4 maps only chaser, armored, spike, diver, sniper and dropper to
  neon classes (`src/levels/z4/zone.ts:32-39`, `src/levels/z4/neon_pills.ts:125-141`). A `floater`
  placed in Zone 4 is the base `Floater`, drawn with the mint `PillSprite.floater` row 22
  (`src/levels/enemies/floater.ts:92`). The code says so: "The floater and pellet pill keep their
  base look (their art has no palette hook)" (`src/levels/z4/neon_pills.ts:5-6`). The design asks for
  "the Zone 1 pills redone in neon" (`docs/DESIGN.md:161-162`) and "Z4: everything, in neon"
  (`docs/LEVELS.md:248`). One doc line limits neon to the T3/T4 versions (`docs/LEVELS.md:109`), and
  the floater is T2. But the T2 chaser already has a neon row.
- **How to see it:** `?scene=level:z4_neon_rush_remix/act1&mute`. Floaters are placed at
  `src/levels/z4/act1.ts:54, 71, 95, 104, 108, 122, 128, 157, 194`.
- **Evidence:** `grep -n "floater\|pellet" src/levels/z4/zone.ts src/levels/z4/neon_pills.ts src/levels/z4/act1.ts`

## 3. Neon pellet pill (enemy, placeholder: reused Zone 1 sprite)

- **Expected art:** same atlas and format as item 2. The repo names no neon pellet key. The base
  row is `PillSprite.pellet` (3) (`src/levels/enemies/pill_sprite.ts:12`). Its charge-flash columns
  are used while it telegraphs (`src/levels/enemies/pellet_pill.ts:133`).
- **Drawn today instead:** the mint Zone 1 pellet pill, for the reason quoted in item 2
  (`src/levels/z4/neon_pills.ts:5-6`, `src/levels/z4/zone.ts:32-39`).
- **How to see it:** `?scene=level:z4_neon_rush_remix/act1&mute`. Pellet pills are placed at
  `src/levels/z4/act1.ts:56, 69, 76, 103, 118, 139, 156, 179`.
- **Evidence:** as item 2.

## 4. Broccoli Head hair-fix pose (boss, partial)

- **Expected art:** `assets/sprites/common/bosses/bosses_sheet.png`, row 21. The row is
  `id * 8 + pose`, with `BossSprite.broccoli = 2` and `BossPose.exposed = 5`
  (`src/bosses/boss_sprites.ts:10-12`, `:53`). Cells are 96×96 with 6 frames per pose
  (`boss_sprites.ts:15-16`). Exposed is a looping pose that steps every 4 ticks
  (`boss_sprites.ts:54-58`). The pose is shown while the weak point is open or the boss passes
  `exposed` (`src/bosses/boss_base.ts:542-546`). Broccoli Head passes it during the hair-fix pause:
  "he lands at his wall and combs it" (`src/bosses/broccoli_head/broccoli_head.ts:6-8`, `:365`,
  `:469`).
- **Drawn today instead:** row 21 is a byte-for-byte copy of row 20 (recovery). His opening plays
  the recovery frames: arm out, board tilted, no comb or hair-fix pose. The other three bosses have
  their own exposed rows (rows 5, 13 and 29 differ from their recovery rows).
- **How to see it:** `?scene=boss:broccoli_head&mute`. Wait out his first three attacks. He then
  lands at his wall for the weak-point window.
- **Evidence:**
  `python3 -c "from PIL import Image; im=Image.open('assets/sprites/common/bosses/bosses_sheet.png'); r=lambda n: im.crop((0,n*96,576,n*96+96)).tobytes(); print([(a,b,r(a)==r(b)) for a,b in ((4,5),(12,13),(20,21),(28,29))])"`
  prints `True` only for `(20, 21)`.

## 5. Boss special-attack poses (boss, partial)

- **Expected art:** wind-up and strike rows in `assets/sprites/common/bosses/boss_moves_sheet.png`.
  Each row is 96×96 cells, 6 frames. Each move has an entry `{ "boss", "windup", "strike" }` in
  `assets/sprites/common/bosses/boss_moves.json`. `drawBossFrame()` uses that entry for the move in
  progress (`src/bosses/boss_sprites.ts:1`, `:23`, `:44-53`). The wind-up plays once across the
  telegraph. The strike plays once in `BOSS_RELEASE_FRAMES` = 26 ticks unless the move is sustained
  (`boss_sprites.ts:17-18`, `:55-58`). The 18 regular moves have entries (36 rows, all filled).
- **Drawn today instead:** none of the 12 specials has an entry. Each one borrows another move's
  rows through `source` in `src/bosses/boss_specials.ts:23-60`, then tilts and stretches that sprite
  by keyframes (`boss_sprites.ts:44-46`, `:60-69`):

  | Boss | Special (plan) | Borrows rows of |
  |---|---|---|
  | The Rug Pull | `tassel_fan`, `loom_columns`, `fray_boomerang` (`src/bosses/rug_pull/rug_pull.ts:74-76`) | `dust`, `drop`, `sweep` |
  | Library Demon | `ink_seals`, `bookends`, `quill_fall` (`src/bosses/library_demon/library_demon.ts:90-92`) | `ink_wave`, `pages`, `ink_rain` |
  | Broccoli Head | `rail_burst`, `wheelie`, `board_drop` (`src/bosses/broccoli_head/broccoli_head.ts:98-100`) | `zip_low`, `zip_high`, `cans` |
  | The Executive | `closing_bell`, `red_tape`, `stamp` (`src/bosses/the_executive/the_executive.ts:167-169`) | `crash`, `storm`, `briefcase` |

  This reuse looks deliberate: the commit is "Give each boss three animated special attacks" (#40).
  No doc asks for special art. It is listed because each special is an animation state with no
  frames of its own.
- **How to see it:** any boss arena. The Rug Pull's third attack in phase 1 is Tassel Fan
  (`rug_pull.ts:77-81`): `?scene=boss:rug_pull&mute`.
- **Evidence:** `python3 -c "import json; d=json.load(open('assets/sprites/common/bosses/boss_moves.json')); print([k for k in ['tassel_fan','loom_columns','fray_boomerang','ink_seals','bookends','quill_fall','rail_burst','wheelie','board_drop','closing_bell','red_tape','stamp'] if k in d])"` prints `[]`.

## 6. Boss special-attack projectiles (projectile, placeholder)

- **Expected art:** the repo names no keys. Every other boss projectile is a crop of
  `assets/sprites/common/bosses/attacks_sheet.png`, listed in `attackArt` by hazard name
  (`src/bosses/boss_sprites.ts:25-36`). That sheet uses 32×32 cells and 6 frames, one every 3 ticks
  (`boss_sprites.ts:37`, `:77-92`). Special hazards are named by the special id
  (`src/bosses/boss_base.ts:587`), and none of those ids is in `attackArt`. So `drawBossAttack()`
  returns false and the hazard's code `look` draws instead (`boss_base.ts:205-208`, `:594`).
- **Drawn today instead:** canvas polygons, rects and ellipses in
  `drawSpecialHazard()` (`src/bosses/boss_specials.ts:241-342`). The same drawing is used as the
  floating cue next to the boss during the wind-up (`boss_specials.ts:344-353`). The 8 specials
  that are objects with a silhouette:

  | Special | Object | Hitbox (w×h px) | Drawing |
  |---|---|---|---|
  | `tassel_fan` | three falling tassels | 13×15 (`boss_specials.ts:114-120`) | `:247-254` |
  | `fray_boomerang` | a rolling frayed roll | 22×20 (`:126`) | `:311-316` |
  | `bookends` | two sliding books | 19×50 (`:134-137`) | `:290-295` |
  | `quill_fall` | three diving quills | 12×18 (`:139-145`) | `:255-260` |
  | `wheelie` | two spinning wheels | 27×13 and 24×12 (`:151-156`) | `:317-327` |
  | `board_drop` | a hoverboard | 32×16 (`:157-161`) | `:335-341` |
  | `red_tape` | two ribbons | 38×10 and 32×10 (`:167-172`) | `:303-310` |
  | `stamp` | a rubber stamp | 25×27 (`:173-178`) | `:328-334` |

  The other four specials are area effects and are under "Checked and fine".
- **How to see it:** as item 5. The specials and their designs are listed in `docs/LEVELS.md:270-281`.
- **Evidence:** `grep -n "DustWave\|ChartArrow" src/bosses/boss_sprites.ts`, then compare with
  `grep -n "case '" src/bosses/boss_specials.ts`.

## 7. Ballroom chandelier (prop, placeholder)

- **Expected art:** no key or path exists. The arena is "a mansion ballroom with a chandelier"
  (`src/bosses/broccoli_head/arena.ts:1-2`). The chandelier is part of the fight: "the chandelier
  showers one half of the arena at a time" (`broccoli_head.ts:20-21`).
- **Drawn today instead:** `drawChandelier()` runs every frame from `drawOverlay()`. It draws a line,
  two ellipses, seven candle rects and circle flames that light in phase 2
  (`src/bosses/broccoli_head/broccoli_head.ts:424-426`, `:438-449`). The sparks it drops do have
  art (`Spark`, `boss_sprites.ts:33`).
- **How to see it:** `?scene=boss:broccoli_head&mute`. It hangs at the top centre of the arena.
- **Evidence:** `sed -n 438,449p src/bosses/broccoli_head/broccoli_head.ts`

## 8. The Executive's chart-arrow mount (prop, placeholder)

- **Expected art:** no key or path exists. In phase 2 "he rides a giant red chart arrow above his
  wall" (`src/bosses/the_executive/the_executive.ts:16-17`).
- **Drawn today instead:** while `pose === 'ride'`, `drawArrow()` draws an 11-point polygon arrow
  under the boss sprite (`the_executive.ts:638-644`, `:646-649`). The ride pose is set at
  `:411, :498, :511, :518, :525`. During the `arrow_slide` strike, `boss_moves_sheet.png` row 35
  already shows him on a red arrow, and the polygon arrow is drawn under it as well.
- **How to see it:** `?scene=boss:the_executive&mute`. Land the fourth hit. He moves onto the arrow
  and the roof splits.
- **Evidence:** `grep -n "drawArrow\|pose = 'ride'" src/bosses/the_executive/the_executive.ts`

## 9. The Executive's flying tie (prop, placeholder)

- **Expected art:** no key or path exists. On the final hit "his tie flies off"
  (`the_executive.ts:30`).
- **Drawn today instead:** `FlyingTie.draw()` draws two polygons (`the_executive.ts:90-107`). It is
  spawned at `:560-563`. `hasTie = false` only changes the code-drawn fallback body
  (`:669`, `:714`). The sprite path never removes the tie from the boss.
- **How to see it:** beat The Executive (`boss:the_executive`). The tie flies during the slow-motion
  final hit.
- **Evidence:** `grep -n "hasTie\|FlyingTie" src/bosses/the_executive/the_executive.ts`

## 10. Wizard Academy candle (hazard, placeholder: holder and wax)

- **Expected art:** no key for the candle body. Only the flame has art: `PropSprite.flameStart`
  (24) plus 6 frames, cells 24-29 of `props_sheet.png` (`src/levels/objects/prop_sprite.ts:15`,
  `src/levels/objects/z2/candle.ts:182-185`). All six cells have pixels.
- **Drawn today instead:** the purple dish, gold rim, wax column, drip and wick are always rects and
  a line (`candle.ts:148-160`). The flame on top is the sprite.
- **How to see it:** `?scene=level:z2_wizard_academy/act1&mute`. The first candle is at x 2464
  (`Candle1` in `src/levels/data/z2_wizard_academy/act1.json`). Act 1 has 10 candles and Act 2 has 8.
- **Evidence:** `sed -n 148,160p src/levels/objects/z2/candle.ts`

## 11. Enchanted broom (prop, placeholder)

- **Expected art:** no key or path exists. The broom chase is a named zone feature
  (`docs/DESIGN.md:173`, `docs/LEVELS.md:145`, `:184`). In it, "an enchanted broom sweeps along the
  left edge (visual only)" (`src/levels/objects/z2/autoscroll_section.ts:7-8`).
- **Drawn today instead:** `Broom.draw()` draws a line handle, a polygon of bristles, a band rect
  and three spark rects (`autoscroll_section.ts:32-58`). It is created when the scroll starts
  (`:135-141`, on by default at `:69`).
- **How to see it:** `?scene=level:z2_wizard_academy/act2&mute` and run to the
  `AutoscrollBroomChase` trigger at x 8304 (`src/levels/data/z2_wizard_academy/act2.json`).
- **Evidence:** `sed -n 32,58p src/levels/objects/z2/autoscroll_section.ts`

## 12. Duelist cape (other: Sproto's back-slot Relic, placeholder)

- **Expected art:** no key or path exists. The zone accessories have sheets under
  `assets/sprites/<zone>/<name>/` (`docs/CONTRACTS.md:335-336`), but the cape does not. The general
  sprite contract is in `docs/CONTRACTS.md:321-329`.
- **Drawn today instead:** `Cape.drawCape()` draws two polygons and two trim lines, hung from
  `headPoint()` and swaying with speed (`src/player/cape.ts:45-61`). It shows whenever the Relic is
  equipped (`cape.ts:35-38`; `cape: back === ITEM_CAPE` at `src/hub/relic_loadout.ts:25`, `:94`). It
  stays visible in Ranked (`cape.ts:2-3`). It is attached to every Sproto
  (`src/player/visuals_setup.ts:20`).
- **How to see it:** in a hub session with the Duelist cape (`hpos_cape_duelist`) as the equipped
  back-slot item, enter any act.
- **Evidence:** `sed -n 35,61p src/player/cape.ts`

---

## Checked and fine

- **Every referenced file exists.** The literal paths are all on disk: the Sproto sheets and their
  `.json`, `anchors.json`, the hat, the sunglasses, `pills_sheet`, `remix_enemies`, `props_sheet`,
  `floor_hazards`, the waterfall, the three boss sheets, `boss_moves.json`, the emeralds and the
  Ticket Press art. So are the four `boss_arena.png` files and the zone backdrops, terrain and tiles.
- **Sproto and the Relic skins.** `sproto_sheet`, `golden_`, `nobu_` and `tidebreaker_sproto_sheet`
  are each 512×960 with the same 15 animations: idle, walk, run, jump, roll, spindash, airdash, skid,
  crouch, look_up, spring, hurt, dead, peelout and victory (`assets/sprites/common/sproto/*.json`).
  Every frame cell the JSON lists has pixels. That covers every state `wantedAnimation()` can ask
  for (`src/player/player_visual.ts:398-412`), and `dropdash` maps to `jump` there on purpose. Roll
  is a pixel copy of jump in all four sheets, which matches "Code derives … `roll`/`spindash` from
  `jump`" (`docs/CONTRACTS.md:331-332`).
- **Accessories.** The wizard hat and the sunglasses are 64×64 single frames.
  `anchors.json` has a `head` point for every frame of all 15 animations.
- **Enemies.** All 27 `PillSprite` rows have 6 filled cells (`pill_sprite.ts:11-18`). All 8 rows of
  `remix_enemies.png` (splitter, mini, orbit guard, shockwave pill, satellite, wave, split burst,
  warning) have 4 filled cells. The burrower uses `floor_hazards.png` row 3. Enemy projectiles use
  `PropSprite.bolt` and `PropSprite.paper`. Neon rows that are recolours of the base rows (same
  silhouette) are the design: "only the palette changes" (`src/levels/z4/neon_pills.ts:1-5`).
- **Bosses.** `bosses_sheet.png` has 32 rows (4 bosses × 8 poses × 6 frames), all filled.
  `boss_moves_sheet.png` has 36 rows for the 18 regular moves, all filled. `attacks_sheet.png` rows
  0-9 cover the 10 `attackArt` crops, the explosion (row 8) and the tornado (row 9).
- **Props, pickups and hazards.** Each `PropSprite` index used in code (0-3 and 6-50) has pixels.
  Cell 51 is empty and unused. Item boxes and their icons, springs, checkpoints, the goal sign,
  spikes, boosters, bumpers, roll tubes, ledges, books, bookshelves, stair treads, conveyors, doors,
  switches and the beam emitter all draw sprites. Lava, poison, eruptions, rams, mounts, outlets and
  shafts use `floor_hazards.png` rows 0-7.
- **Effects, drawn in code on purpose:** dust, the ticket sparkle, the capsule-half pop, the shield
  bubble, invincibility sparkles, the speed trail, the afterimage, telegraph markers, the weak-point
  flash and the time-focus tint. `docs/DESIGN.md:43-50` lists these as "Feel", not sprites.
- **Area specials.** `loom_columns`, `ink_seals`, `rail_burst` and `closing_bell` are tinted danger
  zones and pulses (`boss_specials.ts:261-289`, `:296-302`). They are effects, and no doc asks for
  art for them.
- **Set pieces in the zone style.** Crumble, timed and vanishing platforms are drawn in code by
  design (`src/levels/objects/setpieces/style.ts:1-6`), on top of the ledge sprites
  (`platform_base.ts:94-103`).
- **Dev-only fixtures.** The physics playground's dummy enemy, demo platform, demo conveyor and
  ticket (`src/levels/objects/playground/`) are only reachable with `?scene=playground:physics` in
  dev builds (`src/core/dev.ts:1-6`).
- **Old doc claims that are no longer true:**
  - "Relic skins … (tinted base until they exist)" (`docs/CONTRACTS.md:333-334`): all three skin
    sheets exist, so the tint fallback (`player_visual.ts:509-531`) does not run.
  - "Almost all art is drawn in code. The only image files are 3 tile atlases and the collectible"
    (`docs/test-lab-plan.md:87`): 78 PNGs are tracked under `assets/`, 16 of them under
    `assets/sprites/`.
  - The accessories "show the placeholders" (`qa/reports/00-full-qa.md:150`): both sheets exist.
  - The backdrop placeholders in `qa/reports/04-zone1.md:59, 75` and `qa/reports/09-zone2.md:68`
    are stale too, because the background files now exist. Backgrounds are not models.
  - `qa/checklists/06-art.md` ART-B1 and ART-D1 expect Godot `.tres` SpriteFrames, and ART-A8
    expects `tools/art/palettes/`. These are leftovers from the Godot version. The web port reads
    `<name>_sheet.json` (`player_visual.ts:14-20`). `tools/qa/art_check.py` and
    `tools/art/palettes/` do not exist. That is a QA-tooling gap, not missing sprite art.
  - "Later arrow signs need sprite art" (`docs/gameplay-improvement-plan.md:489-490`): no arrow-sign
    object exists in `src/`, so nothing is waiting for that art.

## Not checked, or judgment calls

- **The look of the art in game.** I did not run the game in a browser. I did not judge whether
  frames are on-model, well anchored or smooth. Only "has pixels" and "is not a byte copy" were
  checked.
- **Squashed poses.** Broccoli Head's low zip draws at 72 % height
  (`broccoli_head.ts:469`). The Executive's dash draws at 55 % height (`the_executive.ts:649`).
  These are transforms on real move frames, not missing frames. A dedicated duck or power-slide pose
  may be wanted, but no doc says so.
- **The Executive's "phone" check.** The code-drawn fallback holds a phone (`the_executive.ts:657`,
  `:686-689`). His exposed sprite row (`bosses_sheet.png` row 29) holds what looks like an open case.
  Whether that matches "while he checks his phone" (`the_executive.ts:6`) is an art call.
- **Shared frames inside boss poses.** In every boss's block, frame 5 (column 4) of the wind-up and
  strike rows is a byte copy of frame 5 of the travel row. Frame 5 of the recovery and exposed rows
  copies the idle row. I did not check how visible this is in play.
- **Code-drawn parts on objects that have sprites:**
  - the diagonal spring's wedge (`src/levels/objects/spring.ts:176-182`)
  - the dropper and lantern chain (`src/levels/enemies/dropper.ts:164-171`)
  - the conveyor's belt top and rollers (`src/levels/objects/z3/conveyor.ts:71-92`)
  - the breakable wall's cracks (`src/levels/objects/breakable_wall.ts:183-188`)
  - the beam emitter's lens and beam (`src/levels/objects/z3/security_beam.ts:150-162`)
  - the staircase runes (`src/levels/objects/z2/shifting_staircase.ts:80-83`)

  These read as details or effects, and no doc asks for art for them.
- **Structural pieces drawn in code:** the boss-arena gates (`src/bosses/arena.ts:131-138`) and The
  Executive's rooftop platforms (`src/bosses/the_executive/rooftop.ts:135-160`). They act as
  terrain. Boss-arena terrain colours are called placeholders in `src/bosses/arena.ts:20-21`, but
  terrain is not a model and was not audited.
- **Unused art.** `pills_sheet.png` row 15 (a purple pill on legs) has frames, but no `PillSprite`
  key points at it.
- **Out of scope:** the cutscene stills in `docs/cutscene-art/` (27 planned; `art/cutscenes/` holds
  only `.gitkeep`; nothing in `src/` loads them) are illustrations, not models. Deathbot is deferred
  (`src/story/defaults.ts:21`), and no code draws or loads him. Hub-side Relic art in
  `metaverse-hub` was not checked.
