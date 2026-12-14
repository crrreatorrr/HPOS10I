// BossAudio (src/bosses/boss_audio.ts, docs/audio/SOUND_ARCHITECTURE.md §2.9): a fake boss
// emits the Boss signals and the test reads the sounds played (Audio.play / Audio.loop) and
// the music director calls; then the tables are checked against every boss's attack plans,
// the impact keys the boss scripts name, and the sound manifest.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../../audio/sound_manifest.json';
import { Audio } from '../../src/core/audio';
import { Signal } from '../../src/runtime/signal';
import { tree } from '../../src/runtime/tree';
import { releaseAll, step } from '../helpers/world';
import { Boss, type AttackPlan } from '../../src/bosses/boss_base';
import {
  ARENA_SOUNDS,
  BOSS_AUDIO_KEYS,
  BOSS_SOUNDS,
  BossAudio,
  FINAL_SILENCE_FRAMES,
  SHARED_BOSS_SOUNDS,
  bossSoundIds,
  type BossAudioSource,
} from '../../src/bosses/boss_audio';
import { BOSS_ARENAS } from '../../src/bosses/register';
import { RugPull } from '../../src/bosses/rug_pull/rug_pull';
import { LibraryDemon } from '../../src/bosses/library_demon/library_demon';
import { BroccoliHead } from '../../src/bosses/broccoli_head/broccoli_head';
import { TheExecutive } from '../../src/bosses/the_executive/the_executive';
import { enterArena, landHit, openArena } from './helpers';

class FakeBoss implements BossAudioSource {
  globalPosition = { x: 600, y: 300 };
  desperate = false;
  telegraphId: string | null = null;
  readonly hitTaken = new Signal<[number]>();
  readonly phaseChanged = new Signal<[number]>();
  readonly defeated = new Signal();
  readonly exploded = new Signal();
  readonly telegraphStarted = new Signal<[string, number]>();
  readonly attackStarted = new Signal<[string]>();
  readonly attackEnded = new Signal<[string]>();
  readonly weakPointOpened = new Signal();
  readonly soundCue = new Signal<[string, number, number]>();
  readonly strikeSpawned = new Signal<[string, number, number, number]>();
  constructor(readonly name: string) {}
  currentTelegraph(): { plan: { id: string } } | null {
    return this.telegraphId ? { plan: { id: this.telegraphId } } : null;
  }
  /** An attack telegraph, as Boss.runAttack emits it (currentTelegraph set first). */
  telegraph(id: string): void {
    this.telegraphId = id;
    this.telegraphStarted.emit(id, 30);
  }
}

type Played = { id: string; x?: number; y?: number; rate?: number; gainDb?: number };

let played: Played[] = [];
let loops: string[] = [];
let stopped: string[] = [];

function rig(name: string): { boss: FakeBoss; audio: BossAudio } {
  const boss = new FakeBoss(name);
  const audio = new BossAudio(boss);
  audio.ready();
  return { boss, audio };
}

function tick(audio: BossAudio, n = 1): void {
  for (let i = 0; i < n; i++) audio.physicsProcess();
}

/** Sounds the music director plays by itself (stingers, riser, heartbeat): not BossAudio's. */
const DIRECTOR_OWNED = /^(stg_|mus_)|^sfx_boss_phase_riser$|^sfx_heartbeat_loop$/;
const mine = (): Played[] => played.filter((p) => !DIRECTOR_OWNED.test(p.id));
const ids = (): string[] => mine().map((p) => p.id);

beforeEach(() => {
  played = [];
  loops = [];
  stopped = [];
  const play = Audio.play.bind(Audio);
  vi.spyOn(Audio, 'play').mockImplementation((id, opts) => {
    played.push({ id, ...opts });
    play(id, opts);
  });
  const loop = Audio.loop.bind(Audio);
  vi.spyOn(Audio, 'loop').mockImplementation((key, id, opts) => {
    if (key.startsWith('boss:')) loops.push(`${key}=${id}`);
    return loop(key, id, opts);
  });
  vi.spyOn(Audio, 'stopLoop').mockImplementation((key) => void (key.startsWith('boss:') && stopped.push(key)));
  for (const m of ['bossApproach', 'bossIntro', 'bossPhase', 'bossFinalBlow', 'bossExploded', 'tapeStop'] as const) {
    vi.spyOn(Audio.director, m);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  releaseAll();
  tree.timeScale = 1;
});

describe('BossAudio from the boss signals', () => {
  it('engage: director intro, the gate slam at the gate, the intro layer (delayed when the boss rises later)', () => {
    const { audio } = rig('RugPull');
    audio.engage(488);
    expect(Audio.director.bossIntro).toHaveBeenCalledTimes(1);
    expect(mine()[0]).toMatchObject({ id: ARENA_SOUNDS.gateSlam.id, x: 488 });
    expect(mine()[0]!.y).toBeUndefined(); // no y given: pan only
    expect(ids()).toContain('sfx_rug_flutter');

    played = [];
    const demon = rig('LibraryDemon');
    demon.audio.engage(488);
    expect(ids()).not.toContain('sfx_demon_roar');
    tick(demon.audio, 29);
    expect(ids()).not.toContain('sfx_demon_roar');
    tick(demon.audio, 1);
    expect(played.find((p) => p.id === 'sfx_demon_roar')).toMatchObject({ x: 600, y: 300, rate: 0.8, gainDb: -3 });
  });

  it('a telegraph plays the shared cue and the attack\'s own layer, panned by the boss x', () => {
    const { boss } = rig('RugPull');
    boss.telegraph('drop');
    expect(mine()).toEqual([
      { id: 'sfx_boss_telegraph', x: 600, y: 300, rate: undefined, gainDb: undefined },
      { id: 'sfx_rug_flutter', x: 600, y: 300, rate: 1.15, gainDb: -3 },
    ]);
    played = [];
    boss.telegraph('mystery_attack');
    expect(ids()).toEqual(['sfx_boss_telegraph']);
  });

  it('a sub-telegraph uses the lighter shared cue instead of enemy_telegraph', () => {
    const { boss } = rig('TheExecutive');
    boss.telegraphStarted.emit('crash_wave', 30);
    expect(mine()[0]).toMatchObject({ id: SHARED_BOSS_SOUNDS.subTelegraph.id, rate: 1.25, gainDb: -4 });
    expect(ids()).toContain('sfx_beam_warn');
    expect(ids()).not.toContain('enemy_telegraph');
  });

  it('attack loops run from attackStarted to attackEnded, following the boss', () => {
    const { boss, audio } = rig('BroccoliHead');
    boss.attackStarted.emit('tornado');
    expect(ids()).toContain('sfx_broc_zip');
    tick(audio, 3);
    expect(loops).toEqual(Array(3).fill('boss:broccoli_head:tornado=sfx_player_wind_loop'));
    boss.attackEnded.emit('tornado');
    expect(stopped).toEqual(['boss:broccoli_head:tornado']);
    tick(audio, 3);
    expect(loops).toHaveLength(3);
  });

  it('a loop with startOn waits for its impact; a retriggered one plays every n frames until stopOn', () => {
    const { boss, audio } = rig('TheExecutive');
    boss.attackStarted.emit('storm');
    tick(audio, 5);
    expect(loops).toEqual([]);
    boss.soundCue.emit('case_land', 640, 410);
    expect(mine().at(-1)).toMatchObject({ id: 'sfx_exec_case_land', x: 640, y: 410 });
    tick(audio, 2);
    expect(loops).toEqual(['boss:the_executive:storm=sfx_player_wind_loop', 'boss:the_executive:storm=sfx_player_wind_loop']);
    boss.attackEnded.emit('storm');

    played = [];
    boss.attackStarted.emit('arrow_slide');
    tick(audio, 20);
    expect(ids()).not.toContain('sfx_player_skid');
    boss.soundCue.emit('ride_land', 600, 300);
    tick(audio, 25);
    expect(ids().filter((id) => id === 'sfx_player_skid')).toHaveLength(3);
    boss.soundCue.emit('ride_end', 600, 300);
    tick(audio, 30);
    expect(ids().filter((id) => id === 'sfx_player_skid')).toHaveLength(3);
  });

  it('special strikes play at their spawn, or part-way along their route', () => {
    const { boss, audio } = rig('TheExecutive');
    boss.strikeSpawned.emit('closing_bell', 500, 27, 120);
    expect(mine().at(-1)).toMatchObject({ id: 'sfx_exec_bell', x: 500, y: 120 });
    played = [];
    boss.strikeSpawned.emit('stamp', 520, 63, 140);
    tick(audio, 30);
    expect(ids()).toEqual([]);
    tick(audio, 1);
    // A delayed strike cue stays where the strike spawned.
    expect(mine()).toEqual([{ id: 'sfx_exec_case_land', x: 520, y: 140, rate: 0.7, gainDb: undefined }]);
  });

  it('weak point: the shared cue plus the boss layer; the Executive\'s phone replaces it', () => {
    const broc = rig('BroccoliHead');
    broc.boss.weakPointOpened.emit();
    expect(ids()).toEqual(['sfx_boss_weak_open', 'sfx_broc_comb']);
    played = [];
    const exec = rig('TheExecutive');
    exec.boss.weakPointOpened.emit();
    expect(ids()).toEqual(['sfx_exec_phone']);
  });

  it('hits, phases and desperation drive the director', () => {
    const { boss, audio } = rig('BroccoliHead');
    boss.hitTaken.emit(7);
    expect(ids()).toEqual(['sfx_boss_hit']);
    boss.phaseChanged.emit(2);
    expect(Audio.director.bossPhase).toHaveBeenCalledWith(2, false);
    tick(audio, 2);
    expect(loops).toEqual(['boss:broccoli_head:phase2=sfx_broc_sparks_loop', 'boss:broccoli_head:phase2=sfx_broc_sparks_loop']);
    tick(audio, 40);
    expect(loops).toHaveLength(40);
    expect(stopped).toContain('boss:broccoli_head:phase2');
    boss.desperate = true;
    boss.phaseChanged.emit(3);
    expect(Audio.director.bossPhase).toHaveBeenCalledWith(3, true);
    expect(ids()).toContain('sfx_boss_desperation');

    played = [];
    const rug = rig('RugPull');
    rug.boss.phaseChanged.emit(2);
    expect(ids()).not.toContain('sfx_rug_snarl');
    tick(rug.audio, 17);
    expect(ids()).not.toContain('sfx_rug_snarl');
    tick(rug.audio, 1);
    expect(ids()).toContain('sfx_rug_snarl');
  });

  it('final blow: the director cuts, near-silence, then the final blow and the boss\'s own sound; exploded: victory', () => {
    const { boss, audio } = rig('RugPull');
    boss.attackStarted.emit('sweep');
    boss.telegraph('drop');
    played = [];
    boss.hitTaken.emit(0);
    boss.defeated.emit();
    expect(Audio.director.bossFinalBlow).toHaveBeenCalledTimes(1);
    expect(Audio.director.tapeStop).not.toHaveBeenCalled();
    expect(ids()).toEqual(['sfx_boss_hit']);
    tick(audio, FINAL_SILENCE_FRAMES - 1);
    expect(ids()).toEqual(['sfx_boss_hit']);
    tick(audio, 1);
    expect(ids()).toEqual(['sfx_boss_hit', 'sfx_boss_final_blow', 'sfx_rug_unravel']);
    // Late signals of the dead fight stay silent; the explosions still sound.
    boss.telegraph('sweep');
    boss.soundCue.emit('explode', 610, 290);
    boss.soundCue.emit('explode_big', 600, 300);
    expect(ids().slice(3)).toEqual(['sfx_boss_explode', 'sfx_boss_explode_big']);
    boss.exploded.emit();
    expect(Audio.director.bossExploded).toHaveBeenCalledTimes(1);

    const exec = rig('TheExecutive');
    played = [];
    exec.boss.defeated.emit();
    expect(Audio.director.tapeStop).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['sfx_exec_tape_stop']);
  });

  it('deflect tinks at most every 24 frames; refills and gates play at their x', () => {
    const { boss, audio } = rig('LibraryDemon');
    for (let i = 0; i < 30; i++) {
      boss.soundCue.emit('deflect', 600, 300);
      tick(audio);
    }
    expect(ids().filter((id) => id === 'sfx_boss_deflect')).toHaveLength(2);
    played = [];
    audio.refill(520, 380);
    audio.gateOpen(904, 360);
    expect(mine()).toEqual([
      { id: 'sfx_ticket_scatter', x: 520, y: 380, rate: 1.1, gainDb: -6 },
      { id: 'sfx_door_open', x: 904, y: 360, rate: undefined, gainDb: undefined },
    ]);
  });

  it('a loop follows the boss with setPos(x, y), reusing one options object and one key', () => {
    const { boss, audio } = rig('BroccoliHead');
    const pos: [number, number | undefined][] = [];
    const seen: { key: string; opts: unknown }[] = [];
    const handle = { setRate() {}, setGain() {}, setX() {}, setLowpass() {}, stop() {}, active: true,
      setPos(x: number, y?: number) { pos.push([x, y]); } };
    vi.mocked(Audio.loop).mockImplementation((key, _id, opts) => {
      seen.push({ key, opts });
      return handle;
    });
    boss.attackStarted.emit('tornado');
    tick(audio);
    boss.globalPosition = { x: 640, y: 280 };
    tick(audio);
    expect(pos).toEqual([[600, 300], [640, 280]]);
    expect(seen[0]!.opts).toMatchObject({ x: 640, y: 280, rate: 1.3 });
    expect(seen[1]!.opts).toBe(seen[0]!.opts);
    expect(seen[1]!.key).toBe(seen[0]!.key);
  });

  it('a cue delayed without a place plays where the boss is when it sounds', () => {
    const { boss, audio } = rig('RugPull');
    boss.phaseChanged.emit(2);
    boss.globalPosition = { x: 700, y: 250 };
    tick(audio, 18);
    expect(played.find((p) => p.id === 'sfx_rug_snarl')).toMatchObject({ x: 700, y: 250 });
  });

  it('exitTree stops every loop it runs', () => {
    const { boss, audio } = rig('BroccoliHead');
    boss.attackStarted.emit('sparks');
    tick(audio);
    audio.exitTree();
    expect(stopped).toEqual(['boss:broccoli_head:sparks']);
  });
});

describe('the boss tables', () => {
  const BOSSES: { key: string; make: () => Boss }[] = [
    { key: 'rug_pull', make: () => new RugPull() },
    { key: 'library_demon', make: () => new LibraryDemon() },
    { key: 'broccoli_head', make: () => new BroccoliHead() },
    { key: 'the_executive', make: () => new TheExecutive() },
  ];

  it.each(BOSSES)('$key: every attack id in every phase has its own telegraph sound', ({ key, make }) => {
    const table = BOSS_SOUNDS[key]!;
    const seen = new Set<string>();
    for (const phase of [1, 2, 3]) {
      const boss = make();
      expect(BOSS_AUDIO_KEYS[boss.name]).toBe(key);
      boss.phase = phase;
      const plan = (boss as unknown as { planCycle(): AttackPlan[] }).planCycle.bind(boss);
      for (let cycle = 0; cycle < 12; cycle++) for (const p of plan()) seen.add(p.id);
    }
    expect(seen.size).toBeGreaterThan(2);
    for (const id of seen) expect(table.telegraph[id]?.length ?? 0, `${key}: ${id}`).toBeGreaterThan(0);
  });

  it('every sub-telegraph and impact key named in the boss scripts has a cue', () => {
    const dir = join(__dirname, '../../src/bosses');
    const files = ['rug_pull/rug_pull.ts', 'library_demon/library_demon.ts', 'broccoli_head/broccoli_head.ts', 'the_executive/the_executive.ts'];
    for (const [i, key] of ['rug_pull', 'library_demon', 'broccoli_head', 'the_executive'].entries()) {
      const src = readFileSync(join(dir, files[i]!), 'utf8');
      const table = BOSS_SOUNDS[key]!;
      for (const m of src.matchAll(/this\.sound\('([a-z_]+)'/g)) {
        expect(table.impacts[m[1]!] ?? SHARED_BOSS_SOUNDS.impacts[m[1]!], `${key}: sound('${m[1]}')`).toBeDefined();
      }
      for (const m of src.matchAll(/subTelegraph\('([a-z_]+)'/g)) {
        expect(table.telegraph[m[1]!], `${key}: subTelegraph('${m[1]}')`).toBeDefined();
      }
      for (const loop of Object.values(table.loops)) {
        for (const k of [loop.startOn, loop.stopOn]) if (k) expect(src, `${key}: ${k}`).toContain(`this.sound('${k}'`);
      }
    }
    const base = readFileSync(join(dir, 'boss_base.ts'), 'utf8');
    for (const m of base.matchAll(/this\.sound\('([a-z_]+)'/g)) expect(SHARED_BOSS_SOUNDS.impacts[m[1]!], m[1]).toBeDefined();
    expect(base).not.toMatch(/Audio\.playSfx|LevelFx\.playTelegraph/);
  });

  it('every id the tables name is in the sound manifest', () => {
    const known = new Set((manifest as { sounds: { id: string }[] }).sounds.map((s) => s.id));
    const missing = bossSoundIds().filter((id) => !known.has(id));
    expect(missing).toEqual([]);
  });

  it('loops in the tables are loop entries; one-shots are not', () => {
    const entries = new Map((manifest as { sounds: { id: string; loop?: boolean }[] }).sounds.map((s) => [s.id, s]));
    for (const [key, t] of Object.entries(BOSS_SOUNDS)) {
      for (const loop of [...Object.values(t.loops), ...(t.phaseBurst ? [t.phaseBurst] : [])]) {
        expect(!!entries.get(loop.id)?.loop, `${key}: ${loop.id}`).toBe(!loop.every);
      }
    }
    const oneShots = bossSoundIds().filter((id) => {
      const inLoops = Object.values(BOSS_SOUNDS).some((t) => Object.values(t.loops).some((l) => l.id === id && !l.every) || t.phaseBurst?.id === id);
      return !inLoops;
    });
    for (const id of oneShots) expect(!!entries.get(id)?.loop, id).toBe(false);
  });

  it('no boss script plays a sound directly: everything goes through the tables', () => {
    const dir = join(__dirname, '../../src/bosses');
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    for (const f of walk(dir)) {
      if (f.endsWith('boss_audio.ts') || f.endsWith('arena.ts')) continue;
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/Audio\.(play|playSfx|loop)\(/);
    }
  });
});

describe('in an arena', () => {
  it('approach on load, intro at engage, telegraphs and hits during the fight', async () => {
    const w = await openArena(async () => BOSS_ARENAS['boss:rug_pull']());
    expect(Audio.director.bossApproach).toHaveBeenCalled();
    expect(Audio.director.bossIntro).not.toHaveBeenCalled();
    enterArena(w);
    expect(Audio.director.bossIntro).toHaveBeenCalledTimes(1);
    expect(ids()).toContain(ARENA_SOUNDS.gateSlam.id);
    expect(landHit(w)).toBe(true);
    expect(ids()).toContain('sfx_boss_telegraph');
    expect(ids()).toContain('sfx_boss_weak_open');
    const hit = played.find((p) => p.id === 'sfx_boss_hit');
    expect(hit?.x).toBeCloseTo(w.boss.globalPosition.x, -2);
    expect(hit?.y).toBeCloseTo(w.boss.globalPosition.y, -2);
    // The gate slam comes from the gate: both coordinates.
    const slam = played.find((p) => p.id === ARENA_SOUNDS.gateSlam.id);
    expect(slam?.x).toBeTypeOf('number');
    expect(slam?.y).toBeTypeOf('number');
    step(1);
  });
});
