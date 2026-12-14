// PlayerAudio (docs/audio/SOUND_ARCHITECTURE.md §2.7): the momentum curves
// (wind, roll, spin dash rate, landing, skid, whoosh) with their edges at 6,
// 12 and 16 px/frame, and the driver on a real Sproto: the spin dash charge
// plays once per press pitched by charge (the duplicated legacy calls are
// gone), the skid plays once from PlayerAudio, and the loops follow the state.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio, type LoopHandle, type LoopOptions, type PlayOptions } from '../../src/core/audio';
import {
  landingParams,
  PlayerAudio,
  rollParams,
  skidGainDb,
  spindashRate,
  whooshRate,
  windParams,
} from '../../src/player/player_audio';
import { installPlayerVisuals } from '../../src/player/visuals_setup';
import { Vec2 } from '../../src/runtime/vec2';
import { addFloor, newWorld, press, release, settle, spawnPlayer, step } from '../helpers/world';

const close = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;

describe('player audio: curves', () => {
  it('wind is silent up to top run speed, −6 dB at 12, 0 dB at the cap', () => {
    expect(windParams(0)).toBeNull();
    expect(windParams(6)).toBeNull();
    const just = windParams(6.01)!;
    expect(just.gainDb).toBeLessThan(-40);
    expect(close(just.rate, 0.9, 0.001)).toBe(true);
    const w12 = windParams(12)!;
    expect(close(w12.gainDb, -6)).toBe(true);
    expect(close(w12.rate, 0.9 + 0.4 * 0.6)).toBe(true);
    const w16 = windParams(16)!;
    expect(close(w16.gainDb, 0)).toBe(true);
    expect(close(w16.rate, 1.3)).toBe(true);
    expect(w16.lowpassHz).toBeGreaterThan(7800);
    expect(w16.lowpassHz).toBeLessThan(8000);
    expect(close(windParams(6.0001)!.lowpassHz, 800, 1)).toBe(true);
    // Past the cap it stays at the cap's values.
    expect(windParams(20)).toEqual(w16);
  });

  it('wind rises monotonically with speed', () => {
    let last = windParams(6.1)!;
    for (let v = 6.2; v <= 16; v += 0.1) {
      const w = windParams(v)!;
      expect(w.gainDb).toBeGreaterThanOrEqual(last.gainDb);
      expect(w.rate).toBeGreaterThanOrEqual(last.rate);
      expect(w.lowpassHz).toBeGreaterThanOrEqual(last.lowpassHz);
      last = w;
    }
  });

  it('roll: rate 0.8 → 1.4 over 1 → 16, +0.05 downhill; gain −12 → 0 over 0.5 → 6', () => {
    expect(close(rollParams(0).rate, 0.8)).toBe(true);
    expect(close(rollParams(1).rate, 0.8)).toBe(true);
    expect(close(rollParams(6).rate, 0.8 + 0.6 / 3)).toBe(true);
    expect(close(rollParams(16).rate, 1.4)).toBe(true);
    expect(close(rollParams(16, true).rate, 1.45)).toBe(true);
    expect(close(rollParams(0.5).gainDb, -12)).toBe(true);
    expect(close(rollParams(6).gainDb, 0)).toBe(true);
    expect(close(rollParams(12).gainDb, 0)).toBe(true);
  });

  it('spin dash charge 0, 2, 4, 6, 8 → rate 1.0 … 1.5', () => {
    expect([0, 2, 4, 6, 8].map(spindashRate)).toEqual([1, 1.125, 1.25, 1.375, 1.5]);
  });

  it('landing: silent under 2, −10 → 0 dB over 2 → 8, −3% rate from 6', () => {
    expect(landingParams(1.9)).toBeNull();
    expect(landingParams(2)).toEqual({ gainDb: -10, rate: 1, hard: false });
    expect(landingParams(5.9)!.hard).toBe(false);
    const hard = landingParams(6)!;
    expect(hard.hard).toBe(true);
    expect(hard.rate).toBe(0.97);
    expect(close(landingParams(8)!.gainDb, 0)).toBe(true);
    expect(close(landingParams(12)!.gainDb, 0)).toBe(true);
  });

  it('skid gain −6 → 0 dB over 4 → 12; whoosh rate 0.9 → 1.1 over 6 → 16', () => {
    expect(skidGainDb(4)).toBe(-6);
    expect(close(skidGainDb(8), -3)).toBe(true);
    expect(skidGainDb(12)).toBe(0);
    expect(close(whooshRate(6), 0.9)).toBe(true);
    expect(close(whooshRate(12), 1.02)).toBe(true);
    expect(close(whooshRate(16), 1.1)).toBe(true);
  });
});

describe('player audio: no allocation per tick', () => {
  it('windParams and rollParams write into `out` when given', () => {
    const w = { gainDb: 0, rate: 0, lowpassHz: 0 };
    expect(windParams(12, w)).toBe(w);
    expect(w).toEqual(windParams(12));
    expect(windParams(5, w)).toBeNull();
    const r = { gainDb: 0, rate: 0 };
    expect(rollParams(6, true, r)).toBe(r);
    expect(r).toEqual(rollParams(6, true));
  });
});

describe('player audio: driver', () => {
  type Played = { id: string; opts?: PlayOptions };
  let played: Played[] = [];
  let loops: { key: string; id: string; opts?: LoopOptions }[] = [];
  let stopped: string[] = [];

  beforeAll(() => installPlayerVisuals());

  beforeEach(() => {
    played = [];
    loops = [];
    stopped = [];
    vi.spyOn(Audio, 'play').mockImplementation((id: string, opts?: PlayOptions) => {
      played.push({ id, opts });
    });
    vi.spyOn(Audio, 'playSfx').mockImplementation((id: string) => {
      played.push({ id });
    });
    const handle: LoopHandle = { setRate() {}, setGain() {}, setPos() {}, setX() {}, setLowpass() {}, stop() {}, active: true };
    vi.spyOn(Audio, 'loop').mockImplementation((key: string, id: string, opts?: LoopOptions) => {
      loops.push({ key, id, opts });
      return handle;
    });
    vi.spyOn(Audio, 'stopLoop').mockImplementation((key: string) => {
      stopped.push(key);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function flat() {
    const world = newWorld();
    addFloor(world);
    const player = spawnPlayer(world, Vec2.ZERO);
    settle(player, Vec2.ZERO);
    played = [];
    loops = [];
    stopped = [];
    return player;
  }

  it('sits under Effects, after the player', () => {
    const player = flat();
    const audio = player.getNode('Effects').getNode<PlayerAudio>('Audio');
    expect(audio).toBeInstanceOf(PlayerAudio);
    expect(audio.processPriority).toBeGreaterThan(player.processPriority);
  });

  it('spin dash: one charge sound on entry and per press, pitched by charge; no legacy duplicate', () => {
    const player = flat();
    press('move_down');
    step(3);
    press('jump');
    step(1);
    release('jump');
    step(1);
    expect(player.state).toBe('spindash');
    for (let k = 0; k < 3; k++) {
      press('jump');
      step(1);
      release('jump');
      step(2);
    }
    const charges = played.filter((p) => p.id === 'sfx_player_spindash_charge' || p.id === 'spindash_charge');
    expect(charges.map((p) => p.id).every((id) => id === 'sfx_player_spindash_charge')).toBe(true);
    expect(charges).toHaveLength(4);
    const rates = charges.map((p) => p.opts?.rate ?? 1);
    expect(rates[0]).toBe(1);
    for (let i = 1; i < rates.length; i++) expect(rates[i]).toBeGreaterThan(1);
    expect(Math.max(...rates)).toBeLessThanOrEqual(1.5);
    release('move_down');
    step(2);
    expect(player.state).toBe('roll');
    expect(loops.some((l) => l.id === 'sfx_player_roll_loop')).toBe(true);
    expect(loops.some((l) => l.id === 'sfx_player_wind_loop')).toBe(true); // released at 8+ px/frame
  });

  it('the loops are asked every tick with one key and one options object each', () => {
    const player = flat();
    player.groundSpeed = 12;
    step(3);
    const wind = loops.filter((l) => l.id === 'sfx_player_wind_loop');
    expect(wind.length).toBeGreaterThanOrEqual(3);
    expect(new Set(wind.map((l) => l.key)).size).toBe(1);
    expect(new Set(wind.map((l) => l.opts)).size).toBe(1);
    expect(wind[0]!.opts).toMatchObject({ fadeIn: 0.15 });
  });

  it('skid: one sound from PlayerAudio, scaled by speed', () => {
    const player = flat();
    player.groundSpeed = 6;
    press('move_left');
    step(3);
    release('move_left');
    const skids = played.filter((p) => p.id === 'sfx_player_skid' || p.id === 'skid');
    expect(skids).toHaveLength(1);
    expect(skids[0]!.id).toBe('sfx_player_skid');
    expect(skids[0]!.opts?.gainDb).toBeLessThanOrEqual(0);
    expect(skids[0]!.opts?.gainDb).toBeGreaterThanOrEqual(-6);
  });

  it('a fall lands with gain by fall speed; the wind stops on death', () => {
    const player = flat();
    player.respawnAt(new Vec2(0, -200));
    step(60);
    const land = played.find((p) => p.id === 'sfx_player_land');
    expect(land).toBeDefined();
    expect(land!.opts?.rate).toBe(0.97); // a 200 px drop lands hard
    expect(played.some((p) => p.id === 'sfx_player_land_hard')).toBe(true);
    player.groundSpeed = 12;
    step(1);
    expect(loops.some((l) => l.id === 'sfx_player_wind_loop')).toBe(true);
    player.kill();
    step(1);
    expect(stopped.some((k) => k.endsWith(':wind'))).toBe(true);
  });
});

describe('gameplay sound calls go through the engine by manifest id', () => {
  const root = join(__dirname, '../..');
  const manifest = JSON.parse(readFileSync(join(root, 'audio/sound_manifest.json'), 'utf8')) as { sounds: { id: string; legacy?: string | null }[] };
  const legacy = new Map(manifest.sounds.filter((s) => s.legacy).map((s) => [s.legacy!, s.id]));
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
  // The engine, the director and the boot driver own the Web Audio graph and the legacy API.
  const engine = /src\/core\/(audio[^/]*|music_director)\.ts$|src\/main\.ts$/;
  const files = walk(join(root, 'src')).filter((f) => !engine.test(f));

  it('no gameplay or UI file touches Web Audio or <audio> directly, or calls the legacy playSfx', () => {
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\bnew Audio\(|HTMLAudioElement|AudioContext\b|Audio\.playSfx\(/);
    }
  });

  it('one-shots and loops name the manifest id, not its legacy name', () => {
    const found: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/Audio\.(?:play|loop)\(\s*(?:[^,]+,\s*)?'([a-z0-9_]+)'/g)) {
        if (legacy.has(m[1]!)) found.push(`${f.slice(root.length + 1)}: '${m[1]}' -> '${legacy.get(m[1]!)}'`);
      }
    }
    expect(found).toEqual([]);
  });

  it('world one-shots in levels and bosses pass y with x (distance rolloff)', () => {
    const missing: string[] = [];
    for (const f of files.filter((f) => /src\/(levels|bosses)\//.test(f))) {
      for (const line of readFileSync(f, 'utf8').split('\n')) {
        if (/Audio\.play\([^;]*\{[^}]*\bx[:,} ]/.test(line) && !/\by[:,} ]/.test(line)) missing.push(`${f.slice(root.length + 1)}: ${line.trim()}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
