// One login (hub SDK 0.17.0, src/hub/sdk_next.ts), on SDK doubles, so these run with the vendored
// 0.16.1 too: SIGN IN and what it asks mid-run, the four ways a session ends, and the question on the
// title. tests/hub/one_login_mock.test.ts plays the same against the SDK's own mock hub.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubSdk } from '@hub-sdk';
import { GameState } from '../../src/core/game_state';
import { SceneRouter } from '../../src/core/scene_router';
import { Scenes } from '../../src/core/scenes';
import { GAME_ID, HubClient } from '../../src/hub/hub_client';
import type { ImportOffer, ImportResult, SessionState } from '../../src/hub/sdk_next';
import { memoryStore, Storage } from '../../src/hub/storage';
import { Input, type Action } from '../../src/runtime/input';
import { Node } from '../../src/runtime/node';
import { tree } from '../../src/runtime/tree';
import { labelOf, type MenuList } from '../../src/ui/common/menu';
import { menuLabels } from '../../src/ui/common/standard_items';
import { Display } from '../../src/ui/display';
import { PauseMenu } from '../../src/ui/pause/pause_menu';
import { registerUiScenes } from '../../src/ui/setup';
import { ImportQuestion } from '../../src/ui/zone_select/import_question';
import { ZoneSelect } from '../../src/ui/zone_select/zone_select';

/** The words the SDK has for every game. 0.16.1 has none, so a test that needs them sets them. */
const words = vi.hoisted(() => ({
  ended: undefined as { saved: string; device: string; loaded?: string } | undefined,
  import: undefined as object | undefined,
}));
vi.mock('@hub-sdk', async (load) => ({
  ...(await load<object>()),
  get SESSION_ENDED_TEXT() {
    return words.ended;
  },
  get IMPORT_TEXT() {
    return words.import;
  },
}));

const ZONE = 'z1_retro_rush_hills';
const PLAY_SCENE = 'test:one_login_play';

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** A hub SDK with the members 0.17.0 adds. */
function nextSdk(opts: { session?: boolean; guest?: boolean } = {}) {
  let listener: ((s: SessionState) => void) | null = null;
  let session = opts.session ?? true;
  const calls: string[] = [];
  const sdk = {
    init: async () => ({ playerId: 'p', ranked: false, relics: [], effects: {}, ticketsCapLeft: 20, account: { name: 'kenji', guest: opts.guest ?? false } }),
    getSession: () => (session ? { token: 't', playerId: 'p', game: GAME_ID, ranked: false, expiresAt: Date.now() + 60_000 } : null),
    getTicketBalance: async () => ({ balance: 0 }),
    earnTickets: async (n: number) => (calls.push(`earn ${n}`), { balance: n, capped: false }),
    reportEvent: async (id: string) => (calls.push(`event ${id}`), {}),
    submitScore: async () => ({ accepted: true }),
    exit: () => void calls.push('exit'),
    signIn: (game: string) => void calls.push(`signIn ${game}`),
    onSessionState: (fn: (s: SessionState) => void) => {
      listener = fn;
      return () => (listener = null);
    },
  };
  return {
    calls,
    sdk: sdk as unknown as HubSdk,
    listening: () => listener !== null,
    /** `atLoad`: gone before the page loaded, as the SDK says it from inside init(). */
    end(reason: 'expired' | 'superseded' | 'signed_out' | 'closed', atLoad?: true): void {
      const savesContinue = reason !== 'signed_out';
      if (!savesContinue) session = false;
      listener!({ status: 'ended', reason, savesContinue, atLoad });
    },
  };
}

async function connect(hub: ReturnType<typeof nextSdk>): Promise<void> {
  await HubClient.init({ sdk: hub.sdk, hubUrl: '/hub/' });
  await settle();
}

function clearAct(tickets: number): void {
  SceneRouter.freeScene = '';
  SceneRouter.zoneId = ZONE;
  SceneRouter.stage = 2;
  GameState.startLevel(ZONE, 2);
  GameState.addTickets(tickets);
  GameState.attemptTime = 60;
  GameState.completeLevel();
}

function offerOf(result: ImportResult = 'imported') {
  return { accountName: 'kenji', summary: ['3 acts', '2 best times'], accept: vi.fn(async () => result), decline: vi.fn(async () => undefined) } satisfies ImportOffer;
}

function goto(scene: string): void {
  SceneRouter.changeTo(scene);
  tree.advance(2);
}

let menu: PauseMenu | null = null;

beforeEach(() => {
  words.ended = words.import = undefined;
  Storage.use(memoryStore());
  HubClient.shutdown();
  registerUiScenes();
  Scenes.register(PLAY_SCENE, () => new Node('Play'));
  Input.releaseAll();
  tree.paused = false;
  tree.suspended = false;
  GameState.resetGame();
  goto('title');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  menu?.free();
  menu = null;
  vi.restoreAllMocks();
  HubClient.shutdown();
  tree.paused = false;
  tree.suspended = false;
  SceneRouter.zoneId = '';
  SceneRouter.stage = 1;
});

describe('SIGN IN', () => {
  it('is offered with no session, to a guest and once a session ended, but not in an account\'s session', async () => {
    await connect(nextSdk({ session: false }));
    expect(HubClient.canSignIn).toBe(true);
    await connect(nextSdk({ guest: true }));
    expect(HubClient.canSignIn).toBe(true);
    const named = nextSdk();
    await connect(named);
    expect(HubClient.canSignIn).toBe(false);
    named.end('expired');
    expect(HubClient.canSignIn).toBe(true);
    HubClient.shutdown();
    expect(HubClient.canSignIn).toBe(false);
    expect(named.listening()).toBe(false);
  });

  it('is not offered by an SDK that cannot sign in (0.16.1), nor by a build without a hub', async () => {
    const old = nextSdk({ session: false });
    delete (old.sdk as { signIn?: unknown }).signIn;
    delete (old.sdk as { onSessionState?: unknown }).onSessionState;
    await connect(old);
    expect(HubClient.canSignIn).toBe(false);
    await HubClient.signIn();
    expect(old.calls).toEqual([]);

    // The page of a build with no hub key: whatever the SDK could do, there is no hub to sign in to.
    vi.stubGlobal('window', { location: { hash: '', search: '', host: 'example.test', hostname: 'example.test', pathname: '/' } });
    try {
      await HubClient.init({ serverKey: '', hubUrl: '/hub/' });
      expect(HubClient.canSignIn).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves only once the last save is out, and goes to the hub when the sign-in cannot start', async () => {
    const hub = nextSdk({ guest: true });
    await connect(hub);
    let saved: () => void = () => {};
    vi.spyOn(HubClient.save, 'flush').mockImplementation(() => new Promise<void>((r) => (saved = r)));
    const leaving = HubClient.signIn();
    void HubClient.signIn(); // a second press joins the first
    await settle();
    expect(HubClient.leaving).toBe(true);
    expect(tree.suspended).toBe(true);
    expect(hub.calls).toEqual([]);
    saved();
    await leaving;
    expect(hub.calls).toEqual(['signIn hpos10i']);

    const broken = nextSdk({ guest: true });
    (broken.sdk as { signIn?: unknown }).signIn = () => {
      throw new Error('blocked');
    };
    HubClient.shutdown();
    await connect(broken);
    await HubClient.signIn();
    expect(broken.calls).toEqual(['exit']);
  });

  it('mid-run asks first, and KEEP PLAYING keeps the run; from a menu it goes at once', async () => {
    const hub = nextSdk({ guest: true });
    await connect(hub);
    const signIn = vi.spyOn(HubClient, 'signIn').mockResolvedValue();
    menu = new PauseMenu();
    tree.addAutoload(menu);
    menu.confirmSignIn();
    expect(signIn).toHaveBeenCalledTimes(1);

    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    menu.confirmSignIn();
    expect(signIn).toHaveBeenCalledTimes(1);
    expect([menu.page, menu.confirmKind, tree.paused]).toEqual(['confirm', 'signin', true]);
    // KEEP PLAYING has the focus.
    menu.confirm.focused!.onSelect!();
    tree.advance(4);
    expect(menu.isOpen()).toBe(false);
    expect(tree.paused).toBe(false);
    expect(signIn).toHaveBeenCalledTimes(1);

    menu.confirmSignIn();
    menu.confirm.items[0]!.onSelect!();
    expect(signIn).toHaveBeenCalledTimes(2);
  });
});

describe('SIGN IN without a mouse or a finger', () => {
  const press = (action: Action) => {
    Input.actionPress(action, 'pad');
    tree.advance(1);
    Input.actionRelease(action, 'pad');
    tree.advance(1);
  };
  /** Walks down a list to a row, as a D-pad does. */
  const walkTo = (list: MenuList, label: string) => {
    for (let i = 0; i < list.items.length && labelOf(list.focused!) !== label; i++) press('ui_down');
    expect(labelOf(list.focused!)).toBe(label);
  };
  const question = () => {
    const { title } = (menu as unknown as { view(): { title: string } }).view();
    return [title, ...menuLabels(menu!.confirm.items)];
  };

  it('is a row of the pause menu\'s settings, which asks, and KEEP PLAYING goes back to it', async () => {
    const hub = nextSdk({ guest: true });
    await connect(hub);
    menu = new PauseMenu();
    tree.addAutoload(menu);
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    press('pause');
    walkTo(menu.main, 'OPTIONS');
    press('ui_accept');
    // Last before BACK. A guest needs an account, everyone else only signs in.
    expect(menuLabels(menu.options.items).slice(-2)).toEqual(['CREATE ACCOUNT', 'BACK']);
    walkTo(menu.options, 'CREATE ACCOUNT');
    press('ui_accept');
    expect(question()).toEqual(['CREATE ACCOUNT?', 'CREATE ACCOUNT', 'KEEP PLAYING']);
    press('ui_accept');
    expect(menu.page).toBe('options');
    expect(labelOf(menu.options.focused!)).toBe('CREATE ACCOUNT');

    hub.end('expired');
    tree.advance(1);
    press('ui_accept');
    expect(question()).toEqual(['SIGN IN?', 'SIGN IN', 'KEEP PLAYING']);
    press('ui_up');
    press('ui_accept');
    await settle();
    expect(hub.calls).toEqual(['signIn hpos10i']);
  });

  it('is a row of the title\'s settings, which leaves at once, and works again when the page stayed', async () => {
    const hub = nextSdk({ session: false });
    await connect(hub);
    const title = tree.currentScene as ZoneSelect;
    tree.advance(60);
    walkTo(title.menu, 'SETTINGS');
    press('ui_accept');
    for (let times = 1; times <= 2; times++) {
      walkTo(title.options, 'SIGN IN');
      press('ui_accept');
      press('ui_accept'); // a second press joins the first
      await settle();
      expect(hub.calls).toHaveLength(times);
      expect(title.isBusy()).toBe(true);
      HubClient.exitAbandoned.emit();
      HubClient['exiting'] = null;
      tree.suspended = false;
      tree.advance(2);
    }
    expect(hub.calls).toEqual(['signIn hpos10i', 'signIn hpos10i']);
  });

  it('has no row while there is nothing to sign in to', async () => {
    await connect(nextSdk());
    menu = new PauseMenu();
    expect(menuLabels([...menu.options.items, ...(tree.currentScene as ZoneSelect).options.items])).not.toContain('SIGN IN');
  });
});

describe('a hub session that ends', () => {
  for (const reason of ['expired', 'superseded', 'closed'] as const) {
    it(`${reason}: says so, and rewards still go to the SDK, which keeps them for the next session`, async () => {
      const hub = nextSdk();
      await connect(hub);
      expect(HubClient.hubNotice().text).toBe('');
      hub.end(reason);
      expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
      expect(HubClient.sessionEnd).toEqual({ reason, savesContinue: true });
      clearAct(5);
      await settle();
      expect(hub.calls).toContain('earn 5');
    });
  }

  it('says that the progress is saved only while the cloud save has no problem of its own', async () => {
    words.ended = { saved: 'SAVED', device: 'ON THIS DEVICE' };
    const hub = nextSdk();
    await connect(hub);
    const detail = () => HubClient.hubNotice().detail;
    const issue = vi.spyOn(HubClient.save, 'cloudIssue');
    // A write that was refused can say so a moment before the SDK does, then the SDK follows.
    for (const known of [false, true]) {
      if (known) hub.end('expired');
      else HubClient.visitEnded = true;
      issue.mockReturnValue(null);
      expect(HubClient.hubNotice()).toEqual({ text: 'VISIT ENDED', detail: 'SAVED' });
      for (const problem of ['failed', 'offline', 'conflict', 'ended'] as const) {
        issue.mockReturnValue(problem);
        expect(detail(), problem).toBe('ON THIS DEVICE');
      }
    }
    issue.mockReturnValue(null);
    hub.end('signed_out');
    expect(detail()).toBe('ON THIS DEVICE');
  });

  it('signed out: says so, and a clear from then on sends nothing, not even for later', async () => {
    const hub = nextSdk();
    await connect(hub);
    HubClient.importOffer = offerOf();
    hub.end('signed_out');
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
    expect(HubClient.inSession).toBe(false);
    expect(HubClient.importOffer).toBeNull();
    clearAct(5);
    await settle();
    expect(hub.calls).toEqual([]);
    expect(HubClient.save.unackedEarns()).toEqual([]);
    expect(HubClient.isCleared(ZONE, 2)).toBe(true);
  });

  it('signed out before the page loaded has words of its own: nothing here waits for the account', async () => {
    const texts = { saved: 'SAVED', device: 'KEPT UNTIL YOU SIGN IN', loaded: 'STAYS ON THIS DEVICE' };
    const signedOutAt = async (load: boolean): Promise<string> => {
      HubClient.shutdown();
      const hub = nextSdk();
      if (load) {
        const init = hub.sdk.init.bind(hub.sdk);
        hub.sdk.init = (async (game: typeof GAME_ID) => (hub.end('signed_out', true), init(game))) as typeof hub.sdk.init;
      }
      await connect(hub);
      if (!load) hub.end('signed_out');
      expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
      return HubClient.hubNotice().detail;
    };
    words.ended = texts;
    expect(await signedOutAt(false)).toBe(texts.device);
    // On an open page the progress stays with the account, else it is this browser's own.
    expect(HubClient.save.owner().kind).toBe('account');
    expect(await signedOutAt(true)).toBe(texts.loaded);
    expect(HubClient.save.owner().kind).toBe('device');
    // An SDK that does not have the third text, or none at all.
    words.ended = { saved: texts.saved, device: texts.device };
    expect(await signedOutAt(true)).toBe(texts.device);
    words.ended = undefined;
    expect(await signedOutAt(true)).toContain('This hub visit ended');
  });

  it('found signed out while the page loads: VISIT ENDED, not NOT CONNECTED', async () => {
    const hub = nextSdk({ session: false });
    const init = hub.sdk.init.bind(hub.sdk);
    hub.sdk.init = (async (game: typeof GAME_ID) => {
      hub.end('signed_out');
      return init(game);
    }) as typeof hub.sdk.init;
    await HubClient.init({ sdk: hub.sdk, hubUrl: '/hub/', visitStarting: true });
    expect(HubClient.hubNotice().text).toBe('VISIT ENDED');
    expect(HubClient.canSignIn).toBe(true);
  });
});

describe('the question about this browser\'s progress', () => {
  const title = () => tree.currentScene as ZoneSelect;
  /** Long enough for the scene change and the question's grace. */
  const wait = () => tree.advance(60);
  const press = (label: string) => title().question!.menu.items.find((i) => i.label === label)!.onSelect!();

  it('comes up on the title only: not in an act, not on the zone select, not over the settings', () => {
    const asked = vi.spyOn(ImportQuestion.prototype, 'step');
    SceneRouter.openScene(PLAY_SCENE);
    tree.advance(2);
    asked.mockClear();
    HubClient.importOffer = offerOf();
    wait();
    goto('zone_select');
    wait();
    expect(title().question).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    expect(HubClient.importOffer).not.toBeNull();

    const offer = HubClient.importOffer;
    HubClient.importOffer = null;
    goto('title');
    title().showSettings();
    HubClient.importOffer = offer;
    wait();
    expect(title().question!.isOpen()).toBe(false);
    title().page = 'course'; // BACK
    wait();
    expect(title().question!.isOpen()).toBe(true);
    expect(title().question!.text).toContain('Add progress from this device to kenji?');
    expect(title().question!.text).toContain('3 acts, 2 best times');
  });

  it('asks and answers in the SDK\'s words; an SDK without some of them gets the same words from here', async () => {
    const ask = () => {
      HubClient.importOffer = offerOf();
      wait();
      const { text, menu } = title().question!;
      menu.items.at(-1)!.onSelect!();
      return [text, ...menuLabels(menu.items)];
    };
    expect(ask()).toEqual([
      'Add progress from this device to kenji? 3 acts, 2 best times. You can do this once for each game. If you choose Not mine, we will not ask again on this device.',
      'ADD IT', 'NOT MINE', 'ASK ME LATER',
    ]);
    const question = ({ accountName, summary }: ImportOffer) => `${summary.length} things for ${accountName}?`;
    words.import = { question, accept: 'Yes please', decline: 'No thanks' };
    expect(ask()).toEqual(['2 things for kenji?', 'YES PLEASE', 'NO THANKS', 'ASK ME LATER']);
    words.import = { ...words.import, later: 'Not now', imported: 'I', pending: 'P', failed: 'F' };
    expect(ask().at(-1)).toBe('NOT NOW');
    for (const result of ['imported', 'pending', 'failed'] as const) {
      HubClient.importOffer = offerOf(result);
      wait();
      press('YES PLEASE');
      await settle();
      expect(title().question!.text).toBe(result[0]!.toUpperCase());
      press('OK');
    }
  });

  it('a press meant for START answers nothing, and the title under it does not start', () => {
    const offer = offerOf();
    const start = vi.spyOn(SceneRouter, 'startZone').mockImplementation(() => undefined as never);
    HubClient.importOffer = offer;
    tree.advance(1);
    expect(title().question!.isOpen()).toBe(true);
    Input.actionPress('ui_accept');
    tree.advance(2);
    Input.actionRelease('ui_accept');
    tree.advance(2);
    expect(title().question!.isOpen()).toBe(true);
    expect(HubClient.importOffer).toBe(offer);
    // Later, the same press chooses what has the focus: the answer that stores nothing.
    wait();
    expect(title().question!.menu.focused!.label).toBe('ASK ME LATER');
    Input.actionPress('ui_accept');
    tree.advance(1);
    Input.actionRelease('ui_accept');
    wait();
    expect(title().question!.isOpen()).toBe(false);
    expect(offer.accept).not.toHaveBeenCalled();
    expect(offer.decline).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('a phone held upright: nobody can read it under "turn your device", so it waits and no tap answers it', () => {
    const upright = vi.spyOn(Display, 'isPortrait').mockReturnValue(true);
    const tap = (label: string) => {
      const { center } = title().question!.menu.items.find((i) => i.label === label)!.rect;
      for (const phase of ['down', 'up'] as const) {
        Input.pointerEvent(center, phase, 1, true);
        tree.advance(1);
      }
    };
    Display.reset(true);
    try {
      const offer = offerOf();
      HubClient.importOffer = offer;
      wait();
      expect(title().question!.isOpen()).toBe(false);
      upright.mockReturnValue(false);
      wait();
      expect(title().question!.isOpen()).toBe(true);

      upright.mockReturnValue(true);
      wait();
      for (const label of ['ADD IT', 'NOT MINE', 'ASK ME LATER']) tap(label);
      expect(title().question!.isOpen()).toBe(true);
      // Turned back, it takes no tap for its first moment again.
      upright.mockReturnValue(false);
      tap('ADD IT');
      expect(HubClient.importOffer).toBe(offer);
      wait();
      tap('NOT MINE');
      expect(title().question!.isOpen()).toBe(false);
      expect(offer.accept).not.toHaveBeenCalled();
      expect(offer.decline).toHaveBeenCalledTimes(1);
    } finally {
      Display.reset(false);
    }
  });

  it('NOT MINE declines, and neither answer comes back on this page', async () => {
    const offer = offerOf();
    HubClient.importOffer = offer;
    wait();
    press('NOT MINE');
    await settle();
    wait();
    expect(offer.decline).toHaveBeenCalledTimes(1);
    expect(offer.accept).not.toHaveBeenCalled();
    expect(title().question!.isOpen()).toBe(false);
  });

  for (const [result, said] of [
    ['imported', 'Added to your account.'],
    ['pending', 'Added on this device. The hub does not have all of it yet. The game tries again by itself.'],
    ['failed', 'Nothing was added. Try again later.'],
  ] as const) {
    it(`ADD IT adds once and says what became of it: ${result}`, async () => {
      const offer = offerOf(result);
      HubClient.importOffer = offer;
      wait();
      press('ADD IT');
      expect(title().question!.menu.items).toEqual([]); // nothing to press twice
      await settle();
      expect(offer.accept).toHaveBeenCalledTimes(1);
      expect(title().question!.text).toBe(said);
      wait();
      press('OK');
      wait();
      expect(title().question!.isOpen()).toBe(false);
    });
  }

  it('goes away when the account signs out under it', async () => {
    const hub = nextSdk();
    await connect(hub);
    HubClient.importOffer = offerOf();
    wait();
    expect(title().question!.isOpen()).toBe(true);
    hub.end('signed_out');
    wait();
    expect(title().question!.isOpen()).toBe(false);
  });
});

describe('the start of the page', () => {
  it('main.ts looks at the visit before any game code can read the address', () => {
    const imports = (file: string) =>
      [...readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8').matchAll(/^import (?!type)[^;]*?'([^']+)';/gm)].map((m) => m[1]);
    expect(imports('main.ts')[0]).toBe('./hub/visit');
    expect(imports('hub/visit.ts')).toEqual(['./sdk_next']);
    expect(imports('hub/sdk_next.ts')).toEqual(['@hub-sdk']);
  });
});
