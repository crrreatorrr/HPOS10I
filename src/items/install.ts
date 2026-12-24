// The pet, wired into every level at boot. Each level that is built gets one Scrapjaw node; it hides
// while no pet is worn, so putting it on works in the middle of an act. (The stripes hang on Sproto
// himself: player/visuals_setup.ts.) See docs/CONTRACTS.md, "Items from other games".

import { SceneRouter } from '../core/scene_router';
import { LevelHooks } from '../levels/common/level_root';
import { Items } from './items';
import { Scrapjaw } from './scrapjaw';

let pet: Scrapjaw | null = null;
let installed = false;

/** Call once at boot, before the first level is built. */
export function installItems(): void {
  if (installed) return;
  installed = true;
  LevelHooks.afterReady.push((root) => {
    pet = null;
    try {
      pet = Scrapjaw.addTo(root);
    } catch (err) {
      console.warn('[Items] no pet in this level', err);
    }
  });
  // Through its player the node holds the whole level and its pictures: menus must not keep them.
  SceneRouter.sceneChanged.connect(() => {
    if (!SceneRouter.inGameplay()) pet = null;
  });
  Items.changed.connect(() => pet?.refresh());
}
