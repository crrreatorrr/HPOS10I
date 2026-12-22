# HPOS10I sound architecture

This describes the audio code after the architecture pass of 2026-12-14. The code is the source of
truth; where this page and the code disagree, the page is wrong. The per-event sound list is in
`SOUND_MAP.md`, the audit that started the overhaul in `SOUND_QA.md`, and the spec status and the
generation backlog in `SPEC_GAPS.md`. The shared kit spec is `AUDIO_SPEC.md` in the
`audio-overhaul` workspace; §3 below lists where this game deliberately differs from its §9.

| file | what it holds |
|---|---|
| `src/core/audio.ts` | The engine (`Audio`): context, graph, bank, loading, voices, loops, ambience, the director's backend |
| `src/core/audio_config.ts` | Every mix constant: `DUCK`, `HIDDEN`, `VOICES`, `AUDIO_CONFIG`, `DIRECTOR_IDS`, `BUS_DB`, `LIMITER`, `VOICE_CAPS`, `ENTRY_DEFAULTS`, `PAN`, `SPATIAL`, `RECOVERY` |
| `src/core/audio_spatial.ts` | Pure 2D placement: pan, rolloff, low-pass |
| `src/core/audio_voices.ts` | Pure helpers: variants, jitter, victim choice, emitter gain |
| `src/core/audio_manifest.ts` | Manifest types, normalising, scopes |
| `src/core/music_director.ts` | The music state machine over a `MusicBackend` (no Web Audio) |
| `audio/sound_manifest.json` | The sound bank (156 entries) |
| `audio/tools/patch_manifest.mjs` | The post-pass that sets scopes, trims, ducks, pending and stand-ins |

## 1. Rules

- Audio is never authoritative. Gameplay never reads the audio clock, and nothing in a fight or an
  act waits on a sound. Every public `Audio` method catches its own errors and is a silent no-op
  before the first gesture, in node tests and for unknown or pending ids.
- Every sound goes through the bus graph to the master limiter. Nothing else creates an
  `AudioContext` or connects to `ctx.destination`.
- Callers name a sound and a world position. Which file, how loud, how panned and whether it ducks
  the music are manifest and engine decisions.

## 2. Architecture

### 2.1 Context lifecycle and bus graph

**Context.** `Audio.attach(window)` at boot creates no context. It picks the file format, wires the
gesture listeners (`pointerdown`, `keydown`, `touchend`, `click`, `mousedown`, never removed),
`visibilitychange` and `gamepadconnected`, and reads `?audiolog=1`. The first gesture calls
`Audio.unlock()`, which creates the context and builds the graph inside one try/catch. If that
throws, the game stays silent for the session. Then:

- A `statechange` listener resumes the context whenever it is not `running` (iOS reports
  `interrupted`). `tick()` also retries `resume()` every 60 frames (`RECOVERY.resumeEveryFrames`).
- A gamepad press while locked tries to unlock every 30 frames, up to 10 tries, and raises the
  "click or press a key for sound" hint (`unlockHintChanged`).
- After unlock every non-music sound is preloaded (`preloadAllSfx`); only the two boot menu sounds
  are fetched before the gesture.
- Hidden tab: the master ramps to silence over 50 ms (`HIDDEN.fadeOutSec`), then the context
  suspends. On return it resumes and the master fades in over 150 ms (`HIDDEN.fadeInSec`).

**Graph** (`createGain` order is tested: sfx, music, master first):

```
one-shot → [lowpass] → gain → [StereoPanner] → npc (#8, non-player sfx) ─┐
                                              player sfx ───────────────┴→ sfx (#1)
loops    → [lowpass] → gain → [StereoPanner] → loops (#6) ───────────────→ sfx
stingers ──────────────────────────────────────────────────────────────→ music (#2)
tracks → musicDuck (#7) → musicFilter ─────────────────────────────────→ music
ambience beds, emitters, sweeteners ───────────────────────────────────→ ambience (#4)
ui ────────────────────────────────────────────────────────────────────→ ui (#5)
sfx, music, ambience, ui → master (#3) → limiter → destination
```

- Bus levels (`BUS_DB`): sfx −3, music −0.4, ui −3, ambience 0, master 0. User volumes multiply in
  (§2.10).
- The `npc` bus carries every one-shot of the sfx pool whose group is not `player`. Its only job
  is the final-blow dip (§2.8).
- Limiter (`LIMITER`): a `DynamicsCompressor` at threshold −6 dB, ratio 8, knee 0, attack 3 ms,
  release 250 ms.
- Optional nodes (compressor, biquad, stereo panner) are created only where the context has them;
  without them the sound plays unfiltered or centred.

### 2.2 Sound bank (`audio/sound_manifest.json`)

`{ version: 1, sounds: SoundEntry[] }`, typed and normalised in `src/core/audio_manifest.ts`.
`SoundBank.resolve(idOrLegacy)` finds an entry by id or by its `legacy` name.

- **Core fields:** `id` (prefix `sfx_`, `ui_`, `stg_`, `mus_`, `amb_`), `bus`, `group` (`player`,
  `enemy`, `world`, `boss`, `ui`, `stinger`, `ambience`, `music`), `files`, `variants`, `loop`,
  `priority` (music 100, boss 90, stinger 85, player 80, enemy 60, world 50, ui 40, ambience 20),
  `maxInstances` (default 4), `gainDb`, `pitchJitter` (default 0.03), `gainJitterDb` (default
  1.5), `scope`, `status`, `legacy`, `fallback`.
- **Music fields:** `bpm`, `beatsPerBar`, `bars`, `loopSeconds`, `lengthSec`.
- **`duck`:** `"impact"`, `"voice"`, `{ db, holdMs? }` or null. The old `{ db, ms }` shape is still
  read (`holdMs ?? ms`); no entry uses it. See §2.10 for the table.
- **`minGapMs`:** the repeat gap for one sound (default 25 ms, `VOICES.minGapMs`). No entry sets it
  yet.
- **`pending: true`:** a new entry whose file is not generated. It resolves, so callers can use the
  id now, but it plays only its `legacy` file, its `standIn` or nothing.
- **`standIn`:** another entry's id to play until this one exists (the 8 hazard warnings use
  `sfx_enemy_telegraph`; `sfx_boss_explode_big` uses `sfx_boss_explode`).
- **`source`:** prompt, model, generation id and credits, or `pack` for the shared pack. The build
  strips `source` and `triggers`.

**Counts** (2026-12-14): 156 entries; 145 new and generated, 0 pending, 11 existing (the
9 kept placeholder tracks, plus `sfx_heartbeat_loop` and `stg_boss_phase_hit` from the shared pack
`audio-overhaul/shared-pack`).

**Placeholder music loudness.** The 9 kept tracks are not re-encoded. Each gets
`gainDb = −16 − measured LUFS`, so it sits at −16 LUFS like the new music:

| track | title | zone_select | z1 | z2 | z3 | z4 | boss | act_clear | game_over |
|---|---|---|---|---|---|---|---|---|---|
| gainDb | −8.0 | −6.0 | −6.2 | −4.5 | −7.9 | −7.7 | −6.5 | −7.6 | −7.8 |

The same values are in `LEGACY_MUSIC_TRIM` (`audio.ts`), which is used when a kept track still has
`gainDb` 0 and when a legacy file stands in for a new track. `mus_boss` is only the fallback for a
boss with no p1 of its own. `mus_zone_select` is never played (the zone select screen opens with
the title music).

**`audio/tools/patch_manifest.mjs`.** Run it after any regeneration:
`node audio/tools/patch_manifest.mjs audio/sound_manifest.json` (needs `ffprobe`). It sets the music
scopes, the loudness trims above, `pending`, `standIn`, the duck map (§2.10), the heartbeat gain
and `loopSeconds` from the decoded files. `stg_boss_phase_hit`'s duck is set in the manifest
directly.

### 2.3 Loading scopes

| scope | loads | unloads |
|---|---|---|
| `boot` | before the gesture (`menu_move`, `menu_select`) | never |
| `gesture` | at unlock | never |
| `music` | on request | the director keeps the current track and the last two decoded |
| `zone:<id>` | with the zone's stages (no entry uses it) | when another stage loads |
| `level:<zone>/<act>`, `level:<zone>`, `level:*` | with an act; arenas load `level:*` too (bosses borrow world sounds, and `mus_act_clear` is `level:*`) | when another stage, the title or the ending loads |
| `boss:*`, `boss:<id>` | with an arena | same |

`stageScopes(zoneId, sceneId, bossId)` builds the list; `SceneRouter.loadStage` calls
`Audio.loadScopesFor`. Within a stage the boss's own pair loads first, then its effects, then the
stage's jingles (non-loop tracks such as `mus_act_clear`), so the jingle is decoded before the
tally needs it. Anything outside the loaded scopes loads on first use and misses that play. Loads
run 6 at a time (`LOAD_CONCURRENCY`); a network failure is retried once after 750 ms, and a file
that fails to decode is retried in the other format. A sound whose download still failed is fetched
again when it is next wanted, at the soonest 15 s later (`RECOVERY.failedRetryMs`), or at once when
the browser comes back online. A missing file (404) is not.

### 2.4 Voices

Pools and caps (`VOICE_CAPS`): sfx 16, loops 6, ui 4, ambience 8, stingers 2; music tracks 3. A
global cap of 32 (`VOICES.globalCap`) covers every one-shot and loop.

`admit()` decides before anything stops:

1. Too soon after the same id (`minGapMs`, measured on `ctx.currentTime`): dropped.
2. It picks victims for the per-id cap (`maxInstances`), the pool cap and the global cap: the
   lowest priority, then the oldest. A victim must have no higher priority than the new sound.
   Loops are reserved: they are never stolen, and a new loop on a full pool is refused (its owner
   asks again next tick).
3. Only if every cap can be met does the new sound start. The victims then fade out over 15 ms
   (`VOICES.stealFadeSec`).

### 2.5 Variation

Variants (`<id>_01`, `<id>_02`…) are chosen at random with no immediate repeat (`pickVariant`).
Each play gets a pitch jitter of ± `pitchJitter` and a gain jitter of ± `gainJitterDb`, on top of
the caller's `rate` and `gainDb`.

### 2.6 Spatial (`src/core/audio_spatial.ts`)

2D only. The listener is the camera centre; `main.ts`'s `AudioDriver` passes the view
(`setView`: centre plus half width and half height, in world pixels) while gameplay is on screen.

- **Pan:** a `StereoPannerNode` at `(x − cx) / halfW`, clamped to ±1, times `PAN.width` 0.6. UI
  sounds, stingers and calls without `x` get no panner. An explicit `pan` wins.
- **Distance** applies only to the `enemy` and `world` groups. Player, boss, UI, ambience and
  stinger sounds never fade with distance. `d` is the distance in half-views (1 = the screen edge):
  `|dx|/halfW`, or with `y` the larger of that and `|dy|/halfH`.

  | call | on screen (d ≤ 1) | off screen | low-pass |
  |---|---|---|---|
  | `x` only | 0 dB | −9 dB per half-view past the edge, at most −18; skipped beyond d = 3 | none |
  | `x` and `y` | 0 dB to d = 0.5, then a quadratic dip to −1.5 dB at the edge | −1.5 dB, then the same fade | from 16 kHz at the edge, exponential to 2.5 kHz at d = 3 |
  | priority ≥ 90 (enemy or world) | as above | never below −9 dB, never skipped | never below 5 kHz |

  No enemy or world entry has priority 90 or more today, so the floor is a guard for later.
- **One-shots:** `Audio.play(id, { x, y })`. Event sounds can use
  `soundAt(at, extra?)` (`src/levels/common/sound_at.ts`), which returns `{ x, y }` plus `extra`.
  Per-tick callers keep their own options object instead.
- **Loops:** `Audio.loop(key, id, { x, y })` places the loop when it starts; the handle's
  `setPos(x, y?)` re-places it, gliding over 50 ms (`SPATIAL.followGlideSec`); `setX(x)` keeps the
  last y. The engine does not re-place loops by itself, so an owner whose source or camera moves
  calls `setPos` each tick. A loop out of range keeps running at −60 dB (`loopFloorDb`) instead of
  stopping.
- **Why StereoPanner, not HRTF:** a side-view 2D game has no front/back or elevation for HRTF to
  render; HRTF convolves every voice (costly on phones) and colours the sound on speakers; and
  Safari's `PannerNode` has had rolloff quirks. The gain and low-pass are computed here instead.

### 2.7 Loops and the player's momentum sound

`Audio.loop(key, id, opts?)` returns a `LoopHandle` (`setRate`, `setGain`, `setPos`, `setX`,
`setLowpass`, `stop`, `active`). The same key returns the live handle. The handle is a no-op until
the file is decoded, so owners call `loop` every tick and stop it in `exitTree`.
`Audio.stopLoop(key, fade?)` stops by key. Loops play through the loops bus, which drops to silence
in 80 ms while paused.

`src/player/player_audio.ts` (`PlayerAudio`) reads public player state each physics tick and
allocates nothing per tick: wind above speed 6 (gain, rate and low-pass rise with speed), the roll
loop while rolling on the ground (rate 0.8–1.4, +0.05 downhill), spindash charge pitch, landings,
skids, whooshes and the invincibility sparkle. Curves: `windParams`, `rollParams`.

### 2.8 Music director (`src/core/music_director.ts`)

States: `silent`, `menu`, `explore`, `boss_approach`, `boss_intro`, `boss_p1`, `boss_p2`,
`boss_p3`, `final_blow`, `victory`, `defeat`, `jingle`. Calls: `setStage`, `request` (through
`Audio.playMusic`), `bossApproach`, `bossIntro`, `bossPhase(n, desperate)`, `bossFinalBlow`,
`tapeStop`, `bossExploded`, `playerDied`, `goal`, `setLowHealth`, `fadeAll`, `duck(db, ms, sting?)`,
`update()` every frame. Every backend call is guarded; a fault is counted (`faults`, `lastFault`)
and never thrown.

**Timing** (`MUSIC_TIMING`):

- `trackTiming(info)` gives the loop length, bars, bar length and beat length. The loop is
  `loopSeconds`, else the decoded length (when bpm × bars agrees within 0.1 s, the bpm grid), else
  bpm × bars. The engine sets the source's `loopEnd` to the same length.
- **Zone and menu changes:** with a bar grid, the new track starts on the next bar at least 0.1 s
  ahead, or on the next beat when that bar is more than 2.5 s away. Without tempo data: a 1.5 s
  equal-power crossfade.
- **Boss intro:** the approach track sits at −18 dB through a 700 Hz low-pass. `bossIntro()` plays
  `stg_boss_intro` at once (−18 dB duck) and starts p1 on the next 50 ms grid after the sting (1.6 s
  when the sting is not decoded). If p1 is not ready 2 s later, the shared track takes over.
- **Phase 2:** `bossPhase(2)` queues `stg_boss_phase_riser` and swaps to p2 on a bar at least
  0.5 s ahead. The play position carries over by bar index (bar n of p1 → bar n of p2, modulo
  p2's bars), with a 0.4 s equal-power crossfade. `stg_boss_phase_hit` is queued at the swap. A
  boss without p2 falls back to the shared p2 after 2 s, and with no p2 at all p1 plays on.
- **Phase 3:** a desperate boss starts the heartbeat (rate 1.15). Tension hits every 8 bars use
  `DIRECTOR_IDS.tensionHit`, which is empty, so phase 3 has none yet. `softTension` (the comfort
  motion setting, set by `main.ts`) makes them every 16 bars with no duck.
- **Final blow:** `bossFinalBlow()` takes the track to −30 dB in 10 ms; after 220 ms it runs out
  over 300 ms and is not restored. Ambience is at −30 dB until the gap ends. The engine dips the
  `npc` bus −12 dB (10 ms attack, 220 ms hold, 300 ms release) on the transition to `final_blow`.
  Low health and queued stingers are cleared. `tapeStop()` (The Executive) shapes the drop as a
  0.4 s run-down to −60 dB.
- **Victory:** `bossExploded()` queues `stg_boss_victory` no earlier than the end of the 220 ms gap.
  `mus_act_clear` follows at the tally.
- **Stingers:** up to 6 queued. Two are spread by at least one beat (0.4 s without tempo); one more
  than 0.5 s late is dropped. A stinger's duck starts with it.
- **Death:** tracks −8 dB through 900 Hz, ambience −8 dB, over 0.4 s; released by the next stage
  load. Goal: ambience −10 dB over 1 s.
- **Low health:** `setLowHealth(true)` low-passes the music to 1.2 kHz (0.6 s glide, 0.4 s release)
  and loops `sfx_heartbeat_loop` at −8 dB. It is ignored after the final blow and during victory,
  jingle or defeat, and the heartbeat never plays while the player is dead. `LevelAudio`'s
  `LowHealth` turns it on when the tickets reach 0 through an unshielded hit and off on any ticket
  gain, stage start or respawn.
- **Transitions:** every state change is pushed to `transitions` (`{ t, from, to, reason }`, last
  200) and to `onTransition`, which the engine owns (it sets it in its constructor for the audio
  log and the final-blow dip). Other code must not replace it.

`DIRECTOR_IDS`: intro `stg_boss_intro`, riser `stg_boss_phase_riser`, phase hit
`stg_boss_phase_hit`, tension hit none, defeated `stg_boss_victory`, heartbeat `sfx_heartbeat_loop`.
The heartbeat and the phase hit come from the shared pack and exist; the others are pending.

### 2.9 Bosses (`src/bosses/boss_audio.ts`)

`BossAudio` is a child of the `ArenaController`. It listens to the `Boss` signals and plays the
cues of that boss's table (`RUG_PULL`, `LIBRARY_DEMON`, `BROCCOLI_HEAD`, `THE_EXECUTIVE`, plus
`SHARED_BOSS_SOUNDS` and `ARENA_SOUNDS`) at world x and y. Boss scripts only name an impact.

- `Boss.soundCue(key, x, y)`: `Boss.sound(key, at?)` emits it (default: the boss's position).
- `Boss.strikeSpawned(id, x, frames, y)`: a special's strike spawned at the route's first point.
- `ArenaController` passes the gate centre to `engage(x, y)` and `gateOpen(x, y)`, and the middle
  refill ticket to `refill(x, y)`. `RoofPlatform` plays its cues at its centre.
- Delayed cues keep the position they were queued at. A cue queued "at the boss" is placed where
  the boss is when it plays.
- On `defeated`: sustained sounds stop, the director's final blow starts (and `tapeStop` for The
  Executive), and `sfx_boss_final_blow` plus the boss's own final sound play after 15 frames
  (`FINAL_SILENCE_FRAMES`).
- Boss sounds are group `boss` at priority 90: they pan but never fade with distance.

### 2.10 Ducking, volume and settings

**Ducks.** Music ducks are keyed in the director (8 slots); the deepest active one wins and they
never multiply. A stinger duck uses the stinger envelope, any other the impact envelope. Bus ducks
in the engine (`BusDuck`: pause, final blow) follow the same rule. `audio_config.ts` `DUCK`:

| key | level | attack | hold | release | used by |
|---|---|---|---|---|---|
| `stinger` | music −8 dB | 50 ms | the stinger's length, or its `holdMs` | 500 ms | stingers without their own `duck` (the boss intro sting: −18 dB) |
| `impact` | music −4 dB | 30 ms | 250 ms | 300 ms | `duck: "impact"`; also the envelope of every `{ db, holdMs }` duck on a non-stinger |
| `voice` | music −6 dB | 30 ms | the sound's length | 300 ms | `duck: "voice"` (no entry; the game has no voice lines) |
| `pause` | music −8 dB + 900 Hz low-pass, ambience −10 dB, loops bus silent | 150 ms (loops 80 ms) | while paused | 250 ms | `Audio.tick(paused)` |
| `bossIntro` | approach track −18 dB | 300 ms | until p1 | 300 ms | the director |
| `death` | tracks −8 dB + 900 Hz, ambience −8 dB | 400 ms | until the next stage | 400 ms | the director |
| `finalBlow` | non-player sfx −12 dB (music and ambience −30 dB in the director) | 10 ms | 220 ms | 300 ms | the engine, on the transition to `final_blow` |

**Manifest ducks.** Each entry with a `duck` field, as `audio/sound_manifest.json` has it. `holdMs`
"—" means the duck is held for the sound's length. `tests/core/audio_duck_table.test.ts` parses
this table and checks it against the manifest both ways, so keep it in this exact format:

<!-- duck-table:start -->
| id | db | holdMs |
|---|---|---|
| sfx_ram_slam | -4 | 250 |
| sfx_boss_explode | -3 | 250 |
| sfx_boss_explode_big | -6 | 400 |
| sfx_boss_final_blow | -6 | 400 |
| sfx_rug_slam | -4 | 250 |
| sfx_demon_book_slam | -4 | 250 |
| sfx_exec_case_land | -4 | 250 |
| sfx_exec_roof_split | -6 | 400 |
| stg_boss_phase_hit | -8 | — |
| stg_checkpoint | -4 | — |
| stg_one_up | -8 | — |
| stg_emerald_get | -6 | — |
<!-- duck-table:end -->

A `"impact"` or `"voice"` entry would list that word in the `db` column and "—" for `holdMs`.
`Audio.play` passes `sting = true` for every entry of the `stinger` group, so the stingers above
get the 50/500 ms envelope even when played directly.

**Volume.** `Settings` keeps `volMaster`, `volMusic`, `volSfx` as steps 0–10 (default 10; a step
is clamped when set and when loaded, NaN loads as 10). `Settings.volumes()` gives 0–1 levels and
`Audio.setVolumes` applies gain v² (step 5 is −12 dB). Ambience and UI follow the effects level.
Mute is separate (`setMuted`). The settings sheet has VOLUME, MUSIC and EFFECTS rows.

**Comfort motion** also sets `Audio.director.softTension` (§2.8).

**Story blips** play on the ui bus. The boss defeat line's blip plays at −6 dB (`DEFEAT_BLIP_DB`,
`src/ui/story/story_overlay.ts`), under the explosions.

### 2.11 Ambience (`Audio.ambience`, `src/levels/common/level_audio.ts`)

- `setBed(id, { gainDb, lowpassHz, fade })`: a different id crossfades over 1 s (0.5 s for the
  first bed); the same id only retargets gain and filter.
- `emitter(key, id, at, radius = 320, inner = 120)`: equal-power distance gain from the view centre
  and pan by x. The 4 nearest in range play, with 64 px of hysteresis.
- `sweeteners(ids, minSec, maxSec)`: random one-shots, pan up to ±0.4.
- `clear(fade = 0.8)`.

`LevelAudio` picks the act's bed, distant layer, emitters and sweeteners (`ambiencePlan`), runs the
broom-chase wind in Z2 act 2 and drives low health. Arena beds sit at −8 dB (`ARENA_BED_DB`) and
stay there through the fight: the director's intro dip (−6 dB from `bossIntro` until the next
track change) is the only dip. The director also dips ambience for death (−8), the goal (−10) and
the final blow (−30); pause dips it −10 dB.

### 2.12 Debugging

- `?audiolog=1` keeps `window.__audioLog`: `{ t, from, to, reason }` for every director transition
  and context state change, at most 500 entries. The engine feeds it.
- Under the test hooks, `window.hpos.audio` gives `state()`, `log` and `debug()`
  (`Audio.debugState()`: director state, context state, current track, director log, format,
  voice count, loop keys).
- `Audio.history` records every called name with the entry's legacy name.

## 3. Deviations from AUDIO_SPEC §9

Each is deliberate. The reason is why this game keeps it.

| §9 says | This game | Reason |
|---|---|---|
| Boss p1 → p2 on the next bar | The next bar at least 0.5 s ahead (`AUDIO_CONFIG.minSwapAhead`) | The phase riser needs room to play into the swap. A bar 0.1 s away would cut it off. |
| (final blow) near-silence, then release | The boss track is not restored after the final blow; it runs out over 300 ms | The victory stinger and then the act-clear jingle follow. Bringing the fight music back for a second would undo the moment. |
| Carry the play offset modulo the p2 loop length | The offset is carried by bar index (bar n of p1 → bar n of p2) | The p1 and p2 loops differ in length and tempo per boss. A raw offset lands mid-bar in p2; the bar index keeps the phrase. |
| Stinger duck 50/500 ms | Impact and object ducks on non-stingers use 30 ms attack, 300 ms release (`DUCK.impact`); stingers use 50/500 | The spec's own impact duck (§3) is 30/300. The sting flag on `duck()` has landed: stingers played through `Audio.play` pass it too. |
| Low health: enter below 25 %, exit above 30 % | On when the tickets reach 0 through an unshielded hit; off on any ticket gain | A ticket platformer has no health bar. Every act starts at 0 tickets, so a percentage would mean "always low". |
| Pause: music −8 dB + 900 Hz, ambience −10 dB | Same levels, with a 150 ms attack and 250 ms release; the loops bus goes silent in 80 ms | The spec gives no envelope. These keep the pause menu responsive without a click, and stop held wind and roll loops from droning under the menu. |
| Gesture listeners: `pointerdown`, `keydown`, `touchend`, `click` | Also `mousedown` | For browsers without pointer events; on the others it is one more listener that does nothing after unlock. |
| Manifest `duck: "impact" \| "voice" \| { db, holdMs }` | `{ db, ms }` is still accepted | Older manifests and tools wrote `ms`. No current entry uses it. |
| Repeat gap 25 ms, `minGapMs` | Measured on the `AudioContext` clock | Frame time stalls in a hidden or throttled tab; the audio clock is the one the sounds play on. |
| HRTF: at most 8 panners | No HRTF; `StereoPanner` only | A side-view 2D game has no front/back or elevation to render (§2.6). |
| (spatial constants not given) | On-screen edge −1.5 dB; off-screen low-pass down to 2.5 kHz; boss-priority floor −9 dB and 5 kHz | Tuned for this game's 424 × 240 view: hazards just off screen stay audible as warnings, and distant ones are muffled rather than gone. |
| `?audiolog=1` log | Fed by the engine (director transitions and context states) | The director stays pure (no window access); the engine owns `onTransition`. |

## 4. Tests

| file | covers |
|---|---|
| `tests/core/audio_graph.test.ts` | Bus creation order, limiter, routing, optional nodes |
| `tests/core/audio_engine.test.ts` | Unlock, admission and stealing, repeat gap, ducks, final-blow dip, audio log |
| `tests/core/audio_hidden.test.ts` | Hidden-tab fade and suspend, resume and fade-in |
| `tests/core/audio_format.test.ts` | Ogg or AAC choice, decode retry |
| `tests/core/audio_mute.test.ts`, `audio_settings.test.ts`, `tests/ui/audio_settings.test.ts` | Mute, volume steps, settings rows |
| `tests/core/audio_voices.test.ts`, `audio_spatial.test.ts` | Variants, jitter, victims, pan, rolloff, low-pass |
| `tests/core/audio_manifest.test.ts` | Every id has files or is pending; every id in the code and the boss and level tables exists; prefixes, buses, groups, legacy names |
| `tests/core/audio_duck_table.test.ts` | The §2.10 duck table matches the manifest |
| `tests/core/audio_director.test.ts`, `music_director.test.ts` | The director on a fake clock: grid, swap, stingers, final blow, low health |
| `tests/player/player_audio.test.ts`, `tests/bosses/boss_audio.test.ts`, `tests/levels/level_audio.test.ts`, `tests/ui/ui_audio.test.ts` | The callers |

## 5. Budgets

`tools/qa/web_check.mjs` checks the built `build/web`: total 40 MB (was 25) and gzip 25 MB (was
12), overridable with `TOTAL_BUDGET_MB` and `GZIP_BUDGET_MB`. Audio is off the critical path: only
the boot scope loads before the first gesture, and stage scopes load with their stage. With every
sound generated (2026-12-14) the build is 27.67 MB in total and about 23.46 MB gzip, so the gzip
budget has about 1.5 MB left. Recheck with `npm run build && node tools/qa/web_check.mjs build/web`
after adding or replacing sounds.
