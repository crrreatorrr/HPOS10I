// The ITEMS page of the pause menu and of the title's settings: the player's items from other games
// that do something here, his title, and the items this game gives. One row an item: worn, owned or
// locked, with a line or two under the sheet that say what it does or how to get it. Choosing an owned
// item puts it on or takes it off, and the row changes once the hub has saved that. A title is chosen
// in the plaza: a game may change only its own slots. What this game gives has no use in it, so its
// row says WON HERE and the line says where it works.
//
// A list that did not load is never shown as an empty one: the page says so and offers TRY AGAIN.

import { Audio } from '../../core/audio';
import { GAME_ID } from '../../hub/hub_client';
import { earnedText, placesText } from '../../hub/sdk_next';
import { competitiveNow, isGivenHere, isNotDrawnYet, isTitle, Items, SLOT_TITLE, type WearResult } from '../../items/items';
import { usableHere, type ItemDef } from '../../items/sdk_items';
import { Fonts, type BitmapFont } from '../../runtime/font';
import { tree } from '../../runtime/tree';
import { Rect2 } from '../../runtime/vec2';
import { MenuList, type MenuItem } from '../common/menu';
import { Display } from '../display';
import { FOOTER_LINES, FOOTER_W, type SheetView } from '../ticket_press/press';

export const ITEMS_LABEL = 'ITEMS';
export const LOADING_HINT = 'ASKING THE HUB FOR YOUR ITEMS';
export const FAILED_HINT = 'YOUR ITEMS DID NOT LOAD. NOTHING IS LOST: TRY AGAIN.';
export const OLD_LIST_HINT = 'THE HUB DID NOT ANSWER. THIS IS THE LIST FROM BEFORE.';
/** Why a change was not saved, or is not known to be. */
export const REFUSED: Readonly<Record<Exclude<WearResult, 'saved'>, string>> = {
  not_owned: 'THE HUB SAYS YOU DO NOT HAVE THIS ITEM.',
  bad_slot: 'THE HUB SAYS THIS CAN NOT BE WORN HERE.',
  stale_seq: 'CHANGED ON ANOTHER DEVICE MEANWHILE. TRY AGAIN.',
  no_session: 'YOUR HUB VISIT ENDED. SIGN IN AGAIN TO CHANGE ITEMS.',
  too_many: 'TOO MANY CHANGES AT ONCE. WAIT A MOMENT.',
  not_saved: 'NOT SAVED: THE HUB DID NOT ANSWER. TRY AGAIN.',
  no_answer: 'THE HUB DID NOT ANSWER. IT MAY BE SAVED. TRY AGAIN.',
};

/** Seconds an item cannot be chosen after the list came up on its own: the press may be meant for the BACK that was there. */
const ARRIVAL_PAUSE = 0.5;

/** Room for the line under the page's name, a row and a touch box, in px. */
const CONTEXT_W = 184;
const ROW_W = 217;
const BOX_W = 113;

/** `text` and `tail` in `width` px: `text` is cut if need be, never `tail`. */
function fit(text: string, width: number, font: BitmapFont, tail = ''): string {
  return cutTo((t) => font.measure(t) <= width, text, tail);
}

/** `text` in the two lines under the sheet. */
function fitFooter(text: string): string {
  return cutTo((t) => Fonts.small.wrap(t, FOOTER_W).length <= FOOTER_LINES, text);
}

function cutTo(fits: (text: string) => boolean, text: string, tail = ''): string {
  if (fits(text + tail)) return text + tail;
  const letters = [...text];
  const cut = () => `${letters.join('').trimEnd()}...${tail}`;
  while (letters.length > 0 && !fits(cut())) letters.pop();
  return cut();
}

/** `text` about an item the player has moved on from meanwhile: he is on another row, so it says which one is meant. */
export function lateLine(def: ItemDef, text: string): string {
  return fit(def.name.toUpperCase(), FOOTER_W, Fonts.small, `: ${text}`);
}

/** The slot of this game the item goes in, or null: a title, or an item that is used but not worn. */
const slotOf = (def: ItemDef): string | null => def.uses[GAME_ID]?.slot ?? null;

export class ItemsPage {
  readonly menu: MenuList;
  /** Said once: gone when the focus leaves the row it had then. */
  private message: { text: string; row: number } | null = null;
  private seen = -1;
  private hadList = false;
  /** The rows came up under the player's finger less than ARRIVAL_PAUSE ago. */
  private arriving = false;
  private frame = -1;

  constructor(private readonly back: () => void) {
    this.menu = new MenuList([], { onCancel: back, repeatHorizontal: false });
  }

  /** The page is opened: asks the hub again, and shows the last list meanwhile. */
  open(): void {
    this.message = null;
    this.arriving = false;
    void Items.load();
    this.build();
    this.menu.reset(0);
  }

  /** Once a frame while the page is up, before its menu takes input. */
  refresh(): void {
    this.frame = tree.processFrames;
    if (this.message && this.message.row !== this.menu.focus) this.message = null;
    if (this.menu.age >= ARRIVAL_PAUSE) this.arriving = false;
    if (this.seen === Items.revision) return;
    const focused = this.menu.focused?.data;
    const waited = !this.hadList;
    this.build();
    const again = this.menu.items.findIndex((it) => it.data === focused);
    if (waited || again < 0) {
      this.menu.reset(0);
      this.arriving = true;
    } else this.menu.focus = again;
    if (Items.state === 'failed' && this.hadList && !this.message) this.say(OLD_LIST_HINT);
  }

  private build(): void {
    this.seen = Items.revision;
    this.hadList = Items.inventory !== null;
    const rows = this.hadList ? Items.listed().map((def) => this.row(def)) : Items.available ? [this.noList()] : [];
    rows.push({ label: 'BACK', rect: new Rect2(), sound: null, onSelect: this.back, data: 'back' });
    this.menu.items = rows;
  }

  private noList(): MenuItem {
    if (Items.state === 'failed') return { label: 'TRY AGAIN', rect: new Rect2(), onSelect: () => void Items.load(), data: 'again' };
    return { label: 'LOADING', rect: new Rect2(), enabled: false, data: 'loading' };
  }

  private row(def: ItemDef): MenuItem {
    const title = isTitle(def) && !def.uses[GAME_ID];
    const name = `${title ? 'TITLE: ' : ''}${def.name}`.toUpperCase();
    const value = () => this.stateOf(def);
    return {
      label: () => {
        if (!Display.isTouch) return fit(name, ROW_W - 8 - Fonts.ink.measure(value()), Fonts.ink);
        // The boxes leave no room for the line that says who the player is: his title's own box says it.
        return title && this.isWorn(def) ? this.player(BOX_W).toUpperCase() : fit(name, BOX_W, Fonts.ink);
      },
      value,
      rect: new Rect2(),
      // It answers with the sound of what came of it.
      sound: null,
      onSelect: () => void this.choose(def),
      data: def.id,
    };
  }

  private isWorn(def: ItemDef): boolean {
    return Items.worn(slotOf(def) ?? SLOT_TITLE) === def.id;
  }

  private stateOf(def: ItemDef): string {
    if (Items.saving === def.id) return 'SAVING';
    if (!this.isWorn(def)) return !Items.owns(def.id) ? 'LOCKED' : isGivenHere(def) ? 'WON HERE' : 'OWNED';
    return def.uses[GAME_ID] && !usableHere(def, GAME_ID, competitiveNow()) ? 'OFF NOW' : 'WORN';
  }

  private async choose(def: ItemDef): Promise<void> {
    if (Items.saving !== null || this.arriving) return;
    this.message = null;
    const slot = slotOf(def);
    if (slot === null || !Items.owns(def.id) || (isNotDrawnYet(def) && !this.isWorn(def))) {
      // The line under the sheet says how to get it, where it works or is chosen, or that nothing would show.
      Audio.play('ui_error');
      return;
    }
    Audio.play('ui_menu_select');
    const result = await Items.wear(slot, this.isWorn(def) ? null : def.id);
    // The player has left the page: nothing to say in the middle of a run.
    if (tree.processFrames - this.frame > 2) return;
    this.refresh();
    if (result !== 'saved') this.say(this.menu.focused?.data === def.id ? REFUSED[result] : lateLine(def, REFUSED[result]));
    Audio.play(result === 'saved' ? 'ui_settings_toggle' : 'ui_error');
  }

  private say(text: string): void {
    this.message = { text, row: this.menu.focus };
  }

  /** What stands under the sheet, in up to two lines. */
  hint(): string {
    if (this.message?.row === this.menu.focus) return this.message.text;
    // The visit ended with the page open.
    if (!Items.available) return REFUSED.no_session;
    if (!Items.inventory) return Items.state === 'failed' ? FAILED_HINT : LOADING_HINT;
    const def = Items.listed().find((d) => d.id === this.menu.focused?.data);
    return def ? fitFooter(this.about(def).trim().toUpperCase()) : '';
  }

  private about(def: ItemDef): string {
    const use = def.uses[GAME_ID];
    const owned = Items.owns(def.id);
    if (isGivenHere(def)) return `${owned ? earnedText(def) : def.howTo} ${placesText(def, Items.inventory?.targetNames)}`;
    if (use && isNotDrawnYet(def)) return `${owned ? use.text : def.howTo} This game cannot show it yet.`;
    if (!owned) return def.howTo;
    if (!use) return this.isWorn(def) ? `${this.player()}. Titles are chosen in the plaza.` : 'Yours. Titles are chosen in the plaza.';
    if (use.slot === null) return use.text;
    if (use.kind === 'perk' && competitiveNow()) return `${use.text} Off while your time counts.`;
    return `${use.text} ${this.isWorn(def) ? 'Choose it again to take it off.' : 'Choose it to wear it.'}`;
  }

  /** Who the player is, with his title. This page is the only place where the game shows his name. */
  private player(width = CONTEXT_W): string {
    return fit(Items.playerName ?? 'Guest', width, Fonts.ink, Items.title ? `, ${Items.title}` : '');
  }

  view(base: Pick<SheetView, 'stamp' | 'action'>): SheetView {
    return { ...base, menu: this.menu, title: ITEMS_LABEL, lever: 'BACK', context: this.player().toUpperCase(), hint: this.hint() };
  }
}
