// Story defaults Ken approved for this build (2026-12-01).
//
// ALT-DEATHBOT-LATER: no Last Tower. After The Executive, an unfinished seam
// at 8/8, or a broken door below 8. The Life Medal stays his drop, so this
// build does not grant it.
// ALT-EMERALD-PORTAL: each emerald is a shard of that broken door.
// The full crossing (the seam finishes opening) is not this build.
// The optional game-over Voice is not this build.

/** Boss id whose defeat grants the Life Medal, once that fight is in the build. */
export const LIFE_MEDAL_BOSS = 'deathbot';

export const STORY_DEFAULTS: {
  deathbot: 'later' | 'now';
  emeralds: 'portal' | 'pieces';
  /** What follows The Executive at 8/8. */
  afterExecutive: 'portal-tease' | 'cross';
  fullPortalCross: boolean;
  gameOverVoice: boolean;
} = {
  deathbot: 'later',
  emeralds: 'portal',
  afterExecutive: 'portal-tease',
  fullPortalCross: false,
  gameOverVoice: false,
};

/** True only when the medal's fight is in the build and that boss just fell. */
export function shouldGrantLifeMedal(bossId: string): boolean {
  return STORY_DEFAULTS.deathbot === 'now' && bossId === LIFE_MEDAL_BOSS;
}
