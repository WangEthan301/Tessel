import { docFromJson } from './serialise';
import type { TileDoc } from '../types';

/**
 * Classic patterns to open and take apart, so the gallery is never empty. They are traditional textile
 * constructions, written out by hand, one letter to a cell.
 */
const CLASSICS = [
  // A four-petalled flower on a half-drop, the repeat most dress fabric uses.
  {
    id: 'classic-flower',
    repeat: 'half-drop',
    colours: ['navy', 'teal', 'coral', 'rust', 'mustard'],
    rows: [
      'aaaaaaaaaaaaaaaa',
      'aaaaaaabbaaaaaaa',
      'aaaacabbbbacaaaa',
      'aaaccccbbccccaaa',
      'aaccccccccccccaa',
      'aaaccddccddccaaa',
      'aabccddeeddccbaa',
      'abbbcceeeeccbbba',
      'abbbcceeeeccbbba',
      'aabccddeeddccbaa',
      'aaaccddccddccaaa',
      'aaccccccccccccaa',
      'aaaccccbbccccaaa',
      'aaaacabbbbacaaaa',
      'aaaaaaabbaaaaaaa',
      'aaaaaaaaaaaaaaaa',
    ],
  },
  // The eight-petalled star of Nordic knitting.
  {
    id: 'classic-star',
    repeat: 'straight',
    colours: ['white', 'coral', 'mustard', 'navy'],
    rows: [
      'bbaaaaaaaaaaaaaaaaaaaabb',
      'baaaaaaaaaaccaaaaaaaaaab',
      'aaaaaaadaaaaaaaadaaaaaaa',
      'aaaaaaaddaaaaaaddaaaaaaa',
      'aaaaaaadddaaaadddaaaaaaa',
      'aaaaaaaddddaaddddaaaaaaa',
      'aaaaaaaddddddddddaaaaaaa',
      'aadddddaddddddddadddddaa',
      'aaadddddaddddddadddddaaa',
      'aaaadddddaddddadddddaaaa',
      'aaaaadddddaddadddddaaaaa',
      'acaaaadddddaadddddaaaaca',
      'acaaaadddddaadddddaaaaca',
      'aaaaadddddaddadddddaaaaa',
      'aaaadddddaddddadddddaaaa',
      'aaadddddaddddddadddddaaa',
      'aadddddaddddddddadddddaa',
      'aaaaaaaddddddddddaaaaaaa',
      'aaaaaaaddddaaddddaaaaaaa',
      'aaaaaaadddaaaadddaaaaaaa',
      'aaaaaaaddaaaaaaddaaaaaaa',
      'aaaaaaadaaaaaaaadaaaaaaa',
      'baaaaaaaaaaccaaaaaaaaaab',
      'bbaaaaaaaaaaaaaaaaaaaabb',
    ],
  },
  // Stepped diamonds, in the manner of ikat.
  {
    id: 'classic-diamonds',
    repeat: 'straight',
    colours: ['teal', 'mustard', 'plum', 'coral', 'cream'],
    rows: [
      'bbccdeaaaaedccbb',
      'bccdeaaaaaaedccb',
      'ccdeaaaeeaaaedcc',
      'cdeaaaeddeaaaedc',
      'deaaaeddddeaaaed',
      'eaaaeddccddeaaae',
      'aaaeddccccddeaaa',
      'aaeddccbbccddeaa',
      'aaeddccbbccddeaa',
      'aaaeddccccddeaaa',
      'eaaaeddccddeaaae',
      'deaaaeddddeaaaed',
      'cdeaaaeddeaaaedc',
      'ccdeaaaeeaaaedcc',
      'bccdeaaaaaaedccb',
      'bbccdeaaaaedccbb',
    ],
  },
  // Overlapping scallops. The half-drop is what makes them interlock.
  {
    id: 'classic-scallop',
    repeat: 'half-drop',
    colours: ['cream', 'navy', 'sky', 'mustard'],
    rows: [
      'abccbbddddbbccba',
      'abccbbddddbbccba',
      'abbcbbbddbbbcbba',
      'abbccbbbbbbccbba',
      'cabbccbbbbccbbac',
      'babbbccccccbbbab',
      'bbabbbbccbbbbabb',
      'ddbaabbbbbbaabdd',
      'ddbbcaaaaaacbbdd',
      'ddbbccbaabccbbdd',
      'bbbccbbaabbccbbb',
      'bbbccbbaabbccbbb',
      'ccccbbaaaabbcccc',
      'cccbbaaaaaabbccc',
      'bbbbaaaaaaaabbbb',
      'bbaaaaaaaaaaaabb',
    ],
  },
  // Houndstooth, exactly as it is woven: a 2/2 twill with four dark threads and four light both ways.
  {
    id: 'classic-houndstooth',
    repeat: 'straight',
    colours: ['cream', 'charcoal'],
    rows: [
      'bbbbaabb',
      'bbbbbaab',
      'bbbbbbaa',
      'bbbbabba',
      'bbaaaaaa',
      'abbaaaaa',
      'aabbaaaa',
      'baabaaaa',
    ],
  },
  // A sprigged ground, like printed lawn.
  {
    id: 'classic-sprig',
    repeat: 'half-drop',
    colours: ['lavender', 'olive', 'plum', 'mustard'],
    rows: [
      'aaaaaaaaaaaa',
      'aabaaaaaabaa',
      'abbaaaaaabba',
      'aaabaccabaaa',
      'aaaaccccaaaa',
      'aaaccddccaaa',
      'aaaccddccaaa',
      'aaaaccccaaaa',
      'aaabaccabaaa',
      'abbaaaaaabba',
      'aabaaaaaabaa',
      'aaaaaaaaaaaa',
    ],
  },
  // Gingham: checks woven from one coloured yarn and white.
  {
    id: 'classic-gingham',
    repeat: 'straight',
    colours: ['white', 'teal'],
    rows: [
      'bbbbabab',
      'bbbbbaba',
      'bbbbabab',
      'bbbbbaba',
      'ababaaaa',
      'babaaaaa',
      'ababaaaa',
      'babaaaaa',
    ],
  },
];

function write({ id, repeat, colours, rows }: (typeof CLASSICS)[number], symmetry = 'off'): TileDoc {
  // The ground is always the first colour listed.
  const doc = docFromJson({ tessel: 1, id, size: rows.length, colours, rows, ground: colours[0], symmetry, repeat, tileInches: 8 });
  if (!doc) throw new Error(`The ${id} pattern is written wrongly`);
  return doc;
}

export const STARTERS: readonly TileDoc[] = CLASSICS.map((classic) => write(classic));

/**
 * The flower from the demo, still without its leaves at the sides: teal along the eighth row, from the
 * fourth column outwards, finishes it. For rehearsing the end of the demo without drawing all of it.
 */
export const ALMOST: TileDoc = write(
  {
    id: 'almost',
    repeat: 'straight',
    colours: ['cream', 'coral', 'mustard', 'teal'],
    rows: [
      'aaaaaaaaaaaaaaaa',
      'aaaaaaaddaaaaaaa',
      'aaaaaaddddaaaaaa',
      'aaabbbbddbbbbaaa',
      'aabbbbbbbbbbbbaa',
      'aabbbbbbbbbbbbaa',
      'aaabbbbccbbbbaaa',
      'aaabbbccccbbbaaa',
      'aaabbbccccbbbaaa',
      'aaabbbbccbbbbaaa',
      'aabbbbbbbbbbbbaa',
      'aabbbbbbbbbbbbaa',
      'aaabbbbddbbbbaaa',
      'aaaaaaddddaaaaaa',
      'aaaaaaaddaaaaaaa',
      'aaaaaaaaaaaaaaaa',
    ],
  },
  'both',
);
