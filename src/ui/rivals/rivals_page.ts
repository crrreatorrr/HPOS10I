// The RIVAL page of the title's settings: whose ghost is raced in Zone 1 Act 1. MY BEST first, then the
// friends and the best ones who have a ghost there (src/ghost/races.ts), the fastest first, nobody twice.
// Choosing one loads his ghost and stays on the page, so the row can say whether it came.
//
// As on the ITEMS page, a list that did not load is never shown as an empty one: there is a TRY AGAIN.

import { Settings } from '../../core/settings';
import { GhostRaces, type Racer } from '../../ghost/races';
import { BOARD_ACT, BOARD_ZONE, HubClient } from '../../hub/hub_client';
import { Fonts } from '../../runtime/font';
import { Rect2 } from '../../runtime/vec2';
import { formatActTime } from '../common/act_time';
import { MenuList, type MenuItem } from '../common/menu';
import { Display } from '../display';
import { BOX_W, fit, fitFooter, ROW_W } from '../ticket_press/fit';
import type { SheetView } from '../ticket_press/press';
import { chosenHint, ghostTime, OWN_LABEL } from './race_words';

export const LOADING_HINT = 'ASKING THE HUB WHOM YOU CAN RACE.';
export const FAILED_HINT = 'THE LIST DID NOT LOAD. TRY AGAIN, OR RACE YOUR OWN BEST RUN.';
export const OLD_LIST_HINT = 'THE HUB DID NOT ANSWER. THIS IS THE LIST FROM BEFORE.';
export const EMPTY_HINT = 'NOBODY HAS A GHOST FOR THIS ACT YET.';
export const FIRST_HINT = 'FINISH IT WITHOUT A DEATH OR A RESTART, AND OTHERS CAN RACE YOURS.';
export const ENDED_HINT = 'YOUR HUB VISIT ENDED. YOU RACE YOUR OWN BEST RUN.';
export const OFF_HINT = 'GHOST RACES ARE OFF NOW. YOU RACE YOUR OWN BEST RUN.';
export const GHOST_OFF_HINT = 'GHOST IS OFF IN THE SETTINGS. TURN IT ON TO SEE WHOM YOU RACE.';

/** Seconds nobody can be chosen after the rows came up on their own: the press may be meant for the BACK that was there. */
const ARRIVAL_PAUSE = 0.5;

export class RivalsPage {
  readonly menu: MenuList;
  private seen = -1;
  /** Who is in the rows now, to tell when they have moved. */
  private rows = '';
  private hadList = false;
  private arriving = false;

  constructor(private readonly back: () => void) {
    this.menu = new MenuList([], { onCancel: back, repeatHorizontal: false });
  }

  /** The page is opened: asks the hub again, and shows the last list meanwhile. */
  open(): void {
    this.arriving = false;
    void GhostRaces.load();
    this.build();
    this.menu.reset(this.rowOf(GhostRaces.rival?.userId ?? 'own'));
  }

  /** Once a frame while the page is up, before its menu takes input. */
  refresh(): void {
    if (this.menu.age >= ARRIVAL_PAUSE) this.arriving = false;
    // A visit began under the open page, or goes on after all: nobody has asked for its list yet.
    if (GhostRaces.state === 'idle' && GhostRaces.available) void GhostRaces.load();
    if (this.seen === GhostRaces.revision) return;
    const before = this.rows;
    const waited = !this.hadList;
    const focused = this.menu.focused?.data;
    this.build();
    if (this.rows === before) return;
    // Other rows under the player's finger: a press that has begun is not for them.
    this.menu.reset(waited ? 0 : this.rowOf(focused));
    this.arriving = true;
  }

  private rowOf(data: unknown): number {
    return Math.max(this.menu.items.findIndex((it) => it.data === data), 0);
  }

  private build(): void {
    this.seen = GhostRaces.revision;
    this.hadList = GhostRaces.list !== null;
    const back: MenuItem = { label: 'BACK', rect: new Rect2(), sound: null, onSelect: this.back, data: 'back' };
    this.menu.items = GhostRaces.available ? [this.ownRow(), ...this.others(), back] : [back];
    this.rows = this.menu.items.map((it) => String(it.data)).join();
  }

  private ownRow(): MenuItem {
    return { label: OWN_LABEL, value: () => (GhostRaces.rival ? '' : 'CHOSEN'), rect: new Rect2(), onSelect: () => this.choose(null), data: 'own' };
  }

  private others(): MenuItem[] {
    const { list, rival, state } = GhostRaces;
    // One row for both, so the focus stays on it while the hub is asked again.
    if (!list) return [{ label: state === 'failed' ? 'TRY AGAIN' : 'LOADING', rect: new Rect2(), onSelect: () => void GhostRaces.load(), data: 'again' }];
    const rows = [...list.friends.map((r) => this.row(r, 'FRIEND')), ...list.best.map((r) => this.row(r, 'TOP'))];
    // Chosen before, and not among the best any more.
    return rival && !rows.some((it) => it.data === rival.userId) ? [this.row(rival, ''), ...rows] : rows;
  }

  private row(racer: Racer, group: string): MenuItem {
    const value = () => {
      const rival = GhostRaces.rival?.userId === racer.userId ? GhostRaces.rival : null;
      if (!rival) return `${group} ${ghostTime(racer.ticks)}`.trim();
      if (rival.state === 'loading') return 'LOADING';
      return rival.state === 'ready' ? `CHOSEN ${ghostTime(rival.ticks)}` : 'NOT HERE';
    };
    return {
      label: () => fit(racer.name, Display.isTouch ? BOX_W : ROW_W - 8 - Fonts.ink.measure(value()), Fonts.ink),
      value,
      rect: new Rect2(),
      onSelect: () => this.choose(racer),
      data: racer.userId,
    };
  }

  private choose(racer: Racer | null): void {
    const { rival } = GhostRaces;
    if (this.arriving) return;
    // On its way or here already: nothing to ask the hub for.
    if (racer && rival?.userId === racer.userId && (rival.state === 'loading' || rival.state === 'ready')) return;
    void GhostRaces.choose(racer);
  }

  /** What stands under the sheet, in up to two lines. */
  hint(): string {
    return fitFooter(this.about());
  }

  private about(): string {
    if (!GhostRaces.available) return HubClient.liveSdk() && !HubClient.visitEnded ? OFF_HINT : ENDED_HINT;
    if (!Settings.data.ghost) return GHOST_OFF_HINT;
    const { list, rival, state } = GhostRaces;
    if (!list) return state === 'failed' ? FAILED_HINT : LOADING_HINT;
    const focused = this.menu.focused?.data;
    if (rival && focused === rival.userId) return chosenHint(rival);
    const racer = [...list.friends, ...list.best].find((r) => r.userId === focused);
    const best = HubClient.bestTime(BOARD_ZONE, BOARD_ACT);
    if (racer) return `CHOOSE TO RACE ${racer.name}.${best === null ? '' : ` YOUR BEST TIME IS ${formatActTime(best)}.`}`;
    if (state === 'failed') return OLD_LIST_HINT;
    if (list.friends.length + list.best.length === 0) return HubClient.playsAsGuest || list.mine !== null ? EMPTY_HINT : `${EMPTY_HINT} ${FIRST_HINT}`;
    if (focused !== 'own') return '';
    return `YOUR BEST RUN ON THIS DEVICE.${list.mine === null ? '' : ` OTHERS CAN RACE YOUR RUN OF ${ghostTime(list.mine)}.`}`;
  }

  view(base: Pick<SheetView, 'stamp' | 'action' | 'context'>): SheetView {
    return { ...base, menu: this.menu, title: 'RIVAL', lever: 'BACK', hint: this.hint() };
  }
}
