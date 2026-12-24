// Synchronous key-value storage for saves: localStorage in the browser, a
// Map in tests and when storage is blocked (private windows). Every write
// is one setItem, so a crash never leaves half a file.
//
// Reading and writing are judged apart: a localStorage that is full still
// holds the player's save, so it stays the store and its writes just fail
// (Storage.saving says so, and the hub chrome tells the player).

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStore(): KeyValue & { dump(): Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    dump: () => Object.fromEntries(map),
  };
}

const PROBE = '__hpos10i_probe__';

/** localStorage when it can be read, full or not; null when it is missing or blocked. */
export function browserStore(): KeyValue | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    s.getItem(PROBE);
    return s;
  } catch {
    return null;
  }
}

function canWrite(store: KeyValue): boolean {
  try {
    store.setItem(PROBE, '1');
    store.removeItem(PROBE);
    return true;
  } catch {
    return false;
  }
}

const browser = browserStore();
let active: KeyValue = browser ?? memoryStore();
/** A page whose storage is blocked keeps saves in memory only: they never outlive it. */
let lasting = browser !== null || typeof window === 'undefined';
let writable = canWrite(active);

export const Storage = {
  get store(): KeyValue {
    return active;
  },
  /** False when saves are not kept: storage is blocked, or the last write failed (it is full). */
  get saving(): boolean {
    return lasting && writable;
  },
  /** Swaps the backing store (tests). */
  use(store: KeyValue): void {
    active = store;
    lasting = true;
    writable = canWrite(store);
  },
  /** Clears what is safe to lose when a write does not fit; true when there was any (src/ghost). */
  spare: null as (() => boolean) | null,
  /** One write to the store, and a second try once `spare` has made room. Throws what the store throws. */
  setItem(key: string, value: string): void {
    try {
      try {
        active.setItem(key, value);
      } catch (err) {
        if (!Storage.spare?.()) throw err;
        active.setItem(key, value);
      }
      writable = true;
    } catch (err) {
      writable = false;
      throw err;
    }
  },
  readJson(key: string): Record<string, unknown> {
    try {
      const raw = active.getItem(key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  },
  writeJson(key: string, data: unknown): boolean {
    try {
      Storage.setItem(key, JSON.stringify(data));
      return active.getItem(key) !== null;
    } catch {
      return false;
    }
  },
};

/** Save keys (one per former user:// file). */
export const SAVE_KEYS = {
  /**
   * Progress of play outside a hub session (the device copy of src/hub/progress.ts).
   * A hub account's copy is `${progress}@<playerId>`, synced with its cloud save.
   */
  progress: 'hpos10i/progress-v3.json',
  /** Progress saved before the per-account store (v0..v2). Read into the device copy only, never written. */
  legacyProgress: 'hpos10i/progress.json',
  writeKeys: 'hpos10i/write_keys.json',
  relicSlots: 'hpos10i/relic_slots.json',
  settings: 'hpos10i/settings.json',
  /** Remapped keys and pad buttons, stick deadzone (src/core/controls.ts). */
  controls: 'hpos10i/controls.json',
  /** One-shot story flags (opening, door, secrets). Not part of hub progress. */
  story: 'hpos10i/story.json',
  /** Best-run ghosts, one key per act: `${ghost}<zone>:<act>` (src/ghost). This device only, safe to lose. */
  ghost: 'hpos10i/ghost/',
  /** Per account: true once this browser has told of its new item, false while it still has to (src/hub/emerald_reward.ts). */
  rewardTold: 'hpos10i/reward_told.json',
  migrated: 'hpos10i/migrated_from_godot',
} as const;
