import { Audio } from '../../core/audio';
import { GameState } from '../../core/game_state';
import { SceneRouter } from '../../core/scene_router';
import { ZoneRegistry, type Zone } from '../../core/zone_registry';
import { GhostRaces } from '../../ghost/races';
import { BOARD_ACT, BOARD_ZONE, HubClient } from '../../hub/hub_client';
import { RelicLoadout } from '../../hub/relic_loadout';
import { Items } from '../../items/items';
import type { Gfx } from '../../runtime/gfx';
import { Input } from '../../runtime/input';
import { Node, type InputEventLike } from '../../runtime/node';
import { Rect2 } from '../../runtime/vec2';
import { formatActTime } from '../common/act_time';
import { InputHints } from '../common/input_hints';
import { MenuList, type MenuItem } from '../common/menu';
import { signInItem } from '../common/standard_items';
import { UiLayer } from '../common/theme';
import { ControlsScreen, openControls } from '../controls/controls_screen';
import { Display } from '../display';
import { ITEMS_LABEL, ItemsPage } from '../items/items_page';
import { RIVAL_LABEL, rivalHint, rivalValue } from '../rivals/race_words';
import { RivalsPage } from '../rivals/rivals_page';
import { countLine } from '../../story/lines';
import { COURSE_ART, COURSE_HEIGHT, drawStamp, focusMarks, footer, machine, machineEvent, pressArt, print, TicketSheet, type SheetView } from '../ticket_press/press';
import { settingHint, settingItems, type OptionRow } from '../ticket_press/settings';
import { BOSS_REPLAY_NOTE, firstTicket, isStageUnlocked, skinLabel, UNLOCK_HINT } from './course';
import { ImportQuestion } from './import_question';

export { BOSS_REPLAY_NOTE, isActUnlocked, isBossUnlocked, skinLabel, UNLOCK_HINT } from './course';
export const INPUT_GRACE = 0.25;
export const DISCLAIMER = 'A free, non-commercial fan parody. All characters and art are original.';

interface Ticket { zone: Zone; act: number; boss: boolean; }
const START = 0, SETTINGS = 1, HUB = 2, PREV = 3, NEXT = 4;
const LEVER = new Rect2(118, 151, 152, 84);
const SET_SWITCH = new Rect2(301, 168, 52, 48);
const HUB_SWITCH = new Rect2(354, 168, 44, 48);
const PREVIOUS = new Rect2(59, 79, 50, 68);
const FORWARD = new Rect2(322, 79, 52, 68);

class PressLayer extends UiLayer {
  constructor(private readonly screen: ZoneSelect) { super('TicketPress', 10); }
  protected override paint(g: Gfx): void { this.screen.paint(g); }
}

export class ZoneSelect extends Node {
  readonly menu: MenuList;
  readonly options: MenuList;
  readonly tickets: Ticket[];
  private readonly sheet = new TicketSheet();
  private readonly skin: MenuItem;
  /** The player's items from other games, a page of the settings while the hub has them. */
  readonly items = new ItemsPage(() => this.closePage(this.itemsRow));
  private readonly itemsRow: MenuItem;
  /** Whose ghost is raced, a page of the settings on the one ticket with ghost races while the hub has them. */
  readonly rivals = new RivalsPage(() => this.closePage(this.rivalRow));
  private readonly rivalRow: MenuItem;
  private index = 0;
  /** The player chose a ticket: progress that arrives later leaves it alone. */
  private browsed = false;
  private busy = false;
  /** CONTROLS or the import question was over the menu. */
  private covered = false;
  /** On the title only: whether this browser's progress goes into the account. */
  readonly question: ImportQuestion | null;
  page: 'course' | 'settings' | 'items' | 'rivals' = 'course';

  constructor(private readonly title = false) {
    super(title ? 'TitleScreen' : 'ZoneSelect');
    this.addChild(new PressLayer(this));
    this.question = title ? this.addChild(new ImportQuestion()) : null;
    this.tickets = ZoneRegistry.allZones().flatMap((zone) =>
      [...zone.acts, ...(zone.boss ? [zone.boss] : [])].map((_, i) => ({ zone, act: i + 1, boss: i === zone.acts.length })),
    );
    const item = (label: string, rect: Rect2, onSelect: () => void): MenuItem => ({ label, rect, onSelect });
    const buttons = [
      // START plays its own sound: select when it goes, ui_error on a locked ticket.
      { ...item('START ACT', LEVER, () => this.start()), sound: null, onStep: (d: number) => this.turn(d) },
      item('SETTINGS', SET_SWITCH, () => this.showSettings()), item('HUB', HUB_SWITCH, () => this.toHub()),
      item('PREVIOUS TICKET', PREVIOUS, () => this.turn(-1)), item('NEXT TICKET', FORWARD, () => this.turn(1)),
    ];
    this.menu = new MenuList(buttons, {
      grace: INPUT_GRACE, onCancel: title ? null : () => this.back(), cancelOnPause: !title,
      links: (i, d) => {
        if (d === 'up' || d === 'down') {
          const from = i === PREV || i === NEXT ? START : i;
          return (from + (d === 'up' ? 2 : 1)) % 3;
        }
        if (i === PREV || i === NEXT) { this.turn(d === 'left' ? -1 : 1); return i; }
        return i === SETTINGS ? HUB : SETTINGS;
      },
    });
    const rows = settingItems();
    this.rivalRow = { ...item(RIVAL_LABEL, new Rect2(), () => this.showPage('rivals')), value: rivalValue, visible: false };
    rows.splice(rows.findIndex((it) => (it.data as OptionRow | undefined)?.key === 'ghost') + 1, 0, this.rivalRow);
    this.skin = {
      visible: RelicLoadout.resolve().body_choices.length >= 2,
      label: () => `SKIN: ${skinLabel(RelicLoadout.resolve().body)}`, rect: new Rect2(),
      onSelect: () => { RelicLoadout.cycleBody(1); }, onStep: (step) => RelicLoadout.cycleBody(step),
    };
    rows.push(this.skin);
    rows.push(item('CONTROLS', new Rect2(), () => this.showControls()));
    this.itemsRow = { ...item(ITEMS_LABEL, new Rect2(), () => this.showPage('items')), visible: Items.available };
    rows.push(this.itemsRow);
    // The rows that leave this screen come last.
    if (!title) rows.push(item('MAIN MENU', new Rect2(), () => this.back()));
    rows.push(signInItem(() => this.leaveBy(() => HubClient.signIn())));
    rows.push({ ...item('BACK', new Rect2(), () => this.closeSettings()), sound: null });
    this.options = new MenuList(rows, { onCancel: () => this.closeSettings(), repeatHorizontal: false });
  }

  override ready(): void {
    this.index = firstTicket(this.tickets);
    // A hub visit's progress can arrive after the title is up.
    HubClient.stateChanged.connect(() => {
      if (!this.browsed && !this.busy) this.index = firstTicket(this.tickets);
    }, { owner: this });
    // The first touch after a key or a pad moves the settings rows into boxes under the finger, a click moves
    // them back: it chooses nothing.
    Display.touchModeChanged.connect((_touch, pointed) => {
      if (!pointed || this.page === 'course') return;
      this.sheet.reset();
      this.activeMenu().reset(this.activeMenu().focus);
    }, { owner: this });
    Audio.playMusic(this.title ? 'title' : 'zone_select');
    this.menu.reset(START);
  }

  /** The page that is open from a row of the settings, or null. */
  private openPage(): ItemsPage | RivalsPage | null {
    return this.page === 'items' ? this.items : this.page === 'rivals' ? this.rivals : null;
  }

  private activeMenu(): MenuList {
    return this.openPage()?.menu ?? (this.page === 'course' ? this.menu : this.options);
  }

  override process(delta: number): void {
    if (this.busy || this.tree.currentScene !== this) return;
    if (ControlsScreen.blocking() || this.question?.step(delta, this.page === 'course')) { this.covered = true; return; }
    this.skin.visible = RelicLoadout.resolve().body_choices.length >= 2;
    this.itemsRow.visible = Items.available;
    this.rivalRow.visible = this.hasRaces();
    this.openPage()?.refresh();
    const menu = this.activeMenu();
    if (!menu.isUsable(menu.focus)) menu.setFocus(menu.firstUsable(), true);
    if (this.covered) { this.covered = false; menu.reset(menu.focus); }
    if (this.page === 'course' && this.title && !menu.isSettling() && Input.isActionJustPressed('pause')
      && !Input.isActionJustPressed('ui_cancel') && !Input.isActionJustPressed('ui_accept')) {
      menu.activate();
      return;
    }
    menu.update(delta);
  }

  override input(ev: InputEventLike): void {
    if (this.busy || this.tree.currentScene !== this || ControlsScreen.blocking()) return;
    if (this.question?.isOpen()) { this.question.handleEvent(ev); return; }
    if (this.page === 'course') this.menu.handleEvent(machineEvent(ev, COURSE_HEIGHT));
    else this.sheet.input(ev, this.sheetView());
  }

  selected(): Ticket { return this.tickets[this.index]!; }

  unlocked(ticket: Ticket): boolean {
    return isStageUnlocked(ticket.zone.id, ticket.act);
  }

  private turn(delta: number): boolean {
    this.browsed = true;
    this.index = (this.index + this.tickets.length + delta) % this.tickets.length;
    return true;
  }

  isBusy(): boolean { return this.busy; }
  isLeaving(): boolean { return this.busy; }

  start(): void {
    const ticket = this.selected();
    if (this.busy) return;
    if (!this.unlocked(ticket)) {
      Audio.play('ui_error');
      return;
    }
    Audio.play('ui_menu_select');
    this.busy = true;
    SceneRouter.startZone(ticket.zone.id, ticket.act);
  }

  private back(): void {
    if (this.busy) return;
    this.busy = true;
    SceneRouter.goTitle();
  }

  private toHub(): void { this.leaveBy(() => HubClient.exitToHub()); }

  private leaveBy(go: () => Promise<void>): void {
    if (this.busy) return;
    this.busy = true;
    // Still here later (a blocked navigation, Back from the hub): the menu works again.
    HubClient.exitAbandoned.once(() => (this.busy = false), this);
    void go();
  }

  showControls(): void {
    openControls({ mainMenu: this.title ? undefined : () => this.back(), hub: () => this.toHub(),
      alive: () => this.isInsideTree() && this.tree.currentScene === this && !this.busy });
  }

  showSettings(): void {
    this.page = 'settings';
    this.sheet.reset();
    this.options.reset(0);
  }

  private closeSettings(): void {
    Audio.play('ui_menu_back');
    this.sheet.reset();
    this.page = 'course';
    this.menu.grace = 0;
    this.menu.reset(SETTINGS);
  }

  private showPage(page: 'items' | 'rivals'): void {
    // Who chooses a rival has chosen his act too: progress that arrives now turns to no other ticket.
    if (page === 'rivals') this.browsed = true;
    this.page = page;
    this.sheet.reset();
    this.openPage()?.open();
  }

  private closePage(row: MenuItem): void {
    Audio.play('ui_menu_back');
    this.page = 'settings';
    this.sheet.reset();
    this.options.reset(this.options.items.indexOf(row));
  }

  /** Ghost races are for Zone 1 Act 1 only: the RIVAL row is there on its ticket. */
  private hasRaces(): boolean {
    const t = this.selected();
    return GhostRaces.available && t.zone.id === BOARD_ZONE && t.act === BOARD_ACT;
  }

  private stageLabel(): string { const t = this.selected(); return t.boss ? 'BOSS' : `ACT ${t.act}`; }

  private sheetView(): SheetView {
    const page = this.openPage();
    const settings = this.settingsView();
    if (!page) return settings;
    return page.view({
      stamp: settings.stamp,
      context: settings.context,
      action: (k) => { if (k === 'hub') this.toHub(); else this.closePage(page === this.items ? this.itemsRow : this.rivalRow); },
    });
  }

  private settingsView(): SheetView {
    return { menu: this.options, title: 'SETTINGS', lever: 'BACK',
      context: `${this.selected().zone.name.toUpperCase()} / ${this.stageLabel()}`,
      stamp: { zoneId: this.selected().zone.id, act: this.selected().act },
      hint: this.options.focused === this.rivalRow ? rivalHint() : settingHint(this.options.focused),
      action: (k) => { if (k === 'hub') this.toHub(); else this.closeSettings(); },
    };
  }

  hintText(): string {
    if (Display.isTouch) return 'TAP ARROWS TO BROWSE';
    return Input.lastDevice === 'pad' ? `D-PAD: BROWSE   ${InputHints.padKeys('ui_accept')}: SELECT`
      : 'LEFT / RIGHT: BROWSE   ENTER: SELECT';
  }

  infoText(): string {
    const t = this.selected();
    if (!this.unlocked(t)) return t.boss ? `CLEAR ACT ${t.zone.acts.length} TO UNLOCK` : UNLOCK_HINT;
    if (t.boss) return HubClient.isCleared(t.zone.id, t.act) ? BOSS_REPLAY_NOTE : 'BOSS ARENA';
    return `BEST ${formatActTime(HubClient.bestTime(t.zone.id, t.act))}   RANK ${HubClient.bestRank(t.zone.id, t.act) ?? '-'}   GEM ${GameState.hasEmerald(t.zone.id, t.act) ? 'WON' : '-'}`;
  }

  paint(g: Gfx): void {
    if (this.page !== 'course') { this.sheet.draw(g, this.sheetView()); return; }
    machine(g, COURSE_HEIGHT, () => this.drawMachine(g));
    footer(g, COURSE_HEIGHT, this.infoText(), this.hintText(), this.title ? DISCLAIMER : countLine());
  }

  private drawMachine(g: Gfx): void {
    pressArt(g, COURSE_ART);
    const t = this.selected();
    drawStamp(g, { zoneId: t.zone.id, act: t.act });
    print(g, t.zone.name.toUpperCase(), new Rect2(128, 119, 177, 21), true);
    print(g, this.stageLabel(), new Rect2(125, 138, 183, 12));
    print(g, this.unlocked(t) ? (t.boss ? 'START BOSS' : 'START ACT') : 'LOCKED', new Rect2(137, 204, 116, 22), true);
    this.menu.items.forEach((it, i) => focusMarks(g, i === START ? new Rect2(119, 203, 149, 29) : it.rect, this.menu.stateOf(i)));
  }
}
