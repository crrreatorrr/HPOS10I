// The level's sound world (docs/audio/SOUND_ARCHITECTURE.md §2.11, low health
// in §2.8): added to every LevelRoot by the afterReady hook (content.ts). At
// ready it picks the act's ambience bed and registers a positional emitter at
// each waterfall, candle, conveyor, fluid well, lava vent and (Neon Rush) neon
// platform; it runs the broom-chase loop while an autoscroll section scrolls,
// and tells the music director about death, the goal and low health. Audio is
// never authoritative: this node only listens and reads public state.

import { Audio, type LoopHandle, type LoopOptions } from '../../core/audio';
import { GameState } from '../../core/game_state';
import { SceneRouter } from '../../core/scene_router';
import { ZoneRegistry } from '../../core/zone_registry';
import type { Player } from '../../player/player';
import { Node, type Node2D } from '../../runtime/node';
import { Vec2 } from '../../runtime/vec2';
import { FluidWell } from '../objects/hazards/fluid_well';
import { LavaVent } from '../objects/hazards/floor_hazards';
import { TimedPlatform } from '../objects/setpieces/timed_platform';
import { VanishingPlatform } from '../objects/setpieces/vanishing_platform';
import { Waterfall } from '../objects/z1/waterfall';
import { AutoscrollSection } from '../objects/z2/autoscroll_section';
import { Candle } from '../objects/z2/candle';
import { Conveyor } from '../objects/z3/conveyor';
import type { LevelRoot } from './level_root';

/** One act's ambience (gains in dB relative to the file as authored). */
export interface AmbiencePlan {
  bed: string | null;
  gainDb: number;
  lowpassHz?: number;
  /** A non-positional distant layer (the Gorge's far waterfall). */
  distant?: { id: string; gainDb: number; lowpassHz: number };
  /** Emitters at the Neon Rush vanishing and timed platforms. */
  neon?: boolean;
}

/** Positional emitter and loop ids (manifest ids). */
export const AMBIENCE_IDS = {
  waterfall: 'amb_z1_waterfall',
  candle: 'sfx_candle_loop',
  conveyor: 'sfx_conveyor_loop',
  well: 'amb_fluid_well',
  /** No dedicated neon buzz yet: the beam hum, higher and quieter, stands in. */
  neon: 'sfx_beam_hum_loop',
  broom: 'amb_z2_broom_chase',
} as const;

/** Neon stand-in: rate and gain on top of AMBIENCE_IDS.neon. */
export const NEON_RATE = 1.25;
export const NEON_GAIN_DB = -8;
/** Poison wells bubble faster. */
export const POISON_RATE = 1.15;
/** The bed under the broom chase. */
export const BROOM_DUCK_DB = -6;
/**
 * Arena beds sit under the music. The bed stays here through the fight: the music director's
 * fight-state ambience dip is the only one (a second dip here took it to about −20 dB).
 */
export const ARENA_BED_DB = -8;

const Z1 = 'z1_retro_rush_hills';
const Z2 = 'z2_wizard_academy';
const Z3 = 'z3_capital_mansion';
const Z4 = 'z4_neon_rush_remix';

/** The act beds, keyed `<zoneId>/<act>` (§2.11). */
export const ACT_AMBIENCE: Readonly<Record<string, AmbiencePlan>> = {
  [`${Z1}/1`]: { bed: 'amb_z1_hills', gainDb: 0 },
  [`${Z1}/2`]: { bed: 'amb_z1_hills', gainDb: -2, lowpassHz: 3000, distant: { id: 'amb_z1_waterfall', gainDb: -14, lowpassHz: 1500 } },
  [`${Z2}/1`]: { bed: 'amb_z2_academy', gainDb: 0 },
  [`${Z2}/2`]: { bed: 'amb_z2_academy', gainDb: -2, lowpassHz: 2000 },
  [`${Z3}/1`]: { bed: 'amb_z3_mansion', gainDb: 0 },
  [`${Z3}/2`]: { bed: 'amb_z3_bunker', gainDb: 0 },
  [`${Z4}/1`]: { bed: 'amb_z4_neon', gainDb: 0, neon: true },
  [`${Z4}/2`]: { bed: 'amb_z4_neon', gainDb: 1, neon: true },
  'test_zone/1': { bed: 'amb_z1_hills', gainDb: 0 },
};

/** Arena beds by zone: the zone bed under the music (Capital Mansion's indoors, filtered). */
export const ARENA_AMBIENCE: Readonly<Record<string, AmbiencePlan>> = {
  [Z1]: { bed: 'amb_z1_hills', gainDb: ARENA_BED_DB },
  [Z2]: { bed: 'amb_z2_academy', gainDb: ARENA_BED_DB },
  [Z3]: { bed: 'amb_z3_mansion', gainDb: ARENA_BED_DB, lowpassHz: 1200 },
  [Z4]: { bed: 'amb_z4_neon', gainDb: ARENA_BED_DB },
};

const SILENT: AmbiencePlan = { bed: null, gainDb: 0 };

/** The plan for stage `stage` (1-based; past the acts = the arena) of zone `zoneId`. */
export function ambiencePlan(zoneId: string, stage: number, acts: number): AmbiencePlan {
  if (acts > 0 && stage > acts) return ARENA_AMBIENCE[zoneId] ?? SILENT;
  return ACT_AMBIENCE[`${zoneId}/${Math.max(1, stage)}`] ?? SILENT;
}

/**
 * Low health (§2.8): on when the tickets reach 0 by a loss (a hit that was not
 * shielded); off on any ticket gain and at every stage start or respawn. Every
 * act starts at 0 tickets, so 0 alone does not count.
 */
export class LowHealth {
  on = false;

  constructor(private readonly sink: (on: boolean) => void) {}

  /** A stage start or respawn. */
  reset(): void {
    this.on = false;
    this.sink(false);
  }

  /** A hit landed (`shielded`: the shield took it); `tickets` = the count after it. */
  hurt(shielded: boolean, tickets: number): void {
    if (!shielded && tickets === 0) this.set(true);
  }

  tickets(count: number): void {
    if (count > 0) this.set(false);
  }

  private set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.sink(on);
  }
}

let nextId = 0;

export class LevelAudio extends Node {
  readonly plan: AmbiencePlan;
  readonly arena: boolean;
  readonly lowHealth = new LowHealth((on) => Audio.director.setLowHealth(on));
  private readonly prefix = `lvl${nextId++}`;
  // Loop keys and start options, built once: physicsProcess asks for the loops every tick.
  private readonly distantKey = `${this.prefix}:distant`;
  private readonly broomKey = `${this.prefix}:broom`;
  private readonly distantOpts: LoopOptions | null;
  private readonly broomOpts: LoopOptions = { fadeIn: 0.5 };
  private readonly emitters: LoopHandle[] = [];
  private readonly broomSections: AutoscrollSection[] = [];
  private broomOn = false;
  private shieldedHit = false;

  constructor(private readonly root: LevelRoot) {
    super('LevelAudio');
    const zoneId = root.currentZoneId();
    const zone = ZoneRegistry.getZone(zoneId);
    const stage = SceneRouter.zoneId === zoneId && SceneRouter.stage >= 1 ? SceneRouter.stage : 1;
    const acts = zone ? zone.acts.length : 0;
    this.arena = acts > 0 && stage > acts;
    this.plan = ambiencePlan(zoneId, stage, acts);
    const d = this.plan.distant;
    this.distantOpts = d ? { gainDb: d.gainDb, lowpassHz: d.lowpassHz, fadeIn: 1 } : null;
  }

  override ready(): void {
    this.applyBed(0);
    this.addEmitters();
    this.lowHealth.reset();
    const root = this.root;
    root.levelFinishing.connect(() => Audio.director.goal(), { owner: this });
    GameState.ticketsChanged.connect((n) => this.lowHealth.tickets(n), { owner: this });
    if (root.player) this.watchPlayer(root.player);
    for (const section of root.findChildren<AutoscrollSection>((n) => n instanceof AutoscrollSection)) {
      if (!section.broom) continue;
      this.broomSections.push(section);
      section.started.connect(() => this.applyBed(BROOM_DUCK_DB), { owner: this });
      section.finished.connect(() => this.applyBed(0), { owner: this });
    }
  }

  override exitTree(): void {
    for (const h of this.emitters) h.stop();
    this.emitters.length = 0;
    Audio.stopLoop(this.distantKey);
    Audio.stopLoop(this.broomKey, 0.4);
  }

  override physicsProcess(): void {
    // Loops are asked every tick: each starts once its file is ready.
    const d = this.plan.distant;
    if (d && this.distantOpts) Audio.loop(this.distantKey, d.id, this.distantOpts);
    let broom = false;
    for (let i = 0; i < this.broomSections.length; i++) {
      if (this.broomSections[i]!.active) {
        broom = true;
        break;
      }
    }
    if (broom) Audio.loop(this.broomKey, AMBIENCE_IDS.broom, this.broomOpts);
    else if (this.broomOn) Audio.stopLoop(this.broomKey, 0.8);
    this.broomOn = broom;
  }

  private watchPlayer(player: Player): void {
    player.stateChanged.connect((_old, next) => {
      if (next === 'dead') Audio.director.playerDied();
    }, { owner: this });
    player.shieldLost.connect(() => (this.shieldedHit = true), { owner: this });
    player.hurtTaken.connect(() => {
      this.lowHealth.hurt(this.shieldedHit, GameState.tickets);
      this.shieldedHit = false;
    }, { owner: this });
  }

  /** Sets the bed at the plan's gain plus `offsetDb` (the same id only retargets). */
  private applyBed(offsetDb: number): void {
    const p = this.plan;
    Audio.ambience.setBed(p.bed, { gainDb: p.gainDb + offsetDb, lowpassHz: p.lowpassHz });
  }

  private addEmitters(): void {
    const root = this.root;
    const all = root.findChildren((n) => n instanceof Waterfall || n instanceof Candle || n instanceof Conveyor ||
      n instanceof FluidWell || n instanceof LavaVent || (!!this.plan.neon && (n instanceof VanishingPlatform || n instanceof TimedPlatform)));
    all.forEach((n, i) => {
      const key = `${this.prefix}:e${i}`;
      if (n instanceof Waterfall) this.emit(key, AMBIENCE_IDS.waterfall, centre(n, n.size));
      else if (n instanceof Candle) this.emit(key, AMBIENCE_IDS.candle, n.globalPosition.add(new Vec2(0, -Candle.CANDLE_HEIGHT)), 240, 64);
      else if (n instanceof Conveyor) this.emit(key, AMBIENCE_IDS.conveyor, centre(n, n.size));
      else if (n instanceof FluidWell) this.emit(key, AMBIENCE_IDS.well, n.globalPosition, 320, 120).setRate(n.poison ? POISON_RATE : 1);
      else if (n instanceof LavaVent) this.emit(key, AMBIENCE_IDS.well, n.globalPosition, 240, 80);
      else if (n instanceof VanishingPlatform || n instanceof TimedPlatform) {
        const h = this.emit(key, AMBIENCE_IDS.neon, centre(n, n.size), 200, 48);
        h.setRate(NEON_RATE);
        h.setGain(NEON_GAIN_DB);
      }
    });
  }

  private emit(key: string, id: string, at: Vec2, radius?: number, inner?: number): LoopHandle {
    const h = Audio.ambience.emitter(key, id, at, radius, inner);
    this.emitters.push(h);
    return h;
  }
}

function centre(n: Node2D, size: Vec2): Vec2 {
  return n.globalPosition.add(size.div(2));
}

/** The afterReady hook (content.ts): every LevelRoot gets its LevelAudio. */
export function addLevelAudio(root: LevelRoot): void {
  root.addChild(new LevelAudio(root));
}
