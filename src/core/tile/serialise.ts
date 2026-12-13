import { PALETTE, colourByName } from '../palette';
import type { GridSize, RepeatType, Symmetry, TileDoc } from '../types';
import { INCHES, REPEATS, SIZES, SYMMETRIES, coloursUsed } from './tile';

/** A saved design. Colours are stored by name, so old files survive a change to the palette's order. */
export interface DocJson {
  tessel: 1;
  id: string;
  size: GridSize;
  /** The colours in `rows`: the letter a means the first, b the second, and so on. */
  colours: string[];
  /** One string per row of the tile, one letter per cell. */
  rows: string[];
  ground: string;
  symmetry: Symmetry;
  repeat: RepeatType;
  tileInches: number;
}

const LETTER_A = 'a'.charCodeAt(0);

export function docToJson(doc: TileDoc): DocJson {
  const used = coloursUsed(doc);
  const letters = Array.from(doc.cells, (colour) => String.fromCharCode(LETTER_A + used.indexOf(colour))).join('');
  return {
    tessel: 1,
    id: doc.id,
    size: doc.size,
    colours: used.map((colour) => PALETTE[colour].name),
    rows: Array.from({ length: doc.size }, (_, row) => letters.slice(row * doc.size, (row + 1) * doc.size)),
    ground: PALETTE[doc.ground].name,
    symmetry: doc.symmetry,
    repeat: doc.repeat,
    tileInches: doc.tileInches,
  };
}

/** Reads a saved design, or gives null if any part of it isn't what `docToJson` could have written. */
export function docFromJson(json: unknown): TileDoc | null {
  if (typeof json !== 'object' || json === null) return null;
  const file = json as Record<keyof DocJson, unknown>;
  const { id, size, rows, symmetry, repeat, tileInches } = file;
  if (file.tessel !== 1 || typeof id !== 'string') return null;
  if (!isOneOf(SIZES, size) || !isOneOf(SYMMETRIES, symmetry) || !isOneOf(REPEATS, repeat)) return null;
  // An absurd size would open without complaint, then run out of memory on export.
  if (typeof tileInches !== 'number' || !(tileInches >= INCHES[0] && tileInches <= INCHES[INCHES.length - 1])) return null;

  const ground = colourByName(file.ground as string);
  const colours = Array.isArray(file.colours) ? file.colours.map(colourByName) : [];
  if (ground === null || colours.includes(null)) return null;

  if (!Array.isArray(rows) || rows.length !== size) return null;
  const cells = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    const letters: unknown = rows[row];
    if (typeof letters !== 'string' || letters.length !== size) return null;
    for (let col = 0; col < size; col++) {
      const colour = colours[letters.charCodeAt(col) - LETTER_A];
      if (colour == null) return null;
      cells[row * size + col] = colour;
    }
  }
  return { id, rev: 0, size, cells, ground, symmetry, repeat, tileInches };
}

function isOneOf<T>(options: readonly T[], value: unknown): value is T {
  return options.includes(value as T);
}
