// The settings every menu shows: one row per option (what it is called, what it
// is set to, one line of help) and what choosing or stepping it does.

import { Audio } from '../../core/audio';
import { clampVolumeStep, GRAPHICS_MODES, Settings, VOLUME_STEPS, type GraphicsMode, type SettingsData, type SettingsValues, type VolumeKey } from '../../core/settings';
import { GhostRaces } from '../../ghost/races';
import { HubClient } from '../../hub/hub_client';
import { RelicLoadout } from '../../hub/relic_loadout';
import { Rect2 } from '../../runtime/vec2';
import { fullScreenItem } from '../common/standard_items';
import type { MenuItem } from '../common/menu';
import { FullScreen } from '../fullscreen';
import { Graphics } from '../graphics';

export interface OptionRow {
  key: keyof SettingsValues;
  label: string;
  /** 'toggle' (default): ON/OFF. 'level': a volume step 0–10, shown as `8/10`. 'choice': the graphics mode. */
  kind?: 'toggle' | 'level' | 'choice';
  /** Shown as OFF IN RANKED while the session is ranked. */
  rankedOff: boolean;
  /** Sound is stored as `muted`: the row shows the opposite. */
  inverted?: boolean;
  /** One line under the list while the row is focused. */
  help: string;
}

export const OPTION_ROWS: readonly OptionRow[] = [
  { key: 'muted', label: 'SOUND', rankedOff: false, inverted: true, help: 'MUSIC AND SOUND EFFECTS' },
  { key: 'volMaster', label: 'VOLUME', kind: 'level', rankedOff: false, help: 'ALL SOUND' },
  { key: 'volMusic', label: 'MUSIC', kind: 'level', rankedOff: false, help: 'MUSIC ONLY' },
  { key: 'volSfx', label: 'EFFECTS', kind: 'level', rankedOff: false, help: 'EFFECTS, MENUS AND AMBIENCE' },
  { key: 'screenShake', label: 'SCREEN SHAKE', rankedOff: false, help: 'SHAKE AND HIT-STOP ON BIG IMPACTS' },
  { key: 'comfortMotion', label: 'COMFORT MOTION', rankedOff: false, help: 'SLOWER PLAY AND GENTLER CAMERA MOTION' },
  { key: 'speedEffects', label: 'SPEED EFFECTS', rankedOff: false, help: 'SPEED LINES AND THE AFTERIMAGE TRAIL' },
  { key: 'graphics', label: 'GRAPHICS', kind: 'choice', rankedOff: false, help: 'LIGHT DRAWS LESS, FOR SLOWER PHONES' },
  { key: 'ghost', label: 'GHOST', rankedOff: false, help: 'RACE YOUR BEST RUN ON THIS DEVICE' },
  { key: 'extraMoves', label: 'EXTRA MOVES', rankedOff: true, help: 'DROP DASH, CHARGE RUN, SHIELD BOUNCE, JUMP ASSIST' },
  { key: 'itemBoxes', label: 'ITEM BOXES', rankedOff: true, help: 'SHIELDS, SPEED SHOES AND INVINCIBILITY' },
];

/** The help line for each GRAPHICS mode. */
export const GRAPHICS_HELP: Record<GraphicsMode, string> = {
  auto: 'PICKS WHAT RUNS WELL ON THIS DEVICE',
  full: 'EVERY EFFECT AND ALL OF THE SCENERY',
  light: 'LESS SCENERY AND FEWER EFFECTS, FOR SLOWER PHONES',
};

function isLevel(row: OptionRow): boolean {
  return row.kind === 'level';
}

/** Whether a menu item is a volume row: in touch mode it gets a minus and a plus (press.ts). */
export function isLevelItem(item: MenuItem): boolean {
  return OPTION_ROWS.some((row) => row === item.data && isLevel(row));
}

/** A level row's step, 0–10. */
export function levelOf(row: OptionRow): number {
  return isLevel(row) ? Settings.data[row.key as VolumeKey] : 0;
}

/** Sound is off: saved as off, or muted for this visit (the `?mute` start). */
function soundOff(): boolean {
  return Settings.data.muted || Audio.isMuted();
}

/** Whether an option row reads ON (a level row: above 0). */
export function optionOn(row: OptionRow): boolean {
  if (isLevel(row)) return levelOf(row) > 0;
  if (row.kind === 'choice') return true;
  if (row.key === 'muted') return !soundOff();
  if (row.key === 'screenShake') return Settings.screenShakeEnabled;
  if (row.key === 'speedEffects') return Settings.speedEffectsEnabled;
  const v = Settings.data[row.key as keyof SettingsData];
  return row.inverted ? !v : v;
}

/** Moves GRAPHICS to the next mode (AUTO, FULL, LIGHT and round again), or back with a negative step. */
export function stepGraphics(step: number): void {
  const n = GRAPHICS_MODES.length;
  const at = GRAPHICS_MODES.indexOf(Settings.data.graphics);
  Settings.set('graphics', GRAPHICS_MODES[(at + Math.sign(step) + n) % n]!);
}

/** Flips an option and applies it (sound goes to Audio at once). Level and choice rows are left alone. */
export function toggleOption(row: OptionRow): void {
  if (isLevel(row) || row.kind === 'choice') return;
  if (Settings.data.comfortMotion && (row.key === 'screenShake' || row.key === 'speedEffects')) {
    Audio.play('ui_error');
    return;
  }
  const key = row.key as keyof SettingsData;
  // SOUND flips what the row shows, so a `?mute` start turns sound on with one press.
  const next = key === 'muted' ? !soundOff() : !Settings.data[key];
  Settings.set(key, next);
  // Mute applies at once (and main.ts applies the saved value at boot).
  if (key === 'muted') Audio.setMuted(next);
  Audio.play('ui_settings_toggle');
}

/**
 * Moves a level row by `step` (clamped to 0–10), or with `wrap` from 10 back to 0,
 * and applies the volumes at once.
 */
export function stepLevel(row: OptionRow, step: number, wrap = false): void {
  if (!isLevel(row)) return;
  const raw = levelOf(row) + step;
  const next = wrap && raw > VOLUME_STEPS ? 0 : clampVolumeStep(raw);
  Settings.set(row.key as VolumeKey, next);
  Audio.setVolumes(Settings.volumes());
}

export function settingItems(): MenuItem[] {
  const items: MenuItem[] = OPTION_ROWS.map((row): MenuItem => {
    if (isLevel(row)) {
      // The menu's own ui_menu_move / ui_menu_select then plays at the new level (a preview).
      return {
        label: row.label, data: row, rect: new Rect2(),
        onSelect: () => stepLevel(row, 1, true),
        onStep: (step) => { stepLevel(row, step); return true; },
      };
    }
    if (row.kind === 'choice') {
      return {
        label: row.label, data: row, rect: new Rect2(),
        onSelect: () => stepGraphics(1),
        onStep: (step) => { stepGraphics(step); return true; },
      };
    }
    // A toggle plays ui_settings_toggle (or ui_error when blocked) itself.
    return {
      label: row.label, data: row, rect: new Rect2(), sound: null, stepSound: null,
      onSelect: () => toggleOption(row),
      onStep: () => { toggleOption(row); return true; },
    };
  });
  const full = fullScreenItem();
  if (full) {
    full.onStep = () => { FullScreen.toggle(); return true; };
    items.push(full);
  }
  return items;
}

export function settingValue(item: MenuItem): string {
  if (item.value) return item.value();
  if (item.data === 'fullscreen') return FullScreen.isOn() ? 'ON' : 'OFF';
  const row = item.data as OptionRow | undefined;
  if (!row?.key) return '';
  if (isLevel(row)) return `${levelOf(row)}/${VOLUME_STEPS}`;
  if (row.kind === 'choice') return Graphics.label();
  if (row.rankedOff && RelicLoadout.resolve().ranked) return 'OFF IN RANKED';
  if ((row.key === 'screenShake' || row.key === 'speedEffects') && Settings.data.comfortMotion) return 'OFF / COMFORT';
  if (row.key === 'speedEffects' && Graphics.light) return 'OFF / LIGHT';
  return optionOn(row) ? 'ON' : 'OFF';
}

/** GHOST while the hub has ghost races: the switch also stops the sending of the player's runs (src/ghost/races.ts). */
export const GHOST_SHARED_HELP = 'RACE YOUR BEST RUN ON THIS DEVICE, AND LET OTHERS RACE YOUR RUNS OF ZONE 1 ACT 1.';

export function settingHint(item: MenuItem | null): string {
  if (FullScreen.notice()) return FullScreen.notice();
  if (item?.data === 'fullscreen') return 'THE WHOLE SCREEN FOR THE GAME';
  const row = item?.data as OptionRow | undefined;
  if (!row?.key) return '';
  if (isLevel(row) && soundOff()) return 'SOUND IS OFF';
  if ((row.key === 'screenShake' || row.key === 'speedEffects') && Settings.data.comfortMotion) return 'TURN OFF COMFORT MOTION TO USE THIS EFFECT';
  if (row.key === 'speedEffects' && Graphics.light) return 'LIGHT GRAPHICS LEAVE THIS EFFECT OUT';
  if (row.key === 'comfortMotion' && RelicLoadout.resolve().ranked) return 'RANKED REDUCES CAMERA MOTION AT FULL SPEED';
  if (row.key === 'graphics') return GRAPHICS_HELP[Settings.data.graphics];
  if (row.key === 'ghost' && GhostRaces.available && !HubClient.playsAsGuest) return GHOST_SHARED_HELP;
  return row.help;
}
