import { RGB } from '../core/palette';
import { repeatUnit } from '../core/tile/repeat';
import type { TileDoc } from '../core/types';
import { context } from './layers';

/**
 * The only place cells become pixels. Every picture of a design is filled from here, so the cloth, the
 * products and the exported file can't disagree.
 */
export interface PatternSource {
  /** One repeat unit with each cell `cell` device pixels wide. The upright tile is at its top left. */
  unit(doc: TileDoc, cell: number): OffscreenCanvas;
  /** The same, to fill with, placed so that the corner of an upright tile falls on x, y. */
  pattern(doc: TileDoc, cell: number, x: number, y: number): CanvasPattern;
  /** Starts again from nothing, for when the graphics driver has thrown every picture away. */
  clear(): void;
}

/**
 * Device pixels per cell when `across` tiles should span `width`. A whole number, so that every cell is
 * the same size with crisp edges. Below one pixel there is no such thing, so the cells blend, as they
 * do to the eye.
 */
export function cellPixels(width: number, across: number, size: number): number {
  const ideal = width / (across * size);
  return ideal >= 1 ? Math.round(ideal) : ideal;
}

/** Cells laid out over a picture so that a whole tile sits in the middle. */
export interface Grid {
  cell: number;
  /** The width of a tile, and the top left corner of the middle one, in device pixels. */
  tile: number;
  x: number;
  y: number;
}

export function centredGrid(width: number, height: number, cell: number, size: number): Grid {
  const tile = cell * size;
  return { cell, tile, x: Math.round((width - tile) / 2), y: Math.round((height - tile) / 2) };
}

interface Scaled {
  canvas: OffscreenCanvas;
  pattern: CanvasPattern;
}

const KEPT = 4;

export function createPatternSource(): PatternSource {
  let cells = new OffscreenCanvas(1, 1);
  let cellsCtx = context(cells);
  const scaled = new Map<number, Scaled>();
  let drawn: TileDoc | null = null;

  function use(doc: TileDoc) {
    if (drawn?.cells === doc.cells && drawn.repeat === doc.repeat) return;
    drawn = doc;
    scaled.clear();
    const unit = repeatUnit(doc);
    const image = new ImageData(unit.cols, unit.rows);
    unit.cells.forEach((colour, i) => {
      image.data.set(RGB[colour], i * 4);
      image.data[i * 4 + 3] = 255;
    });
    cells.width = unit.cols;
    cells.height = unit.rows;
    cellsCtx.putImageData(image, 0, 0);
  }

  function at(doc: TileDoc, cell: number): Scaled {
    use(doc);
    const kept = scaled.get(cell);
    if (kept) return kept;
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(cells.width * cell)), Math.max(1, Math.round(cells.height * cell)));
    const ctx = context(canvas);
    ctx.imageSmoothingEnabled = cell < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cells, 0, 0, canvas.width, canvas.height);
    const made = { canvas, pattern: ctx.createPattern(canvas, 'repeat')! };
    scaled.set(cell, made);
    if (scaled.size > KEPT) scaled.delete(scaled.keys().next().value!);
    return made;
  }

  return {
    unit: (doc, cell) => at(doc, cell).canvas,
    pattern(doc, cell, x, y) {
      const { pattern } = at(doc, cell);
      pattern.setTransform({ e: Math.round(x), f: Math.round(y) });
      return pattern;
    },
    clear() {
      cells = new OffscreenCanvas(1, 1);
      cellsCtx = context(cells);
      scaled.clear();
      drawn = null;
    },
  };
}
