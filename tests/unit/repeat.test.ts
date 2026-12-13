import { describe, expect, test } from 'vitest';
import { repeatUnit, tileCellAt } from '../../src/core/tile/repeat';
import type { Cell, GridSize, RepeatType } from '../../src/core/types';

const SIZES: GridSize[] = [8, 12, 16, 24];
const REPEATS: RepeatType[] = ['straight', 'half-drop', 'mirror'];
const EVERY_KIND = REPEATS.flatMap((repeat) => SIZES.map((size) => [repeat, size] as const));

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCells(size: GridSize, seed: number): Uint8Array {
  const random = mulberry32(seed);
  return Uint8Array.from({ length: size * size }, () => Math.floor(random() * 12));
}

const wrap = (n: number, length: number) => ((n % length) + length) % length;

/** Lays tiles on a sheet one at a time, as each repeat is described in words. */
function layTiles(size: GridSize, repeat: RepeatType, reach: number) {
  const laid: { u: number; v: number; cell: Cell }[] = [];
  for (let across = -reach; across <= reach; across++) {
    for (let down = -reach; down <= reach; down++) {
      const flipSides = repeat === 'mirror' && Math.abs(across) % 2 === 1;
      const flipEnds = repeat === 'mirror' && Math.abs(down) % 2 === 1;
      const drop = repeat === 'half-drop' && Math.abs(across) % 2 === 1 ? size / 2 : 0;
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          laid.push({
            u: across * size + (flipSides ? size - 1 - col : col),
            v: down * size + (flipEnds ? size - 1 - row : row) + drop,
            cell: row * size + col,
          });
        }
      }
    }
  }
  return laid;
}

describe('where the fabric shows each cell of the tile', () => {
  test('a straight repeat starts again at every edge, in both directions', () => {
    expect(tileCellAt(5, 2, 16, 'straight')).toBe(37);
    expect(tileCellAt(16, 0, 16, 'straight')).toBe(0);
    expect(tileCellAt(-1, 0, 16, 'straight')).toBe(15);
    expect(tileCellAt(-1, -1, 16, 'straight')).toBe(255);
    expect(tileCellAt(-16, -32, 16, 'straight')).toBe(0);
  });

  test('a half-drop lowers every odd column of tiles by half a tile', () => {
    expect(tileCellAt(8, 4, 8, 'half-drop')).toBe(0); // the next tile's top left corner, 4 rows down
    expect(tileCellAt(8, 0, 8, 'half-drop')).toBe(32);
    expect(tileCellAt(16, 0, 8, 'half-drop')).toBe(0); // two tiles along is level again
    expect(tileCellAt(-1, 0, 8, 'half-drop')).toBe(39);
    expect(tileCellAt(-8, -4, 8, 'half-drop')).toBe(0);
  });

  test('a mirror repeat flips odd columns of tiles sideways and odd rows upside down', () => {
    expect(tileCellAt(8, 0, 8, 'mirror')).toBe(7);
    expect(tileCellAt(15, 0, 8, 'mirror')).toBe(0);
    expect(tileCellAt(0, 8, 8, 'mirror')).toBe(56);
    expect(tileCellAt(8, 8, 8, 'mirror')).toBe(63);
    expect(tileCellAt(-1, -1, 8, 'mirror')).toBe(0);
    expect(tileCellAt(16, 16, 8, 'mirror')).toBe(0);
  });

  test.each(EVERY_KIND)('%s at size %i agrees with laying the tiles out one by one', (repeat, size) => {
    const laid = layTiles(size, repeat, 3);
    expect(laid).toHaveLength(49 * size * size);
    expect(laid.filter(({ u, v, cell }) => tileCellAt(u, v, size, repeat) !== cell)).toEqual([]);
  });

  test('in a mirror repeat every cell along an edge meets itself', () => {
    for (const size of SIZES) {
      for (const edge of [-2 * size, -size, 0, size, 2 * size]) {
        for (let i = -size; i < 2 * size; i++) {
          expect(tileCellAt(edge, i, size, 'mirror')).toBe(tileCellAt(edge - 1, i, size, 'mirror'));
          expect(tileCellAt(i, edge, size, 'mirror')).toBe(tileCellAt(i, edge - 1, size, 'mirror'));
        }
      }
    }
  });
});

describe('the repeat unit', () => {
  test('is one tile for straight, two side by side for half-drop, and two by two for mirror', () => {
    const shape = (repeat: RepeatType, size: GridSize) => {
      const { cols, rows, cells } = repeatUnit({ size, repeat, cells: randomCells(size, 1) });
      return [cols, rows, cells.length];
    };
    expect(shape('straight', 16)).toEqual([16, 16, 256]);
    expect(shape('half-drop', 16)).toEqual([32, 16, 512]);
    expect(shape('mirror', 16)).toEqual([32, 32, 1024]);
    expect(shape('mirror', 24)).toEqual([48, 48, 2304]);
  });

  test.each(EVERY_KIND)('laid side by side, %s at size %i matches the fabric everywhere', (repeat, size) => {
    for (let seed = 1; seed <= 3; seed++) {
      const cells = randomCells(size, seed);
      const unit = repeatUnit({ size, cells, repeat });
      let wrong = 0;
      for (let v = -4 * size - 3; v < 4 * size + 3; v++) {
        for (let u = -4 * size - 3; u < 4 * size + 3; u++) {
          const shown = unit.cells[wrap(v, unit.rows) * unit.cols + wrap(u, unit.cols)];
          if (shown !== cells[tileCellAt(u, v, size, repeat)]) wrong++;
        }
      }
      expect(wrong).toBe(0);
    }
  });

  test.each(EVERY_KIND)('no smaller block would do for %s at size %i', (repeat, size) => {
    const cells = randomCells(size, 7);
    const { cols, rows, cells: unit } = repeatUnit({ size, cells, repeat });
    const looksTheSameMoved = (across: number, down: number) =>
      unit.every((colour, i) => {
        const u = (i % cols) + across;
        const v = Math.floor(i / cols) + down;
        return colour === unit[(v % rows) * cols + (u % cols)];
      });
    expect(looksTheSameMoved(cols, 0) && looksTheSameMoved(0, rows)).toBe(true);
    for (let by = 1; by < cols; by++) expect(looksTheSameMoved(by, 0)).toBe(false);
    for (let by = 1; by < rows; by++) expect(looksTheSameMoved(0, by)).toBe(false);
  });

  test('is a copy, so drawing on it leaves the tile alone', () => {
    const cells = randomCells(8, 3);
    const before = cells.slice();
    repeatUnit({ size: 8, cells, repeat: 'straight' }).cells.fill(99);
    expect(cells).toEqual(before);
  });
});
