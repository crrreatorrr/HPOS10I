// The GRAPHICS option (Settings.data.graphics): AUTO, FULL or LIGHT. LIGHT
// drops decoration that costs drawing time. Only drawing may read this: the
// physics, the timing and the scores are the same either way.

import { Settings } from '../core/settings';

class GraphicsImpl {
  /** True when decoration should be cut down right now. */
  get light(): boolean {
    return Settings.data.graphics === 'light';
  }
}

export const Graphics = new GraphicsImpl();
