// The sound rows of OPTIONS (src/ui/ticket_press/settings.ts) against the saved settings:
// what a reload shows, bad saved data, SOUND applying at once and surviving a reload, a
// `?mute` start, and the boss defeat line's story blip 6 dB down.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio, type PlayOptions } from '../../src/core/audio';
import { Settings } from '../../src/core/settings';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import { installStory, onBossDefeat, onBossIntro, uninstallStory } from '../../src/story/present';
import { DEFEAT_BLIP_DB, StoryOverlay } from '../../src/ui/story/story_overlay';
import { OPTION_ROWS, optionOn, settingHint, settingItems, settingValue, stepLevel, toggleOption, type OptionRow } from '../../src/ui/ticket_press/settings';
import type { MenuItem } from '../../src/ui/common/menu';

const row = (key: OptionRow['key']): OptionRow => OPTION_ROWS.find((r) => r.key === key)!;
const item = (key: OptionRow['key']): MenuItem => settingItems().find((i) => (i.data as OptionRow | undefined)?.key === key)!;
const shown = (key: OptionRow['key']): string => settingValue(item(key));

let played: { id: string; opts?: PlayOptions }[] = [];

beforeEach(() => {
  Storage.use(memoryStore());
  Settings.reset();
  Audio.setMuted(false);
  played = [];
  vi.spyOn(Audio, 'play').mockImplementation((id: string, opts?: PlayOptions) => {
    played.push({ id, opts: opts ? { ...opts } : undefined });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Storage.use(memoryStore());
  Settings.reset();
  Audio.setMuted(false);
});

/** A reload: the saved file read into a fresh copy, then main.ts's boot step for mute. */
function reload(): void {
  Settings.reset();
  Audio.setMuted(false);
  Settings.load();
  if (Settings.data.muted) Audio.setMuted(true);
}

describe('OPTIONS sound rows and the saved settings', () => {
  it('the rows show the saved values after a reload', () => {
    Storage.store.setItem(SAVE_KEYS.settings, JSON.stringify({ muted: true, volMaster: 6, volMusic: 3, volSfx: 0 }));
    reload();
    expect(shown('muted')).toBe('OFF');
    expect(shown('volMaster')).toBe('6/10');
    expect(shown('volMusic')).toBe('3/10');
    expect(shown('volSfx')).toBe('0/10');
    expect(optionOn(row('volSfx'))).toBe(false);
    expect(settingHint(item('volMusic'))).toBe('SOUND IS OFF');
  });

  it('bad saved data shows the defaults', () => {
    for (const raw of ['{broken', '[]', JSON.stringify({ muted: 'no', volMaster: 'loud', volMusic: null, volSfx: 99 })]) {
      Storage.store.setItem(SAVE_KEYS.settings, raw);
      reload();
      expect(shown('muted'), raw).toBe('ON');
      expect(shown('volMaster'), raw).toBe('10/10');
      expect(shown('volMusic'), raw).toBe('10/10');
      expect(shown('volSfx'), raw).toBe('10/10');
    }
  });

  it('SOUND mutes at once, is saved, and is still off after a reload', () => {
    toggleOption(row('muted'));
    expect(Audio.isMuted()).toBe(true);
    expect(Storage.readJson(SAVE_KEYS.settings).muted).toBe(true);
    reload();
    expect(Audio.isMuted()).toBe(true);
    expect(shown('muted')).toBe('OFF');
    toggleOption(row('muted'));
    expect(Audio.isMuted()).toBe(false);
    reload();
    expect(Audio.isMuted()).toBe(false);
    expect(shown('muted')).toBe('ON');
  });

  it('volume steps are saved and come back after a reload', () => {
    stepLevel(row('volMusic'), -4);
    stepLevel(row('volSfx'), -1);
    item('volMaster').onStep?.(-2);
    reload();
    expect(Settings.data).toMatchObject({ volMaster: 8, volMusic: 6, volSfx: 9 });
    expect(shown('volMusic')).toBe('6/10');
  });

  it('mute is its own toggle: it leaves the volumes alone, and VOLUME at 0 is not mute', () => {
    stepLevel(row('volMaster'), -3);
    toggleOption(row('muted'));
    expect(Settings.data.volMaster).toBe(7);
    expect(Settings.volumes().master).toBeCloseTo(0.7); // linear; the engine applies v²
    toggleOption(row('muted'));
    stepLevel(row('volMaster'), -10);
    expect(Settings.data.volMaster).toBe(0);
    expect(Settings.data.muted).toBe(false);
    expect(Audio.isMuted()).toBe(false);
    expect(shown('muted')).toBe('ON');
  });

  it('a `?mute` start reads OFF, and one press turns sound on', () => {
    Audio.setMuted(true); // main.ts with Dev.args.mute; the saved setting is still on
    expect(Settings.data.muted).toBe(false);
    expect(shown('muted')).toBe('OFF');
    toggleOption(row('muted'));
    expect(Audio.isMuted()).toBe(false);
    expect(Settings.data.muted).toBe(false);
    expect(shown('muted')).toBe('ON');
  });
});

describe('story blips', () => {
  afterEach(() => uninstallStory());

  it('the overlay plays a blip at the gain it is given', () => {
    const overlay = new StoryOverlay();
    overlay.show([{ speaker: 'THE RUG PULL', text: 'Hm.' }], 2, DEFEAT_BLIP_DB);
    expect(played).toEqual([{ id: 'ui_blip_boss', opts: { rate: 1, gainDb: -6 } }]);
  });

  it('the boss defeat line blips 6 dB down; the intro blips as authored', () => {
    installStory();
    onBossIntro('boss:library_demon');
    onBossDefeat('boss:library_demon');
    const blips = played.filter((p) => p.id.startsWith('ui_blip_'));
    expect(blips).toHaveLength(2);
    expect(blips[0]!.opts?.gainDb).toBeUndefined();
    expect(blips[1]!.opts?.gainDb).toBe(DEFEAT_BLIP_DB);
    expect(DEFEAT_BLIP_DB).toBe(-6);
  });
});
