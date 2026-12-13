import { PALETTE } from '../core/palette';
import type { TileDoc } from '../core/types';
import type { Context } from './layers';
import { FINE_INK, HEAVY_INK } from './ruling';

/** Where cell i starts. The engine divides the same square the same way. */
export const edge = (i: number, size: number, width: number) => Math.round((i * width) / size);

/**
 * Weavers' point paper: squares, with a heavier line every four so people can count. Each line belongs
 * to the cell on its right or below, and takes its colour from it, so cells can be drawn one at a time.
 * Only those that differ from `before` are.
 */
export function drawPaper(ctx: Context, { cells, size }: TileDoc, ratio: number, before: Uint8Array | null) {
  const same = before?.length === cells.length ? before : null;
  const { width } = ctx.canvas;
  const fine = Math.max(1, Math.round(ratio * 0.75));
  const heavy = fine + Math.round(ratio * 0.5);
  for (let row = 0; row < size; row++) {
    const top = edge(row, size, width);
    const h = edge(row + 1, size, width) - top;
    for (let col = 0; col < size; col++) {
      const colour = cells[row * size + col];
      if (same?.[row * size + col] === colour) continue;
      const left = edge(col, size, width);
      const w = edge(col + 1, size, width) - left;
      const lineAbove = () => {
        if (row === 0) return;
        ctx.fillStyle = (row % 4 === 0 ? HEAVY_INK : FINE_INK)[colour];
        ctx.fillRect(left, top, w, row % 4 === 0 ? heavy : fine);
      };
      const lineBefore = () => {
        if (col === 0) return;
        ctx.fillStyle = (col % 4 === 0 ? HEAVY_INK : FINE_INK)[colour];
        ctx.fillRect(left, top, col % 4 === 0 ? heavy : fine, h);
      };
      ctx.fillStyle = PALETTE[colour].hex;
      ctx.fillRect(left, top, w, h);
      // Where two lines cross, the heavier one goes on last.
      if (row % 4 === 0) {
        lineBefore();
        lineAbove();
      } else {
        lineAbove();
        lineBefore();
      }
    }
  }
}
