import { PALETTE } from '../core/palette';
import { coloursUsed } from '../core/tile/tile';
import type { TileDoc } from '../core/types';
import { FONT, INK_SOFT } from './ink';
import { context, type Context, type LayerCache } from './layers';
import { black, fillWeave, relief, threadFor, toUnits, wander } from './light';
import { easeInOut } from './motion';
import { tilesAcross } from './mockups';
import { cellPixels, centredGrid, type PatternSource } from './patternSource';

const FABRIC_ACROSS = 4.5;
const THUMBNAIL_ACROSS = 2.5;
/** Share of the picture's shorter side. */
const SELVEDGE = 0.078;

const gridFor = (width: number, height: number, across: number, doc: TileDoc) =>
  centredGrid(width, height, cellPixels(width, tilesAcross(across, doc), doc.size), doc.size);

export const fabricGrid = (width: number, height: number, doc: TileDoc) => gridFor(width, height, FABRIC_ACROSS, doc);

export function drawFabric(ctx: Context, doc: TileDoc, name: string, source: PatternSource, layers: LayerCache, selvedge: Selvedge) {
  const { width, height } = ctx.canvas;
  const { cell, x, y } = fabricGrid(width, height, doc);
  ctx.fillStyle = source.pattern(doc, cell, x, y);
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(selvedge.strip(doc, name, width, height), 0, 0);
  ctx.drawImage(folds(width, height, layers), 0, 0);
}

/** The design as cloth, for the gallery: no selvedge, and a flatter light, because it is often small. */
export function drawThumbnail(ctx: Context, doc: TileDoc, source: PatternSource, layers: LayerCache) {
  const { width, height } = ctx.canvas;
  const { cell, x, y } = gridFor(width, height, THUMBNAIL_ACROSS, doc);
  ctx.fillStyle = source.pattern(doc, cell, x, y);
  ctx.fillRect(0, 0, width, height);
  const light = layers.get('thumbnail', width, height, (layer) => {
    const view = toUnits(layer, width, height);
    relief(layer, view, hang, 0.45);
    fillWeave(layer, threadFor({ width, height }), 0.16);
  });
  ctx.drawImage(light, 0, 0);
}

/** Cloth hanging from above, in soft folds that wander a little and deepen on the way down. */
const bend = wander(41);
const fall = wander(8);
function hang(x: number, y: number): number {
  const down = y / 1000 + 0.5;
  const across = x / 1000 + 0.06 * bend(y / 620 + 10) + 0.05 * y / 1000;
  const large = 32 * fall(across * 4.2 + 30);
  const small = 6 * fall(across * 9.5 + 90 + bend(y / 400 + 60) * 0.3);
  return (large + small) * (0.75 + 0.45 * down);
}

/** The light on the hanging cloth, and its weave. */
export function folds(width: number, height: number, layers: LayerCache): OffscreenCanvas {
  return layers.get('fabric', width, height, (ctx) => {
    const view = toUnits(ctx, width, height);
    relief(ctx, view, hang, 1.3);
    const x = view.x + view.w * 0.28;
    const y = view.y + view.h * 0.2;
    const fading = ctx.createRadialGradient(x, y, 100, x, y, Math.hypot(view.w, view.h) * 0.85);
    for (let t = 0; t <= 1; t += 0.125) fading.addColorStop(t, black(0.12 * easeInOut(t)));
    ctx.fillStyle = fading;
    ctx.fillRect(view.x, view.y, view.w, view.h);
    fillWeave(ctx, threadFor({ width, height }), 0.18);
  });
}

export interface Selvedge {
  strip(doc: TileDoc, name: string, width: number, height: number): OffscreenCanvas;
}

/**
 * The edge strip of printed cloth: left unprinted, held by a tighter weave, with the name of the design
 * and a dot of each ink so the printer can see that none has run dry.
 */
/** `clear` is how many pixels at the foot of the cloth are hidden behind something. The lettering starts above them. */
export function createSelvedge(clear: () => number = () => 0): Selvedge {
  let canvas: OffscreenCanvas | null = null;
  let drawn = '';
  return {
    strip(doc, name, width, height) {
      const used = coloursUsed(doc);
      const foot = clear();
      const key = `${name} ${used.join()} ${width}x${height} ${foot}`;
      if (canvas && key === drawn) return canvas;
      const unit = Math.min(width, height);
      const strip = Math.round(unit * SELVEDGE);
      if (canvas?.width !== strip || canvas.height !== height) canvas = new OffscreenCanvas(strip, height);
      drawn = key;
      drawStrip(context(canvas), name, used.map((colour) => PALETTE[colour].hex), unit, foot);
      return canvas;
    },
  };
}

function drawStrip(ctx: Context, name: string, colours: readonly string[], unit: number, foot: number) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = '#f5f1e7';
  ctx.fillRect(0, 0, width, height);
  // The last few threads are doubled and packed, so the edge can't fray.
  const cord = Math.max(1, Math.round(unit * 0.0022));
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = black(i === 0 ? 0.3 : 0.13);
    ctx.fillRect(i * 2 * cord, 0, cord, height);
  }
  // Pins hold the cloth flat while it is printed, and leave a row of holes.
  ctx.fillStyle = black(0.34);
  const pitch = unit * 0.021;
  for (let y = pitch / 2; y < height; y += pitch) {
    ctx.beginPath();
    ctx.arc(cord * 13, y, unit * 0.0017, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = black(0.12);
  ctx.fillRect(width - 1, 0, 1, height);

  const size = unit * 0.0285;
  const dot = unit * 0.0125;
  const step = dot * 2.75;
  ctx.save();
  // Reads upwards, as it does on a bolt of cloth.
  ctx.translate(width * 0.6, height - foot);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textBaseline = 'middle';
  const words = ctx.measureText(name).width;
  const length = words + size * 1.3 + colours.length * step;
  const times = Math.max(1, Math.floor((height - foot - unit * 0.1) / (length + unit * 0.22)));
  const gap = (height - foot) / times;
  for (let i = 0; i < times; i++) {
    let x = i * gap + unit * 0.055;
    ctx.fillStyle = INK_SOFT;
    ctx.fillText(name, x, 0);
    x += words + size * 1.3 + dot;
    for (const colour of colours) {
      ctx.beginPath();
      ctx.arc(x, 0, dot, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      // Without this, white and cream wouldn't show on the bare cloth.
      ctx.lineWidth = Math.max(1, unit * 0.0011);
      ctx.strokeStyle = black(0.28);
      ctx.stroke();
      x += step;
    }
  }
  ctx.restore();
}
