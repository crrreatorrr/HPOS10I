// The sound bank: audio/sound_manifest.json (docs/audio/SOUND_ARCHITECTURE.md §2.2), typed and
// indexed. Ids, their legacy names, the files of every variant, and the loading scopes.
//
// The manifest is a bundled import (no request). It comes in through import.meta.glob so a
// checkout without the file still builds and runs: every legacy name then resolves to its old
// file. The build strips the authoring fields (`source`, `triggers`; vite.config.ts,
// hpos-slim-sound-manifest); Vitest reads the full file.

export type SoundBus = 'sfx' | 'ui' | 'music' | 'ambience';
/** The architecture's groups, plus `music` and `ambience`, which the sound map uses for tracks and beds. */
export type SoundGroup =
  | 'player' | 'enemy' | 'boss' | 'world' | 'ui' | 'stinger' | 'jingle' | 'track' | 'bed' | 'emitter' | 'sweetener' | 'music' | 'ambience';
export type SoundStatus = 'new' | 'existing' | 'synth';

export const SOUND_BUSES: readonly SoundBus[] = ['sfx', 'ui', 'music', 'ambience'];
export const SOUND_GROUPS: readonly SoundGroup[] = ['player', 'enemy', 'boss', 'world', 'ui', 'stinger', 'jingle', 'track', 'bed', 'emitter', 'sweetener', 'music', 'ambience'];

export type SoundDuck = 'impact' | 'voice' | { db: number; holdMs?: number; ms?: number };

export interface SoundEntry {
  id: string;
  bus: SoundBus;
  group: SoundGroup;
  /** Every file of every variant in both formats, e.g. audio/sfx/sfx_player_jump_01.ogg. */
  files: string[];
  variants: number;
  loop: boolean;
  /** 0–100: boss 90, player 70, enemy 50, world 40, ui 30. */
  priority?: number;
  maxInstances?: number;
  gainDb?: number;
  pitchJitter?: number;
  gainJitterDb?: number;
  /** boot | gesture | music | zone:<id> | level:<zone>/<act> | level:<zone> | level:* | boss:<id> | boss:* */
  scope: string;
  triggers?: unknown;
  status?: SoundStatus;
  source?: unknown;
  /** One of the 37 old names (SFX_NAMES / MUSIC_NAMES), or null. */
  legacy?: string | null;
  bpm?: number;
  bars?: number;
  beatsPerBar?: number;
  /** Musical or seam length: sets loopEnd (AAC twins carry encoder padding). */
  loopSeconds?: number;
  /**
   * Playing this sound ducks the music (AUDIO_SPEC §9): "impact" (DUCK.impact), "voice" (−6 dB for
   * its length), or { db, holdMs } (holdMs absent: held for the sound's length). `ms` is the old
   * name of holdMs and still read.
   */
  duck?: SoundDuck | null;
  /** The same sound again sooner than this (ms) is dropped (default VOICES.minGapMs). */
  minGapMs?: number;
  /** Authored length (s), informational. */
  lengthSec?: number;
  /** A kept placeholder file (the user decides on replacements). */
  placeholder?: boolean;
  /** Id to play instead when this one has no file or fails (boss p1/p2 → the shared pair). */
  fallback?: string | null;
  /** One of the old SFX names whose file plays while this entry has no file of its own. */
  standIn?: string | null;
  /** Not generated yet: its files are listed but do not ship (it plays its standIn or nothing). */
  pending?: boolean;
}

/** A music track or jingle (not a stinger): loads on request or with its stage, never at boot/gesture. */
export function isTrack(e: Pick<SoundEntry, 'bus' | 'group'>): boolean {
  return e.bus === 'music' && e.group !== 'stinger';
}

export interface SoundManifest {
  version: number;
  sounds: SoundEntry[];
}

/** Where a stem lives: `sfx/sfx_player_jump_01`, `music/z1`, `ambience/amb_z1_hills`. */
export type StemKey = string;

const MANIFEST_MODULES = import.meta.glob('/audio/sound_manifest.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** The manifest as bundled (empty when the file is absent or malformed). */
export function bundledManifest(): SoundManifest {
  const raw = Object.values(MANIFEST_MODULES)[0] as Partial<SoundManifest> | undefined;
  return normalizeManifest(raw);
}

/** Drops entries a loader cannot use (missing id or files), never throws. */
export function normalizeManifest(raw: unknown): SoundManifest {
  const m = raw as Partial<SoundManifest> | null | undefined;
  const sounds = Array.isArray(m?.sounds) ? m!.sounds : [];
  const ok = sounds.filter(
    (s): s is SoundEntry => !!s && typeof s.id === 'string' && s.id !== '' && Array.isArray(s.files) && typeof s.bus === 'string',
  );
  return { version: typeof m?.version === 'number' ? m.version : 1, sounds: ok };
}

/** `audio/sfx/sfx_player_jump_01.ogg` → `sfx/sfx_player_jump_01`. */
export function stemOfFile(file: string): StemKey | null {
  const m = /(?:^|\/)audio\/(sfx|music|ambience)\/([^/]+)\.(ogg|m4a)$/.exec(file);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The distinct stems of an entry's files, in order (variant _01, _02, …). */
export function stemsFor(entry: Pick<SoundEntry, 'files'>): StemKey[] {
  const out: StemKey[] = [];
  for (const f of entry.files) {
    const s = stemOfFile(f);
    if (s && !out.includes(s)) out.push(s);
  }
  return out.sort();
}

/** Legacy name → manifest id (from each entry's `legacy`). */
export function legacyMap(manifest: SoundManifest): Map<string, string> {
  const map = new Map<string, string>();
  for (const s of manifest.sounds) if (s.legacy) map.set(s.legacy, s.id);
  return map;
}

/** Scope ids active for a stage (§2.3). An act: its zone, its level and level:*; an arena: boss scopes and level:*. */
export function stageScopes(zoneId: string, sceneId: string, bossId: string | null): string[] {
  const out = [`zone:${zoneId}`];
  // Arenas keep level:* too: bosses borrow world sounds scoped there (slams, doors, dives,
  // telegraph stand-ins, crumbles) and mus_act_clear (level:*) plays after the boss.
  if (bossId) out.push('boss:*', `boss:${bossId}`, 'level:*');
  else out.push(`level:${zoneId}`, sceneId, 'level:*');
  return out;
}

/** True for scopes loaded and unloaded with the stage (not boot, gesture or music). */
export function isStageScope(scope: string): boolean {
  return scope.startsWith('zone:') || scope.startsWith('level:') || scope.startsWith('boss:');
}

/** Entries whose scope is one of `scopes`, in manifest order. */
export function entriesInScope(manifest: SoundManifest, scopes: string | readonly string[]): SoundEntry[] {
  const want = typeof scopes === 'string' ? [scopes] : scopes;
  return manifest.sounds.filter((s) => want.includes(s.scope));
}

/** The boss id of a boss scene id: `boss:rug_pull` → `rug_pull`. */
export function bossIdOfScene(sceneId: string): string | null {
  return sceneId.startsWith('boss:') ? sceneId.slice(5) : null;
}
