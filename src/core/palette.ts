import type { ColourId } from './types';

export interface Colour {
  readonly name: string;
  readonly hex: string;
}

/**
 * Twelve colours that sit well together in print and whose names don't sound like each other or like
 * any command. That rules out some obvious names: "black" sounds like "back", "red" like "redo" and
 * "blue" like "plum". The order is the order on screen. A colour's id is its index here.
 */
export const PALETTE: readonly Colour[] = [
  { name: 'white', hex: '#ffffff' },
  { name: 'cream', hex: '#f2e6cf' },
  { name: 'mustard', hex: '#dfa32a' },
  { name: 'coral', hex: '#f0695c' },
  { name: 'rust', hex: '#a5452d' },
  { name: 'plum', hex: '#6a2c5b' },
  { name: 'lavender', hex: '#b6a5da' },
  { name: 'sky', hex: '#8ac5e6' },
  { name: 'teal', hex: '#147d7e' },
  { name: 'navy', hex: '#1c2a52' },
  { name: 'olive', hex: '#737831' },
  { name: 'charcoal', hex: '#34373c' },
];

export function colourByName(name: string): ColourId | null {
  const id = PALETTE.findIndex((c) => c.name === name);
  return id < 0 ? null : id;
}

/** For constants: throws if the name isn't in the palette. */
export function colourId(name: string): ColourId {
  const id = colourByName(name);
  if (id === null) throw new Error(`No colour called ${name}`);
  return id;
}

export const DEFAULT_GROUND: ColourId = colourId('cream');
export const DEFAULT_COLOUR: ColourId = colourId('coral');

/** [r, g, b] for each colour, 0..255. */
export const RGB: readonly (readonly [number, number, number])[] = PALETTE.map(({ hex }) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
});

/** Near-black or white, whichever reads better on top of the colour. */
export function inkOn(id: ColourId): '#16181b' | '#ffffff' {
  const [r, g, b] = RGB[id].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05) > (luminance + 0.05) / 0.0597 ? '#ffffff' : '#16181b';
}
