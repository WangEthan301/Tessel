import { expect, it } from 'vitest';
import { GRID_ICONS, ICONS, MIRROR_ICONS, REPEAT_ICONS, WORDMARK, pathOf, type Drawing } from '../../src/ui/icons';

const ALL = Object.entries({ ...ICONS, ...MIRROR_ICONS, ...REPEAT_ICONS, ...GRID_ICONS });

it.each(ALL)('%s is drawn on eleven by eleven cells', (_, drawing) => {
  expect(drawing).toHaveLength(11);
  for (const row of drawing) expect(row).toMatch(/^[.#]{11}$/);
});

it('has rows of one length in the name', () => {
  expect(WORDMARK).toHaveLength(13);
  expect(new Set(WORDMARK.map((row) => row.length)).size).toBe(1);
});

it.each([...ALL, ['the name', WORDMARK] as const])('%s becomes a path that covers each cell once', (_, drawing: Drawing) => {
  const covered = drawing.map((row) => Array<number>(row.length).fill(0));
  for (const [, x, y, w, h] of pathOf(drawing).matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)) {
    for (let row = +y; row < +y + +h; row++) for (let col = +x; col < +x + +w; col++) covered[row][col]++;
  }
  expect(covered.map((row) => row.map((n) => (n === 1 ? '#' : n === 0 ? '.' : '?')).join(''))).toEqual([...drawing]);
});
