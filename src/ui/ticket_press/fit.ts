// Text of any length on the Ticket Press sheet: cut by its measured width, with three dots.

import { Fonts, type BitmapFont } from '../../runtime/font';
import { FOOTER_LINES, FOOTER_W } from './press';

/** Room for a row's label and value, and for a line in a touch box, in px. */
export const ROW_W = 217;
export const BOX_W = 113;

/** `text` and `tail` in `width` px: `text` is cut if need be, never `tail`. */
export function fit(text: string, width: number, font: BitmapFont, tail = ''): string {
  return cutTo((t) => font.measure(t) <= width, text, tail);
}

/** `text` in the two lines under the sheet. */
export function fitFooter(text: string): string {
  return cutTo((t) => Fonts.small.wrap(t, FOOTER_W).length <= FOOTER_LINES, text);
}

function cutTo(fits: (text: string) => boolean, text: string, tail = ''): string {
  if (fits(text + tail)) return text + tail;
  const letters = [...text];
  const cut = () => `${letters.join('').trimEnd()}...${tail}`;
  while (letters.length > 0 && !fits(cut())) letters.pop();
  return cut();
}
