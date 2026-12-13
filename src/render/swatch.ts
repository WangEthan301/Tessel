import type { TileDoc } from '../core/types';
import type { Context, LayerCache } from './layers';
import { black, castShadow, fillWeave, innerShade, inside, relief, threadFor, toUnits, white } from './light';
import { drawGround } from './mockups/ground';
import { cellPixels, centredGrid, type Grid, type PatternSource } from './patternSource';

const SHARE = 0.46;
const TEETH = 30;

export const swatchGrid = (width: number, height: number, doc: TileDoc) =>
  centredGrid(width, height, cellPixels(Math.min(width, height) * SHARE, 1, doc.size), doc.size);

/** Cut with pinking shears, as cloth samples are. The teeth lie just outside the tile, so none of it is lost. */
function pinked({ x, y, tile }: Grid): Path2D {
  const step = tile / TEETH;
  const depth = step * 0.5;
  const path = new Path2D();
  const corner = (side: number, along: number, out: number): [number, number] => {
    if (side === 0) return [x + along, y - out];
    if (side === 1) return [x + tile + out, y + along];
    if (side === 2) return [x + tile - along, y + tile + out];
    return [x - out, y + tile - along];
  };
  path.moveTo(x, y);
  for (let side = 0; side < 4; side++) {
    for (let tooth = 0; tooth < TEETH; tooth++) {
      path.lineTo(...corner(side, (tooth + 0.5) * step, depth));
      path.lineTo(...corner(side, (tooth + 1) * step, 0));
    }
  }
  path.closePath();
  return path;
}

export function drawDesk(ctx: Context, layers: LayerCache) {
  const { width, height } = ctx.canvas;
  ctx.drawImage(layers.get('desk', width, height, (layer) => drawGround(layer, toUnits(layer, width, height))), 0, 0);
}

export function drawSwatchShadow(ctx: Context, doc: TileDoc, layers: LayerCache) {
  const { width, height } = ctx.canvas;
  const grid = swatchGrid(width, height, doc);
  const shadow = layers.get(`swatch shadow ${grid.tile}`, width, height, (layer) => {
    const shape = pinked(grid);
    const unit = Math.min(width, height) / 1000;
    castShadow(layer, shape, 13 * unit, 17 * unit, 18 * unit, 0.2);
    castShadow(layer, shape, 5 * unit, 6 * unit, 6 * unit, 0.24);
    castShadow(layer, shape, unit, 2 * unit, 1.6 * unit, 0.4);
  });
  ctx.drawImage(shadow, 0, 0);
}

/** One tile as a small square of cloth, without its shadow. */
export function drawSwatch(ctx: Context, doc: TileDoc, source: PatternSource, layers: LayerCache) {
  const { width, height } = ctx.canvas;
  const grid = swatchGrid(width, height, doc);
  const { x, y, tile } = grid;
  const shape = pinked(grid);
  ctx.fillStyle = source.pattern(doc, grid.cell, x, y);
  ctx.fill(shape);
  const light = layers.get(`swatch ${tile}`, width, height, (layer) => {
    const unit = Math.min(width, height) / 1000;
    const edge = { x: x - 20 * unit, y: y - 20 * unit, w: tile + 40 * unit, h: tile + 40 * unit };
    inside(layer, shape, (cut) => {
      // Never quite flat: one corner lifts a little and a wave runs across.
      relief(cut, edge, (px, py) => {
        const u = (px - x) / tile;
        const v = (py - y) / tile;
        return tile * (0.012 * Math.sin((u * 1.1 + v * 0.7) * 5.2 + 0.6) + 0.03 * Math.max(0, u + v - 1.25) ** 2);
      }, 1);
      fillWeave(cut, threadFor({ width, height }), 0.18);
    });
    innerShade(layer, shape, -1.2 * unit, -1.6 * unit, 1.4 * unit, black(0.4));
    innerShade(layer, shape, 1.4 * unit, 1.8 * unit, 1.2 * unit, white(0.5));
  });
  ctx.drawImage(light, 0, 0);
}
