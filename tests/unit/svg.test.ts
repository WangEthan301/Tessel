import { expect, test } from 'vitest';
import { PALETTE, colourId } from '../../src/core/palette';
import { repeatUnit } from '../../src/core/tile/repeat';
import { STARTERS } from '../../src/core/tile/starters';
import { REPEATS, SIZES, applyOp, createDoc } from '../../src/core/tile/tile';
import type { TileDoc } from '../../src/core/types';
import { tileSvg } from '../../src/export/svg';
import { mulberry32 } from '../support/performer';

/** Draws the file at one pixel to a cell. `layers` counts the shapes over each cell, not counting the ground. */
function rasterise(svg: string) {
  const [, cols, rows] = svg.match(/viewBox="0 0 (\d+) (\d+)"/)!.map(Number);
  const [, width, height, ground] = svg.match(/<rect width="(\d+)" height="(\d+)" fill="(#[0-9a-f]{6})"\/>/)!;
  expect([Number(width), Number(height)]).toEqual([cols, rows]);
  const picture = Array<string>(cols * rows).fill(ground);
  const layers = Array<number>(cols * rows).fill(0);
  for (const [, fill, d] of svg.matchAll(/<path fill="(#[0-9a-f]{6})" d="([^"]*)"\/>/g)) {
    const blocks = [...d.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z/g)];
    expect(blocks.map(([text]) => text).join('')).toBe(d); // nothing in the path went unread
    for (const [, x, y, w, h, back] of blocks.map((block) => block.map(Number))) {
      expect(back).toBe(w);
      expect(x + w).toBeLessThanOrEqual(cols);
      expect(y + h).toBeLessThanOrEqual(rows);
      for (let row = y; row < y + h; row++) {
        for (let col = x; col < x + w; col++) {
          picture[row * cols + col] = fill;
          layers[row * cols + col]++;
        }
      }
    }
  }
  return { cols, rows, picture, layers };
}

function expectSamePicture(doc: TileDoc) {
  const unit = repeatUnit(doc);
  const { cols, rows, picture, layers } = rasterise(tileSvg(doc));
  expect([cols, rows]).toEqual([unit.cols, unit.rows]);
  expect(picture).toEqual(Array.from(unit.cells, (colour) => PALETTE[colour].hex));
  expect(Math.max(...layers)).toBeLessThanOrEqual(1);
}

test.each(REPEATS)('a %s repeat drawn as shapes matches the repeat unit cell by cell', (repeat) => {
  const random = mulberry32(61);
  for (const size of SIZES) {
    for (const colours of [1, 2, 3, 12]) {
      const cells = Uint8Array.from({ length: size * size }, () => Math.floor(random() * colours));
      expectSamePicture({ ...createDoc('random', { size, repeat }), cells });
    }
  }
  for (const doc of STARTERS) expectSamePicture({ ...doc, repeat });
});

test('the file says how many inches it prints, counting every tile in the unit', () => {
  const sizeOf = (doc: TileDoc) => tileSvg(doc).match(/width="([^"]+)" height="([^"]+)" viewBox/)!.slice(1);
  expect(sizeOf(createDoc('a', { repeat: 'straight' }))).toEqual(['8in', '8in']);
  expect(sizeOf(createDoc('a', { repeat: 'half-drop' }))).toEqual(['16in', '8in']);
  expect(sizeOf(createDoc('a', { repeat: 'mirror', tileInches: 6, size: 24 }))).toEqual(['12in', '12in']);
});

test('neighbouring cells become one block, and the title is the name of the design', () => {
  const square = applyOp(createDoc('square', { size: 8 }), { op: 'paint', cells: [9, 10, 17, 18], colour: colourId('coral') });
  expect(tileSvg(square)).toContain('<path fill="#f0695c" d="M1 1h2v2h-2z"/>');
  expect(tileSvg(square)).toContain('<title>Coral on cream</title>');
  expect(tileSvg(createDoc('plain'))).not.toContain('<path');
});
