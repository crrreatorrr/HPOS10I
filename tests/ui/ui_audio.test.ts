// WP4 audio hooks in the UI (docs/audio/SOUND_ARCHITECTURE.md §2.10): menu sounds,
// the volume rows, pause/resume, the tally, story blips and the HUD's hurry ticks. Calls are
// read from a spy on Audio.play, so they do not depend on how the engine records history.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Audio } from '../../src/core/audio';
import { Difficulty } from '../../src/core/difficulty';
import { GameState, TIME_LIMIT } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { Settings, VOLUME_STEPS } from '../../src/core/settings';
import { ZoneRegistry } from '../../src/core/zone_registry';
import { HubClient } from '../../src/hub/hub_client';
import { memoryStore, SAVE_KEYS, Storage } from '../../src/hub/storage';
import { RelicLoadout } from '../../src/hub/relic_loadout';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { Rect2, Vec2 } from '../../src/runtime/vec2';
import { MenuList } from '../../src/ui/common/menu';
import { Display } from '../../src/ui/display';
import { HURRY_COUNTDOWN_SECONDS, hurryTick, powerUpLowTick, TIME_WARN_SECONDS } from '../../src/ui/hud/hud';
import { OPTION_ROWS, PauseMenu } from '../../src/ui/pause/pause_menu';
import { registerUiScenes } from '../../src/ui/setup';
import { blipFor, speakerFamily, StoryOverlay } from '../../src/ui/story/story_overlay';
import { ScoreTally } from '../../src/ui/tally/score_tally';
import { settingItems, settingValue, stepLevel, toggleOption, type OptionRow } from '../../src/ui/ticket_press/settings';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

const PLAY_SCENE = 'test:ui_audio_play';
let overlays: Node[] = [];
let played: { id: string; rate?: number }[] = [];

const frames = (n: number) => tree.advance(n);
function tapAction(a: Action): void {
  Input.actionPress(a, 'test');
  frames(1);
  Input.actionRelease(a, 'test');
  frames(1);
}
const ids = () => played.map((p) => p.id);

function addOverlay<T extends Node>(node: T): T {
  tree.addAutoload(node);
  overlays.push(node);
  return node;
}

beforeEach(() => {
  Storage.use(memoryStore());
  for (const zone of ZoneRegistry.allZones(true)) {
    for (let stage = 1; stage <= zone.acts.length + 1; stage++) {
      const id = ZoneRegistry.stagePath(zone.id, stage);
      if (id !== '') Scenes.register(id, () => new Node('FakeStage'));
    }
  }
  Scenes.register(PLAY_SCENE, () => new Node('Play'));
  registerUiScenes();
  Input.releaseAll();
  Input.lastDevice = 'keyboard';
  tree.paused = false;
  tree.timeScale = 1;
  Display.reset(false);
  GameState.resetGame();
  GameState.clearEmeralds();
  Settings.reset();
  RelicLoadout.reset();
  HubClient.save.loadAll();
  HubClient.lastBanked = null;
  HubClient.lastClear = null;
  tree.changeSceneNow(() => new Node('Empty'));
  frames(1);
  played = [];
  vi.spyOn(Audio, 'play').mockImplementation((id: string, opts?: { rate?: number }) => {
    played.push({ id, rate: opts?.rate });
  });
});

afterEach(() => {
  for (const o of overlays) o.free();
  overlays = [];
  Input.releaseAll();
  tree.paused = false;
  vi.restoreAllMocks();
});

describe('MenuList sounds', () => {
  class Host extends Node {
    constructor(readonly menu: MenuList) {
      super('Host');
    }
    override process(delta: number): void {
      this.menu.update(delta);
    }
  }

  function host(opts: { cancel?: () => void } = {}) {
    const chosen: string[] = [];
    const items = ['A', 'B', 'C', 'D'].map((label, i) => ({
      label,
      rect: new Rect2(10, 10 + i * 20, 100, 18),
      enabled: label !== 'C',
      sound: label === 'D' ? null : undefined,
      onSelect: () => chosen.push(label),
    }));
    const h = tree.changeSceneNow(() => new Host(new MenuList(items, { onCancel: opts.cancel ?? null }))) as Host;
    frames(1);
    return { h, chosen };
  }

  it('moves, chooses and goes back with the ui ids', () => {
    let cancelled = 0;
    const { h } = host({ cancel: () => cancelled++ });
    tapAction('ui_down');
    expect(ids()).toEqual(['ui_menu_move']);
    tapAction('ui_accept');
    expect(ids()).toEqual(['ui_menu_move', 'ui_menu_select']);
    tapAction('ui_cancel');
    expect(cancelled).toBe(1);
    expect(ids().at(-1)).toBe('ui_menu_back');
    expect(h.menu.focus).toBe(1);
  });

  it('an item with sound null chooses quietly (it plays its own)', () => {
    const { h, chosen } = host();
    h.menu.setFocus(3, true);
    tapAction('ui_accept');
    expect(chosen).toEqual(['D']);
    expect(ids()).toEqual([]);
  });

  it('a locked item answers with ui_error, by key or by finger', () => {
    const { h, chosen } = host();
    h.menu.activate(2);
    expect(chosen).toEqual([]);
    expect(ids()).toEqual(['ui_error']);
    played = [];
    h.menu.handleEvent({ kind: 'pointer', pressed: true, pointer: new Vec2(20, 55), echo: false } as never);
    expect(ids()).toEqual(['ui_error']);
  });

  it('a left/right step that did something plays its step sound', () => {
    const steps: number[] = [];
    const items = [
      { label: 'A', rect: new Rect2(), onStep: (s: number) => (steps.push(s), true) },
      { label: 'B', rect: new Rect2(), stepSound: null, onStep: () => true },
    ];
    const h = tree.changeSceneNow(() => new Host(new MenuList(items))) as Host;
    frames(1);
    tapAction('ui_right');
    expect(steps).toEqual([1]);
    expect(ids()).toEqual(['ui_menu_move']);
    h.menu.setFocus(1, true);
    tapAction('ui_left');
    expect(ids()).toEqual(['ui_menu_move']);
  });
});

describe('volume rows', () => {
  const row = (key: string): OptionRow => OPTION_ROWS.find((r) => r.key === key)!;

  it('VOLUME, MUSIC and EFFECTS follow SOUND as level rows', () => {
    const keys = OPTION_ROWS.map((r) => r.key);
    const at = keys.indexOf('muted');
    expect(keys.slice(at, at + 4)).toEqual(['muted', 'volMaster', 'volMusic', 'volSfx']);
    expect(OPTION_ROWS.slice(at + 1, at + 4).map((r) => [r.label, r.kind])).toEqual([
      ['VOLUME', 'level'], ['MUSIC', 'level'], ['EFFECTS', 'level'],
    ]);
    expect(OPTION_ROWS.filter((r) => r.kind === 'level')).toHaveLength(3);
  });

  it('steps clamp to 0–10, select wraps 10 → 0, and the volumes go to Audio at once', () => {
    const setVolumes = vi.spyOn(Audio, 'setVolumes');
    const music = row('volMusic');
    const items = settingItems();
    const item = items.find((it) => it.data === music)!;
    expect(settingValue(item)).toBe(`${VOLUME_STEPS}/${VOLUME_STEPS}`);
    expect(item.onStep!(1)).toBe(true);
    expect(Settings.data.volMusic).toBe(10);
    expect(item.onStep!(-1)).toBe(true);
    item.onStep!(-1);
    expect(Settings.data.volMusic).toBe(8);
    expect(settingValue(item)).toBe('8/10');
    expect(setVolumes).toHaveBeenLastCalledWith({ master: 1, music: 0.8, sfx: 1 });
    for (let i = 0; i < 20; i++) stepLevel(music, -1);
    expect(Settings.data.volMusic).toBe(0);
    Settings.set('volMusic', 10);
    item.onSelect!();
    expect(Settings.data.volMusic).toBe(0);
    item.onSelect!();
    expect(Settings.data.volMusic).toBe(1);
    expect(Settings.data.volMaster).toBe(10);
    expect(Settings.data.volSfx).toBe(10);
  });

  it('toggleOption leaves level rows alone; toggles play their own sound, a blocked one ui_error', () => {
    toggleOption(row('volSfx'));
    expect(Settings.data.volSfx).toBe(10);
    expect(ids()).toEqual([]);
    toggleOption(row('extraMoves'));
    expect(Settings.data.extraMoves).toBe(false);
    expect(ids()).toEqual(['ui_settings_toggle']);
    Settings.set('comfortMotion', true);
    toggleOption(row('screenShake'));
    expect(ids()).toEqual(['ui_settings_toggle', 'ui_error']);
  });

  it('in the pause menu, left/right on EFFECTS previews the new level with ui_menu_move', () => {
    const setVolumes = vi.spyOn(Audio, 'setVolumes');
    const pm = addOverlay(new PauseMenu());
    SceneRouter.openScene(PLAY_SCENE);
    frames(2);
    tapAction('pause');
    tapAction('ui_down');
    tapAction('ui_accept'); // SETTINGS
    expect(pm.page).toBe('options');
    // Five more, and the hidden SKIN, DEBUG OVERLAY and SIGN IN.
    expect(pm.options.items.length).toBe(OPTION_ROWS.length + 8);
    pm.options.setFocus(OPTION_ROWS.findIndex((r) => r.key === 'volSfx'), true);
    played = [];
    tapAction('ui_left');
    expect(Settings.data.volSfx).toBe(9);
    expect(setVolumes).toHaveBeenLastCalledWith({ master: 1, music: 1, sfx: 0.9 });
    expect(ids()).toEqual(['ui_menu_move']);
    // A toggle row plays the toggle sound, not the menu's.
    pm.options.setFocus(OPTION_ROWS.findIndex((r) => r.key === 'extraMoves'), true);
    played = [];
    tapAction('ui_accept');
    expect(ids()).toEqual(['ui_settings_toggle']);
  });
});

describe('pause sounds', () => {
  it('ui_pause on open, the resume stand-in (back at rate 1.1) first on cancel, back from settings', () => {
    const pm = addOverlay(new PauseMenu());
    SceneRouter.openScene(PLAY_SCENE);
    frames(2);
    tapAction('pause');
    expect(pm.isOpen()).toBe(true);
    expect(ids()).toEqual(['ui_pause']);
    tapAction('ui_down');
    tapAction('ui_accept'); // SETTINGS
    played = [];
    tapAction('ui_cancel');
    expect(pm.page).toBe('main');
    expect(ids()).toContain('ui_menu_back');
    played = [];
    tapAction('ui_cancel');
    expect(played[0]).toEqual({ id: 'ui_menu_back', rate: 1.1 });
    frames(4);
    expect(pm.isOpen()).toBe(false);
  });
});

describe('zone select', () => {
  it('START on a locked ticket plays ui_error and starts nothing', () => {
    const start = vi.spyOn(SceneRouter, 'startZone').mockImplementation(() => undefined);
    const zs = tree.changeSceneNow(() => new ZoneSelect()) as ZoneSelect;
    frames(20);
    tapAction('ui_right'); // act 2: locked on a fresh save
    expect(zs.unlocked(zs.selected())).toBe(false);
    played = [];
    tapAction('ui_accept');
    expect(start).not.toHaveBeenCalled();
    expect(ids()).toEqual(['ui_error']);
    tapAction('ui_left');
    played = [];
    tapAction('ui_accept');
    expect(start).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['ui_menu_select']);
  });
});

describe('score tally sounds', () => {
  it('ticks, lands the total once with the rank, and plays the emerald and new-record stingers', () => {
    const par = Difficulty.parFor('z1_retro_rush_hills', 1)!;
    GameState.startLevel('z1_retro_rush_hills', 1);
    GameState.levelTime = par * 0.5;
    GameState.attemptTime = par * 0.5;
    GameState.tickets = 3;
    GameState.completeLevel();
    HubClient.lastClear = { zone: 'z1_retro_rush_hills', act: 1, time: par * 0.5, previousBest: null, newBest: true, rank: 'S', previousRank: null, newRank: true, clean: true };
    const tally = new ScoreTally('z1_retro_rush_hills');
    tree.root.addChild(tally);
    for (let i = 0; i < 60 * 10 && !tally.isFinished(); i++) frames(1);
    const list = ids();
    expect(list).toContain('ui_tally_tick');
    expect(list).toContain('stg_emerald_get');
    expect(list.filter((id) => id === 'ui_tally_total')).toHaveLength(1);
    expect(list.filter((id) => id === 'stg_new_record')).toHaveLength(1);
    expect(list).toContain('ui_tally_bonus');
    expect(list.indexOf('ui_tally_bonus')).toBeLessThan(list.indexOf('ui_tally_total'));
    tally.free();
  });

  it('a skip lands the total at once; no record stinger without a new best', () => {
    GameState.startLevel('z1_retro_rush_hills', 1);
    GameState.levelTime = 400;
    GameState.attemptTime = 400;
    GameState.tickets = 10;
    GameState.completeLevel();
    const tally = new ScoreTally('z1_retro_rush_hills');
    tree.root.addChild(tally);
    frames(2);
    tally.skip();
    expect(ids().filter((id) => id === 'ui_tally_total')).toHaveLength(1);
    expect(ids()).not.toContain('stg_new_record');
    tally.skip();
    expect(ids().filter((id) => id === 'ui_tally_total')).toHaveLength(1);
    tally.free();
  });
});

describe('story blips', () => {
  it('keys the blip by speaker family (NOBU is the hero blip lower)', () => {
    expect(speakerFamily('SPROTO')).toBe('hero');
    expect(speakerFamily('NOBU')).toBe('hero');
    expect(speakerFamily('')).toBe('narrator');
    expect(speakerFamily('THE RUG PULL')).toBe('boss');
    expect(blipFor([{ speaker: 'SPROTO', text: 'Hi.' }])).toEqual({ id: 'ui_blip_hero', rate: 1 });
    expect(blipFor([{ speaker: 'NOBU', text: 'Hi.' }])).toEqual({ id: 'ui_blip_hero', rate: 0.85 });
    expect(blipFor([{ speaker: '', text: 'ZONE ONE' }])).toEqual({ id: 'ui_blip_narrator', rate: 1 });
    expect(blipFor([{ speaker: '', text: '...' }, { speaker: 'LIBRARY DEMON', text: 'Shh.' }])).toEqual({ id: 'ui_blip_boss', rate: 1 });
    expect(blipFor([{ speaker: 'SPROTO', text: '' }])).toBeNull();
    expect(blipFor([])).toBeNull();
  });

  it('the overlay plays one blip when lines appear', () => {
    const overlay = new StoryOverlay();
    overlay.show([{ speaker: 'BROCCOLI HEAD', text: 'Eat up.' }, { speaker: 'BROCCOLI HEAD', text: 'Now.' }], 2);
    expect(played).toEqual([{ id: 'ui_blip_boss', rate: 1 }]);
    overlay.show([], 2);
    expect(played).toHaveLength(1);
  });
});

describe('HUD hurry ticks', () => {
  it('once entering the last minute, then every second from 9:50, never at time over', () => {
    const minute = TIME_LIMIT - TIME_WARN_SECONDS;
    const countdown = TIME_LIMIT - HURRY_COUNTDOWN_SECONDS;
    expect(hurryTick(minute - 1, minute)).toBe(true);
    expect(hurryTick(minute - 5, minute + 3)).toBe(true);
    expect(hurryTick(minute, minute + 1)).toBe(false);
    expect(hurryTick(countdown - 2, countdown - 1)).toBe(false);
    for (let s = countdown; s < TIME_LIMIT; s++) expect(hurryTick(s - 1, s)).toBe(true);
    expect(hurryTick(TIME_LIMIT - 1, TIME_LIMIT)).toBe(false);
    expect(hurryTick(minute, minute)).toBe(false);
    expect(hurryTick(minute + 1, minute)).toBe(false);
  });

  it('a power-up ticks once per second over its last 3 seconds', () => {
    expect(powerUpLowTick(undefined, 20)).toBe(false);
    expect(powerUpLowTick(4, 3)).toBe(true);
    expect(powerUpLowTick(3, 3)).toBe(false);
    expect(powerUpLowTick(2, 1)).toBe(true);
    expect(powerUpLowTick(1, 0)).toBe(false);
  });
});

describe('ids', () => {
  it('every literal id the UI plays is a manifest id or a legacy name', () => {
    const root = join(__dirname, '../..');
    const manifest = JSON.parse(readFileSync(join(root, 'audio/sound_manifest.json'), 'utf8')) as { sounds: { id: string; legacy?: string | null }[] };
    const known = new Set(manifest.sounds.flatMap((s) => [s.id, ...(s.legacy ? [s.legacy] : [])]));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(join(root, 'src/ui'));
    const found: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/Audio\.(?:play|playSfx)\(\s*'([a-z0-9_]+)'/g)) found.push(m[1]!);
      for (const m of src.matchAll(/(?:sound|stepSound): '([a-z0-9_]+)'/g)) found.push(m[1]!);
    }
    for (const id of ['ui_blip_hero', 'ui_blip_boss', 'ui_blip_narrator']) found.push(id);
    expect(found.length).toBeGreaterThan(10);
    expect(found.filter((id) => !known.has(id))).toEqual([]);
  });
});

// Volume steps persist in the settings file (Settings.set writes it).
describe('volume persistence', () => {
  it('a level change is saved with the other settings', () => {
    stepLevel(OPTION_ROWS.find((r) => r.key === 'volMaster')!, -3);
    const saved = Storage.readJson(SAVE_KEYS.settings) as Record<string, unknown>;
    expect(saved.volMaster).toBe(7);
  });
});
