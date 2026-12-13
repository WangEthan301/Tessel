import type { Cell, GridSize } from '../types';

/**
 * The cells a stroke crosses between two frames, so a quick turn of the head doesn't leave gaps.
 * Bresenham's line. Leaves out `from`, which is already painted, and includes `to`.
 */
export function cellsBetween(from: Cell, to: Cell, size: GridSize): Cell[] {
  let x = from % size;
  let y = Math.floor(from / size);
  const endX = to % size;
  const endY = Math.floor(to / size);
  const dx = Math.abs(endX - x);
  const dy = Math.abs(endY - y);
  const stepX = Math.sign(endX - x);
  const stepY = Math.sign(endY - y);

  const cells: Cell[] = [];
  let error = dx - dy;
  while (x !== endX || y !== endY) {
    const doubled = 2 * error;
    if (doubled > -dy) {
      error -= dy;
      x += stepX;
    }
    if (doubled < dx) {
      error += dx;
      y += stepY;
    }
    cells.push(y * size + x);
  }
  return cells;
}
