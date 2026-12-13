import { DEFAULT_GROUND, PALETTE } from '../palette';
import type { Cell, ColourId, GridSize, RepeatType, Symmetry, TileDoc, TileOp } from '../types';
import { tileCellAt } from './repeat';
import { mirrored } from './symmetry';

export const SIZES: readonly GridSize[] = [8, 12, 16, 24];
export const SYMMETRIES: readonly Symmetry[] = ['off', 'left-right', 'top-bottom', 'both'];
export const REPEATS: readonly RepeatType[] = ['straight', 'half-drop', 'mirror'];
/** The printed tile widths "bigger print" and "smaller print" step through. */
export const INCHES: readonly number[] = [2, 4, 6, 8, 12];

export function createDoc(
  id: string,
  options: Partial<Pick<TileDoc, 'size' | 'ground' | 'symmetry' | 'repeat' | 'tileInches'>> = {},
): TileDoc {
  const { size = 16, ground = DEFAULT_GROUND, symmetry = 'off', repeat = 'straight', tileInches = 8 } = options;
  return { id, rev: 0, size, cells: new Uint8Array(size * size).fill(ground), ground, symmetry, repeat, tileInches };
}

/** The design after one operation, or the very same object if it made no difference. */
export function applyOp(doc: TileDoc, op: TileOp): TileDoc {
  switch (op.op) {
    case 'paint':
      return recolour(doc, withReflections(doc, op.cells), op.colour);
    case 'flood': {
      const starts = withReflections(doc, [op.from]);
      return recolour(doc, starts.flatMap((start) => floodRegion(doc.cells, doc.size, start, doc.repeat)), op.colour);
    }
    case 'swap':
      return revise(doc, {
        cells: doc.cells.map((colour) => (colour === op.from ? op.to : colour)),
        ground: doc.ground === op.from ? op.to : doc.ground,
      });
    case 'resize':
      return revise(doc, { size: op.size, cells: resampled(doc.cells, doc.size, op.size) });
    case 'clear':
      return revise(doc, { cells: new Uint8Array(doc.cells.length).fill(doc.ground) });
  }
}

export function withSymmetry(doc: TileDoc, symmetry: Symmetry): TileDoc {
  return revise(doc, { symmetry });
}

export function withRepeat(doc: TileDoc, repeat: RepeatType): TileDoc {
  return revise(doc, { repeat });
}

export function withInches(doc: TileDoc, inches: number): TileDoc {
  return revise(doc, { tileInches: inches });
}

/**
 * The cells joined to `from` by others of its colour, on the endless fabric rather than just inside the
 * tile. Wherever a cell appears on the fabric its four neighbours show the same cells, so it is enough
 * to follow them from the upright tile.
 */
export function floodRegion(cells: Uint8Array, size: GridSize, from: Cell, repeat: RepeatType): Cell[] {
  const region = new Set([from]);
  // Walking a Set also visits whatever is added on the way, so this ends when nothing new joins.
  for (const cell of region) {
    const col = cell % size;
    const row = Math.floor(cell / size);
    const neighbours = [
      tileCellAt(col, row - 1, size, repeat),
      tileCellAt(col, row + 1, size, repeat),
      tileCellAt(col - 1, row, size, repeat),
      tileCellAt(col + 1, row, size, repeat),
    ];
    for (const next of neighbours) if (cells[next] === cells[from]) region.add(next);
  }
  return [...region];
}

export function nextSize(size: GridSize): GridSize {
  return following(SIZES, size);
}

export function nextSymmetry(symmetry: Symmetry): Symmetry {
  return following(SYMMETRIES, symmetry);
}

export function nextRepeat(repeat: RepeatType): RepeatType {
  return following(REPEATS, repeat);
}

/** The next print size up or down. Stays put when there isn't one. */
export function stepInches(inches: number, direction: 1 | -1): number {
  const next = direction === 1 ? INCHES.find((i) => i > inches) : INCHES.findLast((i) => i < inches);
  return next ?? inches;
}

/** Most used first. Equal ones go in palette order. */
export function coloursUsed({ cells }: Pick<TileDoc, 'cells'>): ColourId[] {
  const counts = new Map<ColourId, number>();
  for (const colour of cells) counts.set(colour, (counts.get(colour) ?? 0) + 1);
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA || a - b).map(([colour]) => colour);
}

/** Nobody has to type a name: "Coral on cream", or "Plain cream" for a tile of one colour. */
export function designName(doc: TileDoc): string {
  const used = coloursUsed(doc);
  // Once the ground has been painted over, whatever covers most of the tile is the ground people see.
  const ground = used.includes(doc.ground) ? doc.ground : used[0];
  const motif = used.find((colour) => colour !== ground);
  if (motif === undefined) return `Plain ${PALETTE[ground].name}`;
  const { name } = PALETTE[motif];
  return `${name[0].toUpperCase()}${name.slice(1)} on ${PALETTE[ground].name}`;
}

/**
 * Every change to a design is made here, so one that makes no difference is never mistaken for a new
 * version worth drawing, saving or undoing.
 */
function revise(doc: TileDoc, changes: Partial<Omit<TileDoc, 'id' | 'rev'>>): TileDoc {
  const next: TileDoc = { ...doc, ...changes, rev: doc.rev + 1 };
  const same =
    next.size === doc.size &&
    next.ground === doc.ground &&
    next.symmetry === doc.symmetry &&
    next.repeat === doc.repeat &&
    next.tileInches === doc.tileInches &&
    next.cells.every((colour, cell) => colour === doc.cells[cell]);
  return same ? doc : next;
}

function recolour(doc: TileDoc, targets: readonly Cell[], colour: ColourId): TileDoc {
  const cells = doc.cells.slice();
  for (const cell of targets) cells[cell] = colour;
  return revise(doc, { cells });
}

/** The cells that are on the tile, each with its reflections. */
function withReflections(doc: TileDoc, cells: readonly Cell[]): Cell[] {
  return cells.filter((cell) => cell in doc.cells).flatMap((cell) => mirrored(cell, doc.size, doc.symmetry));
}

/** The tile at another size, each new cell taking the colour under its centre. */
function resampled(cells: Uint8Array, from: GridSize, to: GridSize): Uint8Array {
  const source = Array.from({ length: to }, (_, i) => {
    const centre = ((i + 0.5) * from) / to;
    // A centre can fall exactly on the line between two old cells. Taking the one nearer the middle of
    // the tile keeps a mirrored design mirrored, which always taking the same side would not.
    return i < to / 2 ? Math.floor(centre) : Math.ceil(centre) - 1;
  });
  return Uint8Array.from(source.flatMap((row) => source.map((col) => cells[row * from + col])));
}

function following<T>(options: readonly T[], current: T): T {
  return options[(options.indexOf(current) + 1) % options.length];
}
