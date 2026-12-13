import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { withPrintSize } from '../../src/export/png';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const WIDTH = 5;
const HEIGHT = 3;
const STRIDE = WIDTH * 4;

/** Five by three pixels, every one a different colour. */
const PIXELS = Buffer.from(Array.from({ length: WIDTH * HEIGHT }, (_, i) => [i * 16, 255 - i, i * 7, 255]).flat());

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A whole PNG, with its picture split over two chunks as browsers do, and `extra` before them. */
function makePng(...extra: Buffer[]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 6], 8); // eight bits each of red, green, blue and alpha
  const rows = Array.from({ length: HEIGHT }, (_, y) => [0, ...PIXELS.subarray(y * STRIDE, (y + 1) * STRIDE)]);
  const picture = deflateSync(Buffer.from(rows.flat()));
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('sRGB', Buffer.from([0])),
    ...extra,
    chunk('IDAT', picture.subarray(0, 20)),
    chunk('IDAT', picture.subarray(20)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Reads a PNG back without any of the code under test, checking every checksum on the way. */
function decode(bytes: Uint8Array) {
  const png = Buffer.from(bytes);
  expect(png.subarray(0, 8)).toEqual(SIGNATURE);
  const chunks: { type: string; data: Buffer }[] = [];
  for (let at = 8; at < png.length; ) {
    const end = at + 8 + png.readUInt32BE(at);
    expect(png.readUInt32BE(end)).toBe(crc32(png.subarray(at + 4, end)));
    chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, end) });
    at = end + 4;
  }
  const picture = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const printSize = chunks.find((c) => c.type === 'pHYs')?.data;
  return {
    types: chunks.map((c) => c.type),
    pixels: Buffer.from(picture.filter((_, i) => i % (STRIDE + 1) !== 0)), // each row starts with a filter byte
    printSize: printSize && [printSize.readUInt32BE(0), printSize.readUInt32BE(4), printSize[8]],
  };
}

test('the print size goes straight after the header, and everything else survives', () => {
  const before = decode(makePng());
  const after = decode(withPrintSize(makePng(), 150));
  expect(before.types).toEqual(['IHDR', 'sRGB', 'IDAT', 'IDAT', 'IEND']);
  expect(after.types).toEqual(['IHDR', 'pHYs', 'sRGB', 'IDAT', 'IDAT', 'IEND']);
  expect(before.pixels).toEqual(PIXELS);
  expect(after.pixels).toEqual(PIXELS);
});

test.each([[72, 2835], [150, 5906], [300, 11811]])('%i dots per inch is %i pixels per metre, both ways', (dpi, perMetre) => {
  expect(decode(withPrintSize(makePng(), dpi)).printSize).toEqual([perMetre, perMetre, 1]);
});

test('a print size that is already there is replaced', () => {
  const at72 = chunk('pHYs', Buffer.from([0, 0, 11, 19, 0, 0, 11, 19, 1]));
  const tagged = withPrintSize(makePng(at72), 150);
  expect(decode(tagged).types).toEqual(['IHDR', 'pHYs', 'sRGB', 'IDAT', 'IDAT', 'IEND']);
  expect(decode(tagged).printSize).toEqual([5906, 5906, 1]);
  expect(withPrintSize(tagged, 150)).toEqual(tagged);
});

test('a PNG that is part of a larger buffer works, and the original is left as it was', () => {
  const png = makePng();
  const larger = new Uint8Array(png.length + 10);
  larger.set(png, 7);
  expect(withPrintSize(larger.subarray(7, 7 + png.length), 150)).toEqual(withPrintSize(png, 150));
  expect(png).toEqual(makePng());
});

test('anything that is not a whole PNG is refused', () => {
  const png = makePng();
  expect(() => withPrintSize(new Uint8Array(), 150)).toThrow('Not a PNG');
  expect(() => withPrintSize(Buffer.from('GIF89a, not a PNG'), 150)).toThrow('Not a PNG');
  for (let length = 8; length < png.length; length++) expect(() => withPrintSize(png.subarray(0, length), 150)).toThrow('cut short');
});
