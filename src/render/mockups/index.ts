import type { PreviewMode, Rect, TileDoc } from '../../core/types';
import type { Context, LayerCache } from '../layers';
import { toUnits, unitsOf } from '../light';
import { cellPixels, type PatternSource } from '../patternSource';
import { cushion } from './cushion';
import { phone } from './phone';
import { tote } from './tote';
import { wallpaper } from './wallpaper';

/**
 * A product, drawn flat and square on. Everything is in units: the shorter side of the picture is 1000,
 * with 0, 0 in the middle. `view` is the part of that plane the picture shows.
 *
 * Only the print changes as someone paints, so what lies beneath it and the light and trimmings on top
 * are drawn once for each size.
 */
export interface Mockup {
  id: PreviewMode;
  label: string;
  /** How many tiles of 8 inches fit across the print. */
  across: number;
  /** A scene that fills the picture right to its edges, so there is nothing to keep clear. */
  fills?: boolean;
  /** The shape the pattern fills, and the box it is centred in. */
  print(view: Rect): { path: Path2D; box: Rect };
  under(ctx: Context, view: Rect): void;
  over(ctx: Context, view: Rect): void;
}

export const MOCKUPS: readonly Mockup[] = [tote, phone, cushion, wallpaper];

/** "Bigger print" means fewer tiles in the same space. */
export const tilesAcross = (across: number, doc: TileDoc) => (across * 8) / doc.tileInches;

/** `clear` is how many pixels along the bottom are hidden behind something, so that nothing important goes there. */
export function drawMockup(ctx: Context, mockup: Mockup, doc: TileDoc, source: PatternSource, layers: LayerCache, clear = 0) {
  const { width, height } = ctx.canvas;
  const { under, over } = mockupLayers(mockup, width, height, layers, clear);
  ctx.drawImage(under, 0, 0);

  const { unit, middle, view } = unitsOf(width, height, mockup.fills ? 0 : clear);
  const { path, box } = mockup.print(view);
  // The shape is moved into device pixels rather than scaling the canvas, which keeps the cells whole.
  const shape = new Path2D();
  shape.addPath(path, { a: unit, d: unit, e: middle.x, f: middle.y });
  const cell = cellPixels(box.w * unit, tilesAcross(mockup.across, doc), doc.size);
  const half = (cell * doc.size) / 2;
  ctx.fillStyle = source.pattern(doc, cell, middle.x + (box.x + box.w / 2) * unit - half, middle.y + (box.y + box.h / 2) * unit - half);
  ctx.fill(shape);

  ctx.drawImage(over, 0, 0);
}

export function mockupLayers(mockup: Mockup, width: number, height: number, layers: LayerCache, clear = 0) {
  const kept = mockup.fills ? 0 : clear;
  return {
    under: layers.get(`${mockup.id} under ${kept}`, width, height, (ctx) => mockup.under(ctx, toUnits(ctx, width, height, kept))),
    over: layers.get(`${mockup.id} over ${kept}`, width, height, (ctx) => mockup.over(ctx, toUnits(ctx, width, height, kept))),
  };
}
