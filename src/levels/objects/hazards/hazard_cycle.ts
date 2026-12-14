// The warning runs in full before either the moving solid or the floor
// hazard starts moving. Each instance starts at rest, including after reload.
import { Audio, type LoopOptions } from '../../../core/audio';
import type { Node2D } from '../../../runtime/node';
import { tree } from '../../../runtime/tree';
import { clamp } from '../../../runtime/math';
import { LevelDifficulty } from '../../common/level_difficulty';
import { LevelFx } from '../../common/level_fx';
import type { Props } from '../../common/props';
import { soundAt } from '../../common/sound_at';

type Phase = 'rest' | 'warning' | 'extend' | 'hold' | 'retract';

/** A one-shot: a manifest id, with optional rate and gain. */
export type CycleSound = string | { id: string; rate?: number; gainDb?: number };

/**
 * What a hazard sounds like through its cycle (docs/audio/SOUND_MAP.md, Hazards). Audio only:
 * nothing here changes the cycle. Positional at the owner's world position (x pans, y rolls off).
 */
export interface HazardSounds {
  /** The warning (only with a player within 260 px, like the old shared telegraph). */
  warn?: string;
  /** Extend starts (vent eruption, burrower pops out). */
  extend?: CycleSound;
  /** Extend reaches hold (the ram slams down). */
  hold?: CycleSound;
  /** A loop while held (the vent's flame), faded out at retract. */
  holdLoop?: string;
  /** Retract starts. */
  retract?: CycleSound;
}

let nextLoopId = 0;
/** The held loop's start options, reused every tick (Audio.loop reads them only when it starts). */
const HOLD_LOOP_OPTS: LoopOptions = { fadeIn: 0.05 };

export class HazardCycle {
  rest = 132;
  warning = 0.8;
  extend = 18;
  hold = 38;
  retract = 32;
  delay = 0;
  phase: Phase = 'rest';
  elapsed = 0;
  amount = 0;
  /** Sounds of this hazard and where they come from (set by the owner; null = silent). */
  sounds: HazardSounds | null = null;
  owner: Node2D | null = null;
  private difficulty = NaN;
  private loopKey = '';

  applyProps(p: Props): void {
    this.rest = Math.max(1, p.int('rest_frames', this.rest));
    this.warning = p.num('telegraph_seconds', this.warning);
    this.extend = Math.max(1, p.int('extend_frames', this.extend));
    this.hold = Math.max(1, p.int('hold_frames', this.hold));
    this.retract = Math.max(1, p.int('retract_frames', this.retract));
    this.delay = Math.max(0, p.int('first_delay', this.delay));
  }

  reset(): void {
    this.stopSounds();
    this.phase = 'rest';
    this.elapsed = -this.delay;
    this.amount = 0;
    this.difficulty = NaN;
  }

  step(node: Node2D, travel: number): void {
    if (Number.isNaN(this.difficulty)) this.difficulty = LevelDifficulty.at(node);
    this.elapsed++;
    switch (this.phase) {
      case 'rest':
        if (this.elapsed >= LevelDifficulty.intervalFrames(this.rest, this.difficulty)) {
          this.advance('warning');
          const at = node.globalPosition;
          if (tree.getNodesInGroup<Node2D>('player').some((p) => p.globalPosition.distanceTo(at) < 260)) {
            LevelFx.playTelegraph(at, this.sounds?.warn);
          }
        }
        break;
      case 'warning':
        if (this.elapsed >= LevelDifficulty.telegraphFrames(this.warning, this.difficulty)) this.advance('extend');
        break;
      case 'extend': {
        // Keep moving solids below the carry limit even for larger travels.
        const length = Math.max(this.extend, Math.ceil(travel / 6));
        this.amount = clamp(this.elapsed / length, 0, 1);
        if (this.elapsed >= length) this.advance('hold');
        break;
      }
      case 'hold':
        if (this.elapsed >= this.hold) this.advance('retract');
        break;
      case 'retract': {
        const length = Math.max(this.retract, Math.ceil(travel / 6));
        this.amount = clamp(1 - this.elapsed / length, 0, 1);
        if (this.elapsed >= length) this.advance('rest');
        break;
      }
    }
    this.holdLoopStep();
  }

  /** Keeps the held loop running (asked every tick: it starts once audio is ready). */
  private holdLoopStep(): void {
    const id = this.sounds?.holdLoop;
    if (!id || this.phase !== 'hold') return;
    if (this.loopKey === '') this.loopKey = `hazard${nextLoopId++}:hold`;
    const at = this.owner?.globalPosition;
    HOLD_LOOP_OPTS.x = at?.x;
    HOLD_LOOP_OPTS.y = at?.y;
    const h = Audio.loop(this.loopKey, id, HOLD_LOOP_OPTS);
    // Placed every tick: the camera scrolls past a still hazard, and a moving one carries its
    // loop along (the engine skips parameter writes that do not change).
    if (at) h.setPos(at.x, at.y);
  }

  /** Jumps to a phase (hazards that time a phase by something other than the clock). */
  force(phase: Phase): void {
    this.advance(phase);
  }

  /** Stops the held loop, if any (owners call it from exitTree). */
  stopSounds(fade = 0.15): void {
    if (this.loopKey !== '') Audio.stopLoop(this.loopKey, fade);
    this.loopKey = '';
  }

  private advance(phase: Phase): void {
    this.phase = phase;
    this.elapsed = 0;
    this.playPhaseSound(phase);
  }

  private playPhaseSound(phase: Phase): void {
    const s = this.sounds;
    if (!s) return;
    const at = this.owner?.globalPosition;
    if (phase === 'extend') playCycleSound(s.extend, at);
    else if (phase === 'hold') {
      playCycleSound(s.hold, at);
    } else if (phase === 'retract') {
      this.stopSounds(0.25);
      playCycleSound(s.retract, at);
    } else if (phase === 'rest') this.stopSounds();
  }
}

function playCycleSound(sound: CycleSound | undefined, at: { x: number; y: number } | undefined): void {
  if (!sound) return;
  const extra = typeof sound === 'string' ? undefined : { rate: sound.rate, gainDb: sound.gainDb };
  const id = typeof sound === 'string' ? sound : sound.id;
  Audio.play(id, at ? soundAt(at, extra) : extra);
}
