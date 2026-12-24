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
  /** The translucent ghost of the best run on this device or of a chosen rival (src/ghost). Off, no run goes to the hub for others to race either. */
  ghost: boolean;
  muted: boolean;
}

/** How much decoration is drawn (src/ui/graphics.ts): by the device, all of it, or less. */
export type GraphicsMode = 'auto' | 'full' | 'light';
export const GRAPHICS_MODES: readonly GraphicsMode[] = ['auto', 'full', 'light'];

/** Volume levels, integer steps 0–10 (10 = full). Ambience and UI follow volSfx. */
export interface VolumeSettings {
  volMaster: number;
  volMusic: number;
  volSfx: number;
}

export type VolumeKey = keyof VolumeSettings;
export const VOLUME_KEYS: readonly VolumeKey[] = ['volMaster', 'volMusic', 'volSfx'];
export const VOLUME_STEPS = 10;

/** Everything saved: the toggles, the graphics mode and the volume levels. */
export type SettingsValues = SettingsData & VolumeSettings & { graphics: GraphicsMode };

const DEFAULTS: SettingsValues = {
  extraMoves: true,
  itemBoxes: true,
  comfortMotion: true,
  screenShake: true,
  speedEffects: true,
  ghost: true,
  graphics: 'auto',
  muted: false,
  volMaster: VOLUME_STEPS,
  volMusic: VOLUME_STEPS,
  volSfx: VOLUME_STEPS,
};

/** A volume step: rounded and clamped to 0–10. NaN (not a number at all) is full volume, the default. */
export function clampVolumeStep(v: number): number {
  if (Number.isNaN(v)) return VOLUME_STEPS;
  return Math.max(0, Math.min(VOLUME_STEPS, Math.round(v)));
}

function isVolumeKey(key: string): key is VolumeKey {
  return (VOLUME_KEYS as readonly string[]).includes(key);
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
    const next: Record<string, boolean | number | string> = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS) as (keyof SettingsValues)[]) {
      const v = raw[key];
      const def = DEFAULTS[key];
      if (typeof def === 'boolean' && typeof v === 'boolean') next[key] = v;
      else if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) next[key] = clampVolumeStep(v);
      else if (key === 'graphics' && (GRAPHICS_MODES as readonly unknown[]).includes(v)) next[key] = v as GraphicsMode;
    }
    this.data = next as unknown as SettingsValues;
  }

  /** Sets and saves one value (a volume step is clamped first, so a bad step is never saved). */
  set<K extends keyof SettingsValues>(key: K, value: SettingsValues[K]): void {
    const v = isVolumeKey(key) ? clampVolumeStep(value as number) : value;
    this.data = { ...this.data, [key]: v };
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
