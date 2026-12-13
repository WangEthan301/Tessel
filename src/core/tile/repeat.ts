import type { Cell, GridSize, RepeatType, TileDoc } from '../types';

/**
 * Which cell of the tile shows at column `u`, row `v` of the endless fabric. Both are whole numbers and
 * may be negative. The tile at 0, 0 is upright.
 *
 * This is the one definition of each repeat. Flood fill, the preview and every exported file follow
 * from it, so what prints is always what was drawn.
 */
export function tileCellAt(u: number, v: number, size: GridSize, repeat: RepeatType): Cell {
  const tileCol = Math.floor(u / size);
  const tileRow = Math.floor(v / size);
  let col = u - tileCol * size;
  let row = v - tileRow * size;
  const oddCol = tileCol % 2 !== 0;
  const oddRow = tileRow % 2 !== 0;
  // Half a tile down and half a tile up come to the same thing, so the direction can't go wrong.
  if (repeat === 'half-drop' && oddCol) row = (row + size / 2) % size;
  if (repeat === 'mirror' && oddCol) col = size - 1 - col;
  if (repeat === 'mirror' && oddRow) row = size - 1 - row;
  return row * size + col;
}

/** A block of colours, row by row, that covers the plane when copies are laid side by side. */
export interface RepeatUnit {
  cols: number;
  rows: number;
  cells: Uint8Array;
}

/** The smallest block that does. Print sites only need to repeat it plainly, whatever the repeat type. */
export function repeatUnit({ size, cells, repeat }: Pick<TileDoc, 'size' | 'cells' | 'repeat'>): RepeatUnit {
  const cols = repeat === 'straight' ? size : 2 * size;
  const rows = repeat === 'mirror' ? 2 * size : size;
  const unit = new Uint8Array(cols * rows);
  for (let v = 0; v < rows; v++) {
    for (let u = 0; u < cols; u++) unit[v * cols + u] = cells[tileCellAt(u, v, size, repeat)];
  }
  return { cols, rows, cells: unit };
}
