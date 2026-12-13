import { expect, test } from 'vitest';
import { type DocJson, docFromJson, docToJson } from '../../src/core/tile/serialise';
import { INCHES, REPEATS, SIZES, SYMMETRIES, applyOp, createDoc } from '../../src/core/tile/tile';
import type { TileDoc } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

const picker = (random: () => number) => <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];

function randomDoc(random: () => number): TileDoc {
  const pick = picker(random);
  const colours = 1 + Math.floor(random() * 12);
  const doc = createDoc(`id-${random()}`, {
    size: pick(SIZES),
    ground: Math.floor(random() * 12),
    symmetry: pick(SYMMETRIES),
    repeat: pick(REPEATS),
    tileInches: pick(INCHES),
  });
  return { ...doc, cells: doc.cells.map(() => Math.floor(random() * colours)) };
}

test('a file names its colours, most used first, and draws the tile in letters', () => {
  const doc = applyOp(createDoc('dots', { size: 8 }), { op: 'paint', cells: [0, 9], colour: 3 });
  expect(docToJson(doc)).toEqual({
    tessel: 1,
    id: 'dots',
    size: 8,
    colours: ['cream', 'coral'],
    rows: ['baaaaaaa', 'abaaaaaa', ...Array(6).fill('aaaaaaaa')],
    ground: 'cream',
    symmetry: 'off',
    repeat: 'straight',
    tileInches: 8,
  });
});

test('any design comes back the same after saving and opening', () => {
  const random = mulberry32(41);
  for (let i = 0; i < 500; i++) {
    const doc = randomDoc(random);
    expect(docFromJson(JSON.parse(JSON.stringify(docToJson(doc))))).toEqual(doc);
  }
});

const good = docToJson(createDoc('good', { size: 8 }));

test.each<[string, Partial<Record<keyof DocJson, unknown>>]>([
  ['from a later version', { tessel: 2 }],
  ['with a grid there is no such size of', { size: 9 }],
  ['with its size written as text', { size: '8' }],
  ['with an unknown colour', { colours: ['beige'] }],
  ['with an unknown ground', { ground: 'beige' }],
  ['with no ground', { ground: undefined }],
  ['with a letter that stands for no colour', { rows: ['aaaaaaab', ...good.rows.slice(1)] }],
  ['with a short row', { rows: ['aaaaaaa', ...good.rows.slice(1)] }],
  ['with a row missing', { rows: good.rows.slice(1) }],
  ['with a print size of zero', { tileInches: 0 }],
  ['with an enormous print size', { tileInches: 1e9 }],
  ['with a print size that is not a number', { tileInches: NaN }],
  ['with an unknown repeat', { repeat: 'brick' }],
])('a file %s is refused', (_, damage) => {
  expect(docFromJson(good)).not.toBeNull();
  expect(docFromJson({ ...good, ...damage })).toBeNull();
});

test.each([null, undefined, 7, 'tessel', [], {}, true])('something that is not a design at all (%j) is refused', (value) => {
  expect(docFromJson(value)).toBeNull();
});

test('thousands of damaged files are either refused or opened as a complete design, and never throw', () => {
  const random = mulberry32(43);
  const pick = picker(random);
  const junk = [null, -1, 0.5, 8, 1e308, '', 'a', 'cream', 'constructor', '__proto__', [], [null], {}, { length: 8 }, true, '\u{1f9f5}'.repeat(4)];

  /** Follows a random path into the file and spoils whatever is there. */
  function damage(value: unknown): unknown {
    if (random() < 0.3 || typeof value !== 'object' || value === null) return pick(junk);
    const copy = Array.isArray(value) ? [...value] : { ...value };
    const key = pick(Object.keys(copy));
    if (random() < 0.15) Reflect.deleteProperty(copy, key);
    else Reflect.set(copy, key, damage(Reflect.get(copy, key)));
    return copy;
  }

  /** A few characters overwritten, as a careless edit would. Null if it is no longer JSON at all. */
  function scribble(file: DocJson): unknown {
    const text = [...JSON.stringify(file)];
    for (let n = 1 + Math.floor(random() * 3); n > 0; n--) text[Math.floor(random() * text.length)] = pick([...'abz"0919,:[]{} ']);
    try {
      return JSON.parse(text.join(''));
    } catch {
      return null;
    }
  }

  let refused = 0;
  let opened = 0;
  for (let i = 0; i < 5000; i++) {
    const file = docToJson(randomDoc(random));
    for (const spoiled of [damage(file), scribble(file)]) {
      const doc = docFromJson(spoiled);
      if (!doc) {
        refused++;
        continue;
      }
      opened++;
      expect(SIZES).toContain(doc.size);
      expect(doc.cells).toHaveLength(doc.size ** 2);
      expect(doc.cells.every((colour) => colour < 12)).toBe(true);
      expect(doc.ground).toBeLessThan(12);
    }
  }
  // Some damage is harmless, such as a different id, so both really do happen.
  expect(refused).toBeGreaterThan(4000);
  expect(opened).toBeGreaterThan(300);
});
