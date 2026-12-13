import { describe, expect, test } from 'vitest';
import { COMMANDS, commandKey, type Mode } from '../../src/core/commands';
import { DEFAULT_TUNING } from '../../src/core/settings';
import { createMatcher, phrasesFor, type MatchResult } from '../../src/core/voice/matcher';
import { normalise } from '../../src/core/voice/text';

const MODES: Mode[] = ['home', 'editor', 'gallery', 'settings', 'calibration', 'dialog', 'paused'];
const matcher = createMatcher(() => DEFAULT_TUNING);

/** The commands that ran, or the kind of result when none did. */
function keys(result: MatchResult | null): string[] | string {
  if (!result) return 'wait';
  return result.kind === 'commands' ? result.commands.map((c) => commandKey(c.id, c.arg)) : result.kind;
}
const said = (text: string | string[], mode: Mode = 'editor') => keys(matcher.match([text].flat(), mode));
const sayingSoFar = (text: string, mode: Mode = 'editor') => keys(matcher.early([text], mode));

const EVERY_PHRASE = MODES.flatMap((mode) =>
  COMMANDS.filter((c) => c.modes.includes(mode)).flatMap((c) => [c.label, ...c.say].map((phrase) => ({ mode, phrase, key: commandKey(c.id, c.arg) }))),
);

describe('single commands', () => {
  test('every label and phrase matches its own command, in every mode it works in', () => {
    for (const { mode, phrase, key } of EVERY_PHRASE) {
      const result = matcher.match([phrase], mode);
      expect(keys(result), `${mode}: ${phrase}`).toEqual([key]);
      expect(result).toMatchObject({ exact: true });
    }
  });

  test('every listed mishearing does too', () => {
    for (const c of COMMANDS) {
      for (const mode of c.modes) for (const text of c.misheard) expect(said(text, mode), `${mode}: ${text}`).toEqual([commandKey(c.id, c.arg)]);
    }
  });

  test.each([
    ['till', 'colour:teal'],
    ['Deal.', 'colour:teal'],
    ['choral', 'colour:coral'],
    ['quarrel', 'colour:coral'],
    ['toad', 'preview:tote'],
    ['show toast', 'preview:tote'],
    ['and do', 'undo'],
    ['undue', 'undo'],
    ['pin down', 'pen:down'],
    ['ten down', 'pen:down'],
    ['great twelve', 'grid:12'],
    ['grade 12', 'grid:12'],
    ['mirror boat', 'mirror:both'],
    ['mirror booth', 'mirror:both'],
  ])('%j is understood as %s', (text, key) => {
    expect(said(text)).toEqual([key]);
  });

  test.each([
    ['lavander', 'colour:lavender'],
    ['charcole', 'colour:charcoal'],
    ['wall papper', 'preview:wallpaper'],
    ['mirror lef right', 'mirror:left-right'],
    ['show cushon', 'preview:cushion'],
  ])('%j is close enough to %s', (text, key) => {
    const result = matcher.match([text], 'editor');
    expect(keys(result)).toEqual([key]);
    expect(result).toMatchObject({ exact: false });
  });

  test('fillers around a command are ignored', () => {
    expect(said('Um, okay, undo please')).toEqual(['undo']);
    expect(said('hey tassel mirror both')).toEqual(['mirror:both']);
    expect(said('undo, Tessel')).toEqual(['undo']);
    for (const text of ['', ' ', 'um', 'Okay.', 'Hey, Tessel', 'please']) expect(said(text), text).toBe('nothing');
    expect(matcher.match([], 'editor')).toEqual({ kind: 'nothing' });
  });

  test('a leading "now" or "so" is dropped only in front of an exact phrase', () => {
    expect(said('now undo')).toEqual(['undo']);
    expect(said('so, um, half drop')).toEqual(['repeat:half-drop']);
    expect(said('and tell')).not.toBeInstanceOf(Array);
    expect(said('now lavander')).not.toBeInstanceOf(Array);
    expect(said('now mirror')).toBe('unclear'); // a letter away from "no mirror"
  });

  test('a real phrase in a later guess beats a mishearing in the first', () => {
    expect(said(['till', 'teal', 'tail'])).toEqual(['colour:teal']);
    expect(said(['deal', 'redo'])).toEqual(['redo']);
    expect(said(['something else', 'deal'])).toEqual(['colour:teal']);
  });

  test('commands only work in their own modes', () => {
    expect(said('yes')).not.toBeInstanceOf(Array);
    expect(said('yes', 'dialog')).toEqual(['yes']);
    expect(said('open two', 'gallery')).toEqual(['open:2']);
    expect(said('open for', 'gallery')).toEqual(['open:4']);
    expect(said('undo', 'paused')).not.toBeInstanceOf(Array);
    expect(said('resume', 'paused')).toEqual(['resume']);
  });
});

describe('swapping two colours', () => {
  test.each([
    'swap coral for navy', 'Swap coral with navy.', 'swap coral to navy', 'swap coral into navy', 'swap coral and navy', 'swap coral navy',
    'change coral to navy', 'replace coral with navy', 'swap choral for navvy', 'swab coral for navy blue', 'okay, swap coral for navy please',
  ])('%j', (text) => {
    const result = matcher.match([text], 'editor');
    expect(result).toEqual({ kind: 'commands', commands: [{ id: 'swap', arg: 'coral>navy', label: 'Swap coral for navy' }], exact: true });
  });

  test('the same colour twice is unclear', () => {
    expect(matcher.match(['swap teal for deal'], 'editor')).toEqual({ kind: 'unclear', nearest: 'Swap' });
  });

  test('with one colour it starts a swap', () => {
    for (const text of ['swap for navy', 'swap to navy', 'swap navy']) expect(said(text), text).toEqual(['swap', 'colour:navy']);
    expect(said('change to navy')).not.toBeInstanceOf(Array);
  });

  test('is only for the editor', () => {
    expect(said('swap coral for navy', 'gallery')).toBe('talk');
  });
});

describe('several commands at once', () => {
  test.each([
    ['mirror both teal', ['mirror:both', 'colour:teal']],
    ['mirror both, teal.', ['mirror:both', 'colour:teal']],
    ['mirror both till', ['mirror:both', 'colour:teal']],
    ['coral fill', ['colour:coral', 'fill']],
    ['undo undo undo', ['undo', 'undo', 'undo']],
    ['repeat mirror both', ['repeat:next', 'mirror:both']],
    ['grid 12 mirror both teal fill', ['grid:12', 'mirror:both', 'colour:teal', 'fill']],
  ])('%j', (text, expected) => {
    expect(said(text)).toEqual(expected);
  });

  test('longer phrases win over shorter ones', () => {
    expect(said('mirror repeat')).toEqual(['repeat:mirror']);
    expect(said('grid eight by eight')).toEqual(['grid:8']);
  });

  test('every word must belong to a command, and there are at most four', () => {
    expect(said('undo and then undo')).toBe('talk');
    expect(said('teal everything')).not.toBeInstanceOf(Array);
    expect(said('undo undo undo undo undo')).toBe('talk');
    expect(said('mirror both teal please coral')).toBe('talk');
  });

  test('at most one of them may be a mishearing', () => {
    expect(said('tell all of')).toBe('talk');
    expect(said('undo tell all of')).toBe('talk');
    expect(said('deal deal')).not.toBeInstanceOf(Array);
  });

  test('one phrase with a slip in it is not taken for two commands', () => {
    expect(said('tote bak')).toBe('unclear');
    expect(said('single tale')).toBe('unclear');
    expect(said('bigger paint')).toEqual(['print:bigger']);
  });

  test('yes and no together is not an answer', () => {
    expect(said('yeah, no', 'dialog')).not.toBeInstanceOf(Array);
    expect(said('no no no', 'dialog')).toEqual(['no', 'no', 'no']);
  });
});

describe('near misses', () => {
  const LETTERS = 'aeioustnrldkp';

  function slips(text: string): string[] {
    const found = new Set<string>();
    for (let i = 0; i < text.length; i++) {
      const [before, after] = [text.slice(0, i), text.slice(i + 1)];
      found.add(before + after);
      if (after) found.add(before + after[0] + text[i] + after.slice(1));
      for (let n = 0; n < 4; n++) found.add(before + LETTERS[(i * 5 + n * 3) % LETTERS.length] + after);
    }
    return [...found].filter((slip) => normalise(slip) !== text);
  }

  const owns = (key: string, text: string) =>
    COMMANDS.some((c) => commandKey(c.id, c.arg) === key && [c.label, ...c.say, ...c.misheard].some((phrase) => normalise(phrase) === normalise(text)));

  function wrongFrom(phrase: string, right: string, mode: Mode): string[] {
    return slips(normalise(phrase)).flatMap((slip) => {
      const result = said(slip, mode);
      if (typeof result === 'string' || result.every((key) => key === right)) return [];
      return result.length === 1 && owns(result[0], slip) ? [] : [`${mode}: "${slip}" for "${phrase}" ran ${result}`];
    });
  }

  test('a one-letter slip never runs the wrong command', () => {
    expect(EVERY_PHRASE.flatMap(({ mode, phrase, key }) => wrongFrom(phrase, key, mode))).toEqual([]);
    expect(wrongFrom('swap coral for navy', 'swap:coral>navy', 'editor')).toEqual([]);
    expect(wrongFrom('change rust to plum', 'swap:rust>plum', 'editor')).toEqual([]);
  }, 120_000);

  test('a different number is a different request', () => {
    for (const text of ['grid 32', 'grid 10', 'grid 11', '10 by 10']) expect(said(text), text).not.toBeInstanceOf(Array);
    expect(said('open nine', 'gallery')).toBe('unclear');
  });

  test('teal and fill are never guessed at', () => {
    for (const text of ['teall', 'theal', 'fille', 'fiill']) expect(said(text), text).toBe('unclear');
  });

  test('a colour Tessel does not have is not mistaken for a command', () => {
    for (const text of ['black', 'red', 'blue', 'green', 'yellow', 'purple', 'pink', 'brown', 'grey', 'orange']) {
      expect(said(text), text).not.toBeInstanceOf(Array);
    }
  });

  test('unclear names the nearest command, and only for something short', () => {
    expect(matcher.match(['repeating'], 'editor')).toEqual({ kind: 'unclear', nearest: 'Repeat' });
    expect(said('mirror left for the demo')).toBe('talk');
  });

  test('how close is close enough can be tuned', () => {
    const strict = createMatcher(() => ({ fuzzyMin: 0.99, fuzzyMargin: 0.1 }));
    expect(keys(strict.match(['lavander'], 'editor'))).toBe('unclear');
    const decisive = createMatcher(() => ({ fuzzyMin: 0.75, fuzzyMargin: 0.9 }));
    expect(keys(decisive.match(['lavander'], 'editor'))).toBe('unclear');
  });
});

describe('ordinary talk', () => {
  const TALK = [
    "So now I'll say repeat and watch the fabric", 'let me pause there for a second', 'great', 'right', 'there we go', 'undo works too', 'back in the editor',
    'yes', 'no', 'okay', 'hello', 'thank you', 'one second', 'yeah', 'nope', 'sure', 'wait', 'what', 'ready', 'and', 'so', 'now', 'well', 'perfect', 'sorry',
    'good morning everyone', 'thanks for having me', 'this is Tessel', 'can everyone see the screen?', 'can you hear me?', 'is that better?',
    'I open my mouth and it paints', 'my head is the cursor', 'the mouth is the brush', 'and everything else is voice',
    "I'm going to mirror this both ways", "let's try teal", "let's go with coral this time", 'I really like the coral', 'teal is my favourite',
    'now I want to fill this area in', 'fill in the background', 'and then I can swap coral for navy', "if I say swap coral for navy it changes everywhere",
    'the grid goes from eight to twenty four', 'a twelve by twelve grid', 'it repeats across the whole fabric', 'that is a half drop repeat', 'and here it is on a tote bag',
    'you can see it on a phone case', 'it looks lovely on the cushion', 'and as wallpaper', 'the wallpaper is my favourite', 'you could print this at home',
    'and the export is ready for print', 'when I export it I get a zip file', 'it saves by itself', 'everything is saved automatically', "that's exported", 'exported', 'saved', 'paused',
    "if I make a mistake I just say undo", 'undo that last one for me', "I can't use my hands", "people who can't use their hands", 'the pen is down at the moment',
    "I'll clear it and start again", "let's start again from the beginning", 'stop me if you have questions', 'we can stop there', 'close to the edge', 'close enough',
    "let's go back to the gallery", 'in the settings you can change this', 'give me a second', 'just a moment', 'hold on', 'here we go', 'look at that', 'watch this',
    'next slide please', 'next question', 'any questions?', 'good question', 'tell me more', 'tell all of them', 'tell us about it', 'feel free to try it', 'all of it', 'all of these',
    'still with me?', 'the whole deal', 'a big deal', 'it is a big deal for them', 'trust me', 'the sky is the limit', 'white on navy looks good', 'what about black',
    'no more than that', 'more or less', 'print this', 'the pattern', 'to the back', 'get back', 'come back', 'look back', 'step one', 'point taken', 'and do it again',
    'leave it', 'have it', 'ready to go', 'under that', 'that was the calibration', 'it found my face again', 'the camera stays on this computer', 'nothing leaves the laptop',
  ];

  test('never runs anything, finished or not', () => {
    expect(TALK.length).toBeGreaterThan(100);
    for (const text of TALK) {
      expect(said(text), text).not.toBeInstanceOf(Array);
      expect(sayingSoFar(text), text).toBe('wait');
    }
  });

  test('a long sentence is talk, even if a shorter guess comes close', () => {
    expect(said(['and I think we repeat it', 'repeatt'])).toBe('talk');
  });
});

describe('before someone has finished speaking', () => {
  test.each(['repeat', 'phone', 'undo', 'undo please', 'teal', 'fill', 'clear', 'grid 12', 'mirror both', 'mirror both teal', 'swap coral for navy', 'swap for navy'])(
    '%j cannot become anything else, so it runs',
    (text) => expect(sayingSoFar(text)).toEqual(said(text)),
  );

  test.each(['', 'um', 'mirror', 'so mirror', 'teal mirror', 'grid', 'swap', 'swap coral', 'swap coral for', 'mirror bo', 'lavander'])('%j waits', (text) => {
    expect(sayingSoFar(text)).toBe('wait');
  });

  test('only the best guess counts', () => {
    expect(keys(matcher.early(['something', 'undo'], 'editor'))).toBe('wait');
  });
});

test('the recogniser is told every phrase once, as it will be compared', () => {
  for (const mode of MODES) {
    const phrases = phrasesFor(mode);
    expect(new Set(phrases).size).toBe(phrases.length);
    expect(phrases).toEqual(phrases.map(normalise));
    expect(new Set(phrases)).toEqual(new Set(EVERY_PHRASE.filter((p) => p.mode === mode).map((p) => normalise(p.phrase))));
  }
});

describe('the recogniser hedging its bets', () => {
  const matcher = createMatcher(() => DEFAULT_TUNING);

  test('a reply such as "great" stays a reply, whatever the other guesses are', () => {
    expect(matcher.match(['great', 'grid'], 'editor').kind).not.toBe('commands');
    expect(matcher.match(['right', 'white'], 'editor').kind).not.toBe('commands');
    expect(matcher.match(['yes'], 'dialog')).toMatchObject({ kind: 'commands' });
  });

  test('words that are only a command when misheard wait until the sentence is finished', () => {
    for (const start of ['tell', 'feel', 'deal', 'all of']) expect(matcher.early([start], 'editor')).toBeNull();
    expect(matcher.match(['till'], 'editor')).toMatchObject({ commands: [{ id: 'colour', arg: 'teal' }] });
  });
});
