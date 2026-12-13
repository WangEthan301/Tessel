const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const METRES_PER_INCH = 0.0254;

/**
 * A copy of a PNG that says how large it prints. Canvas PNGs don't, which leaves every program that
 * opens one to guess, and they guess differently. Throws if the file isn't a complete PNG.
 */
export function withPrintSize(png: Uint8Array, dpi: number): Uint8Array {
  const [header, ...rest] = chunksOf(png);
  if (!header || typeOf(header) !== 'IHDR') throw new Error('Not a PNG');
  const parts = [
    Uint8Array.from(SIGNATURE),
    header,
    printSizeChunk(dpi),
    ...rest.filter((chunk) => typeOf(chunk) !== 'pHYs'),
  ];
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * A PNG is a signature, then chunks: data length in 4 bytes, type in 4 letters, the data, and a
 * checksum in 4 bytes. These are the whole chunks, up to the one that marks the end.
 */
function chunksOf(png: Uint8Array): Uint8Array[] {
  if (!SIGNATURE.every((byte, i) => png[i] === byte)) throw new Error('Not a PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Uint8Array[] = [];
  let at = SIGNATURE.length;
  do {
    const end = at + 12 <= png.length ? at + 12 + view.getUint32(at) : Infinity;
    if (end > png.length) throw new Error('This PNG is cut short');
    chunks.push(png.subarray(at, end));
    at = end;
  } while (typeOf(chunks[chunks.length - 1]) !== 'IEND');
  return chunks;
}

function typeOf(chunk: Uint8Array): string {
  return String.fromCharCode(...chunk.subarray(4, 8));
}

function printSizeChunk(dpi: number): Uint8Array {
  const pixelsPerMetre = Math.round(dpi / METRES_PER_INCH);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([...'pHYs'].map((letter) => letter.charCodeAt(0)), 4);
  view.setUint32(8, pixelsPerMetre); // across
  view.setUint32(12, pixelsPerMetre); // down
  view.setUint8(16, 1); // the unit is the metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  return chunk;
}

/** The checksum PNG uses, over a chunk's type and data. Only ever 13 bytes here, so no lookup table. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
