import type { App } from '../app/contract';
import type { Ms, PreviewMode, RepeatType, TileDoc } from '../core/types';
import { createSelvedge, drawFabric, fabricGrid, folds } from './cloth';
import { makeLayer, type Context, type LayerCache } from './layers';
import { black, fillWeave, soft, threadFor } from './light';
import { drawMockup, MOCKUPS, mockupLayers } from './mockups';
import { type Arrival, arrivals, arrived, during, easeInOut, easeOut, mix, type Placement, placement, pullBack, reach } from './motion';
import type { PatternSource } from './patternSource';
import { drawDesk, drawSwatch, drawSwatchShadow, swatchGrid } from './swatch';

const REVEAL_MS = 900;
const FADE_MS = 250;
const SLIDE_MS = 400;
const ZOOM_MS = 450;

type Motion =
  | { kind: 'reveal'; since: Ms }
  | { kind: 'fade'; since: Ms; before: OffscreenCanvas }
  | { kind: 'slide'; since: Ms; from: RepeatType }
  | { kind: 'zoom'; since: Ms; from: TileDoc };

const LASTS: Record<Motion['kind'], Ms> = { reveal: REVEAL_MS, fade: FADE_MS, slide: SLIDE_MS, zoom: ZOOM_MS };

export interface PreviewView {
  /** Draws if anything has changed, or is still moving. */
  frame(force: boolean): void;
  /** Letters the selvedge again, once the right font has loaded. */
  relabel(): void;
  /** Draws the scenery of one more scene ahead of time. False when there is none left to do. */
  warm(): boolean;
}

/** `covered` says how many CSS pixels along the bottom of the picture are behind something else. */
export function createPreview(canvas: HTMLCanvasElement, app: App, source: PatternSource, layers: LayerCache, covered: () => number): PreviewView {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  let clear = 0;
  let selvedge = createSelvedge(() => clear);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let shown: { mode: PreviewMode; doc: TileDoc; name: string } | null = null;
  let motion: Motion | null = null;
  let cast: Cast | null = null;

  function nextMotion(mode: PreviewMode, doc: TileDoc): Motion | null {
    if (!shown || still.matches) return null;
    const since = app.now();
    if (mode !== shown.mode) {
      if (mode === 'fabric' && shown.mode === 'tile') return { kind: 'reveal', since: app.ui().previewSince };
      return { kind: 'fade', since, before: copyOf(canvas) };
    }
    if (doc.id !== shown.doc.id || doc.size !== shown.doc.size || mode === 'tile') return motion;
    if (doc.tileInches !== shown.doc.tileInches) return mode === 'fabric' && !motion ? { kind: 'zoom', since, from: shown.doc } : { kind: 'fade', since, before: copyOf(canvas) };
    if (doc.repeat === shown.doc.repeat) return motion;
    return mode === 'fabric' && !motion ? { kind: 'slide', since, from: shown.doc.repeat } : { kind: 'fade', since, before: copyOf(canvas) };
  }

  function drawScene(mode: PreviewMode, doc: TileDoc, name: string) {
    const mockup = MOCKUPS.find((m) => m.id === mode);
    if (mockup) drawMockup(ctx, mockup, doc, source, layers, clear);
    else if (mode === 'fabric') drawFabric(ctx, doc, name, source, layers, selvedge);
    else {
      drawDesk(ctx, layers);
      drawSwatchShadow(ctx, doc, layers);
      drawSwatch(ctx, doc, source, layers);
    }
  }

  /** One tile becomes a whole cloth: the rest slide out from under it while the camera pulls back. */
  function drawReveal(doc: TileDoc, name: string, t: number) {
    const { width, height } = canvas;
    if (cast?.doc !== doc || cast.width !== width || cast.height !== height) cast = castFor(doc, width, height, source, layers);
    const from = swatchGrid(width, height, doc).tile;
    const to = fabricGrid(width, height, doc);
    const size = from * (to.tile / from) ** pullBack(t);
    const centreX = to.x + to.tile / 2;
    const centreY = to.y + to.tile / 2;

    drawDesk(ctx, layers);
    const zoom = size / from;
    const zoomed = (draw: () => void) => {
      ctx.setTransform(zoom, 0, 0, zoom, centreX - (width / 2) * zoom, centreY - (height / 2) * zoom);
      draw();
      ctx.resetTransform();
    };
    zoomed(() => drawSwatchShadow(ctx, doc, layers));

    ctx.imageSmoothingQuality = 'medium';
    // The weave seen close up gives way to the cloth's own, along with its folds.
    const settling = easeInOut(during(t, 0.45, 1));
    // Small prints have hundreds of tiles, too small to show a weave or a shadow each.
    const fine = size < FINE_TILE;
    for (const tile of cast.tiles) {
      const out = arrived(tile, t);
      if (out === 0) continue;
      const along = reach(tile, out);
      const x = centreX + (tile.x * along - 0.5) * size;
      const y = centreY + (tile.y * along - 0.5) * size;
      if (x > width || y > height || x < -size || y < -size) continue;
      const left = Math.round(x);
      const top = Math.round(y);
      const w = Math.round(x + size) - left;
      const h = Math.round(y + size) - top;
      const moving = 1 - during(t, 0.55, 0.85);
      if (moving > 0 && !fine) {
        ctx.globalAlpha = moving;
        ctx.drawImage(cast.shadow, left - w * SHADOW_REACH, top - h * SHADOW_REACH, w * (1 + 2 * SHADOW_REACH), h * (1 + 2 * SHADOW_REACH));
        ctx.globalAlpha = 1;
      }
      ctx.setTransform(tile.flipX, 0, 0, tile.flipY, tile.flipX < 0 ? 2 * left + w : 0, tile.flipY < 0 ? 2 * top + h : 0);
      ctx.drawImage(cast.tile, left, top, w, h);
      ctx.resetTransform();
      if (!fine) {
        ctx.globalAlpha = 1 - settling;
        ctx.drawImage(cast.weave, left, top, w, h);
        ctx.globalAlpha = 1;
      }
      if (out < 1) {
        // It comes out of the shade of the tile above it.
        ctx.fillStyle = black(0.42 * (1 - out));
        ctx.fillRect(left, top, w, h);
      }
    }
    // The first tile loses its cut edge as it joins the rest.
    ctx.globalAlpha = 1 - during(t, 0.3, 0.6);
    const { swatch } = cast;
    zoomed(() => ctx.drawImage(swatch, 0, 0));
    ctx.globalAlpha = 1;

    const strip = selvedge.strip(doc, name, width, height);
    ctx.drawImage(strip, Math.round(-strip.width * (1 - easeOut(during(t, 0.6, 1)))), 0);
    ctx.globalAlpha = settling;
    ctx.drawImage(folds(width, height, layers), 0, 0);
    ctx.globalAlpha = 1;
  }

  /** Between two repeats, the odd columns slide and the odd tiles turn over, like signs on a drum. */
  function drawSlide(doc: TileDoc, name: string, from: RepeatType, t: number) {
    const { width, height } = canvas;
    const { cell, tile, x, y } = fabricGrid(width, height, doc);
    const unit = source.unit(doc, cell);
    const moved = easeInOut(t);
    const face = ({ flipX, flipY }: Placement, left: number, top: number, w: number, h: number, shade: number) => {
      ctx.setTransform(flipX, 0, 0, flipY, flipX < 0 ? 2 * left + w : 0, flipY < 0 ? 2 * top + h : 0);
      ctx.drawImage(unit, 0, 0, tile, tile, left, top, w, h);
      ctx.fillStyle = black(0.5 * shade);
      ctx.fillRect(left, top, w, h);
    };
    const turned = Math.round(moved * tile);
    const firstCol = -Math.ceil(x / tile);
    const firstRow = -Math.ceil(y / tile) - 1;
    for (let col = firstCol; x + col * tile < width; col++) {
      for (let row = firstRow; y + row * tile < height; row++) {
        const a = placement(from, col, row);
        const b = placement(doc.repeat, col, row);
        const left = x + col * tile;
        const top = y + row * tile + Math.round(mix(a.drop, b.drop, moved) * tile);
        // The side turning away narrows as the one turning towards you widens, so there is never a gap.
        if (a.flipX !== b.flipX) {
          face(b, left, top, turned, tile, 1 - moved);
          face(a, left + turned, top, tile - turned, tile, moved);
        } else if (a.flipY !== b.flipY) {
          face(b, left, top, tile, turned, 1 - moved);
          face(a, left, top + turned, tile, tile - turned, moved);
        } else face(b, left, top, tile, tile, 0);
      }
    }
    ctx.resetTransform();
    ctx.drawImage(selvedge.strip(doc, name, width, height), 0, 0);
    ctx.drawImage(folds(width, height, layers), 0, 0);
  }

  /** Between two print sizes, the print grows or shrinks on the cloth while the cloth itself stays put. */
  function drawZoom(doc: TileDoc, name: string, from: TileDoc, t: number) {
    const { width, height } = canvas;
    const before = fabricGrid(width, height, from);
    const after = fabricGrid(width, height, doc);
    const tile = before.tile * (after.tile / before.tile) ** easeInOut(t);
    // Scaled down from the larger of the two, so it is never blurred by being blown up.
    const { cell, tile: full } = before.tile > after.tile ? before : after;
    const pattern = source.pattern(doc, cell, 0, 0);
    const scale = tile / full;
    pattern.setTransform({ a: scale, d: scale, e: (width - tile) / 2, f: (height - tile) / 2 });
    ctx.imageSmoothingQuality = 'medium';
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(selvedge.strip(doc, name, width, height), 0, 0);
    ctx.drawImage(folds(width, height, layers), 0, 0);
  }

  return {
    frame(force) {
      const { doc } = app.view();
      const { preview: mode, name } = app.ui();
      const changed = shown?.mode !== mode || shown.doc !== doc || shown.name !== name;
      if (!changed && !motion && !force) return;
      if (force) clear = Math.round(covered() * (canvas.width / (canvas.clientWidth || 1)));
      motion = force ? null : nextMotion(mode, doc);
      shown = { mode, doc, name };

      const t = motion ? (app.now() - motion.since) / LASTS[motion.kind] : 1;
      if (t >= 1) {
        motion = null;
        cast = null;
      }
      if (motion?.kind === 'reveal') drawReveal(doc, name, Math.max(0, t));
      else if (motion?.kind === 'slide') drawSlide(doc, name, motion.from, Math.max(0, t));
      else if (motion?.kind === 'zoom') drawZoom(doc, name, motion.from, Math.max(0, t));
      else drawScene(mode, doc, name);
      if (motion?.kind === 'fade') {
        ctx.globalAlpha = 1 - easeInOut(Math.max(0, t));
        ctx.drawImage(motion.before, 0, 0);
        ctx.globalAlpha = 1;
      }
    },
    relabel() {
      selvedge = createSelvedge(() => clear);
      shown = null;
    },
    warm() {
      const { width, height } = canvas;
      const before = layers.drawn;
      folds(width, height, layers);
      for (const mockup of MOCKUPS) {
        if (layers.drawn > before) return true;
        mockupLayers(mockup, width, height, layers, clear);
      }
      return false;
    },
  };
}

function copyOf(canvas: HTMLCanvasElement): OffscreenCanvas {
  return makeLayer(canvas.width, canvas.height, (ctx) => ctx.drawImage(canvas, 0, 0));
}

/** What the reveal needs ready before it starts, because there is no time for it in the middle. */
interface Cast {
  doc: TileDoc;
  width: number;
  height: number;
  tiles: Arrival[];
  tile: OffscreenCanvas;
  weave: OffscreenCanvas;
  swatch: OffscreenCanvas;
  shadow: OffscreenCanvas;
}

/** How far a tile's shadow spreads past it, in tiles. */
const SHADOW_REACH = 0.18;
/** In device pixels. */
const FINE_TILE = 110;

function castFor(doc: TileDoc, width: number, height: number, source: PatternSource, layers: LayerCache): Cast {
  const near = swatchGrid(width, height, doc);
  const far = fabricGrid(width, height, doc);
  const side = Math.round(near.tile);
  const spread = Math.round(side * SHADOW_REACH);
  return {
    doc,
    width,
    height,
    tiles: arrivals(doc.repeat, width / 2 / far.tile, height / 2 / far.tile),
    tile: makeLayer(side, side, (ctx) => ctx.drawImage(source.unit(doc, near.cell), 0, 0)),
    weave: layers.get('tile weave', side, side, (ctx) => fillWeave(ctx, threadFor({ width, height }), 0.18)),
    swatch: makeLayer(width, height, (ctx) => drawSwatch(ctx, doc, source, layers)),
    shadow: layers.get('tile shadow', side + 2 * spread, side + 2 * spread, (ctx: Context) =>
      soft(ctx, spread * 0.36, () => {
        ctx.fillStyle = black(0.34);
        ctx.fillRect(spread, spread * 1.15, side, side);
      }),
    ),
  };
}
