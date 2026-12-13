import { expect, test } from 'vitest';
import { COMMANDS } from '../../src/core/commands';
import { createEngine } from '../../src/core/engine';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import { createMatcher } from '../../src/core/voice/matcher';
import { CAPTURE } from '../../src/replay/capture';
import { project, sessionFromJson, sessionToJson, type Session } from '../../src/replay/session';
import { EDITOR } from '../support/layout';
import { Performer } from '../support/performer';
import { at } from '../support/run';

const recorded = (): Session => ({
  calibration: null,
  settings: DEFAULT_SETTINGS,
  doc: createDoc('start'),
  inputs: new Performer({ seed: 12 }).does('mirror', 'both').paintThrough([at(3, 3), at(6, 5)]).say('teal').wait(900).loads(createDoc('next', { size: 12 })).wait(200).inputs(),
});

test('a recording saved to a file and read back plays out the same way', () => {
  const session = recorded();
  const back = sessionFromJson(JSON.parse(sessionToJson(session, '2026-12-13T00:00:00Z')))!;
  const end = (s: Session) => {
    const engine = createEngine(s);
    s.inputs.forEach((input) => engine.handle(input));
    const { doc, ui } = engine.view();
    return { id: doc.id, cells: [...doc.cells], colour: ui.colour };
  };
  expect(end(back)).toEqual(end(session));
  // Written out again it is the same file, so nothing is lost a little at a time.
  expect(sessionToJson(back, 'x')).toBe(sessionToJson(sessionFromJson(JSON.parse(sessionToJson(back, 'x')))!, 'x'));
});

test('anything that is not a recording is refused', () => {
  const good = JSON.parse(sessionToJson(recorded(), 'x'));
  expect(sessionFromJson(null)).toBeNull();
  expect(sessionFromJson([])).toBeNull();
  expect(sessionFromJson({ ...good, version: 2 })).toBeNull();
  expect(sessionFromJson({ ...good, doc: {} })).toBeNull();
  expect(sessionFromJson({ ...good, inputs: [{ k: 'format-disk', t: 1 }] })).toBeNull();
  expect(sessionFromJson({ ...good, inputs: [null] })).toBeNull();
});

test('a recorded pointer lands on the same part of the same thing in a window of another size', () => {
  const bigger = { ...EDITOR, width: 1920, height: 1080, tile: { x: 276, y: 99, w: 840, h: 840 }, controls: EDITOR.controls.map((c) => ({ ...c, rect: { x: c.rect.x * 1.5, y: c.rect.y * 1.5, w: c.rect.w * 1.5, h: c.rect.h * 1.5 } })) };
  const { tile } = EDITOR;
  expect(project({ x: tile!.x + 140, y: tile!.y + 280 }, { kind: 'cell' }, EDITOR, bigger)).toEqual({ x: 276 + 210, y: 99 + 420 });
  const undo = EDITOR.controls.find((c) => c.key === 'undo')!;
  expect(project({ x: undo.rect.x + 40, y: undo.rect.y + 38 }, { kind: 'control', key: 'undo' }, EDITOR, bigger)).toEqual({ x: (undo.rect.x + 40) * 1.5, y: (undo.rect.y + 38) * 1.5 });
  expect(project({ x: 640, y: 360 }, { kind: 'rest' }, EDITOR, bigger)).toEqual({ x: 960, y: 540 });
});

test('the guided recording asks for real commands and takes about five minutes', () => {
  const matcher = createMatcher(() => DEFAULT_SETTINGS.tuning);
  const modes = [...new Set(COMMANDS.flatMap((c) => c.modes))];
  for (const { mark } of CAPTURE) {
    if (mark.startsWith('say ')) expect({ mark, understood: modes.some((m) => matcher.match([mark.slice(4)], m).kind === 'commands') }).toEqual({ mark, understood: true });
  }
  const minutes = CAPTURE.reduce((sum, p) => sum + p.ms, 0) / 60_000;
  expect(minutes).toBeGreaterThan(3);
  expect(minutes).toBeLessThan(6);
});
