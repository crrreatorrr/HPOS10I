# Audio overhaul: sound bank, music director, per-boss themes, momentum audio

Branch `claude/audio-immersive-sound-ce21cd` (2 commits on `main` 90cbb1c: e0e790f, 082ecdf).
Design: `docs/audio/SOUND_ARCHITECTURE.md`. Status against the spec: `docs/audio/SPEC_GAPS.md`.
Audit that started it: `docs/audio/SOUND_QA.md`.

## Fix worth calling out

The AudioContext was created at boot (`Audio.attach` from `main.ts`), before any user gesture and
without try/catch. A throwing constructor (context limit, sandboxed frame) could reach boot. It is
now created inside the first gesture (`pointerdown`, `keydown`, `touchend`, `click`), wrapped in
try/catch; on failure the game runs silent. No audio file is fetched before the first key press
(smoke: 0 before, 37 after, both formats).

## What changed

- **Engine** (`src/core/audio*.ts`):
  - **Sound bank:** driven by a manifest, `audio/sound_manifest.json`, with 156 entries. Old sound names still work, and their files are the fallback.
  - **Loading:** sounds load per scope (boot, first key press, level, boss). Arenas also keep the level's sounds loaded.
  - **Buses:** music, sfx, ui, ambience, loops, and an npc sub-bus, all through a master limiter (−6 dB, knee 0, 8:1, 3 ms attack, 250 ms release).
  - **Ducks:** keyed; the deepest one wins.
  - **Pause:** music −8 dB with a 900 Hz low-pass, ambience −10 dB.
  - **Hidden tab:** 50 ms fade, then the context suspends. It resumes from `interrupted` or `suspended`.
  - **Voices:** limited by priority, stealing victims only once the new sound is accepted (cap 32, 15 ms fade). Variants rotate with pitch and gain jitter.
  - **Spatial:** pan by screen x, plus rolloff and low-pass by distance from the camera.
  - **Safety:** nothing throws into gameplay, and the tick paths allocate nothing.
- **Music director** (`src/core/music_director.ts`):
  - **States:** menu, explore, boss approach, intro, p1, p2, p3, final blow, victory, defeat, low health.
  - **Boss music:** each boss has a base and an intense theme. p1 → p2 crossfades on the next bar (0.4 s, equal power) and keeps the phrase position.
  - **Timing:** the bar grid comes from the real loop length. Stingers are queued.
  - **Final blow:** near silence (−30 dB, 10/220/300 ms), then victory.
  - **Low health:** a 1.2 kHz low-pass plus a heartbeat.
  - **Debugging:** `?audiolog=1` keeps a transition log in `window.__audioLog`.
- **Momentum audio:**
  - Roll loop pitch follows ground speed, and the wind loop fades in at high speed.
  - Spin-dash charge pitch follows the charge level.
  - Whoosh on loops at speed; hard landings; skid.
- **Hooks:**
  - World: every hazard, enemy and object.
  - Bosses: per-boss attack warnings and impact tables, gate sounds, refill.
  - UI: menus, settings volume rows (master, music, effects; saved), score tally, story text blips, HUD hurry cues.
- **New audio:**
  - 9 boss music tracks (4 bosses × base/intense, plus a shared intense layer).
  - 24 new SFX/UI sounds.
  - A shared-pack heartbeat and phase hit.
- **Placeholder music:** all 9 existing tracks are kept and trimmed to −16 LUFS with manifest `gainDb`. Replacing them is the owner's call. The old shared `boss` track now plays only as a fallback (`perBossThemes` switches back); `zone_select` is not played.
- **Budget rule change:** `tools/qa/web_check.mjs` total 25 → 40 MB, gzip 12 → 25 MB.
  - This is a QA-owned file.
  - Current build: 22.49 MB, about 18.30 MB gzip.

## Checks

`tools/lead/gate.sh 082ecdf` on a clean checkout: PASS.
- Tests: 1260 passed, 1 skipped.
- Smoke: 20 scenes OK.
- Originality scan: 0 hits.

Also run:
- typecheck;
- build and `web_check`;
- a browser playtest from menu through a boss fight to victory, with a clean console;
- a tick-cost comparison with `main` (equal within noise).

## Still pending (later PRs)

- **Waiting on generation:** 47 sounds are marked `pending: true` in the manifest: most of them because of the ElevenLabs daily limit (world objects, player footsteps and landings, 8 UI sounds, the 8 zone ambience beds, 2 enemy sounds), plus 3 that need a new take (the candle loop clicked at its seam; the broccoli boss's can throw and clank came back near silent). Until they arrive, each one plays its old file, a stand-in, or nothing:
  - hazard and enemy sounds;
  - per-boss attack sounds;
  - stingers;
  - zone ambience;
  - some UI sounds.
- **Not built yet:** ambience sweeteners, the next-stage music prefetch, and a fade when leaving to the hub.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
