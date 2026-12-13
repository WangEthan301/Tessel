import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { designName } from '../../src/core/tile/tile';
import { sessionFromJson } from '../../src/replay/session';
import { run } from '../support/run';

test('the demo on the welcome screen still draws its flower and visits every product', () => {
  const session = sessionFromJson(JSON.parse(readFileSync('public/demo.session.json', 'utf8')))!;
  const shown: string[] = [];
  const heard: string[] = [];
  const { view, effects } = run(session.inputs, {
    doc: session.doc,
    each: (v) => {
      if (shown[shown.length - 1] !== v.ui.preview) shown.push(v.ui.preview);
      const { caption } = v.ui;
      if (caption?.kind === 'command' && heard[heard.length - 1] !== caption.label) heard.push(caption.label!);
    },
  });
  const rows = Array.from({ length: 16 }, (_, r) => [...view.doc.cells.slice(r * 16, r * 16 + 16)].map((c) => '.cmrRpls t.nok'[c === 9 ? 0 : c] ?? '?').join(''));
  expect(rows).toEqual([...rows].reverse());
  expect(rows.map((r) => [...r].reverse().join(''))).toEqual(rows);
  expect(designName(view.doc)).toBe('Coral on navy');
  expect(view.doc.repeat).toBe('half-drop');
  expect(shown).toEqual(['tile', 'fabric', 'tote', 'phone', 'fabric', 'cushion', 'wallpaper']);
  expect(heard).toEqual(['Mirror both', 'Coral', 'Fill', 'Mustard', 'Teal', 'Repeat', 'Half-drop', 'Tote', 'Phone case', 'Fabric', 'Cushion', 'Wallpaper']);
  expect(effects.some((e) => e.e === 'cue' && e.cue === 'cancel')).toBe(false);
  const minutes = session.inputs[session.inputs.length - 1].t / 60_000;
  expect(minutes).toBeLessThan(1.35);
});
