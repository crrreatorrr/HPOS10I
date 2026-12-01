// Zone select: the 4 zones x 2 acts from ZoneRegistry, each act with its
// emerald slot (filled once won), and a BOSS button per zone. Acts whose
// scene isn't built yet, and every act of an unreleased zone
// (ZoneRegistry.isReleased), are greyed out and skipped by navigation.
//
// Acts unlock by progress: the first act is always open, and every other act
// opens once the act before it (the last act of the zone before, for an
// Act 1) has been cleared on this save. That is for new saves: a save that
// existed before this rule keeps every act open, as it always had them. BOSS opens once the zone's last act is cleared; it starts the boss
// arena (stage acts + 1) for practice, and a boss beaten before banks no hub
// Tickets (HubClient). The line under the rows shows the focused act's saved
// best time ("m:ss.cc", or "--:--") and best rank, and each act button
// carries its best rank letter in its top-right corner once it has one.
//
// Choosing an act calls SceneRouter.startZone(); MAIN MENU
// (P, Esc, the gamepad B or the button) returns to the title. Arrows / WASD / D-pad /
// stick move (wrapping), Enter, Space, Start or any jump button chooses
// (except the gamepad's B, which is cancel here: back to the title); mouse
// and touch tap. Music: `zone_select`. Input only counts while it is the current
// scene.
//
// With two or more Relic skins to choose from, a SKIN row cycles the body
// slot (RelicLoadout.cycleBody: left/right or choose). The bottom row is
// MAIN MENU, HUB (to the hub at once: a menu, nothing to confirm), CONTROLS
// (the controller settings overlay) and FULL SCREEN (where the browser allows
// it); the emerald count sits right of the info line. The hub Ticket
// balance is in the hub chrome (src/ui/hub_chrome.ts) on every screen. (The
// old Ticket exchange panel is gone: the hub refuses exchanges for this game.)

import { Audio } from '../../core/audio';
import { Emeralds } from '../../core/emeralds';
import { GameState } from '../../core/game_state';
import { SceneRouter } from '../../core/scene_router';
import { Scenes } from '../../core/scenes';
import { ZoneRegistry, type Zone } from '../../core/zone_registry';
import { HubClient } from '../../hub/hub_client';
import { ITEM_GOLDEN, ITEM_NOBU, ITEM_TIDEBREAKER, RelicLoadout } from '../../hub/relic_loadout';
import type { Gfx } from '../../runtime/gfx';
import { Input, KEY_BINDINGS } from '../../runtime/input';
import { posmod } from '../../runtime/math';
import { Node, type InputEventLike } from '../../runtime/node';
import { Rect2, Vec2 } from '../../runtime/vec2';
import { formatActTime } from '../common/act_time';
import { InputHints } from '../common/input_hints';
import { MenuBackdrop } from '../common/menu_backdrop';
import { MenuList, type Direction, type MenuItem } from '../common/menu';
import { COLORS, drawButton, drawCentered, drawPanel, drawText, UiLayer, PANEL_MARGIN_X, PANEL_MARGIN_Y } from '../common/theme';
import { Display } from '../display';
import { EmeraldIcon } from '../emerald/emerald_icon';
import { CONTROLS_LABEL, fullScreenItem, HUB_LABEL, MAIN_MENU_LABEL } from '../common/standard_items';
import { ControlsScreen, openControls } from '../controls/controls_screen';
import { FullScreen } from '../fullscreen';

export const INPUT_GRACE = 0.25;
const NAME_WIDTH = 132;
const BUTTON_W = 50;
const BOSS_W = 46;
/** The bottom row: MAIN MENU, HUB, CONTROLS, FULL SCREEN. */
const MAIN_W = 80;
const HUB_W = 40;
const CONTROLS_W = 75;
const FULL_W = 127;
const BUTTON_H = 22;
const SLOT = 18;
const ROW_SEP = 4;
const COL_SEP = 4;
const BOX_SEP = 6;
const ROW_W = NAME_WIDTH + (COL_SEP + BUTTON_W + COL_SEP + SLOT) * 2 + COL_SEP + BOSS_W;
const INFO_H = 9;
export const UNLOCK_HINT = 'CLEAR AN ACT TO OPEN THE NEXT ONE';
export const BOSS_REPLAY_NOTE = 'BOSS REPLAY: NO HUB TICKETS';
const SKIN_W = BUTTON_W * 2 + COL_SEP * 2 + SLOT;
/** Space between the title and the bottom hint where the panel is centred (zone_select.tscn). */
const AREA_TOP = 34;
const AREA_BOTTOM = 220;
/**
 * Bottom hint for the keyboard, from the bindings: Enter (accept) or a jump
 * key starts, and the pause keys that are not also accept (P; Esc is never
 * offered) go back. "PAUSE: BACK" read wrong, since Enter is a pause key too.
 */
export function hintKeys(): string {
  const accept = InputHints.firstKey('ui_accept');
  const back = InputHints.keysFor('pause')
    .filter((code) => !KEY_BINDINGS.ui_accept.includes(code))
    .map((code) => InputHints.keyLabel(code))
    .join(' / ');
  const start = accept !== '' ? `JUMP OR ${accept}` : 'JUMP';
  return back !== '' ? `${start}: START     ${back}: BACK TO TITLE` : `${start}: START`;
}
export const HINT_TOUCH = 'TAP AN ACT TO START     TAP BACK FOR THE TITLE';

/**
 * Acts unlock by progress: the very first act is open; any other needs the act
 * before it cleared (across zones, bosses not counted), or to have been
 * cleared itself already. A save from before the rule (progress v0 or v1,
 * when every act could be picked) keeps every act open.
 */
export function isActUnlocked(zoneId: string, act: number): boolean {
  const zones = ZoneRegistry.allZones(false);
  const zi = zones.findIndex((z) => z.id === zoneId);
  if (zi < 0 || HubClient.allActsUnlocked()) return true;
  if (HubClient.isCleared(zoneId, act)) return true;
  if (act > 1) return HubClient.isCleared(zoneId, act - 1);
  if (zi === 0) return true;
  const before = zones[zi - 1]!;
  return HubClient.isCleared(before.id, before.acts.length);
}

/** The boss arena opens from the zone select once the zone's last act is cleared. */
export function isBossUnlocked(zoneId: string): boolean {
  const zone = ZoneRegistry.getZone(zoneId);
  return !!zone && zone.boss !== '' && HubClient.isCleared(zoneId, zone.acts.length);
}
/** On a gamepad B is a jump button too, but here it goes back (ui_cancel wins). */
export function hintPad(): string {
  return `${InputHints.padKeys('ui_accept')}: START     ${InputHints.padKeys('ui_cancel')}: BACK TO TITLE`;
}
export const HINT_PAD = hintPad();

export interface BossEntry {
  zoneId: string;
  /** The boss stage (acts + 1). */
  stage: number;
  open: boolean;
  /** Index in the menu, or -1 when locked. */
  item: number;
}

export interface ActEntry {
  zoneId: string;
  act: number;
  open: boolean;
  /** Index in the menu, or -1 when locked. */
  item: number;
  slot: EmeraldIcon;
}

export function skinLabel(body: string): string {
  switch (body) {
    case ITEM_GOLDEN:
      return 'GOLDEN';
    case ITEM_NOBU:
      return 'NOBU';
    case ITEM_TIDEBREAKER:
      return 'TIDEBREAKER';
  }
  return 'NONE';
}

class ZoneSelectLayer extends UiLayer {
  constructor(private readonly screen: ZoneSelect) {
    super('Layer', 10);
  }

  protected override paint(g: Gfx): void {
    this.screen.paint(g);
  }
}

export class ZoneSelect extends Node {
  readonly menu: MenuList;
  readonly acts: ActEntry[] = [];
  readonly bosses: BossEntry[] = [];
  /** Rows of menu indices (-1 where an act or boss can't be played), then the skin row, then [Main menu, Hub, Controls, Full screen]. */
  readonly grid: number[][] = [];
  /** MAIN MENU (back to the title). */
  readonly backIndex: number;
  readonly hubIndex: number;
  readonly controlsIndex: number;
  /** FULL SCREEN, or -1 where the browser can't go full screen. */
  readonly fullScreenIndex: number;
  readonly skinIndex: number;
  private readonly layer: ZoneSelectLayer;
  private readonly zones: { zone: Zone; open: boolean; y: number }[] = [];
  private panel = new Rect2();
  private infoY = 0;
  private busy = false;
  private controlsWasOpen = false;

  constructor() {
    super('ZoneSelect');
    this.layer = this.addChild(new ZoneSelectLayer(this));
    this.layer.addChild(new MenuBackdrop(196, 0.35), 0);
    this.menu = new MenuList([], {
      onCancel: () => this.back(),
      cancelOnPause: true,
      grace: INPUT_GRACE,
      links: (i, d) => this.link(i, d),
    });
    const items = this.menu.items;
    const zones = ZoneRegistry.allZones(false);
    const showSkin = RelicLoadout.resolve().body_choices.length >= 2;
    const rows = zones.length;
    const contentH = rows * BUTTON_H + (rows - 1) * ROW_SEP + ROW_SEP + INFO_H + (showSkin ? ROW_SEP + BUTTON_H : 0) + BOX_SEP + BUTTON_H;
    const panelW = ROW_W + PANEL_MARGIN_X * 2;
    const panelH = contentH + PANEL_MARGIN_Y * 2;
    this.panel = new Rect2(Math.floor((424 - panelW) / 2), AREA_TOP + Math.floor((AREA_BOTTOM - AREA_TOP - panelH) / 2), panelW, panelH);
    const left = this.panel.x + PANEL_MARGIN_X;
    let y = this.panel.y + PANEL_MARGIN_Y;
    for (const zone of zones) {
      const released = ZoneRegistry.isReleased(zone.id);
      const row: number[] = [];
      let anyOpen = false;
      let x = left + NAME_WIDTH + COL_SEP;
      for (let act = 1; act <= zone.acts.length; act++) {
        const path = ZoneRegistry.stagePath(zone.id, act);
        const open = released && path !== '' && Scenes.exists(path) && isActUnlocked(zone.id, act);
        anyOpen = anyOpen || open;
        const index = items.length;
        items.push({
          label: `ACT ${act}`,
          rect: new Rect2(x, y, BUTTON_W, BUTTON_H),
          enabled: open,
          onSelect: () => this.choose(zone.id, act),
          data: { zoneId: zone.id, act },
          draw: (g, item, state) => {
            drawButton(g, item.rect, `ACT ${act}`, state);
            const rank = HubClient.bestRank(zone.id, act);
            if (rank) drawText(g, rank, item.rect.right - 8, item.rect.y + 1, 'label', { color: COLORS.gold });
          },
        });
        row.push(open ? index : -1);
        x += BUTTON_W + COL_SEP;
        const slot = new EmeraldIcon({ small: true, empty: !GameState.hasEmerald(zone.id, act), bob: false, spinSpeed: 0.5, phase: act * 0.7 });
        slot.position = new Vec2(x + SLOT / 2, y + BUTTON_H / 2);
        this.layer.addChild(slot);
        this.acts.push({ zoneId: zone.id, act, open, item: open ? index : -1, slot });
        x += SLOT + COL_SEP;
      }
      if (zone.boss !== '') {
        const stage = zone.acts.length + 1;
        const bossOpen = released && Scenes.exists(zone.boss) && isBossUnlocked(zone.id);
        const index = items.length;
        items.push({
          label: 'BOSS',
          rect: new Rect2(x, y, BOSS_W, BUTTON_H),
          enabled: bossOpen,
          onSelect: () => this.choose(zone.id, stage),
          data: { zoneId: zone.id, act: stage, boss: true },
        });
        row.push(bossOpen ? index : -1);
        this.bosses.push({ zoneId: zone.id, stage, open: bossOpen, item: bossOpen ? index : -1 });
      }
      this.zones.push({ zone, open: anyOpen, y });
      this.grid.push(row);
      y += BUTTON_H + ROW_SEP;
    }
    this.infoY = y;
    y += INFO_H + ROW_SEP;
    if (showSkin) {
      this.skinIndex = items.length;
      items.push({
        label: () => `SKIN: ${skinLabel(RelicLoadout.resolve().body)}`,
        rect: new Rect2(left + NAME_WIDTH + COL_SEP, y, SKIN_W, BUTTON_H),
        onSelect: () => this.cycleSkin(1),
        onStep: (step) => this.cycleSkin(step, false),
      });
      this.grid.push([this.skinIndex]);
      y += BUTTON_H + ROW_SEP;
    } else {
      this.skinIndex = -1;
    }
    y += BOX_SEP - ROW_SEP;
    let bx = left;
    const place = (w: number): Rect2 => {
      const r = new Rect2(bx, y, w, BUTTON_H);
      bx += w + COL_SEP;
      return r;
    };
    this.backIndex = items.length;
    items.push({ label: MAIN_MENU_LABEL, rect: place(MAIN_W), onSelect: () => this.back() });
    this.hubIndex = items.length;
    items.push({ label: HUB_LABEL, rect: place(HUB_W), onSelect: () => this.toHub() });
    this.controlsIndex = items.length;
    items.push({ label: CONTROLS_LABEL, rect: place(CONTROLS_W), onSelect: () => this.showControls() });
    const fs = fullScreenItem(place(FULL_W));
    this.fullScreenIndex = fs ? items.length : -1;
    if (fs) items.push(fs);
    this.grid.push(fs ? [this.backIndex, this.hubIndex, this.controlsIndex, this.fullScreenIndex] : [this.backIndex, this.hubIndex, this.controlsIndex]);
    this.menu.focus = this.firstButton();
  }

  override ready(): void {
    Audio.playMusic('zone_select');
    this.menu.reset(this.firstButton());
  }

  override process(delta: number): void {
    if (ControlsScreen.blocking()) {
      this.controlsWasOpen = true;
      return;
    }
    if (this.controlsWasOpen) {
      this.controlsWasOpen = false;
      this.menu.reset(this.menu.focus);
    }
    this.menu.enabled = !this.busy && this.isCurrent();
    this.menu.update(delta);
  }

  override input(ev: InputEventLike): void {
    if (this.busy || !this.isCurrent() || ControlsScreen.blocking()) return;
    this.menu.handleEvent(ev);
  }

  /** CONTROLS over the zone select; its MAIN MENU and HUB do what this screen's do. */
  showControls(): void {
    openControls({ mainMenu: () => this.back(), hub: () => this.toHub(), alive: () => this.isCurrent() && !this.busy });
  }

  private isCurrent(): boolean {
    return this.isInsideTree() && this.tree.currentScene === this;
  }

  /** The first playable act (or BACK). */
  firstButton(): number {
    for (const row of this.grid) for (const i of row) if (i >= 0) return i;
    return this.backIndex;
  }

  emeraldSlots(): EmeraldIcon[] {
    return this.acts.map((a) => a.slot);
  }

  focusedItem(): MenuItem | null {
    return this.menu.focused;
  }

  /** Starts an act (only the first choice counts). The menu plays menu_select. */
  choose(zoneId: string, act: number): void {
    if (this.busy) return;
    this.busy = true;
    SceneRouter.startZone(zoneId, act);
  }

  back(): void {
    if (this.busy) return;
    this.busy = true;
    Audio.playSfx('menu_select');
    SceneRouter.goTitle();
  }

  /** Straight to the hub: the zone select is a menu, so nothing is asked. */
  toHub(): void {
    if (this.busy) return;
    this.busy = true;
    // Still here later (a blocked navigation, Back from the hub): the menu works again.
    HubClient.exitAbandoned.once(() => (this.busy = false), this);
    void HubClient.exitToHub();
  }

  isBusy(): boolean {
    return this.busy;
  }

  hintText(): string {
    if (Display.isTouch) return HINT_TOUCH;
    return Input.lastDevice === 'pad' ? hintPad() : hintKeys();
  }

  /** The line under the zone rows: the focused act's best time, the boss note, or how acts unlock. */
  infoText(): string {
    const d = this.menu.focused?.data as { zoneId: string; act: number; boss?: boolean } | undefined;
    if (d?.boss) return HubClient.isCleared(d.zoneId, d.act) ? BOSS_REPLAY_NOTE : 'BOSS ARENA';
    if (d) return `ACT ${d.act}   BEST ${formatActTime(HubClient.bestTime(d.zoneId, d.act))}   RANK ${HubClient.bestRank(d.zoneId, d.act) ?? '-'}`;
    return this.acts.some((a) => !a.open) ? UNLOCK_HINT : '';
  }

  /** The emerald count ("<NAME>  1 / 8"), right of the info line. */
  emeraldText(): string {
    return `${Emeralds.NAME.toUpperCase()}  ${GameState.emeraldCount()} / ${Emeralds.total()}`;
  }

  private cycleSkin(step: number, sound = true): boolean {
    if (!RelicLoadout.cycleBody(step)) return false;
    if (sound) Audio.playSfx('menu_move');
    return true;
  }

  // --- Grid focus: skips locked acts and wraps (ports _in_row / _in_column). ---

  private link(index: number, dir: Direction): number {
    let r = -1;
    let c = -1;
    for (let i = 0; i < this.grid.length && r < 0; i++) {
      const j = this.grid[i]!.indexOf(index);
      if (j >= 0) {
        r = i;
        c = j;
      }
    }
    if (r < 0) return this.firstButton();
    switch (dir) {
      case 'left':
        return this.inRow(r, c, -1);
      case 'right':
        return this.inRow(r, c, 1);
      case 'up':
        return this.inColumn(r, c, -1);
      default:
        return this.inColumn(r, c, 1);
    }
  }

  private inRow(r: number, c: number, step: number): number {
    const row = this.grid[r]!;
    for (let i = 1; i <= row.length; i++) {
      const other = row[posmod(c + step * i, row.length)]!;
      if (other >= 0) return other;
    }
    return row[c]!;
  }

  private inColumn(r: number, c: number, step: number): number {
    for (let i = 1; i <= this.grid.length; i++) {
      const row = this.grid[posmod(r + step * i, this.grid.length)]!;
      const same = row[Math.min(c, row.length - 1)]!;
      if (same >= 0) return same;
      for (const other of row) if (other >= 0) return other;
    }
    return this.grid[r]![c]!;
  }

  // --- Drawing ---------------------------------------------------------------------

  /** @internal (the layer's painter) */
  paint(g: Gfx): void {
    drawCentered(g, 'ZONE SELECT', 8, 'title');
    drawPanel(g, this.panel);
    const left = this.panel.x + PANEL_MARGIN_X;
    for (const z of this.zones) {
      const ty = z.y + Math.floor((BUTTON_H - 11) / 2) + 1;
      if (z.open) drawText(g, z.zone.name.toUpperCase(), left, ty, 'hudLabel');
      else drawText(g, z.zone.name.toUpperCase(), left, ty, 'hudValue', { color: COLORS.locked });
    }
    if (this.skinIndex >= 0) {
      const it = this.menu.items[this.skinIndex]!;
      const ty = it.rect.y + Math.floor((BUTTON_H - 11) / 2) + 1;
      drawText(g, RelicLoadout.resolve().ranked ? 'RELIC  RANKED' : 'RELIC', left, ty, 'hudLabel');
    }
    this.menu.draw(g);
    const inner = this.panel.w - PANEL_MARGIN_X * 2;
    drawText(g, this.infoText(), left, this.infoY, 'outline', { color: COLORS.soft });
    drawText(g, this.emeraldText(), left, this.infoY, 'label', { align: 'right', width: inner, color: COLORS.gold });
    drawCentered(g, FullScreen.notice() || this.hintText(), 225, 'outline');
  }
}
