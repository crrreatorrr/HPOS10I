# System contracts

How the parts of HPOS10I talk to each other. Every agent builds against this
file. Owned by the lead; agents request changes in their report.

## Ownership

Each agent works on its own branch and only touches its own folders.

| Owner | Folders |
|---|---|
| Lead | `package.json`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `index.html`, `public/`, `.github/`, `src/main.ts`, `src/runtime/`, `src/core/`, `src/hub/`, `src/levels/content.ts`, `src/levels/scenes.ts`, `docs/`, `README.md`, `AGENTS.md`, `tools/lead/`, `tests/core/`, `tests/hub/`, `tests/gameplay/`, `tests/helpers/` |
| Physics agent | `src/player/`, `src/camera/`, `src/terrain/`, `src/levels/playground/`, `tests/physics/`, `tests/player/` |
| Level agent | `src/levels/` (except the lead's files above), `tests/levels/` |
| Boss agent | `src/bosses/`, `tests/bosses/` |
| Art agent | `assets/`, `tools/art/`, `prompts.md` |
| UI/audio agent | `src/ui/`, `audio/`, `ui/font/`, `tests/ui/` |
| QA agent | `qa/`, `tools/qa/`, `tests/qa/` |

Other agents' folders are **read-only** to you. The QA agent reads
everything and changes nothing outside its folders: bugs go back to the
owning agent. If you need a shared-file change (a physics constant, an input
action, a runtime feature, a collision layer, a change to this file), do not
edit it: write a local fallback marked `// LEAD-REQUEST` and list the request
in your final report.

## Conventions

- **TypeScript** (strict, ES2022 modules), built by Vite, tested by Vitest.
  No game engine and no runtime dependencies: the runtime in `src/runtime` is
  ours. Two-space indent, single quotes, semicolons, no `any`.
- **Resolution:** 424×240 game pixels, 1 unit = 1 pixel, y points down.
  The canvas fills the safe area of the window: what no notch, corner or home
  bar covers (one axis edge to edge, the page colour in the spare bars, never
  stretched or cropped). Integer scaling on desktop when it fills at least 97%
  of that, else fractional (always on touch). `Viewport` (`src/ui/viewport.ts`)
  measures the page's body, which `index.html` stretches over what is visible
  now (`100dvh`), and reads it again until it settles after a phone turns or a
  browser bar slides; everything placed against the canvas reads
  `Viewport.metrics` and follows `Viewport.changed`. The page never zooms,
  scrolls, bounces or selects under a finger (`index.html`,
  `src/ui/page_guard.ts`); the windows made of HTML keep their scrolling and
  typing. Every menu has FULL SCREEN where the browser offers it (some phones
  never do); in touch mode it also asks the phone to stay sideways.
  Nearest-neighbour everywhere; positions are rounded to whole pixels when drawn.
- **Drawing rate:** one picture per frame, at most 60 a second in LIGHT
  graphics (`tree.pacer`). Ticks never depend on it.
- **Physics tick:** fixed 60 Hz (`physicsProcess(delta)`). Gameplay speeds in
  public APIs are **pixels per frame** (classic units). Convert with
  `speed()` / `accel()` / `frames()` from `src/core/physics_constants.ts`.
  Rendering interpolates between ticks; teleports call
  `resetPhysicsInterpolation()`.
- **Physics constants:** read `Tuning.physics` every tick; never cache a
  value. Never hard-code a value that belongs there
  (`src/core/physics_constants.json`, reloaded live by the dev server).
- **Missing pieces never crash.** `assetImage(path)` returns null until an
  image loads or when it doesn't exist: draw the placeholder then. A stage
  missing from the scene registry falls back to the dev menu (unbuilt stages,
  dev only); a stage that fails to load (its chunk or level data) halts the
  game with the "Something broke" panel and RETRY (crash source `load`).
- **What ships:** `src/` (and `audio/`, `assets/`, `ui/font/src/`,
  `public/`). `tests/`, `tools/`, `qa/` and
  `docs/` never ship (`tools/qa/web_check.mjs` fails the build if they do).
- **Placeholders:** until art is approved, draw simple shapes in `draw(g)`.
  Keep them readable and on-model (docs/DESIGN.md): Sproto blue and yellow,
  enemies as pill robots, hazards orange, springs yellow and red, tickets gold.

## Runtime (`src/runtime`)

- `Node` / `Node2D` / `CanvasLayer` (`node.ts`): children, groups, meta,
  `queueFree()`; hooks `enterTree()`, `ready()` (children first),
  `physicsProcess(dt)` and `process(dt)` (tree order, parents first;
  `processPriority` lower runs earlier), `input(ev)` (menus; the scene before
  the overlays, but a higher `inputPriority` before both) and `draw(g)`.
  `Node2D`: `position`, `globalPosition`, `rotation`, `scale`, `zIndex`,
  `zAsRelative`, `visible`, `modulate`, `showBehindParent`, `topLevel`,
  optional `cullRect()`. `ProcessMode` decides what runs while paused.
- `tree` (`tree.ts`): the scene tree and main loop: `physicsStep()`,
  `processStep()`, `advance(n)` (tests), `changeScene()`, `callDeferred()`,
  `getNodesInGroup()`, `paused`, `timeScale`, `hitStop(ticks)`, `camera`.
  `suspended` stops the whole loop, ALWAYS nodes and input included, and
  changes no state (the feedback window, `ui/feedback.ts`).
- `crashGuard` (`crash_guard.ts`, `tree.crash`): the main loop always
  reschedules; a frame that throws stops its remaining ticks and is counted.
  `CRASH_HALT_FRAMES` failures in a row (or a boot failure) halt the game and
  show the "Something broke" panel (`crash_panel.ts`); so does a scene that
  fails to load (`report(err, 'load')`, RETRY). Window `error` /
  `unhandledrejection` are counted but only extend a streak that a failing
  frame started; browser noise and other origins' scripts are ignored, and
  the events are never `preventDefault`-ed. The guard writes at most
  `CRASH_LOG_LIMIT` console lines and hands each new frame error once to
  `reportError`, so page-error checks still see it. `onCrash(fn)` is the hook
  for an opt-in crash reporter; nothing is sent anywhere by default.
- `PhysicsWorld` (`physics.ts`, `tree.physics`): `StaticBody2D`,
  `AnimatableBody2D`, `Area2D` with rectangle, circle and polygon shapes on
  collision layers. Rays (`intersectRay`) only hit surfaces facing them;
  tile edges shared by neighbours are merged away; moving bodies are seen by
  rays where they were at the end of the last tick. `intersectPoint` for
  point queries. Areas report `areaEntered` / `areaExited` once per tick.
- `Input` (`input.ts`), `Gfx` (`gfx.ts`), `Fonts` (`font.ts`), `Color`,
  `Vec2`, `Rect2`, `Signal`, `Rng`, `assetImage` / `assetUrl`.

## Collision layers

| Bit | Name | Used for |
|---|---|---|
| 1 | `TERRAIN_SOLID` | Ground/walls/ceilings on both paths |
| 2 | `TERRAIN_PATH_A` | Solid only while the player is on path A |
| 3 | `TERRAIN_PATH_B` | Solid only while the player is on path B |
| 4 | `TERRAIN_TOP_ONLY` | One-way platforms (land from above only) |
| 5 | `PLAYER` | Player hitbox area |
| 6 | `ENEMIES` | Enemy hurtboxes |
| 7 | `OBJECTS` | Tickets, springs, boosters, checkpoints, goal sign, item boxes |
| 8 | `HAZARDS` | Spikes, projectiles, crushers |
| 9 | `BOSS` | Boss body and weak point |

Use `Layers` (`src/core/layers.ts`) instead of numbers. Terrain is static
geometry: the tile layer (`TileLayer`) and `CurveTerrain` pieces. The player
never resolves collisions generically; it raycasts against bits 1–4.
Objects, enemies, hazards and bosses **detect the player** with their own
area (mask bit 5) and call the player API below.

## Core (`src/core`)

| Name | What other code may use |
|---|---|
| `GameState` | **Signals:** `ticketsChanged`, `scoreChanged`, `livesChanged`, `checkpointReached`, `levelCompleted`, `levelStarted(zone, act)` (fresh attempts only), `emeraldWon(zone, act)`. **Fields:** `tickets`, `score`, `lives`, `levelTime` (the HUD's act clock: seconds, physics-ticked, rewound to the checkpoint's time by a death or RESTART), `attemptTime` (the honest clock since `startLevel`, never rewound; best times and ranks use it), `cleanRun` (false after a death or a checkpoint restart), `chain` (enemies popped since Sproto last touched the ground), `timerRunning`, `checkpointPosition`, `zoneId`, `act`, `emeralds`, `emeraldJustWon`. **Methods:** `addTickets`, `loseTickets`, `addScore`, `chainScore` (100, 200, 400, 800, then 1000 per enemy of an air chain), `resetChain`, `addLife`, `payBox` / `isBoxPaid` (an item box pays its score and life once per act and run; neither restart takes them back), `setCheckpoint` (also notes the score, for RESTART), `completeLevel`, `hasEmerald`, `emeraldCount`. `startLevel`, `restartFromCheckpoint`, `resetGame` and `loseLife` belong to SceneRouter. |
| `Emeralds` | One per act of every zone (8). `Emeralds.NAME` is the display name: a director-approved exception to the originality guardrails, allowlisted for one line of `src/core/emeralds.ts` only, so always show it through `Emeralds.NAME` and never write the word elsewhere. `icon(small)`, `total()`, `allKeys()`, `key()`, `isEmeraldAct()`. |
| `SceneRouter` | `goTitle()`, `goZoneSelect()`, `startZone(id, stage)` (from the title it begins a new run: fresh lives and score), `nextStage()`, `respawn()` (takes a life, except in free scenes), `restart()` (from the checkpoint, with the score it was reached with), `restartAct()` (the whole stage as a fresh attempt, lives kept, the score of the act start; neither restart pays the same enemy or the 100-ticket life twice, while a death keeps the score and costs a life), `retryStage()` / `canRetryStage()` (after a game over: a fresh game at the same stage), `openScene(id)`, `inGameplay()`, `currentZone()`; `zoneId`, `stage` (1-based; the boss is acts + 1), `freeScene`, `currentId`; `stageStarted`, `sceneChanged`. Only the first scene change per frame takes effect. While the next act or arena loads, the one being left stands still. |
| `Scenes` | The scene registry: `register(id, factory)` (factories may be async), `exists`, `ids`. Menu ids: `main` (dev menu), `title`, `zone_select`, `game_over`, `ending`. Stages: `level:<zone>/<act>`, `level:test_zone`, `boss:<id>`, playgrounds `playground:<name>`. |
| `ZoneRegistry` | `allZones(includeTest)`, `getZone(id)`, `stagePath(id, stage)` (a scene id), `nextZoneId(id)`, `isReleased(id)`. Zone: `id`, `name`, `acts`, `boss`, `accessory`, `music`. |
| `Tuning` | `physics: PhysicsConstants`; read it every tick. |
| `Settings` | Player options: `extraMoves`, `itemBoxes`, `comfortMotion`, `screenShake`, `speedEffects`, `ghost`, `muted` (`SettingsData`), `graphics` (`'auto'`, `'full'` or `'light'`), and volume steps `volMaster`, `volMusic`, `volSfx` (0–10, `VolumeSettings`); `Settings.volumes()` gives 0–1 levels for `Audio.setVolumes`. A damaged or unknown saved value is its default. |
| `Graphics` (`src/ui/graphics.ts`) | What GRAPHICS means now: `Graphics.light` is true when decoration is cut down. Only `draw()` code and purely visual nodes may read it, never anything that moves, scores, times or uses a shared random generator (`tests/ui/phone_graphics_ticks.test.ts` compares both modes tick by tick), and hazards, enemies, tickets and telegraphs never depend on it. LIGHT leaves out two of the four backdrop layers, the afterimage, the speed lines, most dust, the specks of sparkles and explosions, and drawing above 60 fps. AUTO is FULL on a computer; on a phone it starts from the memory and cores the browser reports and then follows the frame times of steady play, changing at most twice in a visit. `Graphics.label()` is the row's text, `AUTO (LIGHT)`. |
| `Controls` | Controller settings (`src/core/controls.ts`, saved as `hpos10i/controls.json`): `bindKey` / `bindButton` (the action's first key or button; taken from another action, or swapped when it was that action's only one), `stepDeadzone`, `resetDefaults`, `load` (gives back exactly what was saved, Esc on pause included; a save that puts one key or button on two actions loads the defaults for its keys or its buttons). Remappable: move, jump, pause, focus. The `ui_*` actions, Esc, F keys, Tab, N and the pad's B and Home are fixed. It rewrites `KEY_BINDINGS` / `PAD_BUTTONS` through `applyBindings()`, before any action exists: nothing past the input layer changes. No vibration (the game never vibrates the pad). |
| `Audio` | `play(id, { x, y })`, `loop(key, id, opts)` → handle with `setPos(x, y)`, `playSfx(name)`, `playMusic(name)`, `stopMusic()`, `setVolumes`, `setMuted`, `ambience`, `director`; `unlock()` creates the context on the first gesture (see Audio). |
| `Dev` | `args` (URL options), `play(timeline)`, `sendAction(action, pressed)`. |
| `Difficulty` | See "Difficulty". |

**Input actions** (`src/runtime/input.ts`, bound by physical key position):

| Action | Keyboard | Gamepad (standard mapping) | Notes |
|---|---|---|---|
| `move_left` / `move_right` | Left/Right, A/D | D-pad, left stick | stick threshold 0.45 |
| `move_up` / `move_down` | Up/Down, W/S | D-pad, left stick | threshold 0.75, so 45° diagonals read as horizontal |
| `jump` | Z, X, C, Space, K | A, B, X, Y | |
| `pause` | P, Enter, Esc | Start | |
| (feedback window, not an action) | N twice | | |
| `focus` | F | LB, RB | Time Focus (Duelist cape) |
| `debug_overlay` | F1 | | |
| `ui_*` | arrows, Enter, Space, Esc | D-pad, left stick (0.5), A, B | menus |

"Just pressed" is per consumer clock: the first physics tick after a press
(gameplay), or the first rendered frame (menus). Key and gamepad button names
in UI text come from the bindings (`InputHints.actionKeys` / `padKeys`), never
hard-coded. Esc (`pause` + `ui_cancel`) only ever goes back, closes or pauses:
the title ignores it, while P, Enter and a gamepad's Start start the game.

The table lists the defaults; the player can remap the gameplay rows in
CONTROLS (`Controls`, below). Esc while the browser is in full screen is the
browser's (it leaves full screen) and never reaches the game.

**Gamepads** (`src/runtime/gamepad.ts`, the hub's shared controller
convention): every connected pad is polled once per rendered frame, so
hot-plug works at any time and any pad drives the single player. Triggers
count above 0.5 and Home is never read. The left stick has a 0.2 radial
deadzone by default (0.1 to 0.7 in CONTROLS; above 0.45 it makes the stick
need a longer push); the thresholds above apply to the raw axis on top of it (movement
is digital). **Latch on connect:** whatever is held when a pad appears (page
load, arriving from the hub, reconnect) is ignored until released, so the
hub's confirm press never reaches the title. Unplugging releases what that
pad held. In menus B is `ui_cancel` and wins over its jump binding: it goes
back, and on the pause list it resumes. Start opens and closes the pause
menu; on a `cancelOnPause` menu (the zone select) a gamepad's Start chooses,
as Enter does, instead of going back. Menu auto-repeat is `MenuList`'s
(0.4 s, then every 0.09 s) for every device. View and the stick clicks are
unused (no secondary screen).

**Dev URL options:** `?scene=<id>`, `?zone=<id>&stage=<n>`, `?inputs=<name>`
(a timeline from `tests/**/inputs/`, dev server only, or a URL), `?dev`
(dev menu), `?touch`, `?overlay` (F1 open), `?mute`, `?start=<x>` and
`?accessory=<id>` (physics playground). Input timeline:
`{"events": [[frame, action, pressed], ...]}`; frame 0 is the first tick the
target scene runs. `window.hpos` exposes the tree, router and state for bots
and the smoke test.

## Player (`src/player`)

`Player` (`player.ts`), in group `player`. Its hitbox is an `Area2D` on
layer 5. Public API (pixels per frame, Physics Guide degrees):

```ts
static fromArea(area): Player | null
groundSpeed; velocity; groundAngle; grounded; collisionMode; state; facing
// state: 'idle' | 'run' | 'skid' | 'jump' | 'roll' | 'spindash' | 'spring' | 'hurt' | 'dead' | 'peelout'
stateChanged; hurtTaken; died; shieldLost
isAttacking()          // jump/roll/spindash, or invincible: touching an enemy destroys it
isInvincible()
hurt(sourcePosition)   // shield absorbs it; else knockback, scatter tickets, or die at 0
kill()                 // pits, crush, time over
bounceOff(targetY, reverseX = false)   // bosses pass reverseX = true
launch(velocity)       // springs; not attacking
pushGround(speed, lockFrames = 16)     // horizontal springs, boosters
setControlLock(n); setCollisionPath(p); freeze(b); playPose(p); respawnAt(pos)
clampRect              // non-empty: kept inside (autoscroll); crushed against a wall = kill()
collisionPath; controlLock; crouching; spindashCharge; getRadii(); canCollectTickets()
moves                  // power-ups: give('shield'|'speed_shoes'|'invincibility'), shield,
                       // speedShoesFrames, invincibilityFrames, peelOutCharge()
```

The player reads `SceneRouter.currentZone().accessory` (`''`,
`'wizard_hat'`, `'sunglasses'`) for the accessory overlay. Visuals and the
ticket scatter attach through `PlayerHooks` (`visuals_setup.ts`).
Scattered tickets and placed tickets both call `GameState.addTickets(1)`,
`Audio.playSfx('ticket')` and `Effects.ticketSparkle(at, parent)`.

**Extra moves** (`moves.ts`): drop dash, charge run, shield bounce and the
jump assist (a late jump up to 5 frames after the ground step loses the floor,
never slower than the rise it starts from and never cut below it, and none
after a spring launch;
an early jump buffered up to 6 frames before landing; on one air press the
shield bounce comes first, then a held drop dash, then the buffered jump), with
the player's option on and never in Ranked. With them off, the physics are
exactly the classic model (docs/PHYSICS.md); the tests run that way.

Sound: a `PlayerAudio` child (`player_audio.ts`, beside `PlayerEffects`) reads the player's
public fields each physics tick and drives the speed loops (wind, roll), the spindash rate,
landings and skids through `Audio.play` / `Audio.loop`.

## Terrain (`src/terrain`)

- `CurveTerrain` (static body): collision and placeholder visuals for a
  loop arc, quarter pipe, ramp, free curve or block; path layer (both / A /
  B) and top-only.
- `PathSwitcher`: sets the player's path when his centre crosses it.
- `TerrainLoop` (`loop.ts`): a ready-made loop with its switchers and the
  `LoopGuard`. Levels set the radius.
- `TileLayer` (`src/levels/common/level_nodes.ts`): 16×16 terrain tiles
  from the zone tileset (`src/levels/data/tilesets/<zone>.json`, atlas
  `assets/tiles/<zone>_tiles.png`), merged collision edges,
  pre-rendered 256 px chunks.

## Moving terrain

- Moving platforms and solids extend `MovingBody`
  (`src/levels/common/moving_body.ts`) on the terrain bits, move only in
  `physicsProcess` by calling `moveTo()` every tick, and expose
  `platformDelta()` (having it marks a body as moving terrain).
- The player is carried by the body's motion over the last tick while
  standing on it; ground speed is never changed. A jump of more than 64 px in
  one tick is a reset and doesn't carry him.
- **Lift-off:** a platform that drops faster than his sink speed + gravity +
  4 px in one tick leaves him falling.
- **Conveyors:** a static terrain body with meta `conveyor_speed` (px/frame,
  + is right) adds it to his motion while grounded on it.
- **Crushing:** `kill()` when his centre is inside a moving body; when the
  free span between the nearest solids (one of them moving) is shorter than
  his hitbox by more than 1 px (38×18 standing, 28×14 rolling); or a
  platform lifts him into a ceiling. Touching is never a crush. Crushers
  telegraph for `Difficulty.telegraph(base, local)` (never under 0.35 s).
- Level-building rules (QA-measured): descending ridden platforms ≤ 6
  px/frame; leave ≥ 39 px vertical (≥ 29 in roll tunnels) and ≥ 19 px
  horizontal clearance where crushing isn't intended; conveyors show their
  direction; one-way moving platforms use `TERRAIN_TOP_ONLY`; never a
  checkpoint or PlayerStart on a moving platform.

## Camera (`src/camera/game_camera.ts`)

`GameCamera`, in group `game_camera`, follows the `player` group.

```ts
static current(): GameCamera | null
setLevelBounds(rect); lockTo(rect, seconds = 0.5); unlock(seconds = 0.5)
startAutoscroll(speedPxPerSecond); stopAutoscroll()
shake(strengthPx, seconds)   // off when Settings.screenShake is off
viewRect()
```

## Levels (`src/levels`)

- Every act scene's root is a `LevelRoot` (`common/level_root.ts`) with
  children `PlayerStart` (marker), `Bounds` (camera limits; below its bottom
  edge = death pit), and any structure for `Terrain`, `Objects`, `Enemies`.
  `LevelRoot` spawns the player (at the checkpoint if any), the camera, the
  HUD (`LevelHooks.hud`) and the backdrop (`LevelHooks.backdrop`); kills him
  below Bounds; after `Player.died` (about 1 s after `kill()`) waits about 1 s
  more and calls `SceneRouter.respawn()` once. After the goal sign or a boss
  it shows the tally (`LevelHooks.tally`, signal `finished`), then
  `SceneRouter.nextStage()`. `progressAt(x)` (0 at PlayerStart, 1 at the
  goal), `completeLevel()`, `getBounds()`, `LevelRoot.find(node)`.
- Level data: `src/levels/data/<zone>/<act>.json`, a node list with typed
  values, one node (or one row of tiles) per line. It was converted once from
  the original scene files and is now the source of truth.
  Node types are registered by their original scene path in
  `LevelTypes.register(key, factory)` (`common/level_loader.ts`); new types
  use `hpos://...` keys. A type implements `applyProps(p: Props)`.
  New acts can be written in code with the level builder
  (`src/levels/builder/`).
- Act sound: the `level_audio` hook (`common/level_audio.ts`, in `LevelHooks.afterReady`) sets the
  ambience bed, emitters and sweeteners and reports death, goal and low health to `Audio.director`.
- Added to every act at runtime (`src/levels/content.ts`): item boxes along
  the route (off in Ranked and by option), the 10:00 time limit, impact feel.
- Teaching prompts: a `PromptZone` (`hpos://objects/prompt_zone`; props
  `prompt`, `width`, `height`, `on_entry`) calls `Prompts.show(key)`
  (`src/core/prompts.ts`) when Sproto enters it (`on_entry`) or stands in it
  under 1 px/frame for 60 frames. The HUD draws the line for 5 s, worded from
  the bindings of the device in use (`src/ui/hud/prompt_line.ts`). Each key
  shows once per run (cleared by `GameState.levelStarted`). Text only.
- Backdrop: 4 parallax layers (scroll 0.1 / 0.3 / 0.6 / 0.9) from
  `assets/backgrounds/<zone>/1_far.png` … `4_near.png` when they exist,
  placeholder layers drawn in code otherwise.
- Enemy base: `Enemy` (`enemies/enemy_base.ts`). On contact, if
  `player.isAttacking()` the enemy dies (`enemy_pop`; +100 score, or the
  chain score when popped in the air: `GameState.chainScore()`) and calls
  `player.bounceOff(y)`; otherwise `player.hurt(position)`.

## Difficulty (`src/core/difficulty.ts`, `docs/LEVELS.md`)

Every act is built to the curve in docs/LEVELS.md. `Difficulty.current()`
gives D (0 for the test zone, 1..8 across the acts; a boss its own value).
Enemies and bosses scale with `speedMult()`, `intervalMult()` and
`telegraph(seconds)` at their local difficulty
`Difficulty.local(LevelRoot.progressAt(x))` (the `Enemy` helpers
`moveSpeed`, `intervalFrames`, `telegraphFrames` do it). Never hard-code a
per-zone speed. `Enemy.tier` feeds QA's lint. Bosses read
`Difficulty.boss(zoneId)`.

## Bosses (`src/bosses`)

`Boss` (`boss_base.ts`): 8 hits, phases, hit flash, 1–2 s invincibility
after each hit, speed-up after hits 4 and 6, a telegraph before every attack,
the defeat sequence. Weak point area in group `boss_weak_point`, harmful
body in group `boss_body`; hitting the weak point while attacking counts and
calls `player.bounceOff(y, true)`. Signals `hitTaken(hitsLeft)`,
`phaseChanged(phase)`, `defeated`. Audio depends on these and on `exploded`,
`telegraphStarted(id)`, `attackStarted(id)` and `weakPointOpened`: a `BossAudio` child
(`boss_audio.ts`) turns them into sounds and `Audio.director` calls. Each arena (`boss:<id>`) is a `LevelRoot`
that locks the camera on entry and, on defeat, opens the gate and shows the
tally.

## Art (`assets/`)

- Sprites: `assets/sprites/<zone_id>/<name>/`, `<zone_id>` = `common` for
  shared ones.
  - `<name>_sheet.png`: 64×64 cells, one animation per row, nearest filter,
    lossless. Optional `<name>_sheet.json`:
    `{"cell": 64, "animations": {"run": {"row": 1, "frames": 4, "fps": 12, "loop": true}}}`.
    Without it the rows are `idle`, `run`, `jump`, `hurt`.
  - `anchors.json`: optional per-frame points (`head` for accessories).
- Sproto: `assets/sprites/common/sproto/sproto_sheet.png`; the feet's centre
  sits at (32, 60) in each cell. Code derives `walk` from `run`,
  `roll`/`spindash` from `jump`, `dead` from `hurt`. Relic skins:
  `golden_sproto_sheet.png`, `tidebreaker_sproto_sheet.png` (tinted base
  until they exist).
- Accessories: `assets/sprites/z2_wizard_academy/wizard_hat/`,
  `assets/sprites/z3_capital_mansion/sunglasses/`.
- Backgrounds: `assets/backgrounds/<zone_id>/1_far.png` … `4_near.png`.
- Terrain materials: `assets/terrain/<zone_id>/fill.png`, `top.png`,
  optional `side.png` (read by `CurveTerrain`).
- Raw generations go in `_raw/` folders (git-ignored).

Zone ids: `test_zone`, `z1_retro_rush_hills`, `z2_wizard_academy`,
`z3_capital_mansion`, `z4_neon_rush_remix`, `common`.

## Audio (`src/core/audio.ts`)

Design: `docs/audio/SOUND_ARCHITECTURE.md` (spec status: `docs/audio/SPEC_GAPS.md`). Web Audio.
The `AudioContext` is created inside the first key press, click, tap or gamepad press
(`Audio.unlock()`, in a try/catch: a context that fails leaves the game silent). Every call is safe
before that, in node tests and with an unknown or pending id (a silent no-op).

- **Sound bank:** `audio/sound_manifest.json` (`{ version: 1, sounds: Entry[] }`, typed in
  `src/core/audio_manifest.ts`): `id`, `bus` (`sfx`, `ui`, `music`, `ambience`), `group`, `files`
  (every variant `<id>_01`, `<id>_02`… in both formats), `variants`, `loop`, `priority`,
  `maxInstances`, `gainDb`, `pitchJitter`, `scope`, `status`, `legacy`, and for music `bpm`,
  `beatsPerBar`, `bars`; optional `loopSeconds`, `duck` (`"impact"`, `"voice"` or
  `{ db, holdMs? }`; the old `{ db, ms }` is still read), `minGapMs`, `fallback`, `pending` (not
  generated yet: plays its legacy file, its `standIn` or nothing) and `standIn`. Ids start with
  `sfx_`, `ui_`, `stg_` (stingers), `mus_` or `amb_`. The build strips `source` and `triggers`.
  The manifest belongs to the audio lead: other agents request ids. After regenerating, run
  `node audio/tools/patch_manifest.mjs audio/sound_manifest.json`. The duck table in
  SOUND_ARCHITECTURE §2.10 must match the manifest (`tests/core/audio_duck_table.test.ts`).
- **Files:** `audio/sfx/`, `audio/music/`, `audio/ambience/`; every file is Ogg (Vorbis for the kept
  files, Opus for the new ones) plus an AAC `.m4a` twin. Ogg is used only where `canPlayType`
  accepts both Vorbis and Opus; a file that fails to decode is retried in the other format.
- **Legacy names still work:** the 28 SFX (`jump`, `roll`, `spindash_charge`, `spindash_release`,
  `skid`, `ticket`, `ticket_loss`, `hurt`, `death`, `spring`, `booster`, `break_wall`,
  `enemy_pop`, `checkpoint`, `goal_sign`, `boss_hit`, `boss_explode`, `boss_telegraph`,
  `enemy_telegraph`, `one_up`, `menu_move`, `menu_select`, `pause`, `tally_tick`, `emerald_get`,
  `item_box`, `shield`, `power_up`) and 9 tracks (`title`, `zone_select`, `z1`…`z4`, `boss`,
  `act_clear`, `game_over`) map to the entry whose `legacy` names them; the old file is the
  fallback when the new one is missing or fails. `Audio.history` records the called name and the
  entry's legacy name.
- **API:**
  - `Audio.play(id, { x?, y?, pan?, rate?, gainDb? })`: `x` pans by screen position; `x` with `y`
    also sets the distance rolloff and low-pass from the camera centre (enemy and world sounds).
    `soundAt(at, extra?)` (`src/levels/common/sound_at.ts`) builds `{ x, y }` for event sounds;
    per-tick callers keep their own options object. `Audio.playSfx(name)` = play.
  - `Audio.loop(key, id, { gainDb?, rate?, x?, y?, fadeIn?, lowpassHz? })` → `LoopHandle
    { setRate, setGain, setPos(x, y?), setX, setLowpass, stop, active }`. The same key returns the
    live handle; it is a no-op handle until the sound is loaded, so owners call it every tick and
    stop it in `exitTree`. The engine places a loop only at start and on `setPos`, so a moving
    source calls `setPos` every tick. `Audio.stopLoop(key, fade?)`.
  - `Audio.playMusic(name)`, `stopMusic()`, `currentMusicName()`; `Audio.setVolumes({ master,
    music, sfx })` (linear 0–1, gain v²), `getVolumes()`; `setMuted`/`isMuted`;
    `Audio.ambience.{setBed, emitter, sweeteners, clear}`.
  - `Audio.director.{setStage, bossApproach, bossIntro, bossPhase(n, desperate), bossFinalBlow,
    tapeStop, bossExploded, playerDied, goal, setLowHealth, fadeAll, duck(db, ms, sting?)}`,
    `softTension` (set from the comfort motion setting by `main.ts`), `state`, `log`,
    `transitions`. `director.onTransition` belongs to the engine (the audio log and the final-blow
    dip): do not replace it.
  - `attach`, `unlock`, `setView`, `tick` belong to `main.ts`; `loadScopesFor` and
    `unloadStageScopes` to `SceneRouter`.
  - `Audio.debugState()` and, under the test hooks, `window.hpos.audio`. `?audiolog=1` keeps
    `window.__audioLog` (`{ t, from, to, reason }`: director and context state changes).
- **Boss sound signals** (`src/bosses/boss_base.ts`, heard by `BossAudio`):
  `soundCue(key, x, y)` from `Boss.sound(key, at?)`, and `strikeSpawned(id, x, frames, y)`. Both
  are sound only; nothing in a fight depends on them.
- **Buses:** sfx, music, master, ambience, ui, loops, music duck, npc (non-player effects) in that
  `createGain` order, a master limiter (−6 dB, 8:1, knee 0, 3 ms, 250 ms); optional nodes only
  where the context has them.
- **Scopes:** `boot` (the two menu sounds, before the gesture), `gesture` (at unlock; tracks load on
  request), `music`, `zone:<id>`, `level:<zone>`, `level:<zone>/<act>`, `level:*`, `boss:*`,
  `boss:<id>` (loaded by `SceneRouter.loadStage`, unloaded when another stage or the title/ending
  loads; arenas load `level:*` too).
- **Music:** the director (`src/core/music_director.ts`) changes zone and menu tracks on the next
  bar (a 1.5 s crossfade without tempo data), gives each boss its own p1/p2 pair
  (`mus_boss_<id>_p1|_p2`, shared `mus_boss`/`mus_boss_p2` as the fallback;
  `AUDIO_CONFIG.perBossThemes`), swaps p1 → p2 on a bar with a 0.4 s crossfade, and applies the
  death, low-health, goal, final-blow, pause and duck modifiers. Mix constants live in
  `src/core/audio_config.ts`.

## UI (`src/ui`)

| Screen | |
|---|---|
| Title (`title`) | The Ticket Press opens on the stage last played this visit, else on the newest open one (after the furthest cleared); on Zone 1 Act 1 for a new player or once everything is cleared. Left/right browse the course roll, up/down select the lever or utility switches, and jump (not the pad's B, which is cancel only), Enter, P or Start activates the focused control. A pointer must press and release on the same control. Settings includes controls, fullscreen where available, RIVAL after GHOST on Zone 1 Act 1's ticket while the hub has ghosts, ITEMS while it has items, and SIGN IN while `HubClient.canSignIn`; the rows that leave the screen (MAIN MENU on the zone select, SIGN IN, BACK) come last. After a sign-in the title may ask once whether this browser's progress goes into the account (`import_question.ts`); no other screen does. The footer shows the one-line parody disclaimer. |
| Zone select (`zone_select`) | Uses the same press. Each of the four zones has two act tickets and a boss ticket. Locked tickets show their unlock condition. The lever calls `SceneRouter.startZone()` only for a released, available, unlocked stage. The paper and footer show the selected stage, best time, rank and emerald status. Existing progress, legacy unlocks and boss practice rules apply. Settings includes the available Relic skins. Cancel returns to the title. |
| HUD | Score, time, tickets, lives, power-ups; speed lines; the teaching prompt line; under the counters, for the first 5 s of an attempt against a chosen rival, his name and time (`rivals/race_words.ts`), or that he is not in this race |
| Pause menu | During gameplay, pause freezes the simulation and opens a three-row paper strip. Resume, Settings and Leave Act appear first. Further pages offer checkpoint restart, full act restart, hub exit, controls, feedback and browser fullscreen. Leaving the run (hub exit, main menu, or SIGN IN) requires confirmation; the note under the question says the act's tickets are not banked, or, once the stage is cleared, what became of them (`HubClient.clearedTickets()`). Settings shares the paper and machine controls with Pause and includes a move guide for the active input device. SETTINGS also has SKIN (with two or more Relic skins; left/right on the pause list does the same) and DEBUG OVERLAY (F1), so touch reaches them, and SIGN IN while `HubClient.canSignIn`, so a gamepad reaches it. |
| Controls (`controls/controls_screen.ts`) | Global overlay any menu opens over itself (title, zone select, pause, game over): per action, its keys and pad buttons; choose one and press the new key or button (Esc, B, a tap or 8 s cancel); stick deadzone; RESET TO DEFAULTS; BACK, plus MAIN MENU / HUB as the menu under it offers them, and FULL SCREEN. In touch mode it lists what each on-screen control does (`touchLines()`) over the same standard options as big buttons; the first key or pad press brings the table, the next touch the list. The menu under it takes no input while it is open. Bindings live in `src/core/controls.ts` |
| Items (`items/items_page.ts`) | ITEMS, the last row of the pause list and a row of the title's and zone select's settings, only while `Items.available`. One page for all of them: each item with a use in this game and the titles, as WORN, OWNED, LOCKED or, for a perk while the time counts, OFF NOW; then a look the hub has for this game and the game cannot draw yet, which says so and cannot be put on; then the items this game gives (`sourceGame`), without a use here too, as WON HERE or LOCKED, with the places where they work in the hub's words. The footer says what an item does or how to get it, in up to two lines. Choosing an owned item puts it on or takes it off once the hub has saved it (SAVING); a refusal gets one line, with the item's name when the player has moved on. The player's name stands with his title: under the page's name with keys, in the title's box by touch. Titles are chosen in the plaza. A list that did not load offers TRY AGAIN and never looks empty; one that comes up late takes no choice for half a second, because the press may be meant for BACK |
| Rival (`rivals/rivals_page.ts`) | RIVAL, a row of the title's and zone select's settings right after GHOST, only while `GhostRaces.available` and only on the ticket of Zone 1 Act 1, the one act with races. The row says who is raced: MY BEST, the rival with his time, LOADING, or MY BEST, NOT him. No text promises the own best run on a device that has none of this act (`GhostRaces.ownTicks`): MY BEST: NO RUN, NOT HERE, and no ghost is raced. MY BEST on the page says that others can race the player's run, also before the first one is sent, and so does the help of GHOST while there are races; not to a guest, who sends none. The page: MY BEST, then the friends and the best ones with a ghost there, the fastest first and nobody twice; choosing one loads his ghost and stays on the page. Opening it settles the ticket too: progress that arrives later turns to no other. As on ITEMS, a list that did not load offers TRY AGAIN and never looks empty, and one that comes up late takes no choice for half a second. Names are other people's text: `racerName()` keeps the letters every font has, and `fit()` cuts them to the row or box, never the time |
| Feedback (`feedback.ts`) | N twice, or SEND FEEDBACK in the pause menu, opens the hub SDK's feedback window (a DOM overlay; `installFeedback`, hub repo `docs/feedback.md`). `Feedback.install(canvas)` runs at boot before any other key listener, so the game never sees N or the keys typed in the window. The screenshot is the whole page: `#game` (which draws the menus, HUD and pause menu) with the page's HTML, the hub chrome bar, drawn over it (SDK 0.7.2). While it is open `tree.suspended` freezes everything and closing restores the exact state. Sends the scene id, mode, player position and state, level time, build id, crash-guard errors and breadcrumbs (act start, checkpoint, death, act clear, boss start/phase/defeat, scene changes). Signed-in hub players only; standalone shows a one-line toast |
| Hub chrome (`hub_chrome.ts`) | DOM bar over the canvas's top-right on every screen: hub Ticket balance (`HubClient.ticketText()`, `--` with no session; display only), SIGN IN (`HubClient.canSignIn`; CREATE ACCOUNT for a guest in a session, here and in the menus, `signInLabel()`; the counter makes way for it where the bar has no room beside the HUD, and in a run, where that is not enough, it makes way itself) and RETURN TO HUB (both straight away from menus, both ask through the pause menu mid-run). Before them, when something went wrong, a notice (`HubClient.hubNotice()`): NOT CONNECTED (this page load was starting a hub visit and it ended without a session: a used ticket, a hub that did not answer; standalone play never shows it), NOT SAVING (browser storage is full or blocked, so progress is lost when the page closes; not shown to an account whose cloud save works), VISIT ENDED (the hub session ended; the SDK's words for it say whether progress is still saved to the account, which they do only while the cloud save has no problem of its own), SAVE NOT SYNCED (a stale cloud save was refused, `save_conflict`), SAVE OFFLINE (the hub can't be reached; retried) or SAVE FAILED; its tooltip and accessible name say what it means, a click or tap on it shows that under the bar, and in touch mode a new notice opens it by itself once, for 8 s, on the next menu (not over the title's question about this device's progress, but after it); it closes when a run starts. With nothing wrong the same place shows NEW ITEM in green (`good`) for an item the hub has just given: what it is and where it works opens by itself on the next menu on every device, and the notice goes when the next run starts from there. In touch mode the bar keeps left of the touch pause button's reach (`chromeInset`, from `touchLayout()`), and its button takes taps 14 CSS px above and below itself (`TOUCH_REACH`); while the game leaves it reads LEAVING... |
| Touch mode (`display.ts`) | `Display.isTouch`: on from the start where the browser reports touch, off on the first key, pad or mouse press, on again on the next touch. `touchModeChanged(touch, pointed)`: with `pointed` the finger or click that switched is still on its way, so a menu whose boxes move resets its list and that press chooses nothing. Beside the canvas only fingers count (`pointer_input.ts`); with `?touch` the mouse is a finger everywhere |
| Touch controls (`touch_controls/`) | Global overlay in touch mode, during gameplay, held sideways; presses the normal actions (source `touch`). `layout.ts`: `computeTouchLayout(ViewMetrics)` (pure) and `touchLayout()` for the window as it is now, in game pixels: pad, JUMP, TIME FOCUS and pause move into the bars beside the canvas (x below 0 or above 424) as far as the notch and the swipe-back strip allow; `clear` is the span between them that prompts and the story line keep to. `overlay.ts`: they draw on `#touch-controls`, a canvas over the page (z-index 3, no pointer events, same pixel grid), redrawn only on a change; without a DOM, on the game's canvas. Hidden under the CONTROLS screen; on the pause menu only the resume button stays. TIME FOCUS shows while `TimeFocus.state()` is not `off` (lit while active, grey once used). Everything is let go, and fingers still down are ignored until they land again, on pause and resume, leaving gameplay or touch mode, a new window size, blur, a hidden page, and whenever anything calls `Input.releaseAll()`; a respawn keeps them |
| Pointer input (`pointer_input.ts`) | Pointers from the whole page to `Input.pointerEvent`, in game pixels (so also outside 0..424 x 0..240), except those on DOM controls. A finger the browser takes away (cancel, lost capture, blur, hidden page, `tree.suspended`) ends with an `up` at `AWAY`, on no button |
| Tally | Emits `finished`; the emerald moment; this clear's attempt time with the saved best or NEW BEST! (`HubClient.lastClear`) and its rank; the time bonus from the rank table (`src/core/rank.ts`: time / par, S 20,000, A 12,000, B 8,000, C 3,000, D 1,000, nothing past twice the par; a run that is not clean is capped at A; boss arenas have no par and keep a flat table); a Ticket line when this clear banked in a live hub session, following the hub's answer (`bankedLineFor(n, HubClient.lastBanked)`): "Sending +N Tickets to the hub" until it answers, "+N Tickets sent to the hub" only once credited, "Hub Ticket limit reached" for the day's cap, "Visit limit: +N Tickets next visit" for the session's, "+N Tickets wait for next visit" (no answer or a retryable one), "Visit ended: +N Tickets next visit" (closed session), "The hub refused these Tickets" (final refusal), "Tickets not saved: storage full" (not credited and its key could not be saved, over the session's cap too: the SDK drops that earn, so none is promised), "Tickets not confirmed: storage error" (the browser's database failed, so the SDK did not send it or could not finish; the next visit may fail the same way, so none is promised); the panel is sized for every one of them; a standalone clear banks nothing and shows no Ticket line; on the clear that wins the last emerald, a line about the item for it (`HubClient.reward.line()`), which says "You earned ..." only once the hub has confirmed it; under the times, after a race against a chosen rival, who won and by how much, as the difference of the two times shown |
| Game over | RETRY STAGE (default: a fresh game at the act or boss arena where the last life went), MAIN MENU, HUB, CONTROLS and FULL SCREEN; one continue prompt in sandbox scenes |
| Ending | The credits roll, with the saved best rank of all eight acts |
| Dev menu (`main`), sound hint, rotate hint | The sound hint (gamepad while audio is locked) shows once per screen, on the first press there, for 4 s. The rotate hint (`rotate_hint.ts`) covers the screen in touch mode while the window is taller than wide, and takes every finger before the scene and the overlays do, so nothing under it needs a check of its own: a finger that lands on it is its until it lifts, and one already down lifts at `AWAY` as it comes up. A key or a gamepad button leaves touch mode, which puts it away, and counts as usual |

## Hub (`src/hub`)

`HubClient` on the vendored `@metaverse/hub-sdk` (`vendor/hub-sdk`):
- `init()` at boot redeems `#t=` (or the tab's saved session) and reads
  Relics, Ranked and the loadout. Relic ids the SDK does not type
  (`otherRelics`) pass through into `HubClient.relics`; without a server key or network the game
  plays standalone (`reach = 'offline'`).
- Every fresh act start mints a run id (UUIDv7, saved first); every clear
  played in a live hub session banks the act's tickets with
  `earnTickets(n, 'level_end', runId)`, so a retry, a reload or a second tab
  never pays twice. **Standalone clears pay no hub Tickets** (owner decision,
  2026-12-01): no session (offline, opened directly, a failed or given-up init,
  or after an Exit to Hub that ended the session but never left) means no earn
  is sent or saved for later. A clear made while a hub visit's init is still
  pending is held in memory (its earn, its reports and its board time) and
  counts only if that init answers with a live session. An in-session earn whose answer was lost is saved with its account
  (`owner`) and resent after that account's next successful init; records with
  no owner (standalone clears queued by older builds) are never sent. The day's
  cap, key mismatches and bad requests are final. Over the session's cap
  (`session_ticket_cap`) the hub stores nothing: the earn stays saved and is
  paid, once, in the account's next session. With its key unsaved (storage full)
  it is lost, and the tally says so.
- When browser storage is full the earn is still sent: its key (the attempt's
  run id) stays in memory for this page, so nothing can send that clear under
  another key, and the SDK's outbox keeps the queued write. The tally says so
  when it is not credited (HPOS-ON-004). With IndexedDB blocked or full the SDK
  keeps that outbox in memory and sends all the same (SDK 0.16.0).
- One login (SDK 0.17.0; `sdk_next.ts` checks for every member, so with the
  vendored 0.16.1 none of this shows):
  - `visit.ts` is the first import of `main.ts`: `beginHubVisit` puts back the
    query and fragment a sign-in left from before any module reads them.
  - `canSignIn`: no account session, a guest, or a session that ended. Never in
    a build without a hub key. `signIn()` leaves like `exitToHub()`, but the
    session stays open for the way back.
  - `sessionEnd` (from `onSessionState`) is why the session ended. After
    `expired`, `superseded` and `closed` cloud saves go on, and earns and reports
    wait in the SDK for the next session. After `signed_out` progress stays in
    this browser's copy of the account until the next sign-in, and the client
    sends no earn and no report at all: a clear without a session never pays.
    The one clear that finds the sign-out was played in a session as far as the
    page knew: it waits like the others.
  - The words for it are the SDK's, chosen in `sessionEndedText` only: `saved`
    while the cloud save has no problem of its own, `loaded` when the player was
    signed out before this page loaded (`atLoad`: the page has this browser's
    own progress, and nothing here waits for the account), else `device`.
  - `init()` releases held progress to this browser when the page starts without
    a session. A session that ends on an open page never does.
  - After `signIn()` or `exitToHub()` the browser's Back can show the page as it
    was left (`pageshow`, `persisted`). It is then loaded again: another player
    may be signed in.
- This game's own item, for an account that has every emerald: `hpos_speed_trail`
  (SDK 0.17.0, `emerald_reward.ts`; with the vendored 0.16.1 nothing is asked or
  shown). `HubClient.askForReward` runs on every change of the account's save,
  so it does not matter whether the last emerald was won just now, sat in an
  old save, came from the cloud after `init`, or was added from this browser.
  - The SDK's `reportGoal` sends it once per page load, under one key; after no
    answer the next change of the save, or `online`, sends the same key again.
    Nothing is sent without a live session or once the session has ended: the
    account's next visit asks. A guest can earn it.
  - `HubClient.reward.state`: `asking`, `waiting` (not confirmed), `earned`,
    `owned` (had it before, or another page tells it). **`earned` needs the hub's
    word**: the id in the answer, or in the hub's inventory. `reportGoal` answers
    `[]` as well when its answer was lost, so the inventory is asked each time.
  - A report that waited in the browser goes out while the next page's `init()`
    runs. Its item is in `init().items` like an old one, and only
    `init().newItems` says that it is new (SDK 0.17.0, read by `newItems()` in
    `sdk_next.ts` and nowhere else).
  - **Told once per browser:** `hpos10i/reward_told.json` has, per account,
    `false` as soon as the hub gave the item and `true` once a page has told the
    player. The name comes from the inventory, one more request: a page that
    closes meanwhile leaves the news to the account's next one. Of two open pages
    the one in front asks (a hidden page waits until it is looked at), and the
    other says nothing.
  - The name and the places where it works come from the hub's catalog, in the
    SDK's words (`earnedText`, `placesText`). It has no use in this game. The
    tally says that it was earned, the hub bar and the ITEMS page also where it
    works.
- An earn, event or board post answered with a closed session
  (`session_closed`, `not_game_session`, `unauthorized`, a 401) sets
  `HubClient.visitEnded` (the chrome shows VISIT ENDED); the earn stays saved
  for the account's next visit. Back online (`online`), the page resends its
  own unacked earns, with the same keys, and a Zone 1 Act 1 post that got no
  answer; the SDK's outbox otherwise waits for the next init.
- A hub visit's init that has not answered after `VISIT_PENDING_LIMIT_MS`
  (10 s) is treated as unranked while it keeps trying. Every hub request gives
  up after `HUB_REQUEST_TIMEOUT_MS` (15 s, SDK 0.12.0 `requestTimeoutMs`), so a
  hung server makes init fail with `timeout`: the visit plays standalone,
  progress held for it goes to this browser (so boss clears are saved), and
  held clears pay nothing. An init answer from an older init is ignored.
- Without a live session the SDK's `earnTickets` answers
  `{ ok: false, reason: 'no_session' }` (SDK 0.12.0): never a credit.
- One `level_end` earn carries at most **20** Tickets (`EARN_MAX_PER_ACT`, the
  hub's `event_rule.max_amount`): the server refuses more with
  `amount_over_rule` and stores nothing, so an over-cap earn saved by an older
  build is resent capped with the same key. The SDK (since 0.8.0) drops a queued
  write the server refused for good while it replays its outbox in init(), so
  one refused write can't keep every later launch offline.
- `npm run e2e:hub` checks the web build against a running hub server (the hub
  repo's `server/docker-compose.yml`): ticket redeem, earn once per attempt,
  reloads, the Relic, the board, outbox recovery, Exit to Hub and a browser
  that blocks IndexedDB.
- A boss arena (stage acts + 1) banks its tickets the first time it is beaten
  on this save. A boss already in the owner's `cleared` list is a replay and
  banks nothing, however it was started.
- A game over's RETRY STAGE and the pause menu's RESTART ACT are fresh starts
  (`GameState.startLevel`): each mints a new run id. Only a clear sends an
  earn, under the id of the attempt that cleared, so an abandoned or failed
  attempt never pays and no id can pay twice.
- `HubClient.bestTime(zone, act)` and `isCleared(zone, stage)` read the current
  owner's progress; `lastClear` holds the clear the tally is showing.
- Every act clear reports `hpos10i.level_complete {zone, act, time}` with a
  key unique to that attempt (the server grants the HPOS10I Core and pets).
  Its answer (SDK 0.9.0) adds a granted Relic (`granted`, or `grantedOther`
  for an untyped id) to `relics` and the pets (`granted_items`) to
  `HubClient.grantedItems`.
- Only Zone 1 Act 1 posts to `hpos10i_act_time`, only from a clean run in a
  live session, and it posts that run's own time (never the saved best). The
  server keeps one best time per player and board: a Ranked session's on the
  Ranked board, any other session's on a separate "open" board, which never
  feeds the Ranked standings and takes no guests. A post is saved under
  `score_by_run` in `write_keys.json` until the hub answers it; the best one
  waiting goes out again back online or on the account's next visit, only in
  the same kind of session (Ranked or not) it was played in. A time made while
  a slow visit counted as unranked (extras on) is not posted to a Ranked one.
- The Ticket→Verse exchange is not offered: the server refuses it for this game.
- `exitToHub()`: waits for earns, reports and board times still on their way
  (at most `EXIT_WRITES_MS`, 3 s; not at all when there are none) and at most
  `EXIT_FLUSH_MS` for the cloud save, then sends
  what is still unsynced with `store.flushKeepalive()` (SDK 0.9.0,
  feature-detected; the request outlives the page) and navigates once to
  `<hubUrl>#from=hpos10i`. Since SDK 0.13.0 that save names the cloud version
  this copy last synced with: after a slow read, a newer save from another
  device is refused (`save_conflict`), never written over, and this copy stays
  unsynced and merges on the device's next visit (HPOS-ON-003).
- Cloud save problems are `HubSave.cloudIssue()` (`conflict`, `ended`,
  `offline`, `failed`, from the progress store's `onError`), cleared when a
  sync lands or the owner changes.
- With a session, `init()` reads the Ticket balance once (`getTicketBalance`);
  earn answers update it after that. `ticketText()` is the balance, or `--`
  with no session. Read-only: nothing in the game spends or exchanges Tickets.
- `RelicLoadout.resolve()` is the only reader of Relic ownership: skins
  (Golden, Nobu, Tidebreaker), the cape, and their effects (off in Ranked),
  plus `extras_allowed` for the extra moves and item boxes.
- Progress lives in the hub SDK's progress store (`src/hub/progress.ts`,
  SDK `createProgressStore`, since 0.8.0), one copy per owner:
  - **device**: play outside a hub session, `hpos10i/progress-v3.json`;
  - **pending**: a page load that starts or resumes a hub visit
    (`hubVisitStarting`) holds progress in memory until `init` answers;
  - **account**: a live session's `playerId` from `init` (`HubClient.playerId`),
    `hpos10i/progress-v3.json@<playerId>` plus that account's cloud save, so it
    loads on any device. A standalone answer or a failed init gives held
    progress to the device.
  One account never sees another's progress. It advances only through
  `HubSave.recordClear`, `recordStageClear` and `recordEmerald` (each one
  `store.update`), and through the import below.
- Progress moves from the device into an account only when the player says yes to
  the question on the title (SDK 0.17.0 `importOffer`: once per account, never
  for a guest, and not on a phone held upright, where nobody can read it).
  `importProgress` adds acts, best times (lower), best ranks
  (better) and emeralds; everything the account has stays, and the device copy is
  never changed. Not added: `unlock_all`, `v` and unknown fields, anything in
  `write_keys.json`, and beaten boss arenas, because on an account that mark means
  the boss has paid its Tickets. No imported time is posted to a board. A device
  save of a newer format is not offered by this build.
- The progress format (v3): `cleared` (`zone:stage`, acts and boss arenas),
  `best_times` (seconds on the attempt clock), `best_ranks` (`S`..`D` per act),
  `emeralds`, `unlock_all`. Every copy (tabs, devices, the cloud) is combined
  by `mergeProgress`: unions for clears and emeralds, the lower time, the
  better rank, `unlock_all` once any copy has it. Stage ids this build does not
  know are kept but not shown. A save with a higher `v` (a newer build's) keeps
  that `v`, its unknown fields and its unknown ranks through merge and write;
  in any other save those are junk and dropped. A newer build must therefore
  accept a save with its own `v` that an older build added clears to. The largest save is far under `SAVE_MAX_BYTES`.
- The old `hpos10i/progress.json` (v0..v2, `LEGACY_PROGRESS_VERSION` 2, which
  the Godot import fills) is read into the device copy only and never written:
  `unlock_all` comes from its migration from v0 or v1 (every act stays open),
  so an account always starts with progress-based unlocking.
- Per browser, not progress: `hpos10i/write_keys.json` (earn idempotency, board
  times to post, the current run id), `hpos10i/relic_slots.json`,
  `hpos10i/settings.json`, `hpos10i/controls.json`, `hpos10i/story.json` (story
  scenes and lines already seen, shared by every account on the browser),
  `hpos10i/reward_told.json` (accounts whose Speed Trail was given, and told); the older ones
  are imported once from the old Godot build's storage (`godot_migration.ts`).

## Ghost (`src/ghost`)

The best run of each act on this device, shown as a translucent Sproto while
that act is played. `installGhost()` (boot) wires it to `GameState` and
`LevelHooks`; `Settings.data.ghost` (the GHOST row) shows or hides it at once,
and runs are recorded either way.

- **It only looks.** No body, area or group, no shared random numbers, no sound,
  no write to `GameState` or the player, and nothing waits for it. The same
  inputs give the same run, bit for bit, with it on, off, damaged or not
  installed (`tests/ghost/same_run.test.ts`). A fault in it turns it off until
  the next attempt.
- **Memory:** a menu scene lets go of the attempt and its node, which holds the
  whole level through the player (`tests/ghost/memory.test.ts`).
- **Clock:** ticks of `GameState.attemptTime`, so deaths, respawns and RESTART
  are part of a run, as they are of its time, and a pause, hit-stop, slow motion
  or Comfort Motion needs no special case. `levelStarted` begins a run,
  `levelCompleted` ends it. Acts only: no boss arenas, free scenes or playgrounds.
- **Best** is the lowest attempt time recorded here, against the stored ghost's
  own time (never `best_times`, which another device may have set). A tie keeps
  the old ghost. Runs over 10 minutes are not kept.
- **Rival** (`rival.ts`): `GhostRival.choose(text)` races a run from outside in
  place of the best, from the next attempt on; `choose(null)` ends that. It is
  read with the same checks as a stored one, and when it is damaged or of another
  act or layout the best is raced. Nothing waits for it. The choice lasts while
  the page is open and is never saved, and it changes nothing about what is stored.
- **Handed out:** `runFinished` (`ghost_run.ts`) fires at the end of the goal's own
  tick, after `levelCompleted`, with that run's text, kept or not, and how many
  ticks it was ahead of the ghost it raced. It does not fire when a fault has
  switched the ghost off in that attempt, so nothing may wait for it.
  `runStarted` fires when an attempt's first level is built, with its act and the
  time of the rival it races, or null.
- **Races through the hub** (`races.ts`, the hub's contract `ghosts.v1`): Zone 1
  Act 1 only, its track `z1a1`. `GhostRaces.available` asks for a live session
  that has not ended, `supports('ghosts.v1')` and `rpc` (hub SDK 0.17.0 or later).
  Without them no menu has a RIVAL row and nothing is asked or sent. The list is
  asked for only when the RIVAL page opens, when a visit begins or goes on under
  the open page, to look the chosen rival up again (below), or to know the time of
  the own ghost there before the first one is sent.
  - A rival counts from the next attempt on. While his ghost is on its way, did
    not come, cannot be read or is of another layout, the own best is raced, and
    the row and the first line of the attempt say so. No start ever waits.
  - A chosen rival is looked up again in the background when an attempt starts and
    the hub was last asked about him `RIVAL_CHECK_MS` (2 minutes) ago or more. After
    a block, or when his row on the board is gone, he is dropped, from the next
    attempt on: the one under way keeps its ghost. When the hub does not answer he
    stays, and the next try comes 2 minutes later. Every new list also brings the
    name the hub gives him now.
  - The rival and the lists are gone when the session ends, when another player
    signs in on the same page, and when the hub answers `unsupported`; answers
    that were on their way then are dropped. An attempt already under way keeps
    the ghost it began with, but his name is shown only to the player who chose him.
  - The own run goes to the hub after the board has taken its time
    (`HubClient.scoreAnswered`), once, and only when it is faster than the own ghost
    there. Not from a guest, a run with a death or a RESTART, or a run the hub
    client calls `assisted`, and not while GHOST is off, at the goal or when its turn
    comes (`GhostRaces.shares`); one that was sent before stays at the hub. There is
    no second try, no outbox and no message: a run that does not get there is lost
    and the next one goes, also when the player leaves for the hub at once. At most
    one goes every 5 s, and at most 30 lists and 30 ghosts are asked for in a minute.
  - Races give nothing, and there are none in boss arenas. The same inputs give the
    same run, time, Tickets and progress with a rival, a broken one, a late one and
    none (`tests/ghost/race_same_run.test.ts`).
  - `RACE_LAYOUT` is the act's layout as a number in the code, because the menu
    asks before the act was ever built. After a change of the act
    `tests/ghost/race_layout.test.ts` fails and says the new one.
  - Tests use a pretend hub (`tests/ghost/race_hub.ts`) with the contract's own
    samples (`hub_samples.json`).
- **Format** (`ghost_codec.ts`): one string per act under
  `SAVE_KEYS.ghost + '<zone>:<act>'`,
  `HPOSGHOST|version|act|ticks|layout|points|checksum`. Points are placed only
  where a straight line between them would be more than 1.5 px off (about every
  10 ticks), on the exact tick for a new pose and for a respawn. That is 21 to 33
  characters a second: 0.8K for the test zone, 1.7K to 2.9K for a good run of
  an act, 5.6K for a rough one of over three minutes. At most 14,000 bytes
  (18.7K characters) an act; a longer run is not kept. Raise `GHOST_VERSION` for
  any change to it.
- **Layout** (`layout.ts`): a fingerprint of the act's bounds, start, goal and
  solid pieces. Changing any of them drops that act's old ghosts.
- **Storage:** written straight to `Storage.store`, so a ghost that does not fit
  never sets NOT SAVING. 32K characters must stay free after every write, or
  the ghost goes, then all ghosts. A write through `Storage.setItem` that fails
  clears every ghost and is tried once more (`Storage.spare`). An unusable ghost
  of ours is removed; one from a newer build and anything that is not a ghost
  are left alone.

## Items from other games (`src/items`)

What the player won in the other games of the hub and wears here: the pet
Scrapjaw (`pet`), Racing Stripes on Sproto's shoes (`feet`), and the title shown
with his name on the ITEMS page (`title`). Needs hub SDK 0.17.0 or later
(`supports('items.v1')`) and a hub visit. With an older SDK or hub, offline, or
without a visit, nothing is worn and no menu has an ITEMS row.

- **They only look.** No body, area or group, no shared random numbers, no sound
  in play, no write to `GameState` or the player, and nothing waits for them.
  The same inputs give the same run, bit for bit, with items on, off, changing or
  broken (`tests/items/same_run.test.ts`). A fault in one switches it off for the
  level. They stay on in Ranked. An item that changes play must read
  `usableHere(def, GAME_ID, competitiveNow())`: off in Ranked, while a visit is
  pending, and in Zone 1 Act 1.
- **State** (`items.ts`): `Items.worn(slot)` comes from `init().worn`, so a level
  never waits. The inventory is asked for only when the ITEMS page opens. One
  that did not load is `failed`, never empty. Never put `worn` into
  `HubClient.serverLoadout`: that switches the player's own skins off.
- **When the hub session ends by itself** in the middle of a visit (the 6 hours are
  over, or the game was opened elsewhere), what is worn stays on until the page is
  left. It is only a look, and taking it off in the middle of a run would say
  something was lost. It can no longer be changed: ITEMS says that the visit ended
  and to sign in again.
  Nothing is worn once `HubClient.inSession` is false.
- **Listed** (`Items.listed()`): what has a use here, the titles, and what this game
  gives (the hub's items contract, section 8, rule 9). Not out yet or gone: for its
  owners only. An item that only a signed-in player can win (`signedInOnly`) is not
  offered to a guest, as in the plaza.
- **An inventory without a single item** is a read that failed, like one without a
  catalog: every account has items from the start. The last copy stays.
- **The hub's catalog can be ahead of the game.** `DRAWN` in `items.ts` has the looks
  this game has a drawing for. Any other look with a use here (today: Kennel Pup)
  is listed with THIS GAME CANNOT SHOW IT YET and cannot be put on, because that
  would take off the pet that does show. Add its id once it is drawn.
- **18+ items** are listed and drawn only when `matureOk` is `true`: the one of the
  last inventory, since the player can take the yes back while the game is open, or
  that of `init().account` before there is one. Before the page was opened only the
  item's id is known, so the game draws just the two ids it knows, which are not
  18+.
- **Pet** (`scrapjaw.ts`, put into each level by `installItems()` through
  `LevelHooks.afterReady`): walks Sproto's own last steps `GAP` px behind him,
  drawn before `Objects`, `Enemies` and the player, so it hides no danger. A menu
  scene lets go of it, as of the ghost (`tests/items/memory.test.ts`).
- **Shoes** (`racing_stripes.ts`, a child of `PlayerVisual`): `FEET` says where the
  shoes are in each frame of the sheets, and which parts are in view. A frame
  that is not in it, and every ball, gets no stripes. New or changed player art
  needs that table checked: `tests/items/racing_stripes.test.ts` reads all four
  sheets and fails for a stripe that is not on a shoe.
- **Drawings** are placeholders made in code until art is approved.
- `sdk_items.ts` has the types of SDK 0.17.0 for as long as `vendor/hub-sdk` is
  older. The rule `usableHere` is always the SDK's own; an SDK without it has no
  items either. Tests on such an SDK use `tests/items/usable_here.ts` in its place.

## Merge gate

1. The agent finishes and reports.
2. The QA agent reviews the branch against `qa/checklists/` and writes
   `qa/reports/<NN>-<branch>.md` with a verdict and bugs by severity
   (blocker / major / minor).
3. The owner fixes blockers. QA re-checks them.
4. The lead plays the build and merges with `--no-ff` after
   `tools/lead/gate.sh` passes on a clean checkout (install, typecheck,
   originality, tests, build, web check, smoke). CI repeats every check
   before deploying.

## Before you report back

1. `npm run typecheck` and `npm test` pass.
2. `tools/qa/originality_scan.sh .` is clean.
3. `git diff --name-only main...HEAD` lists only your folders.
4. Commit in small steps with clear messages on your branch.
5. Report: what you built, how to run it, what to check by hand, known gaps,
   any `LEAD-REQUEST`s.
