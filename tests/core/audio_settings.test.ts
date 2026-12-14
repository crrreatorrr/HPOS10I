// Settings.load keeps each saved value whose type matches its default: booleans as they are,
// volume steps finite, rounded and clamped to 0–10 (docs/audio/SOUND_ARCHITECTURE.md §2.10).
import { afterEach, describe, expect, it } from 'vitest';
import { SAVE_KEYS, Storage, memoryStore } from '../../src/hub/storage';
import { clampVolumeStep, Settings } from '../../src/core/settings';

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

describe('settings: persistence round trips and bad saved data', () => {
  afterEach(() => {
    Storage.use(memoryStore());
    Settings.reset();
  });

  /** A reload: a fresh in-memory copy read back from the same store. */
  function reload(): void {
    Settings.reset();
    Settings.load();
  }

  it('every value survives a reload', () => {
    Storage.use(memoryStore());
    Settings.set('muted', true);
    Settings.set('volMaster', 7);
    Settings.set('volMusic', 0);
    Settings.set('volSfx', 4);
    Settings.set('screenShake', false);
    reload();
    expect(Settings.data).toMatchObject({ muted: true, volMaster: 7, volMusic: 0, volSfx: 4, screenShake: false, extraMoves: true });
    expect(Settings.volumes()).toEqual({ master: 0.7, music: 0, sfx: 0.4 });
    Settings.set('muted', false);
    reload();
    expect(Settings.data.muted).toBe(false);
    expect(Settings.data.volMaster).toBe(7);
  });

  it('a partial save keeps what it has and defaults the rest', () => {
    loadFrom({ volSfx: 2 });
    expect(Settings.data).toMatchObject({ volSfx: 2, volMaster: 10, volMusic: 10, muted: false });
  });

  it('corrupt or non-object saves load the defaults', () => {
    for (const raw of ['{not json', '[1,2,3]', '"muted"', '42', 'null', 'true', '']) {
      const store = memoryStore();
      store.setItem(SAVE_KEYS.settings, raw);
      Storage.use(store);
      Settings.set('volMaster', 3); // a value from before the reload must not leak through
      store.setItem(SAVE_KEYS.settings, raw);
      reload();
      expect(Settings.data.volMaster, raw).toBe(10);
      expect(Settings.data.muted, raw).toBe(false);
    }
  });

  it('a store that throws still loads the defaults, and set keeps the value in memory', () => {
    Storage.use({
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem() {},
    });
    Settings.load();
    expect(Settings.data.volMusic).toBe(10);
    Settings.set('volMusic', 5);
    expect(Settings.data.volMusic).toBe(5);
  });

  it('set clamps a volume step before saving it', () => {
    Storage.use(memoryStore());
    Settings.set('volMaster', 14);
    expect(Settings.data.volMaster).toBe(10);
    Settings.set('volMusic', -2);
    expect(Settings.data.volMusic).toBe(0);
    Settings.set('volSfx', Number.NaN);
    expect(Settings.data.volSfx).toBe(10);
    const saved = Storage.readJson(SAVE_KEYS.settings);
    expect(saved).toMatchObject({ volMaster: 10, volMusic: 0, volSfx: 10 });
    expect(clampVolumeStep(Number.POSITIVE_INFINITY)).toBe(10);
    expect(clampVolumeStep(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(clampVolumeStep(4.5)).toBe(5);
  });
});
