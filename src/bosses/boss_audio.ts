// Boss and arena sound (docs/audio/SOUND_ARCHITECTURE.md §2.9, docs/audio/SOUND_MAP.md
// "Bosses"). BossAudio is a child of the ArenaController: it listens to the Boss signals
// and plays the cues of that boss's table at their world x and y (pan by screen x, distance
// rolloff from the camera centre), and drives the music
// director (intro, phase swap, final blow, victory). Per-boss scripts only name an
// impact (`Boss.sound(key)`); which sound that is lives in the tables below.
//
// Audio is never authoritative: nothing here changes the fight, and every call is a
// silent no-op in tests, before the first gesture and for ids not generated yet.

import { Audio, type LoopOptions, type PlayOptions } from '../core/audio';
import { Node } from '../runtime/node';
import type { Signal } from '../runtime/signal';

/** One one-shot: a manifest id, with an optional rate and gain, `delay` frames later. */
export interface SoundCue {
  id: string;
  rate?: number;
  gainDb?: number;
  /** Physics frames to wait before playing (0 = now). */
  delay?: number;
  /** Strikes only: when in the strike's route to play, as a fraction of its frames (0 = spawn). */
  at?: number;
}

/** A sustained sound while an attack runs: a loop, or a one-shot retriggered `every` frames. */
export interface LoopCue {
  id: string;
  rate?: number;
  gainDb?: number;
  /** Retrigger a one-shot every n frames instead of looping (the power slide's skid). */
  every?: number;
  /** Start on this impact key (while the attack runs) instead of at the attack's start. */
  startOn?: string;
  /** Stop on this impact key (else at the attack's end). */
  stopOn?: string;
  /** Stop after this many frames (a short burst). */
  frames?: number;
}

/** Everything one boss sounds like, keyed by its AttackPlan ids and impact keys. */
export interface BossSoundTable {
  /** At engage, layered over the gate slam (with `delay` for a boss that rises later). */
  intro: SoundCue[];
  /** telegraphStarted(id): layered over the shared telegraph cue. Sub-telegraph ids too. */
  telegraph: Record<string, SoundCue[]>;
  /** attackStarted(id): the release. */
  release: Record<string, SoundCue[]>;
  /** attackStarted(id) .. attackEnded(id): sustained sounds. */
  loops: Record<string, LoopCue>;
  /** Each strike of a special attack (boss_specials), at its spawn or `at` into its route. */
  strikes: Record<string, SoundCue[]>;
  /** `Boss.sound(key)` from the boss's own scripts. */
  impacts: Record<string, SoundCue[]>;
  /** weakPointOpened: layered over the shared weak cue (or instead of it, `ownWeakCue`). */
  weak: SoundCue[];
  ownWeakCue?: boolean;
  /** phaseChanged(n), after the director's riser. */
  phase: SoundCue[];
  /** A short sustained burst on one phase change (the chandelier lighting up). */
  phaseBurst?: LoopCue & { phase: number };
  /** defeated: the boss's own final sound (the shared final blow plays too). */
  finalBlow: SoundCue[];
  /** defeated: the director's tape-stop (The Executive). */
  tapeStop?: boolean;
}

/** Frames of near-silence after the final hit before the final blow and the explosions (250 ms). */
export const FINAL_SILENCE_FRAMES = 15;
/** Frames between two deflect tinks (Sproto's invincibility keeps him inside the boss). */
const DEFLECT_COOLDOWN = 24;
/** Frames after phaseChanged before the boss's phase layer (after the director's riser). */
const PHASE_LAYER_DELAY = 18;

/** Shared boss cues (scope `boss:*`), and the impact keys every boss shares. */
export const SHARED_BOSS_SOUNDS = {
  telegraph: { id: 'sfx_boss_telegraph' },
  subTelegraph: { id: 'sfx_boss_telegraph', rate: 1.25, gainDb: -4 },
  weakOpen: { id: 'sfx_boss_weak_open' },
  hit: { id: 'sfx_boss_hit' },
  desperation: { id: 'sfx_boss_desperation' },
  finalBlow: { id: 'sfx_boss_final_blow', delay: FINAL_SILENCE_FRAMES },
  impacts: {
    deflect: [{ id: 'sfx_boss_deflect' }],
    explode: [{ id: 'sfx_boss_explode' }],
    explode_big: [{ id: 'sfx_boss_explode_big' }],
  } as Record<string, SoundCue[]>,
} as const satisfies Record<string, SoundCue | Record<string, SoundCue[]>>;

/** The arena frame: gates and refills. */
export const ARENA_SOUNDS = {
  gateSlam: { id: 'sfx_ram_slam' },
  gateOpen: { id: 'sfx_door_open' },
  refill: { id: 'sfx_ticket_scatter', rate: 1.1, gainDb: -6 },
} as const satisfies Record<string, SoundCue>;

/** The Executive's rooftop platforms (rooftop.ts). */
export const ROOFTOP_SOUNDS = {
  fall: { id: 'sfx_crumble_fall' },
  shake: { id: 'sfx_crumble_shake' },
  restore: { id: 'sfx_platform_appear' },
} as const satisfies Record<string, SoundCue>;

const RUG_PULL: BossSoundTable = {
  intro: [{ id: 'sfx_rug_flutter', rate: 0.85 }],
  telegraph: {
    sweep: [{ id: 'sfx_rug_flutter' }],
    dust: [{ id: 'sfx_rug_flutter', rate: 0.9 }],
    drop: [{ id: 'sfx_rug_flutter', rate: 1.15, gainDb: -3 }],
    tassel_fan: [{ id: 'sfx_rug_flutter', rate: 1.3, gainDb: -3 }],
    loom_columns: [{ id: 'sfx_rug_snarl', rate: 1.2, gainDb: -4 }],
    fray_boomerang: [{ id: 'sfx_rug_whoosh', rate: 0.7, gainDb: -4 }],
  },
  release: {
    sweep: [{ id: 'sfx_rug_whoosh' }],
    drop: [{ id: 'sfx_enemy_dive' }],
  },
  loops: {},
  strikes: {
    tassel_fan: [{ id: 'sfx_rug_whoosh', rate: 1.3 }],
    loom_columns: [{ id: 'sfx_rug_slam', rate: 1.2 }],
    fray_boomerang: [{ id: 'sfx_rug_whoosh' }, { id: 'sfx_rug_whoosh', rate: 0.9, at: 0.5 }],
  },
  impacts: {
    slam: [{ id: 'sfx_rug_slam' }],
    dust_wave: [{ id: 'sfx_rug_whoosh', rate: 0.8 }],
    flop: [{ id: 'sfx_rug_slam', rate: 0.9 }],
  },
  weak: [],
  phase: [{ id: 'sfx_rug_snarl' }],
  finalBlow: [{ id: 'sfx_rug_unravel', delay: FINAL_SILENCE_FRAMES }],
};

const LIBRARY_DEMON: BossSoundTable = {
  // Rises from the book 30 frames into its intro (library_demon.ts intro()).
  intro: [{ id: 'sfx_demon_roar', rate: 0.8, gainDb: -3, delay: 30 }],
  telegraph: {
    ink_rain: [{ id: 'sfx_vent_warn', rate: 1.2 }],
    pages: [{ id: 'sfx_demon_pages' }],
    ink_wave: [{ id: 'sfx_shelf_rattle' }],
    ink_seals: [{ id: 'sfx_vent_warn', rate: 0.9 }],
    bookends: [{ id: 'sfx_shelf_rattle', rate: 0.8 }],
    quill_fall: [{ id: 'sfx_demon_pages', rate: 1.3, gainDb: -3 }],
  },
  release: {
    pages: [{ id: 'sfx_demon_pages' }],
  },
  loops: {},
  strikes: {
    ink_seals: [{ id: 'sfx_demon_splat', rate: 0.8 }],
    bookends: [{ id: 'sfx_demon_book_slam', rate: 0.8 }],
    quill_fall: [{ id: 'sfx_demon_pages', rate: 1.3 }],
  },
  impacts: {
    ink_drop: [{ id: 'sfx_demon_splat' }],
    slam: [{ id: 'sfx_demon_book_slam' }],
    wave: [{ id: 'sfx_demon_splat', rate: 0.7 }, { id: 'sfx_player_speed_whoosh', rate: 0.8 }],
    sink: [{ id: 'sfx_demon_book_slam', rate: 1.2, gainDb: -4 }],
  },
  weak: [],
  phase: [{ id: 'sfx_demon_roar' }],
  finalBlow: [{ id: 'sfx_demon_dissipate', delay: FINAL_SILENCE_FRAMES }],
};

const BROCCOLI_HEAD: BossSoundTable = {
  intro: [{ id: 'sfx_broc_rev' }],
  telegraph: {
    zip_low: [{ id: 'sfx_broc_rev' }],
    zip_high: [{ id: 'sfx_broc_rev', rate: 1.1 }],
    fakeout: [{ id: 'sfx_broc_rev' }],
    cans: [{ id: 'sfx_broc_can_clank', rate: 1.3, gainDb: -6 }],
    tornado: [{ id: 'sfx_broc_rev', rate: 1.2 }],
    sparks: [{ id: 'sfx_broc_can_clank', rate: 1.7, gainDb: -6 }],
    rail_burst: [{ id: 'sfx_broc_rev', rate: 0.8 }],
    wheelie: [{ id: 'sfx_broc_rev', rate: 1.4 }],
    board_drop: [{ id: 'sfx_broc_can_clank', rate: 0.8, gainDb: -4 }],
  },
  release: {
    zip_low: [{ id: 'sfx_broc_zip' }],
    zip_high: [{ id: 'sfx_broc_zip' }],
    fakeout: [{ id: 'sfx_broc_zip' }],
    tornado: [{ id: 'sfx_broc_zip' }],
  },
  loops: {
    tornado: { id: 'sfx_player_wind_loop', rate: 1.3 },
    sparks: { id: 'sfx_broc_sparks_loop' },
    rail_burst: { id: 'sfx_broc_sparks_loop', rate: 0.8 },
  },
  strikes: {
    wheelie: [{ id: 'sfx_broc_rev', rate: 1.4 }],
    // The board reaches the floor half-way along its route.
    board_drop: [{ id: 'sfx_broc_can_clank', rate: 0.6, at: 0.5 }],
  },
  impacts: {
    can_throw: [{ id: 'sfx_broc_can_throw' }],
    can_bounce: [{ id: 'sfx_broc_can_clank' }],
    can_split: [{ id: 'sfx_broc_can_throw', rate: 1.3 }],
  },
  // The hair fix (openPose ends in the comb pose just before the weak point opens).
  weak: [{ id: 'sfx_broc_comb' }],
  phase: [],
  phaseBurst: { id: 'sfx_broc_sparks_loop', frames: 40, phase: 2 },
  finalBlow: [{ id: 'sfx_broc_wipeout', delay: FINAL_SILENCE_FRAMES }],
};

const THE_EXECUTIVE: BossSoundTable = {
  intro: [{ id: 'sfx_exec_case_land', rate: 1.6, gainDb: -6 }],
  telegraph: {
    briefcase: [{ id: 'sfx_exec_case_land', rate: 1.6, gainDb: -8 }],
    double: [{ id: 'sfx_exec_case_land', rate: 1.6, gainDb: -8 }],
    storm: [{ id: 'sfx_exec_case_land', rate: 1.6, gainDb: -8 }],
    crash: [{ id: 'sfx_beam_warn' }],
    dash: [{ id: 'sfx_player_skid', rate: 1.3, gainDb: -6 }],
    arrow_slide: [{ id: 'sfx_beam_warn', rate: 0.8 }],
    closing_bell: [{ id: 'sfx_exec_bell', rate: 1.2, gainDb: -6 }],
    red_tape: [{ id: 'sfx_exec_throw', rate: 0.7, gainDb: -6 }],
    stamp: [{ id: 'sfx_exec_case_land', rate: 0.8, gainDb: -6 }],
    // Sub-telegraphs: each market-crash wave, and the cracks before the roof splits.
    crash_wave: [{ id: 'sfx_beam_warn', rate: 1.15 }],
    split: [{ id: 'sfx_exec_roof_split', rate: 1.15, gainDb: -4 }],
  },
  release: {},
  loops: {
    // The paper storm pushes from the moment its case lands.
    storm: { id: 'sfx_player_wind_loop', rate: 1.1, gainDb: -6, startOn: 'case_land' },
    dash: { id: 'sfx_player_skid', rate: 0.85, every: 12 },
    arrow_slide: { id: 'sfx_player_skid', rate: 0.85, every: 12, startOn: 'ride_land', stopOn: 'ride_end' },
  },
  strikes: {
    closing_bell: [{ id: 'sfx_exec_bell' }],
    red_tape: [{ id: 'sfx_exec_throw', rate: 0.8 }],
    // The stamp reaches the floor half-way along its route.
    stamp: [{ id: 'sfx_exec_case_land', rate: 0.7, at: 0.5 }],
  },
  impacts: {
    throw: [{ id: 'sfx_exec_throw' }],
    case_land: [{ id: 'sfx_exec_case_land' }],
    arrow_spawn: [{ id: 'sfx_enemy_dive' }],
    arrow_land: [{ id: 'sfx_exec_arrow_land' }],
    ride_land: [{ id: 'sfx_exec_arrow_land', rate: 0.8 }],
    ride_end: [],
    roof_break: [{ id: 'sfx_exec_roof_split', rate: 0.9 }],
  },
  // The phone check replaces the shared weak cue.
  weak: [{ id: 'sfx_exec_phone' }],
  ownWeakCue: true,
  phase: [],
  // Slow motion and the tie at the final hit: the tape stop lands at once.
  finalBlow: [{ id: 'sfx_exec_tape_stop' }],
  tapeStop: true,
};

/** Per-boss tables, keyed by the boss id (the scene id without `boss:`). */
export const BOSS_SOUNDS: Readonly<Record<string, BossSoundTable>> = {
  rug_pull: RUG_PULL,
  library_demon: LIBRARY_DEMON,
  broccoli_head: BROCCOLI_HEAD,
  the_executive: THE_EXECUTIVE,
};

/** Boss node name → table key. */
export const BOSS_AUDIO_KEYS: Readonly<Record<string, string>> = {
  RugPull: 'rug_pull',
  LibraryDemon: 'library_demon',
  BroccoliHead: 'broccoli_head',
  TheExecutive: 'the_executive',
};

const EMPTY_TABLE: BossSoundTable = { intro: [], telegraph: {}, release: {}, loops: {}, strikes: {}, impacts: {}, weak: [], phase: [], finalBlow: [] };

/** Every manifest id the tables name (the coverage tests read it). */
export function bossSoundIds(): string[] {
  const ids = new Set<string>();
  const cue = (c: { id: string }): void => void ids.add(c.id);
  const cues = (list: readonly SoundCue[]): void => list.forEach(cue);
  const lists = (rec: Record<string, readonly SoundCue[]>): void => Object.values(rec).forEach(cues);
  for (const v of Object.values(SHARED_BOSS_SOUNDS)) {
    if ('id' in v) cue(v as SoundCue);
    else lists(v as Record<string, SoundCue[]>);
  }
  for (const v of Object.values(ARENA_SOUNDS)) cue(v);
  for (const v of Object.values(ROOFTOP_SOUNDS)) cue(v);
  for (const t of Object.values(BOSS_SOUNDS)) {
    cues(t.intro);
    cues(t.weak);
    cues(t.phase);
    cues(t.finalBlow);
    lists(t.telegraph);
    lists(t.release);
    lists(t.strikes);
    lists(t.impacts);
    Object.values(t.loops).forEach(cue);
    if (t.phaseBurst) cue(t.phaseBurst);
  }
  return [...ids].sort();
}

/** One options object for every cue (Audio.play reads it at once and keeps nothing). */
const CUE_OPTS: PlayOptions = {};

/** Plays one cue now at world x (and y, for the distance rolloff); no delay handling. */
export function playCue(c: SoundCue, x: number | null, y?: number): void {
  CUE_OPTS.x = x ?? undefined;
  CUE_OPTS.y = x === null ? undefined : y;
  CUE_OPTS.rate = c.rate;
  CUE_OPTS.gainDb = c.gainDb;
  Audio.play(c.id, CUE_OPTS);
}

/** What BossAudio needs from a boss (the Boss class, or a fake in tests). */
export interface BossAudioSource {
  readonly name: string;
  readonly globalPosition: { readonly x: number; readonly y: number };
  readonly desperate: boolean;
  readonly hitTaken: Signal<[number]>;
  readonly phaseChanged: Signal<[number]>;
  readonly defeated: Signal;
  readonly exploded: Signal;
  readonly telegraphStarted: Signal<[string, number]>;
  readonly attackStarted: Signal<[string]>;
  readonly attackEnded: Signal<[string]>;
  readonly weakPointOpened: Signal;
  /** (key, world x, world y) */
  readonly soundCue: Signal<[string, number, number]>;
  /** (special id, world x, frames, world y) */
  readonly strikeSpawned: Signal<[string, number, number, number]>;
  currentTelegraph(): { readonly plan: { readonly id: string } } | null;
}

interface Pending {
  frames: number;
  cue: SoundCue;
  /** null: the boss's position when it plays. */
  x: number | null;
  y: number;
}

interface Sustain {
  attack: string;
  /** Its Audio.loop key (built once, not per tick). */
  key: string;
  cue: LoopCue;
  age: number;
  running: boolean;
}

/** Plays a boss's sounds from its signals (a child of the ArenaController). */
export class BossAudio extends Node {
  readonly key: string | null;
  readonly table: BossSoundTable;
  private readonly pending: Pending[] = [];
  /** Scratch for physicsProcess (reused: no allocation per tick). */
  private readonly due: Pending[] = [];
  private readonly loopOpts: LoopOptions = {};
  private sustains = new Map<string, Sustain>();
  private deflectWait = 0;
  private finished = false;

  constructor(readonly boss: BossAudioSource) {
    super('BossAudio');
    this.key = BOSS_AUDIO_KEYS[boss.name] ?? null;
    this.table = (this.key && BOSS_SOUNDS[this.key]) || EMPTY_TABLE;
  }

  override ready(): void {
    const b = this.boss;
    const owner = { owner: this };
    b.telegraphStarted.connect((id) => this.onTelegraph(id), owner);
    b.attackStarted.connect((id) => this.onAttackStarted(id), owner);
    b.attackEnded.connect((id) => this.endSustain(id), owner);
    b.weakPointOpened.connect(() => this.onWeakOpen(), owner);
    b.hitTaken.connect(() => this.onHit(), owner);
    b.phaseChanged.connect((n) => this.onPhase(n), owner);
    b.defeated.connect(() => this.onDefeated(), owner);
    b.exploded.connect(() => Audio.director.bossExploded(), owner);
    b.soundCue.connect((key, x, y) => this.onImpact(key, x, y), owner);
    b.strikeSpawned.connect((id, x, frames, y) => this.onStrike(id, x, frames, y), owner);
  }

  /** The fight starts: intro sting and theme (director), gate slam, the boss's intro layer. */
  engage(gateX: number, gateY?: number): void {
    Audio.director.bossIntro();
    playCue(ARENA_SOUNDS.gateSlam, gateX, gateY);
    this.queue(this.table.intro, null);
  }

  /** The exit gates open after the explosions. */
  gateOpen(x: number, y?: number): void {
    playCue(ARENA_SOUNDS.gateOpen, x, y);
  }

  /** A ticket refill drops at (x, y). */
  refill(x: number, y?: number): void {
    playCue(ARENA_SOUNDS.refill, x, y);
  }

  /** Plays `cues` at (x, y) (x null = the boss's position when each plays), now or after their delay. */
  private queue(cues: readonly SoundCue[], x: number | null, y = 0, extraDelay = 0): void {
    for (const c of cues) {
      const frames = (c.delay ?? 0) + extraDelay;
      if (frames > 0) this.pending.push({ frames, cue: c, x, y });
      else if (x !== null) playCue(c, x, y);
      else {
        const at = this.boss.globalPosition;
        playCue(c, at.x, at.y);
      }
    }
  }

  /** Plays `cues` where the boss is now (delayed ones too: they stay at this spot). */
  private queueAtBoss(cues: readonly SoundCue[]): void {
    const at = this.boss.globalPosition;
    this.queue(cues, at.x, at.y);
  }

  private onTelegraph(id: string): void {
    if (this.finished) return;
    // An attack's telegraph sets currentTelegraph() before it emits; a sub-telegraph does not.
    const sub = this.boss.currentTelegraph()?.plan.id !== id;
    const at = this.boss.globalPosition;
    playCue(sub ? SHARED_BOSS_SOUNDS.subTelegraph : SHARED_BOSS_SOUNDS.telegraph, at.x, at.y);
    this.queue(this.table.telegraph[id] ?? [], at.x, at.y);
  }

  private onAttackStarted(id: string): void {
    if (this.finished) return;
    this.queueAtBoss(this.table.release[id] ?? []);
    const loop = this.table.loops[id];
    if (loop) this.startSustain(id, loop, !loop.startOn);
  }

  private onImpact(key: string, x: number, y: number): void {
    if (this.finished && key !== 'explode' && key !== 'explode_big') return;
    if (key === 'deflect') {
      if (this.deflectWait > 0) return;
      this.deflectWait = DEFLECT_COOLDOWN;
    }
    this.queue(this.table.impacts[key] ?? SHARED_BOSS_SOUNDS.impacts[key] ?? [], x, y);
    for (const s of this.sustains.values()) {
      if (!s.running && s.cue.startOn === key) {
        s.running = true;
        s.age = 0;
      } else if (s.running && s.cue.stopOn === key) this.endSustain(s.attack);
    }
  }

  private onStrike(id: string, x: number, frames: number, y: number): void {
    if (this.finished) return;
    for (const c of this.table.strikes[id] ?? []) {
      const delay = Math.round((c.at ?? 0) * Math.max(0, frames - 1));
      this.queue([c], x, y, delay);
    }
  }

  private onWeakOpen(): void {
    if (this.finished) return;
    const at = this.boss.globalPosition;
    if (!this.table.ownWeakCue) playCue(SHARED_BOSS_SOUNDS.weakOpen, at.x, at.y);
    this.queue(this.table.weak, at.x, at.y);
  }

  private onHit(): void {
    // Nothing runs while the weak point is open; anything still sounding stops on the hit.
    this.stopSustains();
    const at = this.boss.globalPosition;
    playCue(SHARED_BOSS_SOUNDS.hit, at.x, at.y);
  }

  private onPhase(n: number): void {
    const desperate = this.boss.desperate;
    Audio.director.bossPhase(n, desperate);
    if (this.finished) return;
    this.queue(this.table.phase, null, 0, PHASE_LAYER_DELAY);
    if (desperate && n >= 3) {
      const at = this.boss.globalPosition;
      playCue(SHARED_BOSS_SOUNDS.desperation, at.x, at.y);
    }
    const burst = this.table.phaseBurst;
    if (burst && burst.phase === n) this.startSustain(`phase${n}`, burst, true);
  }

  private onDefeated(): void {
    this.finished = true;
    this.stopSustains();
    this.pending.length = 0;
    Audio.director.bossFinalBlow();
    if (this.table.tapeStop) Audio.director.tapeStop();
    // Near-silence, then the final blow (and the boss's own final sound) as the explosions resume.
    this.queue([SHARED_BOSS_SOUNDS.finalBlow, ...this.table.finalBlow], null);
  }

  private startSustain(attack: string, cue: LoopCue, running: boolean): void {
    this.sustains.set(attack, { attack, key: this.loopKey(attack), cue, age: 0, running });
  }

  private loopKey(attack: string): string {
    return `boss:${this.key ?? this.boss.name}:${attack}`;
  }

  private endSustain(attack: string): void {
    const s = this.sustains.get(attack);
    if (!s) return;
    this.sustains.delete(attack);
    if (!s.cue.every) Audio.stopLoop(s.key, 0.15);
  }

  private stopSustains(): void {
    // Deleting the entry being visited is safe in a Map iteration.
    for (const attack of this.sustains.keys()) this.endSustain(attack);
  }

  override physicsProcess(): void {
    if (this.deflectWait > 0) this.deflectWait -= 1;
    if (this.pending.length === 0 && this.sustains.size === 0) return;
    const at = this.boss.globalPosition;
    const x = at.x;
    const y = at.y;
    if (this.pending.length > 0) {
      // In place: keep the waiting cues, collect the due ones, then play them.
      const pending = this.pending;
      const due = this.due;
      let kept = 0;
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i]!;
        p.frames -= 1;
        if (p.frames > 0) pending[kept++] = p;
        else due.push(p);
      }
      pending.length = kept;
      for (let i = 0; i < due.length; i++) {
        const p = due[i]!;
        if (p.x === null) playCue(p.cue, x, y);
        else playCue(p.cue, p.x, p.y);
      }
      due.length = 0;
    }
    for (const s of this.sustains.values()) {
      if (!s.running) continue;
      const c = s.cue;
      if (c.frames !== undefined && s.age >= c.frames) {
        this.endSustain(s.attack);
        continue;
      }
      if (c.every) {
        if (s.age % c.every === 0) playCue(c, x, y);
      } else {
        // Called every tick: the loop starts once its file is ready, then follows the boss.
        const o = this.loopOpts;
        o.rate = c.rate;
        o.gainDb = c.gainDb;
        o.x = x;
        o.y = y;
        Audio.loop(s.key, c.id, o).setPos(x, y);
      }
      s.age += 1;
    }
  }

  override exitTree(): void {
    this.stopSustains();
    this.pending.length = 0;
  }
}
