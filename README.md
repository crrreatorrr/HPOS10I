# HPOS10I

A high-speed 2D momentum platformer starring **Sproto**, a tiny speed demon with a clown nose,
with classic 16-bit physics. It runs in any modern browser and is written in TypeScript with no
game engine.

> **Free, non-commercial fan parody.** All characters, names, art, music, sound
> and levels are original and were made for this project. It is not affiliated
> with, endorsed by, or based on assets from any game company or franchise, and
> it does not depict any real person. The game is free to play, sells nothing,
> and is not financial advice.

## Play

- **In your browser:** https://crrreatorrr.github.io/HPOS10I/
  - Phones: hold the phone sideways; on-screen touch controls appear on touch
    (on a computer with a touch screen, a key or a mouse click puts them away).
  - Every push to `main` redeploys automatically once every check passes
    (typecheck, tests, originality scan, web build check, browser smoke test).
- **From source:** install [Node 22](https://nodejs.org/), then:

  ```bash
  npm ci
  npm run dev
  ```

  and open http://127.0.0.1:5180/.

## Controls

| Action | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move | Arrow keys / WASD | D-pad / left stick | On-screen pad, bottom left |
| Jump | Z, X, C, Space or K | A / B / X / Y | JUMP button, bottom right |
| Roll | Down while running | Down | Pad down |
| Spin dash | Hold Down, tap Jump, release Down | Same | Same |
| Charge run | Hold Up, tap Jump, keep Up, release Up | Same | Same |
| Drop dash | Jump, then press and hold Jump again; land | Same | Same |
| Shield bounce | Jump, then Jump again with a shield | Same | Same |
| Look up/down | Hold Up/Down while standing | Same | Same |
| Time Focus (Duelist cape) | F | LB or RB | TIME FOCUS button above JUMP (shown while the cape is on) |
| Pause / resume | P or Enter (Esc too, outside fullscreen) | Start | Pause button, top right |
| Menus: move | Arrow keys / WASD | D-pad / left stick (held: repeats) | Tap |
| Menus: choose | Enter, Space or Jump | A (also X / Y, and Start on the zone select) | Tap |
| Menus: back | Esc (P on the zone select) | B (on the pause list: resume) | BACK or MAIN MENU button |
| Return to hub | HUB on the title, zone select and game over; pause EXIT TO HUB | Same | Same |
| Change skin (two or more Relic skins) | Left / Right on the pause list, or SKIN on the zone select | Same | SKIN on the zone select, or in the pause SETTINGS |
| Remap keys and buttons | CONTROLS in any menu | Same | CONTROLS lists the touch controls; press a key or gamepad button there to remap |
| Full screen | FULL SCREEN in any menu (Esc or F11 leaves it) | Use a key or click | Same |
| Send feedback | N twice (or pause, SEND FEEDBACK) | Pause, SEND FEEDBACK | Pause, SEND FEEDBACK |
| Debug overlay | F1, or DEBUG OVERLAY in the pause SETTINGS | The SETTINGS row | The SETTINGS row |

Any standard controller works with no setup: plug it in (or bring it from the
hub) and press a button. Jump is on all four face buttons, as on the pads this
genre grew up on, so the right thumb never hunts for one mid-run; spin dash
and charge run are Down/Up plus any face button. Time Focus is used once per
act, so it sits on either bumper. The stick reads as 8-way digital input:
it has a 0.2 radial deadzone, counts left/right from 0.45 and up/down only
from 0.75, so a 45-degree push runs instead of rolling or looking up. A button
already held when the controller appears (the press that chose the hub
portal) is ignored until it is released. View and the stick clicks are unused.

On a phone, hold the device sideways. The touch controls sit in the bars beside
the picture where the screen is wide enough to leave some, and over its lower
corners where it is not. Any number of fingers work at once, and the pad steers
while a thumb slides over it.

On a keyboard, WASD and the arrow keys both move and steer every menu,
Space (or Z, X, C, K) jumps, and there is no run key: speed comes from slopes,
the roll and the spin dash. In menus Enter or Space chooses and Esc goes back;
Esc never moves forward, so it does nothing on the title. P (or Enter, or Esc
outside fullscreen) pauses. Time Focus stays on F, a key of its own beside the
WASD block, because it is an ability rather than an interaction.

Every menu (title, zone select, pause and its options, game over) also
offers MAIN MENU (except the title, which is the main menu), HUB, CONTROLS
and FULL SCREEN. CONTROLS shows what every key and button does and remaps
them: choose a box, press the new key or button (Esc or B cancels); a key
another action used moves over, or the two swap. It also sets the stick dead
zone and has RESET TO DEFAULTS. The settings are saved in this browser.

Keys are bound by position, so on AZERTY or QWERTZ keyboards the movement keys
are the ones in the WASD spot. The charge run, drop dash, shield bounce and
jump assist (a jump pressed a moment after running off a ledge, or a moment
before landing, still counts) can be turned off together in
**Pause → Options → Extra moves**, and are always off in Ranked.

## Zones

1. **Retro Rush Hills**: bright hills, loops and waterfalls
2. **Wizard Academy**: a magic school castle with a flying-broom chase
3. **Capital Mansion**: rooftops, ballrooms and an underground bunker
4. **Neon Rush Remix**: the hills again, in synthwave neon

Each zone has two acts and a boss. Acts open in order: clearing an act opens
the next one, and clearing a zone's second act opens its BOSS button on the
zone select for practice. The zone select shows your best time for each act.
After a game over, RETRY STAGE starts the same act or boss again. Every act
clear is ranked S to D against the act's par time; a death or a checkpoint
restart caps the rank at A, and the pause menu's RESTART ACT starts a clean
attempt from 0:00. The zone select keeps your best time and rank per act. Item boxes along the routes hold a shield,
speed shoes, invincibility or an extra life (never tickets). Each act has a
10:00 time limit: the clock flashes red in the last minute and shows TIME OVER
when it runs out.

## The hub

HPOS10I is one of the games in the metaverse hub. Opened from a hub portal
(`#t=<ticket>`), it redeems the ticket, reads your Relics (skins and effects,
off in Ranked) and banks the tickets you hold at the end of each act as hub
Tickets (at most 20 per clear), once per attempt, with retries that can never
pay twice. A boss banks its tickets the first time you beat it; boss replays
from the zone select bank nothing. The top-right corner
shows your hub Ticket balance (`--` when there is no hub session) and a RETURN
TO HUB button on every screen: from the menus it leaves at once, during a run
it asks first. The zone select's HUB button and the pause menu's EXIT TO HUB do
the same. Opened directly, it plays standalone.

## For developers

- **Layout:** `src/runtime` (node tree, fixed 60 Hz loop, collision, input,
  drawing, fonts), `src/core` (game state, scene router, zones, difficulty,
  audio, settings), `src/player`, `src/terrain`, `src/camera`, `src/levels`
  (level data, objects, enemies, Zone 4), `src/bosses`, `src/ui`, `src/hub`
  (hub client on the vendored SDK in `vendor/hub-sdk`).
- **Physics tuning:** the feel-relevant constants are in
  `src/core/physics_constants.json` (classic pixels-per-frame units at
  60 fps). The dev server reloads them live.
- **Checks:**

  ```bash
  npm run typecheck
  npm test
  tools/qa/originality_scan.sh .
  npm run build && node tools/qa/web_check.mjs && npm run smoke
  ```

  `tools/lead/gate.sh` runs all of them on a clean checkout of a commit.
- **Dev options** (URL query): `?dev` (dev menu of every playground and
  stage), `?scene=level:z1_retro_rush_hills/act1`, `?zone=<id>&stage=<n>`,
  `?inputs=<timeline>`, `?touch`, `?overlay`, `?mute`. See
  [docs/CONTRACTS.md](docs/CONTRACTS.md).
- **Web build:** GitHub Actions builds on every push, keeps it as the
  `web-build` artifact and deploys `main` to GitHub Pages. Build settings:
  `HPOS_BASE_PATH`, `HPOS_HUB_URL`, `HPOS_NAKAMA_SERVER_KEY`.
- **Docs:** [docs/DESIGN.md](docs/DESIGN.md) (art direction and characters),
  [docs/LEVELS.md](docs/LEVELS.md) (the difficulty curve),
  [docs/PHYSICS.md](docs/PHYSICS.md) (the physics audit),
  [docs/CONTRACTS.md](docs/CONTRACTS.md) (interfaces between systems).
- **Art prompts:** every Higgsfield prompt is logged in [prompts.md](prompts.md).
