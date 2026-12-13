import { describe, expect, test } from 'vitest';
import { normalise, similarity } from '../../src/core/voice/text';

describe('normalise', () => {
  test.each([
    ['', ''],
    [' … ', ''],
    ['Mirror both, teal.', 'mirror both teal'],
    ['mirror both,teal', 'mirror both teal'],
    ['Half-drop', 'half drop'],
    ["Let's  GO!", 'lets go'],
    ['Let’s go', 'lets go'],
    ['Crème', 'creme'],
    ['grid twelve', 'grid 12'],
    ['Zero one twenty', '0 1 20'],
    ['Grid twenty four', 'grid 24'],
    ['grid twenty-four', 'grid 24'],
    ['grid twentyfour', 'grid 24'],
    ['grid 20 4', 'grid 24'],
    ['grid twenty for', 'grid 24'],
    ['grid ate', 'grid 8'],
    ['open to', 'open 2'],
    ['open too', 'open 2'],
    ['open for', 'open 4'],
    ['open won', 'open 1'],
    ['swap coral for navy', 'swap coral for navy'],
    ['I ate it too', 'i ate it too'],
    ['eight by eight', '8 by 8'],
    ['8x8', '8 by 8'],
    ['12 × 12', '12 by 12'],
  ])('%j becomes %j', (text, expected) => {
    expect(normalise(text)).toBe(expected);
    expect(normalise(expected)).toBe(expected);
  });
});

describe('similarity', () => {
  const WORDS = ['teal', 'teel', 'repeat', 'repeta', 'undo', 'grid 8', 'grid 12', 'half drop', 'coral', 'choral', 'h', '', 'wallpaper', 'wall paper', 'white', 'wait'];

  test('is symmetric, between 0 and 1, and 1 only for the same words', () => {
    for (const a of WORDS) {
      for (const b of WORDS) {
        const score = similarity(a, b);
        expect(score).toBe(similarity(b, a));
        expect(score).toBeGreaterThanOrEqual(0);
        if (a === b) expect(score).toBe(1);
        else expect(score, `${a} / ${b}`).toBeLessThan(1);
      }
    }
    expect(similarity('Half-Drop!', 'half drop')).toBe(1);
  });

  test('swapping two neighbours is one slip, not two', () => {
    expect(similarity('repeat', 'repaet')).toBeGreaterThan(similarity('repeat', 'reptet'));
  });

  test('sounding alike counts as well as looking alike', () => {
    expect(similarity('coral', 'korel')).toBeGreaterThan(similarity('coral', 'cowan'));
    expect(similarity('eraser', 'a razor')).toBeGreaterThan(similarity('eraser', 'a ration'));
  });

  test('sounding alike is not enough for very short words', () => {
    expect(similarity('white', 'wait')).toBeLessThan(0.75);
    expect(similarity('redo', 'ready')).toBeLessThan(0.75);
  });

  test('different numbers do not sound the same', () => {
    expect(similarity('grid 8', 'grid 12')).toBeLessThan(similarity('grid 8', 'grit 8'));
  });
});
