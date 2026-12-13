import { describe, expect, test } from 'vitest';
import { PALETTE_KEYS, RAIL, TABS, command } from '../../src/core/commands';
import { createEngine } from '../../src/core/engine';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Layout } from '../../src/core/types';
import { CONFIRM, EDITOR, GALLERY, PAUSED } from '../support/layout';
import { Performer } from '../support/performer';
import { at, changed, run } from '../support/run';

const blank = createDoc('test');

describe('without a voice', () => {
  test('every control on the editor can be chosen by holding still on it', () => {
    for (const key of [...RAIL, ...TABS, ...PALETTE_KEYS, 'pause']) {
      const person = new Performer({ seed: key.length + 3 }).pointAt(at(2, 12)).wait(300).pointAt(key).wait(1500);
      const { effects } = run(person.inputs());
      expect({ key, chosen: effects.some((e) => e.e === 'cue' && e.cue === 'dwell') }).toEqual({ key, chosen: true });
    }
  });

  test('a colour is replaced everywhere: swap, then the new colour', () => {
    const person = new Performer({ seed: 2 }).paintThrough([at(4, 4), at(4, 7)], 500);
    person.pointAt('swap').wait(1300).pointAt('colour:navy').wait(1300);
    const { view } = run(person.inputs());
    expect(changed(blank, view.doc)).toHaveLength(4);
    expect([4, 5, 6, 7].map((c) => view.doc.cells[at(4, c)])).toEqual([9, 9, 9, 9]);
    expect(view.ui).toMatchObject({ colour: 9, tool: 'paint', swapFrom: null });
  });

  test('pausing can be undone, with a longer hold', () => {
    const person = new Performer({ seed: 3 }).pointAt('pause').wait(1300).shows(PAUSED);
    expect(run(person.inputs()).view.ui.paused).toBe(true);
    // Each run carries on for a second after the last thing done.
    person.pointAt('resume').wait(600);
    expect(run(person.inputs()).view.ui.paused).toBe(true);
    person.wait(900);
    expect(run(person.inputs()).view.ui.paused).toBe(false);
  });

  test('while paused, an open mouth paints nothing', () => {
    const person = new Performer({ seed: 4 }).does('pause').shows(PAUSED).pointAt({ x: 400, y: 400 }).wait(300).openMouth(900).wait(400);
    expect(changed(blank, run(person.inputs()).view.doc)).toEqual([]);
  });

  test('fill: choose it, then open the mouth on the area', () => {
    const person = new Performer({ seed: 5 }).pointAt('colour:teal').wait(1300).pointAt('fill').wait(1300).pointAt(at(8, 8)).wait(400).openMouth(600).wait(500);
    const { view } = run(person.inputs());
    expect(new Set(view.doc.cells)).toEqual(new Set([8]));
    expect(view.ui.tool).toBe('paint');
  });

  test('clearing can be confirmed and refused', () => {
    const start = () => new Performer({ seed: 6 }).paintThrough([at(6, 6)]).pointAt('clear').wait(1300).shows(CONFIRM);
    expect(run(start().inputs()).view.ui.confirm).toBe('clear');
    expect(changed(blank, run(start().pointAt('yes').wait(1300).inputs()).view.doc)).toEqual([]);
    expect(changed(blank, run(start().pointAt('no').wait(1300).inputs()).view.doc)).toEqual([at(6, 6)]);
  });
});

describe('changing screens', () => {
  test('whatever lands under the pointer must be left before it can be chosen', () => {
    const person = new Performer({ seed: 7 }).pointAt('gallery').wait(1150).shows(GALLERY).wait(3000);
    const { view, effects } = run(person.inputs());
    expect(view.ui.screen).toBe('gallery');
    expect(effects.filter((e) => e.e === 'open')).toEqual([]);
    const chosen = run(person.pointAt('back').wait(200).pointAt('open:3').wait(1300).inputs());
    expect(chosen.effects.filter((e) => e.e === 'open')).toMatchObject([{ index: 3 }]);
  });

  test('opening a design goes back to the editor with a fresh history', () => {
    const person = new Performer({ seed: 8 }).paintThrough([at(6, 6)]).does('gallery').shows(GALLERY).wait(300);
    person.loads(createDoc('other', { size: 12 })).shows(EDITOR);
    const { view } = run(person.inputs());
    expect(view.ui).toMatchObject({ screen: 'editor', size: 12, canUndo: false });
    expect(view.doc.id).toBe('other');
  });
});

describe('resting', () => {
  test('two minutes of painting and looking around chooses nothing by accident', () => {
    const person = new Performer({ seed: 9 });
    for (let i = 0; i < 20; i++) {
      const row = 2 + ((i * 5) % 12);
      person.paintThrough([at(row, 2 + (i % 5)), at(row, 8 + (i % 6))], 500);
      person.pointAt({ x: 900 + (i % 4) * 80, y: 250 + (i % 5) * 70 }).wait(1800); // looks at the preview
    }
    const { effects } = run(person.inputs());
    expect(effects.filter((e) => e.e === 'cue' && e.cue === 'dwell')).toEqual([]);
  });

  test('turning to talk to someone stops everything until the head comes back', () => {
    const person = new Performer({ seed: 10 });
    person.pointAt(at(8, 8)).wait(300);
    person['moves'].push({ from: person.now, to: person.now + 400, yaw: 40, pitch: 0 });
    person.wait(500).openMouth(1500).wait(500);
    const { view } = run(person.inputs());
    expect(view.ui.activity).toBe('away');
    expect(changed(blank, view.doc)).toEqual([]);
  });
});

describe('the landing page', () => {
  const HOME: Layout = {
    ...EDITOR,
    tile: null,
    controls: ['start:camera', 'calibrate', 'start:demo', 'start:mouse'].map((key, i) => {
      const { id, arg } = command(key);
      return { key, id, arg, rect: i === 0 ? { x: 215, y: 380, w: 850, h: 80 } : { x: 215 + (i - 1) * 286, y: 470, w: 276, h: 80 } };
    }),
  };
  /** Feeds a person to an engine that begins on the landing page. */
  const visit = (person: Performer) => {
    const engine = createEngine({ doc: blank, calibration: DEFAULT_CALIBRATION, screen: 'home' });
    const effects = person.inputs().flatMap((input) => engine.handle(input));
    return { ui: engine.view().ui, effects };
  };
  const arriving = (seed: number) => new Performer({ seed, layout: HOME }).pointAt({ x: 640, y: 200 }).wait(400);

  test('can be used by holding still, and by voice', () => {
    for (const person of [arriving(1).pointAt('start:camera').wait(1500), arriving(1).say('start with my camera').wait(1500)]) {
      const { ui, effects } = visit(person);
      expect(ui.screen).toBe('editor');
      expect(effects).toContainEqual({ e: 'start', source: 'camera' });
    }
    expect(visit(arriving(2).pointAt('calibrate').wait(1500)).ui.screen).toBe('calibration');
    expect(visit(arriving(3).say('watch a demo').wait(1500)).effects).toContainEqual({ e: 'start', source: 'demo' });
  });

  test('never leaves someone with a mouse they cannot use', () => {
    for (const person of [arriving(4).pointAt('start:mouse').wait(1500), arriving(4).say('use a mouse').wait(1500)]) {
      const { ui, effects } = visit(person);
      expect(ui.screen).toBe('home');
      expect(effects.filter((e) => e.e === 'start')).toEqual([]);
    }
    expect(visit(arriving(4).does('start', 'mouse', 'click').wait(100)).effects).toContainEqual({ e: 'start', source: 'mouse' });
  });

  test('can be got back to from every screen, and the design is kept', () => {
    for (const screen of ['editor', 'gallery', 'settings', 'calibrate'] as const) {
      const person = new Performer({ seed: 5 }).paintThrough([at(5, 5)]);
      if (screen !== 'editor') person.does(screen).wait(200);
      const { view } = run(person.does('home').wait(200).inputs());
      expect(view.ui.screen, screen).toBe('home');
      expect(view.ui.calibration).toBeNull();
      expect(changed(blank, view.doc)).toEqual([at(5, 5)]);
    }
  });

  test('calibrating from it asks for the camera, and Back returns to it', () => {
    const { ui, effects } = visit(arriving(6).does('calibrate').wait(300).does('back').wait(100));
    expect(effects).toContainEqual({ e: 'watch' });
    expect(ui.screen).toBe('home');
  });
});

describe('print size', () => {
  test('is shown as cloth, where it makes a difference', () => {
    const { view } = run(new Performer({ seed: 1 }).does('print', 'bigger').wait(100).inputs());
    expect(view.ui).toMatchObject({ preview: 'fabric', tileInches: 12 });
    expect(view.ui.notice?.text).toBe('One tile prints 12 inches wide');
  });

  test('says so when it can go no further', () => {
    const { view } = run(new Performer({ seed: 1 }).does('preview', 'tote').does('print', 'bigger').does('print', 'bigger').wait(100).inputs());
    expect(view.ui).toMatchObject({ preview: 'tote', tileInches: 12 });
    expect(view.ui.notice?.text).toBe('12 inches is the biggest print');
  });
});
