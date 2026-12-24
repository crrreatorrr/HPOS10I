// In-level HUD, added by LevelRoot (LevelHooks.hud): SCORE, TIME and TICKETS
// top-left in the classic chunky gold labels, lives bottom-left with Sproto's
// head, and small power-up indicators beside the counters (shield, speed
// shoes and invincibility with the seconds left) read from the player in
// group 'player'.
//
// Data comes from GameState: its tickets/score/lives signals, and
// GameState.levelTime for the clock (read every frame). At 0 tickets the
// TICKETS counter flashes red: the next hit costs a life. In an act's last
// minute the TIME counter flashes red too, and at 10:00 (GameState.timeOver)
// the clock stops and TIME OVER shows in the middle of the screen. In touch mode the
// lives box moves under the counters so the on-screen pad does not cover it.
// Under the counters it draws the speed lines (speed_lines.ts), and near the
// bottom of the screen the teaching prompt a PromptZone asked for (Prompts);
// in touch mode it keeps between the pad and JUMP, on two lines if need be.
// Over it, while an attempt begins, whose ghost is raced when the player chose
// a rival (src/ui/rivals/race_words.ts).
//
// Sound: `ui_hurry` once as the act clock enters its last minute (9:00) and
// every second from 9:50 (hurryTick), and a quieter, higher one each second a
// power-up's last 3 seconds count down; `ui_blip_narrator` when a teaching
// prompt appears.

import { Audio } from '../../core/audio';
import { GameState, TIME_LIMIT } from '../../core/game_state';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { VIEW_W } from '../../runtime/tree';
import { Vec2 } from '../../runtime/vec2';
import type { Player } from '../../player/player';
import { PixelArt } from '../common/pixel_art';
import { COLORS, drawText, fontFor, lineHeight, UiLayer } from '../common/theme';
import { Display } from '../display';
import { Prompts } from '../../core/prompts';
import { Input } from '../../runtime/input';
import { drawCentered } from '../common/theme';
import { startLine } from '../rivals/race_words';
import { touchLayout } from '../touch_controls/layout';
import { promptLine } from './prompt_line';
import { SpeedLines } from './speed_lines';

/** Seconds per on/off cycle of the 0-ticket warning flash. */
export const FLASH_PERIOD = 0.5;
export const WARNING_COLOR = COLORS.warning;
export const MAX_SCORE_SHOWN = 9_999_999;
export const MAX_LIVES_SHOWN = 99;
/** Where the lives box goes when the touch pad sits in the bottom-left corner. */
export const TOUCH_LIVES_POSITION = new Vec2(3, 44);
export const DESKTOP_LIVES_POSITION = new Vec2(6, 216);
/** Power-up row: right of the counters, under the sound hint band. */
export const POWER_UPS_POSITION = new Vec2(142, 18);
const POWER_UP_STEP = 30;
/** Right edge of the HUD's top rows (counters, then up to three power-ups): overlays keep right of it. */
export const HUD_RIGHT_X = POWER_UPS_POSITION.x + 3 * POWER_UP_STEP;
/** The teaching prompt's line (the last one, when it takes two). */
export const PROMPT_Y = 196;
/** Who is raced (race_words.ts): over the prompt's two lines, for the first seconds of an attempt. */
export const RACE_Y = 171;
export const RACE_SECONDS = 5;
/** The TIME counter flashes for the last minute before time over. */
export const TIME_WARN_SECONDS = 60;
/** Where TIME OVER is drawn (title style, centred). */
export const TIME_OVER_Y = 96;
/** Timers flash in their last seconds. */
const POWER_UP_WARN_SECONDS = 3;
/** The hurry sound ticks every second over the act clock's last this many seconds. */
export const HURRY_COUNTDOWN_SECONDS = 10;

/**
 * True when the act clock's whole second went from `prev` to `now` into a hurry
 * tick: entering the last minute (9:00), or any second from 9:50 to 9:59.
 */
export function hurryTick(prev: number, now: number): boolean {
  if (now <= prev || now >= TIME_LIMIT) return false;
  const lastMinute = TIME_LIMIT - TIME_WARN_SECONDS;
  return (prev < lastMinute && now >= lastMinute) || now >= TIME_LIMIT - HURRY_COUNTDOWN_SECONDS;
}

/** True when a power-up's whole seconds left went to a new value in its last seconds (1–3). */
export function powerUpLowTick(prev: number | undefined, now: number): boolean {
  return now > 0 && now <= POWER_UP_WARN_SECONDS && now !== prev;
}

export interface PowerUpView {
  kind: 'shield' | 'speed_shoes' | 'invincibility';
  /** Whole seconds left (0 for the shield, which has no timer). */
  seconds: number;
}

export class Hud extends UiLayer {
  livesPosition = DESKTOP_LIVES_POSITION;
  scoreText = '0';
  timeText = '0:00';
  ticketsText = '0';
  livesText = 'x 3';

  private shownSeconds = -1;
  private flashClock = 0;
  private warningLit = false;
  private timeWarnLit = false;
  private clock = 0;
  /** The act clock's whole second at the last hurry check. */
  private hurrySecond = 0;
  /** Power-up seconds left at the last check, per kind. */
  private readonly powerUpSeconds = new Map<PowerUpView['kind'], number>();
  readonly speedLines = new SpeedLines();

  constructor() {
    super('HUD', 10);
  }

  override enterTree(): void {
    this.placeLivesBox(Display.isTouch);
    Display.touchModeChanged.connect(this.onTouchMode, { owner: this });
    GameState.ticketsChanged.connect(this.onTickets, { owner: this });
    GameState.scoreChanged.connect(this.onScore, { owner: this });
    GameState.livesChanged.connect(this.onLives, { owner: this });
    Prompts.shown.connect(this.onPrompt, { owner: this });
    this.hurrySecond = Math.floor(GameState.levelTime);
    this.onTickets(GameState.tickets);
    this.onScore(GameState.score);
    this.onLives(GameState.lives);
    this.updateTime();
  }

  override exitTree(): void {
    Display.touchModeChanged.disconnect(this.onTouchMode);
    GameState.ticketsChanged.disconnect(this.onTickets);
    GameState.scoreChanged.disconnect(this.onScore);
    GameState.livesChanged.disconnect(this.onLives);
    Prompts.shown.disconnect(this.onPrompt);
  }

  override process(delta: number): void {
    this.clock += delta;
    this.speedLines.update(delta, this.isInsideTree() ? this.tree.getFirstNodeInGroup<Player>('player') : null);
    Prompts.tick(delta);
    this.updateTime();
    this.flashClock = (this.flashClock + delta) % FLASH_PERIOD;
    this.updateWarning();
    this.updateHurrySounds();
  }

  /** The last-minute ticks of the act clock and the power-up countdown ticks. */
  private updateHurrySounds(): void {
    const second = Math.floor(GameState.levelTime);
    if (second !== this.hurrySecond) {
      if (GameState.timerRunning && !GameState.timeOver && this.hasTimeLimit() && hurryTick(this.hurrySecond, second)) Audio.play('ui_hurry');
      this.hurrySecond = second;
    }
    const seen = new Set<PowerUpView['kind']>();
    for (const p of this.powerUps()) {
      seen.add(p.kind);
      if (powerUpLowTick(this.powerUpSeconds.get(p.kind), p.seconds)) Audio.play('ui_hurry', { rate: 1.3, gainDb: -6 });
      this.powerUpSeconds.set(p.kind, p.seconds);
    }
    for (const kind of [...this.powerUpSeconds.keys()]) if (!seen.has(kind)) this.powerUpSeconds.delete(kind);
  }

  private readonly onPrompt = (): void => {
    Audio.play('ui_blip_narrator');
  };

  /** "m:ss". Minutes keep counting past 9 (10:00, 11:30, ...). */
  static formatTime(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  static formatScore(score: number): string {
    return String(Math.min(Math.max(Math.trunc(score), 0), MAX_SCORE_SHOWN));
  }

  static formatLives(lives: number): string {
    return `x ${Math.min(Math.max(Math.trunc(lives), 0), MAX_LIVES_SHOWN)}`;
  }

  /** The teaching prompt on show ('' = none), worded for the device in use. */
  promptText(): string {
    if (Prompts.current === '') return '';
    return promptLine(Prompts.current, Display.isTouch ? 'touch' : Input.lastDevice);
  }

  /** Where the teaching prompt goes: its lines, the box they are centred in, and the first line's y. */
  promptBox(): { lines: string[]; x: number; width: number; y: number } {
    const text = this.promptText();
    const box = this.lineBox();
    const lines = Display.isTouch ? fontFor('outline').wrap(text, box.width) : [text];
    return { lines, ...box, y: PROMPT_Y - (lines.length - 1) * lineHeight('outline') };
  }

  /** Between which x a line near the bottom is centred: clear of the touch controls. */
  private lineBox(): { x: number; width: number } {
    if (!Display.isTouch) return { x: 0, width: VIEW_W };
    const [left, right] = touchLayout().clear;
    return { x: left, width: right - left };
  }

  /** Whose ghost this attempt races, while it begins ('' = nothing to say). */
  raceText(): string {
    return GameState.attemptTime < RACE_SECONDS ? startLine(this.lineBox().width) : '';
  }

  /** True while the TICKETS counter is drawn in the warning colour. */
  isWarningLit(): boolean {
    return this.warningLit;
  }

  /** The power-ups the player has right now, in display order. */
  powerUps(): PowerUpView[] {
    const player = this.isInsideTree() ? this.tree.getFirstNodeInGroup<Player>('player') : null;
    const moves = player?.moves;
    if (!moves) return [];
    const out: PowerUpView[] = [];
    if (moves.shield) out.push({ kind: 'shield', seconds: 0 });
    if (moves.speedShoesFrames > 0) out.push({ kind: 'speed_shoes', seconds: Math.ceil(moves.speedShoesFrames / 60) });
    if (moves.invincibilityFrames > 0) out.push({ kind: 'invincibility', seconds: Math.ceil(moves.invincibilityFrames / 60) });
    return out;
  }

  private readonly onTouchMode = (touch: boolean): void => this.placeLivesBox(touch);

  private placeLivesBox(touch: boolean): void {
    this.livesPosition = touch ? TOUCH_LIVES_POSITION : DESKTOP_LIVES_POSITION;
  }

  private updateTime(): void {
    const seconds = Math.floor(GameState.levelTime);
    if (seconds !== this.shownSeconds) {
      this.shownSeconds = seconds;
      this.timeText = Hud.formatTime(GameState.levelTime);
    }
  }

  private updateWarning(): void {
    const lit = this.flashClock < FLASH_PERIOD * 0.5;
    this.warningLit = GameState.tickets === 0 && lit;
    // Only on a running act clock (boss arenas and menus have no time limit) or once it ran out.
    const lastMinute = GameState.timerRunning && this.hasTimeLimit() && GameState.levelTime >= TIME_LIMIT - TIME_WARN_SECONDS;
    this.timeWarnLit = GameState.timeOver || (lastMinute && lit);
  }

  /** True when the scene runs an act clock that can run out (LevelRoot adds a TimeLimit node to acts). */
  private hasTimeLimit(): boolean {
    return this.isInsideTree() && this.tree.currentScene?.getNodeOrNull('TimeLimit') != null;
  }

  /** True while the TIME counter is drawn in the warning colour. */
  isTimeWarningLit(): boolean {
    return this.timeWarnLit;
  }

  private readonly onTickets = (value: number): void => {
    this.ticketsText = String(value);
    if (value === 0) this.flashClock = 0; // light up at once, then blink
    this.updateWarning();
  };

  private readonly onScore = (value: number): void => {
    this.scoreText = Hud.formatScore(value);
  };

  private readonly onLives = (value: number): void => {
    this.livesText = Hud.formatLives(value);
  };

  protected override paint(g: Gfx): void {
    this.speedLines.paint(g);
    // Counters (offsets from hud.tscn).
    drawText(g, 'SCORE', 18, 5, 'hudLabel');
    drawText(g, this.scoreText, 74, 5, 'hudValue', { align: 'right', width: 62 });
    const timeWarn = this.timeWarnLit ? WARNING_COLOR : null;
    if (timeWarn) drawText(g, 'TIME', 18, 17, 'hudValue', { color: timeWarn });
    else drawText(g, 'TIME', 18, 17, 'hudLabel');
    drawText(g, this.timeText, 74, 17, 'hudValue', { align: 'right', width: 62, color: timeWarn });
    PixelArt.ticket(g, 3, 30);
    const warn = this.warningLit ? WARNING_COLOR : null;
    if (warn) {
      // The gold label is baked; tint it by drawing the plain bold font in red over it.
      drawText(g, 'TICKETS', 18, 29, 'hudValue', { color: warn });
    } else {
      drawText(g, 'TICKETS', 18, 29, 'hudLabel');
    }
    drawText(g, this.ticketsText, 74, 29, 'hudValue', { align: 'right', width: 62, color: warn });
    // Lives.
    const l = this.livesPosition;
    PixelArt.sprotoHead(g, l.x, l.y + 1);
    drawText(g, 'SPROTO', l.x + 19, l.y, 'outline', { color: COLORS.gold });
    drawText(g, this.livesText, l.x + 19, l.y + 8, 'hudValue');
    this.paintPowerUps(g);
    if (GameState.timeOver) drawCentered(g, 'TIME OVER', TIME_OVER_Y, 'title');
    if (this.promptText() !== '') {
      // Fades out over its last half second.
      const alpha = Math.min(1, Prompts.secondsLeft / 0.5);
      const { lines, x, width, y } = this.promptBox();
      lines.forEach((line, i) => drawText(g, line, x, y + i * lineHeight('outline'), 'outline', { align: 'center', width, alpha }));
    }
    const race = this.raceText();
    if (race !== '') {
      const { x, width } = this.lineBox();
      const alpha = Math.min(1, (RACE_SECONDS - GameState.attemptTime) / 0.5);
      drawText(g, race, x, RACE_Y, 'outline', { align: 'center', width, color: COLORS.gold, alpha });
    }
  }

  private paintPowerUps(g: Gfx): void {
    let x = POWER_UPS_POSITION.x;
    const y = POWER_UPS_POSITION.y;
    for (const p of this.powerUps()) {
      const lowFlash = p.seconds > 0 && p.seconds <= POWER_UP_WARN_SECONDS && this.clock % 0.4 < 0.2;
      if (!lowFlash) {
        if (p.kind === 'shield') PixelArt.shield(g, x, y);
        else if (p.kind === 'speed_shoes') PixelArt.shoe(g, x, y);
        else PixelArt.star(g, x, y);
      }
      if (p.seconds > 0) drawText(g, String(p.seconds), x + 11, y, 'hudValue', { color: p.seconds <= POWER_UP_WARN_SECONDS ? WARNING_COLOR : Color.WHITE });
      x += p.seconds > 0 ? POWER_UP_STEP : 14;
    }
  }
}
