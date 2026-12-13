import type { GridSize, HeadRange, Point, Rect } from '../types';
import type { HeadAngles } from './rotationFit';

/**
 * Turns the direction the head points into a place on screen, the same way every time.
 *
 * Facing straight ahead lands in the middle of the tile, because that is where most of the work is and
 * it's the pose a neck can hold longest. From there, the comfortable range in each direction reaches
 * exactly to that edge of the screen. The tile gets more than its share of that range, which makes
 * its cells easier to aim at, and the preview, with its few large buttons, gets less.
 */
export interface PointerMap {
  /** CSS pixels, never outside the screen. */
  toScreen(angles: HeadAngles): Point;
  /** The exact opposite, for any place on screen. */
  toAngles(point: Point): HeadAngles;
  /** How far out the head is turned: 1 at the edge of the comfortable range, more beyond it. */
  reach(angles: HeadAngles): number;
  /** The smallest head movement that crosses one cell, in degrees. */
  degreesPerCell(size: GridSize): number;
}

interface Weights {
  weightTile: number;
  weightPreview: number;
}

export function createPointerMap(
  { width, height, tile }: { width: number; height: number; tile: Rect | null },
  range: HeadRange,
  { weightTile, weightPreview }: Weights,
): PointerMap {
  const box = tile ?? { x: 0, y: 0, w: width, h: height };
  const inside = tile ? weightTile : 1;
  const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };

  const left = createRun([[box.w / 2, inside], [box.x, 1]], range.left);
  const right = createRun([[box.w / 2, inside], [width - box.x - box.w, weightPreview]], range.right);
  const up = createRun([[box.h / 2, inside], [box.y, 1]], range.up);
  const down = createRun([[box.h / 2, inside], [height - box.y - box.h, 1]], range.down);

  return {
    toScreen({ yaw, pitch }) {
      return {
        x: yaw < 0 ? centre.x - left.pixels(-yaw) : centre.x + right.pixels(yaw),
        y: pitch > 0 ? centre.y - up.pixels(pitch) : centre.y + down.pixels(-pitch),
      };
    },
    toAngles({ x, y }) {
      return {
        yaw: x < centre.x ? -left.degrees(centre.x - x) : right.degrees(x - centre.x),
        pitch: y < centre.y ? up.degrees(centre.y - y) : -down.degrees(y - centre.y),
      };
    },
    reach({ yaw, pitch }) {
      return Math.max(yaw < 0 ? -yaw / range.left : yaw / range.right, pitch > 0 ? pitch / range.up : -pitch / range.down);
    },
    degreesPerCell(size) {
      return Math.min(...[left, right].map((r) => (r.perPixel * box.w) / size), ...[up, down].map((r) => (r.perPixel * box.h) / size));
    },
  };
}

/**
 * One direction, from the middle of the tile to an edge of the screen. The range is shared out along it
 * in proportion to length times weight, so a heavier stretch takes more head movement to cross.
 */
function createRun(stretches: readonly (readonly [pixels: number, weight: number])[], range: number) {
  const parts = stretches.filter(([pixels]) => pixels > 0);
  const total = parts.reduce((sum, [pixels, weight]) => sum + pixels * weight, 0);
  const runs = parts.map(([pixels, weight]) => ({ pixels, degrees: (range * pixels * weight) / total }));

  return {
    /** Degrees for each pixel within the tile. */
    perPixel: runs[0].degrees / runs[0].pixels,
    pixels(degrees: number) {
      let covered = 0;
      for (const run of runs) {
        if (degrees <= run.degrees) return covered + (degrees / run.degrees) * run.pixels;
        degrees -= run.degrees;
        covered += run.pixels;
      }
      return covered;
    },
    degrees(pixels: number) {
      let turned = 0;
      for (const run of runs) {
        if (pixels <= run.pixels) return turned + (pixels / run.pixels) * run.degrees;
        pixels -= run.pixels;
        turned += run.degrees;
      }
      return turned;
    },
  };
}
