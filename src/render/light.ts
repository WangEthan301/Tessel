import type { Rect } from '../core/types';
import { context, makeLayer, type Context } from './layers';
import { mix } from './motion';

/**
 * Light and shadow, kept apart from colour. Everything here is black or white at some opacity, so one
 * layer laid over the pattern both darkens it and lifts it, and works on navy as well as on white.
 *
 * Scenes are drawn in units: the shorter side of the picture is 1000, with 0, 0 in the middle. Blurs
 * are in units too, which canvas doesn't do by itself.
 */

export const black = (alpha: number) => `rgba(22,26,30,${alpha})`;
export const white = (alpha: number) => `rgba(255,255,255,${alpha})`;

/**
 * Switches to units, and says which part of the scene shows. `clear` is how much of the bottom is hidden
 * behind something else, in pixels: the middle of the scene is the middle of what's left.
 */
export function toUnits(ctx: Context, width: number, height: number, clear = 0): Rect {
  const { unit, middle, view } = unitsOf(width, height, clear);
  ctx.setTransform(unit, 0, 0, unit, middle.x, middle.y);
  return view;
}

export function unitsOf(width: number, height: number, clear: number) {
  const open = height - clear;
  const unit = Math.min(width, open) / 1000;
  return {
    unit,
    middle: { x: width / 2, y: open / 2 },
    view: { x: -width / 2 / unit, y: -open / 2 / unit, w: width / unit, h: height / unit },
  };
}

/**
 * A flat surface is shaded this much, so that what faces the light has somewhere brighter to go. On
 * white cloth nothing else could show the folds.
 */
const RESTING = 0.05;

/** Where the light comes from: above, to the left, and well in front. A unit vector. */
const LIGHT = { x: -0.43, y: -0.45, z: 0.783 };

/**
 * Lights a surface from its height. Folds, puckers and plumpness are all described as a height in units
 * at each point, so they share one light and look like one material.
 */
export function relief(ctx: Context, box: Rect, height: (x: number, y: number) => number, strength: number) {
  const step = Math.max(box.w, box.h) / 320;
  const cols = Math.ceil(box.w / step);
  const rows = Math.ceil(box.h / step);
  const heights = new Float32Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) heights[r * (cols + 1) + c] = height(box.x + c * step, box.y + r * step);
  }
  const image = new ImageData(cols, rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const at = r * (cols + 1) + c;
      const dx = (heights[at + 1] - heights[at]) / step;
      const dy = (heights[at + cols + 1] - heights[at]) / step;
      const lit = (LIGHT.z - dx * LIGHT.x - dy * LIGHT.y) / Math.hypot(dx, dy, 1) - LIGHT.z - RESTING;
      const alpha = Math.min(0.75, Math.abs(lit) * strength * (lit > 0 ? 1.25 : 1.15));
      put(image, r * cols + c, lit, alpha);
    }
  }
  const small = makeLayer(cols, rows, (layer) => layer.putImageData(image, 0, 0));
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, box.x, box.y, cols * step, rows * step);
  ctx.restore();
}

/** One pixel of light where `value` is above zero, or of shade where it is below. */
function put({ data }: ImageData, at: number, value: number, alpha: number) {
  const tone = value > 0 ? 255 : 24;
  data[at * 4] = tone;
  data[at * 4 + 1] = tone;
  data[at * 4 + 2] = tone;
  data[at * 4 + 3] = alpha * 255;
}

/** Runs `draw` with everything in it softened. */
export function soft(ctx: Context, blur: number, draw: () => void) {
  ctx.save();
  ctx.filter = `blur(${blur * ctx.getTransform().a}px)`;
  draw();
  ctx.restore();
}

const mask = { canvas: null as OffscreenCanvas | null };

/**
 * Draws on `ctx`, but only inside the shape. Canvas has clip() for this, but a blurred fill comes out of
 * it with jagged edges, so the drawing is made apart and then cut out.
 */
export function inside(ctx: Context, path: Path2D, draw: (cut: Context) => void) {
  const { width, height } = ctx.canvas;
  if (mask.canvas?.width !== width || mask.canvas.height !== height) mask.canvas = new OffscreenCanvas(width, height);
  const cut = context(mask.canvas);
  cut.clearRect(0, 0, width, height);
  cut.save();
  cut.setTransform(ctx.getTransform());
  cut.save();
  draw(cut);
  cut.restore();
  cut.globalCompositeOperation = 'destination-in';
  cut.fill(path);
  cut.restore();
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(mask.canvas, 0, 0);
  ctx.restore();
}

/** The shadow a shape throws on what lies behind it. */
export function castShadow(ctx: Context, path: Path2D, x: number, y: number, blur: number, alpha: number) {
  soft(ctx, blur, () => {
    ctx.translate(x, y);
    ctx.fillStyle = black(alpha);
    ctx.fill(path);
  });
}

/** Shade creeping in from the edges of a shape, as if it curved away there. */
export function innerShade(ctx: Context, path: Path2D, x: number, y: number, blur: number, colour: string) {
  const outside = new Path2D();
  outside.rect(-2000, -2000, 4000, 4000);
  outside.addPath(path);
  inside(ctx, path, (cut) =>
    soft(cut, blur, () => {
      cut.translate(x, y);
      cut.fillStyle = colour;
      cut.fill(outside, 'evenodd');
    }),
  );
}

export function roundRect(x: number, y: number, w: number, h: number, r: number): Path2D {
  const path = new Path2D();
  path.roundRect(x, y, w, h, r);
  return path;
}

/** Random, but the same every time, so a redraw never makes the scenery jump. */
export function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth wandering between -1 and 1. */
export function wander(seed: number): (at: number) => number {
  const next = random(seed);
  const values = Float32Array.from({ length: 256 }, () => next() * 2 - 1);
  return (at) => {
    const i = Math.floor(at);
    const f = at - i;
    const a = values[i & 255];
    const b = values[(i + 1) & 255];
    return a + (b - a) * f * f * (3 - 2 * f);
  };
}

const weaves = new Map<number, CanvasPattern>();

/** For when the graphics driver has thrown away the pictures kept here. */
export function forgetLight() {
  mask.canvas = null;
  weaves.clear();
}

/** Device pixels before the weave repeats. Any sooner and the eye finds the repeat. */
const WEAVE = 480;
const STRETCHES = 12;

/**
 * A plain weave. What makes cloth look like cloth is less the over and under than that no thread is
 * even: each is a little thicker or thinner than the next, and changes along its length. `thread` is in
 * device pixels, because it has to stay only just visible at any size.
 */
function weave(ctx: Context, thread: number): CanvasPattern {
  const kept = weaves.get(thread);
  if (kept) return kept;
  const threads = Math.round(WEAVE / thread / 2) * 2;
  const side = threads * thread;
  const next = random(7);
  const yarn = () => {
    const values = Float32Array.from({ length: threads * STRETCHES }, () => next() - 0.5);
    return (line: number, along: number) => {
      const at = (along / side) * STRETCHES;
      const i = Math.floor(at);
      // Comes back round to where it began, so the edges of the tile don't show.
      return mix(values[line * STRETCHES + i], values[line * STRETCHES + ((i + 1) % STRETCHES)], at - i);
    };
  };
  const warp = yarn();
  const weft = yarn();
  const image = new ImageData(side, side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const column = Math.floor(x / thread);
      const row = Math.floor(y / thread);
      const warpOnTop = (column + row) % 2 === 0;
      // The thread on top counts for most, but both show, or the cloth looks like wire mesh.
      const thickness = mix(warp(column, y), weft(row, x), warpOnTop ? 0.35 : 0.65);
      const value = thickness * 1.5 + (warpOnTop ? 0.05 : -0.05) + (next() - 0.5) * 0.5;
      put(image, y * side + x, value, Math.abs(value) * (value > 0 ? 0.6 : 1));
    }
  }
  const tile = makeLayer(side, side, (layer) => layer.putImageData(image, 0, 0));
  const pattern = ctx.createPattern(tile, 'repeat')!;
  weaves.set(thread, pattern);
  return pattern;
}

/** Lays the weave over everything. Always at device pixels, whatever the units. */
export function fillWeave(ctx: Context, thread: number, alpha: number) {
  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = weave(ctx, thread);
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** How many device pixels wide a thread should be in a picture of this size. */
export function threadFor({ width, height }: { width: number; height: number }): number {
  return Math.max(1, Math.round(Math.min(width, height) / 360));
}
