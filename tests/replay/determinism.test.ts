import { expect, test } from 'vitest';
import { Performer } from '../support/performer';
import { at, run } from '../support/run';

test('the same inputs give the same session, down to the last pixel', () => {
  const session = () => {
    const path: string[] = [];
    const person = new Performer({ seed: 77 }).does('mirror', 'both').paintThrough([at(3, 3), at(6, 6)]).say('teal').wait(900).paintThrough([at(2, 7), at(7, 2)]).pointAt('preview:tote').wait(1400);
    const { view } = run(person.inputs(), { each: (v) => path.push(`${v.pointer.x.toFixed(6)},${v.pointer.y.toFixed(6)},${v.pointer.status},${v.doc.rev}`) });
    return { path, cells: [...view.doc.cells], ui: { ...view.ui, settings: null } };
  };
  expect(session()).toEqual(session());
});
