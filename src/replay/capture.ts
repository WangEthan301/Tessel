import type { Cell, Ms } from '../core/types';

/**
 * A guided recording: about five minutes of being asked to do particular things, each one marked in the
 * recording. Because it's known what the person was trying to do at every moment, the recording can be
 * scored, and Tessel tuned to the person in front of it. scripts/analyse.mjs does the scoring.
 *
 * Marks are machine-readable: a kind, then its details, separated by spaces.
 */
export interface Prompt {
  /** What the person reads. */
  text: string;
  mark: string;
  ms: Ms;
  /** A cell of a 16 by 16 grid to highlight, if the prompt is about one. */
  cell?: Cell;
}

const cell = (row: number, column: number) => row * 16 + column;
const HOLD = [cell(2, 2), cell(2, 13), cell(13, 13), cell(13, 2), cell(8, 8)];
const OPEN = [cell(5, 5), cell(3, 10), cell(10, 3), cell(12, 12), cell(8, 7), cell(1, 1), cell(14, 8), cell(6, 14), cell(9, 10), cell(4, 2)];
const WORDS = ['mirror both', 'teal', 'coral', 'fill', 'repeat', 'show tote', 'show phone case', 'undo', 'redo', 'pen down', 'pen up', 'grid twelve', 'half drop', 'export', 'swap coral for navy', 'open gallery', 'back', 'eraser', 'pause', 'resume'];
const TALK = [
  'Read this aloud: My hands are flat on the desk, and I am drawing with my head and my mouth.',
  'Read this aloud: Now I will say repeat, and you can watch the tile turn into fabric.',
  'Talk about anything you like for a while, and look around the tile as you do.',
];

export const CAPTURE: readonly Prompt[] = [
  { text: 'Look at the marked cell and hold still', mark: 'ready', ms: 4000, cell: HOLD[4] },
  ...HOLD.map((c): Prompt => ({ text: 'Point at the marked cell and hold still', mark: `hold ${c}`, ms: 4500, cell: c })),
  { text: 'Keep pointing at the marked cell while you lean left, then right, then sit back', mark: `lean ${HOLD[4]}`, ms: 9000, cell: HOLD[4] },
  { text: 'Keep pointing at the marked cell, and open and close your mouth slowly, three times', mark: `couple ${HOLD[4]}`, ms: 9000, cell: HOLD[4] },
  { text: 'The same again, raising your eyebrows three times', mark: `brows ${HOLD[4]}`, ms: 9000, cell: HOLD[4] },
  ...OPEN.map((c): Prompt => ({ text: 'Paint the marked cell: point at it, open your mouth, close it', mark: `paint ${c}`, ms: 4200, cell: c })),
  ...WORDS.map((w): Prompt => ({ text: `Say: ${w}`, mark: `say ${w}`, ms: 3200 })),
  ...TALK.map((text): Prompt => ({ text, mark: 'talk', ms: text.startsWith('Read') ? 8000 : 30_000 })),
  { text: 'Yawn, or pretend to', mark: 'yawn', ms: 5000 },
  { text: 'That’s everything. Thank you', mark: 'done', ms: 1500 },
];
