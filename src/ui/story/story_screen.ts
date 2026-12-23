// A skippable story card: the opening, a zone title, the broken door, or the
// unfinished seam. Jump, accept, pause or a tap leaves after a short grace.
// Watching it to the end leaves on its own. Nothing here waits for a second
// confirm. The run underneath has not started yet, or (after The Executive)
// the credits are next; that card ignores presses left over from the tally
// (PressGate). Each beat plays one voice blip as it appears.

import { Audio } from '../../core/audio';
import { SceneRouter } from '../../core/scene_router';
import { STORY_SCENE } from '../../core/scenes';
import { ZoneRegistry } from '../../core/zone_registry';
import { Color } from '../../runtime/color';
import type { Gfx } from '../../runtime/gfx';
import { Input } from '../../runtime/input';
import { Node, type InputEventLike } from '../../runtime/node';
import { VIEW_H, VIEW_W } from '../../runtime/tree';
import { setCue, storyZone, type StoryCue } from '../../story/cue';
import { StoryFlags } from '../../story/flags';
import { beatSeconds, beatsFor, cardLines, INPUT_GRACE, type StoryLine } from '../../story/lines';
import { MenuBackdrop } from '../common/menu_backdrop';
import { PressGate } from '../common/press_gate';
import { Display } from '../display';
import { LOADING_TEXT } from '../loading_sign';
import { COLORS, drawCentered, lineHeight, UiLayer, type TextStyle } from '../common/theme';
import { playBlip } from './story_overlay';

/** The mansion is cream stone: white words need it darker. */
const PALE_DIM = 0.4;

class StoryPaint extends UiLayer {
  constructor(private readonly screen: StoryScreen) {
    super('StoryPaint', 10);
  }

  protected override paint(g: Gfx): void {
    this.screen.paint(g);
  }
}

export class StoryScreen extends Node {
  readonly beats: StoryLine[][];
  beat = 0;
  private clock = 0;
  /** The cards after the last tally: the credits are next, so tapping through must not skip them. */
  private readonly gate: PressGate | null;
  private leaving = false;

  constructor(readonly cue: StoryCue) {
    super('Story');
    this.beats = beatsFor(cue);
    const dim = cue.kind === 'incomplete' ? 0.62 : cue.kind === 'portal' ? 0.28 : storyZone(cue) === 'z3_capital_mansion' ? PALE_DIM : 0.12;
    this.gate = cue.kind === 'incomplete' || cue.kind === 'portal' ? new PressGate(INPUT_GRACE) : null;
    this.addChild(new MenuBackdrop(196, dim, storyZone(cue)));
    this.addChild(new StoryPaint(this));
  }

  override ready(): void {
    if (this.cue.kind === 'opening') StoryFlags.markOpening();
    if (this.cue.kind === 'portal') StoryFlags.markRing();
    if (this.cue.kind === 'card') this.markWear();
    if (this.cue.kind === 'portal' || this.cue.kind === 'incomplete') Audio.playMusic('title');
    else this.playZoneMusic();
    playBlip(this.lines());
  }

  isLeaving(): boolean {
    return this.leaving;
  }

  lines(): StoryLine[] {
    return this.beats[this.beat] ?? [];
  }

  override process(delta: number): void {
    if (this.leaving) return;
    this.clock += delta;
    this.gate?.update(delta);
    if ((Input.isActionJustPressed('jump') || Input.isActionJustPressed('ui_accept') || Input.isActionJustPressed('pause')) && this.accepts()) {
      this.finish(true);
      return;
    }
    if (this.clock < beatSeconds(this.cue.kind)) return;
    this.clock = 0;
    this.beat += 1;
    if (this.beat >= this.beats.length) this.finish(false);
    else playBlip(this.lines());
  }

  override input(ev: InputEventLike): void {
    if (this.leaving) return;
    if (ev.kind === 'pointer' && ev.pressed && !ev.echo && this.accepts()) this.finish(true);
  }

  /** Whether the press that just came counts. */
  private accepts(): boolean {
    return this.gate ? this.gate.press() : this.clock >= INPUT_GRACE;
  }

  /** The line at the bottom: how to skip, or that the stage is still on its way. */
  hintText(): string {
    if (this.leaving) return LOADING_TEXT;
    return (this.gate ? this.gate.isOpen() : this.clock >= INPUT_GRACE) ? (Display.isTouch ? 'TAP TO SKIP' : 'JUMP OR TAP TO SKIP') : '';
  }

  /** Skip leaves at once. Watching the opening through still offers the zone card. */
  finish(skipped: boolean): void {
    if (this.leaving) return;
    this.leaving = true;
    if (this.cue.kind === 'opening' && !skipped && cardLines(this.cue.zoneId, this.cue.stage)) {
      setCue({ kind: 'card', zoneId: this.cue.zoneId, stage: this.cue.stage });
      SceneRouter.changeTo(STORY_SCENE);
      return;
    }
    if (this.cue.kind === 'portal' || this.cue.kind === 'incomplete') {
      SceneRouter.goEnding();
      return;
    }
    SceneRouter.resumeAfterStory();
  }

  paint(g: Gfx): void {
    this.paintSky(g);
    const lines = this.lines();
    let y = 78;
    for (const line of lines) {
      if (line.speaker !== '') {
        drawCentered(g, line.speaker, y, 'outline', { color: COLORS.gold });
        y += lineHeight('outline') + 2;
      }
      const style: TextStyle = line.speaker === '' && line.text === line.text.toUpperCase() && line.text.length <= 24 ? 'title' : 'hudValue';
      drawCentered(g, line.text, y, style);
      y += lineHeight(style) + 8;
    }
    drawCentered(g, this.hintText(), VIEW_H - 16, 'outline');
  }

  private markWear(): void {
    if (this.cue.kind !== 'card') return;
    const zone = ZoneRegistry.getZone(this.cue.zoneId);
    if (!zone) return;
    if (zone.accessory === 'wizard_hat' && this.lines().some((line) => line.text.startsWith('Wizard hat'))) StoryFlags.markHat();
    if (zone.accessory === 'sunglasses' && this.lines().some((line) => line.text.startsWith('Sunglasses'))) StoryFlags.markGlasses();
  }

  private playZoneMusic(): void {
    const zoneId = this.cue.kind === 'opening' || this.cue.kind === 'card' ? this.cue.zoneId : '';
    const zone = ZoneRegistry.getZone(zoneId);
    if (!zone) return;
    const stage = this.cue.kind === 'opening' || this.cue.kind === 'card' ? this.cue.stage : 1;
    // The card for the stage the router prepared: its full stage audio (a boss card plays the
    // boss approach on that boss's own theme, not the shared track with no stage context).
    if (SceneRouter.currentZone()?.id === zone.id && SceneRouter.stage === stage) SceneRouter.stageAudio();
    else Audio.playMusic(stage > zone.acts.length ? 'boss' : zone.music);
  }

  /** A ring of lights. The seam's ring is open; the shortfall's lights stay apart. */
  private paintSky(g: Gfx): void {
    if (this.cue.kind !== 'portal' && this.cue.kind !== 'incomplete' && this.cue.kind !== 'opening') return;
    const cx = VIEW_W / 2;
    const cy = 48;
    const count = this.cue.kind === 'incomplete' ? 5 : 8;
    const span = this.cue.kind === 'portal' ? Math.PI * 1.35 : Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = this.cue.kind === 'incomplete' ? i * 0.7 - 1.2 : -Math.PI / 2 - span / 2 + span * (i / Math.max(1, count - 1));
      const x = cx + Math.cos(a) * 70;
      const y = cy + Math.sin(a) * (this.cue.kind === 'incomplete' ? 10 : 16);
      g.rect(Math.round(x), Math.round(y), 3, 3, this.cue.kind === 'incomplete' ? new Color(0.35, 0.4, 0.55) : COLORS.gold);
    }
  }
}
