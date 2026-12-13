// Draws the app's icons from one small tile: a petalled flower in the palette's own colours.
// node scripts/icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const out = join(dirname(fileURLToPath(import.meta.url)), '../public/icons');

const COLOURS = { n: '#1c2a52', c: '#f0695c', m: '#dfa32a', t: '#147d7e' };
const TILE = [
  'ttnccntt',
  'tnccccnt',
  'nccccccn',
  'cccmmccc',
  'cccmmccc',
  'nccccccn',
  'tnccccnt',
  'ttnccntt',
];
const SIZE = TILE.length;

/** `margin` is in cells, all round, for icons that get cropped to a circle. */
function pixels(px, margin) {
  const across = SIZE + 2 * margin;
  const rows = [];
  for (let y = 0; y < px; y++) {
    const row = Buffer.alloc(1 + px * 3); // each row starts with its filter type: none
    for (let x = 0; x < px; x++) {
      const col = Math.floor((x * across) / px - margin);
      const line = Math.floor((y * across) / px - margin);
      const hex = COLOURS[TILE[line]?.[col] ?? 'n'];
      row.writeUIntBE(parseInt(hex.slice(1), 16), 1 + x * 3, 3);
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
}

function png(px, margin = 0) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(px, 0);
  header.writeUInt32BE(px, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits a channel, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels(px, margin), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  const runs = TILE.flatMap((row, y) =>
    [...row.matchAll(/(.)\1*/g)]
      .filter(([, colour]) => colour !== 'n')
      .map(({ 0: run, 1: colour, index }) => `<path fill="${COLOURS[colour]}" d="M${index} ${y}h${run.length}v1h-${run.length}z"/>`),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" shape-rendering="crispEdges"><path fill="${COLOURS.n}" d="M0 0h${SIZE}v${SIZE}H0z"/>${runs.join('')}</svg>\n`;
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'icon-192.png'), png(192));
writeFileSync(join(out, 'icon-512.png'), png(512));
writeFileSync(join(out, 'icon-maskable-512.png'), png(512, 2));
writeFileSync(join(out, 'icon.svg'), svg());
