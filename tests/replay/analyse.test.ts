import { expect, test } from 'vitest';
import { DEFAULT_CALIBRATION, DEFAULT_SETTINGS } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import { analyse } from '../../src/replay/analyse';
import { CAPTURE } from '../../src/replay/capture';
import { EDITOR, GALLERY, PAUSED } from '../support/layout';
import { Performer } from '../support/performer';

/** Someone working through the guided recording. */
function capture(options: ConstructorParameters<typeof Performer>[0] = {}) {
  const person = new Performer({ seed: 5, compare: true, ...options });
  for (const { mark, ms, cell, text } of CAPTURE) {
    const from = person.now;
    const [kind, ...about] = mark.split(' ');
    person.mark(mark);
    if (cell !== undefined) person.wait(250).pointAt(cell);
    if (kind === 'lean') person.wait(1200).lean(3000, 6).lean(3000, -6);
    if (kind === 'couple') for (let i = 0; i < 3; i++) person.wait(700).openMouth(700, { rise: 500, fall: 500 });
    if (kind === 'brows') for (let i = 0; i < 3; i++) person.wait(700).raiseEyebrows(700);
    if (kind === 'paint') person.wait(500).openMouth(600);
    if (kind === 'say') {
      person.wait(500).say(about.join(' '));
      const said = about.join(' ');
      const next = { 'open gallery': GALLERY, pause: PAUSED, back: EDITOR, resume: EDITOR }[said];
      if (next) person.wait(1000).shows(next);
    }
    if (kind === 'talk') person.wait(400).say(text.replace('Read this aloud: ', '')).wait(300);
    person.now = Math.max(person.now, from + ms);
  }
  return { calibration: DEFAULT_CALIBRATION, settings: DEFAULT_SETTINGS, doc: createDoc('capture'), inputs: person.inputs() };
}

test('a good recording scores well, and shows which way of following the head to trust', () => {
  const { camera, sources, painting, voice, suggested } = analyse(capture());
  expect(camera.fps).toBeCloseTo(30, 0);
  expect(camera.delayP50).toBeCloseTo(80, 0);

  const [face, matrix, nose] = sources;
  expect([face.source, matrix.source, nose.source]).toEqual(['upper face', 'built-in matrix', 'nose position']);
  expect(matrix.mouth[1]).toBeGreaterThan(5);
  expect(face.mouth[1]).toBeLessThan(4);
  expect(nose.lean[0]).toBeGreaterThan(10);
  expect(face.lean[0]).toBeLessThan(2);
  expect(face.jitter[0]).toBeLessThan(matrix.jitter[0]);

  expect(painting).toMatchObject({ asked: 10, exact: 10, stray: 0 });
  expect(voice.wrong).toEqual([]);
  expect(voice.accidental).toEqual([]);
  expect(voice.responseMs).toBeLessThan(700);
  expect(suggested.painting.exact).toBe(10);
});

test('suggests something better when the settings do not suit the person', () => {
  const session = capture({ seed: 8, speechJaw: 0.9 });
  session.settings = { ...DEFAULT_SETTINGS, tuning: { ...DEFAULT_SETTINGS.tuning, minCutoff: 8, beta: 1, cellHysteresis: 0 } };
  const { painting, suggested } = analyse(session);
  expect(suggested.painting.exact).toBeGreaterThan(painting.exact);
  expect(Object.keys(suggested.tuning).length).toBeGreaterThan(0);
}, 60_000);
