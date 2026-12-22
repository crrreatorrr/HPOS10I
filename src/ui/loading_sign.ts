// "LOADING" over a scene that waits for its next stage to download: an act that stands still
// after RESTART or a death, a cleared act, the title after START. Only when the wait is long
// enough to notice. A story card says it itself (ui/story/story_screen.ts).

import { SceneRouter } from '../core/scene_router';
import { STORY_SCENE } from '../core/scenes';
import type { Gfx } from '../runtime/gfx';
import { ProcessMode } from '../runtime/node';
import { VIEW_W } from '../runtime/tree';
import { Rect2 } from '../runtime/vec2';
import { drawCentered, drawPanel, lineHeight, UiLayer } from './common/theme';

/** Seconds a stage may load before the sign shows. */
export const LOADING_DELAY = 0.5;
export const LOADING_TEXT = 'LOADING';
const WIDTH = 72;

export class LoadingSign extends UiLayer {
  private loading = false;
  private clock = 0;

  constructor() {
    super('LoadingSign', 98);
    this.processMode = ProcessMode.ALWAYS;
    this.visible = false;
    SceneRouter.stageStarted.connect(() => {
      this.loading = true;
      this.clock = 0;
    }, { owner: this });
    SceneRouter.sceneChanged.connect(() => (this.loading = false), { owner: this });
  }

  override process(delta: number): void {
    this.clock += delta;
    this.visible = this.loading && this.clock >= LOADING_DELAY && SceneRouter.currentId !== STORY_SCENE;
  }

  protected override paint(g: Gfx): void {
    const h = lineHeight('outline') + 8;
    const y = 80; // over the picture on the title, not over the zone name
    drawPanel(g, new Rect2((VIEW_W - WIDTH) / 2, y, WIDTH, h));
    drawCentered(g, LOADING_TEXT, y + 4, 'outline');
  }
}
