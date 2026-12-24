// The scene tree and main loop: a fixed 60 Hz physics tick (with catch-up
// capped so a slow tab never spirals), process() once per rendered frame,
// rendering with z order, a camera, CanvasLayers and interpolation between
// physics ticks so motion stays smooth on 120 Hz screens.

import { Color } from './color';
import { CrashGuard, crashGuard } from './crash_guard';
import { Gfx } from './gfx';
import { Input, InputEvent } from './input';
import { CanvasLayer, Node, Node2D } from './node';
import { PhysicsWorld } from './physics';
import { Transform2D } from './transform';
import { Rect2, Vec2 } from './vec2';

const BASE_PHYSICS = Node.prototype.physicsProcess;
const BASE_PROCESS = Node.prototype.process;
const BASE_INPUT = Node.prototype.input;

export const VIEW_W = 424;
export const VIEW_H = 240;
export const PHYSICS_FPS = 60;
export const PHYSICS_DT = 1 / PHYSICS_FPS;

/** Anything that can say where the view is (the game camera). */
export interface ViewProvider extends Node {
  /** Top-left of the view in world space for this frame (interpolated). */
  viewTopLeft(alpha: number): Vec2;
}

/** Paces the main loop's drawing and hears how each frame went (the GRAPHICS option, ui/graphics.ts). */
export interface FramePacer {
  /** The most pictures to draw in a second (Infinity: one per frame). Ticks and process passes never wait for it. */
  maxFps(): number;
  /** After every frame: seconds since the frame before it, and seconds of work in it. */
  frameDone(interval: number, work: number): void;
}

type DrawItem = { node: Node2D; t: Transform2D; z: number; alpha: number; order: number };

export class SceneTree {
  readonly root = new Node('root');
  readonly physics = new PhysicsWorld();
  currentScene: Node | null = null;
  paused = false;
  /**
   * The main loop stands still: no ticks, no process pass, no input, no redraw (the canvas keeps
   * its last picture). Unlike `paused` this stops ALWAYS nodes too, so every bit of game state,
   * `paused` and the pause menu included, is the same when it is cleared. Set while the feedback
   * window is open (ui/feedback.ts). `advance()` (tests, bots) ignores it.
   */
  suspended = false;
  /** Engine.time_scale: slows the game clock (Time Focus). */
  timeScale = 1;
  /** Base gameplay pace, independent of temporary slow-motion effects. */
  playbackRate = (): number => 1;
  /** Null (tests, before boot): every frame is drawn and nobody listens. */
  pacer: FramePacer | null = null;
  physicsFrames = 0;
  processFrames = 0;
  /** Seconds the game clock has run. */
  time = 0;
  clearColor = Color.rgb8(18, 20, 31);
  camera: ViewProvider | null = null;
  /** Size of the screen in game pixels (fixed). */
  readonly viewSize = new Vec2(VIEW_W, VIEW_H);
  /** Fires when a scene change finished (new scene in the tree). */
  onSceneChanged: ((scene: Node) => void) | null = null;

  private deferred: (() => void)[] = [];
  private toFree: Node[] = [];
  private pendingScene: (() => Node) | null = null;
  private dirty = true;
  private ordered: Node[] = [];
  private processOrder: Node[] = [];
  private physicsNodes: Node[] = [];
  private processNodes: Node[] = [];
  private inputNodes: Node[] = [];
  private node2ds: Node2D[] = [];
  private groupCache = new Map<string, Node[]>();
  private accumulator = 0;
  private lastTime = -1;
  private lastDraw = -Infinity;
  private running = false;
  private gfx: Gfx | null = null;
  /** Debug: physics ticks run in the last frame. */
  lastTicks = 0;
  /** Ticks the game holds still for impact (hit-stop); the main loop skips them. */
  hitStopTicks = 0;

  /** @param crash Counts frames that throw and halts the loop after a streak (crash_guard.ts). */
  constructor(readonly crash: CrashGuard = crashGuard) {
    this.root._tree = this;
    this.root._readyDone = true;
  }

  // --- Structure ---------------------------------------------------------------------

  /** @internal */
  _markDirty(): void {
    this.dirty = true;
  }

  /** @internal */
  _queueFree(node: Node): void {
    this.toFree.push(node);
  }

  private refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const out: Node[] = [];
    const walk = (n: Node) => {
      out.push(n);
      for (const c of n.children) walk(c);
    };
    walk(this.root);
    this.ordered = out;
    this.processOrder = out.some((n) => n.processPriority !== 0)
      ? out.map((n, i) => [n, i] as const).sort((p, q) => p[0].processPriority - q[0].processPriority || p[1] - q[1]).map((x) => x[0])
      : out;
    // Only nodes that override a hook are visited each tick / frame.
    this.physicsNodes = this.processOrder.filter((n) => n.physicsProcess !== BASE_PHYSICS);
    this.processNodes = this.processOrder.filter((n) => n.process !== BASE_PROCESS);
    // Read from the end (dispatchInput): the sort keeps the tree order of equals.
    this.inputNodes = out.filter((n) => n.input !== BASE_INPUT).sort((p, q) => p.inputPriority - q.inputPriority);
    this.node2ds = out.filter((n): n is Node2D => n instanceof Node2D);
    this.groupCache.clear();
  }

  /** Every node in tree order (parents before children). */
  allNodes(): readonly Node[] {
    this.refresh();
    return this.ordered;
  }

  getNodesInGroup<T extends Node = Node>(group: string): T[] {
    this.refresh();
    let list = this.groupCache.get(group);
    if (!list) {
      list = this.ordered.filter((n) => n.isInGroup(group) && !n.isQueuedForDeletion());
      this.groupCache.set(group, list);
    }
    return list.filter((n) => n.isInsideTree()) as T[];
  }

  getFirstNodeInGroup<T extends Node = Node>(group: string): T | null {
    return (this.getNodesInGroup<T>(group)[0] as T | undefined) ?? null;
  }

  /** Adds a node that lives across scenes (autoloads), before the current scene. */
  addAutoload<T extends Node>(node: T): T {
    const index = this.currentScene ? this.root.children.indexOf(this.currentScene) : -1;
    this.root.addChild(node, index);
    return node;
  }

  /** Holds the game still for `ticks` ticks (impact feel). Only the main loop honours it. */
  hitStop(ticks: number): void {
    this.hitStopTicks = Math.max(this.hitStopTicks, Math.min(ticks, 12));
  }

  callDeferred(fn: () => void): void {
    this.deferred.push(fn);
  }

  /** Replaces the current scene at the end of this frame. */
  changeScene(factory: () => Node): void {
    this.pendingScene = factory;
  }

  /** Replaces the current scene right now (tests, boot). */
  changeSceneNow(factory: () => Node): Node {
    this.pendingScene = factory;
    this.flush();
    return this.currentScene!;
  }

  private flush(): void {
    let guard = 0;
    while ((this.deferred.length || this.toFree.length || this.pendingScene) && guard++ < 16) {
      const calls = this.deferred;
      this.deferred = [];
      for (const fn of calls) fn();
      const frees = this.toFree;
      this.toFree = [];
      for (const n of frees) n._doFree();
      if (this.pendingScene) {
        const factory = this.pendingScene;
        this.pendingScene = null;
        if (this.currentScene) {
          this.currentScene._doFree();
          this.currentScene = null;
        }
        this.camera = null;
        const scene = factory();
        this.currentScene = scene;
        this.root.addChild(scene);
        this.onSceneChanged?.(scene);
      }
    }
  }

  // --- Ticks -------------------------------------------------------------------------

  /** One fixed physics tick (1/60 s of game time). */
  physicsStep(): void {
    this.refresh();
    Input.beginPhysicsTick();
    this.physicsFrames++;
    const dt = PHYSICS_DT;
    // Interpolation: remember where everything was at the start of the tick.
    for (const n of this.node2ds) {
      n._prevPosition = n.position;
      n._interpReset = false;
    }
    Input.inPhysics = true;
    try {
      const nodes = this.physicsNodes.slice();
      for (const n of nodes) {
        if (n.isInsideTree() && !n.isQueuedForDeletion() && n.canProcess()) n.physicsProcess(dt);
      }
      this.physics.step();
    } finally {
      Input.inPhysics = false;
    }
    this.time += dt;
    this.flush();
  }

  /** One rendered frame's process() pass and input dispatch. */
  processStep(delta: number): void {
    this.refresh();
    this.processFrames++;
    const events = Input.beginProcessFrame();
    for (const ev of events) this.dispatchInput(ev);
    const nodes = this.processNodes.slice();
    for (const n of nodes) {
      if (n.isInsideTree() && !n.isQueuedForDeletion() && n.canProcess()) n.process(delta);
    }
    this.flush();
  }

  /** Delivers an input event to nodes, highest inputPriority first, then last in tree order first, until handled. */
  dispatchInput(ev: InputEvent): void {
    this.refresh();
    const nodes = this.inputNodes.slice();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]!;
      if (!n.isInsideTree() || !n.canProcess()) continue;
      n.input(ev);
      if (ev.handled) break;
    }
  }

  /** Runs `ticks` physics ticks plus a process pass after each (tests, bots). */
  advance(ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      this.physicsStep();
      this.processStep(PHYSICS_DT);
    }
  }

  // --- Main loop ---------------------------------------------------------------------

  start(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.gfx = new Gfx(ctx);
    this.running = true;
    const frame = (now: number) => {
      if (!this.running) return;
      try {
        // Halted by the crash guard: the panel is up, the game stays still.
        // A frame that ran a physics tick without throwing ends a failure streak; a frame
        // with no tick due (120 Hz screens, hit-stop) proves nothing either way.
        if (!this.crash.halted && this.frame(now) > 0) this.crash.frameOk();
      } catch (err) {
        // A throw in a tick ends this frame (no more ticks on a half-applied state) and
        // drops the backlog, so the next frame does not try to catch up on it.
        this.accumulator = 0;
        this.crash.frameFailed(err);
      } finally {
        if (this.running) requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }

  /** One rendered frame: catch-up physics ticks, a process pass, then the picture. Returns the physics steps run. */
  private frame(now: number): number {
    const t = now / 1000;
    let real = this.lastTime < 0 ? PHYSICS_DT : t - this.lastTime;
    const interval = real;
    const began = performance.now();
    this.lastTime = t;
    // Suspended: the clock keeps moving (no catch-up afterwards), the game does not.
    if (this.suspended) return 0;
    // A hidden tab or a breakpoint: don't try to catch up minutes of game.
    if (real > 0.25) real = 0.25;
    this.accumulator += real * this.timeScale * this.playbackRate();
    let ticks = 0;
    let steps = 0;
    while (this.accumulator >= PHYSICS_DT && ticks < 8) {
      if (this.hitStopTicks > 0 && !this.paused) this.hitStopTicks--;
      else {
        this.physicsStep();
        steps++;
      }
      this.accumulator -= PHYSICS_DT;
      ticks++;
    }
    if (ticks === 8) this.accumulator = 0;
    this.lastTicks = ticks;
    this.processStep(real);
    if (this.drawDue(t)) this.render(Math.min(1, this.accumulator / PHYSICS_DT));
    this.pacer?.frameDone(interval, (performance.now() - began) / 1000);
    return steps;
  }

  /** The next frame is drawn whatever the pacer says (a screenshot of it is about to be taken). */
  drawNext(): void {
    this.lastDraw = -Infinity;
  }

  /**
   * Whether this frame is drawn under the pacer's cap. Refreshes come at a fixed beat, so a frame is
   * left out only when it is clearly early: a 120 Hz screen draws every other one, a 60 or 90 Hz
   * screen draws them all (skipping there would stutter).
   */
  private drawDue(t: number): boolean {
    const cap = this.pacer?.maxFps() ?? Infinity;
    if (t - this.lastDraw < 0.6 / cap && t >= this.lastDraw) return false;
    this.lastDraw = t;
    return true;
  }

  stop(): void {
    this.running = false;
  }

  // --- Rendering ---------------------------------------------------------------------

  render(alpha: number): void {
    const g = this.gfx;
    if (!g) return;
    this.refresh();
    const ctx = g.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.clearColor.css();
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const cam = this.camera && this.camera.isInsideTree() ? this.camera.viewTopLeft(alpha) : Vec2.ZERO;
    const camX = Math.round(cam.x);
    const camY = Math.round(cam.y);
    const view = new Transform2D(1, 0, 0, 1, -camX, -camY);

    // World canvas and canvas layers.
    const layers: { layer: number; root: CanvasLayer }[] = [];
    const world: DrawItem[] = [];
    let order = 0;
    let viewBase = view;
    const collect = (n: Node, parentT: Transform2D, parentZ: number, parentAlpha: number, out: DrawItem[], interp: boolean) => {
      if (n instanceof CanvasLayer) {
        if (n.visible) layers.push({ layer: n.layer, root: n });
        return;
      }
      let t = parentT;
      let z = parentZ;
      let a = parentAlpha;
      if (n instanceof Node2D) {
        if (!n.visible) return;
        let pos = n.position;
        if (interp && !n._interpReset) {
          const p = n._prevPosition;
          if (p.x !== pos.x || p.y !== pos.y) {
            const dx = pos.x - p.x;
            const dy = pos.y - p.y;
            // A big jump in one tick is a teleport: don't smear it.
            if (dx * dx + dy * dy < 128 * 128) pos = new Vec2(p.x + dx * alpha, p.y + dy * alpha);
          }
        }
        const local = Transform2D.from(pos, n.rotation, n.scale);
        t = n.topLevel ? viewBase.mul(local) : parentT.mul(local);
        z = n.zAsRelative && !n.topLevel ? parentZ + n.zIndex : n.zIndex;
        a = parentAlpha * n.modulate.a;
        if (a <= 0) return;
        for (const c of n.children) {
          if (c instanceof Node2D && c.showBehindParent) collect(c, t, z, a, out, interp);
        }
        // An act has thousands of tickets and tiles: those off screen are left out before the sort.
        if (!interp || onScreen(n, t)) out.push({ node: n, t, z, alpha: a * n.selfModulate.a, order: order++ });
        for (const c of n.children) {
          if (!(c instanceof Node2D && c.showBehindParent)) collect(c, t, z, a, out, interp);
        }
        return;
      }
      for (const c of n.children) collect(c, t, z, a, out, interp);
    };
    for (const c of this.root.children) collect(c, view, 0, 1, world, true);

    const drawList = (items: DrawItem[]) => {
      items.sort((p, q) => p.z - q.z || p.order - q.order);
      for (const it of items) {
        const n = it.node;
        let t = it.t;
        if (n.snapToPixel) t = t.withOrigin(new Vec2(Math.round(t.tx), Math.round(t.ty)));
        g._begin(t, it.alpha);
        n.draw(g);
      }
    };

    const below = layers.filter((l) => l.layer < 0).sort((p, q) => p.layer - q.layer);
    const above = layers.filter((l) => l.layer >= 0).sort((p, q) => p.layer - q.layer);
    const setBase = (t: Transform2D) => {
      viewBase = t;
    };
    for (const l of below) drawList(this.collectLayer(l.root, collect, setBase));
    drawList(world);
    for (const l of above) drawList(this.collectLayer(l.root, collect, setBase));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  private collectLayer(
    layer: CanvasLayer,
    collect: (n: Node, t: Transform2D, z: number, a: number, out: DrawItem[], interp: boolean) => void,
    setBase: (t: Transform2D) => void,
  ): DrawItem[] {
    const out: DrawItem[] = [];
    const t = new Transform2D(1, 0, 0, 1, layer.offset.x, layer.offset.y);
    setBase(t);
    for (const c of layer.children) collect(c, t, 0, 1, out, false);
    return out;
  }
}

/** Whether a world node that says how big it is (cullRect) can be seen; `t` places it on the screen. */
function onScreen(n: Node2D & { cullRect?: () => Rect2 | null }, t: Transform2D): boolean {
  const r = n.cullRect?.();
  if (!r) return true;
  const x = (n.snapToPixel ? Math.round(t.tx) : t.tx) + r.x;
  const y = (n.snapToPixel ? Math.round(t.ty) : t.ty) + r.y;
  return x + r.w >= 0 && y + r.h >= 0 && x <= VIEW_W && y <= VIEW_H;
}

export const tree = new SceneTree();
