import type { Cell, GridSize, Symmetry } from '../types';

/**
 * A cell and its reflections, the original first. Every grid size is even, so no cell sits on a centre
 * line and no reflection ever lands on another.
 */
export function mirrored(cell: Cell, size: GridSize, symmetry: Symmetry): Cell[] {
  const col = cell % size;
  const row = Math.floor(cell / size);
  const cols = symmetry === 'left-right' || symmetry === 'both' ? [col, size - 1 - col] : [col];
  const rows = symmetry === 'top-bottom' || symmetry === 'both' ? [row, size - 1 - row] : [row];
  return rows.flatMap((r) => cols.map((c) => r * size + c));
}
