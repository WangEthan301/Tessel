import { describe, expect, test } from 'vitest';
import { poseAt } from '../../src/core/head/rotationFit';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Calibration, Layout } from '../../src/core/types';
import { CALIBRATING, EDITOR } from '../support/layout';
import { Performer } from '../support/performer';
import { at, changed, run } from '../support/run';

/**
 * Nobody who uses Tessel without their hands can reach for the mouse when something goes wrong, so
 * there must always be a way on that needs nothing more than what they already use.
 */
const blank = createDoc('test');
const SEEDS = [1, 2, 3, 4, 5, 6];
/** Someone whose head rests this far from where Tessel expects it. */
const resting = (yaw: number, pitch: number): Calibration => ({ ...DEFAULT_CALIBRATION, neutral: poseAt(DEFAULT_CALIBRATION.neutral, yaw, pitch) });
const chosen = (effects: ReturnType<typeof run>['effects']) => effects.filter((e) => e.e === 'cue' && e.cue === 'dwell');

const SYSTEM_POINTER = 'set:pointer-system';
const HEAD_POINTER = 'set:pointer-head';
const option = (key: string, x: number): Layout['controls'][number] => ({ key, id: 'set', arg: key.slice(4), rect: { x, y: 300, w: 200, h: 72 } });
const SETTINGS: Layout = {
  ...EDITOR,
  tile: null,
  controls: [{ key: 'back', id: 'back', rect: { x: 24, y: 16, w: 160, h: 72 } }, option(HEAD_POINTER, 400), option(SYSTEM_POINTER, 620)],
};

describe('calibrating', () => {
  /** Does everything it asks, slowly enough for any of the steps. */
  function calibrate(person: Performer) {
    person.does('calibrate').shows(CALIBRATING).wait(2600);
    for (const [x, y] of [[51, 29], [1229, 29], [1229, 691], [51, 691]]) person.pointAt({ x, y }, 500).wait(1300);
    person.pointAt({ x: 464, y: 346 }, 400).wait(500).openMouth(500).wait(500).openMouth(500).wait(900);
    return person.say('teal, coral, navy', { commas: 250 }).wait(2500);
  }

  test('for the first time finishes wherever their head rests, though the pointer may start out on Back', () => {
    for (const yaw of [-8, -4, 0, 2, 4, 6, 8]) {
      for (const pitch of [-10, -9, -8, -5, 0, 5]) {
        const { view, effects } = run(calibrate(new Performer({ seed: 5, calibration: resting(yaw, pitch) })).inputs(), { calibration: null });
        expect({ yaw, pitch, calibrated: view.ui.calibrated, screen: view.ui.screen }).toEqual({ yaw, pitch, calibrated: true, screen: 'editor' });
        expect(effects.filter((e) => e.e === 'calibrated')).toHaveLength(1);
        expect(chosen(effects)).toEqual([]);
      }
    }
  });

  test('the colours it asks to hear are not taken as commands', () => {
    const { view } = run(calibrate(new Performer({ seed: 2 })).inputs(), { calibration: null });
    expect(view.ui).toMatchObject({ screen: 'editor', calibrated: true, colour: 3 });
  });

  test('can still be left by holding still on Back, and says it was stopped', () => {
    const person = new Performer({ seed: 6, calibration: resting(5, 4) }).does('calibrate').shows(CALIBRATING).wait(2600).pointAt('back', 500).wait(2600);
    const { view, effects } = run(person.inputs(), { calibration: null });
    expect(view.ui.screen).toBe('editor');
    expect(effects.some((e) => e.e === 'announce' && e.text === 'Calibration stopped')).toBe(true);
  });
});

describe('recentring', () => {
  test('presses nothing under the pointer while the dot covers it, however much the head shakes', () => {
    for (const seed of SEEDS) {
      for (const key of ['colour:coral', 'clear', 'preview:tote']) {
        const person = new Performer({ seed, tremor: { hz: 5, degrees: 1.4 } }).pointAt(key, 10).does('recentre').wait(6500);
        expect(chosen(run(person.inputs()).effects)).toEqual([]);
      }
    }
  });

  test('gives up if there is no face, rather than leaving the dot in the way', () => {
    const person = new Performer({ seed: 1 }).wait(500).does('recentre').wait(100).lose(12_000);
    const { view } = run(person.inputs());
    expect(view.ui.recentring).toBeNull();
  });

  test('also learns a mouth that has come to rest more open, so that it can stop painting', () => {
    const slack = { ...DEFAULT_CALIBRATION, jaw: { ...DEFAULT_CALIBRATION.jaw, rest: DEFAULT_CALIBRATION.jaw.rest + 0.45 * (DEFAULT_CALIBRATION.jaw.open - DEFAULT_CALIBRATION.jaw.rest) } };
    const person = new Performer({ seed: 3, calibration: slack }).does('recentre').wait(2500);
    for (const cell of [at(5, 5), at(9, 9)]) person.pointAt(cell).wait(500).openMouth(700).wait(600);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([at(5, 5), at(9, 9)]);
  });
});

describe('the system pointer', () => {
  test('chosen by holding still goes back to the head if nothing moves it, and is not remembered', () => {
    const person = new Performer({ seed: 2 }).does('settings').shows(SETTINGS).wait(300).pointAt(SYSTEM_POINTER).wait(1600);
    const during = run(person.inputs()).view.ui;
    expect(during.settings.pointer).toBe('system');
    const { view, effects } = run(person.wait(6000).pointAt('back').wait(1500).inputs());
    expect(view.ui.settings.pointer).toBe('head');
    expect(view.ui.screen).toBe('editor');
    expect(effects.filter((e) => e.e === 'settings').every((e) => e.settings.pointer === 'head')).toBe(true);
  });

  test('stays, and is remembered, once something does move it', () => {
    const person = new Performer({ seed: 2 }).does('settings').shows(SETTINGS).wait(300).pointAt(SYSTEM_POINTER).wait(1600);
    const inputs = [...person.wait(9000).inputs(), { k: 'pointer' as const, t: person.now - 6000, x: 300, y: 300, down: false }].sort((a, b) => a.t - b.t);
    const { view, effects } = run(inputs);
    expect(view.ui.settings.pointer).toBe('system');
    expect(effects.filter((e) => e.e === 'settings').at(-1)).toMatchObject({ settings: { pointer: 'system' } });
  });
});

describe('the voice pen', () => {
  const pen = () => new Performer({ seed: 4 }).pointAt(at(4, 4)).wait(400).does('pen', 'down').wait(200).pointAt(at(4, 7), 700).wait(300);

  test('still lets a control be chosen, and is lifted when it is', () => {
    const { view } = run(pen().pointAt('colour:navy', 60).wait(1500).inputs());
    expect(view.ui).toMatchObject({ colour: 9, penDown: false });
  });

  test('is lifted when the face is lost or turns away, so it cannot paint wherever the pointer comes back', () => {
    const away = (person: Performer) => {
      person['moves'].push({ from: person.now, to: person.now + 60, yaw: 40, pitch: 0 });
      return person.wait(900);
    };
    for (const interrupt of [(person: Performer) => person.lose(900), away]) {
      const person = interrupt(pen()).pointAt(at(12, 12), 50).wait(800);
      const { view } = run(person.inputs());
      expect(view.ui.penDown).toBe(false);
      // On its way out it may cross the rest of the row, but nothing near where it comes back.
      expect(changed(blank, view.doc).filter((c) => c >= at(6, 0))).toEqual([]);
    }
  });

  test('puts the drawing away safely before a new design replaces it', () => {
    const person = pen().does('new').wait(1);
    const { effects } = run(person.inputs());
    const saved = effects.filter((e) => e.e === 'save').at(-1);
    expect(saved && changed(blank, saved.doc)).toEqual([4, 5, 6, 7].map((c) => at(4, c)));
    expect(effects.findIndex((e) => e === saved)).toBeLessThan(effects.findIndex((e) => e.e === 'new'));
  });
});

describe('a screen that has ended up out of reach', () => {
  /** They could turn fifteen degrees each way, and then the laptop was turned five degrees. */
  const shifted = resting(5, 0);

  test('follows a head turned past the other edge, until Recentre can be reached again', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed, calibration: shifted }).wait(400).pointAt({ x: 1279, y: 346 }, 1200).wait(2000);
      person.pointAt('recentre').wait(1800);
      const { effects } = run(person.inputs(), { settings: { voice: 'off' } });
      expect(effects.some((e) => e.e === 'calibrated')).toBe(true);
    }
  });

  test('stays put for someone choosing something at the edge, or who can ask for it by voice', () => {
    const reach = (person: Performer) => run(person.pointAt(at(8, 8)).wait(600).inputs(), { calibration: DEFAULT_CALIBRATION }).view.pointer.x;
    const usual = reach(new Performer({ seed: 1 }));
    // Well past the left edge, on the way to the buttons there.
    const pushing = new Performer({ seed: 1 });
    pushing['moves'].push({ from: pushing.now, to: pushing.now + 300, yaw: -19, pitch: 4 });
    expect(Math.abs(reach(pushing.wait(2500)) - usual)).toBeLessThan(20);
    const speaking = new Performer({ seed: 1 }).say('teal').wait(1000);
    speaking['moves'].push({ from: speaking.now, to: speaking.now + 300, yaw: 19, pitch: 0 });
    expect(Math.abs(reach(speaking.wait(2500)) - usual)).toBeLessThan(20);
  });
});

describe('a room with a television on', () => {
  test('paints all the same, with the mouth held open for about a second', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed }).pointAt(at(5, 5)).background(18_000).wait(2500);
      for (const cell of [at(5, 5), at(5, 9), at(9, 9)]) person.pointAt(cell).wait(700).openMouth(1300).wait(900);
      expect(changed(blank, run(person.inputs()).view.doc)).toEqual([at(5, 5), at(5, 9), at(9, 9)]);
    }
  });

  test('paints with eyebrows straight away', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed }).background(9000).pointAt(at(5, 5)).wait(700).raiseEyebrows(700).wait(600).pointAt(at(9, 9)).wait(500).raiseEyebrows(700).wait(600);
      expect(changed(blank, run(person.inputs(), { settings: { paintWith: 'eyebrows' } }).view.doc)).toEqual([at(5, 5), at(9, 9)]);
    }
  });

  test('raising eyebrows while talking still paints nothing', () => {
    for (const seed of SEEDS) {
      const person = new Performer({ seed }).pointAt(at(5, 5)).wait(400);
      for (let i = 0; i < 8; i++) {
        const from = person.now;
        person.say('and that is really something you know');
        const after = person.now;
        person.now = from + 200 + 100 * i;
        person.raiseEyebrows(700).now = after + 600;
      }
      expect(changed(blank, run(person.inputs(), { settings: { paintWith: 'eyebrows', voice: 'off' } }).view.doc)).toEqual([]);
    }
  });
});

test('a mouth that tires and hangs half open stops painting', () => {
  for (const seed of SEEDS) {
    const person = new Performer({ seed }).pointAt(at(6, 4)).wait(500);
    const from = person.now;
    person.openMouth(1000);
    person.now = from;
    person.openMouth(6000, { level: 0.45 });
    person.now = from + 2200;
    person.pointAt(at(12, 12), 600).wait(3000);
    const { view } = run(person.inputs());
    expect(view.paint.phase).not.toBe('painting');
    expect(changed(blank, view.doc)).toEqual([at(6, 4)]);
  }
});

test('opening the mouth slowly, over two and a half seconds, still paints', () => {
  for (const seed of SEEDS) {
    const person = new Performer({ seed, tilt: 0 }).pointAt(at(6, 4)).wait(700).openMouth(1200, { rise: 2500 }).wait(600);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([at(6, 4)]);
  }
});
