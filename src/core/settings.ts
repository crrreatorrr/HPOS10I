// Player options, saved on this browser (not progress, not hub data).

import { SAVE_KEYS, Storage } from '../hub/storage';
import { Signal } from '../runtime/signal';

/** The on/off options (the menu's toggle rows). */
export interface SettingsData {
  /** Drop dash, charge run, shield bounce and the jump assist (never in Ranked). */
  extraMoves: boolean;
  /** Item boxes in levels (never in Ranked). */
  itemBoxes: boolean;
  /** Slower casual play and reduced camera motion and effects. */
  comfortMotion: boolean;
  /** Screen shake and hit-stop. */
  screenShake: boolean;
  /** Speed lines and the afterimage trail. */
  speedEffects: boolean;
  muted: boolean;
}

/** Volume levels, integer steps 0–10 (10 = full). Ambience and UI follow volSfx. */
export interface VolumeSettings {
  volMaster: number;
  volMusic: number;
  volSfx: number;
}

export type VolumeKey = keyof VolumeSettings;
export const VOLUME_KEYS: readonly VolumeKey[] = ['volMaster', 'volMusic', 'volSfx'];
export const VOLUME_STEPS = 10;

/** Everything saved: the toggles and the volume levels. */
export type SettingsValues = SettingsData & VolumeSettings;

const DEFAULTS: SettingsValues = {
  extraMoves: true,
  itemBoxes: true,
  comfortMotion: true,
  screenShake: true,
  speedEffects: true,
  muted: false,
  volMaster: VOLUME_STEPS,
  volMusic: VOLUME_STEPS,
  volSfx: VOLUME_STEPS,
};

/** A volume step: finite, rounded and clamped to 0–10. */
export function clampVolumeStep(v: number): number {
  return Math.max(0, Math.min(VOLUME_STEPS, Math.round(v)));
}

class SettingsStore {
  data: SettingsValues = { ...DEFAULTS };
  readonly changed = new Signal();

  get screenShakeEnabled(): boolean {
    return this.data.screenShake && !this.data.comfortMotion;
  }

  get speedEffectsEnabled(): boolean {
    return this.data.speedEffects && !this.data.comfortMotion;
  }

  /** Keeps each saved value whose type matches the default; numbers must be finite (then rounded, 0–10). */
  load(): void {
    const raw = Storage.readJson(SAVE_KEYS.settings) as Record<string, unknown>;
    const next: Record<string, boolean | number> = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS) as (keyof SettingsValues)[]) {
      const v = raw[key];
      const def = DEFAULTS[key];
      if (typeof def === 'boolean' && typeof v === 'boolean') next[key] = v;
      else if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) next[key] = clampVolumeStep(v);
    }
    this.data = next as unknown as SettingsValues;
  }

  set<K extends keyof SettingsValues>(key: K, value: SettingsValues[K]): void {
    this.data = { ...this.data, [key]: value };
    Storage.writeJson(SAVE_KEYS.settings, this.data);
    this.changed.emit();
  }

  /** The user volumes as linear 0–1 levels for Audio.setVolumes (gain there is v²). */
  volumes(): { master: number; music: number; sfx: number } {
    return {
      master: this.data.volMaster / VOLUME_STEPS,
      music: this.data.volMusic / VOLUME_STEPS,
      sfx: this.data.volSfx / VOLUME_STEPS,
    };
  }

  reset(): void {
    this.data = { ...DEFAULTS };
  }
}

export const Settings = new SettingsStore();
