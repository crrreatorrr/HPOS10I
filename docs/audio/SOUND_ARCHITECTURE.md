# HPOS10I sound architecture

Step B of the audio overhaul. Inputs: `SOUND_QA.md` (the audit, cited below as QA §n, QA-A, QA-B
and QA-C for its appendices), the shared kit spec (`AUDIO_SPEC.md` §3–§8) and the audio lead's
binding decisions (cited as D1–D12), including the later per-boss music update. Line numbers refer
to the tree at `90cbb1c`.

## 1. Current state and problems

See QA "Summary" and "Gaps against AUDIO_SPEC". In short:

- `src/core/audio.ts` (366 lines) has 2 buses, both created by `createGain()` in the order sfx then
  music and wired straight to `destination`. There is no master bus, no limiter, no ambience bus
  and no UI bus.
- Voices: one global cap of 8, which steals the oldest voice. Every effect is a one-shot with no
  rate, gain, pan or handle.
- Music: a hard stop, then a gap while the next track decodes. There are no crossfades or stingers,
  and decoded buffers are never evicted.
- `Settings.load()` keeps only booleans.
- Momentum has no continuous sound. The four bosses share one placeholder loop, and phase changes,
  weak points, gates and refills are silent.
- All 37 shipped files are placeholders. Music is kept (D1). The music measures −8 to −11.5 LUFS.
  New files are −16 LUFS, Opus in `.ogg` and AAC in `.m4a`. The legacy `.ogg` files are Vorbis.

## 2. Target architecture

### 2.1 Bus graph (`src/core/audio.ts`)

```
                      ┌──────────── per-voice: src → voiceGain → [StereoPanner] ─┐
 sfx      (gain #1) ◄─┘   + loops sub-bus (gain #6) ──────────────────────────────┤
 music    (gain #2) ◄── stinger voices                                            │
   ▲ musicFilter [Biquad lowpass]  ◄── musicDuck (gain #7) ◄── trackGain×N ◄── track sources
 master   (gain #3) ◄── sfx, music, ambience, ui
 ambience (gain #4) ◄── bed sources, emitter voices, sweeteners
 ui       (gain #5) ◄── ui voices
 master → [DynamicsCompressor: threshold −6 dB, ratio 8, knee 3, attack 3 ms, release 150 ms] → destination
```

- **Creation order.** `createGain()` is called in this order: sfx, music, master, ambience, ui,
  loops, musicDuck. `audio_mute.test.ts` reads `FakeContext.gains[0..1]` as sfx and music, so the
  first two must stay first. Connections are made after every node exists.
- **Feature guards.** Each optional node is created only when its factory exists on the context.
  Otherwise the graph skips that node and connects past it.
  ```ts
  const has = (k: string) => typeof (ctx as any)[k] === 'function';
  ```
  - `createDynamicsCompressor` (if missing, master goes straight to destination).
  - `createBiquadFilter` (if missing, no low-health or death filter).
  - `createStereoPanner` (if missing, no pan; Safari before 14.1 lacks it).
  - `AudioParam.cancelScheduledValues`, `linearRampToValueAtTime` and `setValueAtTime`: fall back to
    `setTargetAtTime`, then to `.value`.
  - **Result:** the fakes in `audio_hidden.test.ts` and `audio_mute.test.ts` pass unchanged. A new
    test uses an extended fake to check the full graph (§4).
- **Base gains and loudness trims.** The goal is equal music loudness while keeping today's
  music/SFX balance.
  - Today a zone track averages −9.4 LUFS; on the −4 dB bus that is about −13.4 LUFS heard, against
    SFX at 0 dB. So music sits 13.4 dB under the SFX reference.
  - Every music entry gets a manifest `gainDb` trim to −16 LUFS integrated:

    | track | LUFS | `gainDb` |
    |---|---|---|
    | title | −8.0 | −8.0 |
    | zone_select | −10.0 | −6.0 |
    | z1 | −9.8 | −6.2 |
    | z2 | −11.5 | −4.5 |
    | z3 | −8.1 | −7.9 |
    | z4 | −8.3 | −7.7 |
    | boss | −9.5 | −6.5 |
    | act_clear | −8.4 | −7.6 |
    | game_over | −8.2 | −7.8 |
    | boss_p2 and every per-boss p1/p2 | −16 | 0 |

  - The new bus bases follow from that:
    - `SFX_GAIN` = −3 dB.
    - `MUSIC_GAIN` = −0.4 dB, so −16.4 LUFS heard, still 13.4 dB under the −3 dB SFX reference.
    - `UI_GAIN` = −3 dB.
    - `AMBIENCE_GAIN` = 0 dB. Beds are −24 LUFS, about 7.6 LU under the music.
    - `MASTER` = 0 dB.
  - Everything plays 3 dB quieter than today. That headroom keeps single hits mostly under the −6 dB
    limiter threshold. The worst SFX peak is −1.3 dBFS, or −4.3 dBFS after the bus: about 1.5 dB of
    gain reduction on the loudest hit.
  - Pause duck: the music bus goes to `MUSIC_GAIN − 10 dB`, the same 10 dB step as today.
- **Mute.** `setMuted(true)` still writes `.value = 0` directly on sfx, music, ambience and ui
  (`audio_mute.test.ts` asserts the direct write). Unmuting writes `base × userVolume`, times the
  pause duck for music.

### 2.2 Manifest-driven sound bank

- **File:** `audio/sound_manifest.json` holds `{ "version": 1, "sounds": Entry[] }`.
- **Entry fields:**
  - AUDIO_SPEC §7 fields: `id`, `bus` (`sfx`, `ui`, `music` or `ambience`), `group`, `files`,
    `variants`, `loop`, `priority`, `maxInstances`, `gainDb`, `pitchJitter`, `scope`, `triggers`,
    `status`, `source`.
  - Plus `legacy` (one of the 37 old names, or null) per D3, and `bpm`, `bars` and `beatsPerBar` (4)
    for music.
  - Plus two optional fields:
    - `loopSeconds`: the musical or seam length. It sets `loopEnd`, because AAC twins carry about
      30 ms of encoder padding (QA-A §2).
    - `duck: { db, ms }`: this sound ducks the music.
  - `group` takes one of: `player`, `enemy`, `boss`, `world`, `ui`, `stinger`, `jingle`, `track`,
    `bed`, `emitter`, `sweetener`.
  - `files` lists every file of every variant in both formats. Variant stems are `<id>_01`,
    `<id>_02` (D3).
- **Id prefixes:** `sfx_`, `ui_`, `stg_` (stingers), `mus_`, `amb_`. Music ids map to the existing
  files: `mus_z1` → `audio/music/z1.*`, and `mus_boss_rug_pull_p1` →
  `audio/music/boss_rug_pull_p1.*`.
- **Loading: a bundled import, not a fetch.**
  `import manifest from '../../audio/sound_manifest.json'` in a new `src/core/audio_manifest.ts`.
  - It costs no request (smoke counts only `.ogg`/`.m4a`) and sounds can play before any async step.
  - **Bundle size.** About 160 entries at roughly 250 B of runtime fields is 40 KB raw, about 6 KB
    gzip. The `source` blocks (prompt, settings, flow and generation ids) add about 60–80 KB raw.
  - **Proposal: strip at build time.** Add a Vite plugin `hpos-slim-sound-manifest` beside
    `packLevels()` in `vite.config.ts` (`enforce: 'pre'`, matching `/audio/sound_manifest\.json$/`)
    that drops `source` and `triggers` and returns the JSON text.
  - Vitest (separate `vitest.config.ts`) imports the full file, which the coverage test needs. The
    authoring record stays in one file (D3) and nothing parses at runtime beyond what Vite inlines.
- **URL table.** `import.meta.glob('/audio/{sfx,music,ambience}/*.{ogg,m4a}', { query: '?url', eager: true })`
  builds a stem → format → URL map. Files with no manifest entry ship but are never fetched.
- **Resolution, for `play(idOrLegacy)`:**
  1. A manifest id is used directly. A legacy name goes through `legacyMap` (built from each
     entry's `legacy`; the test checks it is unique).
  2. Entry files present in the URL table: load and play the next variant.
  3. Files missing, or the fetch or decode fails: use the legacy file `audio/{sfx|music}/<legacy>.*`
     (D1: old SFX are fallbacks). An entry with no `legacy` may name a `standIn` instead: an old
     SFX name whose file plays only while the entry has none (the hazard warnings stand in with
     `enemy_telegraph`, so they stay audible until their own files are generated). A `standIn`
     never enters the legacy map or `history`.
     - `pending: true` marks an entry whose files are listed but not generated yet. The manifest
       test checks that the flag matches the files on disk, and that every file of an entry
       without it exists. Clear it (re-run the manifest post-pass) once the files land.
  4. Nothing left: a silent no-op, logged once per id when `__HPOS_TEST_HOOKS__` is set.
  5. An unknown id is also a no-op plus a one-time dev warning, so parallel work packages never
     crash each other.
- **History.** `history` pushes the called name. If the entry's `legacy` differs from it, the
  legacy name is pushed too. So `play('ui_menu_move')` records both `ui_menu_move` and `menu_move`,
  and `ui.test.ts` keeps passing whichever API a call site uses (D2).
- **Format.** Change `pickAudioFormat` to require both `codecs="vorbis"` and `codecs="opus"` to be
  non-empty for `ogg`, because new files are Opus in Ogg.
  - Behaviour on `'probably'`, `'maybe'`, `''`, a throwing probe and `null` is unchanged, so
    `audio_format.test.ts` passes.
  - The existing per-file decode fallback (retry in the other format, then switch the session)
    stays as it is.

### 2.3 Loading scopes

`scope` is one of `boot`, `gesture`, `music`, `zone:<zoneId>`, `level:<zoneId>/<act>` (exactly the
scene id), `boss:<id>` (the scene id, e.g. `boss:rug_pull`) or `boss:*`.

| scope | contents | loaded | unloaded |
|---|---|---|---|
| `boot` | `ui_menu_move`, `ui_menu_select` (2 files; the first is the format probe) | `attach()` | never |
| `gesture` | Player core (batch 1), all UI, generic world and enemy SFX, low-health heartbeat, and every legacy-backed entry not superseded. **At least 28 stems in the chosen format.** | unlock (`setLocked(false)`), as `preloadAllSfx` does now, at concurrency 6, in manifest order (player first) | never |
| `music` | Zone, menu and jingle tracks | on first request (as now), and prefetched for the next stage at `levelFinishing` | when not current and not next (one each for zone and menu kept) |
| `zone:<id>` | Bed, emitters, sweeteners, zone hazards (candle, beam, conveyor) | `SceneRouter.stageStarted(zone, n)`, before `changeTo`, so it overlaps the level chunk load | `stageStarted` for another zone; `sceneChanged` to `title` or `ending` |
| `level:<zone>/<act>` | Act-only sounds (`amb_broom_wind_loop` in `level:z2_wizard_academy/act2`) | same | same, per act |
| `boss:*` | Shared boss set (gate, intro sting, riser, weak cue, refill, explosions, defeat sting) | `stageStarted` with stage = acts + 1 | as for zone |
| `boss:<id>` | That boss's SFX, `mus_boss_<id>_p1` (first) then `_p2`; the fallback pair `mus_boss` and `mus_boss_p2` only when `perBossThemes` is false or a per-boss file is missing | same, p1 queued first | leaving the arena for another stage, or title/ending. `game_over` keeps it (RETRY STAGE) |

- **Before the first gesture:** 2 audio requests, under smoke's limit of 3. The title music request
  waits for unlock, as now.
- **Within 90 frames of the gesture:** 2 boot files, the title track and the gesture scope. That is
  39 files: 26 gesture entries plus their extra variants, the 8 new non-legacy stems, the 2 boot
  files and the title track. Batch 1 replaces 14 legacy counterparts.
- **Superseding.** A legacy file is fetched only when the new entry that supersedes it fails, so the
  gesture scope does not double its requests.
- **Boss music** never loads at boot or at the gesture. Per session only one format is fetched, and
  only for the bosses actually fought.
- **Optional (P2):** prefetch the boss scope during the act-2 tally (`levelFinishing` when
  `stage + 1 === acts + 1`). That gives about 5 s more for p1 to arrive. It is off by default, per
  the lead's "load when the arena loads".
- **Unloading** deletes `buffers` and `loading` entries for keys no active scope or playing voice
  needs. A playing voice keeps its own buffer reference.
- **Decoded memory** (48 kHz stereo float, 384 KB/s):
  - Executive p1+p2: 84.5 s, 32 MB. Library Demon: 106 s, 41 MB. A zone track: up to 11 MB.
  - Eviction is mandatory, not optional.

### 2.4 Voice management

- **Per-id cap.** `maxInstances` defaults to 4. When it is full, the oldest instance of that id is
  stopped with a 15 ms fade.
- **Priority classes** (`priority`, 0–100): boss 90, player 70, enemy 50, world 40, ui 30. Loops and
  emitters are reserved and never stolen by one-shots.
- **Per-bus caps:** sfx 16 one-shots plus 6 loops; ui 4; ambience 8 (bed, up to 4 emitters, 2
  sweeteners, 1 crossfade spare). Music is owned by the director, with at most 3 track sources and 2
  stingers.
- **When a bus is full,** the director picks the lowest-priority voice, and the oldest among equals.
  If the new sound's priority is lower than that voice's, the new sound is dropped. Otherwise that
  voice is stopped.
  - This replaces `MAX_SFX_VOICES = 8`. The limit stays bounded (QA item UI-G4).
- **Dedupe.** At most one start per frame per id. The `lastStarted` key becomes the resolved id, so
  a legacy name and its id dedupe together.

### 2.5 Variation

- **Variants:** round-robin without an immediate repeat. With 2 variants it alternates; with 3 or
  more it picks at random but never the last one.
- **Pitch jitter** via `playbackRate`: ±3% by default (`pitchJitter: 0.03`), ±6% for landings,
  footsteps, impacts and ink drops (set per entry).
- **Gain jitter:** ±1.5 dB. `gainJitterDb` can override it, and 0 is used for UI and stingers.
- **Caller options** multiply in: `opts.rate` (spindash charge level) and `opts.gainDb`.
- **RNG:** injectable (`Audio.setRandom(fn)`) so tests are deterministic.

### 2.6 Pan by screen x

- **Inputs.** `Audio.setView(() => ({ cx, cy, halfW }) | null)` is registered by the driver in
  `main.ts`. It reads `tree.camera?.viewTopLeft(1)` plus `VIEW_W / 2` (212) and `VIEW_H / 2` (120).
  `audio.ts` does not import `tree`, which keeps the tests light.
- **Pan:**
  ```
  pan = clamp((x − cx) / halfW, −1, 1) × 0.6
  ```
- **Off-screen attenuation** applies to `enemy` and `world` groups only:
  ```
  |x − cx| > halfW  →  gainDb −= min(18, 9 × (|x − cx| − halfW) / halfW)
  ```
  Beyond 3 × halfW the sound is skipped. Examples: the dropper's off-screen landing pop, `dropper.ts:124`.
- **Exemptions:** player, boss, UI and stingers. Player sounds are near the centre anyway.
- **Call sites** pass world x: `Audio.play('sfx_enemy_pop', { x: this.globalPosition.x })`.
  `LevelFx.playTelegraph(at?: Vec2)` gains an optional position. `Enemy.playTelegraph()` and the
  hazards pass `globalPosition`.

### 2.7 Sustained and speed-reactive loops

**API** (the handle is a no-op object when there is no context, the bus is locked or the sound is
missing):

```ts
Audio.loop(key: string, id: string, opts?: { gainDb?: number; rate?: number; x?: number; fadeIn?: number; lowpassHz?: number }): LoopHandle
interface LoopHandle { setRate(r: number, glide?: number): void; setGain(db: number, glide?: number): void;
  setX(x: number): void; setLowpass(hz: number): void; stop(fade?: number): void; readonly active: boolean }
```

- **Keys.** The same `key` returns the live handle.
- **Routing.** Loops play through the loops sub-bus, which `Audio.tick(paused)` ramps to 0 in 80 ms
  on pause and back on resume. Physics-driven owners stop updating while paused, so this is what
  keeps a held wind from droning under the pause menu.
- **Seam.** `loopEnd = loopSeconds`.
- **Lowpass.** `setLowpass` adds a per-loop `BiquadFilter` when available.
- **Lifetime.** Owners stop their loops in `exitTree`.

**Driver: `src/player/player_audio.ts` (`PlayerAudio`, new).**

- Modelled on `PlayerEffects` (`player_effects.ts:25-60`): `processPriority = 50`, polled in
  `physicsProcess` after the player moves.
- Added beside `PlayerEffects` in `installPlayerVisuals()` (`visuals_setup.ts:24`).
- Gameplay code stays unchanged: it only reads public fields (CONTRACTS "Player").
- **Speed input:** `v = p.grounded ? |p.groundSpeed| : p.velocity.length()`, in px/frame (QA-C
  §2.1). Top run speed is 6, speed shoes 12, the cap 16.

| sound | active while | mapping (glide 80 ms unless noted) |
|---|---|---|
| `sfx_player_wind_loop` | `p.state !== 'dead'` and `v > 6` | `g = smoothstep(6, 12, v)`; `gainDb = g ≤ 0 ? stop : 20·log10(g) − 6 + 6·clamp((v−12)/4, 0, 1)` (−6 dB at 12, 0 dB at 16); `rate = 0.9 + 0.4·clamp((v−6)/10, 0, 1)`; `lowpassHz = 800·2^(3.3·clamp((v−6)/10, 0, 1))` (800 Hz at 6, about 7.9 kHz at 16). The fade-in matches `speed_lines.ts:55-56`. |
| `sfx_player_roll_loop` | `p.grounded && p.state === 'roll'` (roll tubes included) | `rate = 0.8 + 0.6·clamp((v−1)/15, 0, 1)` (D6), plus 0.05 while rolling downhill (`sign(sin(groundAngle)) === sign(groundSpeed)`); `gainDb = −12 + 12·clamp((v−0.5)/5.5, 0, 1)`; stop with a 60 ms fade on leaving the roll or the ground. Start one-shot: `sfx_player_roll` (legacy `roll`, `player.ts:529`). |
| `sfx_player_spindash_charge` | one-shot per press: entry `player.ts:501` and each press `:561` | `rate = 1 + p.spindashCharge / 16` after the press: charge 0, 2, 4, 6, 8 gives 1.0, 1.125, 1.25, 1.375, 1.5 (D6). Played from `PlayerAudio` on `stateChanged → 'spindash'` and when `spindashCharge` rises by 1.5 or more in a tick; the legacy calls at `:501`/`:561` are removed (WP2) so it does not double. |
| charge run (peel-out) | `state === 'peelout'` | the same one-shot at rates 1.0, 1.25 and 1.5 when `moves.peelOutCharge()` crosses 0, 0.5 and 1.0 |
| `sfx_player_speed_whoosh` (2 variants) | edge: `collisionMode` changes to `CEILING` (2, `player.ts:29`) with `v ≥ 6` | `rate = 0.9 + 0.2·clamp((v−6)/10)`, at most once every 30 frames; also on a rising edge past `v ≥ 12` while grounded |
| `sfx_player_land` (2 variants) | grounded false → true, using the previous tick's `velocity.y = f` | `f ≥ 2`: `gainDb = −10 + 10·clamp((f−2)/6, 0, 1)`, pitch ±6%; at `f ≥ 6` (`HARD_LANDING_SPEED`) add −3% rate |
| `sfx_player_skid` | `stateChanged → 'skid'` | `gainDb = −6 + 6·clamp((v−4)/8, 0, 1)`; replaces the one-shot at `player.ts:862` |
| footsteps (P2) | `player_visual.ts:366` contact frames | needs `sfx_step_<surface>`; not in this round |

- **Ambience emitters** use the same loop machinery through `Audio.ambience` (§2.11).
- **Boss loops** (the jet dash, tornado, storm and slide) use `Audio.loop` keyed by boss and attack,
  and are stopped by the attack script or in `exitTree`.

### 2.8 Music director (`src/core/music_director.ts`, new, pure logic)

**Shape.**

- `MusicDirector` holds the state and decides what to play. A `MusicBackend` interface does the
  work: `now()`, `startTrack(id, when, offset, gainDb, fadeIn)`, `fadeTrack(handle, when, dur, toDb)`,
  `stopTrack(handle, when)`, `playStinger(id)`, `duck(db, ms)`, `setFilter(hz | null, glide)`,
  `bufferReady(id)` and `requestLoad(id)`.
- `AudioManager` implements the backend on `ctx.currentTime`. Tests pass a fake clock.
- `Audio.tick` calls `director.update()` every frame. Time is the context clock, which stops in a
  hidden tab, consistent with the suspend.
- **Config** (`src/core/audio_config.ts`):
  ```ts
  export const AUDIO_CONFIG = { perBossThemes: true, crossfadeSec: 1.5, minScheduleLead: 0.12,
    introDipDb: -18, lowHealthHz: { act: 1200, boss: 2000 }, deathFilterHz: 900 }
  ```

**States.**

| state | track | enter on | notes |
|---|---|---|---|
| `menu` | `mus_title` (or `mus_zone_select`) | `playMusic('title')` from `zone_select.ts:88`, `ending.ts:95`, `story_screen.ts:50` | ending keeps `title`; QA notes the stale `ending` comment |
| `explore` | zone track `mus_z1`…`mus_z4` | `playMusic(zone.music)` from `scene_router.ts:209` and `level_root.ts:374` | the same track on a respawn or reload does not restart, as today |
| `boss_approach` | boss p1 at `introDipDb`, through a 700 Hz lowpass | `playMusic('boss')` with a boss context (below) | the corridor walk is muffled, "behind the door" |
| `boss_intro` | none (a stinger) | `director.bossIntro()` from `ArenaController.engage()` (`arena.ts:190`) | gate slam (sfx), then `stg_boss_intro` (about 1.6 s) on the stinger channel; the approach track fades out in 0.3 s |
| `boss_p1` | p1 from bar 0 | the first downbeat after the intro sting ends: `t0 = stingEnd` rounded up to the next 50 ms, then the bar grid starts at `t0` | inside the 2 s grace (`Boss.GRACE_FRAMES`) |
| `boss_p2` | p2 | `bossPhase(2)` from `phaseChanged`, quantised to a bar | see the transitions below |
| `boss_p3` | p2 plus tension | `bossPhase(3, desperate)` | `stg_boss_tension_hit` on every 8th bar; desperate bosses (Broccoli Head, The Executive) also get the heartbeat loop at rate 1.15 |
| `final_blow` | silence | `bossFinalBlow()` from `defeated` | tracks fade 30 ms to −60 dB; ambience −20 dB; sfx untouched (the hit lands) |
| `victory` | `stg_boss_defeated` at `exploded`, then `mus_act_clear` at the tally (`level_root.ts:338`) | | an act goal goes straight to `act_clear` (a jingle: the track fades 0.3 s, no loop, silence after, as today) |
| `defeat` | `mus_game_over` jingle | `game_over.ts:87` | |

**Boss context and the per-boss themes.**

- `scene_router.ts:loadStage` calls `Audio.director.setStage({ sceneId: id, zoneId, stage, bossId })`
  before `playMusic`. `bossId` is `zone.boss` when `stage > acts`, else null.
- With `perBossThemes` set and `mus_boss_<id>_p1` in the URL table, a `'boss'` request resolves to
  that p1 and phase 2 to its `_p2`.
- Otherwise the request resolves to the pair `mus_boss` (legacy `boss`) and `mus_boss_p2`.
- If p1 has not decoded when the intro sting ends:
  - wait up to 2 s, then start on the next downbeat once ready;
  - on a fetch or decode failure, fall back to `mus_boss`.
- `arena.ts:252` keeps `root.music = 'boss'`. The second request is a no-op because the state is
  the same.
- **Respawn in the arena:** the stage reloads and asks for `boss` again. If p1 or p2 is already
  playing it is dipped back to `boss_approach` without a restart, and `bossIntro` runs again at
  engage.
- The shared placeholder `boss` is no longer heard in arenas. Flag this to the user (lead update).

**Tempo grid.**

- BPM and bars come from the manifest. Bar length = `beatsPerBar × 60 / bpm`, and the loop is
  `bars × barLen`. Each loop is 31 bars after processing.

| boss | BPM | bar (s) | loop (s) |
|---|---|---|---|
| shared | 160 | 1.500 | 46.50 |
| The Rug Pull | 152 | 1.579 | 48.95 |
| Library Demon | 140 | 1.714 | 53.14 |
| Broccoli Head | 168 | 1.429 | 44.29 |
| The Executive | 176 | 1.364 | 42.27 |

- **Quantise:**
  ```
  pos   = (now + lead − trackStart) mod loopLen
  tNext = now + lead + (barLen − pos mod barLen) mod barLen
  ```
- **The phase-2 swap.**
  - p2 starts at `tNext` with offset `(tNext − trackStart) mod loopLen`, so the phrase continues:
    p1 and p2 are bar-compatible.
  - p1 fades out over a quarter beat from `tNext`.
  - `sfx_boss_phase_riser` plays at once on the hit, and `stg_boss_phase_hit` at `tNext`.
  - If `tNext − now < 0.5 s`, move to the next bar.
- **Tracks without bpm** (zone and menu) crossfade over 1.5 s equal-power: two `trackGain` ramps,
  with the outgoing source stopped after the fade.
- **Jingles** do not loop.
- **Stingers** go to the music bus, bypassing `musicDuck` and the filter, and duck the tracks by
  their `duck` field:
  - `stg_boss_intro`: −18 dB for its length;
  - `one_up`: −8 dB, 960 ms;
  - `emerald_get`: −6 dB, 980 ms;
  - `checkpoint`: −4 dB, 250 ms;
  - boss slams: −4 dB, 250 ms.

**Modifiers** (layered on any state; the strongest wins):

| modifier | effect | from |
|---|---|---|
| `paused` | music bus −10 dB (`setTargetAtTime`, τ 0.05, as now), ambience −12 dB, loops sub-bus 0 | `Audio.tick(paused)`; `feedback.ts:175` |
| `lowHealth` | `musicFilter` to 1200 Hz (acts) or 2000 Hz (arenas, so the beat still reads), glide 0.6 s, release 0.4 s; `sfx_heartbeat_loop` at −6 dB | `director.setLowHealth(b)` from WP2. True when tickets reach 0 by a loss (`loseTickets` → `ticketsChanged(0)` after a hit); false on any gain, a respawn or a stage load. Every act starts with 0 tickets, so "0 tickets" alone would filter every start. |
| `playerDead` | tracks −8 dB and filter 900 Hz over 0.4 s; ambience −8 dB | `director.playerDied()` (WP2: `stateChanged → 'dead'`); cleared by `setStage` |
| `goal` | ambience −10 dB over 1 s; music continues to the jingle | `director.goal()` (`levelFinishing`) |
| `duck` | `musicDuck` to the deepest active duck: 30 ms attack, hold, then 300 ms release (AUDIO_SPEC §3) | stingers; `Audio.play` of an entry with `duck` |
| `tapeStop` (P2) | `playbackRate` 1 → 0.5 over 0.4 s, then silence | The Executive's final hit (`the_executive.ts:553-565`) |

Other events:

- **Tab hidden:** unchanged. The context is suspended, which `audio_hidden.test.ts` covers.
- **Exit to the hub:** `HubClient.exitToHub` may call `Audio.director.fadeAll(0.3)` (P2; QA-B §5).

### 2.9 Boss tension plan

**`BossAudio` (`src/bosses/boss_audio.ts`, new).**

- A child node the arena adds in `buildArena`. It connects to the `Boss` signals
  (`boss_base.ts:244-255`) with `owner: this`:

  | signal | action |
  |---|---|
  | `telegraphStarted(id, f)` | the telegraph cue |
  | `attackStarted(id)` | the release sound, if any |
  | `weakPointOpened` | weak cue |
  | `hitTaken(left)` | |
  | `phaseChanged(n)` | `director.bossPhase(n, boss.desperate)` |
  | `defeated` | `director.bossFinalBlow()` |
  | `exploded` | `director.bossExploded()` and gate open |

- It holds one table per boss: `TELEGRAPH: Record<attackId, soundId>`, `RELEASE`, `INTRO`,
  `WEAK` and `DEFEAT`.
- **Telegraph de-duplication.** `boss_base.ts:766`'s `Audio.playSfx('boss_telegraph')` is removed.
  `BossAudio` plays `TELEGRAPH[id] ?? 'sfx_boss_telegraph'`, so specials and unknown ids keep the
  legacy sound.
- **Sub-telegraphs.** `subTelegraph` (`:516`) now plays through the same table instead of
  `enemy_telegraph`, which fixes the inconsistency QA-B §2.0 notes.
- **Impacts** inside attack scripts need small direct calls in the boss files (listed below). These
  are the only edits to the boss subclasses.
- **Shared (`boss:*`):**
  - `sfx_boss_gate_slam` (`duck −4/250`), at `engage` (`arena.ts:193`);
  - `sfx_boss_gate_open`, at `onExploded` (`:219`);
  - `stg_boss_intro`;
  - `sfx_boss_phase_riser` and `stg_boss_phase_hit`;
  - `stg_boss_tension_hit`;
  - `sfx_boss_weak_open`, the "dizzy" cue at `weakPointOpened`;
  - `sfx_boss_deflect`: a tink when Sproto touches the closed weak point, `contact()` `:672`;
  - `sfx_boss_refill`: a chime in `dropRefill` (`arena.ts:204`);
  - `sfx_boss_explode_big`, for the ring at `:815`;
  - `stg_boss_defeated`.
- **Legacy entries kept:** `sfx_boss_hit` (legacy `boss_hit`), `sfx_boss_explode` (legacy
  `boss_explode`) and `sfx_boss_telegraph`.
- **Final blow.**
  - `landHit` plays `boss_hit` and `defeated` fires in the same frame.
  - In `defeatSequence` (`:799-807`) the explosion sound is skipped while `i < 15`. That gives
    250 ms of near-silence, during which the director has cut music and ambience. Sounds resume at
    `i = 16`, while the visuals still start at frame 0.
  - `sfx_boss_explode_big` is at `:815`, with `duck −6/400`.

| boss | intro | telegraph table (`attackId` → id) | impacts and loops (file:line) | weak / phase / defeat |
|---|---|---|---|---|
| The Rug Pull | `sfx_rug_intro_snap` at `intro` (`rug_pull.ts:67`) | `sweep`, `dust` → `sfx_rug_tel_flap`; `drop` → `sfx_rug_tel_whistle`; `tassel_fan`, `loom_columns`, `fray_boomerang` → `sfx_rug_tel_weave` | `sfx_rug_skim` on `attackStarted('sweep')`; `sfx_rug_slam` at `:135` (`duck −4/250`); `sfx_rug_dust_wave` at `:152`; `sfx_rug_flop` at `:184` | shared weak cue; riser at phase 2; `sfx_rug_unravel` on `defeated` |
| Library Demon | `sfx_demon_rise` at `:82` (rising from the book) | `ink_rain` → `sfx_demon_tel_gurgle`; `pages` → `sfx_demon_tel_riffle`; `ink_wave` → `sfx_demon_tel_rattle`; `ink_seals`, `quill_fall`, `bookends` → `sfx_demon_tel_glyph` | `sfx_demon_ink_splat` at `:148` (max 3, ±6%); `sfx_demon_page_flutter` at `:188`; `sfx_demon_book_slam` at `:221` (`duck −4/250`); `sfx_demon_ink_wave` at `:226` | `sfx_demon_dissipate` on `defeated` |
| Broccoli Head | `sfx_broc_board_rev` at `:88` | `zip_low`, `zip_high`, `fakeout` → `sfx_broc_tel_rev`; `cans` → `sfx_broc_tel_shake`; `tornado` → `sfx_broc_tel_spin`; `sparks` and the chandelier sub-telegraph → `sfx_broc_tel_crackle`; `rail_burst`, `wheelie`, `board_drop` → `sfx_broc_tel_grind` | loop `sfx_broc_jet_loop` in `dash` `:210` until the arrival at `:242`; `sfx_broc_can_pop` at `:250`; `sfx_broc_can_clank` at `:268` (±6%); `sfx_broc_can_split` at `:271`; loop `sfx_broc_tornado_loop` `:304-313`; `sfx_broc_spark` at `:330` (max 2) | `sfx_broc_comb` at `openPose` `:365`; `sfx_broc_chandelier_on` with the phase-2 riser; desperation → heartbeat |
| The Executive | `sfx_exec_case_click` at `:153` | `briefcase`, `double`, `storm` → `sfx_exec_tel_case`; `crash`, `arrow_slide` and the `crash_wave` sub-telegraph → `sfx_exec_tel_ticker`; `dash` → `sfx_exec_tel_shoe`; `closing_bell` → `sfx_exec_tel_bell`; `red_tape`, `stamp` → `sfx_exec_tel_stamp` | `sfx_exec_case_throw` at `:278`; `sfx_exec_paper_burst` at `:299`; loop `sfx_exec_storm_loop` from `:322`; `sfx_exec_arrow_whistle` at `:356`; `sfx_exec_arrow_thunk` at `:379`; loop `sfx_exec_slide_loop` `:391-408`; `sfx_exec_roof_crack` at `:441`; `sfx_exec_roof_break` at `:471` (`duck −6/400`); `rooftop.ts` `:55` `sfx_exec_platform_drop`, `:65` `sfx_exec_platform_creak`, `:72` `sfx_exec_platform_restore` | weak cue `sfx_exec_phone_buzz` at `:491`/`:502` (replaces the shared one); `sfx_exec_tie_whip` at `:561` plus the director's `tapeStop` (P2) |

- **Telegraphs** are gameplay cues. They use priority 90 and `maxInstances: 2`, are never
  off-screen attenuated, and are panned by the boss x.

### 2.10 Ducking, sliders and settings

- **Ducking** follows the `duck` field and §2.8 modifiers.
- **Settings change** (`src/core/settings.ts`):
  - Add `volMaster`, `volMusic` and `volSfx`: integer steps from 0 to 10, default 10. Ambience and UI
    follow `volSfx`.
  - `load()` copies a value only when `typeof raw[key] === typeof DEFAULTS[key]`. A number must be
    finite and is rounded and clamped to 0–10. A boolean is taken as is.
  - Old saves without the keys load the defaults. The file stays `hpos10i/settings.json`.
  - **API:**
    - `Audio.setVolumes({ master, music, sfx })` with linear 0–1 values. Gain = `(step/10)²`, so
      step 5 is −12 dB and step 0 is silent.
    - `main.ts:171` applies it after `Settings.load()`. The settings rows call it on change.
- **Settings menu rows** (`src/ui/ticket_press/settings.ts`):
  - `OptionRow` gains `kind?: 'toggle' | 'level'`. Three rows go after SOUND: `VOLUME` (`volMaster`),
    `MUSIC` (`volMusic`) and `EFFECTS` (`volSfx`), shown as `8/10`.
  - `onStep(±1)` clamps the value and returns true, so the menu's own `menu_move` previews the new
    level. `onSelect` steps +1 and wraps from 10 to 0.
  - `toggleOption` ignores `level` rows.
  - The rows live in `OPTION_ROWS`, so `ui.test.ts`'s `pm.options.items.length === OPTION_ROWS.length + 5`
    still holds, and `focusOption('muted')` finds `SOUND` by key.
  - The paper sheet shows 3 rows per page (`press.ts:107`), so 3 more rows add a page, not an
    overflow.
  - `SettingsData` keys typed `number` need `optionOn` and `settingValue` to branch on `kind`.

### 2.11 Ambience plan (`Audio.ambience`)

**API:**

```ts
setBed(id: string | null, opts?: { gainDb?: number; lowpassHz?: number; fade?: number })   // same id → retarget only
emitter(key: string, id: string, at: Vec2Like, radius = 320, inner = 120): LoopHandle      // distance gain + pan
sweeteners(ids: string[], minSec: number, maxSec: number): void                             // random one-shots, pan ±0.4
clear(fade = 0.8): void
```

- **Emitter gain** is equal-power from the inner radius (1) to the outer radius (0), by distance from
  the view centre. A source starts only within `radius` and stops past `radius + 64`. At most the 4
  nearest are active.
- **Who calls what:**
  - WP2's `src/levels/common/level_audio.ts` (installed through `LevelHooks.afterReady`) picks the
    bed and emitters for the act at `LevelRoot.ready()`.
  - The driver in `main.ts` calls `clear()` when `sceneChanged` reaches a non-gameplay scene.
  - Fades for goal, pause and death come from the director modifiers.
- **Beds:** 10 s stereo loops at −24 LUFS, with a seam crossfade. Opus 80 kbps and AAC 96 kbps (D9).
- **Emitter loops:** 4 s mono, −28 LUFS. Opus 64 kbps and AAC 80 kbps.
- **Sweeteners:** about 1.5 s mono, peaking at −12 dBFS.

| stage | bed (gain, filter) | emitters | sweeteners |
|---|---|---|---|
| z1 act 1 | `amb_z1_hills` 0 dB | `amb_waterfall_loop` at each `Waterfall` (the rect centre) | `amb_sw_gull`, `amb_sw_bird`, every 8–16 s |
| z1 act 2 (gorge) | `amb_z1_hills` −2 dB, lowpass 3 kHz | `amb_waterfall_loop` as a non-positional distant layer at −14 dB through 1.5 kHz, plus the positional waterfalls | `amb_sw_bird`, every 10–18 s |
| z2 act 1 | `amb_z2_halls` 0 dB | `amb_candle_loop` at each `Candle` (nearest 4); `amb_fluid_bubble_loop` at the lava vent | `amb_sw_page`, `amb_sw_bell`, every 9–16 s |
| z2 act 2 | `amb_z2_halls` −2 dB, lowpass 2 kHz (night) | candles, plus a `level:` loop `amb_broom_wind_loop`, non-positional, from `AutoscrollSection.started` (`autoscroll_section.ts:144`) to `finished` (`:156`) | `amb_sw_owl`, `amb_sw_bell` |
| z3 act 1 | `amb_z3_estate` 0 dB | `amb_conveyor_loop` per `Conveyor`; `amb_laser_loop` per `SecurityBeam` while it is ON (`security_beam.ts:100`–`:109`) | `amb_sw_bird` |
| z3 act 2 | `amb_z3_vault` 0 dB | conveyors, beams, `amb_fluid_bubble_loop` (lava vent) | `amb_sw_drip`, `amb_sw_alarm` |
| z4 acts 1–2 | `amb_z4_neon` 0 dB (act 2 +1 dB rooftop) | `amb_fluid_bubble_loop` at fluid wells (poison: rate 1.15); `amb_neon_buzz_loop` at vanishing and timed platforms (nearest 4) | `amb_sw_radio`; act 2 also `amb_sw_flyby` |
| arenas | the zone bed −8 dB (z3: `amb_z3_estate` through 1.2 kHz, indoors); −14 dB from `bossIntro` | none | none |
| test zone | as z1 act 1 | | |

- **Switching at act load.**
  - `setBed` with a different id crossfades over 1.0 s.
  - The same id (respawn, RESTART) keeps playing and only retargets gain and filter.
  - The goal fades it −10 dB over 1 s, pause −12 dB, death −8 dB (director), and leaving gameplay
    fades it out over 0.8 s.

## 3. Code changes: priorities and work packages

**P0** (the engine and the boss music the lead has paid for):

- buses, limiter and guards;
- the manifest bank, legacy map and fallback;
- scopes;
- voices and dedupe;
- volumes and settings;
- the director, with the per-boss themes, phase-2 bar swap and crossfades;
- the loop API, with the roll, wind and spindash rate;
- the budget raise;
- the CONTRACTS update.

**P1:**

- the boss tension plan;
- ambience beds and emitters;
- stingers and ducking;
- low health;
- pan and attenuation;
- UI back, pause, tally total and settings rows;
- per-hazard telegraph ids.

**P2:**

- footsteps, sweeteners, story blips, a last-minute time tick and the Executive's tape-stop;
- the boss-scope prefetch at the act-2 tally;
- a public getter for the drop-dash charge;
- the hub-exit fade.

**Merge order.**

1. WP1 lands an API skeleton first: every method below with a no-op body, plus the full manifest
   with every id in this document. Its status is `synth` until the files exist.
2. WP2–WP4 branch from that and code against the API.
3. WP1's engine work follows.
4. Unknown ids are no-ops (§2.2), so an id that is late to arrive never breaks a build. The coverage
   test (§4) is what forces the manifest and the code to agree before merge.

### WP1: core engine, director, settings, budgets (owner: lead area)

- **Files:**
  - `src/core/audio.ts`: graph, banks, scopes, voices, `play`, `loop`, `setView`, `setVolumes`,
    `setRandom`, director backend. Keep every current export and signature.
  - `src/core/audio_manifest.ts` (new): types, the slimmed import, `legacyMap`, `entriesInScope`,
    `stemsFor`.
  - `src/core/audio_voices.ts` (new, pure): `pickVariant`, `jitter`, `panFor`, `attenuationFor`,
    `chooseVictim`.
  - `src/core/music_director.ts` (new) and `src/core/audio_config.ts` (new).
  - `src/core/settings.ts`: volumes and `load()`.
  - `src/core/scene_router.ts`:
    - `loadStage` `:200-211` calls `Audio.director.setStage(...)` and `Audio.loadScopesFor(zoneId, stage)`;
    - `sceneChanged` to title or ending → `Audio.unloadStageScopes()`.
  - `src/main.ts`:
    - `AudioTicker` `:54-63` becomes `AudioDriver`. It calls `Audio.tick` and registers
      `Audio.setView` from `tree.camera`.
    - `:171` applies the volumes and `Settings.changed`.
    - `sceneChanged` → `Audio.ambience.clear()` outside gameplay.
  - `vite.config.ts`: the `hpos-slim-sound-manifest` plugin.
  - `audio/sound_manifest.json`, owned by WP1. Other packages request ids in their report.
  - `tools/qa/web_check.mjs`: budget defaults (§5). The file is QA-owned, so say so in the PR.
  - `docs/CONTRACTS.md`.
  - `tests/core/*` (§4).
- **Ids:** every legacy-backed entry (28 SFX and 9 music), batch 1 (D5), `mus_boss_p2`, the eight
  `mus_boss_<id>_p1|_p2`, `sfx_heartbeat_loop` and the stinger ids used by the director
  (`stg_boss_intro`, `stg_boss_phase_hit`, `stg_boss_tension_hit`, `stg_boss_defeated`).

### WP2: player, world, enemies, level ambience (physics and level areas)

- **Files:**
  - `src/player/player_audio.ts` (new) and `src/player/visuals_setup.ts` (add the child).
  - `src/player/player.ts`: remove the duplicated `spindash_charge` at `:501`/`:561` and `skid` at
    `:862` (now in `PlayerAudio`). Other `playSfx` calls stay; the legacy map upgrades them.
  - `src/player/moves.ts`: P2 `dropChargeLevel()` getter only.
  - `src/levels/common/level_audio.ts` (new): bed, emitters, sweeteners, low-health tracking
    (`GameState.ticketsChanged` and `player.hurtTaken`), `director.playerDied`, `director.goal`.
  - `src/levels/content.ts`: register `level_audio` in `LevelHooks.afterReady` next to `addFeel`
    (`:283`). This is a lead file; it is a one-line hook.
  - `src/levels/common/level_fx.ts`: `playTelegraph(at?, id?)`.
  - `src/levels/enemies/enemy_base.ts`: `:123` pop with x; `:164` telegraph with x.
  - `dropper.ts`: `:84` `sfx_enemy_chain_snap`; `:124` `sfx_enemy_crash` instead of a pop.
  - Objects:
    - `spring.ts:138`: `sfx_spring` with rate 1.0 yellow / 0.9 red.
    - `bumper.ts:91`: `sfx_bumper`.
    - `speed_booster.ts:74`.
    - `item_box.ts:182-183`: one `sfx_item_box`, dropping the layered `break_wall`.
    - `checkpoint.ts:80`, `goal_sign.ts:90`.
    - `z3/floor_switch.ts:99`: `sfx_switch_click` instead of `menu_select`.
    - `z3/door.ts:69`: `sfx_door_slide`.
    - `z2/candle.ts:105`: `sfx_candle_flare`.
    - `z3/security_beam.ts:100`: `sfx_beam_on`, plus the emitter.
    - `hazards/hazard_cycle.ts:56`: `sfx_hazard_erupt`, and the ram slam `sfx_ram_slam`.
    - `crumble_ledge.ts:73/84`, `vanishing_platform.ts:96/102/107`, `timed_platform.ts:90/95/102`:
      `sfx_platform_*`.
    - `z2/autoscroll_section.ts:144/156`: the broom loop.
  - `tests/player/player_audio.test.ts` and `tests/levels/level_audio.test.ts`.
- **Ids:**
  - batch-1 player ids;
  - `sfx_enemy_pop`, `sfx_enemy_chain_snap`, `sfx_enemy_crash`, `sfx_enemy_telegraph`;
  - `sfx_bumper`, `sfx_switch_click`, `sfx_door_slide`, `sfx_candle_flare`, `sfx_beam_on`,
    `sfx_hazard_erupt`, `sfx_ram_slam`;
  - `sfx_platform_crack`, `sfx_platform_vanish`, `sfx_platform_appear`;
  - every `amb_*` in §2.11 and `sfx_heartbeat_loop`.

### WP3: bosses and arena (boss area)

- **Files:**
  - `src/bosses/boss_audio.ts` (new, with exported tables).
  - `src/bosses/boss_base.ts`:
    - remove `:766`;
    - `subTelegraph` `:516` goes through `BossAudio`;
    - `contact()` `:672` emits the deflect sound (or a new `deflected` signal);
    - `defeatSequence` `:799-815`: the silence gap and the big explosion.
  - `src/bosses/arena.ts`:
    - `buildArena` adds `BossAudio`;
    - `ready` calls `director.bossApproach`;
    - `engage` `:190` calls `bossIntro` and the gate slam;
    - `dropRefill` `:204` plays the refill sound;
    - `onExploded` `:219` opens the gates.
  - Per-boss impact lines (§2.9 table): `rug_pull.ts`, `library_demon.ts`, `broccoli_head.ts`,
    `the_executive.ts`, `rooftop.ts`.
  - `tests/bosses/boss_audio.test.ts`.
- **Ids:** every `sfx_boss_*`, `stg_boss_*` (played through director calls) and every per-boss id
  in §2.9.

### WP4: UI, story, tally, menus (UI/audio area)

- **Files:**
  - `src/ui/common/menu.ts`:
    - `:144/:161` → `ui_menu_move`;
    - `:152` → `ui_menu_select`;
    - `onCancel` `:192-196` → `ui_menu_back`;
    - a locked `activate` `:149` → `ui_error` (P2).
  - `src/ui/pause/pause_menu.ts`: `:232` `ui_pause`; resume `:237` `ui_resume`; `:392/398/432`
    `ui_menu_back`.
  - `src/ui/ticket_press/settings.ts`: the level rows.
  - `src/ui/tally/score_tally.ts`: `:383` tick; `:367` `ui_tally_total`; `:349` skip; `:232/237`
    `ui_new_best`.
  - `src/ui/controls/controls_screen.ts`: `:240` back; `:288` `ui_error` on a refusal.
  - `src/ui/zone_select/zone_select.ts`: `:131-136` a locked START → `ui_error`.
  - `src/ui/story/story_overlay.ts`: `:27` `ui_story_blip`, P2.
  - `src/ui/hud/hud.ts`: the last-minute tick, P2.
  - `tests/ui/ui.test.ts`: volume rows, history.
- **Ids:** `ui_menu_move`, `ui_menu_select`, `ui_menu_back`, `ui_pause`, `ui_resume`,
  `ui_tally_tick`, `ui_tally_total`, `ui_error`, `ui_new_best`, `ui_story_blip`, and the legacy
  `emerald_get` and `one_up`.

**Disjointness.** Each package edits only its own paths. Shared contracts are:

- the `Audio`, `Audio.director` and `Audio.ambience` signatures in this document;
- the manifest ids. No other package edits the manifest; packages request ids in their report.

**Calls each package makes into WP1:**

- **WP2:** `director.playerDied`, `goal`, `setLowHealth`.
- **WP3:** `director.bossApproach`, `bossIntro`, `bossPhase`, `bossFinalBlow`, `bossExploded`.
- **WP4:** `Audio.setVolumes`.

### CONTRACTS.md sections to update (WP1)

| section | update |
|---|---|
| Audio | the new API; manifest and fields; scopes; folders `audio/{sfx,music,ambience}`; legacy names kept; boot = 2 menu sounds |
| Core table | the `Audio` and `Settings` rows (volume fields) |
| Player | the `PlayerAudio` child |
| Bosses | `BossAudio` and the signals audio depends on |
| Levels | the `level_audio` hook |
| Ownership | a note: `audio/sound_manifest.json` is edited by the WP1 owner for this overhaul |

## 4. Tests to add (AUDIO_SPEC §8)

- **`tests/core/audio_manifest.test.ts`**:
  - **Schema:** unique snake-case ids with a bus prefix; `bus` and `group` from the allowed sets.
  - **Files:** every file exists, and every stem has both `.ogg` and `.m4a`.
  - **Variants:** the count matches the `_NN` stems.
  - **Loops:** have `loopSeconds`.
  - **Music:** tracks with `group: 'track'` in `boss:` scopes have `bpm`, `bars` and `beatsPerBar`.
  - **Legacy names:** each of the 37 legacy names maps to exactly one entry.
  - **Scopes:**
    - `boot` has 3 stems or fewer;
    - `gesture` has 28 stems or more per format after superseding;
    - no `mus_`, `amb_` or `boss:` sound sits in `boot` or `gesture`;
    - every `mus_boss_*` has a `boss:<id>` scope.
  - **Code scan:** walk `src/**/*.ts` with
    ``/Audio\.(play|playSfx|playMusic|loop)\(\s*'([a-z0-9_]+)'/`` and
    ``/ambience\.(setBed|emitter|sweeteners)\([^)]*?'([a-z0-9_]+)'/g``. Each literal must be an id
    or a legacy name. It also checks every value of the tables exported by `boss_audio.ts` and
    `level_audio.ts`, and keeps an explicit ignore list for dynamic ids.
- **`tests/core/audio_director.test.ts`** (fake backend and clock):
  - title → z1, a 1.5 s crossfade with no restart on the same track;
  - `setStage(boss)` → approach muffled p1;
  - `bossIntro` → stinger, then p1 at bar 0 after it;
  - `bossPhase(2)` at t = 10.3 s, 152 BPM → p2 starts at the next bar boundary of at least 0.5 s
    ahead, with offset `(t − start) mod loop`;
  - phase 3 tension hits every 8 bars;
  - final blow → tracks at −60 dB within 30 ms;
  - `bossExploded` → `stg_boss_defeated`;
  - `act_clear` → jingle, no loop;
  - `perBossThemes: false` → `mus_boss`/`mus_boss_p2`; a missing p1 → fallback;
  - respawn in the arena → no restart;
  - pause targets −10 dB and comes back;
  - `setLowHealth` filter in and out;
  - deepest-duck-wins.
- **`tests/core/audio_voices.test.ts`:**
  - variants never repeat immediately;
  - jitter within ±3% and ±6%, gain within ±1.5 dB (seeded);
  - the per-id cap steals the oldest;
  - a full bus steals the lowest priority and oldest; a lower-priority new sound is dropped;
  - dedupe per frame across a legacy name and its id;
  - `panFor`: centre 0, edges ±0.6, clamped; attenuation off-screen.
- **`tests/core/audio_graph.test.ts`** (an extended fake with `createDynamicsCompressor`,
  `createBiquadFilter`, `createStereoPanner`, `createBufferSource` and `decodeAudioData`):
  - `gains[0]`/`[1]` are sfx and music;
  - master → compressor → destination with −6/8;
  - `setVolumes` and mute interplay;
  - `loop()` same-key reuse; pause fades the loop sub-bus;
  - history pushes both the id and the legacy name;
  - unknown ids are a no-op.
- **`tests/core/audio_settings.test.ts`:** `load()` keeps numbers in range (rounded and clamped),
  drops strings and NaN, and is unchanged for booleans and old saves.
- **Existing tests must pass unmodified:**
  - `audio_format`, `audio_hidden` (guards), `audio_mute` (gain order, direct `.value` mute);
  - `ui.test.ts` (history aliases; `OPTION_ROWS.length + 5`).
- **WP tests:**
  - `tests/player/player_audio.test.ts`: pure curve functions exported from `player_audio.ts`
    (wind, roll, spindash rate and landing gain); edges at 6, 12 and 16.
  - `tests/bosses/boss_audio.test.ts`: a fake boss emits the signals → history and director calls,
    and every attack id in each `planCycle` has a table entry or the fallback.
  - `tests/levels/level_audio.test.ts`: the bed per stage and low-health rules.
- **`tools/qa/smoke.mjs`:** no change needed. Boot stays at 2 requests; the gesture scope is at
  least 28 in the chosen format and contains no boss music or ambience, so it is fast. The Opus `.ogg`
  files also start with `OggS`, so the decode-failure case still costs exactly one Ogg.
  - **Playtest (P1):** `window.hpos.audio = { state: () => director.state, log }` under the test hooks
    gives a director state log for the menu → act → boss browser playtest.

## 5. Risks and budget math

**Rates.**

- Measured from `boss_p2` (46.51 s): Opus Ogg 12,603 B/s (about 101 kbps) and AAC 16,625 B/s
  (about 133 kbps), 29,228 B/s for both.
- Batch 1 one-shots average 10.9 KB per stem for both formats.

| item | .ogg | .m4a | both |
|---|---|---|---|
| Existing 37 placeholders (kept) | 1,720,263 | 2,146,800 | 3,867,063 |
| Batch 1 already generated (`boss_p2` + 23 SFX/UI stems) | 722,914 | 992,024 | 1,714,938 |
| Per-boss themes, 8 × 31 bars, 377.3 s (Rug Pull 2 × 48.95 s, Library 2 × 53.14, Broccoli 2 × 44.29, Executive 2 × 42.27) | 4.755 MB | 6.273 MB | **11.03 MB** |
| Ambience: 5 beds × 10 s stereo (80/96k) = 1.10 MB; 7 emitters × 4 s mono (64/80k) = 0.50 MB; 8 sweeteners × 1.5 s mono = 0.24 MB | 0.82 MB | 1.02 MB | 1.84 MB |
| Remaining SFX and stingers (about 95 stems: boss 52, world/enemy 25, UI 8, heartbeat, 4 stingers) | 0.42 MB | 0.73 MB | 1.15 MB |
| **New audio total** | 6.72 MB | 9.02 MB | **15.74 MB** |
| **All shipped audio** | 8.44 MB | 11.17 MB | 19.61 MB |

**`web_check` budgets** (AUDIO_SPEC rule 3; old and new numbers go in the report and the PR):

- **Total:** last build 9.72 MB + 15.74 MB = **25.46 MB**, over the 25 MB limit. Raise
  `TOTAL_BUDGET_MB` from **25 to 40**, leaving 14.5 MB of headroom.
- **Gzip estimate:** 5.66 MB + 15.74 MB (audio counts raw, both formats) = **21.40 MB**, over 12 MB.
  Raise `GZIP_BUDGET_MB` from **12 to 25**, leaving 3.6 MB of headroom.
  - That is enough for this overhaul but not for later replacing the 4 placeholder zone tracks
    (about 60 s each at −16 LUFS adds about 7 MB for both formats), which would need another raise.
  - **Optional, recommended:** have `web_check` count audio "over the wire" as the larger single
    format (11.2 MB), not both, since a session fetches one. The estimate would then be about
    13.0 MB (1.79 MB of non-audio gzip plus 11.17 MB).
- **Real transfer per session** (one format, lazy):
  - title + zone 1 act 1: about 0.9 MB (Ogg) or 1.1 MB (AAC);
  - one boss fight adds its pair: Rug Pull 1.23/1.63 MB, Library 1.34/1.77, Broccoli 1.12/1.47,
    Executive 1.07/1.41 (Ogg/AAC);
  - a full campaign: at most 8.4 MB (Ogg) or 11.2 MB (AAC).

**Risks.**

1. **Decoded memory on iOS.** A boss pair decodes to 32–41 MB. Scope eviction (§2.3) is required;
   test on a real iOS phone. Fallback: fetch and decode p2 only from hit 3 (one hit before
   `phaseChanged(2)`), not at arena load.
2. **Late p1** on a slow network. The director waits up to 2 s after the intro sting, then starts on
   the next downbeat, then falls back. The P2 tally prefetch removes most of the risk.
3. **AAC padding and priming** break seamless loops and bar sync. Use `loopEnd = bars × barLen` and
   `loopSeconds`, and listen on Safari.
4. **Opus in Ogg** on a browser that decodes Vorbis but not Opus. The probe now asks for both, and
   the per-file decode fallback switches the session to AAC.
5. **Limiter pumping** if a mix runs hot. The −3 dB bus bases leave headroom; check boss explosion
   stacks (15 at 8-frame spacing).
6. **Contract and ownership.** The manifest is edited only by WP1. `tools/qa/web_check.mjs` is
   QA-owned, so call out the budget change in the PR. `src/levels/content.ts` is a lead file that
   WP2 edits by one line.
7. **The placeholder `boss` track is no longer heard** in arenas, and the zone music stays
   placeholder at −16 LUFS-trimmed levels. List both for the user (D1).
8. **Originality.** Every new id, prompt and note goes through `tools/qa/originality_scan.sh .`
   before each PR.
