// Sproto's momentum sounds (docs/audio/SOUND_ARCHITECTURE.md §2.7): the wind
// and roll loops that follow his speed, the spin dash charge pitched by its
// charge, the charge run steps, the ceiling whoosh, landings and the skid.
// Like PlayerEffects it only reads the player's public state after he has
// moved each tick, so gameplay never depends on it; every sound is a no-op
// while audio is locked or a file is missing. The curves are pure functions
// (exported for tests); speeds are classic px/frame.

import { Audio, type LoopOptions } from '../core/audio';
import { clamp } from '../runtime/math';
import { Node } from '../runtime/node';
import { HARD_LANDING_SPEED } from './player_effects';
import { CEILING, type Player, type PlayerState } from './player';

/** Top run speed: the wind starts here. */
export const WIND_START_SPEED = 6;
/** Speed shoes top speed: the wind reaches −6 dB here. */
export const WIND_FULL_SPEED = 12;
/** The speed cap: the wind reaches 0 dB (as authored) here. */
export const WIND_CAP_SPEED = 16;
/** A landing slower than this (px/frame, downwards) is silent. */
export const LAND_MIN_SPEED = 2;
/** Ceiling whoosh: at least this fast, and at most once per this many frames. */
export const WHOOSH_MIN_SPEED = 6;
export const WHOOSH_FAST_SPEED = 12;
export const WHOOSH_COOLDOWN_FRAMES = 30;
/** The charge run steps (peelOutCharge() thresholds) and their rates; 0 is played by Moves.startPeelOut. */
export const PEELOUT_STEPS: readonly (readonly [number, number])[] = [
  [0.5, 1.25],
  [1.0, 1.5],
];

const GLIDE = 0.08;
const LOOP_STOP_FADE = 0.06;
const WIND_FADE_IN = 0.15;
/** Quietest gain a loop is driven to (dB) instead of −∞ near its start speed. */
const FLOOR_DB = -60;

export interface LoopParams {
  gainDb: number;
  rate: number;
}

export interface WindParams extends LoopParams {
  lowpassHz: number;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** The speed the sounds follow: ground speed on the ground, the velocity's length in the air (px/frame). */
export function speedOf(p: Pick<Player, 'grounded' | 'groundSpeed' | 'velocity'>): number {
  return p.grounded ? Math.abs(p.groundSpeed) : p.velocity.length();
}

/**
 * Wind loop for speed `v`, or null when it should be silent (v ≤ 6). With `out` the values
 * are written into it and it is returned (no allocation: the per-tick path).
 */
export function windParams(v: number, out?: WindParams): WindParams | null {
  if (!(v > WIND_START_SPEED)) return null;
  const g = smoothstep(WIND_START_SPEED, WIND_FULL_SPEED, v);
  if (g <= 0) return null;
  const t = clamp((v - WIND_START_SPEED) / (WIND_CAP_SPEED - WIND_START_SPEED), 0, 1);
  const gainDb = Math.max(FLOOR_DB, 20 * Math.log10(g) - 6 + 6 * clamp((v - WIND_FULL_SPEED) / (WIND_CAP_SPEED - WIND_FULL_SPEED), 0, 1));
  const w = out ?? { gainDb: 0, rate: 0, lowpassHz: 0 };
  w.gainDb = gainDb;
  w.rate = 0.9 + 0.4 * t;
  w.lowpassHz = 800 * Math.pow(2, 3.3 * t);
  return w;
}

/** Roll loop for speed `v`; downhill adds 0.05 to the rate (D6). `out` as for windParams. */
export function rollParams(v: number, downhill = false, out?: LoopParams): LoopParams {
  const r = out ?? { gainDb: 0, rate: 0 };
  r.rate = 0.8 + 0.6 * clamp((v - 1) / 15, 0, 1) + (downhill ? 0.05 : 0);
  r.gainDb = -12 + 12 * clamp((v - 0.5) / 5.5, 0, 1);
  return r;
}

/** Spin dash charge one-shot rate after a press: charge 0, 2, 4, 6, 8 → 1.0 … 1.5. */
export function spindashRate(charge: number): number {
  return 1 + Math.max(0, charge) / 16;
}

/** Ceiling / speed whoosh rate for speed `v`. */
export function whooshRate(v: number): number {
  return 0.9 + 0.2 * clamp((v - WHOOSH_MIN_SPEED) / 10, 0, 1);
}

/** Landing for a fall speed `f` (px/frame, downwards), or null when too soft to hear. */
export function landingParams(f: number): (LoopParams & { hard: boolean }) | null {
  if (!(f >= LAND_MIN_SPEED)) return null;
  const hard = f >= HARD_LANDING_SPEED;
  return { gainDb: -10 + 10 * clamp((f - LAND_MIN_SPEED) / 6, 0, 1), rate: hard ? 0.97 : 1, hard };
}

/** Skid one-shot gain for speed `v`. */
export function skidGainDb(v: number): number {
  return -6 + 6 * clamp((v - 4) / 8, 0, 1);
}

let nextId = 0;

export class PlayerAudio extends Node {
  private readonly windKey: string;
  private readonly rollKey: string;
  private readonly sparkleKey: string;
  private windOn = false;
  private rollOn = false;
  private sparkleOn = false;
  private wasGrounded = true;
  private fallSpeed = 0;
  private lastMode = 0;
  private lastSpeed = 0;
  private charge = 0;
  private peelStep = 0;
  private whooshCooldown = 0;
  private shoes = 0;
  private invincible = 0;
  // Reused every tick (no allocation in physicsProcess). Audio.loop reads the options only
  // when a loop starts; after that the handle's setters follow the values.
  private readonly wind: WindParams = { gainDb: 0, rate: 1, lowpassHz: 0 };
  private readonly roll: LoopParams = { gainDb: 0, rate: 1 };
  private readonly windOpts: LoopOptions = { gainDb: 0, rate: 1, lowpassHz: 0, fadeIn: WIND_FADE_IN };
  private readonly rollOpts: LoopOptions = { gainDb: 0, rate: 1 };
  private readonly sparkleOpts: LoopOptions = { gainDb: -6, fadeIn: 0.1 };

  constructor(private readonly player: Player) {
    super('Audio');
    this.processPriority = 50; // after the player has moved
    const id = nextId++;
    this.windKey = `player${id}:wind`;
    this.rollKey = `player${id}:roll`;
    this.sparkleKey = `player${id}:invincible`;
  }

  override ready(): void {
    const p = this.player;
    this.wasGrounded = p.grounded;
    this.lastMode = p.collisionMode;
    this.charge = p.spindashCharge;
    p.stateChanged.connect((old, next) => this.onStateChanged(old, next), { owner: this });
    p.shieldLost.connect(() => Audio.play('sfx_shield_pop', { x: p.globalPosition.x }), { owner: this });
  }

  override exitTree(): void {
    this.stopLoops();
  }

  override physicsProcess(): void {
    const p = this.player;
    const v = speedOf(p);
    if (this.whooshCooldown > 0) this.whooshCooldown -= 1;
    if (p.state === 'dead') {
      this.stopLoops();
    } else {
      this.updateWind(v);
      this.updateRoll(p, v);
      this.updateInvincibility(p);
      this.checkLanding(p);
      this.checkWhoosh(p, v);
      this.checkCharges(p);
      this.checkPowerUpsEnded(p);
    }
    this.wasGrounded = p.grounded;
    this.fallSpeed = p.velocity.y;
    this.lastMode = p.collisionMode;
    this.lastSpeed = v;
    this.charge = p.spindashCharge;
    this.shoes = p.moves.speedShoesFrames;
    this.invincible = p.moves.invincibilityFrames;
  }

  private onStateChanged(_old: PlayerState, next: PlayerState): void {
    const p = this.player;
    if (next === 'spindash') {
      // Entry: charge 0 (the press that starts it adds none).
      Audio.play('sfx_player_spindash_charge', { rate: spindashRate(p.spindashCharge) });
      this.charge = p.spindashCharge;
    } else if (next === 'skid') {
      Audio.play('sfx_player_skid', { gainDb: skidGainDb(speedOf(p)) });
    } else if (next === 'peelout') {
      this.peelStep = 0;
    }
  }

  private updateWind(v: number): void {
    const w = windParams(v, this.wind);
    if (!w) {
      if (this.windOn) Audio.stopLoop(this.windKey, LOOP_STOP_FADE);
      this.windOn = false;
      return;
    }
    const o = this.windOpts;
    o.gainDb = w.gainDb;
    o.rate = w.rate;
    o.lowpassHz = w.lowpassHz;
    const h = Audio.loop(this.windKey, 'sfx_player_wind_loop', o);
    this.windOn = true;
    h.setGain(w.gainDb, GLIDE);
    h.setRate(w.rate, GLIDE);
    h.setLowpass(w.lowpassHz);
  }

  private updateRoll(p: Player, v: number): void {
    if (!(p.grounded && p.state === 'roll')) {
      if (this.rollOn) Audio.stopLoop(this.rollKey, LOOP_STOP_FADE);
      this.rollOn = false;
      return;
    }
    const s = Math.sin((p.groundAngle * Math.PI) / 180);
    const downhill = s !== 0 && p.groundSpeed !== 0 && Math.sign(s) === Math.sign(p.groundSpeed);
    const r = rollParams(v, downhill, this.roll);
    const o = this.rollOpts;
    o.gainDb = r.gainDb;
    o.rate = r.rate;
    const h = Audio.loop(this.rollKey, 'sfx_player_roll_loop', o);
    this.rollOn = true;
    h.setGain(r.gainDb, GLIDE);
    h.setRate(r.rate, GLIDE);
  }

  private updateInvincibility(p: Player): void {
    if (p.moves.invincibilityFrames > 0) {
      Audio.loop(this.sparkleKey, 'sfx_invincibility_loop', this.sparkleOpts);
      this.sparkleOn = true;
    } else if (this.sparkleOn) {
      Audio.stopLoop(this.sparkleKey, 0.3);
      this.sparkleOn = false;
    }
  }

  private checkLanding(p: Player): void {
    if (!p.grounded || this.wasGrounded) return;
    const l = landingParams(this.fallSpeed);
    if (!l) return;
    Audio.play('sfx_player_land', { gainDb: l.gainDb, rate: l.rate });
    if (l.hard) Audio.play('sfx_player_land_hard', { gainDb: l.gainDb });
  }

  private checkWhoosh(p: Player, v: number): void {
    const intoCeiling = p.collisionMode === CEILING && this.lastMode !== CEILING && v >= WHOOSH_MIN_SPEED;
    const pastFast = p.grounded && v >= WHOOSH_FAST_SPEED && this.lastSpeed < WHOOSH_FAST_SPEED;
    if (!(intoCeiling || pastFast) || this.whooshCooldown > 0) return;
    this.whooshCooldown = WHOOSH_COOLDOWN_FRAMES;
    Audio.play('sfx_player_speed_whoosh', { rate: whooshRate(v) });
  }

  private checkCharges(p: Player): void {
    // Decay only lowers the charge, so any rise is a press (the legacy call per press moved here).
    if (p.state === 'spindash' && p.spindashCharge > this.charge + 1e-6) {
      Audio.play('sfx_player_spindash_charge', { rate: spindashRate(p.spindashCharge) });
    }
    if (p.state === 'peelout') {
      const c = p.moves.peelOutCharge();
      while (this.peelStep < PEELOUT_STEPS.length && c >= PEELOUT_STEPS[this.peelStep]![0]) {
        Audio.play('sfx_player_spindash_charge', { rate: PEELOUT_STEPS[this.peelStep]![1] });
        this.peelStep += 1;
      }
    }
  }

  /** Speed shoes or invincibility ran out (not cleared by a death). */
  private checkPowerUpsEnded(p: Player): void {
    const ended = (this.shoes > 0 && p.moves.speedShoesFrames === 0) || (this.invincible > 0 && p.moves.invincibilityFrames === 0);
    if (ended) Audio.play('sfx_platform_vanish', { rate: 0.8 });
  }

  private stopLoops(): void {
    if (this.windOn) Audio.stopLoop(this.windKey, LOOP_STOP_FADE);
    if (this.rollOn) Audio.stopLoop(this.rollKey, LOOP_STOP_FADE);
    if (this.sparkleOn) Audio.stopLoop(this.sparkleKey, LOOP_STOP_FADE);
    this.windOn = false;
    this.rollOn = false;
    this.sparkleOn = false;
  }
}
