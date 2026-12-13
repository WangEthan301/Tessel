import { expect, test } from 'vitest';
import { OVAL, createFaceFit, judgeFit } from '../../src/core/head/faceFit';

const [W, H] = [1280, 720];

/** A face `wide` pixels from temple to temple, with its middle `x`, `y` pixels from the middle of the picture. */
function face(wide: number, x = 0, y = 0, turned = 1) {
  const mesh = new Float32Array(478 * 2).fill(0.5);
  const put = (id: number, px: number, py: number) => {
    mesh[id * 2] = 0.5 + px / W;
    mesh[id * 2 + 1] = 0.5 + py / H;
  };
  put(127, x - (wide * turned) / 2, y);
  put(356, x + (wide * turned) / 2, y);
  put(10, x, y - wide * 0.635);
  put(152, x, y + wide * 0.635);
  return mesh;
}

test('a face that fills the oval is in the right place', () => {
  expect(judgeFit(face(OVAL.width * H, OVAL.x * H, OVAL.y * H), W, H)).toBe('good');
});

test('says which way to move, as the person sees it', () => {
  expect(judgeFit(face(110), W, H)).toBe('closer');
  expect(judgeFit(face(400), W, H)).toBe('back');
  // On the right of the camera's picture is too far to their left.
  expect(judgeFit(face(230, 250), W, H)).toBe('right');
  expect(judgeFit(face(230, -250), W, H)).toBe('left');
  expect(judgeFit(face(230, 0, 180), W, H)).toBe('up');
  expect(judgeFit(face(230, 0, -200), W, H)).toBe('down');
  expect(judgeFit(new Float32Array(0), W, H)).toBe('none');
});

test('turning the head is not moving away', () => {
  expect(judgeFit(face(190, 0, 0, 0.8), W, H)).toBe('good');
});

test('does not flicker at the edge of fitting, or for a moment without a face', () => {
  const judge = createFaceFit();
  let t = 0;
  const see = (mesh: Float32Array, ms: number) => {
    let last = judge(t, mesh, W, H);
    for (const end = t + ms; t < end; t += 33) last = judge(t, mesh, W, H);
    return last;
  };
  expect(see(face(240), 200)).toBe('none');
  expect(see(face(240), 400)).toBe('good');
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) seen.add(judge((t += 33), face(164 + 4 * (i % 2)), W, H));
  expect(seen).toEqual(new Set(['good']));
  expect(see(new Float32Array(0), 250)).toBe('good');
  expect(see(new Float32Array(0), 250)).toBe('none');
});
