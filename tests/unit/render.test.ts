import { describe, expect, it } from 'vitest';
import { PALETTE, RGB } from '../../src/core/palette';
import { tileCellAt } from '../../src/core/tile/repeat';
import { REPEATS, SIZES } from '../../src/core/tile/tile';
import { arrivals, arrived, placement, pullBack, reach } from '../../src/render/motion';
import { edge } from '../../src/render/paper';
import { cellPixels, centredGrid } from '../../src/render/patternSource';
import { FINE, HEAVY, lightness, ruledOn } from '../../src/render/ruling';

describe('cells on the paper', () => {
  it('share whole pixels between them, with none left over', () => {
    for (const size of SIZES) {
      for (const width of [420, 560, 613, 841]) {
        const widths = Array.from({ length: size }, (_, i) => edge(i + 1, size, width) - edge(i, size, width));
        expect(widths.reduce((a, b) => a + b)).toBe(width);
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('cells on the cloth', () => {
  it('are whole pixels while there is room for one', () => {
    expect(cellPixels(512, 4.5, 16)).toBe(7);
    expect(cellPixels(1500, 9, 24)).toBe(7);
    expect(cellPixels(512, 36, 24)).toBeCloseTo(0.59, 2);
  });

  it('are laid out with a whole tile in the middle', () => {
    const { x, y, tile } = centredGrid(512, 500, 7, 16);
    expect([x, y, tile]).toEqual([200, 194, 112]);
  });
});

describe('the ruling', () => {
  it('shows on every colour, a heavy line more than a fine one, and neither as much as a pattern would', () => {
    PALETTE.forEach(({ name }, id) => {
      const step = (by: number) => Math.abs(lightness(ruledOn(id, by)) - lightness(RGB[id]));
      expect(step(FINE), name).toBeGreaterThanOrEqual(FINE);
      expect(step(HEAVY), name).toBeGreaterThan(step(FINE));
      expect(step(HEAVY), name).toBeLessThan(HEAVY + 4);
    });
  });
});

describe('whole tiles', () => {
  it('are placed and turned exactly as the cells are', () => {
    const size = 8;
    for (const repeat of REPEATS) {
      for (let col = -2; col <= 2; col++) {
        for (let row = -2; row <= 2; row++) {
          const { drop, flipX, flipY } = placement(repeat, col, row);
          // Cell 1 across and 2 down from the corner of the upright tile, followed to where it lands.
          const u = col * size + (flipX === 1 ? 1 : size - 2);
          const v = (row + drop) * size + (flipY === 1 ? 2 : size - 3);
          expect(tileCellAt(u, v, size, repeat), `${repeat} ${col},${row}`).toBe(2 * size + 1);
        }
      }
    }
  });
});

describe('the reveal', () => {
  it('starts with one tile and ends with all of them in place', () => {
    for (const repeat of REPEATS) {
      const tiles = arrivals(repeat, 2.25, 2.2);
      const first = tiles.at(-1)!;
      expect([first.x, first.y]).toEqual([0, 0]);
      for (const tile of tiles) {
        expect(arrived(tile, 0)).toBe(0);
        expect(arrived(tile, 1)).toBe(1);
        expect(reach(tile, 1)).toBe(tile === first ? 0 : 1);
      }
    }
    expect([pullBack(0), pullBack(1)]).toEqual([0, 1]);
  });

  it('brings out enough tiles to reach every corner', () => {
    for (const repeat of REPEATS) {
      const tiles = arrivals(repeat, 2.25, 2.2);
      for (const x of [-2.25, 0, 2.25]) {
        for (const y of [-2.2, 0, 2.2]) {
          expect(tiles.some((tile) => Math.abs(tile.x - x) <= 0.5 && Math.abs(tile.y - y) <= 0.5), `${repeat} ${x},${y}`).toBe(true);
        }
      }
    }
  });
});
