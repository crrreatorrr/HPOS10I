// A short line over gameplay. It does not pause the run and it does not take
// the jump: after a brief grace, jump or accept dismisses the words and the
// player still jumps. It also dismisses itself. Lines draw whole, so one
// voice blip plays as they appear, keyed by the speaker's family. A boss's
// intro goes line by line along the bottom, under the arena floor, so it never
// covers the boss, whose fight already runs.

import { Audio } from '../../core/audio';
import { Input } from '../../runtime/input';
import type { Gfx } from '../../runtime/gfx';
import { fontFor, COLORS, drawText, lineHeight, drawPanel, UiLayer } from '../common/theme';
import type { StoryLine } from '../../story/lines';
import { Display } from '../display';
import { touchLayout } from '../touch_controls/layout';
import { VIEW_H } from '../../runtime/tree';
import { Rect2 } from '../../runtime/vec2';

const WIDTH = 390;
const TOP = 46;
/** The low panel, left to right: beside the lives box (in touch mode: between the pad and JUMP). */
const LOW_X = [70, 420] as const;
const PAD_X = 6;
const PAD_Y = 4;
/** Where the low panel starts: just under the arena floor (y 192); a tall one keeps to the screen. */
const LOW_TOP = 196;
const LOW_PAD_Y = 2;

export type SpeakerFamily = 'hero' | 'boss' | 'narrator';

/** The heroes' names; '' is the unnamed Voice (and cards); every other name is a boss or villain. */
const HEROES: Readonly<Record<string, number>> = { SPROTO: 1, NOBU: 0.85 };

export function speakerFamily(speaker: string): SpeakerFamily {
  if (speaker === '') return 'narrator';
  return speaker in HEROES ? 'hero' : 'boss';
}

export interface Blip {
  id: 'ui_blip_hero' | 'ui_blip_boss' | 'ui_blip_narrator';
  rate: number;
}

/** The blip for a group of lines shown at once: the first named speaker's family (NOBU is the hero blip lower). Null for no lines. */
export function blipFor(lines: readonly StoryLine[]): Blip | null {
  const shown = lines.filter((line) => line.text !== '');
  if (shown.length === 0) return null;
  const speaker = shown.find((line) => line.speaker !== '')?.speaker ?? '';
  const family = speakerFamily(speaker);
  if (family === 'hero') return { id: 'ui_blip_hero', rate: HEROES[speaker] ?? 1 };
  return { id: family === 'boss' ? 'ui_blip_boss' : 'ui_blip_narrator', rate: 1 };
}

/** The boss defeat line's blip: under the explosions, not on top of them (SOUND_MAP.md). */
export const DEFEAT_BLIP_DB = -6;

/** Plays the blip for lines that just appeared (nothing for none), `gainDb` relative to the entry. */
export function playBlip(lines: readonly StoryLine[], gainDb = 0): void {
  const blip = blipFor(lines);
  if (blip) Audio.play(blip.id, gainDb === 0 ? { rate: blip.rate } : { rate: blip.rate, gainDb });
}

export class StoryOverlay extends UiLayer {
  private lines: StoryLine[] = [];
  private left = 0;
  private grace = 0;
  /** Lines still to come, each shown alone for `each` seconds (showLow). */
  private queue: StoryLine[] = [];
  private each = 0;
  private low = false;

  constructor() {
    super('StoryOverlay', 40);
  }

  current(): readonly StoryLine[] {
    return this.lines;
  }

  /** Shows `lines` for `seconds`; their blip plays `blipDb` relative to the entry (0 = as authored). */
  show(lines: StoryLine[], seconds: number, blipDb = 0): void {
    this.queue = [];
    this.low = false;
    this.lines = lines.filter((line) => line.text !== '');
    this.left = seconds;
    this.grace = 0.2;
    playBlip(this.lines, blipDb);
  }

  /** Shows the lines one after the other along the bottom, `seconds` each. */
  showLow(lines: StoryLine[], seconds: number): void {
    const [first, ...rest] = lines.filter((line) => line.text !== '');
    this.show(first ? [first] : [], seconds);
    this.queue = rest;
    this.each = seconds;
    this.low = true;
  }

  clear(): void {
    this.lines = [];
    this.queue = [];
    this.left = 0;
  }

  override process(delta: number): void {
    if (this.lines.length === 0) return;
    this.left -= delta;
    this.grace -= delta;
    if (this.left <= 0) {
      if (this.queue.length > 0) this.showLow(this.queue, this.each);
      else this.clear();
      return;
    }
    if (this.grace <= 0 && (Input.isActionJustPressed('jump') || Input.isActionJustPressed('ui_accept'))) this.clear();
  }

  protected override paint(g: Gfx): void {
    if (this.lines.length === 0) return;
    const lh = lineHeight('outline');
    const panel = this.panel();
    drawPanel(g, panel);
    let y = panel.y + (this.low ? LOW_PAD_Y : PAD_Y);
    for (const row of this.wrapped()) {
      drawText(g, row.text, panel.x, y, 'outline', {
        align: 'center',
        width: panel.w,
        color: row.speaker ? COLORS.gold : COLORS.soft,
      });
      y += lh;
    }
  }

  /** Where the lines on show are drawn. */
  panel(): Rect2 {
    const h = this.wrapped().length * lineHeight('outline') + (this.low ? LOW_PAD_Y : PAD_Y) * 2;
    const w = this.textWidth() + PAD_X * 2;
    if (this.low) return new Rect2(this.lowSpan()[0], Math.min(LOW_TOP, VIEW_H - h), w, h);
    return new Rect2(Math.floor((424 - WIDTH) / 2) - PAD_X, TOP, w, h);
  }

  private textWidth(): number {
    if (!this.low) return WIDTH;
    const [left, right] = this.lowSpan();
    return right - left - PAD_X * 2;
  }

  private lowSpan(): readonly [number, number] {
    return Display.isTouch ? touchLayout().clear : LOW_X;
  }

  private wrapped(): { speaker: boolean; text: string }[] {
    const font = fontFor('outline');
    const rows: { speaker: boolean; text: string }[] = [];
    let speaker = '';
    for (const line of this.lines) {
      if (line.speaker !== '' && line.speaker !== speaker) {
        speaker = line.speaker;
        rows.push({ speaker: true, text: line.speaker });
      }
      for (const text of font.wrap(line.text, this.textWidth())) rows.push({ speaker: false, text });
    }
    return rows;
  }
}
