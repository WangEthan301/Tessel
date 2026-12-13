import { expect, test } from 'vitest';
import { mirrored } from '../../src/core/tile/symmetry';
import type { GridSize, Symmetry } from '../../src/core/types';

const SIZES: GridSize[] = [8, 12, 16, 24];
const COPIES: [Symmetry, number][] = [['off', 1], ['left-right', 2], ['top-bottom', 2], ['both', 4]];

// On an 8 by 8 tile, cell 10 is row 1, column 2.

test('with the mirror off a cell stands alone', () => {
  expect(mirrored(10, 8, 'off')).toEqual([10]);
});

test('left-right reflects across the vertical centre line, keeping the row', () => {
  expect(mirrored(10, 8, 'left-right')).toEqual([10, 13]); // row 1, column 5
});

test('top-bottom reflects across the horizontal centre line, keeping the column', () => {
  expect(mirrored(10, 8, 'top-bottom')).toEqual([10, 50]); // row 6, column 2
});

test('both gives four cells, the original first', () => {
  expect(mirrored(10, 8, 'both')).toEqual([10, 13, 50, 53]);
  expect(mirrored(53, 8, 'both')).toEqual([53, 50, 13, 10]);
});

test('cells beside the centre line reflect onto their neighbours, and corners onto corners', () => {
  expect(mirrored(7, 16, 'left-right')).toEqual([7, 8]);
  expect(mirrored(0, 24, 'both')).toEqual([0, 23, 552, 575]);
});

test.each(COPIES)('mirror %s always gives %i different cells, all on the tile', (symmetry, count) => {
  for (const size of SIZES) {
    for (let cell = 0; cell < size * size; cell++) {
      const cells = mirrored(cell, size, symmetry);
      expect(cells[0]).toBe(cell);
      expect(new Set(cells).size).toBe(count);
      expect(cells).toHaveLength(count);
      expect(cells.every((c) => c >= 0 && c < size * size)).toBe(true);
    }
  }
});

test('starting from any of the reflections gives the same set of cells', () => {
  for (const [symmetry] of COPIES) {
    for (let cell = 0; cell < 144; cell++) {
      const cells = mirrored(cell, 12, symmetry);
      for (const other of cells) expect(new Set(mirrored(other, 12, symmetry))).toEqual(new Set(cells));
    }
  }
});
