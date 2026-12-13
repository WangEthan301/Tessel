import { describe, expect, test } from 'vitest';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Cell } from '../../src/core/types';
import { Performer, mulberry32 } from '../support/performer';
import { at, changed, run } from '../support/run';

const blank = createDoc('test');

describe('opening the mouth paints', () => {
  test('exactly the cell being pointed at, though the head tips back as the mouth opens', () => {
    for (const tilt of [0, 3, 6]) {
      const random = mulberry32(tilt + 40);
      for (let i = 0; i < 25; i++) {
        const cell: Cell = Math.floor(random() * 256);
        const person = new Performer({ seed: i + 1, tilt }).pointAt(cell).wait(450).openMouth(450 + 500 * random()).wait(500);
        expect({ tilt, i, painted: changed(blank, run(person.inputs()).view.doc) }).toEqual({ tilt, i, painted: [cell] });
      }
    }
  });

  test('in the right place even when the mouth is still opening as painting begins, once the tipping is known', () => {
    const calibration = { ...DEFAULT_CALIBRATION, tip: { yaw: 0, pitch: 5 } };
    for (let i = 0; i < 20; i++) {
      const cell: Cell = 20 + i * 11;
      const person = new Performer({ seed: i + 1, tilt: 5, calibration }).pointAt(cell).wait(450).openMouth(500, { rise: 650 }).wait(500);
      expect({ i, painted: changed(blank, run(person.inputs(), { calibration }).view.doc) }).toEqual({ i, painted: [cell] });
    }
  });

  test('every cell along the way, with no gaps, when the head moves quickly', () => {
    const person = new Performer({ seed: 3, angleNoise: 0.1 }).pointAt(at(8, 2)).wait(400);
    const from = person.now;
    person.openMouth(1500).now = from + 700;
    person.pointAt(at(8, 13), 250).wait(1500);
    const painted = changed(blank, run(person.inputs()).view.doc);
    for (let column = 2; column <= 13; column++) expect(painted.some((c) => c % 16 === column)).toBe(true);
  });

  test('a quick twitch does nothing', () => {
    const person = new Performer({ seed: 2 }).pointAt(at(6, 6)).wait(400);
    for (let i = 0; i < 6; i++) person.openMouth(60, { rise: 90, fall: 90 }).wait(400);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([]);
  });

  test('nothing when the mouth was already open on the way in', () => {
    const person = new Performer({ seed: 4 }).pointAt('undo').wait(300);
    const from = person.now;
    person.openMouth(2000).now = from + 600;
    person.pointAt(at(8, 8), 500).wait(2000);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([]);
  });

  test('stops when the camera loses the face, and keeps what was there', () => {
    const person = new Performer({ seed: 5, angleNoise: 0.1 }).pointAt(at(5, 3)).wait(400);
    const from = person.now;
    person.openMouth(4000).now = from + 900;
    person.pointAt(at(5, 6), 600).wait(200).lose(900).pointAt(at(12, 12), 300).wait(2500);
    const painted = changed(blank, run(person.inputs()).view.doc);
    expect(painted).toEqual([at(5, 3), at(5, 4), at(5, 5), at(5, 6)]);
  });

  test('works the same with eyebrows, and then the mouth does nothing', () => {
    const brows = new Performer({ seed: 6 }).pointAt(at(7, 7)).wait(400).raiseEyebrows(700).wait(500);
    expect(changed(blank, run(brows.inputs(), { settings: { paintWith: 'eyebrows' } }).view.doc)).toEqual([at(7, 7)]);
    const mouth = new Performer({ seed: 6 }).pointAt(at(7, 7)).wait(400).openMouth(700).wait(500);
    expect(changed(blank, run(mouth.inputs(), { settings: { paintWith: 'eyebrows' } }).view.doc)).toEqual([]);
  });

  test('with a mouth opened less than half way, even by someone who opens it wide to speak', () => {
    const calibration = { ...DEFAULT_CALIBRATION, jaw: { rest: 0.02, open: 0.5, speech: 0.42 } };
    for (let seed = 1; seed <= 20; seed++) {
      const cell = (seed * 37) % 256;
      const person = new Performer({ seed, calibration }).pointAt(cell).wait(500).openMouth(700, { level: 0.45 }).wait(600);
      expect({ seed, painted: changed(blank, run(person.inputs(), { calibration }).view.doc) }).toEqual({ seed, painted: [cell] });
    }
  });

  test('within a second or so, however much noise there is', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const cell = (seed * 37) % 256;
      const person = new Performer({ seed, tilt: 1 }).background(6000);
      person.now = 1000;
      person.pointAt(cell).wait(700);
      const opened = person.now;
      person.openMouth(1600).wait(800);
      let began = Infinity;
      const { view } = run(person.inputs(), { each: (v, input) => v.paint.phase === 'painting' && (began = Math.min(began, input.t)) });
      const painted = changed(blank, view.doc);
      expect(painted, `seed ${seed}`).toContain(cell);
      expect(painted.length).toBeLessThanOrEqual(2); // the head may settle onto the next one
      expect(began - opened).toBeLessThan(1600);
    }
  });

  test('works with no microphone at all', () => {
    const person = new Performer({ seed: 7, mic: false }).pointAt(at(7, 9)).wait(400).openMouth(800).wait(500);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([at(7, 9)]);
  });
});

describe('a whole motif', () => {
  // One quarter of a flower on a 16x16 tile. Mirroring should do the rest.
  const strokes = [
    [at(7, 7), at(5, 5)],
    [at(2, 6), at(2, 4), at(4, 2), at(6, 2)],
    [at(7, 4), at(4, 7)],
  ];

  test('drawn in one quarter appears in all four, and every stroke is one undo', () => {
    const person = new Performer({ seed: 21, angleNoise: 0.15 }).does('mirror', 'both').does('colour', 'teal');
    strokes.forEach((s) => person.paintThrough(s, 700));
    const { view, engine } = run(person.inputs());
    const row = (r: number) => [...view.doc.cells.slice(r * 16, r * 16 + 16)];
    for (let r = 0; r < 16; r++) {
      expect(row(r)).toEqual([...row(r)].reverse());
      expect(row(r)).toEqual(row(15 - r));
    }
    for (const stroke of strokes) for (const cell of stroke) expect(view.doc.cells[cell]).toBe(8);

    const t = view.t + 100;
    strokes.forEach((_, i) => engine.handle({ k: 'command', t: t + i, command: { id: 'undo', via: 'key' } }));
    expect(changed(blank, engine.view().doc)).toEqual([]);
    expect(engine.view().ui.canUndo).toBe(false);
  });
});

describe('the voice pen', () => {
  test('paints from "pen down" to the moment "pen up" was begun, with the mouth closed', () => {
    const person = new Performer({ seed: 31, angleNoise: 0.1 }).pointAt(at(9, 3)).wait(300).say('pen down').wait(900);
    person.pointAt(at(9, 8), 1200).wait(500);
    const from = person.now;
    person.say('pen up').now = from + 260;
    person.pointAt(at(13, 13), 500).wait(2500);
    const { view } = run(person.inputs());
    const painted = changed(blank, view.doc);
    expect(painted).toEqual([3, 4, 5, 6, 7, 8].map((c) => at(9, c)));
    expect(view.ui.penDown).toBe(false);
  });
});

describe('the mouse, or a system-wide head pointer', () => {
  test('paints while the button is down', () => {
    const { tile } = new Performer()['layout'];
    const px = (cell: Cell) => ({ x: tile!.x + ((cell % 16) + 0.5) * 35, y: tile!.y + (Math.floor(cell / 16) + 0.5) * 35 });
    const person = new Performer({ seed: 1 });
    const layout = person.inputs()[0];
    const move = (t: number, cell: Cell, down: boolean) => ({ k: 'pointer' as const, t, ...px(cell), down });
    const inputs = [layout, move(10, at(1, 1), false), move(20, at(1, 1), true), move(30, at(1, 4), true), move(40, at(1, 4), false), move(50, at(9, 9), false)];
    const { view } = run(inputs, { settings: { pointer: 'system' } });
    expect(changed(blank, view.doc)).toEqual([at(1, 1), at(1, 2), at(1, 3), at(1, 4)]);
  });
});
