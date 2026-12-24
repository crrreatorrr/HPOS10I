// What the player reads about a race against another player's ghost (src/ghost/races.ts): the RIVAL row of
// the title's settings, the HUD's line at the start and the tally's at the goal. '' when there is nothing
// to say, so a run without a rival looks as it always did. Long names are cut to the room there is.

import { Settings } from '../../core/settings';
import { GhostRaces, type Rival } from '../../ghost/races';
import { Fonts } from '../../runtime/font';
import { PHYSICS_FPS } from '../../runtime/tree';
import { formatActTime } from '../common/act_time';
import { Display } from '../display';
import { BOX_W, fit, ROW_W } from '../ticket_press/fit';

export const RIVAL_LABEL = 'RIVAL';
export const OWN_LABEL = 'MY BEST';
/** Where the own best run stands, on a device that has none of this act. */
export const NO_RUN = 'NO RUN';

/** A ghost's time as every act time is shown. */
export const ghostTime = (ticks: number): string => formatActTime(ticks / PHYSICS_FPS);

/** What is raced without a rival's ghost. */
export const raceInstead = (): string => (Settings.data.ghost && GhostRaces.ownTicks !== null ? 'YOU RACE YOUR OWN BEST RUN' : 'YOU RACE NO GHOST');

/** What the RIVAL row is set to. */
export function rivalValue(): string {
  const { rival } = GhostRaces;
  if (!Settings.data.ghost) return 'GHOST IS OFF';
  const own = GhostRaces.ownTicks !== null;
  if (!rival) return own ? OWN_LABEL : `${OWN_LABEL}: ${NO_RUN}`;
  const width = Display.isTouch ? BOX_W : ROW_W - 8 - Fonts.ink.measure(RIVAL_LABEL);
  if (rival.state === 'loading') return fit(rival.name, width, Fonts.ink, ': LOADING');
  if (rival.state === 'ready') return fit(rival.name, width, Fonts.ink, ` ${ghostTime(rival.ticks)}`);
  return own ? fit(`${OWN_LABEL}, NOT ${rival.name}`, width, Fonts.ink) : fit(rival.name, width, Fonts.ink, ': NOT HERE');
}

/** What is raced, and why, in the lines under the sheet. */
export function rivalHint(): string {
  if (!Settings.data.ghost) return 'TURN GHOST ON TO RACE ONE.';
  if (GhostRaces.rival) return chosenHint(GhostRaces.rival);
  return GhostRaces.ownTicks === null ? 'YOU HAVE NO RUN ON THIS DEVICE YET. CHOOSE A FRIEND OR ONE OF THE BEST TO RACE.'
    : 'YOU RACE YOUR BEST RUN ON THIS DEVICE. CHOOSE A FRIEND OR ONE OF THE BEST INSTEAD.';
}

/** How it stands with the chosen rival. */
export function chosenHint({ name, state }: Rival): string {
  switch (state) {
    case 'loading':
      return `THE GHOST OF ${name} IS LOADING. UNTIL IT IS HERE ${raceInstead()}.`;
    case 'failed':
      return `THE GHOST OF ${name} DID NOT LOAD, SO ${raceInstead()}. CHOOSE IT AGAIN TO RETRY.`;
    case 'gone':
      return `${name} HAS NO GHOST FOR THIS ACT NOW, SO ${raceInstead()}.`;
    default:
      return `YOU RACE ${name} FROM THE NEXT START OF THIS ACT.`;
  }
}

/** The line at the start of an attempt: who is raced and in what time, or that he could not come. */
export function startLine(width: number): string {
  const { race } = GhostRaces;
  if (!race || !Settings.data.ghost) return '';
  if (race.ticks === null) return fit(race.name, width, Fonts.smallOutline, ' IS NOT IN THIS RACE');
  return fit(`RACING ${race.name}`, width, Fonts.smallOutline, `  ${ghostTime(race.ticks)}`);
}

/** Hundredths of a second as shown, so that the difference is the one between the two times on screen. */
const hundredths = (ticks: number): number => Math.floor((ticks / PHYSICS_FPS) * 100 + 1e-6);

/** The line at the goal: who won, and by how much. */
export function goalLine(width: number): string {
  const { race } = GhostRaces;
  if (!race || race.ticks === null || race.lead === null) return '';
  if (race.lead === 0) return fit(race.name, width, Fonts.smallOutline, ' HAD THE SAME TIME');
  const by = formatActTime(Math.abs(hundredths(race.ticks) - hundredths(race.ticks - race.lead)) / 100);
  return race.lead > 0 ? fit(`YOU BEAT ${race.name}`, width, Fonts.smallOutline, ` BY ${by}`) : fit(race.name, width, Fonts.smallOutline, ` WON BY ${by}`);
}
