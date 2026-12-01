import { Audio } from '../../core/audio';
import { Settings, type SettingsData } from '../../core/settings';
import { RelicLoadout } from '../../hub/relic_loadout';
import { Rect2 } from '../../runtime/vec2';
import { fullScreenItem } from '../common/standard_items';
import type { MenuItem } from '../common/menu';
import { FullScreen } from '../fullscreen';

export interface OptionRow {
  key: keyof SettingsData;
  label: string;
  /** Shown as OFF IN RANKED while the session is ranked. */
  rankedOff: boolean;
  /** Sound is stored as `muted`: the row shows the opposite. */
  inverted?: boolean;
  /** One line under the list while the row is focused. */
  help: string;
}

export const OPTION_ROWS: readonly OptionRow[] = [
  { key: 'muted', label: 'SOUND', rankedOff: false, inverted: true, help: 'MUSIC AND SOUND EFFECTS' },
  { key: 'screenShake', label: 'SCREEN SHAKE', rankedOff: false, help: 'SHAKE AND HIT-STOP ON BIG IMPACTS' },
  { key: 'comfortMotion', label: 'COMFORT MOTION', rankedOff: false, help: 'SLOWER PLAY AND GENTLER CAMERA MOTION' },
  { key: 'speedEffects', label: 'SPEED EFFECTS', rankedOff: false, help: 'SPEED LINES AND THE AFTERIMAGE TRAIL' },
  { key: 'extraMoves', label: 'EXTRA MOVES', rankedOff: true, help: 'DROP DASH, CHARGE RUN, SHIELD BOUNCE, JUMP ASSIST' },
  { key: 'itemBoxes', label: 'ITEM BOXES', rankedOff: true, help: 'SHIELDS, SPEED SHOES AND INVINCIBILITY' },
];

/** Whether an option row reads ON. */
export function optionOn(row: OptionRow): boolean {
  if (row.key === 'screenShake') return Settings.screenShakeEnabled;
  if (row.key === 'speedEffects') return Settings.speedEffectsEnabled;
  const v = Settings.data[row.key];
  return row.inverted ? !v : v;
}

/** Flips an option and applies it (sound goes to Audio at once). */
export function toggleOption(row: OptionRow): void {
  if (Settings.data.comfortMotion && (row.key === 'screenShake' || row.key === 'speedEffects')) return;
  const next = !Settings.data[row.key];
  Settings.set(row.key, next);
  if (row.key === 'muted') Audio.setMuted(next);
}


export function settingItems(): MenuItem[] {
  const items: MenuItem[] = OPTION_ROWS.map((row) => ({
    label: row.label, data: row, rect: new Rect2(),
    onSelect: () => toggleOption(row),
    onStep: () => { toggleOption(row); return true; },
  }));
  const full = fullScreenItem();
  if (full) {
    full.onStep = () => { FullScreen.toggle(); return true; };
    items.push(full);
  }
  return items;
}

export function settingValue(item: MenuItem): string {
  if (item.data === 'fullscreen') return FullScreen.isOn() ? 'ON' : 'OFF';
  const row = item.data as OptionRow | undefined;
  if (!row?.key) return '';
  if (row.rankedOff && RelicLoadout.resolve().ranked) return 'OFF IN RANKED';
  if ((row.key === 'screenShake' || row.key === 'speedEffects') && Settings.data.comfortMotion) return 'OFF / COMFORT';
  return optionOn(row) ? 'ON' : 'OFF';
}

export function settingHint(item: MenuItem | null): string {
  if (FullScreen.notice()) return FullScreen.notice();
  if (item?.data === 'fullscreen') return 'THE WHOLE SCREEN FOR THE GAME';
  const row = item?.data as OptionRow | undefined;
  if (!row?.key) return '';
  if ((row.key === 'screenShake' || row.key === 'speedEffects') && Settings.data.comfortMotion) return 'TURN OFF COMFORT MOTION TO USE THIS EFFECT';
  if (row.key === 'comfortMotion' && RelicLoadout.resolve().ranked) return 'RANKED REDUCES CAMERA MOTION AT FULL SPEED';
  return row.help;
}
