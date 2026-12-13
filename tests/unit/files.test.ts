import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import { INCHES, SIZES, applyOp, createDoc } from '../../src/core/tile/tile';
import type { RepeatType } from '../../src/core/types';
import { fileStem, printNotes, printSpec, zipFiles } from '../../src/export/files';
import { mulberry32 } from '../support/performer';

test.each([[8, 150], [12, 100], [16, 75], [24, 50]] as const)('a grid of %i at 8 inches has cells of exactly %i pixels', (size, cellPx) => {
  const exact = { cellPx, dpi: 150 };
  expect(printSpec(createDoc('a', { size }))).toEqual({ ...exact, width: 1200, height: 1200, inchesWide: 8, inchesHigh: 8 });
  expect(printSpec(createDoc('a', { size, repeat: 'half-drop' }))).toEqual({ ...exact, width: 2400, height: 1200, inchesWide: 16, inchesHigh: 8 });
  expect(printSpec(createDoc('a', { size, repeat: 'mirror' }))).toEqual({ ...exact, width: 2400, height: 2400, inchesWide: 16, inchesHigh: 16 });
});

test('cells are whole pixels at every size offered, and the inches are what will really print', () => {
  for (const size of SIZES) {
    for (const tileInches of INCHES) {
      const spec = printSpec(createDoc('a', { size, tileInches }));
      expect(Number.isInteger(spec.cellPx)).toBe(true);
      expect(spec.width).toBe(size * spec.cellPx);
      expect(spec.inchesWide).toBe(spec.width / 150);
      expect(Math.abs(spec.inchesWide - tileInches)).toBeLessThanOrEqual(size / 300 + 1e-9); // half a pixel a cell
    }
  }
  // Two inches over sixteen cells is 18.75 pixels each, so it prints slightly larger.
  expect(printSpec(createDoc('a', { tileInches: 2 }))).toMatchObject({ cellPx: 19, width: 304 });
});

test('the note gives the printed size, asks for the basic repeat, and warns against dropping a half-drop twice', () => {
  const notes = (repeat: RepeatType) => {
    const doc = createDoc('a', { repeat });
    return printNotes(doc, printSpec(doc));
  };
  expect(notes('half-drop')).toContain('tile.png prints 16 inches wide and 8 inches high (40.6 by 20.3 cm).');
  expect(notes('half-drop')).toContain('shift it a second time');
  expect(notes('straight')).not.toContain('a second time');
  for (const repeat of ['straight', 'half-drop', 'mirror'] as const) expect(notes(repeat)).toContain('Choose the basic repeat');
});

test('files are named after the design', () => {
  expect(fileStem(applyOp(createDoc('a'), { op: 'paint', cells: [5], colour: 3 }))).toBe('coral-on-cream');
});

test('the zip unzips to exactly what went in', () => {
  const random = mulberry32(71);
  const picture = Uint8Array.from({ length: 50_000 }, () => Math.floor(random() * 256));
  const texts = {
    'tile.svg': `<svg>${'<path/>'.repeat(500)}</svg>`,
    'design.tessel.json': '{"tessel":1}',
    'printing.txt': 'Café, 8 × 8 inches\n',
    'empty.txt': '',
  };
  const out = unzipSync(zipFiles({ 'tile.png': picture, ...texts }));
  expect(Object.keys(out)).toEqual(['tile.png', ...Object.keys(texts)]);
  expect(out['tile.png']).toEqual(picture);
  for (const [name, text] of Object.entries(texts)) expect(strFromU8(out[name])).toBe(text);
});
