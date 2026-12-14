// Post-pass on audio/sound_manifest.json: music scopes, placeholder loudness trims, loop lengths,
// pending flags and stand-ins (docs/audio/SOUND_ARCHITECTURE.md §2.2). Re-run after new files land:
//   node audio/tools/patch_manifest.mjs audio/sound_manifest.json   (needs ffprobe)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const path = process.argv[2];
const M = JSON.parse(readFileSync(path, 'utf8'));
const prompts = JSON.parse(readFileSync('docs/audio/prompts.json', 'utf8'));
const pdur = Object.fromEntries(prompts.map((p) => [p.id, p.model_parameters?.duration_seconds ?? p.model_parameters?.music_length_ms / 1000]));
// Loudness trims for kept placeholder music (measured integrated LUFS -> -16 target).
const LUFS = { title: -8.0, zone_select: -10.0, z1: -9.8, z2: -11.5, z3: -8.1, z4: -8.3, boss: -9.5, act_clear: -8.4, game_over: -8.2 };
const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
const n = { scope: 0, gain: 0, loop: 0, pending: 0, standIn: 0 };
// Old sounds that keep a warning audible until the new file is generated.
const STAND_IN = Object.fromEntries(['sfx_vent_warn', 'sfx_burrower_warn', 'sfx_ram_warn', 'sfx_candle_sputter', 'sfx_shelf_rattle',
  'sfx_stair_glow', 'sfx_beam_warn', 'sfx_enemy_lock_on'].map((id) => [id, 'enemy_telegraph']));
STAND_IN.sfx_boss_explode_big = 'boss_explode';
// Big impacts duck the music briefly (the engine's attack/release constants shape it).
const DUCK = {
  // Impacts (AUDIO_SPEC §9 field shape { db, holdMs }): slams -4/250, the biggest hits -6/400.
  sfx_ram_slam: { db: -4, holdMs: 250 }, sfx_rug_slam: { db: -4, holdMs: 250 }, sfx_demon_book_slam: { db: -4, holdMs: 250 },
  sfx_exec_case_land: { db: -4, holdMs: 250 }, sfx_boss_explode: { db: -3, holdMs: 250 },
  sfx_boss_explode_big: { db: -6, holdMs: 400 }, sfx_boss_final_blow: { db: -6, holdMs: 400 }, sfx_exec_roof_split: { db: -6, holdMs: 400 },
  // Stingers: held for the stinger's own length (no holdMs).
  stg_one_up: { db: -8 }, stg_emerald_get: { db: -6 }, stg_checkpoint: { db: -4 },
}
// The director's heartbeat level is the only level control for the heartbeat.
const GAIN = { sfx_heartbeat_loop: 0 };
for (const s of M.sounds) {
  if (s.bus === 'music' && s.scope === 'gesture' && s.id.startsWith('mus_')) { s.scope = 'music'; n.scope++; }
  if (s.status === 'existing' && s.legacy in LUFS) { s.gainDb = Math.round((-16 - LUFS[s.legacy]) * 10) / 10; n.gain++; }
  const have = s.files.length > 0 && s.files.every((f) => existsSync(f));
  if (!have) { s.pending = true; n.pending++; } else delete s.pending;
  if (DUCK[s.id]) s.duck = DUCK[s.id];
  if (s.id in GAIN) s.gainDb = GAIN[s.id];
  if (STAND_IN[s.id] && !s.legacy) { s.standIn = STAND_IN[s.id]; n.standIn++; }
  const isTrack = s.bpm && s.bars;
  // A loop's length comes from its file once it exists (the prompt length is only a placeholder).
  if (s.loop && !isTrack && (have || !(s.loopSeconds > 0))) {
    const ogg = s.files.find((f) => f.endsWith('.ogg'));
    let sec = have && ogg ? dur(ogg) : pdur[s.id];
    if (sec > 0) { s.loopSeconds = Math.round(sec * 1000) / 1000; n.loop++; }
    else console.error('no loop length for', s.id);
  }
}
writeFileSync(path, JSON.stringify(M, null, 2) + '\n');
console.log(n);
