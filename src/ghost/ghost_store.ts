// The stored ghosts: one key per act (SAVE_KEYS.ghost), this browser only.
//
// A ghost is the least important thing the game saves, so it gives way to the
// rest. It writes to the store itself, not through Storage.setItem, so a ghost
// that does not fit never shows NOT SAVING. After every write there must still
// be ROOM free for progress; if not, this act's ghost goes, and when that is
// not enough every ghost does. A save that still finds the store full later on
// (something else on this site filled it) clears them too (Storage.spare).

import { ZoneRegistry } from '../core/zone_registry';
import { SAVE_KEYS, Storage } from '../hub/storage';
import { decodeGhost, GHOST_VERSION, ghostVersion, type GhostTrack } from './ghost_codec';

/** Characters that must still fit once the ghosts are saved: far more than progress, keys and settings take. */
export const ROOM = 32768;

const keyOf = (act: string): string => `${SAVE_KEYS.ghost}${act}`;
const ROOM_KEY = keyOf('room');

function drop(key: string): void {
  try {
    Storage.store.removeItem(key);
  } catch {
    // Blocked storage: nothing to free.
  }
}

/** The stored string as it is, or null. */
function read(act: string): string | null {
  try {
    const text: unknown = Storage.store.getItem(keyOf(act));
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

function hasRoom(): boolean {
  try {
    Storage.store.setItem(ROOM_KEY, ' '.repeat(ROOM));
    return true;
  } catch {
    return false;
  } finally {
    drop(ROOM_KEY);
  }
}

export const GhostStore = {
  /** The stored string of `act` as it is, for a menu that only looks: nothing is removed. */
  text: read,

  /**
   * The best run of `act` ("zone:act") stored here, when it was played on this `layout`. One of
   * ours that can't be used (damaged, an older format, another act or layout) is removed; a newer
   * build's, or anything that is not a ghost, is left alone.
   */
  load(act: string, layout: number): GhostTrack | null {
    const text = read(act);
    const version = text === null ? null : ghostVersion(text);
    if (text === null || version === null || version > GHOST_VERSION) return null;
    const track = decodeGhost(text, act, layout);
    if (!track) drop(keyOf(act));
    return track;
  },

  /** Stores a run (GhostWriter.finish) in place of the act's ghost. False when it was not kept. */
  save(act: string, text: string): boolean {
    // Never over a newer build's ghost: this build can't tell which run was better.
    if ((ghostVersion(read(act) ?? '') ?? 0) > GHOST_VERSION) return false;
    try {
      Storage.store.setItem(keyOf(act), text);
      if (hasRoom()) return true;
    } catch {
      // Full: the old ghost goes as well, below.
    }
    drop(keyOf(act));
    GhostStore.makeRoom();
    return false;
  },

  /** Removes every ghost when storage is so full that progress may not fit. */
  makeRoom(): void {
    if (!hasRoom()) GhostStore.clear();
  },

  /** Removes every ghost. False when there was none. */
  clear(): boolean {
    let any = false;
    for (const zone of ZoneRegistry.allZones(true)) {
      zone.acts.forEach((_, i) => {
        const act = `${zone.id}:${i + 1}`;
        if (read(act) === null) return;
        any = true;
        drop(keyOf(act));
      });
    }
    return any;
  },
};
