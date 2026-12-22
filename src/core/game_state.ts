// Run-wide state: tickets, score, lives, checkpoint, emeralds and the current
// zone/act. UI listens to the signals; gameplay calls the methods.

import { Signal } from '../runtime/signal';
import type { Vec2 } from '../runtime/vec2';
import { Audio } from './audio';
import { Emeralds } from './emeralds';
import { RelicLoadout } from '../hub/relic_loadout';

export const START_LIVES = 3;
export const TICKETS_PER_LIFE = 100;
/** Seconds on the act clock before time over (10:00, like the classic games). */
export const TIME_LIMIT = 600;
/** Score for the 1st, 2nd, 3rd... enemy popped without touching the ground; the last value repeats. */
export const CHAIN_SCORES: readonly number[] = [100, 200, 400, 800, 1000];

class GameStateStore {
  readonly ticketsChanged = new Signal<[number]>();
  readonly scoreChanged = new Signal<[number]>();
  readonly livesChanged = new Signal<[number]>();
  readonly checkpointReached = new Signal<[Vec2]>();
  readonly levelCompleted = new Signal();
  /** A fresh attempt (startLevel), not a respawn. The hub client mints the earn id here. */
  readonly levelStarted = new Signal<[string, number]>();
  readonly emeraldWon = new Signal<[string, number]>();

  tickets = 0;
  score = 0;
  lives = START_LIVES;
  zoneId = '';
  act = 1;
  /**
   * The act clock the HUD shows: seconds, counted on physics ticks (so it
   * can't drift), stops while paused. A death or a checkpoint restart rewinds
   * it to the checkpoint's time.
   */
  levelTime = 0;
  timerRunning = false;
  /** The act clock reached TIME_LIMIT: it stopped there and this life ends (the HUD shows TIME OVER). */
  timeOver = false;
  /**
   * The honest clock of this attempt: every tick the act clock ran since
   * startLevel(), never rewound. Best times and ranks use it.
   */
  attemptTime = 0;
  /** False once this attempt had a death or a checkpoint restart. */
  cleanRun = true;
  /** Enemies popped since Sproto last touched the ground (the chain score). */
  chain = 0;
  checkpointPosition: Vec2 | null = null;
  checkpointTime = 0;
  /** The score at the act start and at the last checkpoint: RESTART ACT and RESTART go back to these. */
  private actScore = 0;
  private checkpointScore = 0;
  /**
   * Emeralds.key of every emerald won on this save. The hub save keeps them
   * (HubClient loads them at boot and saves each one won), so a new run
   * (resetGame) keeps them, like cleared acts.
   */
  emeralds = new Set<string>();
  emeraldJustWon = false;

  private nextTicketLife = TICKETS_PER_LIFE;
  private goldenLifeActs = new Set<string>();
  /** Item boxes that paid their score (and life) in this run: `zone:act:box`. */
  private paidBoxes = new Set<string>();

  /** Called by the game once per physics tick. */
  tick(delta: number): void {
    if (!this.timerRunning) return;
    this.levelTime += delta;
    this.attemptTime += delta;
  }

  /** The score for the next enemy of an air chain: 100, 200, 400, 800, then 1000 each. Counts it. */
  chainScore(): number {
    const score = CHAIN_SCORES[Math.min(this.chain, CHAIN_SCORES.length - 1)]!;
    this.chain += 1;
    return score;
  }

  /** Sproto touched the ground: the next pop starts a new chain. */
  resetChain(): void {
    this.chain = 0;
  }

  addTickets(amount: number): void {
    this.tickets += amount;
    while (this.tickets >= this.nextTicketLife) {
      this.nextTicketLife += TICKETS_PER_LIFE;
      this.addLife();
    }
    this.ticketsChanged.emit(this.tickets);
  }

  /** Empties the ticket counter and returns how many were lost (for scattering). */
  loseTickets(): number {
    const lost = this.tickets;
    this.tickets = 0;
    this.ticketsChanged.emit(this.tickets);
    return lost;
  }

  addScore(amount: number): void {
    this.score += amount;
    this.scoreChanged.emit(this.score);
  }

  addLife(): void {
    this.lives += 1;
    this.livesChanged.emit(this.lives);
    Audio.play('stg_one_up');
  }

  loseLife(): void {
    this.lives -= 1;
    this.livesChanged.emit(this.lives);
  }

  setCheckpoint(position: Vec2): void {
    this.checkpointPosition = position;
    this.checkpointTime = this.levelTime;
    this.checkpointScore = this.score;
    this.checkpointReached.emit(position);
  }

  /** A fresh act start (not a respawn). */
  startLevel(zoneId: string, act: number): void {
    // RESTART ACT: the 100-ticket life this act already gave does not come back, and the
    // score is the act start's again (its enemies are back and pay again).
    const sameAct = zoneId !== '' && zoneId === this.zoneId && act === this.act;
    this.zoneId = zoneId;
    this.act = act;
    this.emeraldJustWon = false;
    this.checkpointPosition = null;
    this.checkpointTime = 0;
    this.attemptTime = 0;
    this.cleanRun = true;
    if (sameAct) this.setScore(this.actScore);
    this.actScore = this.score;
    this.checkpointScore = this.score;
    this.resetLevelCounters(sameAct);
    this.levelStarted.emit(zoneId, act);
    this.grantGoldenLife();
  }

  /**
   * Respawn after a death, or the pause menu's RESTART: keeps the checkpoint.
   * The HUD clock goes back to the checkpoint's time; the attempt clock keeps
   * counting and the run is no longer clean. RESTART costs no life, so it passes
   * `free`: the 100-ticket life already given does not come back, and the score is
   * the checkpoint's again, so the same enemy does not pay twice. A death keeps the score.
   */
  restartFromCheckpoint(free = false): void {
    if (free) this.setScore(this.checkpointScore);
    this.resetLevelCounters(free);
    this.levelTime = this.checkpointTime;
    this.cleanRun = false;
  }

  /** Goal reached: stops the timer and wins the act's emerald (before levelCompleted). */
  completeLevel(): void {
    this.timerRunning = false;
    this.emeraldJustWon = false;
    if (Emeralds.isEmeraldAct(this.zoneId, this.act) && !this.hasEmerald(this.zoneId, this.act)) {
      this.emeralds.add(Emeralds.key(this.zoneId, this.act));
      this.emeraldJustWon = true;
      this.emeraldWon.emit(this.zoneId, this.act);
    }
    this.levelCompleted.emit();
  }

  hasEmerald(zoneId: string, act: number): boolean {
    return this.emeralds.has(Emeralds.key(zoneId, act));
  }

  emeraldCount(): number {
    return this.emeralds.size;
  }

  /** Adds saved emeralds (boot). Never removes one already won. */
  restoreEmeralds(keys: Iterable<string>): void {
    for (const key of keys) this.emeralds.add(key);
  }

  /**
   * Shows the emeralds of the save's current owner (the device, or a hub account once it
   * is known). Replaces the set; emeraldJustWon is kept, so a win's tally still shows it.
   */
  showSavedEmeralds(keys: Iterable<string>): void {
    this.emeralds = new Set(keys);
  }

  /** Forgets every emerald in memory (tests; a future "new save"). The save is not touched. */
  clearEmeralds(): void {
    this.emeralds.clear();
    this.emeraldJustWon = false;
  }

  resetGame(): void {
    this.goldenLifeActs.clear();
    this.paidBoxes.clear();
    this.score = 0;
    this.actScore = 0;
    this.checkpointScore = 0;
    this.lives = START_LIVES;
    this.zoneId = '';
    this.act = 1;
    this.checkpointPosition = null;
    this.emeraldJustWon = false;
    this.attemptTime = 0;
    this.cleanRun = true;
    this.resetLevelCounters();
    this.scoreChanged.emit(this.score);
    this.livesChanged.emit(this.lives);
  }

  /**
   * +1 life at an act start with Golden Sproto equipped, unranked. Once per act per run.
   * The hub calls it again when a pending visit settles mid-act.
   */
  grantGoldenLife(): void {
    if (this.zoneId === '') return;
    if (!RelicLoadout.resolve().extra_life) return;
    const key = `${this.zoneId}:${this.act}`;
    if (this.goldenLifeActs.has(key)) return;
    this.goldenLifeActs.add(key);
    this.addLife();
  }

  /** True when this item box already paid in this run. Sandboxes (no zone) always pay. */
  isBoxPaid(box: string): boolean {
    return this.paidBoxes.has(this.boxKey(box));
  }

  /**
   * Marks an item box as paid and adds its score; false when it already was. Once per act per
   * run, like the golden life, so a restart does not take the score back.
   */
  payBox(box: string, score = 0): boolean {
    if (this.isBoxPaid(box)) return false;
    this.actScore += score;
    this.checkpointScore += score;
    if (score > 0) this.addScore(score);
    if (this.zoneId !== '') this.paidBoxes.add(this.boxKey(box));
    return true;
  }

  private boxKey(box: string): string {
    return `${this.zoneId}:${this.act}:${box}`;
  }

  private setScore(score: number): void {
    if (score === this.score) return;
    this.score = score;
    this.scoreChanged.emit(this.score);
  }

  private resetLevelCounters(keepTicketLife = false): void {
    this.tickets = 0;
    if (!keepTicketLife) this.nextTicketLife = TICKETS_PER_LIFE;
    this.chain = 0;
    this.levelTime = 0;
    this.timerRunning = true;
    this.timeOver = false;
    this.ticketsChanged.emit(this.tickets);
  }
}

export const GameState = new GameStateStore();
