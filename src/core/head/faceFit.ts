import type { Ms } from '../types';

/**
 * Whether someone is sitting in a good place for the camera. A face that fills more of the picture is
 * measured more steadily: at a tenth of its height across, the pointer shakes about three times as much as
 * at a fifth. Too close, and turning takes it out of the picture.
 */
export type FaceFit = 'none' | 'good' | 'closer' | 'back' | 'left' | 'right' | 'up' | 'down';

/** Where the face should be, as shown over the picture. Everything is a share of the picture's height, from its middle. */
export const OVAL = { x: 0, y: -0.03, width: 0.34, height: 0.45 };

/** From temple to temple. About 90 cm away from a typical laptop, and about 45 cm. */
const WIDTH = { least: 0.23, most: 0.46 };
const OFF_CENTRE = { x: 0.24, y: 0.17 };
/** Having fitted, it takes a little more than that to stop fitting. */
const FORGIVING = 1.12;
/** A change has to last this long to count, or the words would flicker. */
const LASTS_MS = 350;

const [LEFT, RIGHT, TOP, CHIN] = [127, 356, 10, 152];

/** `mesh` is x, y pairs from 0 to 1 across the picture as the camera sees it. Directions are the person's own. */
export function judgeFit(mesh: ArrayLike<number>, width: number, height: number, before: FaceFit = 'none'): FaceFit {
  if (mesh.length <= CHIN * 2 || height === 0) return 'none';
  const x = (id: number) => ((mesh[id * 2] - 0.5) * width) / height;
  const y = (id: number) => mesh[id * 2 + 1] - 0.5;
  const ease = before === 'good' ? FORGIVING : 1;
  const across = Math.hypot(x(LEFT) - x(RIGHT), y(LEFT) - y(RIGHT));
  // A head turned aside looks narrower, but is just as tall.
  const size = Math.max(across, Math.hypot(x(TOP) - x(CHIN), y(TOP) - y(CHIN)) / 1.27);
  if (size * ease < WIDTH.least) return 'closer';
  if (size > WIDTH.most * ease) return 'back';
  const off = { x: (x(LEFT) + x(RIGHT)) / 2 - OVAL.x, y: (y(TOP) + y(CHIN)) / 2 - OVAL.y };
  // The camera faces them, so the right of its picture is their left.
  if (Math.abs(off.x) > OFF_CENTRE.x * ease) return off.x > 0 ? 'right' : 'left';
  if (Math.abs(off.y) > OFF_CENTRE.y * ease) return off.y > 0 ? 'up' : 'down';
  return 'good';
}

export function createFaceFit() {
  let shown: FaceFit = 'none';
  let next: FaceFit = 'none';
  let since: Ms = 0;
  return (t: Ms, mesh: ArrayLike<number>, width: number, height: number): FaceFit => {
    const now = judgeFit(mesh, width, height, shown);
    if (now !== next) {
      next = now;
      since = t;
    }
    if (next !== shown && t - since >= LASTS_MS) shown = next;
    return shown;
  };
}
