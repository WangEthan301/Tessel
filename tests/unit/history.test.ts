import { expect, test } from 'vitest';
import { createHistory } from '../../src/core/tile/history';
import { REPEATS, SIZES, applyOp, createDoc, withRepeat, withSymmetry } from '../../src/core/tile/tile';
import type { TileDoc } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

const paint = (doc: TileDoc, cell: number) => applyOp(doc, { op: 'paint', cells: [cell], colour: 9 });

test('with nothing done there is nothing to undo or redo', () => {
  const history = createHistory();
  expect(history).toMatchObject({ canUndo: false, canRedo: false });
  expect(history.undo(createDoc('a'))).toBeNull();
  expect(history.redo(createDoc('a'))).toBeNull();
});

test('undo and redo bring back the picture, always as a newer version', () => {
  const history = createHistory();
  const blank = createDoc('a');
  const painted = paint(blank, 5);
  history.push(blank);
  const undone = history.undo(painted)!;
  expect(undone).toEqual({ ...blank, rev: 2 });
  expect(history).toMatchObject({ canUndo: false, canRedo: true });
  expect(history.redo(undone)).toEqual({ ...painted, rev: 3 });
  expect(history).toMatchObject({ canUndo: true, canRedo: false });
});

test('undoing a stroke leaves the mirror as it is set now', () => {
  const history = createHistory();
  const blank = createDoc('a');
  history.push(blank);
  expect(history.undo(withSymmetry(paint(blank, 5), 'both'))).toMatchObject({ symmetry: 'both', cells: blank.cells });
});

test('a new change after an undo does away with what could have been redone', () => {
  const history = createHistory();
  const blank = createDoc('a');
  history.push(blank);
  const undone = history.undo(paint(blank, 5))!;
  history.push(undone);
  expect(history.redo(paint(undone, 6))).toBeNull();
});

test('once there are too many changes, the earliest are let go', () => {
  const history = createHistory(3);
  let doc = createDoc('a');
  for (let cell = 0; cell < 5; cell++) {
    history.push(doc);
    doc = paint(doc, cell);
  }
  for (let i = 0; i < 3; i++) doc = history.undo(doc)!;
  expect(history.undo(doc)).toBeNull();
  expect([...doc.cells.slice(0, 5)]).toEqual([9, 9, 1, 1, 1]);
});

test('clearing it forgets both directions', () => {
  const history = createHistory();
  const blank = createDoc('a');
  history.push(blank);
  history.push(paint(blank, 1));
  history.undo(paint(blank, 2));
  history.clear();
  expect(history).toMatchObject({ canUndo: false, canRedo: false });
});

test('any run of changes undone completely gives the original back, and redone completely gives the result', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const pick = (n: number) => Math.floor(random() * n);
    const history = createHistory();
    const original = paint(createDoc('original', { size: SIZES[pick(4)], repeat: REPEATS[pick(3)] }), 9);
    let doc = original;
    for (let i = 0; i < 100; i++) {
      const before = doc;
      const cell = pick(doc.size ** 2);
      const colour = pick(12);
      const change = [
        () => applyOp(before, { op: 'paint', cells: [cell, pick(before.size ** 2)], colour }),
        () => applyOp(before, { op: 'flood', from: cell, colour }),
        () => applyOp(before, { op: 'swap', from: pick(12), to: colour }),
        () => applyOp(before, { op: 'resize', size: SIZES[pick(4)] }),
        () => applyOp(before, { op: 'clear' }),
        () => withRepeat(before, REPEATS[pick(3)]),
      ][pick(6)];
      doc = change();
      if (doc !== before) history.push(before);
    }
    const result = doc;
    while (history.canUndo) doc = history.undo(doc)!;
    expect({ ...doc, rev: original.rev }).toEqual(original);
    while (history.canRedo) doc = history.redo(doc)!;
    expect({ ...doc, rev: result.rev }).toEqual(result);
  }
});
