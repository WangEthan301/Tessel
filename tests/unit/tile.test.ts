import { describe, expect, test } from 'vitest';
import { PALETTE, colourId } from '../../src/core/palette';
import { tileCellAt } from '../../src/core/tile/repeat';
import { mirrored } from '../../src/core/tile/symmetry';
import {
  REPEATS,
  SIZES,
  SYMMETRIES,
  applyOp,
  coloursUsed,
  createDoc,
  designName,
  floodRegion,
  nextRepeat,
  nextSize,
  nextSymmetry,
  stepInches,
  withInches,
  withRepeat,
  withSymmetry,
} from '../../src/core/tile/tile';
import type { Cell, GridSize, TileDoc, TileOp } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

const [CREAM, CORAL, NAVY, TEAL] = ['cream', 'coral', 'navy', 'teal'].map(colourId);

function randomDoc(random: () => number, size: GridSize, colours: number, options: Partial<TileDoc> = {}): TileDoc {
  const cells = Uint8Array.from({ length: size * size }, () => Math.floor(random() * colours));
  return { ...createDoc('random', { size }), cells, ...options };
}

const sorted = (cells: Iterable<Cell>) => [...cells].sort((a, b) => a - b);

/** Where two designs of the same size differ. */
const changed = (a: TileDoc, b: TileDoc) => [...a.cells.keys()].filter((cell) => a.cells[cell] !== b.cells[cell]);

test('a new design is sixteen square, all cream, and prints eight inches wide', () => {
  const doc = createDoc('new');
  expect(doc).toMatchObject({ id: 'new', rev: 0, size: 16, ground: CREAM, symmetry: 'off', repeat: 'straight', tileInches: 8 });
  expect(doc.cells).toEqual(new Uint8Array(256).fill(CREAM));
});

describe('painting', () => {
  test('colours the cells and their reflections, and nothing else', () => {
    const doc = createDoc('paint', { size: 8, symmetry: 'both' });
    const painted = applyOp(doc, { op: 'paint', cells: [10], colour: CORAL });
    expect(changed(doc, painted)).toEqual([10, 13, 50, 53]);
    expect(painted.cells[10]).toBe(CORAL);
    expect(painted.rev).toBe(1);
  });

  test('ignores cells that are not on the tile', () => {
    const doc = createDoc('paint', { size: 8 });
    expect(applyOp(doc, { op: 'paint', cells: [-1, 64, 1000], colour: CORAL })).toBe(doc);
    expect(applyOp(doc, { op: 'flood', from: 64, colour: CORAL })).toBe(doc);
  });

  test('swap replaces one colour everywhere and leaves the others', () => {
    const coral = applyOp(createDoc('swap', { size: 8 }), { op: 'paint', cells: [1, 2, 3], colour: CORAL });
    const both = applyOp(coral, { op: 'paint', cells: [0], colour: TEAL });
    const swapped = applyOp(both, { op: 'swap', from: CORAL, to: NAVY });
    expect([...swapped.cells.slice(0, 5)]).toEqual([TEAL, NAVY, NAVY, NAVY, CREAM]);
    expect(swapped.ground).toBe(CREAM);
  });

  test('swapping the ground changes what clearing brings back', () => {
    const navy = applyOp(createDoc('clear', { size: 8 }), { op: 'swap', from: CREAM, to: NAVY });
    const painted = applyOp(navy, { op: 'paint', cells: [1, 2, 3], colour: CORAL });
    expect(applyOp(painted, { op: 'clear' }).cells).toEqual(new Uint8Array(64).fill(NAVY));
  });
});

describe('flood fill', () => {
  /**
   * Fills outwards on a piece of cloth so large that nothing is missed at its edges: the shortest path to
   * anywhere has at most one step for every cell of the tile, and that many fit on each side.
   */
  function floodOnCloth({ size, repeat, cells }: TileDoc, from: Cell): Cell[] {
    const reach = size * size;
    const side = 2 * reach + size;
    const at = (index: number) => tileCellAt((index % side) - reach, Math.floor(index / side) - reach, size, repeat);
    const start = (reach + Math.floor(from / size)) * side + reach + (from % size);
    const seen = new Uint8Array(side * side);
    const region = new Set<Cell>();
    const queue = [start];
    seen[start] = 1;
    while (queue.length) {
      const index = queue.pop()!;
      region.add(at(index));
      const col = index % side;
      for (const next of [index - side, index + side, col > 0 ? index - 1 : -1, col < side - 1 ? index + 1 : -1]) {
        if (next < 0 || next >= seen.length || seen[next] || cells[at(next)] !== cells[from]) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return sorted(region);
  }

  test.each(REPEATS)('on random tiles in a %s repeat, fills exactly what is joined on the cloth', (repeat) => {
    const random = mulberry32(5);
    for (const [size, tiles] of [[8, 60], [12, 15], [16, 4]] as const) {
      for (let i = 0; i < tiles; i++) {
        const doc = randomDoc(random, size, 2 + (i % 2), { repeat });
        const from = Math.floor(random() * size * size);
        const expected = floodOnCloth(doc, from);
        expect(sorted(floodRegion(doc.cells, size, from, repeat))).toEqual(expected);
        expect(changed(doc, applyOp(doc, { op: 'flood', from, colour: TEAL }))).toEqual(expected);
      }
    }
  });

  test('carries on over the edge of the tile', () => {
    const column = (col: number) => Array.from({ length: 8 }, (_, row) => row * 8 + col);
    const oneWall = applyOp(createDoc('walls', { size: 8 }), { op: 'paint', cells: column(4), colour: CORAL });
    const twoWalls = applyOp(oneWall, { op: 'paint', cells: column(0), colour: CORAL });
    expect(floodRegion(oneWall.cells, 8, 1, 'straight')).toHaveLength(56); // round the left edge to the far side
    expect(floodRegion(twoWalls.cells, 8, 1, 'straight')).toHaveLength(24);
  });

  test('with the mirror on, fills from the reflections too', () => {
    const blank = createDoc('flood', { size: 8 });
    const doc = withSymmetry(applyOp(blank, { op: 'paint', cells: [10, 18, 13], colour: CORAL }), 'left-right');
    expect(changed(doc, applyOp(doc, { op: 'flood', from: 10, colour: TEAL }))).toEqual([10, 13, 18]);
  });
});

describe('every operation', () => {
  function randomOp(random: () => number, size: GridSize): TileOp {
    const pick = (n: number) => Math.floor(random() * n);
    const colour = pick(PALETTE.length);
    const ops: TileOp[] = [
      { op: 'paint', cells: Array.from({ length: pick(6) }, () => pick(size * size)), colour },
      { op: 'flood', from: pick(size * size), colour },
      { op: 'swap', from: pick(PALETTE.length), to: colour },
      { op: 'resize', size: SIZES[pick(SIZES.length)] },
      { op: 'clear' },
    ];
    return ops[pick(ops.length)];
  }

  test('leaves the design it was given alone, and moves `rev` on by one only if something changed', () => {
    const random = mulberry32(9);
    let unchanged = 0;
    for (let i = 0; i < 4000; i++) {
      const size = SIZES[i % 4];
      const doc = randomDoc(random, size, 1 + (i % 4), { symmetry: SYMMETRIES[(i >> 2) % 4], repeat: REPEATS[i % 3] });
      const before = structuredClone(doc);
      const after = applyOp(doc, randomOp(random, size));
      expect(doc).toEqual(before);
      if (after === doc) unchanged++;
      else {
        expect(after.rev).toBe(1);
        expect({ ...after, rev: 0 }).not.toEqual(doc);
      }
    }
    expect(unchanged).toBeGreaterThan(100);
  });

  test('gives back the very same design when there is nothing to do', () => {
    const blank = createDoc('blank');
    const doc = applyOp(createDoc('same', { size: 8 }), { op: 'paint', cells: [3], colour: CORAL });
    expect(applyOp(doc, { op: 'paint', cells: [3], colour: CORAL })).toBe(doc);
    expect(applyOp(doc, { op: 'paint', cells: [], colour: NAVY })).toBe(doc);
    expect(applyOp(doc, { op: 'flood', from: 3, colour: CORAL })).toBe(doc);
    expect(applyOp(doc, { op: 'swap', from: NAVY, to: TEAL })).toBe(doc);
    expect(applyOp(doc, { op: 'swap', from: CORAL, to: CORAL })).toBe(doc);
    expect(applyOp(doc, { op: 'resize', size: 8 })).toBe(doc);
    expect(applyOp(blank, { op: 'clear' })).toBe(blank);
    expect(withSymmetry(doc, 'off')).toBe(doc);
    expect(withRepeat(doc, 'straight')).toBe(doc);
    expect(withInches(doc, 8)).toBe(doc);
  });

  test('changing a setting makes a new version with the same picture', () => {
    const doc = createDoc('settings');
    expect(withSymmetry(doc, 'both')).toEqual({ ...doc, rev: 1, symmetry: 'both' });
    expect(withRepeat(doc, 'mirror')).toEqual({ ...doc, rev: 1, repeat: 'mirror' });
    expect(withInches(doc, 4)).toEqual({ ...doc, rev: 1, tileInches: 4 });
  });
});

describe('changing the grid', () => {
  test.each([16, 24] as const)('from 8 to %i and back is exact', (size) => {
    const random = mulberry32(size);
    for (let i = 0; i < 100; i++) {
      const doc = randomDoc(random, 8, 12);
      const larger = applyOp(doc, { op: 'resize', size });
      expect(larger.cells).toHaveLength(size * size);
      expect(applyOp(larger, { op: 'resize', size: 8 }).cells).toEqual(doc.cells);
    }
  });

  test.each(['left-right', 'top-bottom', 'both'] as const)('a design mirrored %s stays mirrored between any two sizes', (symmetry) => {
    const random = mulberry32(31);
    for (const from of SIZES) {
      for (const size of SIZES) {
        let doc = createDoc('mirrored', { size: from, symmetry });
        for (let i = 0; i < 80; i++) doc = applyOp(doc, { op: 'paint', cells: [Math.floor(random() * from * from)], colour: i % 12 });
        const { cells } = applyOp(doc, { op: 'resize', size });
        const uneven = [...cells.keys()].filter((cell) => mirrored(cell, size, symmetry).some((other) => cells[other] !== cells[cell]));
        expect(uneven).toEqual([]);
      }
    }
  });
});

describe('stepping through choices', () => {
  test('grids, mirrors and repeats go round in order', () => {
    expect(SIZES.map(nextSize)).toEqual([12, 16, 24, 8]);
    expect(SYMMETRIES.map(nextSymmetry)).toEqual(['left-right', 'top-bottom', 'both', 'off']);
    expect(REPEATS.map(nextRepeat)).toEqual(['half-drop', 'mirror', 'straight']);
  });

  test('print sizes stop at each end, and a size in between goes to the nearest step', () => {
    expect([2, 4, 6, 8, 12].map((i) => stepInches(i, 1))).toEqual([4, 6, 8, 12, 12]);
    expect([2, 4, 6, 8, 12].map((i) => stepInches(i, -1))).toEqual([2, 2, 4, 6, 8]);
    expect([stepInches(5, 1), stepInches(5, -1)]).toEqual([6, 4]);
  });
});

describe('names', () => {
  test('come from the colours, and from what covers most once the ground is gone', () => {
    const blank = createDoc('name', { size: 8 });
    const dots = applyOp(blank, { op: 'paint', cells: [1, 2, 3], colour: CORAL });
    expect(designName(blank)).toBe('Plain cream');
    expect(designName(applyOp(dots, { op: 'paint', cells: [4], colour: NAVY }))).toBe('Coral on cream');
    const covered = applyOp(blank, { op: 'flood', from: 0, colour: NAVY });
    expect(designName(applyOp(covered, { op: 'paint', cells: [0], colour: TEAL }))).toBe('Teal on navy');
  });

  test('colours are listed most used first, and equal ones in palette order', () => {
    const doc = applyOp(createDoc('used', { size: 8 }), { op: 'paint', cells: [1, 2], colour: NAVY });
    expect(coloursUsed(applyOp(doc, { op: 'paint', cells: [3, 4], colour: CORAL }))).toEqual([CREAM, CORAL, NAVY]);
  });
});
