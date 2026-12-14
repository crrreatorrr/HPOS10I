# Audio spec gaps

This compares `AUDIO_SPEC.md` (the shared kit spec in the `audio-overhaul` workspace, §2–§9) with
the code after the architecture pass of 2026-12-14 (the working tree on top of `e0e790f`).
References name a file and a symbol rather than a line, because the lines are still moving. The
design itself is in `SOUND_ARCHITECTURE.md`, which was rewritten in this pass to match the code;
its §3 lists the deliberate deviations from §9.

Status values:

- **built**: works as the spec asks (or as a documented deviation).
- **partial**: some of it works; the gap is named.
- **missing**: no code for it.
- **blocked-on-generation**: the code is in place, but the sound file is not generated yet. The
  entry is `pending` in the manifest and plays a legacy file, a stand-in or nothing.

## 1. Spec requirements

### §2 Hard rules

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 2.1 | Keep existing music | built | 9 `mus_*` entries, `status: existing`, `placeholder: true` | Nothing. Trimmed to −16 LUFS by `gainDb`. |
| 2.3 | Budget raise written up, audio off the critical path | built | `tools/qa/web_check.mjs` (total 40 MB, gzip 25 MB); `Audio.attach` / `unlock` | Nothing. Only the two boot sounds load before the gesture. |
| 2.4 | Audio is never authoritative | built | `BossAudio`, `LevelAudio`, `PlayerAudio` only listen and read public state | Nothing. |
| 2.5 | No secrets in the repo | built | manifest `source` | Nothing. |

### §3 Mixer

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 3.1 | Buses master, music, ambience, sfx, ui | built | `audio.ts` `buildGraph` | Nothing. Extra: loops, music duck, npc. |
| 3.2 | Voice bus | missing (not needed) | none | No voice lines. |
| 3.3 | sfx sub-groups player, enemy, boss, world | partial | manifest `group`; `npc` bus | Groups set priority and distance. The only group gain node is `npc` (every non-player sfx), used for the final-blow dip. |
| 3.4 | Bus gains; saved sliders; mute kept | built | `Audio.setVolumes`; `Settings` (`volMaster`, `volMusic`, `volSfx`) | Nothing. |
| 3.5 | Music −6 dB under voice | built (unused) | `duck: "voice"` → `DUCK.voice` | No entry uses it; the game has no voice lines. |
| 3.6 | Music −4 dB, ~250 ms, under heavy impacts | blocked-on-generation | `Audio.duckFor`; manifest `duck` on 8 impact entries | All 8 impact entries are pending. `sfx_boss_explode` plays its legacy file meanwhile. |
| 3.7 | Duck envelope 30/300 ms | built | `DUCK.impact`; `MusicDirector.duck` | Nothing. |
| 3.8 | Master limiter | built | `LIMITER` | Nothing. Matches §9 exactly. |

### §4 Engine

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 4.1 | One context, created in the first gesture, iOS states handled | built | `Audio.unlock`, `onStateChange`, `tickContext` | Nothing. |
| 4.2 | Decode once, cache buffers | built | `audio.ts` loader | Nothing. |
| 4.3 | Scopes; unload level scopes on leaving | built | `stageScopes`, `Audio.loadScopesFor`, `unloadStageScopes` | Arenas now load `level:*`. No entry uses `zone:`. |
| 4.4 | Max instances per sound | built | `admit`, `ENTRY_DEFAULTS.maxInstances` | Nothing. |
| 4.5 | Cap per bus, global cap | built | `VOICE_CAPS`, `VOICES.globalCap` 32 | Nothing. |
| 4.6 | Priority; steal lowest, oldest; victims first | built | `admit`, `chooseVictim` | Nothing. |
| 4.7 | Variants, no immediate repeat | built | `pickVariant` | Nothing. |
| 4.8 | Pitch and gain jitter | built | `jitter`; manifest `pitchJitter` | Nothing. |
| 4.9 | 2D pan by screen x, ±0.6 | built | `panFor` | Nothing. |
| 4.10 | Distance rolloff | built | `placeSound`; `soundAt`; `LoopHandle.setPos` | Applies to enemy and world sounds. A caller that passes no y gets the x-only fade. |
| 4.11 | Tab hidden | built | `HIDDEN`, `visibilitychange` handler | Nothing. |
| 4.12 | Missing file: legacy, else silent, logged once in dev | built | `warnOnce`, legacy fallback, `standIn` | Nothing. |

### §5 Music director

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 5.1 | States `menu`, `explore`, `boss_intro`, `boss_p1`, `boss_p2`, `victory`, `defeat` | built | `MusicState` | Nothing. Extra: `silent`, `boss_approach`, `boss_p3`, `final_blow`, `jingle`. |
| 5.2 | State `combat` | missing (not needed) | none | A platformer has no combat mode. |
| 5.3 | `low_health` | built | `setLowHealth`; `LevelAudio.lowHealth` | Trigger is a deviation (SOUND_ARCHITECTURE §3). |
| 5.4 | Quantise to bar or beat, else 1.5 s crossfade | built | `request` (`'bar'` mode), `quantise`, `trackTiming` | Nothing. |
| 5.5 | Base and intense theme per boss | built | `mus_boss_<id>_p1/_p2`; `bossPhase(2)` | Nothing. 0.4 s crossfade, offset by bar index. |
| 5.6 | Boss intro: music −18 dB, sting, theme on the downbeat | blocked-on-generation | `bossIntro` | `stg_boss_intro` and the gate slam `sfx_ram_slam` are pending. Without the sting, p1 starts 1.6 s after engage. |
| 5.7 | Phase change: riser into a hit, then the intense theme | blocked-on-generation | `bossPhase` | `stg_boss_phase_riser` is pending. `stg_boss_phase_hit` exists (shared pack). |
| 5.8 | Low health: 1.2 kHz low-pass, heartbeat | built | `setLowHealth`, `setHeartbeat` | Nothing. `sfx_heartbeat_loop` comes from the shared pack. |
| 5.9 | Final blow: near-silence, death sound, victory stinger | blocked-on-generation | `doFinalBlow`, `bossExploded`, `BossAudio.onDefeated` | The timing is built. `sfx_boss_final_blow`, the per-boss final sounds and `stg_boss_victory` are pending. See §4 finding 1. |
| 5.10 | Stingers on the music bus that duck the track | partial | `playStinger`, `duckFor`, the stinger queue | `stg_checkpoint`, `stg_one_up`, `stg_emerald_get` play legacy files; `stg_new_record` and the boss stingers are pending; nothing plays `stg_level_start`. |

### §6 Files and loudness

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 6.1 | Music Opus and AAC, −16 LUFS | partial | `audio/music/`; manifest `gainDb` | The 9 kept tracks are Vorbis, trimmed in the manifest (SOUND_ARCHITECTURE §2.2), not re-encoded. |
| 6.2 | Ambience loops at −24 LUFS | blocked-on-generation | 8 `amb_*` entries, all pending | No ambience file exists. |
| 6.3 | SFX peak-normalised, short leading silence, loop seams | partial | new stems in `audio/sfx/` | No repo test checks loudness, peak, seam or leading silence. |
| 6.4 | File names `<category>_<event>[_<variant>]` | partial | `audio/sfx/` | The 37 kept files use old names; the boss music stems have no `mus_` prefix. |
| 6.5 | Folder | built | `audio/{sfx,music,ambience}` | Nothing. |

### §7 Manifest

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 7.1 | `sound_manifest.json` with the spec fields | built | 156 entries; `audio_manifest.ts` | Nothing. Extra fields: `legacy`, `standIn`, `pending`, `fallback`, `placeholder`, `bpm`, `bars`, `beatsPerBar`, `loopSeconds`, `lengthSec`, `duck`. |
| 7.2 | `status`: `existing`, `new`, `synth` | partial | manifest | 47 `new` entries are `pending: true`. No entry uses `synth`. |
| 7.3 | `source` record per generated sound | built | manifest `source` | 29 entries carry a generation id; the 2 shared-pack entries carry `pack`. |

### §8 Tests

| # | Requirement | Status | Where | What is missing |
|---|---|---|---|---|
| 8.1 | Every id has files; every trigger maps to an id | partial | `tests/core/audio_manifest.test.ts`; `tests/core/audio_duck_table.test.ts` | Literal ids in `src` and the boss and level tables are checked. Ids built at runtime are not, and the manifest's `triggers` field is never checked against the code. |
| 8.2 | Asset QA (`process-audio.mjs --check`) | missing | none | Not in `npm test` or the gate. |
| 8.3 | Director test with a fake clock | built | `tests/core/audio_director.test.ts`, `tests/core/music_director.test.ts` | Nothing. |
| 8.4 | Suite, type check, budgets | built | `tools/lead/gate.sh`, `tools/qa/web_check.mjs` | Nothing. |
| 8.5 | Browser playtest menu → level → boss with the director log | partial | `window.hpos.audio`; `?audiolog=1` → `window.__audioLog`; `tools/qa/smoke.mjs` (format and request counts) | No automated run walks menu → act → boss and reads the log. |

### §9 Shared values

| Item | Status | Where | Notes |
|---|---|---|---|
| Gameplay never reads the audio clock | built | callers only listen | Nothing. |
| Context in the first gesture, try/catch, silent on failure | built | `Audio.unlock` | Nothing. |
| Gesture listeners never removed; resume when not `running` | built | `GESTURES`, `onStateChange`, `tickContext` | Adds `mousedown` (deviation). |
| Gamepad button-poll unlock and hint | built | `tickContext`, `unlockHintChanged` | Nothing. |
| Everything through the limiter; no other context | built | `buildGraph` | Nothing. |
| admit() victims first; global cap 32 | built | `admit` | Nothing. |
| Limiter −6 dB, knee 0, 8:1, 3/250 ms | built | `LIMITER` | Nothing. |
| Keyed ducks, deepest wins | built | `MusicDirector.duck`, `BusDuck` | Nothing. |
| Stinger duck −8 dB, 50/500 ms | built | `DUCK.stinger`; `duck(db, ms, sting)` | The sting flag has landed; `Audio.play` passes it for stingers. |
| Final blow −30 dB, non-player sfx −12 dB, 10/220/300 ms | built | `doFinalBlow`; `onMusicTransition` → `npc` bus | See §4 finding 1. |
| Pause −8 dB + 900 Hz, ambience −10 dB | built | `DUCK.pause` | Envelope 150/250 ms (deviation). |
| Low health 25 %/30 %, 1.2 kHz, heartbeat −8 dB | built (deviation) | `setLowHealth` | Trigger is "0 tickets after a hit". |
| Steal fade 15 ms; repeat gap 25 ms `minGapMs` | built | `VOICES` | No entry sets its own `minGapMs` yet. |
| Tab hidden 50 ms / 150 ms | built | `HIDDEN` | Nothing. |
| Sliders v², saved; mute separate | built | `setVolumes`, `Settings` | Nothing. |
| HRTF at most 8 | not used | `audio_spatial.ts` | StereoPanner only (deviation). |
| iOS silent switch respected | built | no `navigator.audioSession` call | Nothing. |
| Transitions: bar ≥ 0.1 s ahead, else beat past 2.5 s; 1.5 s without tempo | built | `MUSIC_TIMING` | Nothing. |
| p1 → p2 on a bar, offset carried, 0.4 s crossfade | built (deviation) | `bossPhase`, `phraseOffset` | Bar ≥ 0.5 s ahead; offset by bar index. |
| Decoded length is the grid's source of truth | built | `trackTiming` | Nothing. |
| Manifest `music: { bpm, beatsPerBar, bars, loopSeconds }` | partial | manifest | The fields are flat on the entry, not nested under `music`. Needs the manifest owner and `audio_manifest.ts`. |
| Manifest `duck: "impact" \| "voice" \| { db, holdMs }` | built | `SoundDuck` | `{ db, ms }` still read (deviation). |
| Manifest `spatial: false \| "2d" \| "3d"` | missing | none | Placement is decided by `group` (enemy and world fade) and by whether the caller passes x and y. |
| Manifest `fallback: "synth:…" \| "legacy:…" \| null` | partial | `fallback`, `legacy` | `fallback` holds another entry's id (boss p1/p2 → the shared pair); the legacy file is the separate `legacy` field. No synth fallbacks. |
| camelCase everywhere | built | manifest, config | Nothing. |
| `?audiolog=1` → `window.__audioLog` | built | `Audio.attach`, `onMusicTransition` | Nothing. |
| Shared pack: heartbeat, riser, phase hit, intro impact | partial | `sfx_heartbeat_loop`, `stg_boss_phase_hit` | The riser and intro impact are not in the pack yet; `stg_boss_phase_riser` and `stg_boss_intro` stay pending. |
| Stingers within ±3 LU of −16 LUFS | partial | `stg_boss_phase_hit` | Only one stinger exists; not measured in this repo. |
| Kept tracks trimmed to −16 LUFS by `gainDb` | built | manifest `gainDb`; `LEGACY_MUSIC_TRIM` | Nothing. |

## 2. Generation backlog

- **47 of 156 manifest entries are pending.** Generated: 98 new entries (every boss sound and
  theme, stingers, most hazards and enemies, UI, and the 9 new music tracks). Existing: 11 (the 9 kept tracks, plus `sfx_heartbeat_loop` and
  `stg_boss_phase_hit` from the shared pack).
- **Generation is paused:** the second generation batch (2026-12-14) made The Executive's
  full-length phase-2 track and 82 SFX, then stopped at the account's daily generation limit.
  When it resumes, regenerate, then run
  `node audio/tools/patch_manifest.mjs audio/sound_manifest.json`, `npx vitest run
  tests/core/audio_manifest.test.ts tests/core/audio_duck_table.test.ts` and the budget check.
- Pending entries that play a legacy file meanwhile: `sfx_booster`, `sfx_wall_break`,
  `sfx_item_box_break`, `sfx_shield_on`, `sfx_power_up`, `sfx_goal_sign`, `sfx_enemy_pop`,
  `sfx_enemy_telegraph`, `sfx_boss_hit`, `sfx_boss_explode`, `sfx_boss_telegraph`,
  `stg_checkpoint`, `stg_one_up`, `stg_emerald_get`.
- Pending entries with a stand-in: 8 warnings on `sfx_enemy_telegraph` (`sfx_vent_warn`,
  `sfx_burrower_warn`, `sfx_ram_warn`, `sfx_candle_sputter`, `sfx_shelf_rattle`, `sfx_stair_glow`,
  `sfx_beam_warn`, `sfx_enemy_lock_on`) and `sfx_boss_explode_big` on `sfx_boss_explode`.
- All other pending entries are silent, including every `amb_*` bed, the boss intro, riser and
  victory stingers, and every per-boss SFX.
- Manifest ids that no code plays: `sfx_invincibility_on`, `sfx_enemy_propeller_loop`,
  `sfx_player_bump`, `sfx_step_grass`, `sfx_step_stone`, `sfx_step_marble`, `sfx_step_metal`,
  `stg_level_start`, `ui_hub_exit`.

## 3. Doc and code: what this pass fixed

Phase 1 listed where the old SOUND_ARCHITECTURE.md disagreed with the code. The rewrite follows
the code, so those items (ids, priorities, `AUDIO_CONFIG`, `MusicBackend`, states, scopes, groups,
boss tables, ambience ids, duck values) are gone. The code also changed:

- Arenas load `level:*`, so the gate slam, gate open, borrowed hazard sounds and `mus_act_clear`
  preload with the arena.
- Impact and stinger ducks are in the manifest (§2.10 table, checked by a test).
- `introStingFallbackSec` is used; `tapeStop` is a run-down inside the final blow, not a separate
  `silent` state.
- Low health uses 1.2 kHz in arenas too; the heartbeat plays at −8 dB (manifest `gainDb` 0).
- The arena bed no longer drops a second time in the fight (it reached about −20 dB); the
  director's −6 dB dip is the only one.
- Zone and menu changes are bar-quantised.
- The hot-path allocations listed in Phase 1 (emitters, `makeRoom`, `BossAudio.physicsProcess`,
  per-tick loop options) are gone.

Still open from Phase 1:

- Music is not prefetched for the next stage, and the boss scope is not prefetched at the act 2
  tally.
- The hub exit does not call `fadeAll` or play `ui_hub_exit`.
- No code calls `Audio.ambience.sweeteners`, and no `amb_sw_*` ids exist.
- An emitter handle's `setGain` only stores the value until the next tick, and its `active` is
  always true even when no loop runs (`Emitter` in `audio.ts`).

## 4. Findings in this pass

1. **The final-blow dip catches the boss's own final sounds.** The engine dips the `npc` bus
   (every non-player sfx, boss group included) −12 dB for 10 + 220 ms, then releases over 300 ms.
   `BossAudio.onDefeated` plays `sfx_boss_final_blow` and the boss's final sound 15 frames
   (250 ms) later, so they start about 10 dB down and swell back over 0.3 s. That fits §9's
   wording ("non-player sfx −12 dB") but probably not its intent. It is inaudible today because
   those sounds are pending. Options: route the final-blow cues past `npc`, or play them after the
   release.
2. **A static loop does not follow the camera.** The engine places a loop when it starts and when
   its owner calls `setPos`. `HazardCycle.holdLoopStep` calls `setPos` only when the hazard moves,
   so while the camera scrolls during a hold, the hold loop keeps its old pan and rolloff. Holds
   are short, so this is minor.
3. **The boss-priority floor applies to no sound today.** Distance only touches the `enemy` and
   `world` groups, and none of their entries has priority 90 or more. Boss sounds never fade.
4. **`tensionHit` is empty**, so phase-3 tension hits and the comfort-motion `softTension` setting
   have no audible effect yet.
5. `tests/ui/ui_audio.test.ts` cites "SOUND_ARCHITECTURE.md §3 WP4". The work-package section is
   gone (§3 is now the deviations); the citation should be §2.10.
