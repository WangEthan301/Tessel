import { expect, test } from 'vitest';
import { cellsBetween } from '../../src/core/paint/line';
import { SIZES } from '../../src/core/tile/tile';

// On an 8 by 8 tile, cell 10 is row 1, column 2.

test('staying on one cell crosses nothing new', () => {
  expect(cellsBetween(10, 10, 8)).toEqual([]);
});

test('a straight line takes every cell after the first, up to and including the last', () => {
  expect(cellsBetween(10, 14, 8)).toEqual([11, 12, 13, 14]);
  expect(cellsBetween(42, 10, 8)).toEqual([34, 26, 18, 10]);
});

test('a diagonal goes corner to corner', () => {
  expect(cellsBetween(0, 27, 8)).toEqual([9, 18, 27]);
  expect(cellsBetween(7, 28, 8)).toEqual([14, 21, 28]);
});

test('between any two cells there are no gaps, no detours and no cell far from the line', () => {
  for (const size of SIZES) {
    for (let from = 0; from < size * size; from += 5) {
      for (let to = 0; to < size * size; to++) {
        const [x0, y0, x1, y1] = [from % size, Math.floor(from / size), to % size, Math.floor(to / size)];
        const length = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        const cells = cellsBetween(from, to, size);
        // As many cells as the longer side, each touching the last, leaves no room for a detour.
        let ok = cells.length === length && (length === 0 || cells[length - 1] === to);
        let [x, y] = [x0, y0];
        cells.forEach((cell, i) => {
          const [col, row] = [cell % size, Math.floor(cell / size)];
          const share = (i + 1) / length;
          ok &&= Math.max(Math.abs(col - x), Math.abs(row - y)) === 1;
          ok &&= Math.hypot(col - (x0 + share * (x1 - x0)), row - (y0 + share * (y1 - y0))) <= 0.5 + 1e-9;
          [x, y] = [col, row];
        });
        if (!ok) expect.fail(`from ${from} to ${to} on a grid of ${size}: ${cells}`);
      }
    }
  }
});
