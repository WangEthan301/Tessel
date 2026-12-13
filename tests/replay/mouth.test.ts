import { describe, expect, test } from 'vitest';
import type { EngineView } from '../../src/core/types';
import { createDoc } from '../../src/core/tile/tile';
import { EDITOR } from '../support/layout';
import { Performer } from '../support/performer';
import { at, changed, run } from '../support/run';

const CELL = EDITOR.tile!.w / 16;
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
/** Setup learned nothing about this person's mouth, and the camera is as easily fooled as the real one. */
const FOOLED = { tilt: 2, flinch: 4, angleNoise: 0.2 };

/** How far the pointer strayed from where it was pointing, in cells, at its worst. */
function strays(person: Performer, from: number) {
  let home: { x: number; y: number } | null = null;
  let worst = 0;
  run(person.inputs(), {
    each: (view: EngineView, input) => {
      if (input.k !== 'face' || input.t < from) return;
      home ??= { x: view.pointer.x, y: view.pointer.y };
      worst = Math.max(worst, Math.hypot(view.pointer.x - home.x, view.pointer.y - home.y) / CELL);
    },
  });
  return worst;
}

describe('with the head still, the pointer stays within a cell or so of where it was', () => {
  const pointing = (seed: number) => new Performer({ seed, ...FOOLED }).pointAt(at(8, 7)).wait(900);

  test.each([
    ['opening the mouth to paint', 1.2, (p: Performer) => p.openMouth(900).wait(900)],
    ['opening it again and again', 1.3, (p: Performer) => { for (let i = 0; i < 10; i++) p.openMouth(500).wait(600); return p; }],
    // Left part open it looks like a mouth that rests that way, and is slowly let go.
    ['opening it only a little', 2, (p: Performer) => p.openMouth(1500, { level: 0.15 }).wait(900)],
    ['opening it half way', 2, (p: Performer) => p.openMouth(1500, { level: 0.45 }).wait(900)],
    ['opening it slowly', 1.5, (p: Performer) => p.openMouth(900, { rise: 900, fall: 700 }).wait(900)],
    ['talking', 1.2, (p: Performer) => p.say('and this is the part where I tell you how it all works').wait(900)],
  ])('while %s', (_, most, act) => {
    for (const seed of SEEDS) {
      const person = pointing(seed);
      const from = person.now;
      expect(strays(act(person), from), `seed ${seed}`).toBeLessThan(most);
    }
  });
});

test('and paints the cell it was on, every time', () => {
  for (const seed of SEEDS) {
    const person = new Performer({ seed, ...FOOLED }).pointAt(at(5, 9)).wait(500).openMouth(700).wait(700);
    expect({ seed, painted: changed(createDoc('test'), run(person.inputs()).view.doc) }).toEqual({ seed, painted: [at(5, 9)] });
  }
});

test('someone can still move the pointer while they talk, and it arrives as soon as they stop', () => {
  for (const seed of SEEDS) {
    const person = new Performer({ seed, ...FOOLED }).pointAt(at(8, 2)).wait(500);
    const from = person.now;
    person.say('so now I am going over to the other side');
    const after = person.now;
    person.now = from + 300;
    person.pointAt(at(8, 13), 900).now = after;
    person.wait(800);
    const { view } = run(person.inputs());
    expect(Math.abs((view.pointer.x - EDITOR.tile!.x) / CELL - 13.5)).toBeLessThan(0.9);
  }
});

test('a single bad frame does not move it', () => {
  const inputs = new Performer({ seed: 3, angleNoise: 0.1 }).pointAt(at(8, 7)).wait(4000).inputs();
  const faces = inputs.filter((i) => i.k === 'face' && i.t > 1800);
  faces.forEach((input, i) => {
    if (input.k === 'face' && i % 20 === 10) input.face = { ...input.face, head: [Math.cos(0.06), 0.03, 0.05, 0] };
  });
  let home: number | null = null;
  run(inputs, {
    each: ({ pointer }, input) => {
      if (input.k !== 'face' || input.t < 1800) return;
      home ??= pointer.x;
      expect(Math.abs(pointer.x - home) / CELL).toBeLessThan(0.6);
    },
  });
});
