import { expect, test } from 'vitest';
import { STARTERS } from '../../src/core/tile/starters';
import { coloursUsed, designName } from '../../src/core/tile/tile';

test('the classic patterns are all readable, and no two are alike', () => {
  expect(STARTERS.length).toBeGreaterThanOrEqual(5);
  expect(new Set(STARTERS.map((d) => d.id)).size).toBe(STARTERS.length);
  expect(new Set(STARTERS.map(designName)).size).toBe(STARTERS.length);
  for (const doc of STARTERS) expect(coloursUsed(doc).length).toBeGreaterThan(1);
});

test('houndstooth is the real weave: each thread passes over two and under two', () => {
  const { cells, size } = STARTERS.find((d) => d.id === 'classic-houndstooth')!;
  const dark = (r: number, c: number) => cells[r * size + c] !== cells[0] === false;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const warpOnTop = (((c - r) % 4) + 4) % 4 < 2;
      expect(dark(r, c)).toBe((warpOnTop ? c : r) < 4);
    }
  }
});
