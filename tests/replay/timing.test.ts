import { describe, expect, test } from 'vitest';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Cell, EngineInput, TileDoc } from '../../src/core/types';
import { Performer } from '../support/performer';
import { at, changed, run } from '../support/run';

const blank = createDoc('test');
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

describe('a sentence that happens to begin with a command', () => {
  // The recogniser hands over "pause" while they are still drawing breath for the rest.
  test.each([
    'pause, there for a second',
    'clear, I think you can see the idea',
    'gallery, is where your designs live',
    'settings, are over on the left',
    'undo, works on everything',
    'export, gives you a file that is ready to print',
    'calibrate, takes about fifteen seconds',
  ])('is left alone: "%s"', (sentence) => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed }).paintThrough([at(5, 5)]).say(sentence, { commas: 350 }).wait(1500);
      const { view, effects } = run(person.inputs());
      expect(view.ui).toMatchObject({ paused: false, confirm: null, screen: 'editor', canRedo: false });
      expect(changed(blank, view.doc)).toEqual([at(5, 5)]);
      expect(effects.filter((e) => e.e === 'export')).toEqual([]);
    }
  });

  test('yet the same words alone are still obeyed within a second', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed, finalDelay: 3000 }).say('pause');
      const spoken = person.now;
      let heard = Infinity;
      run(person.wait(1500).inputs(), { each: (view, input) => view.ui.paused && (heard = Math.min(heard, input.t)) });
      expect(heard - spoken).toBeLessThan(1000);
    }
  });
});

describe('two commands the recogniser takes for one utterance', () => {
  /** Two closed boxes, to the left and right. */
  const boxes = (() => {
    const cells = new Uint8Array(blank.cells);
    for (const left of [2, 10]) {
      for (let i = 0; i < 4; i++) for (const c of [at(6, left + i), at(9, left + i), at(6 + i, left), at(6 + i, left + 3)]) cells[c] = 9;
    }
    return { ...blank, cells };
  })();

  test('each act where the person was pointing as they said it', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed }).pointAt(at(7, 4)).wait(500);
      const from = person.now;
      person.say('coral, fill', { commas: 900 });
      const after = person.now;
      person.now = from + 450;
      person.pointAt(at(7, 12), 350).now = after;
      const { view } = run(person.wait(1500).inputs(), { doc: boxes });
      expect({ seed, filled: changed(boxes, view.doc) }).toEqual({ seed, filled: [at(7, 11), at(7, 12), at(8, 11), at(8, 12)] });
    }
  });

  test('so a line drawn between "pen down" and "pen up" is kept whole', () => {
    const person = new Performer({ seed: 4 }).pointAt(at(4, 3)).wait(500);
    const from = person.now;
    person.say('pen down, pen up', { commas: 2200 });
    const after = person.now;
    person.now = from + 1500;
    person.pointAt(at(4, 8), 900).now = after;
    const { view } = run(person.wait(1500).inputs(), { settings: { paintWith: 'voice' } });
    expect(changed(blank, view.doc)).toEqual([3, 4, 5, 6, 7, 8].map((c) => at(4, c)));
  });

  test('changing its mind about the first word does not repeat the command', () => {
    const quiet = new Performer({ seed: 7 }).pointAt(at(8, 8)).wait(2500).inputs();
    const say = (t: number, text: string, final = false): EngineInput => ({ k: 'speech', t, transcript: { utterance: 1, texts: [text], final } });
    const { view } = run([...quiet, say(1400, 'repeat'), say(2500, 'the repeat', true)].sort((a, b) => a.t - b.t));
    expect(view.ui).toMatchObject({ preview: 'fabric', repeat: 'straight' });
  });
});

describe('a command said just before opening the mouth to paint', () => {
  const ROW: Cell[] = [at(4, 3), at(4, 4), at(4, 5), at(4, 6)];

  /** Cut short, a line is one cell long. Whether it quite reaches its fourth is down to the hand, not the timing. */
  function expectLine(cells: Cell[], size = 16) {
    expect(cells.length).toBeGreaterThanOrEqual(3);
    expect(cells).toEqual(cells.map((_, i) => cells[0] + i));
    expect(Math.floor(cells[0] / size)).toBe(Math.floor(cells[cells.length - 1] / size));
  }

  /** Says something, opens the mouth almost at once, and draws a short line before it has been recognised. */
  function sayThenPaint(words: string, { seed, delay, gap, doc, before = [] }: { seed: number; delay: number; gap: number; doc?: TileDoc; before?: Cell[] }) {
    const person = new Performer({ seed, recogniserDelay: delay });
    if (before.length) person.paintThrough(before);
    person.pointAt(ROW[0]).wait(500).say(words).wait(gap);
    const from = person.now;
    person.wait(900).pointAt(ROW[3], 900).wait(400);
    const until = person.now;
    person.now = from;
    person.openMouth(until - from - 200).wait(1200);
    // Speaking tips the head too, and it's still settling. Calibrating has measured by how much.
    return run(person.inputs(), { doc, calibration: { ...DEFAULT_CALIBRATION, tip: { yaw: 0, pitch: 3 } } });
  }

  test.each([
    [500, 100],
    [700, 100],
    [700, 250],
  ])('applies to the whole line, with words that take %i ms to arrive and a mouth that opens after %i ms', (delay, gap) => {
    for (const seed of SEEDS) {
      const how = { seed, delay, gap };
      const teal = sayThenPaint('teal', how).view.doc;
      const inTeal = changed(blank, teal);
      expectLine(inTeal);
      expect(new Set(inTeal.map((c) => teal.cells[c]))).toEqual(new Set([8]));

      const mirrored = changed(blank, sayThenPaint('mirror both', how).view.doc);
      const drawn = mirrored.filter((c) => c < at(4, 8));
      expectLine(drawn);
      const copies = drawn.flatMap((c) => [c, at(4, 15 - (c % 16)), at(11, c % 16), at(11, 15 - (c % 16))]);
      expect(mirrored).toEqual(copies.sort((a, b) => a - b));

      // What's undone is the line before, and not the one they have just begun.
      expectLine(changed(blank, sayThenPaint('undo', { ...how, before: [at(12, 12)] }).view.doc));

      const coarse = sayThenPaint('grid 12', how).view.doc;
      expect(coarse.size).toBe(12);
      const on12 = changed(createDoc('test', { size: 12 }), coarse);
      expect(new Set(on12.map((c) => Math.floor(c / 12))).size).toBe(1);
      expect(on12.length).toBeGreaterThanOrEqual(2);
    }
  });

  test('is one step to undo, and the line another', () => {
    const { engine, view } = sayThenPaint('swap coral for navy', { seed: 3, delay: 700, gap: 100, before: [at(12, 12)] });
    expect(view.doc.cells[at(12, 12)]).toBe(9);
    engine.handle({ k: 'command', t: view.t + 100, command: { id: 'undo', via: 'key' } });
    expect(changed(blank, engine.view().doc)).toEqual([at(12, 12)]);
    expect(engine.view().doc.cells[at(12, 12)]).toBe(9);
    engine.handle({ k: 'command', t: view.t + 200, command: { id: 'undo', via: 'key' } });
    expect(engine.view().doc.cells[at(12, 12)]).toBe(3);
  });

  test('whatever happens to the grid, the pointer is never on a cell it does not have', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed, recogniserDelay: 600 });
      for (const size of [8, 24, 12, 16]) person.pointAt(at(13, 13)).say(`grid ${size}`).wait(80 * (seed % 4)).openMouth(1000).wait(200).does('undo').wait(100).does('redo').wait(300);
      run(person.inputs(), {
        each: ({ pointer: { target }, doc }) => {
          if (target.kind === 'cell') expect(target.cell).toBeLessThan(doc.size * doc.size);
        },
      });
    }
  });
});
