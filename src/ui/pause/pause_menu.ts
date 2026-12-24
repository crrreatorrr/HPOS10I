// The global pause overlay runs while the simulation is stopped. The press feeds
// its paper strip from the existing action, settings and confirmation lists.
// Resume waits for two quiet physics frames so its button cannot jump in-game.

import { Audio } from '../../core/audio';
import { SceneRouter } from '../../core/scene_router';
import { HubClient, type ClearedTickets } from '../../hub/hub_client';
import { Items } from '../../items/items';
import { LevelRoot } from '../../levels/common/level_root';
import { DebugOverlay } from '../../player/debug_overlay';
import { Moves } from '../../player/moves';
import { RelicLoadout } from '../../hub/relic_loadout';
import type { Gfx } from '../../runtime/gfx';
import { Input } from '../../runtime/input';
import { ProcessMode, type InputEventLike } from '../../runtime/node';
import { Signal } from '../../runtime/signal';
import { tree } from '../../runtime/tree';
import { Rect2 } from '../../runtime/vec2';
import { InputHints } from '../common/input_hints';
import { labelOf, MenuList, type Direction, type MenuItem } from '../common/menu';
import { CONTROLS_LABEL, fullScreenItem, MAIN_MENU_LABEL, signInItem, signInLabel } from '../common/standard_items';
import { ControlsScreen, controlsScreen, openControls } from '../controls/controls_screen';
import { FullScreen } from '../fullscreen';
import { UiLayer } from '../common/theme';
import { TicketSheet, type SheetView } from '../ticket_press/press';
import { settingItems, settingHint } from '../ticket_press/settings';
export { OPTION_ROWS, optionOn, toggleOption } from '../ticket_press/settings';
import { Display } from '../display';
import { Feedback } from '../feedback';
import { ITEMS_LABEL, ItemsPage } from '../items/items_page';
import { skinLabel } from '../zone_select/course';

export const QUIET_FRAMES_TO_RESUME = 2;
/** Under EXIT TO HUB? (tickets bank only when an act is cleared). */
export const EXIT_CONFIRM_NOTE = 'THIS RUN ENDS HERE. TICKETS FROM THIS ACT ARE NOT BANKED.';
/** Under QUIT TO MAIN MENU?. */
export const QUIT_CONFIRM_NOTE = 'THIS RUN ENDS HERE. TICKETS FROM THIS ACT ARE NOT BANKED.';
/** Under both once the stage is cleared: what became of its hub Tickets. */
export const CLEARED_NOTES: Record<ClearedTickets, string> = {
  none: 'THIS STAGE IS CLEARED.',
  sending: 'STAGE CLEARED. ITS TICKETS ARE ON THEIR WAY TO THE HUB.',
  banked: 'STAGE CLEARED. ITS TICKETS ARE BANKED.',
  waiting: 'STAGE CLEARED. ITS TICKETS WAIT FOR YOUR NEXT VISIT.',
  unsure: 'STAGE CLEARED. ITS TICKETS ARE NOT CONFIRMED.',
  limit: 'STAGE CLEARED. HUB TICKET LIMIT REACHED.',
  refused: 'STAGE CLEARED. THE HUB REFUSED ITS TICKETS.',
};
export const MAIN_MENU_INDEX = 5;
export const CONTROLS_INDEX = 7;
export const EXIT_HUB_INDEX = 4;
export const MOVES_LINE = 'DOWN: ROLL   HOLD DOWN + JUMP: SPIN DASH   UP: LOOK';
/** Shown under it only while the extra moves are on (Moves.extrasOn()). One line is wider than the screen. */
export const EXTRA_MOVES_LINES: readonly string[] = ['JUMP TWICE AND HOLD: DROP DASH   HOLD UP + JUMP: CHARGE RUN', 'JUMP WITH A SHIELD: BOUNCE'];
/** The same lines while the player is on the touch controls. */
export const TOUCH_MOVES_LINE = 'PAD DOWN: ROLL   HOLD PAD DOWN + JUMP: SPIN DASH   PAD UP: LOOK';
export const TOUCH_EXTRA_MOVES_LINES: readonly string[] = ['JUMP TWICE AND HOLD: DROP DASH   HOLD PAD UP + JUMP: CHARGE RUN', 'JUMP WITH A SHIELD: BOUNCE'];
/** After the TIME FOCUS binding in the move guide while Time Focus can't be had. */
export const FOCUS_NEEDS_CAPE = '   (NEEDS THE DUELIST CAPE)';
export const SKIN_HINT = 'WHAT SPROTO WEARS, FROM YOUR RELICS';
export const DEBUG_OVERLAY_HINT = 'SENSOR LINES AND SPEED NUMBERS OVER THE GAME';
/** Under the list while RESTART is greyed out: dying (or the respawn is on its way)... */
export const RESTART_HINT_DYING = 'WAIT FOR RESPAWN';
/** ...or the act is being cleared. */
export const RESTART_HINT_FINISHING = 'STAGE CLEAR';
const RESTART_INDEX = 1;
const RESTART_ACT_INDEX = 2;

type ConfirmKind = 'hub' | 'signin' | 'title';
/** The confirm page's question and its first item. */
function confirmWords(kind: ConfirmKind): { title: string; leave: string } {
  if (kind === 'title') return { title: 'LEAVE ACT?', leave: MAIN_MENU_LABEL };
  const leave = kind === 'signin' ? signInLabel() : 'EXIT TO HUB';
  return { title: `${leave}?`, leave };
}

type Device = 'keyboard' | 'pad' | 'touch';
const DEVICE_COLUMN: Record<Device, number> = { keyboard: 1, pad: 2, touch: 3 };

export class PauseMenu extends UiLayer {
  readonly opened = new Signal();
  readonly closed = new Signal();
  /** Losing focus pauses the game (web only; the browser build sets this). */
  pauseOnFocusLoss = typeof window !== 'undefined';

  readonly main: MenuList;
  readonly options: MenuList;
  readonly guide: MenuList;
  /** EXIT TO HUB (or MAIN MENU) / KEEP PLAYING: the question before leaving a run. */
  readonly confirm: MenuList;
  /** 'main', 'options' or 'confirm' while open. */
  page: 'main' | 'options' | 'confirm' | 'guide' | 'items' = 'main';
  /** What the confirm page asks about: leaving for the hub, for its sign-in or for the main menu. */
  confirmKind: ConfirmKind = 'hub';

  /** SETTINGS rows for what left/right on the pause list and F1 do, so a tap reaches them too. */
  private readonly skinRow: MenuItem;
  private readonly debugRow: MenuItem;
  /** The player's items from other games. */
  readonly items: ItemsPage;
  /** The last row of the pause list, there only while the hub has items: rows before it keep their numbers. */
  private readonly itemsRow: MenuItem;
  private readonly sheet = new TicketSheet();
  private open = false;
  /** KEEP PLAYING goes back to the pause list, or (asked from the hub chrome) straight back to the game. */
  private confirmBack: 'main' | 'options' | 'resume' = 'main';
  private controlsWasOpen = false;
  private resumePending = false;
  private quietFrames = 0;
  private relicText = '';
  private restartText = '';
  private domWired = false;
  private readonly onBlur = () => {
    // Not under the feedback window (tree.suspended): closing it must leave the game as it was.
    if (this.pauseOnFocusLoss && !this.open && SceneRouter.inGameplay() && !tree.paused && !tree.suspended) this.openMenu();
  };
  /**
   * EXIT TO HUB gave the game back (the navigation was blocked or cancelled, or the page came
   * back from the browser's back-forward cache): reopen the pause list on EXIT TO HUB instead of
   * dropping the player into a live, unpaused run.
   */
  private readonly onExitAbandoned = () => {
    if (this.isFreed() || this.open || !SceneRouter.inGameplay()) return;
    this.openMenu();
    this.main.reset(EXIT_HUB_INDEX);
  };
  private readonly onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.onBlur();
  };

  constructor() {
    super('PauseMenu', 101);
    // Before gameplay nodes each tick, so an unpause takes effect for the whole tick.
    this.processPriority = -100;
    this.processMode = ProcessMode.ALWAYS;
    this.visible = false;
    this.addToGroup('pause_menu');
    const items: MenuItem[] = [
      // RESUME plays the resume sound itself (requestResume).
      { label: 'RESUME', rect: new Rect2(), sound: null, onSelect: () => this.requestResume() },
      { label: 'RESTART', rect: new Rect2(), onSelect: () => this.onRestart() },
      { label: 'RESTART ACT', rect: new Rect2(), onSelect: () => this.onRestartAct() },
      { label: 'OPTIONS', rect: new Rect2(), onSelect: () => this.showOptions() },
      { label: 'EXIT TO HUB', rect: new Rect2(), onSelect: () => this.onExitHub() },
      { label: MAIN_MENU_LABEL, rect: new Rect2(), onSelect: () => this.onQuit() },
      // After these, so the indices above stay put. The window is the hub SDK's DOM overlay.
      { label: 'SEND FEEDBACK', rect: new Rect2(), onSelect: () => Feedback.open(true) },
      { label: CONTROLS_LABEL, rect: new Rect2(), onSelect: () => this.showControls('main') },
    ];
    const fs = fullScreenItem();
    if (fs) items.push(fs);
    this.itemsRow = { label: ITEMS_LABEL, rect: new Rect2(), onSelect: () => this.showItems() };
    for (const it of [...items, this.itemsRow]) it.onStep = (step) => this.cycleSkin(step);
    this.main = new MenuList(items, { onCancel: () => this.requestResume(), repeatHorizontal: false, links: (i, d) => this.mainLink(i, d) });
    this.skinRow = {
      label: () => `SKIN: ${skinLabel(RelicLoadout.resolve().body)}`,
      rect: new Rect2(), visible: false, onSelect: () => this.cycleSkin(1), onStep: (step) => this.cycleSkin(step),
    };
    this.debugRow = {
      label: () => `DEBUG OVERLAY: ${debugOverlay()?.visible ? 'ON' : 'OFF'}`,
      rect: new Rect2(), visible: false, onSelect: () => toggleDebugOverlay(), onStep: () => toggleDebugOverlay(),
    };
    const rows = settingItems();
    rows.push(this.skinRow);
    rows.push({ label: CONTROLS_LABEL, rect: new Rect2(), onSelect: () => this.showControls('options') });
    rows.push({ label: 'MOVE GUIDE', rect: new Rect2(), onSelect: () => this.showGuide() });
    rows.push(this.debugRow);
    rows.push({ label: 'EXIT TO HUB', rect: new Rect2(), onSelect: () => this.showConfirm('options', 'hub') });
    rows.push({ label: MAIN_MENU_LABEL, rect: new Rect2(), onSelect: () => this.showConfirm('options', 'title') });
    rows.push(signInItem(() => this.showConfirm('options', 'signin')));
    rows.push({ label: 'BACK', rect: new Rect2(), sound: null, onSelect: () => this.showMain() });
    this.options = new MenuList(rows, { onCancel: () => this.showMain(), repeatHorizontal: false });
    this.guide = new MenuList([], { onCancel: () => this.closeGuide() });
    this.items = new ItemsPage(() => this.closeItems());
    this.confirm = new MenuList(
      [
        { label: 'EXIT TO HUB', rect: new Rect2(), onSelect: () => this.confirmLeave() },
        { label: 'KEEP PLAYING', rect: new Rect2(), sound: null, onSelect: () => this.cancelExit() },
      ],
      { onCancel: () => this.cancelExit(), repeatHorizontal: false },
    );
  }

  /** The first touch after a key or a pad moves the rows into boxes under the finger, a click moves them back: it chooses nothing. */
  private readonly onTouchMode = (_touch: boolean, pointed: boolean): void => {
    if (!this.open || !pointed) return;
    this.layout();
    this.activeMenu().reset(this.activeMenu().focus);
  };

  override enterTree(): void {
    Display.touchModeChanged.connect(this.onTouchMode, { owner: this });
    if (!this.domWired && typeof window !== 'undefined') {
      this.domWired = true;
      window.addEventListener('blur', this.onBlur);
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  override exitTree(): void {
    Display.touchModeChanged.disconnect(this.onTouchMode);
    if (this.domWired && typeof window !== 'undefined') {
      this.domWired = false;
      window.removeEventListener('blur', this.onBlur);
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  isResumePending(): boolean {
    return this.resumePending;
  }

  /** The list now taking input. */
  activeMenu(): MenuList {
    if (this.page === 'confirm') return this.confirm;
    if (this.page === 'guide') return this.guide;
    if (this.page === 'items') return this.items.menu;
    return this.page === 'options' ? this.options : this.main;
  }

  override process(delta: number): void {
    const jp = (a: 'pause' | 'ui_accept') => Input.isActionJustPressed(a);
    if (!this.open) {
      if (jp('pause') && SceneRouter.inGameplay() && !tree.paused) this.openMenu();
      return;
    }
    if (!SceneRouter.inGameplay()) {
      this.close();
      tree.paused = false;
      return;
    }
    if (!tree.paused) {
      // Someone else unpaused (a scene change, a test reset): just hide.
      this.close();
      return;
    }
    if (this.resumePending) return;
    if (ControlsScreen.blocking()) {
      this.controlsWasOpen = true;
      return;
    }
    if (this.controlsWasOpen) {
      // Back from CONTROLS: the press that closed it never acts here.
      this.controlsWasOpen = false;
      this.activeMenu().reset(this.activeMenu().focus);
    }
    this.refreshRestart();
    this.refreshRows();
    this.refreshItems();
    const menu = this.activeMenu();
    // Enter is pause and accept: in the menu it chooses, it doesn't close it.
    if (jp('pause') && !jp('ui_accept') && !menu.isSettling() && !(this.page !== 'main' && Input.isActionJustPressed('ui_cancel'))) {
      this.requestResume();
      return;
    }
    menu.update(delta);
  }

  override physicsProcess(): void {
    if (!this.resumePending) return;
    // A jump pressed this frame would reach the player the moment it unpauses,
    // so wait for two quiet physics frames in a row (about 33 ms).
    if (Input.isActionJustPressed('jump')) this.quietFrames = 0;
    else this.quietFrames += 1;
    if (this.quietFrames >= QUIET_FRAMES_TO_RESUME) {
      this.resumePending = false;
      this.close();
      tree.paused = false;
    }
  }

  override input(ev: InputEventLike): void {
    if (!this.open || this.resumePending || ControlsScreen.blocking()) return;
    this.sheet.input(ev, this.view());
  }

  /** Pauses the game and shows the menu. */
  openMenu(): void {
    if (this.open) return;
    this.open = true;
    this.resumePending = false;
    tree.paused = true;
    PauseMenu.releaseGameInputs();
    this.page = 'main';
    this.refreshRelicLine();
    this.refreshRestart(false);
    this.refreshItems();
    this.layout();
    this.main.reset(0);
    this.visible = true;
    Audio.play('ui_pause');
    this.opened.emit();
  }

  /** Closes the menu and unpauses once two physics frames in a row had no fresh jump press. */
  requestResume(): void {
    if (!this.open || this.resumePending) return;
    this.resumePending = true;
    this.quietFrames = 0;
    PauseMenu.releaseGameInputs();
    // ui_resume is deferred for budget: the back sound a little higher stands in.
    Audio.play('ui_menu_back', { rate: 1.1 });
  }

  /** Releases everything held (keys, pads, touch), so nothing stays down across the menu. */
  static releaseGameInputs(): void {
    Input.releaseAll();
  }

  private close(): void {
    this.open = false;
    this.resumePending = false;
    this.visible = false;
    this.page = 'main';
    this.closed.emit();
  }

  private leave(then: () => void): void {
    if (!this.open) return;
    PauseMenu.releaseGameInputs();
    this.close();
    tree.paused = false;
    tree.timeScale = 1;
    then();
  }

  private onRestart(): void {
    // LEAD-REQUEST: SceneRouter.restart() could refuse on its own while the level isn't
    // 'playing'; until then this menu (its only caller) is the guard.
    if (!this.canRestart()) return;
    this.leave(() => SceneRouter.restart());
  }

  private onRestartAct(): void {
    if (!this.canRestart()) return;
    this.leave(() => SceneRouter.restartAct());
  }

  /** RESTART is offered only while the level plays (any scene without a LevelRoot: always). */
  canRestart(): boolean {
    const level = LevelRoot.find(null);
    return !level || level.phase() === 'playing';
  }

  /** The line under the list while RESTART is greyed out ('' when it isn't). */
  restartHint(): string {
    return this.restartText;
  }

  /** Greys RESTART and RESTART ACT out (never hides them) while the level isn't playing. */
  private refreshRestart(relayout = true): void {
    const item = this.main.items[RESTART_INDEX]!;
    const actItem = this.main.items[RESTART_ACT_INDEX]!;
    const can = this.canRestart();
    const phase = LevelRoot.find(null)?.phase();
    const text = can ? '' : phase === 'finishing' || phase === 'leaving' ? RESTART_HINT_FINISHING : RESTART_HINT_DYING;
    if (item.enabled === can && actItem.enabled === can && text === this.restartText) return;
    item.enabled = can;
    actItem.enabled = can;
    this.restartText = text;
    if (!can && (this.main.focus === RESTART_INDEX || this.main.focus === RESTART_ACT_INDEX)) this.main.focus = this.main.firstUsable();
    if (relayout && this.page === 'main') this.layout();
  }

  /** MAIN MENU: asks first (the run ends), like EXIT TO HUB. */
  private onQuit(): void {
    this.showConfirm('main', 'title');
  }

  private onExitHub(): void {
    this.showConfirm('main', 'hub');
  }

  /** The confirm page's first item: leave for the hub or the main menu. */
  private confirmLeave(): void {
    if (this.confirmKind === 'title') this.leave(() => SceneRouter.goTitle());
    else {
      // The run stands still while leaving (tree.suspended); if the page is still here after
      // the exit's retry window, the menu comes back (onExitAbandoned).
      HubClient.exitAbandoned.once(this.onExitAbandoned, this);
      const signIn = this.confirmKind === 'signin';
      this.leave(() => (signIn ? HubClient.signIn() : HubClient.exitToHub()));
    }
  }

  /** CONTROLS over the menu; its MAIN MENU and HUB ask the same questions as these pages. */
  private showControls(from: 'main' | 'options'): void {
    openControls({
      mainMenu: () => this.showConfirm(from, 'title'),
      hub: () => this.showConfirm(from, 'hub'),
      alive: () => this.open && !this.resumePending,
    });
  }

  /** Focus follows the printed order. Horizontal navigation advances one ticket page. */
  private mainOrder(): number[] {
    return [0, 3, 5, 1, 2, 4, 7, 6, ...this.main.items.keys()].filter((index, i) => i < 8 || index > 7);
  }

  private mainLink(index: number, dir: Direction): number {
    const order = this.mainOrder();
    if (dir === 'left' || dir === 'right') {
      this.sheet.turn(this.view(), dir === 'left' ? -1 : 1);
      return this.main.focus;
    }
    const start = order.indexOf(index);
    const step = dir === 'up' ? -1 : 1;
    for (let k = 1; k <= order.length; k++) {
      const target = order[(start + step * k + order.length) % order.length]!;
      if (this.main.isUsable(target)) return target;
    }
    return index;
  }

  /**
   * The Return to Hub question mid-run (the hub chrome's button): pauses the
   * game if needed and asks. KEEP PLAYING then resumes. Outside gameplay
   * nothing is asked: it goes to the hub at once.
   */
  confirmExitToHub(): void {
    if (SceneRouter.inGameplay()) this.askOverGame('hub');
    else void HubClient.exitToHub();
  }

  /** The same for the hub chrome's SIGN IN: the run would end, so it asks first. */
  confirmSignIn(): void {
    if (SceneRouter.inGameplay()) this.askOverGame('signin');
    else void HubClient.signIn();
  }

  private askOverGame(kind: ConfirmKind): void {
    const wasOpen = this.open;
    if (!wasOpen) this.openMenu();
    if (!this.open) return;
    this.resumePending = false;
    controlsScreen().close();
    this.showConfirm(wasOpen ? (this.page === 'options' ? 'options' : 'main') : 'resume', kind);
  }

  /** Under the question: leaving a run loses its tickets, but not those of a stage already cleared. */
  confirmNote(): string {
    const phase = LevelRoot.find(null)?.phase();
    if (phase === 'finishing' || phase === 'leaving') return CLEARED_NOTES[HubClient.clearedTickets()];
    return this.confirmKind === 'title' ? QUIT_CONFIRM_NOTE : EXIT_CONFIRM_NOTE;
  }

  private showConfirm(back: 'main' | 'options' | 'resume', kind: ConfirmKind): void {
    this.confirmBack = back;
    this.confirmKind = kind;
    this.confirm.items[0]!.label = confirmWords(kind).leave;
    this.page = 'confirm';
    this.layout();
    // KEEP PLAYING first: a double press never leaves the run by accident.
    this.confirm.reset(1);
  }

  private cancelExit(): void {
    if (this.confirmBack === 'resume') {
      // The question stays drawn for the two quiet frames; close() resets the page.
      this.requestResume();
      return;
    }
    if (this.confirmBack === 'options') {
      this.page = 'options';
      this.layout();
      const label = this.confirmKind === 'title' ? MAIN_MENU_LABEL : this.confirmKind === 'signin' ? signInLabel() : 'EXIT TO HUB';
      this.options.reset(this.options.items.findIndex((i) => labelOf(i) === label));
      Audio.play('ui_menu_back');
      return;
    }
    this.page = 'main';
    this.layout();
    this.main.reset(this.confirmKind === 'title' ? MAIN_MENU_INDEX : EXIT_HUB_INDEX);
    Audio.play('ui_menu_back');
  }

  /** SKIN shows only with a choice of skins, DEBUG OVERLAY only where a player has one. */
  private refreshRows(): void {
    this.skinRow.visible = RelicLoadout.resolve().body_choices.length >= 2;
    this.debugRow.visible = debugOverlay() !== null;
    if (!this.options.isUsable(this.options.focus)) this.options.setFocus(this.options.firstUsable(), true);
  }

  private showOptions(): void {
    this.page = 'options';
    this.refreshRows();
    this.layout();
    this.options.reset(0);
  }

  private showGuide(): void {
    const bindRows = this.controlsRows().slice(1);
    const row = (label: string, help: () => string): MenuItem => ({
      label, data: help, rect: new Rect2(), sound: null, onSelect: () => this.closeGuide(),
    });
    this.guide.items = bindRows.map((binding) =>
      row(binding[0]!, () => binding[this.activeColumn()]! + (binding[0] === 'TIME FOCUS' && !RelicLoadout.resolve().time_focus ? FOCUS_NEEDS_CAPE : '')),
    );
    const moves = ['ROLL / SPIN DASH / LOOK', 'DROP DASH / CHARGE RUN', 'SHIELD BOUNCE'];
    this.movesLines().forEach((line, i) => this.guide.items.push(row(moves[i]!, () => line)));
    this.page = 'guide';
    this.guide.reset(0);
    this.layout();
  }

  private closeGuide(): void {
    this.page = 'options';
    this.options.reset(this.options.items.findIndex(it => it.label === 'MOVE GUIDE'));
    this.layout();
    Audio.play('ui_menu_back');
  }

  /** ITEMS comes and goes with the hub's answer: before a visit has connected, and offline, there is none. */
  private refreshItems(): void {
    const at = this.main.items.indexOf(this.itemsRow);
    if (Items.available !== at >= 0) {
      if (at < 0) this.main.items.push(this.itemsRow);
      else this.main.items.splice(at, 1);
      if (!this.main.isUsable(this.main.focus)) this.main.reset(0);
    }
    if (this.page === 'items') this.items.refresh();
  }

  private showItems(): void {
    this.page = 'items';
    this.items.open();
    this.layout();
  }

  private closeItems(): void {
    this.page = 'main';
    this.layout();
    this.main.reset(this.main.items.indexOf(this.itemsRow));
    Audio.play('ui_menu_back');
  }

  private showMain(): void {
    this.page = 'main';
    this.layout();
    this.main.reset(3);
    Audio.play('ui_menu_back');
  }

  private cycleSkin(step: number): boolean {
    if (!RelicLoadout.cycleBody(step)) return false;
    this.refreshRelicLine();
    this.layout();
    return true;
  }

  /** The Relic line under the buttons: skin, cape, focus key, how to switch. */
  refreshRelicLine(): void {
    const state = RelicLoadout.resolve();
    const body = state.body;
    const choices = state.body_choices;
    if (body === '' && !state.cape && choices.length < 2) {
      this.relicText = '';
      return;
    }
    const parts: string[] = [];
    if (state.ranked) parts.push('RANKED - LOOK ONLY');
    if (choices.length > 0 || body !== '') parts.push(`SKIN ${skinLabel(body)}`);
    if (state.cape) parts.push('CAPE DUELIST');
    if (state.time_focus) {
      const key = InputHints.keysForDevice('focus', Input.lastDevice);
      if (Display.isTouch) parts.push('TIME FOCUS BUTTON');
      else if (key !== '') parts.push(`FOCUS ${key}`);
    }
    if (choices.length >= 2) parts.push(Display.isTouch ? 'SKIN IN SETTINGS' : 'LEFT RIGHT');
    this.relicText = parts.join('  ');
  }

  relicLine(): string {
    return this.relicText;
  }

  /** The controls table: [row label, keys, gamepad, touch]. Key names from the bindings. */
  controlsRows(): string[][] {
    return [
      ['', 'KEYS', 'GAMEPAD', 'TOUCH'],
      ['MOVE', InputHints.moveKeys(), 'D-PAD / STICK', 'THE PAD, BOTTOM LEFT'],
      ['JUMP', InputHints.actionKeys('jump'), InputHints.padKeys('jump'), 'THE JUMP BUTTON, BOTTOM RIGHT'],
      ['PAUSE', InputHints.actionKeys('pause', ' / '), InputHints.padKeys('pause', ' / '), 'THE II BUTTON, TOP RIGHT'],
      ['TIME FOCUS', InputHints.actionKeys('focus', ' / '), InputHints.padKeys('focus', ' / '), 'THE TIME FOCUS BUTTON, ABOVE JUMP'],
    ];
  }

  /** The moves lines under the controls table (the second only with the extra moves on). */
  movesLines(): string[] {
    const [line, extra] = Display.isTouch ? [TOUCH_MOVES_LINE, TOUCH_EXTRA_MOVES_LINES] : [MOVES_LINE, EXTRA_MOVES_LINES];
    return Moves.extrasOn() ? [line, ...extra] : [line];
  }

  /** The device column to highlight: the one the player used last. */
  activeColumn(): number {
    const device: Device = Display.isTouch ? 'touch' : Input.lastDevice;
    return DEVICE_COLUMN[device];
  }

  private view(): SheetView {
    const zone = SceneRouter.currentZone();
    const stage = zone ? (SceneRouter.stage > zone.acts.length ? 'BOSS' : `ACT ${SceneRouter.stage}`) : '';
    const context = zone ? `${zone.name.toUpperCase()} / ${stage}` : 'PRACTICE';
    const confirm = this.page === 'confirm';
    const settings = this.page === 'options';
    const guide = this.page === 'guide';
    const help = this.guide.focused?.data;
    if (this.page === 'items') {
      return this.items.view({
        stamp: zone ? { zoneId: zone.id, act: SceneRouter.stage } : undefined,
        action: (key) => {
          if (key === 'lever') this.closeItems();
          else if (key === 'settings') this.showOptions();
          else if (key === 'hub') this.showConfirm('main', 'hub');
        },
      });
    }
    return {
      menu: this.activeMenu(), order: this.page === 'main' ? this.mainOrder() : undefined,
      title: confirm ? confirmWords(this.confirmKind).title : settings ? 'SETTINGS' : guide ? 'MOVE GUIDE' : 'PAUSED',
      context, stamp: zone ? { zoneId: zone.id, act: SceneRouter.stage } : undefined, lever: settings || guide ? 'BACK' : 'SELECT',
      hint: guide && typeof help === 'function' ? help() : confirm ? this.confirmNote() : settings ? this.optionHint() : FullScreen.notice() || this.restartText,
      note: !confirm && !settings ? this.relicText : '',
      action: (key) => {
        if (key === 'lever') { if (guide) this.closeGuide(); else if (settings) this.showMain(); else this.activeMenu().activate(); }
        else if (key === 'settings') {
          if (guide) this.closeGuide();
          else if (settings) this.showMain();
          else this.showOptions();
        } else if (key === 'hub') {
          if (confirm && this.confirmKind === 'hub') this.confirm.setFocus(0);
          else this.showConfirm(settings || guide ? 'options' : 'main', 'hub');
        }
      },
    };
  }

  private optionHint(): string {
    const row = this.options.focused;
    if (row === this.skinRow) return SKIN_HINT;
    if (row === this.debugRow) return DEBUG_OVERLAY_HINT;
    return settingHint(row);
  }

  private layout(): void {
    this.sheet.reset();
    this.sheet.layout(this.view());
  }

  protected override paint(g: Gfx): void {
    if (this.open && !Feedback.hidesMenus) this.sheet.draw(g, this.view());
  }
}

/** The F1 overlay of the player in the level now (null in a scene without one). It ships in every build. */
function debugOverlay(): DebugOverlay | null {
  const player = tree.getFirstNodeInGroup('player');
  return player?.children.find((c): c is DebugOverlay => c instanceof DebugOverlay) ?? null;
}

function toggleDebugOverlay(): boolean {
  const overlay = debugOverlay();
  overlay?.setOverlayVisible(!overlay.visible);
  return overlay !== null;
}
