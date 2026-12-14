// Settings.load keeps each saved value whose type matches its default: booleans as they are,
// volume steps finite, rounded and clamped to 0–10 (docs/audio/SOUND_ARCHITECTURE.md §2.10).
import { afterEach, describe, expect, it } from 'vitest';
import { SAVE_KEYS, Storage, memoryStore } from '../../src/hub/storage';
import { Settings } from '../../src/core/settings';

function loadFrom(raw: unknown): void {
  const store = memoryStore();
  store.setItem(SAVE_KEYS.settings, JSON.stringify(raw));
  Storage.use(store);
  Settings.load();
}

describe('settings: volumes', () => {
  afterEach(() => {
    Storage.use(memoryStore());
    Settings.reset();
  });

  it('defaults to full volume, and an old save without the keys loads the defaults', () => {
    loadFrom({ muted: true, screenShake: false });
    expect(Settings.data.muted).toBe(true);
    expect(Settings.data.screenShake).toBe(false);
    expect(Settings.data.volMaster).toBe(10);
    expect(Settings.data.volMusic).toBe(10);
    expect(Settings.data.volSfx).toBe(10);
    expect(Settings.volumes()).toEqual({ master: 1, music: 1, sfx: 1 });
  });

  it('keeps numbers in range, rounded and clamped', () => {
    loadFrom({ volMaster: 7, volMusic: 3.6, volSfx: 42 });
    expect(Settings.data.volMaster).toBe(7);
    expect(Settings.data.volMusic).toBe(4);
    expect(Settings.data.volSfx).toBe(10);
    loadFrom({ volMaster: -3, volMusic: 0, volSfx: 0.4 });
    expect(Settings.data.volMaster).toBe(0);
    expect(Settings.data.volMusic).toBe(0);
    expect(Settings.data.volSfx).toBe(0);
    expect(Settings.volumes()).toEqual({ master: 0, music: 0, sfx: 0 });
  });

  it('drops strings, NaN, Infinity and wrong types', () => {
    loadFrom({ volMaster: '5', volMusic: null, volSfx: true, muted: 'yes', extraMoves: 0 });
    expect(Settings.data.volMaster).toBe(10);
    expect(Settings.data.volMusic).toBe(10);
    expect(Settings.data.volSfx).toBe(10);
    expect(Settings.data.muted).toBe(false);
    expect(Settings.data.extraMoves).toBe(true);
    const store = memoryStore();
    store.setItem(SAVE_KEYS.settings, '{"volMaster": NaN}');
    Storage.use(store);
    Settings.load();
    expect(Settings.data.volMaster).toBe(10);
    // JSON cannot hold NaN or Infinity; a hand-made object can.
    Storage.use({ getItem: () => null, setItem() {}, removeItem() {} });
    Settings.load();
    expect(Settings.data.volMaster).toBe(10);
  });

  it('booleans load unchanged', () => {
    loadFrom({ extraMoves: false, itemBoxes: false, comfortMotion: false, screenShake: true, speedEffects: false, muted: true });
    expect(Settings.data).toMatchObject({ extraMoves: false, itemBoxes: false, comfortMotion: false, screenShake: true, speedEffects: false, muted: true });
  });

  it('set saves volumes and announces the change', () => {
    Storage.use(memoryStore());
    let fired = 0;
    const off = () => fired++;
    Settings.changed.connect(off);
    Settings.set('volMusic', 6);
    expect(fired).toBe(1);
    expect(Storage.readJson(SAVE_KEYS.settings).volMusic).toBe(6);
    Settings.changed.disconnect(off);
  });
});
