# HPOS10I sound map

Step B of the audio overhaul (audit: `SOUND_QA.md`). Every gameplay, UI and scene event mapped to a sound id from
`audio/sound_manifest.json`. New sounds still to generate are listed with their prompts in `docs/audio/prompts.json`.
Rows are generated from one data source, so the map, the manifest and the prompts agree.

## How to read this

- **Trigger**: dotted event name the audio layer listens for. **Hook**: where the event happens today (from the audit).
- **Bus**: `music`, `ambience`, `sfx` or `ui`. **Group**: player, enemy, boss, world, ui, stinger, ambience, music.
- **Var**: number of variant files (`<id>_01`, `<id>_02`, round-robin, no immediate repeat). **Pri**: voice priority
  (boss 90 > stinger 85 > player 80 > enemy 60 > world 50 > ui 40 > ambience 20).
- **Scope** (preload unit): `boot` (before the first key: menu move/select only, smoke allows ≤ 3 requests),
  `gesture` (first key press: core player, pickups, UI, common stingers; ≥ 28 files), `level:*` (any stage, including
  arenas), `level:<zone>` (that zone's acts and its arena), `boss:*` (any arena), `boss:<id>` (that arena).
- **Status**: `existing` (kept legacy file used as is), `new (generated)` (batch 1 and `mus_boss_p2`),
  `new (to generate)` (prompt in `prompts.json`, or per-boss music generated separately), `synth` (code only; none
  are needed: runtime effects such as the low-health filter and speed-shoes music rate are director effects, not ids).
- **Legacy**: the old `playSfx`/`playMusic` name that resolves to this id. Old files stay as fallbacks, and
  `Audio.history` keeps recording the called name.
- A row like "(rate 1.3)" means the id is reused with `Audio.play(id, {rate})` or `gainDb`.

## Player and momentum

Continuous sounds come from a `PlayerAudio` child (template: `src/player/player_effects.ts:30-60`, added via `player/visuals_setup.ts:16-25`) that polls player state each physics tick. Momentum: `sfx_player_wind_loop` fades in over |gsp| 6→12 px/f (rate 0.9→1.3, low-pass opens with speed); `sfx_player_roll_loop` only while rolling on the ground (rate 0.8→1.4 over 1→16); spin-dash charge rate by level 0/2/4/6/8 → 1.0…1.5; `sfx_player_speed_whoosh` on entering CEILING mode at |gsp| ≥ 6. Speed shoes: music rate ×1.12. Invincibility: sparkle loop. 0 tickets: heartbeat loop + music low-pass 1.2 kHz.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Head bonk while rising (rate 1.2) | `player.ceiling.bonk` | `src/player/player.ts:966-977` | `sfx_player_bump` | sfx | player | 1 |  | 80 | `gesture` | new (to generate) |  |
| collisionMode → CEILING at \|gsp\| >= 6 (loops, poll) | `player.ceiling.enter` | `src/player/player.ts:800` | `sfx_player_speed_whoosh` | sfx | player | 2 |  | 80 | `gesture` | new (generated) |  |
| kill(): every cause; time over content.ts:121; crush adds sfx_ram_slam, pits add sfx_player_fall | `player.death` | `src/player/player.ts:307` | `sfx_player_death` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `death` |
| Crush death layer (with sfx_player_death) | `player.death.crush` | `src/player/player.ts:1106,1113,1131,1177` | `sfx_ram_slam` | sfx | world | 2 |  | 50 | `level:*` | new (to generate) |  |
| Fell below the level bounds | `player.death.pit` | `src/levels/common/level_root.ts:221-223` | `sfx_player_fall` | sfx | player | 1 |  | 80 | `gesture` | new (to generate) |  |
| Void zone | `player.death.void` | `src/levels/objects/setpieces/void_zone.ts:47` | `sfx_player_fall` | sfx | player | 1 |  | 80 | `gesture` | new (to generate) |  |
| Drop dash fully charged | `player.dropdash.charged` | `src/player/moves.ts:142` | `sfx_player_spindash_charge` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_charge` |
| Drop dash release on landing | `player.dropdash.release` | `src/player/moves.ts:232` | `sfx_player_spindash_release` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_release` |
| Hit taken (shielded or not) | `player.hurt` | `src/player/player.ts:286` | `sfx_player_hurt` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `hurt` |
| Loop while invincibilityFrames > 0, -6 dB, stop at 0 | `player.invincibility.active` | `src/player/moves.ts:130-131` | `sfx_invincibility_loop` | sfx | world | 1 | yes | 50 | `gesture` | new (to generate) |  |
| Ground, buffered and late jump | `player.jump` | `src/player/player.ts:629,646` | `sfx_player_jump` | sfx | player | 2 |  | 80 | `gesture` | new (generated) | `jump` |
| grounded false → true (normal landing; ceiling landing :974) | `player.land` | `src/player/player.ts:990-1016` | `sfx_player_land` | sfx | player | 2 |  | 80 | `gesture` | new (generated) |  |
| Landing with fall speed >= 6 px/f (HARD_LANDING_SPEED, player_effects.ts:12,40-43); gain by velocity.y | `player.land.hard` | `src/player/player.ts:990-1016` | `sfx_player_land_hard` | sfx | player | 2 |  | 80 | `gesture` | new (to generate) |  |
| addLife(): 100 tickets, life box (item box content life), golden life | `player.life.gain` | `src/core/game_state.ts:107` | `stg_one_up` | music | stinger | 1 |  | 85 | `gesture` | new (to generate) | `one_up` |
| Charge run start, retrigger by peelOutCharge() | `player.peelout.charge` | `src/player/moves.ts:272,278-280` | `sfx_player_spindash_charge` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_charge` |
| Charge run release | `player.peelout.release` | `src/player/moves.ts:284` | `sfx_player_spindash_release` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_release` |
| Speed shoes or invincibility run out (rate 0.8) | `player.powerup.expire` | `src/player/moves.ts:130-131` | `sfx_platform_vanish` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Item box content: invincibility (legacy call plays power_up) | `player.powerup.invincibility` | `src/player/moves.ts:88` | `sfx_invincibility_on` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Item box content: shield | `player.powerup.shield` | `src/player/moves.ts:80` | `sfx_shield_on` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) | `shield` |
| Item box content: speed shoes (director: music rate x1.12 while active) | `player.powerup.speed_shoes` | `src/player/moves.ts:84` | `sfx_power_up` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) | `power_up` |
| grounded && state roll: rate 0.8→1.4 over \|gsp\| 1→16, uphill/downhill by sin(groundAngle) | `player.roll.loop` | `src/player/player.ts:860` | `sfx_player_roll_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (generated) |  |
| Curls into a roll | `player.roll.start` | `src/player/player.ts:529` | `sfx_player_roll` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `roll` |
| Shield-bounce rebound on landing (rate 0.8) | `player.shield.bounce` | `src/player/moves.ts:251-259` | `sfx_bumper` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Shield lost on a hit (shieldLost signal) | `player.shield.lost` | `src/player/player.ts:287` | `sfx_shield_pop` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Shield-bounce slam start (rate 1.2; replaces spring) | `player.shield.slam` | `src/player/moves.ts:204` | `sfx_player_speed_whoosh` | sfx | player | 2 |  | 80 | `gesture` | new (generated) |  |
| Entering skid (dust every 4 frames) | `player.skid` | `src/player/player.ts:862` | `sfx_player_skid` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `skid` |
| Any state: fade in 6→12 px/f, rate 0.9→1.3, low-pass opens with speed | `player.speed.wind` | `src/ui/hud/speed_lines.ts:55-56` | `sfx_player_wind_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (generated) |  |
| Entry and each press; rate by charge 0,2,4,6,8 → 1.0..1.5 | `player.spindash.charge` | `src/player/player.ts:501,561` | `sfx_player_spindash_charge` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_charge` |
| Spin dash release | `player.spindash.release` | `src/player/player.ts:554` | `sfx_player_spindash_release` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `spindash_release` |
| Footstep on contact frames while grounded run/skid: zone 1 and test zone; -8 dB, silent above \|gsp\| 6 | `player.step` | `src/player/player_visual.ts:366` | `sfx_step_grass` | sfx | player | 2 |  | 80 | `gesture` | new (to generate) |  |
| Footstep on contact frames while grounded run/skid: zone 2; -8 dB, silent above \|gsp\| 6 | `player.step` | `src/player/player_visual.ts:366` | `sfx_step_stone` | sfx | player | 2 |  | 80 | `level:z2_wizard_academy` | new (to generate) |  |
| Footstep on contact frames while grounded run/skid: zone 3 (and the Executive intro walk, rate 0.8); -8 dB, silent above \|gsp\| 6 | `player.step` | `src/player/player_visual.ts:366` | `sfx_step_marble` | sfx | player | 2 |  | 80 | `level:z3_capital_mansion` | new (to generate) |  |
| Footstep on contact frames while grounded run/skid: zone 4 and moving platforms; -8 dB, silent above \|gsp\| 6 | `player.step` | `src/player/player_visual.ts:366` | `sfx_step_metal` | sfx | player | 2 |  | 80 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Hit without shield, tickets scattered | `player.tickets.scatter` | `src/player/player.ts:288` | `sfx_ticket_scatter` | sfx | world | 1 |  | 50 | `gesture` | new (generated) | `ticket_loss` |
| ticketsChanged to 0 during play: loop + music low-pass 1.2 kHz; stop when tickets > 0 (HUD flash hud.ts:157) | `player.tickets.zero` | `src/core/game_state.ts:88,95` | `sfx_heartbeat_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (to generate) |  |
| Time Focus in (rate 0.6) and out (rate 1.0) | `player.time_focus` | `src/player/time_focus.ts:47-57,60-65` | `sfx_player_speed_whoosh` | sfx | player | 2 |  | 80 | `gesture` | new (generated) |  |
| Push into a wall at \|gsp\| > 2 (_hitWall; air: :962) | `player.wall.bump` | `src/player/player.ts:756-759` | `sfx_player_bump` | sfx | player | 1 |  | 80 | `gesture` | new (to generate) |  |

## Pickups, gimmicks and platforms

Item box contents: `shield` → `sfx_shield_on`, `speed_shoes` → `sfx_power_up`, `invincibility` → `sfx_invincibility_on` (+ loop), `life` → `stg_one_up`; the box itself plays `sfx_item_box_break`. Springs, booster and checkpoint chime: see also Stingers.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Booster pad fires (boost() :71-75) | `world.booster.fire` | `src/levels/objects/speed_booster.ts:74` | `sfx_booster` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) | `booster` |
| Bumper bounce (replaces the spring placeholder) | `world.bumper.bounce` | `src/levels/objects/setpieces/bumper.ts:91` | `sfx_bumper` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Newer checkpoint activated (checkpointReached game_state.ts:118) | `world.checkpoint` | `src/levels/objects/checkpoint.ts:80` | `stg_checkpoint` | music | stinger | 1 |  | 85 | `gesture` | new (to generate) | `checkpoint` |
| Ledge falls (fell) | `world.crumble.fall` | `src/levels/objects/setpieces/crumble_ledge.ts:81-84` | `sfx_crumble_fall` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Ledge returns | `world.crumble.return` | `src/levels/objects/setpieces/crumble_ledge.ts:106-107` | `sfx_platform_appear` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Ledge starts shaking (shakeStarted :72; replaces enemy_telegraph) | `world.crumble.shake` | `src/levels/objects/setpieces/crumble_ledge.ts:73` | `sfx_crumble_shake` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Door slides up (open(); opened :62) | `world.door.open` | `src/levels/objects/z3/door.ts:69-70` | `sfx_door_open` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Goal sign passed (trigger() :86-93) | `world.goal.pass` | `src/levels/objects/goal_sign.ts:90` | `sfx_goal_sign` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) | `goal_sign` |
| Sign lands on its face (spinFrames === SPIN_FRAMES) | `world.goal.settle` | `src/levels/objects/goal_sign.ts:67` | `sfx_goal_sign_stop` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Item box bursts (any content; content sound follows from Moves.give / addLife) | `world.item_box.burst` | `src/levels/objects/item_box.ts:182` | `sfx_item_box_break` | sfx | world | 2 |  | 50 | `gesture` | new (to generate) | `item_box` |
| Legacy layer under the box burst: drop the call or play at -8 dB | `world.item_box.burst_layer` | `src/levels/objects/item_box.ts:183` | `sfx_wall_break` | sfx | world | 2 |  | 50 | `gesture` | new (to generate) | `break_wall` |
| Forced roll by a roll tube | `world.roll_tube.enter` | `src/levels/objects/setpieces/roll_tube.ts:28` | `sfx_player_roll` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `roll` |
| Inside a roll tube (same loop, +2 dB) | `world.roll_tube.loop` | `src/levels/objects/setpieces/roll_tube.ts:87` | `sfx_player_roll_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (generated) |  |
| Any spring (rate 1.0 yellow, 1.15 red); shield-bounce rebound moves.ts:251-259 uses sfx_bumper | `world.spring.fire` | `src/levels/objects/spring.ts:138` | `sfx_spring` | sfx | world | 1 |  | 50 | `gesture` | new (generated) | `spring` |
| Floor switch pressed (replaces menu_select; pressed signal :104) | `world.switch.press` | `src/levels/objects/z3/floor_switch.ts:99` | `sfx_floor_switch` | sfx | world | 1 |  | 50 | `level:z3_capital_mansion` | new (to generate) |  |
| Placed ticket; scattered recollect scattered_ticket.ts:141; playground_ticket.ts:49; pan by x | `world.ticket.collect` | `src/levels/objects/ticket.ts:58` | `sfx_ticket_pickup` | sfx | world | 2 |  | 50 | `gesture` | new (generated) | `ticket` |
| Each countdown light going out | `world.timed.light_tick` | `src/levels/objects/setpieces/timed_platform.ts:83-85` | `sfx_platform_tick` | sfx | world | 1 |  | 50 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Timed platform switched off | `world.timed.off` | `src/levels/objects/setpieces/timed_platform.ts:93-95` | `sfx_platform_vanish` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Timed platform switches on | `world.timed.on` | `src/levels/objects/setpieces/timed_platform.ts:101-102` | `sfx_platform_appear` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Warning window (rate 1.3, twice; replaces enemy_telegraph) | `world.timed.warning` | `src/levels/objects/setpieces/timed_platform.ts:90` | `sfx_platform_tick` | sfx | world | 1 |  | 50 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Vanishing platform appears | `world.vanish.appear` | `src/levels/objects/setpieces/vanishing_platform.ts:102` | `sfx_platform_appear` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Platform starts blinking (replaces enemy_telegraph) | `world.vanish.blink` | `src/levels/objects/setpieces/vanishing_platform.ts:107` | `sfx_platform_tick` | sfx | world | 1 |  | 50 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Vanished | `world.vanish.off` | `src/levels/objects/setpieces/vanishing_platform.ts:96` | `sfx_platform_vanish` | sfx | world | 1 |  | 50 | `gesture` | new (to generate) |  |
| Breakable or secret wall broken (broken signal ~:141) | `world.wall.break` | `src/levels/objects/breakable_wall.ts:137` | `sfx_wall_break` | sfx | world | 2 |  | 50 | `gesture` | new (to generate) | `break_wall` |

## Hazards

Every hazard has its own telegraph and impact; `enemy_telegraph` stays only as the generic fallback. Positional loops (candle, beam hum, vent flame, conveyor, wells) are panned by screen x and gain by distance, nearest 2 per id.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Positional hum while ON; stop at OFF :109 | `hazard.beam.active` | `src/levels/objects/z3/security_beam.ts:100-109` | `sfx_beam_hum_loop` | sfx | world | 1 | yes | 50 | `level:*` | new (to generate) |  |
| Beam ON (no signal; direct call) | `hazard.beam.on` | `src/levels/objects/z3/security_beam.ts:100` | `sfx_beam_on` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Emitter blinks (telegraphed :94; replaces enemy_telegraph) | `hazard.beam.warn` | `src/levels/objects/z3/security_beam.ts:92-95` | `sfx_beam_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Book burst by an attack | `hazard.book.burst` | `src/levels/objects/z2/falling_book.ts:105-106` | `sfx_book_land` | sfx | world | 2 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Book lands and bursts (landed) | `hazard.book.land` | `src/levels/objects/z2/falling_book.ts:114-115` | `sfx_book_land` | sfx | world | 2 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Book shakes before dropping (rate 1.3) | `hazard.book.shake` | `src/levels/objects/z2/falling_book.ts:90-93` | `sfx_shelf_rattle` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Burrower pops out of the floor | `hazard.burrower.extend` | `src/levels/objects/hazards/hazard_cycle.ts:56-61` | `sfx_burrower_emerge` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Burrower warning (floor_hazards.ts:105-171) | `hazard.burrower.warn` | `src/levels/objects/hazards/hazard_cycle.ts:44-51` | `sfx_burrower_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Flare (hurts at :111) | `hazard.candle.flare` | `src/levels/objects/z2/candle.ts:105` | `sfx_candle_flare` | sfx | world | 1 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Candle sputters before a flare (replaces enemy_telegraph) | `hazard.candle.warn` | `src/levels/objects/z2/candle.ts:97-100` | `sfx_candle_sputter` | sfx | world | 1 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Retract (rate 0.8, -4 dB) | `hazard.ram.retract` | `src/levels/objects/hazards/hazard_cycle.ts:66-71` | `sfx_ram_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Ram reaches hold (extend → hold) | `hazard.ram.slam` | `src/levels/objects/hazards/hazard_cycle.ts:60` | `sfx_ram_slam` | sfx | world | 2 |  | 50 | `level:*` | new (to generate) |  |
| Ceiling ram warning (timer mode) | `hazard.ram.warn` | `src/levels/objects/hazards/hazard_cycle.ts:49` | `sfx_ram_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Dwell-mode ram warning (player under it) | `hazard.ram.warn_dwell` | `src/levels/objects/hazards/ceiling_ram.ts:140` | `sfx_ram_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Shelf closes (closingStarted; z2 and z3) | `hazard.shelf.close` | `src/levels/objects/z2/moving_bookshelf.ts:107` | `sfx_shelf_slide` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Shelf rattles before closing (replaces enemy_telegraph) | `hazard.shelf.warn` | `src/levels/objects/z2/moving_bookshelf.ts:100-101` | `sfx_shelf_rattle` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Layered on the hurt sound when spikes hit | `hazard.spikes.hurt` | `src/levels/objects/spikes.ts:72-76` | `sfx_spike_stab` | sfx | world | 2 |  | 50 | `gesture` | new (to generate) |  |
| Shift starts (shiftStarted) | `hazard.stair.shift` | `src/levels/objects/z2/shifting_staircase.ts:159` | `sfx_stair_shift` | sfx | world | 1 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Runes before a shift (replaces enemy_telegraph) | `hazard.stair.warn` | `src/levels/objects/z2/shifting_staircase.ts:151-152` | `sfx_stair_glow` | sfx | world | 1 |  | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Eruption at extend start | `hazard.vent.extend` | `src/levels/objects/hazards/hazard_cycle.ts:56-61` | `sfx_vent_erupt` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Flame loop while held; stop with fade at retract :66-71 | `hazard.vent.hold` | `src/levels/objects/hazards/hazard_cycle.ts:63-65` | `sfx_vent_flame_loop` | sfx | world | 1 | yes | 50 | `level:*` | new (to generate) |  |
| Lava vent warning (floor_hazards.ts:43-103; only within 260 px) | `hazard.vent.warn` | `src/levels/objects/hazards/hazard_cycle.ts:44-51` | `sfx_vent_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |

## Enemies

Similar enemies share sounds (zone costumes inherit their base class: knight/bouncer → armored, lantern/chandelier → dropper, spellbook/drone diver → diver, spellbook/drone pill → floater, camera → sniper, clerk → pellet, security → spike pill). Pops rise in pitch per chain step.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Armored/knight/bouncer shield refuses an attack (armored.ts:31-49) | `enemy.armored.refuse` | `src/levels/enemies/enemy_base.ts:95` | `sfx_enemy_clang` | sfx | enemy | 2 |  | 60 | `level:*` | new (to generate) |  |
| Chaser rush (and neon chaser) | `enemy.chaser.rush` | `src/levels/enemies/chaser.ts:64` | `sfx_enemy_rush` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Clerk throws paper (rate 1.2) | `enemy.clerk.throw` | `src/levels/enemies/z3/clerk_pill.ts:31` | `sfx_enemy_shoot` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Any enemy destroyed (destroyed :128); rate +4% per chain step (GameState.chain) | `enemy.destroyed` | `src/levels/enemies/enemy_base.ts:123` | `sfx_enemy_pop` | sfx | enemy | 2 |  | 60 | `gesture` | new (to generate) | `enemy_pop` |
| Diver swoop (spellbook/drone divers too) | `enemy.diver.swoop` | `src/levels/enemies/diver.ts:113` | `sfx_enemy_dive` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Dropper, lantern or chandelier pill lets go | `enemy.dropper.drop` | `src/levels/enemies/dropper.ts:84` | `sfx_enemy_chain_snap` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Dropper lands (landed) and breaks; replaces the landing pop at :124 | `enemy.dropper.land` | `src/levels/enemies/dropper.ts:95` | `sfx_enemy_crash` | sfx | enemy | 2 |  | 60 | `level:*` | new (to generate) |  |
| Positional loop for floaters, spellbook pills (rate 0.8), drone pills (rate 1.2); nearest 2 only | `enemy.floater.near` | `src/levels/enemies/floater.ts` | `sfx_enemy_propeller_loop` | sfx | enemy | 1 | yes | 60 | `level:*` | new (to generate) |  |
| Hopper hop | `enemy.hopper.hop` | `src/levels/enemies/hopper.ts:67` | `sfx_enemy_hop` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Orbit-guard shield bounces an attacker | `enemy.orbit_guard.bounce` | `src/levels/enemies/neon/orbit_guard.ts:58` | `sfx_enemy_clang` | sfx | enemy | 2 |  | 60 | `level:*` | new (to generate) |  |
| Pellet fired (fire() :101) | `enemy.pellet.fire` | `src/levels/enemies/pellet_pill.ts:80-82` | `sfx_enemy_shoot` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Playground dummy hit | `enemy.playground.hit` | `src/levels/objects/playground/dummy_enemy.ts:41` | `sfx_enemy_pop` | sfx | enemy | 2 |  | 60 | `gesture` | new (to generate) | `enemy_pop` |
| Pellet, shot, paper sheet or shockwave pops or is deflected | `enemy.projectile.pop` | `src/levels/enemies/projectile.ts:38-44` | `sfx_projectile_pop` | sfx | enemy | 2 |  | 60 | `level:*` | new (to generate) |  |
| Shockwave pill fires (fire() :61-76) | `enemy.shockwave.fire` | `src/levels/enemies/neon/shockwave_pill.ts:45-46` | `sfx_enemy_shockwave` | sfx | enemy | 1 |  | 60 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Sniper / camera pill locks on (replaces enemy_telegraph) | `enemy.sniper.lock` | `src/levels/enemies/sniper.ts:80-81` | `sfx_enemy_lock_on` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Each sniper / camera-pill shot | `enemy.sniper.shot` | `src/levels/enemies/sniper.ts:97` | `sfx_enemy_zap` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Spikes out (spike pill, security pill, neon spike) | `enemy.spike_pill.spikes_out` | `src/levels/enemies/spike_pill.ts:68` | `sfx_enemy_spikes` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Splitter mini hop (rate 1.3) | `enemy.splitter_mini.hop` | `src/levels/enemies/neon/splitter.ts:84-85` | `sfx_enemy_hop` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Splitter cracks before it splits (rate 1.3) | `enemy.splitter.crack` | `src/levels/enemies/neon/splitter.ts:27` | `sfx_crumble_shake` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Generic fallback for LevelFx.playTelegraph (enemy_base.ts:164-167): chaser :59, diver :107, dropper :76, pellet/clerk :78, spike :63, shockwave :57 | `enemy.telegraph` | `src/levels/common/level_fx.ts:106` | `sfx_enemy_telegraph` | sfx | enemy | 1 |  | 60 | `gesture` | new (to generate) | `enemy_telegraph` |

## Bosses: shared framework (`boss_base.ts`, `arena.ts`)

All bosses use the BossBase signals: `hitTaken`, `phaseChanged`, `defeated`, `exploded`, `telegraphStarted(id)`, `attackStarted(id)`, `weakPointOpened`. Intro: music −18 dB, gate slam (`sfx_ram_slam`), `stg_boss_intro`, then the boss p1 theme on the downbeat. Phase change: `stg_boss_phase_riser` → boss p2 theme (bar-quantised). Phase 3 / desperation: p2 + `sfx_boss_desperation` + heartbeat/filter tension. Final blow: 150–300 ms near-silence → `sfx_boss_final_blow` + the boss-specific final sound → explosions → `stg_boss_victory`. Arena stages load `level:*`, their zone's `level:<zone>`, `boss:*` and `boss:<id>`.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Attacking Sproto touches the closed weak point or body (before the hurt) | `boss.deflect` | `src/bosses/boss_base.ts:672,686` | `sfx_boss_deflect` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) |  |
| desperate = true in phase 3 (Broccoli Head, The Executive) + heartbeat/filter tension | `boss.desperation` | `src/bosses/boss_base.ts:714` | `sfx_boss_desperation` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) |  |
| Final ring of explosions (legacy call plays boss_explode) | `boss.explode.big` | `src/bosses/boss_base.ts:815` | `sfx_boss_explode_big` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) |  |
| Defeat sequence, every 8 frames for 120 frames (15 times) | `boss.explode.small` | `src/bosses/boss_base.ts:805` | `sfx_boss_explode` | sfx | boss | 2 |  | 90 | `boss:*` | new (to generate) | `boss_explode` |
| Final hit: 150-300 ms near-silence, then this (onFinalHit :726, defeated :727) | `boss.final_blow` | `src/bosses/boss_base.ts:722-727` | `sfx_boss_final_blow` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) |  |
| Arena entry gate slams at engage (ArenaGate.close :106-114) | `boss.gate.close` | `src/bosses/arena.ts:193` | `sfx_ram_slam` | sfx | world | 2 |  | 50 | `level:*` | new (to generate) |  |
| Arena gates open after the boss explodes | `boss.gate.open` | `src/bosses/arena.ts:220-221` | `sfx_door_open` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Weak point hit (hitTaken :717); music ducks -4 dB for 250 ms | `boss.hit` | `src/bosses/boss_base.ts:707` | `sfx_boss_hit` | sfx | boss | 2 |  | 90 | `boss:*` | new (to generate) | `boss_hit` |
| engage(): music dips -18 dB, gate slam, sting, then the boss p1 theme on the downbeat | `boss.intro` | `src/bosses/arena.ts:190-197` | `stg_boss_intro` | music | stinger | 1 |  | 85 | `boss:*` | new (to generate) |  |
| phaseChanged: riser into hit, then crossfade to the boss p2 theme (bar-quantised) | `boss.phase` | `src/bosses/boss_base.ts:711-721` | `stg_boss_phase_riser` | music | stinger | 1 |  | 85 | `boss:*` | new (to generate) |  |
| Boss refill tickets drop (rate 1.1, -6 dB) | `boss.refill.drop` | `src/bosses/arena.ts:204-217` | `sfx_ticket_scatter` | sfx | world | 1 |  | 50 | `gesture` | new (generated) | `ticket_loss` |
| Sub-telegraphs (chandelier, roof split): rate 1.25, -4 dB; replaces enemy_telegraph | `boss.sub_telegraph` | `src/bosses/boss_base.ts:516` | `sfx_boss_telegraph` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) | `boss_telegraph` |
| Every attack telegraph (telegraphStarted(id) :765); per-boss sounds layer on top by id | `boss.telegraph` | `src/bosses/boss_base.ts:766` | `sfx_boss_telegraph` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) | `boss_telegraph` |
| exploded (arena.ts:219-223); then act_clear at the tally | `boss.victory` | `src/bosses/boss_base.ts:819` | `stg_boss_victory` | music | stinger | 1 |  | 85 | `boss:*` | new (to generate) |  |
| Weak point opens (weakPointOpened); per-boss pose sounds layer on top | `boss.weak_point.open` | `src/bosses/boss_base.ts:789-790` | `sfx_boss_weak_open` | sfx | boss | 1 |  | 90 | `boss:*` | new (to generate) |  |

## Boss: The Rug Pull (`boss:rug_pull`)

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Each dust wave spawned (rate 0.8) | `boss.rug_pull.attack.dust` | `src/bosses/rug_pull/rug_pull.ts:152` | `sfx_rug_whoosh` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Boomerang out and back | `boss.rug_pull.attack.fray_boomerang` | `src/bosses/boss_specials.ts:125-127` | `sfx_rug_whoosh` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Each dust plume (rate 1.2) | `boss.rug_pull.attack.loom_columns` | `src/bosses/boss_specials.ts:122-124` | `sfx_rug_slam` | sfx | boss | 2 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Skims to the other wall | `boss.rug_pull.attack.sweep` | `src/bosses/rug_pull/rug_pull.ts:118-124` | `sfx_rug_whoosh` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Each tassel (rate 1.3) | `boss.rug_pull.attack.tassel_fan` | `src/bosses/boss_specials.ts:114-121` | `sfx_rug_whoosh` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Rug Pull drop: whistle-down | `boss.rug_pull.drop_fall` | `src/bosses/rug_pull/rug_pull.ts:126-142` | `sfx_enemy_dive` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Drop impact (shake 2) | `boss.rug_pull.drop_impact` | `src/bosses/rug_pull/rug_pull.ts:135-137` | `sfx_rug_slam` | sfx | boss | 2 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| onFinalHit layer | `boss.rug_pull.final_blow` | `src/bosses/boss_base.ts:726` | `sfx_rug_unravel` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Weak-point flop landing | `boss.rug_pull.flop` | `src/bosses/rug_pull/rug_pull.ts:184` | `sfx_rug_slam` | sfx | boss | 2 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Intro glide to its wall (rate 0.85) | `boss.rug_pull.intro` | `src/bosses/rug_pull/rug_pull.ts:67-69` | `sfx_rug_flutter` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| phaseChanged(2\|3), after the phase riser | `boss.rug_pull.phase` | `src/bosses/boss_base.ts:720` | `sfx_rug_snarl` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |
| Sinks and shakes before sweep and dust | `boss.rug_pull.telegraph.sweep_dust` | `src/bosses/rug_pull/rug_pull.ts:98-103` | `sfx_rug_flutter` | sfx | boss | 1 |  | 90 | `boss:rug_pull` | new (to generate) |  |

## Boss: Library Demon (`boss:library_demon`)

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Bookends slide in (rate 0.8) | `boss.library_demon.attack.bookends` | `src/bosses/boss_specials.ts:133-137` | `sfx_demon_book_slam` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Each ink pool (rate 0.8) | `boss.library_demon.attack.ink_seals` | `src/bosses/boss_specials.ts:128-131` | `sfx_demon_splat` | sfx | boss | 2 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Ink wave whoosh layer (rate 0.8) | `boss.library_demon.attack.ink_wave` | `src/bosses/library_demon/library_demon.ts:226` | `sfx_player_speed_whoosh` | sfx | player | 2 |  | 80 | `gesture` | new (generated) |  |
| Waves spawned (rate 0.7, layered with sfx_player_speed_whoosh) | `boss.library_demon.attack.ink_wave` | `src/bosses/library_demon/library_demon.ts:226` | `sfx_demon_splat` | sfx | boss | 2 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Page fan flung | `boss.library_demon.attack.pages` | `src/bosses/library_demon/library_demon.ts:188` | `sfx_demon_pages` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Each quill (rate 1.3) | `boss.library_demon.attack.quill_fall` | `src/bosses/boss_specials.ts:138-145` | `sfx_demon_pages` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| onFinalHit layer (defeatStep :325-328) | `boss.library_demon.final_blow` | `src/bosses/boss_base.ts:726` | `sfx_demon_dissipate` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Each ink drop lands | `boss.library_demon.ink_drop` | `src/bosses/library_demon/library_demon.ts:148-150` | `sfx_demon_splat` | sfx | boss | 2 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Rises from the book at :82 (rate 0.8, -3 dB) | `boss.library_demon.intro` | `src/bosses/library_demon/library_demon.ts:80-84` | `sfx_demon_roar` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| phaseChanged(2\|3) | `boss.library_demon.phase` | `src/bosses/boss_base.ts:720` | `sfx_demon_roar` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Weak-point sink landing (rate 1.2, -4 dB) | `boss.library_demon.sink` | `src/bosses/library_demon/library_demon.ts:288` | `sfx_demon_book_slam` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Ink-wave slam (shake) | `boss.library_demon.slam` | `src/bosses/library_demon/library_demon.ts:221` | `sfx_demon_book_slam` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |
| Ink gurgle for the ink-rain telegraph (rate 1.2) | `boss.library_demon.telegraph.ink_rain` | `src/bosses/library_demon/library_demon.ts:103-106` | `sfx_vent_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Book rattle before the ink-wave slam | `boss.library_demon.telegraph.ink_wave` | `src/bosses/library_demon/library_demon.ts:107-108` | `sfx_shelf_rattle` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Eyes lock on, page riffle | `boss.library_demon.telegraph.pages` | `src/bosses/library_demon/library_demon.ts:109-110` | `sfx_demon_pages` | sfx | boss | 1 |  | 90 | `boss:library_demon` | new (to generate) |  |

## Boss: Broccoli Head (`boss:broccoli_head`)

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Board drop hits the floor (rate 0.6) | `boss.broccoli_head.attack.board_drop` | `src/bosses/boss_specials.ts:157-161` | `sfx_broc_can_clank` | sfx | boss | 2 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Each can thrown | `boss.broccoli_head.attack.cans` | `src/bosses/broccoli_head/broccoli_head.ts:250` | `sfx_broc_can_throw` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Fakeout dash | `boss.broccoli_head.attack.fakeout` | `src/bosses/broccoli_head/broccoli_head.ts:229-237` | `sfx_broc_zip` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Rail pulses (short burst, rate 0.8) | `boss.broccoli_head.attack.rail_burst` | `src/bosses/boss_specials.ts:146-150` | `sfx_broc_sparks_loop` | sfx | boss | 1 | yes | 90 | `boss:broccoli_head` | new (to generate) |  |
| Chandelier spark shower loop | `boss.broccoli_head.attack.sparks` | `src/bosses/broccoli_head/broccoli_head.ts:324-335` | `sfx_broc_sparks_loop` | sfx | boss | 1 | yes | 90 | `boss:broccoli_head` | new (to generate) |  |
| Tornado wind (rate 1.3) | `boss.broccoli_head.attack.tornado` | `src/bosses/broccoli_head/broccoli_head.ts:304-316` | `sfx_player_wind_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (generated) |  |
| Tornado dash, with sfx_player_wind_loop at rate 1.3 | `boss.broccoli_head.attack.tornado` | `src/bosses/broccoli_head/broccoli_head.ts:304-316` | `sfx_broc_zip` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Each wheel (rate 1.4) | `boss.broccoli_head.attack.wheelie` | `src/bosses/boss_specials.ts:151-156` | `sfx_broc_rev` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Dash across (arrival :242) | `boss.broccoli_head.attack.zip` | `src/bosses/broccoli_head/broccoli_head.ts:210-244` | `sfx_broc_zip` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Each can and mini-can bounce | `boss.broccoli_head.can_bounce` | `src/bosses/broccoli_head/broccoli_head.ts:268-276` | `sfx_broc_can_clank` | sfx | boss | 2 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Can splits into minis (rate 1.3) | `boss.broccoli_head.can_split` | `src/bosses/broccoli_head/broccoli_head.ts:271-274` | `sfx_broc_can_throw` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Weak point: hair fix pause (openPose) | `boss.broccoli_head.comb` | `src/bosses/broccoli_head/broccoli_head.ts:365` | `sfx_broc_comb` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| onFinalHit layer (defeatStep :416-420) | `boss.broccoli_head.final_blow` | `src/bosses/boss_base.ts:726` | `sfx_broc_wipeout` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Intro glide | `boss.broccoli_head.intro` | `src/bosses/broccoli_head/broccoli_head.ts:88-90` | `sfx_broc_rev` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Chandelier lights in phase 2 (short burst) | `boss.broccoli_head.phase` | `src/bosses/boss_base.ts:720` | `sfx_broc_sparks_loop` | sfx | boss | 1 | yes | 90 | `boss:broccoli_head` | new (to generate) |  |
| Tornado spin-up (rate 1.2) | `boss.broccoli_head.telegraph.tornado` | `src/bosses/broccoli_head/broccoli_head.ts:154-157` | `sfx_broc_rev` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |
| Zip and fakeout telegraph | `boss.broccoli_head.telegraph.zip` | `src/bosses/broccoli_head/broccoli_head.ts:148-153` | `sfx_broc_rev` | sfx | boss | 1 |  | 90 | `boss:broccoli_head` | new (to generate) |  |

## Boss: The Executive (`boss:the_executive`)

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Each crash arrow lands | `boss.the_executive.arrow_land` | `src/bosses/the_executive/the_executive.ts:378-380` | `sfx_exec_arrow_land` | sfx | boss | 2 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Crash arrows falling | `boss.the_executive.arrow_spawn` | `src/bosses/the_executive/the_executive.ts:356` | `sfx_enemy_dive` | sfx | enemy | 1 |  | 60 | `level:*` | new (to generate) |  |
| Drops onto the arrow; slide uses sfx_player_skid | `boss.the_executive.attack.arrow_slide` | `src/bosses/the_executive/the_executive.ts:420-421` | `sfx_exec_arrow_land` | sfx | boss | 2 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Each throw (briefcase, double, storm) | `boss.the_executive.attack.briefcase` | `src/bosses/the_executive/the_executive.ts:278` | `sfx_exec_throw` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Each column | `boss.the_executive.attack.closing_bell` | `src/bosses/boss_specials.ts:162-166` | `sfx_exec_bell` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Power slide (retrigger every 12 f, rate 0.85); arrow slide :422-431 | `boss.the_executive.attack.dash` | `src/bosses/the_executive/the_executive.ts:391-408` | `sfx_player_skid` | sfx | player | 1 |  | 80 | `gesture` | new (generated) | `skid` |
| Each ribbon (rate 0.8) | `boss.the_executive.attack.red_tape` | `src/bosses/boss_specials.ts:167-171` | `sfx_exec_throw` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Stamp hits the floor (rate 0.7) | `boss.the_executive.attack.stamp` | `src/bosses/boss_specials.ts:173-177` | `sfx_exec_case_land` | sfx | boss | 2 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Case lands, paper storm starts (storm push uses sfx_player_wind_loop rate 1.1, -6 dB, :309-333) | `boss.the_executive.case_land` | `src/bosses/the_executive/the_executive.ts:298-300` | `sfx_exec_case_land` | sfx | boss | 2 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Crash-wave mark, ticker blip (replaces enemy_telegraph via subTelegraph) | `boss.the_executive.crash_wave_mark` | `src/bosses/the_executive/the_executive.ts:365` | `sfx_beam_warn` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Slow motion :558 and tie flies off :561 | `boss.the_executive.final_blow` | `src/bosses/the_executive/the_executive.ts:553-565` | `sfx_exec_tape_stop` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Phase 2 is the roof split | `boss.the_executive.phase` | `src/bosses/boss_base.ts:720` | `sfx_exec_roof_split` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Weak point: phone check (openPose) | `boss.the_executive.phone` | `src/bosses/the_executive/the_executive.ts:491,502` | `sfx_exec_phone` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Rooftop platform shakes (desperation) | `boss.the_executive.platform_crumble` | `src/bosses/the_executive/rooftop.ts:65-69` | `sfx_crumble_shake` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Rooftop platform knocked loose | `boss.the_executive.platform_fall` | `src/bosses/the_executive/rooftop.ts:55-62` | `sfx_crumble_fall` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Rooftop platform restored | `boss.the_executive.platform_restore` | `src/bosses/the_executive/rooftop.ts:72-82` | `sfx_platform_appear` | sfx | world | 1 |  | 50 | `level:*` | new (to generate) |  |
| Cracks flash :441-443, break shake :471 | `boss.the_executive.roof_split` | `src/bosses/the_executive/the_executive.ts:440-472` | `sfx_exec_roof_split` | sfx | boss | 1 |  | 90 | `boss:the_executive` | new (to generate) |  |
| Paper storm push (rate 1.1, -6 dB) | `boss.the_executive.storm` | `src/bosses/the_executive/the_executive.ts:309-333` | `sfx_player_wind_loop` | sfx | player | 1 | yes | 80 | `gesture` | new (generated) |  |

## Stingers

Stingers play on the music bus and duck the current track (−6 dB, 30 ms attack, 300 ms release).

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| levelStarted (not on respawn); ducks the zone music | `level.start` | `src/core/game_state.ts:131` | `stg_level_start` | music | stinger | 1 |  | 85 | `gesture` | new (to generate) |  |

## UI and meta

Story lines draw whole (no typewriter), so blips are one per line or beat, keyed by speaker family: hero (SPROTO; NOBU at rate 0.85), boss (all four bosses), narrator (unnamed voice, cards, secret walls, prompts). Game over itself is the existing `mus_game_over` jingle.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| START on a locked ticket; refused rebind controls_screen.ts:288; blocked toggle settings.ts:39; greyed RESTART pause_menu.ts:290-300 | `ui.error` | `src/ui/zone_select/zone_select.ts:131-136` | `ui_error` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Choices appear | `ui.game_over.choices` | `src/ui/game_over/game_over.ts:119-121` | `ui_blip_narrator` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| exitToHub(): play, then fade music out over the flush | `ui.hub.exit` | `src/hub/hub_client.ts:392-416` | `ui_hub_exit` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Last minute before 10:00: once at 9:00, then every second from 9:50 | `ui.hud.hurry` | `src/ui/hud/hud.ts:159` | `ui_hurry` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Power-up at 3 s or less, once per second (rate 1.3, -6 dB) | `ui.hud.powerup_low` | `src/ui/hud/hud.ts:224` | `ui_hurry` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Teaching prompt shown (Prompts.shown) | `ui.hud.prompt` | `src/core/prompts.ts:28` | `ui_blip_narrator` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| onCancel; pause_menu.ts:392,398,432 and controls_screen.ts:240 stand-ins; bind cancel :272-275,:302-305 | `ui.menu.back` | `src/ui/common/menu.ts:192-196` | `ui_menu_back` | ui | ui | 1 |  | 40 | `gesture` | new (generated) |  |
| Focus change / left-right step (also ticket lever, deadzone, bind listening) | `ui.menu.move` | `src/ui/common/menu.ts:144,161` | `ui_menu_move` | ui | ui | 1 |  | 40 | `boot` | new (generated) | `menu_move` |
| Item chosen; game_over.ts:135-159; controls bind ok :288 | `ui.menu.select` | `src/ui/common/menu.ts:152` | `ui_menu_select` | ui | ui | 1 |  | 40 | `boot` | new (generated) | `menu_select` |
| Resume (PauseMenu.closed; rate 1.1) | `ui.pause.close` | `src/ui/pause/pause_menu.ts:254` | `ui_menu_back` | ui | ui | 1 |  | 40 | `gesture` | new (generated) |  |
| Pause opened (music ducks -14 dB) | `ui.pause.open` | `src/ui/pause/pause_menu.ts:232` | `ui_pause` | ui | ui | 1 |  | 40 | `gesture` | new (generated) | `pause` |
| Option row changed (SOUND, comfort, etc.) | `ui.settings.toggle` | `src/ui/ticket_press/settings.ts:38-51` | `ui_settings_toggle` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Boss intro lines (present.ts:57-61); skip on the defeat line (present.ts:64-68) or play at -6 dB | `ui.story.line.boss` | `src/ui/story/story_overlay.ts:27-31` | `ui_blip_boss` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Story beat or overlay line (story_overlay.ts:27-31) spoken by SPROTO; NOBU at rate 0.85 | `ui.story.line.hero` | `src/ui/story/story_screen.ts:46,71-73` | `ui_blip_hero` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Unnamed voice, zone title cards, secret-wall lines (present.ts:71-77) | `ui.story.line.narrator` | `src/ui/story/story_screen.ts:71-73` | `ui_blip_narrator` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Emerald arrives in the tally (or shown on skip) | `ui.tally.emerald` | `src/ui/tally/score_tally.ts:395,419` | `stg_emerald_get` | music | stinger | 1 |  | 85 | `gesture` | new (to generate) | `emerald_get` |
| NEW BEST! / new rank flash (isNewBest, isNewRank) | `ui.tally.new_best` | `src/ui/tally/score_tally.ts:232,237` | `stg_new_record` | music | stinger | 1 |  | 85 | `gesture` | new (to generate) |  |
| Rank letter / bonus line revealed at count end (before ui_tally_total) | `ui.tally.rank` | `src/ui/tally/score_tally.ts:367-368` | `ui_tally_bonus` | ui | ui | 1 |  | 40 | `gesture` | new (to generate) |  |
| Bonus counting, at most every 1/15 s | `ui.tally.tick` | `src/ui/tally/score_tally.ts:383` | `ui_tally_tick` | ui | ui | 1 |  | 40 | `gesture` | new (generated) | `tally_tick` |
| Count finished (count → hold); also skip-to-total :347-358 | `ui.tally.total` | `src/ui/tally/score_tally.ts:367-368` | `ui_tally_total` | ui | ui | 1 |  | 40 | `gesture` | new (generated) |  |

## Ambience

Beds are shared per zone (acts differ by filter/gain); arena stages have no bed (music only). Beds are lazy (`level:<zone>`), crossfade 1.5 s on stage load and duck −10 dB while paused.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Start at :134 (started :144), fade out at :150 (finished :156); ducks the bed | `ambience.broom_chase` | `src/levels/objects/z2/autoscroll_section.ts:134-150` | `amb_z2_broom_chase` | ambience | ambience | 1 | yes | 20 | `level:z2_wizard_academy` | new (to generate) |  |
| Positional crackle per candle (nearest 2), panned by x | `ambience.candle.near` | `src/levels/objects/z2/candle.ts` | `sfx_candle_loop` | ambience | world | 1 | yes | 50 | `level:z2_wizard_academy` | new (to generate) |  |
| Positional belt loop, panned by x, gain by distance | `ambience.conveyor.near` | `src/levels/objects/z3/conveyor.ts` | `sfx_conveyor_loop` | ambience | world | 1 | yes | 50 | `level:z3_capital_mansion` | new (to generate) |  |
| Bed for Zone 1 act 1 and act 2 (act 2: -3 dB, fewer gulls via low-pass 6 kHz); test zone too | `ambience.level.z1` | `src/levels/common/level_root.ts:198` | `amb_z1_hills` | ambience | ambience | 1 | yes | 20 | `level:z1_retro_rush_hills` | new (to generate) |  |
| Act 2 gorge: distant non-positional layer at -8 dB | `ambience.level.z1.act2` | `src/levels/common/level_root.ts:198` | `amb_z1_waterfall` | ambience | ambience | 1 | yes | 20 | `level:z1_retro_rush_hills` | new (to generate) |  |
| Bed for Zone 2 act 1 and act 2 (act 2 rooftops: high-pass + -2 dB) | `ambience.level.z2` | `src/levels/common/level_root.ts:198` | `amb_z2_academy` | ambience | ambience | 1 | yes | 20 | `level:z2_wizard_academy` | new (to generate) |  |
| Bed for Zone 3 act 1 | `ambience.level.z3.act1` | `src/levels/common/level_root.ts:198` | `amb_z3_mansion` | ambience | ambience | 1 | yes | 20 | `level:z3_capital_mansion` | new (to generate) |  |
| Bed for Zone 3 act 2 (vault) | `ambience.level.z3.act2` | `src/levels/common/level_root.ts:198` | `amb_z3_bunker` | ambience | ambience | 1 | yes | 20 | `level:z3_capital_mansion` | new (to generate) |  |
| Bed for Zone 4 act 1 and act 2 (act 2: +2 dB wind via high-shelf) | `ambience.level.z4` | `src/levels/common/level_root.ts:198` | `amb_z4_neon` | ambience | ambience | 1 | yes | 20 | `level:z4_neon_rush_remix` | new (to generate) |  |
| Positional near each waterfall (act 1) | `ambience.waterfall.near` | `src/levels/objects/z1/waterfall.ts` | `amb_z1_waterfall` | ambience | ambience | 1 | yes | 20 | `level:z1_retro_rush_hills` | new (to generate) |  |
| Positional per lava/poison well (poison flag: rate 0.85 + low-pass); also near lava vents at rest | `ambience.well.near` | `src/levels/objects/hazards/fluid_well.ts:25` | `amb_fluid_well` | ambience | ambience | 1 | yes | 20 | `level:*` | new (to generate) |  |

## Music

All 9 legacy tracks are procedural placeholders, kept (the user decides on replacements). Boss music: each boss has its own p1/p2 pair; `mus_boss` (legacy `boss`) and `mus_boss_p2` are the shared fallback pair used when a per-boss file is missing.

| Event | Trigger | Hook (file:line) | Sound id | Bus | Group | Var | Loop | Pri | Scope | Status | Legacy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Tally jingle (4.2 s, once) | `music.act_clear` | `src/levels/common/level_root.ts:338` | `mus_act_clear` | music | music | 1 |  | 100 | `level:*` | existing | `act_clear` |
| boss_intro: after stg_boss_intro, on the downbeat (arena.ts:252 sets root.music) | `music.boss.broccoli_head.p1` | `src/bosses/arena.ts:190-197` | `mus_boss_broccoli_head_p1` | music | music | 1 | yes | 100 | `boss:broccoli_head` | new (to generate) |  |
| phaseChanged(2) crossfade after stg_boss_phase_riser; phase 3 stays on p2 + tension | `music.boss.broccoli_head.p2` | `src/bosses/boss_base.ts:711-721` | `mus_boss_broccoli_head_p2` | music | music | 1 | yes | 100 | `boss:broccoli_head` | new (to generate) |  |
| Shared fallback for every boss p1 theme (scene_router.ts:209, level_root.ts:372) | `music.boss.fallback_p1` | `src/bosses/arena.ts:252` | `mus_boss` | music | music | 1 | yes | 100 | `boss:*` | existing | `boss` |
| Shared fallback p2: phaseChanged(2) crossfade, bar-quantised; phase 3 adds tension | `music.boss.fallback_p2` | `src/bosses/boss_base.ts:720` | `mus_boss_p2` | music | music | 1 | yes | 100 | `boss:*` | new (generated) |  |
| boss_intro: after stg_boss_intro, on the downbeat (arena.ts:252 sets root.music) | `music.boss.library_demon.p1` | `src/bosses/arena.ts:190-197` | `mus_boss_library_demon_p1` | music | music | 1 | yes | 100 | `boss:library_demon` | new (to generate) |  |
| phaseChanged(2) crossfade after stg_boss_phase_riser; phase 3 stays on p2 + tension | `music.boss.library_demon.p2` | `src/bosses/boss_base.ts:711-721` | `mus_boss_library_demon_p2` | music | music | 1 | yes | 100 | `boss:library_demon` | new (to generate) |  |
| boss_intro: after stg_boss_intro, on the downbeat (arena.ts:252 sets root.music) | `music.boss.rug_pull.p1` | `src/bosses/arena.ts:190-197` | `mus_boss_rug_pull_p1` | music | music | 1 | yes | 100 | `boss:rug_pull` | new (to generate) |  |
| phaseChanged(2) crossfade after stg_boss_phase_riser; phase 3 stays on p2 + tension | `music.boss.rug_pull.p2` | `src/bosses/boss_base.ts:711-721` | `mus_boss_rug_pull_p2` | music | music | 1 | yes | 100 | `boss:rug_pull` | new (to generate) |  |
| boss_intro: after stg_boss_intro, on the downbeat (arena.ts:252 sets root.music) | `music.boss.the_executive.p1` | `src/bosses/arena.ts:190-197` | `mus_boss_the_executive_p1` | music | music | 1 | yes | 100 | `boss:the_executive` | new (to generate) |  |
| phaseChanged(2) crossfade after stg_boss_phase_riser; phase 3 stays on p2 + tension | `music.boss.the_executive.p2` | `src/bosses/boss_base.ts:711-721` | `mus_boss_the_executive_p2` | music | music | 1 | yes | 100 | `boss:the_executive` | new (to generate) |  |
| Game over jingle (5.8 s, once) | `music.game_over` | `src/ui/game_over/game_over.ts:87` | `mus_game_over` | music | music | 1 |  | 100 | `gesture` | existing | `game_over` |
| Zone 1 acts and test zone (level_root.ts:198,374; story card story_screen.ts:126) | `music.level.z1` | `src/core/scene_router.ts:209` | `mus_z1` | music | music | 1 | yes | 100 | `level:z1_retro_rush_hills` | existing | `z1` |
| Zone 2 acts | `music.level.z2` | `src/core/scene_router.ts:209` | `mus_z2` | music | music | 1 | yes | 100 | `level:z2_wizard_academy` | existing | `z2` |
| Zone 3 acts | `music.level.z3` | `src/core/scene_router.ts:209` | `mus_z3` | music | music | 1 | yes | 100 | `level:z3_capital_mansion` | existing | `z3` |
| Zone 4 acts (must stay faster than z1) | `music.level.z4` | `src/levels/z4/zone.ts:55` | `mus_z4` | music | music | 1 | yes | 100 | `level:z4_neon_rush_remix` | existing | `z4` |
| Credits | `scene.ending` | `src/ui/ending/ending.ts:95` | `mus_title` | music | music | 1 | yes | 100 | `gesture` | existing | `title` |
| Title (Ticket Press) | `scene.title` | `src/ui/zone_select/zone_select.ts:88` | `mus_title` | music | music | 1 | yes | 100 | `gesture` | existing | `title` |
| Unreachable in normal play (no goZoneSelect caller) | `scene.zone_select` | `src/ui/zone_select/zone_select.ts:88` | `mus_zone_select` | music | music | 1 | yes | 100 | `gesture` | existing | `zone_select` |
| Ending prelude cards | `story.portal_incomplete` | `src/ui/story/story_screen.ts:50` | `mus_title` | music | music | 1 | yes | 100 | `gesture` | existing | `title` |

## Legacy name → new id

The 28 contract SFX names and 9 music names keep working; each resolves through the manifest's `legacy` field.

| Legacy name | New id | Status | Notes |
|---|---|---|---|
| `jump` | `sfx_player_jump` | new (generated) | batch 1 |
| `roll` | `sfx_player_roll` | new (generated) | batch 1 |
| `spindash_charge` | `sfx_player_spindash_charge` | new (generated) | batch 1 |
| `spindash_release` | `sfx_player_spindash_release` | new (generated) | batch 1 |
| `skid` | `sfx_player_skid` | new (generated) | batch 1 |
| `ticket` | `sfx_ticket_pickup` | new (generated) | batch 1 |
| `ticket_loss` | `sfx_ticket_scatter` | new (generated) | batch 1 |
| `hurt` | `sfx_player_hurt` | new (generated) | batch 1 |
| `death` | `sfx_player_death` | new (generated) | batch 1 |
| `spring` | `sfx_spring` | new (generated) | batch 1 |
| `booster` | `sfx_booster` | new (to generate) | world |
| `break_wall` | `sfx_wall_break` | new (to generate) | world |
| `enemy_pop` | `sfx_enemy_pop` | new (to generate) | enemies |
| `checkpoint` | `stg_checkpoint` | new (to generate) | stingers |
| `goal_sign` | `sfx_goal_sign` | new (to generate) | world |
| `boss_hit` | `sfx_boss_hit` | new (to generate) | boss_shared |
| `boss_explode` | `sfx_boss_explode` | new (to generate) | boss_shared |
| `boss_telegraph` | `sfx_boss_telegraph` | new (to generate) | boss_shared |
| `enemy_telegraph` | `sfx_enemy_telegraph` | new (to generate) | enemies |
| `one_up` | `stg_one_up` | new (to generate) | stingers |
| `menu_move` | `ui_menu_move` | new (generated) | batch 1 |
| `menu_select` | `ui_menu_select` | new (generated) | batch 1 |
| `pause` | `ui_pause` | new (generated) | batch 1 |
| `tally_tick` | `ui_tally_tick` | new (generated) | batch 1 |
| `emerald_get` | `stg_emerald_get` | new (to generate) | stingers |
| `item_box` | `sfx_item_box_break` | new (to generate) | world |
| `shield` | `sfx_shield_on` | new (to generate) | world |
| `power_up` | `sfx_power_up` | new (to generate) | world |
| `title` (music) | `mus_title` | existing (placeholder) | 120 BPM, 8 bars |
| `zone_select` (music) | `mus_zone_select` | existing (placeholder) | 128 BPM, 8 bars |
| `z1` (music) | `mus_z1` | existing (placeholder) | 150 BPM, 16 bars |
| `z2` (music) | `mus_z2` | existing (placeholder) | 132 BPM, 16 bars |
| `z3` (music) | `mus_z3` | existing (placeholder) | 112 BPM, 12 bars |
| `z4` (music) | `mus_z4` | existing (placeholder) | 172 BPM, 16 bars |
| `boss` (music) | `mus_boss` | existing (placeholder) | 160 BPM, 8 bars |
| `act_clear` (music) | `mus_act_clear` | existing (placeholder) | 150 BPM, 4.2 s jingle |
| `game_over` (music) | `mus_game_over` | existing (placeholder) | 96 BPM, 5.8 s jingle |

## Boss music

| Boss | Intro → p1 | Phase 2/3 → p2 | BPM | Bars | Fallback pair |
|---|---|---|---|---|---|
| `boss:rug_pull` | `mus_boss_rug_pull_p1` | `mus_boss_rug_pull_p2` | 152 | 31 | `mus_boss` / `mus_boss_p2` |
| `boss:library_demon` | `mus_boss_library_demon_p1` | `mus_boss_library_demon_p2` | 140 | 31 | `mus_boss` / `mus_boss_p2` |
| `boss:broccoli_head` | `mus_boss_broccoli_head_p1` | `mus_boss_broccoli_head_p2` | 168 | 31 | `mus_boss` / `mus_boss_p2` |
| `boss:the_executive` | `mus_boss_the_executive_p1` | `mus_boss_the_executive_p2` | 176 | 31 | `mus_boss` / `mus_boss_p2` |

The director plays `stg_boss_intro` at engage, starts p1 on the next downbeat, and on `phaseChanged(2)` plays `stg_boss_phase_riser` and crossfades to p2 on the bar. Phase 3 stays on p2 with added tension. If a per-boss file is missing, the shared pair `mus_boss` (160 BPM, placeholder) and `mus_boss_p2` (160 BPM, 31 bars) is used.

## Deferred for budget (fallback in use)

These were left out to keep the size estimate under budget. They can be added later if the measured sizes leave room.

| Candidate | Current fallback |
|---|---|
| `ui_blip_nobu` | `ui_blip_hero` at rate 0.85 |
| `ui_resume` | `ui_menu_back` at rate 1.1 |
| `ui_notice` (hub save failed/offline) | silent (DOM notice only) |
| `sfx_player_peelout_loop` | `sfx_player_spindash_charge` retriggered by charge |
| `sfx_player_time_focus` | `sfx_player_speed_whoosh` at rate 0.6 |
| `sfx_player_crush` | `sfx_player_death` + `sfx_ram_slam` |
| `sfx_roll_tube_loop` | `sfx_player_roll_loop` +2 dB |
| `sfx_shield_bounce` | `sfx_bumper` at rate 0.8 |
| `sfx_power_down` | `sfx_platform_vanish` at rate 0.8 |
| `sfx_gate_slam` / `sfx_gate_open` | `sfx_ram_slam` / `sfx_door_open` |
| `sfx_ticket_refill` | `sfx_ticket_scatter` at rate 1.1, −6 dB |
| `sfx_boss_sub_telegraph` | `sfx_boss_telegraph` at rate 1.25, −4 dB |
| `sfx_ram_retract` | `sfx_ram_warn` at rate 0.8 |
| `sfx_rug_whistle`, `sfx_exec_ticker` | `sfx_enemy_dive`, `sfx_beam_warn` |
| `sfx_broc_tornado_loop`, `sfx_exec_paper_loop` | `sfx_player_wind_loop` at rate 1.3 / 1.1 |
| Act-2 ambience beds (z1 gorge, z2 night rooftops, z4 rooftop wind) | shared zone bed with filter/gain changes |

## Totals

**Ids by status** (155 manifest entries): existing 9 (the 9 legacy music tracks),
new and already generated 21 (20 batch-1 SFX/UI + `mus_boss_p2`), new and still to generate
125 (117 prompts in `prompts.json` + 8 per-boss music tracks generated separately), synth 0.

**prompts.json**: 117 entries (109 SFX/UI/stingers + 8 ambience), 138 files to generate.

| Prompt group | Entries | Generated seconds | Est. credits |
|---|---|---|---|
| `world` | 19 | 11.6 | 24 |
| `hazards` | 19 | 12.7 | 27 |
| `enemies` | 15 | 10.0 | 20 |
| `player` | 8 | 7.3 | 16 |
| `boss_shared` | 8 | 5.6 | 13 |
| `boss_rug_pull` | 5 | 3.2 | 8 |
| `boss_library_demon` | 5 | 3.2 | 8 |
| `boss_broccoli_head` | 7 | 4.6 | 10 |
| `boss_the_executive` | 7 | 5.0 | 12 |
| `stingers` | 8 | 16.0 | 32 |
| `ui` | 8 | 4.0 | 8 |
| `ambience` | 8 | 128.0 | 224 |
| **Total** | **117** | **211.2** | **402** |

**Credits**: about 402 credits at 1.7 credits/s × duration × takes (minimum 1 per entry). The cap is 15,799;
batch 1 and `mus_boss_p2` (360) are already spent, and per-boss music is budgeted separately.

**Delivered bytes** (the ≤ 5.5 MB target covers SFX, UI, stingers and ambience; all music is excluded). Estimates
use the generated duration as an upper bound: SFX/UI/stingers 15 KB/s Opus 64k `.ogg` and 12 KB/s AAC 96k `.m4a`;
ambience 10 KB/s Opus 80k and 12 KB/s AAC 96k.

| Part | .ogg | .m4a | Both |
|---|---|---|---|
| Batch 1 (measured on disk) | 0.137 MB | 0.219 MB | 0.356 MB |
| New SFX/UI/stingers (83.2 s generated) | 1.248 MB | 0.998 MB | 2.246 MB |
| New ambience (128 s generated) | 1.280 MB | 1.536 MB | 2.816 MB |
| **Total against the 5.5 MB target** | **2.665 MB** | **2.753 MB** | **5.418 MB** |
| Music, excluded: `mus_boss_p2` (measured) | 0.586 MB | 0.773 MB | 1.359 MB |

Batch 1 measured 16.9 KB per generated second for both formats together (trimming shortens the
delivered files), against 27 KB/s in the formula. At that measured rate the new SFX/UI/stingers would be about
1.402 MB instead of 2.246 MB, so the formula total above is a ceiling. The deferred items can come back if
the measured sizes after batch 2 leave room.
