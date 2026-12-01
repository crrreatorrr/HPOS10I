// A short line over gameplay. It does not pause the run and it does not take
// the jump: after a brief grace, jump or accept dismisses the words and the
// player still jumps. It also dismisses itself.

import { Input } from '../../runtime/input';
import type { Gfx } from '../../runtime/gfx';
import { fontFor, COLORS, drawText, lineHeight, drawPanel, UiLayer } from '../common/theme';
import type { StoryLine } from '../../story/lines';
import { Rect2 } from '../../runtime/vec2';

const WIDTH = 390;
const TOP = 46;

export class StoryOverlay extends UiLayer {
  private lines: StoryLine[] = [];
  private left = 0;
  private grace = 0;

  constructor() {
    super('StoryOverlay', 40);
  }

  current(): readonly StoryLine[] {
    return this.lines;
  }

  show(lines: StoryLine[], seconds: number): void {
    this.lines = lines.filter((line) => line.text !== '');
    this.left = seconds;
    this.grace = 0.2;
  }

  clear(): void {
    this.lines = [];
    this.left = 0;
  }

  override process(delta: number): void {
    if (this.lines.length === 0) return;
    this.left -= delta;
    this.grace -= delta;
    if (this.left <= 0) {
      this.clear();
      return;
    }
    if (this.grace <= 0 && (Input.isActionJustPressed('jump') || Input.isActionJustPressed('ui_accept'))) this.clear();
  }

  protected override paint(g: Gfx): void {
    if (this.lines.length === 0) return;
    const wrapped = this.wrapped();
    const lh = lineHeight('outline');
    const h = wrapped.length * lh + 8;
    const panel = new Rect2(Math.floor((424 - WIDTH) / 2) - 6, TOP, WIDTH + 12, h);
    drawPanel(g, panel);
    let y = TOP + 4;
    for (const row of wrapped) {
      drawText(g, row.text, panel.x, y, 'outline', {
        align: 'center',
        width: panel.w,
        color: row.speaker ? COLORS.gold : COLORS.soft,
      });
      y += lh;
    }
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
      for (const text of font.wrap(line.text, WIDTH)) rows.push({ speaker: false, text });
    }
    return rows;
  }
}
