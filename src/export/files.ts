import { type ZippableFile, strToU8, zipSync } from 'fflate';
import { repeatUnit } from '../core/tile/repeat';
import { designName } from '../core/tile/tile';
import type { RepeatType, TileDoc } from '../core/types';

/** The size of the exported picture, in pixels and on paper. */
export interface PrintSpec {
  cellPx: number;
  width: number;
  height: number;
  inchesWide: number;
  inchesHigh: number;
  dpi: number;
}

/** 150 dots per inch is what fabric printers work at. */
export function printSpec(doc: TileDoc, dpi = 150): PrintSpec {
  const { cols, rows } = repeatUnit(doc);
  // A part-pixel would make some cells wider than others. Rounding changes the printed size slightly
  // instead, so the inches are worked back from the pixels.
  const cellPx = Math.max(1, Math.round((doc.tileInches * dpi) / doc.size));
  const width = cols * cellPx;
  const height = rows * cellPx;
  return { cellPx, width, height, inchesWide: width / dpi, inchesHigh: height / dpi, dpi };
}

/** The design's name as a file name: "coral-on-cream". */
export function fileStem(doc: TileDoc): string {
  return designName(doc).toLowerCase().replaceAll(' ', '-');
}

const REPEAT_NOTES: Record<RepeatType, readonly string[]> = {
  straight: ['That is how your pattern was made, so it needs nothing else.'],
  'half-drop': [
    'Your pattern is a half-drop, and that is already part of tile.png. Choosing',
    'half-drop on the site as well would shift it a second time.',
  ],
  mirror: [
    'Your pattern is a mirror repeat, and that is already part of tile.png, so there',
    'is no need to choose mirror on the site.',
  ],
};

/** The note that goes in the zip, for someone who has never used a print site. */
export function printNotes(doc: TileDoc, spec: PrintSpec): string {
  const inches = (n: number) => Number(n.toFixed(2));
  const cm = (n: number) => Number((n * 2.54).toFixed(1));
  return [
    designName(doc),
    'A repeat pattern made with Tessel.',
    '',
    '',
    'THE FILES',
    '',
    'tile.png',
    '  Your pattern. This is the one to upload to a print site.',
    'tile.svg',
    '  The same pattern drawn as shapes, so it stays sharp at any size. Use it if a',
    '  print shop or a designer asks for an SVG or a vector file.',
    'design.tessel.json',
    '  The design itself, for Tessel to read. You never need to upload it.',
    'Any other pictures',
    '  Your pattern on products. They are for showing people, not for printing.',
    '',
    '',
    'THE SIZE',
    '',
    `tile.png prints ${inches(spec.inchesWide)} inches wide and ${inches(spec.inchesHigh)} inches high (${cm(spec.inchesWide)} by ${cm(spec.inchesHigh)} cm).`,
    `That is at ${spec.dpi} dots per inch, which the site may call DPI.`,
    'If the site shows a different size, change it to this one.',
    '',
    '',
    'THE REPEAT',
    '',
    'A print site covers the cloth with copies of tile.png, and asks how to arrange',
    'them. Choose the basic repeat: copies side by side in plain rows and columns.',
    ...REPEAT_NOTES[doc.repeat],
    '',
  ].join('\n');
}

export function zipFiles(files: Record<string, Uint8Array | string>): Uint8Array {
  const entries = Object.entries(files).map(([name, data]): [string, ZippableFile] => [
    name,
    // A PNG is compressed already. Doing it again takes time and saves nothing.
    [typeof data === 'string' ? strToU8(data) : data, { level: name.endsWith('.png') ? 0 : 6 }],
  ]);
  return zipSync(Object.fromEntries(entries));
}
