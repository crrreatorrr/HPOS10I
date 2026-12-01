import { ZoneRegistry } from '../../core/zone_registry';
import { HubClient } from '../../hub/hub_client';
import { ITEM_GOLDEN, ITEM_NOBU, ITEM_TIDEBREAKER } from '../../hub/relic_loadout';

export const UNLOCK_HINT = 'CLEAR AN ACT TO OPEN THE NEXT ONE';
export const BOSS_REPLAY_NOTE = 'BOSS REPLAY: NO HUB TICKETS';
/**
 * Acts unlock by progress: the very first act is open; any other needs the act
 * before it cleared (across zones, bosses not counted), or to have been
 * cleared itself already. A save from before the rule (progress v0 or v1,
 * when every act could be picked) keeps every act open.
 */
export function isActUnlocked(zoneId: string, act: number): boolean {
  const zones = ZoneRegistry.allZones(false);
  const zi = zones.findIndex((z) => z.id === zoneId);
  if (zi < 0 || HubClient.allActsUnlocked()) return true;
  if (HubClient.isCleared(zoneId, act)) return true;
  if (act > 1) return HubClient.isCleared(zoneId, act - 1);
  if (zi === 0) return true;
  const before = zones[zi - 1]!;
  return HubClient.isCleared(before.id, before.acts.length);
}

/** The boss arena opens from the zone select once the zone's last act is cleared. */
export function isBossUnlocked(zoneId: string): boolean {
  const zone = ZoneRegistry.getZone(zoneId);
  return !!zone && zone.boss !== '' && HubClient.isCleared(zoneId, zone.acts.length);
}
export function skinLabel(body: string): string {
  switch (body) {
    case ITEM_GOLDEN:
      return 'GOLDEN';
    case ITEM_NOBU:
      return 'NOBU';
    case ITEM_TIDEBREAKER:
      return 'TIDEBREAKER';
  }
  return 'NONE';
}
