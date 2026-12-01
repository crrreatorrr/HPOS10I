// One-shot story flags for this save. They live beside progress, not inside
// it: the hub progress blob only moves forward (clears, times, emeralds), and
// these flags must not change that merge or the Core grant.

import { SAVE_KEYS, Storage } from '../hub/storage';

interface StoryData {
  v: 1;
  opening: boolean;
  hat: boolean;
  glasses: boolean;
  wallZ1: boolean;
  wallZ2: boolean;
  ring: boolean;
  executive: boolean;
  lifeMedal: boolean;
  emeraldBark: number;
  defeat: Record<string, number>;
}

function empty(): StoryData {
  return {
    v: 1,
    opening: false,
    hat: false,
    glasses: false,
    wallZ1: false,
    wallZ2: false,
    ring: false,
    executive: false,
    lifeMedal: false,
    emeraldBark: -1,
    defeat: {},
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function normalize(raw: unknown): StoryData {
  const base = empty();
  if (!isObj(raw)) return base;
  const defeat: Record<string, number> = {};
  if (isObj(raw.defeat)) {
    for (const [id, n] of Object.entries(raw.defeat)) {
      if (/^[a-z0-9_]{1,32}$/.test(id) && typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 32) defeat[id] = n;
    }
  }
  return {
    v: 1,
    opening: raw.opening === true,
    hat: raw.hat === true,
    glasses: raw.glasses === true,
    wallZ1: raw.wallZ1 === true,
    wallZ2: raw.wallZ2 === true,
    ring: raw.ring === true,
    executive: raw.executive === true,
    lifeMedal: raw.lifeMedal === true,
    emeraldBark: typeof raw.emeraldBark === 'number' && Number.isInteger(raw.emeraldBark) ? raw.emeraldBark : -1,
    defeat,
  };
}

let data = empty();
let loaded = false;

function ensure(): void {
  if (loaded) return;
  loaded = true;
  data = normalize(Storage.readJson(SAVE_KEYS.story));
}

function save(): void {
  ensure();
  Storage.writeJson(SAVE_KEYS.story, data);
}

function nextIndex(last: number, len: number): number {
  if (len <= 1) return 0;
  const n = last + 1;
  return n >= 0 && n < len ? n : 0;
}

export const StoryFlags = {
  get openingSeen(): boolean {
    ensure();
    return data.opening;
  },
  get hatSeen(): boolean {
    ensure();
    return data.hat;
  },
  get glassesSeen(): boolean {
    ensure();
    return data.glasses;
  },
  get wallZ1(): boolean {
    ensure();
    return data.wallZ1;
  },
  get wallZ2(): boolean {
    ensure();
    return data.wallZ2;
  },
  get ringFormed(): boolean {
    ensure();
    return data.ring;
  },
  get executiveDown(): boolean {
    ensure();
    return data.executive;
  },
  get lifeMedal(): boolean {
    ensure();
    return data.lifeMedal;
  },

  markOpening(): void {
    ensure();
    if (data.opening) return;
    data.opening = true;
    save();
  },
  markHat(): void {
    ensure();
    if (data.hat) return;
    data.hat = true;
    save();
  },
  markGlasses(): void {
    ensure();
    if (data.glasses) return;
    data.glasses = true;
    save();
  },
  markWall(which: 'z1' | 'z2'): void {
    ensure();
    if (which === 'z1') data.wallZ1 = true;
    else data.wallZ2 = true;
    save();
  },
  markRing(): void {
    ensure();
    if (data.ring) return;
    data.ring = true;
    save();
  },
  markExecutive(): void {
    ensure();
    if (data.executive) return;
    data.executive = true;
    save();
  },
  grantLifeMedal(): void {
    ensure();
    if (data.lifeMedal) return;
    data.lifeMedal = true;
    save();
  },

  /** Next pool index, skipping the one just used. */
  nextEmerald(len: number, commit: boolean): number {
    ensure();
    const index = nextIndex(data.emeraldBark, len);
    if (commit && len > 1) {
      data.emeraldBark = index;
      save();
    }
    return index;
  },
  nextDefeat(id: string, len: number, commit: boolean): number {
    ensure();
    const index = nextIndex(data.defeat[id] ?? -1, len);
    if (commit && len > 1) {
      data.defeat[id] = index;
      save();
    }
    return index;
  },

  /** Forgets the in-memory copy and reads storage again. */
  reload(): void {
    loaded = false;
    ensure();
  },
  /** Tests: empty flags, in memory and in storage. */
  reset(): void {
    data = empty();
    loaded = true;
    Storage.store.removeItem(SAVE_KEYS.story);
  },
};
