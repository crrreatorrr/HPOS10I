// A fingerprint of what an act is built from, stored with its ghost: when an
// update changes the act, the old ghost would run through the new walls, so a
// ghost with another fingerprint is dropped.
//
// It covers the start, the goal, the bounds and the shape and place of every
// solid piece, platforms included, as they are when the act starts. Item boxes
// are left out: Options and Ranked take them away. Looks, enemies and tickets
// do not count either.

import { Layers } from '../core/layers';
import type { LevelRoot } from '../levels/common/level_root';
import { Node2D } from '../runtime/node';
import { CollisionObject2D } from '../runtime/physics';
import type { Vec2 } from '../runtime/vec2';
import { Hash } from './ghost_codec';

const TERRAIN = Layers.TERRAIN_SOLID | Layers.TERRAIN_PATH_A | Layers.TERRAIN_PATH_B | Layers.TERRAIN_TOP_ONLY;

/** Half pixels. The nudge keeps round numbers off the rounding edge, so a last-digit difference between browsers is none. */
const half = (v: number): number => Math.round(v * 2 + 0.2);

/** Call when the act has just been built for a fresh attempt (nothing has moved or broken yet). */
export function layoutOf(root: LevelRoot): number {
  const hash = new Hash();
  const point = (p: Vec2): void => {
    hash.int(half(p.x));
    hash.int(half(p.y));
  };
  const bounds = root.getBounds();
  point(bounds.position);
  point(bounds.size);
  const start = root.getNodeOrNull<Node2D>('PlayerStart');
  if (start) point(start.globalPosition);
  for (const n of root.findChildren<Node2D>((c) => c instanceof Node2D)) {
    if (n.isInGroup('goal_sign')) point(n.globalPosition);
    if (!(n instanceof CollisionObject2D) || (n.collisionLayer & TERRAIN) === 0 || n.isInGroup('item_box')) continue;
    hash.int(n.collisionLayer);
    point(n.globalPosition);
    for (const s of n.shapes) {
      if (s.kind === 'polygon') {
        hash.int(s.points.length);
        for (const p of s.points) point(p);
      } else {
        point(s.offset);
        if (s.kind === 'rect') point(s.size);
        else hash.int(half(s.radius));
      }
    }
  }
  return hash.value;
}
