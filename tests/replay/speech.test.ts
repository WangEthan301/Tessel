import { describe, expect, test } from 'vitest';
import { COMMANDS } from '../../src/core/commands';
import { createDoc } from '../../src/core/tile/tile';
import type { EngineInput } from '../../src/core/types';
import { Performer, mulberry32 } from '../support/performer';
import { NARRATION, at, changed, run } from '../support/run';

const blank = createDoc('test');
const SPOKEN = COMMANDS.filter((c) => c.modes.includes('editor')).flatMap((c) => [c.label, ...c.say]);

describe('speaking never paints', () => {
  // With commands switched off, the only thing that could change the tile is the mouth.
  test.each([
    ['ordinary speech', {}],
    ['a jaw that moves well ahead of the voice', { lead: 200 }],
    ['a wide mouth', { jaw: 0.95 }],
    ['a breath before speaking', { breath: 300 }],
    ['slow, drawn-out words', { pace: 0.5, jaw: 0.8 }],
  ])('every command, with %s', (_, how) => {
    for (const seed of [1, 2, 3]) {
      const random = mulberry32(seed * 97);
      const person = new Performer({ seed });
      for (const phrase of SPOKEN) {
        person.pointAt(at(2 + Math.floor(random() * 12), 2 + Math.floor(random() * 12))).wait(300).say(phrase, how).wait(700);
      }
      const { view } = run(person.inputs(), { settings: { voice: 'off' } });
      expect(changed(blank, view.doc)).toEqual([]);
    }
  });

  test('a minute and more of talking to an audience, with the cursor over the tile, paints nothing and runs nothing', () => {
    for (const seed of [11, 12, 13]) {
      const random = mulberry32(seed);
      const person = new Performer({ seed });
      for (const line of NARRATION) {
        person.pointAt(at(Math.floor(random() * 16), Math.floor(random() * 16))).say(line, { breath: random() < 0.4 ? 180 : 0 }).wait(400 + 900 * random());
      }
      const { view, effects } = run(person.inputs());
      expect(changed(blank, view.doc)).toEqual([]);
      expect(view.ui).toMatchObject({ screen: 'editor', preview: 'tile', tool: 'paint', paused: false, confirm: null, symmetry: 'off' });
      expect(effects.filter((e) => e.e === 'save' || e.e === 'export')).toEqual([]);
    }
  });

  test('someone else talking does not interrupt a line being painted', () => {
    const line = [at(4, 3), at(4, 8)];
    const person = new Performer({ seed: 5 });
    person.pointAt(line[0]).wait(400);
    const from = person.now;
    person.wait(900).background(1500);
    person.now = from;
    person.openMouth(2600).now = from + 900;
    person.pointAt(line[1], 1400).wait(1500);
    const { view } = run(person.inputs());
    expect(changed(blank, view.doc)).toEqual([at(4, 3), at(4, 4), at(4, 5), at(4, 6), at(4, 7), at(4, 8)]);
  });
});

describe('commands by voice', () => {
  test('run soon after the words are finished, without waiting for the final result', () => {
    const person = new Performer({ seed: 3, finalDelay: 1500 });
    person.pointAt(at(8, 8)).say('mirror both');
    const spoken = person.now;
    let heard = Infinity;
    run(person.inputs(), { each: (view, input) => view.doc.symmetry === 'both' && (heard = Math.min(heard, input.t)) });
    expect(heard - spoken).toBeLessThan(500);
  });

  test('act where the person was pointing when they began to speak', () => {
    const person = new Performer({ seed: 4 });
    person.does('mirror', 'off').pointAt(at(3, 3)).wait(500);
    // A closed box around 3,3 so the fill stays put.
    const doc = createDoc('box');
    const cells = new Uint8Array(doc.cells);
    for (let i = 2; i <= 4; i++) for (const c of [at(2, i), at(4, i), at(i, 2), at(i, 4)]) cells[c] = 9;
    person.say('coral').wait(900).say('fill');
    person.pointAt(at(12, 12), 200).wait(1500); // already looking elsewhere before it has been recognised
    const before = { ...doc, cells };
    const { view } = run(person.inputs(), { doc: before });
    expect(changed(before, view.doc)).toEqual([at(3, 3)]);
  });

  test('two commands in one breath both run, even if the first is acted on early', () => {
    const person = new Performer({ seed: 6 });
    person.pointAt(at(8, 8)).say('mirror both teal').wait(1500);
    const together = run(person.inputs()).view;
    expect(together.doc.symmetry).toBe('both');
    expect(together.ui.colour).toBe(8);

    // One utterance as far as the recogniser is concerned, but with a gap long enough to act on.
    const halting = new Performer({ seed: 7 }).pointAt(at(8, 8)).wait(400).inputs();
    const say = (t: number, text: string, final = false) => ({ k: 'speech' as const, t, transcript: { utterance: 1, texts: [text], final } });
    const inputs = [...halting, say(1500, 'navy'), say(2400, 'navy grid 12'), say(3200, 'navy grid 12', true)].sort((a, b) => a.t - b.t);
    const apart = run(inputs).view;
    expect(apart.ui.colour).toBe(9);
    expect(apart.ui.size).toBe(12);
  });

  test('a phrase that is acted on before its last word is not mistaken for something new', () => {
    const quiet = new Performer({ seed: 7 }).pointAt(at(8, 8)).wait(400).inputs();
    const say = (t: number, text: string, final = false) => ({ k: 'speech' as const, t, transcript: { utterance: 1, texts: [text], final } });
    const play = (...said: ReturnType<typeof say>[]) => run([...quiet, ...said].sort((a, b) => a.t - b.t)).view.ui;

    const phone = play(say(1400, 'show phone'), say(2000, 'show phone case'), say(2400, 'Show phone case.', true));
    expect(phone.preview).toBe('phone');
    expect(phone.caption).toMatchObject({ kind: 'command', heard: 'show phone case', label: 'Phone case' });

    // The second part is new, and the first is not done twice.
    const both = play(say(1400, 'grid'), say(1500, 'grid 12'), say(2100, 'grid 12 undo'), say(2600, 'grid 12 undo', true));
    expect(both).toMatchObject({ size: 16, canRedo: true });

    // "Open gallery" changes the screen, where it means nothing. "Back" still does.
    const there = play(say(1400, 'open gallery'), say(2200, 'open gallery back'), say(2700, 'open gallery back', true));
    expect(there.screen).toBe('editor');
  });

  test('clearing asks first, and only yes goes through with it', () => {
    const start = () => new Performer({ seed: 8 }).paintThrough([at(5, 5)]);
    const no = run(start().say('clear').wait(1200).say('no').wait(1200).inputs()).view;
    expect(changed(blank, no.doc)).toEqual([at(5, 5)]);
    expect(no.ui.confirm).toBeNull();
    const yes = run(start().say('clear').wait(1200).say('yes').wait(1200).inputs()).view;
    expect(changed(blank, yes.doc)).toEqual([]);
    expect(yes.ui.canUndo).toBe(true);
  });

  test('nothing but resume is heard while paused', () => {
    const person = new Performer({ seed: 9 }).say('pause').wait(1200).say('teal').wait(1200).say('clear').wait(1200);
    const paused = run(person.inputs()).view;
    expect(paused.ui).toMatchObject({ paused: true, colour: 3, confirm: null });
    expect(run(person.say('resume').wait(1200).inputs()).view.ui.paused).toBe(false);
  });
});

describe('a word that was recognised is always acted on', () => {
  const noisy = () => new Performer({ seed: 3 }).pointAt(at(8, 8)).background(6000).wait(5000).inputs();
  const say = (t: number, utterance: number, text: string, final = false): EngineInput => ({ k: 'speech', t, transcript: { utterance, texts: [text], final } });
  const colourAfter = (...said: EngineInput[]) => run([...noisy(), ...said].sort((a, b) => a.t - b.t)).view.ui.colour;

  test('in a room that never goes quiet', () => expect(colourAfter(say(2500, 1, 'charcoal'))).toBe(11));
  test('when the recogniser finishes with nothing', () => expect(colourAfter(say(2500, 1, 'charcoal'), say(2900, 1, '', true))).toBe(11));
  test('when something else is heard straight afterwards', () => expect(colourAfter(say(2500, 1, 'charcoal'), say(2800, 2, 'and'), say(3300, 2, 'and then', true))).toBe(11));
});
