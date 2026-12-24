// The one question about progress made before signing in (HubClient.importOffer): add this browser's
// to the account, not mine, or later. The words are the SDK's, the same in every game. The title owns
// it (zone_select.ts), so it can never come up in an act or while one starts. LATER has the focus and
// stores nothing: it is asked again on the next visit. On a phone held upright it waits: nobody can read it.

import { Audio } from '../../core/audio';
import { HubClient } from '../../hub/hub_client';
import { importWords, type ImportOffer } from '../../hub/sdk_next';
import { Color } from '../../runtime/color';
import { Fonts } from '../../runtime/font';
import type { Gfx } from '../../runtime/gfx';
import type { InputEventLike } from '../../runtime/node';
import { Signal } from '../../runtime/signal';
import { VIEW_H, VIEW_W } from '../../runtime/tree';
import { Rect2 } from '../../runtime/vec2';
import { MenuList } from '../common/menu';
import { drawCentered, drawPanel, drawText, UiLayer } from '../common/theme';
import { Display } from '../display';

/** The title is played by feel: a press meant for START never answers this. */
export const QUESTION_GRACE = 0.6;

const BACKDROP = new Color(0.02, 0.03, 0.09, 0.8);
const PANEL = new Rect2(32, 34, 360, 172);
const TEXT_Y = 70;
const LINE = 13;
/** As tall as a finger needs on the smallest phone. */
const BUTTON_H = 30;
const BUTTON_Y = 166;

export class ImportQuestion extends UiLayer {
  /** It came up, says something else, or went. The hub bar keeps its explanation out of the way (hub_chrome.ts). */
  static readonly changed = new Signal();
  private static asking: ImportQuestion | null = null;

  /** The question, or what became of its answer, is on the screen. */
  static onScreen(): boolean {
    return ImportQuestion.asking !== null;
  }

  menu = new MenuList();
  /** What the panel says. */
  text = '';
  private offer: ImportOffer | null = null;
  private open = false;

  constructor() {
    super('ImportQuestion', 20);
    this.visible = false;
  }

  isOpen(): boolean {
    return this.open;
  }

  override exitTree(): void {
    if (this.open) this.close();
  }

  /** The title calls this every frame. True while the question has the controls; it opens only when `mayOpen`. */
  step(delta: number, mayOpen: boolean): boolean {
    // "Turn your device" (rotate_hint.ts) is over the title and takes every tap.
    const covered = Display.isTouch && Display.isPortrait();
    if (!this.open) {
      if (!mayOpen || covered || !HubClient.importOffer || HubClient.leaving) return false;
      this.ask(HubClient.importOffer);
    } else if (this.offer && HubClient.importOffer !== this.offer) {
      // Signed out meanwhile: there is no account to add to.
      this.close();
      return true;
    }
    // Turned back, it waits its first moment again: the player has only now got it in view.
    if (covered) this.menu.reset(this.menu.focus);
    this.menu.update(delta);
    return true;
  }

  handleEvent(ev: InputEventLike): void {
    this.menu.handleEvent(ev);
  }

  private ask(offer: ImportOffer): void {
    this.offer = offer;
    const { question, accept, decline, later } = importWords();
    this.show(question(offer), [
      [accept.toUpperCase(), 96, () => void this.add()],
      [decline.toUpperCase(), 96, () => this.leave('not_mine')],
      [later.toUpperCase(), 128, () => this.leave('later')],
    ]);
  }

  private async add(): Promise<void> {
    this.offer = null;
    this.show('Adding...', []);
    const result = await HubClient.answerImport('add').catch(() => null);
    if (!this.open) return; // the title is gone
    this.show(importWords()[result ?? 'failed'], [['OK', 96, () => this.close()]]);
  }

  private leave(answer: 'not_mine' | 'later'): void {
    void HubClient.answerImport(answer);
    this.close();
  }

  private close(): void {
    this.offer = null;
    this.open = false;
    this.visible = false;
    ImportQuestion.asking = null;
    ImportQuestion.changed.emit();
  }

  /** The last button is the harmless one: it has the focus, and Esc or B presses it. */
  private show(text: string, buttons: [string, number, () => void][]): void {
    this.text = text;
    this.open = true;
    this.visible = true;
    ImportQuestion.asking = this;
    ImportQuestion.changed.emit();
    const gap = 8;
    let x = (VIEW_W - buttons.reduce((w, b) => w + b[1] + gap, -gap)) / 2;
    const items = buttons.map(([label, w, onSelect]) => {
      const rect = new Rect2(x, BUTTON_Y, w, BUTTON_H);
      x += w + gap;
      return { label, rect, onSelect };
    });
    const last = buttons[buttons.length - 1]?.[2];
    this.menu = new MenuList(items, {
      grace: QUESTION_GRACE,
      onCancel: last ?? null,
      links: (i, d) => (i + (d === 'left' || d === 'up' ? items.length - 1 : 1)) % items.length,
    });
    this.menu.reset(items.length - 1);
    if (items.length) Audio.play('ui_menu_move');
  }

  protected override paint(g: Gfx): void {
    if (!this.open) return;
    g.rect(0, 0, VIEW_W, VIEW_H, BACKDROP);
    drawPanel(g, PANEL);
    drawCentered(g, 'YOUR PROGRESS', PANEL.y + 8, 'title');
    // Capitals: the small font's lower-case x is a times sign.
    Fonts.small.wrap(this.text.toUpperCase(), PANEL.w - 32).forEach((line, i) => {
      drawText(g, line, PANEL.x, TEXT_Y + i * LINE, 'label', { align: 'center', width: PANEL.w });
    });
    this.menu.draw(g);
  }
}
