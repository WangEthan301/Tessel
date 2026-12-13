import { describe, expect, test } from 'vitest';
import { PALETTE_KEYS, RAIL, TABS } from '../../src/core/commands';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Calibration } from '../../src/core/types';
import { Performer } from '../support/performer';
import { at, changed, run } from '../support/run';

/**
 * Stand-ins for people Tessel is meant for. They are guesses made from the literature, not a substitute
 * for testing with them.
 */
const smallRange: Calibration = {
  ...DEFAULT_CALIBRATION,
  range: { left: 15 * 0.35, right: 15 * 0.35, up: 10 * 0.35, down: 10 * 0.35 },
};

describe('about a third of the usual neck movement', () => {
  test('still reaches every control', () => {
    for (const key of [...RAIL, ...TABS, ...PALETTE_KEYS, 'pause']) {
      const person = new Performer({ seed: key.length, calibration: smallRange, angleNoise: 0.15 }).pointAt(at(2, 12)).wait(400).pointAt(key).wait(1700);
      const { effects } = run(person.inputs(), { calibration: smallRange });
      expect({ key, chosen: effects.some((e) => e.e === 'cue' && e.cue === 'dwell') }).toEqual({ key, chosen: true });
    }
  });

  test('still reaches every cell of an 8 by 8 grid', () => {
    const doc = createDoc('small', { size: 8 });
    const wrong: unknown[] = [];
    for (let cell = 0; cell < 64; cell++) {
      const person = new Performer({ seed: cell + 1, calibration: smallRange, angleNoise: 0.15, tilt: 1, size: 8 }).pointAt(cell).wait(600).openMouth(600).wait(500);
      const painted = changed(doc, run(person.inputs(), { doc, calibration: smallRange }).view.doc);
      if (painted.length !== 1 || painted[0] !== cell) wrong.push({ cell, painted });
    }
    expect(wrong).toEqual([]);
  });
});

describe('a tremor', () => {
  test('of half a degree, five times a second, still paints the intended cell on a 12 by 12 grid', () => {
    const doc = createDoc('tremor', { size: 12 });
    const wrong: unknown[] = [];
    for (let i = 0; i < 40; i++) {
      const cell = (i * 47 + 5) % 144;
      const person = new Performer({ seed: i + 1, tremor: { hz: 5, degrees: 0.5 }, size: 12 }).pointAt(cell).wait(600).openMouth(700).wait(500);
      const painted = changed(doc, run(person.inputs(), { doc }).view.doc);
      if (painted.length !== 1 || painted[0] !== cell) wrong.push({ cell, painted });
    }
    expect(wrong).toEqual([]);
  });

  test('does not stop dwell from completing', () => {
    const person = new Performer({ seed: 4, tremor: { hz: 5, degrees: 0.7 } }).pointAt('colour:navy').wait(1600);
    expect(run(person.inputs()).view.ui.colour).toBe(9);
  });
});

describe('a mouth that rests slightly open', () => {
  test('is not mistaken for painting, and does not freeze the pointer', () => {
    const person = new Performer({ seed: 5 }).pointAt(at(4, 4)).wait(300);
    const from = person.now;
    person.openMouth(6000, { level: 0.3 }).now = from + 1500;
    person.pointAt('colour:plum').wait(1500);
    const { view } = run(person.inputs());
    expect(changed(createDoc('test'), view.doc)).toEqual([]);
    expect(view.ui.colour).toBe(5);
  });
});
