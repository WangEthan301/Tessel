import { doubleMetaphone } from 'double-metaphone';

const NUMBERS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
];
const DIGITS = new Map([...NUMBERS.map((word, n) => [word, String(n)] as const), ['twentyfour', '24']]);

/** Only where a number is expected. Anywhere else these are ordinary words. */
const SOUNDS_LIKE_NUMBER: Record<string, string> = { to: '2', too: '2', for: '4', ate: '8', won: '1' };

/** The same words always come out the same, however the recogniser chose to write them. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\p{M}'\u2018\u2019]/gu, '')
    .replace(/\u00d7/g, 'x')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => DIGITS.get(word) ?? word)
    .join(' ')
    .replace(/\b(grid|open) (20 )?(to|too|for|ate|won)\b/g, (_, before, twenty = '', word) => `${before} ${twenty}${SOUNDS_LIKE_NUMBER[word]}`)
    .replace(/\b20 4\b/g, '24')
    .replace(/(\d) ?x ?(?=\d)/g, '$1 by '); // "8x8" is how some recognisers write "eight by eight"
}

/** Text ready for comparing. Working out the phonetic codes is the slow part, so phrases keep theirs. */
export interface Sounded {
  readonly text: string;
  readonly codes: readonly string[];
}

/** Expects normalised text. */
export function sounded(text: string): Sounded {
  // Numbers have no phonetic code. They stand for themselves, so "grid 8" doesn't sound like "grid 12".
  const words = text.split(' ').map((word) => (/\d/.test(word) ? [word, word] : doubleMetaphone(word)));
  // Joined without spaces, because recognisers often put the gap in the wrong place: "a razor" for "eraser".
  return { text, codes: [...new Set([0, 1].map((i) => words.map((codes) => codes[i]).join('')))] };
}

export interface Likeness {
  /** From 0 to 1, and 1 only when they are the same words. */
  readonly score: number;
  /** How many letters apart they are. */
  readonly edits: number;
}

export function likeness(a: Sounded, b: Sounded): Likeness {
  if (a.text === b.text) return { score: 1, edits: 0 };
  const apart = edits(a.text, b.text);
  const spelling = closeness(a.text, b.text, apart);
  let score = 0;
  for (const x of a.codes) {
    for (const y of b.codes) {
      // "White" and "wait" share a code, but it is only two sounds long. Short codes prove little.
      const weight = 0.5 * Math.min(1, Math.max(x.length, y.length) / 4);
      score = Math.max(score, spelling * (1 - weight) + closeness(x, y, edits(x, y)) * weight);
    }
  }
  return { score, edits: apart };
}

/** How alike two pieces of text look and sound. */
export function similarity(a: string, b: string): number {
  return likeness(sounded(normalise(a)), sounded(normalise(b))).score;
}

function closeness(a: string, b: string, apart: number): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 0 : 1 - apart / longest;
}

/** Letters to add, drop, change or swap with their neighbour to turn one string into the other. */
function edits(a: string, b: string): number {
  let twoBack: number[] = [];
  let previous: number[] = [];
  let row: number[] = [];
  for (let j = 0; j <= b.length; j++) previous.push(j);
  for (let i = 1; i <= a.length; i++) {
    row[0] = i;
    const letter = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      let fewest = previous[j - 1] + (letter === b.charCodeAt(j - 1) ? 0 : 1);
      if (previous[j] + 1 < fewest) fewest = previous[j] + 1;
      if (row[j - 1] + 1 < fewest) fewest = row[j - 1] + 1;
      const swapped = i > 1 && j > 1 && letter === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1);
      if (swapped && twoBack[j - 2] + 1 < fewest) fewest = twoBack[j - 2] + 1;
      row[j] = fewest;
    }
    [twoBack, previous, row] = [previous, row, twoBack];
  }
  return previous[b.length];
}
