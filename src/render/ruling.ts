import { PALETTE, RGB } from '../core/palette';
import type { ColourId } from '../core/types';
import { GUIDE } from './ink';

type Rgb = readonly [number, number, number];

const toLinear = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** How light a colour looks, from 0 to 100 (CIE L*). Equal steps look equal, on navy as on cream. */
export function lightness([r, g, b]: Rgb): number {
  const y = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

const n = parseInt(GUIDE.slice(1), 16);
const BLUE: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const WHITE: Rgb = [255, 255, 255];

/** The steps in lightness between a cell and the lines on it. Enough to count by, never enough to notice first. */
export const FINE = 6;
export const HEAVY = 13;

/**
 * The colour of a ruled line where it crosses a colour: that colour moved towards non-photo blue, or
 * towards white where it is too dark for blue to show, until it is `step` lighter or darker.
 */
export function ruledOn(id: ColourId, step: number): Rgb {
  const from = RGB[id];
  const start = lightness(from);
  const towards = start - lightness(BLUE) > HEAVY ? BLUE : WHITE;
  for (let part = 0.02; part < 1; part += 0.02) {
    const line = from.map((v, i) => Math.round(v + (towards[i] - v) * part)) as unknown as Rgb;
    if (Math.abs(lightness(line) - start) >= step) return line;
  }
  return towards;
}

const css = (rgb: Rgb) => `rgb(${rgb.join()})`;
/** For each palette colour. */
export const FINE_INK: readonly string[] = PALETTE.map((_, id) => css(ruledOn(id, FINE)));
export const HEAVY_INK: readonly string[] = PALETTE.map((_, id) => css(ruledOn(id, HEAVY)));
