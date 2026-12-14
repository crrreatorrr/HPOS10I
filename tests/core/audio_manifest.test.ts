// The sound manifest against the files and the code (docs/audio/SOUND_ARCHITECTURE.md §2.2–§2.3,
// §4; AUDIO_SPEC §7–§8). Reads the full audio/sound_manifest.json (Vitest has no slim plugin).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_NAMES, SFX_NAMES } from '../../src/core/audio';
import { MusicDirector } from '../../src/core/music_director';
import { SOUND_BUSES, SOUND_GROUPS, isTrack, legacyMap, normalizeManifest, stemsFor, type SoundEntry } from '../../src/core/audio_manifest';

const RAW = JSON.parse(readFileSync('audio/sound_manifest.json', 'utf8')) as { version: number; sounds: SoundEntry[] };
const M = normalizeManifest(RAW);
const ids = new Set(M.sounds.map((s) => s.id));
const legacy = legacyMap(M);
const LEGACY_NAMES: readonly string[] = [...SFX_NAMES, ...MUSIC_NAMES];

/** Ids built at runtime (template strings) that the literal scan cannot see: checked by hand. */
const IGNORE: readonly string[] = [];

const PREFIX_BUS: Record<string, readonly string[]> = {
  sfx_: ['sfx', 'ambience'],
  ui_: ['ui'],
  stg_: ['music'],
  mus_: ['music'],
  amb_: ['ambience'],
};

const shipped = (stem: string, ext: 'ogg' | 'm4a') => existsSync(`audio/${stem}.${ext}`);

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('sound manifest: schema', () => {
  it('loads every entry (nothing dropped by the loader)', () => {
    expect(RAW.version).toBe(1);
    expect(M.sounds.length).toBe(RAW.sounds.length);
    expect(M.sounds.length).toBeGreaterThan(37);
  });

  it('ids are unique, snake case, with a bus prefix that matches the bus', () => {
    expect(ids.size).toBe(M.sounds.length);
    const bad = M.sounds.filter((s) => {
      if (!/^[a-z][a-z0-9_]*$/.test(s.id)) return true;
      const prefix = Object.keys(PREFIX_BUS).find((p) => s.id.startsWith(p));
      return !prefix || !PREFIX_BUS[prefix]!.includes(s.bus);
    });
    expect(bad.map((s) => `${s.id} (${s.bus})`)).toEqual([]);
  });

  it('bus, group and scope come from the allowed sets', () => {
    const scope = /^(boot|gesture|music|zone:[a-z0-9_]+|level:\*|level:[a-z0-9_]+(\/act\d+)?|boss:\*|boss:[a-z0-9_]+)$/;
    const bad = M.sounds.filter((s) => !SOUND_BUSES.includes(s.bus) || !SOUND_GROUPS.includes(s.group) || !scope.test(s.scope));
    expect(bad.map((s) => `${s.id}: ${s.bus}/${s.group}/${s.scope}`)).toEqual([]);
  });

  it('stingers are on the music bus; music tracks are not stingers', () => {
    const bad = M.sounds.filter((s) => (s.id.startsWith('stg_') && (s.bus !== 'music' || s.group !== 'stinger')) || (s.id.startsWith('mus_') && !isTrack(s)));
    expect(bad.map((s) => s.id)).toEqual([]);
  });

  it('variants match the _NN stems', () => {
    const bad = M.sounds.filter((s) => {
      const stems = stemsFor(s);
      if (stems.length !== s.variants) return true;
      if (s.variants > 1) return stems.some((st, i) => !st.endsWith(`_${String(i + 1).padStart(2, '0')}`));
      return false;
    });
    expect(bad.map((s) => `${s.id}: variants ${s.variants}, stems ${stemsFor(s).join(' ')}`)).toEqual([]);
  });

  it('every file is under audio/{sfx,music,ambience} and every stem lists both formats', () => {
    const bad: string[] = [];
    for (const s of M.sounds) {
      for (const f of s.files) if (!/^audio\/(sfx|music|ambience)\/[a-z0-9_]+\.(ogg|m4a)$/.test(f)) bad.push(f);
      for (const st of stemsFor(s)) {
        if (!s.files.includes(`audio/${st}.ogg`) || !s.files.includes(`audio/${st}.m4a`)) bad.push(`${s.id}: ${st} twin`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('loops have a loop length (loopSeconds, or bpm and bars for music)', () => {
    const bad = M.sounds.filter((s) => s.loop && !(s.loopSeconds && s.loopSeconds > 0) && !(isTrack(s) && s.bpm && s.bars));
    expect(bad.map((s) => s.id)).toEqual([]);
  });

  it('boss tracks have bpm, bars and beatsPerBar', () => {
    const bad = M.sounds.filter((s) => isTrack(s) && s.loop && s.scope.startsWith('boss:') && !(s.bpm && s.bars && s.beatsPerBar));
    expect(bad.map((s) => s.id)).toEqual([]);
  });

  it('each of the 37 legacy names maps to exactly one entry', () => {
    for (const name of LEGACY_NAMES) {
      const owners = M.sounds.filter((s) => s.legacy === name);
      expect(owners.map((s) => s.id), name).toHaveLength(1);
    }
    const unknown = M.sounds.filter((s) => s.legacy && !LEGACY_NAMES.includes(s.legacy));
    expect(unknown.map((s) => `${s.id}: ${s.legacy}`)).toEqual([]);
    expect(legacy.size).toBe(37);
  });

  it('the director and the per-boss themes find their ids', () => {
    // Every id the director can play exists (empty slots are silent by design).
    const director = new MusicDirector();
    expect(director.allSoundIds().filter((id) => !ids.has(id))).toEqual([]);
    for (const slot of ['intro', 'riser', 'defeated', 'heartbeat'] as const) expect(director.ids[slot].length, slot).toBeGreaterThan(0);
    for (const b of ['rug_pull', 'library_demon', 'broccoli_head', 'the_executive']) {
      expect(ids.has(`mus_boss_${b}_p1`), b).toBe(true);
      expect(ids.has(`mus_boss_${b}_p2`), b).toBe(true);
    }
    expect(ids.has('mus_boss')).toBe(true);
    expect(ids.has('mus_boss_p2')).toBe(true);
  });
});

describe('sound manifest: scopes', () => {
  const earlyEntries = M.sounds.filter((s) => s.scope === 'boot' || s.scope === 'gesture');

  it('boot has at most 3 stems', () => {
    const boot = M.sounds.filter((s) => s.scope === 'boot');
    expect(boot.flatMap((s) => stemsFor(s)).length).toBeLessThanOrEqual(3);
  });

  it('the gesture scope fetches at least 28 files per format (legacy files standing in)', () => {
    for (const ext of ['ogg', 'm4a'] as const) {
      let n = 0;
      for (const s of earlyEntries) {
        if (isTrack(s)) continue; // tracks load on request (src/core/audio.ts)
        const own = stemsFor(s).filter((st) => shipped(st, ext)).length;
        if (own > 0) n += own;
        else if (s.legacy && shipped(`${(MUSIC_NAMES as readonly string[]).includes(s.legacy) ? 'music' : 'sfx'}/${s.legacy}`, ext)) n += 1;
      }
      expect(n, ext).toBeGreaterThanOrEqual(28);
    }
  });

  it('no music, ambience or boss sound sits in boot or gesture', () => {
    const bad = earlyEntries.filter((s) => s.id.startsWith('mus_') || s.id.startsWith('amb_') || s.bus === 'ambience' || s.group === 'boss');
    expect(bad.map((s) => `${s.id} (${s.scope})`)).toEqual([]);
  });

  it('every per-boss track has its boss scope', () => {
    const bad = M.sounds.filter((s) => {
      const m = /^mus_boss_([a-z0-9_]+)_p[12]$/.exec(s.id);
      return m && s.scope !== `boss:${m[1]}`;
    });
    expect(bad.map((s) => `${s.id} (${s.scope})`)).toEqual([]);
  });
});

describe('sound manifest: files', () => {
  it('every file of a generated entry exists', () => {
    const missing = M.sounds.filter((s) => !s.pending).flatMap((s) => s.files.filter((f) => !existsSync(f)));
    expect(missing).toEqual([]);
  });

  it('pending marks exactly the entries whose files are not all there yet', () => {
    const wrong = M.sounds.filter((s) => !!s.pending !== !s.files.every((f) => existsSync(f)));
    expect(wrong.map((s) => s.id)).toEqual([]);
  });

  it('a stand-in is an old SFX name that ships, on an entry with no legacy name', () => {
    const bad = M.sounds.filter(
      (s) => s.standIn && (s.legacy || !(SFX_NAMES as readonly string[]).includes(s.standIn) || !shipped(`sfx/${s.standIn}`, 'ogg')),
    );
    expect(bad.map((s) => s.id)).toEqual([]);
  });
});

describe('sound manifest: code coverage', () => {
  const known = (id: string) => ids.has(id) || legacy.has(id) || LEGACY_NAMES.includes(id) || IGNORE.includes(id);

  it('every literal sound id in src is a manifest id or a legacy name', () => {
    const patterns = [
      /Audio\.(?:play|playSfx|playMusic)\(\s*'([a-z0-9_]+)'/g,
      /Audio\.loop\(\s*[^,()]+,\s*'([a-z0-9_]+)'/g,
      /ambience\.(?:setBed|emitter|sweeteners)\([^)]*?'((?:sfx|amb|ui|stg|mus)_[a-z0-9_]+)'/g,
    ];
    const bad: string[] = [];
    for (const file of srcFiles('src')) {
      const text = readFileSync(file, 'utf8');
      for (const re of patterns) {
        for (const m of text.matchAll(re)) if (!known(m[1]!)) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('every id in the boss and level audio tables is in the manifest', async () => {
    const tables: unknown[] = [];
    for (const path of ['../../src/bosses/boss_audio', '../../src/levels/common/level_audio']) {
      if (!existsSync(`${path.replace('../../', '')}.ts`)) continue;
      const mod = (await import(/* @vite-ignore */ path)) as Record<string, unknown>;
      tables.push(...Object.values(mod).filter((v) => v && typeof v === 'object'));
    }
    const found: string[] = [];
    const walk = (v: unknown, depth: number) => {
      if (depth > 6) return;
      if (typeof v === 'string') {
        if (/^(sfx|ui|stg|mus|amb)_[a-z0-9_]+$/.test(v)) found.push(v);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
      else if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach((x) => walk(x, depth + 1));
    };
    tables.forEach((t) => walk(t, 0));
    expect(found.filter((id) => !known(id))).toEqual([]);
  }, 30_000); // imports the boss and level module graphs: slow on a loaded machine
});
