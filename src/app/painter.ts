import type { FaceFit } from '../core/head/faceFit';
import type { TileDoc } from '../core/types';
import { drawThumbnail } from '../render/cloth';
import { createCursor } from '../render/cursor';
import { createLayerCache } from '../render/layers';
import { forgetLight } from '../render/light';
import { createMarks } from '../render/marks';
import { drawMesh } from '../render/mesh';
import { drawPaper } from '../render/paper';
import { createPatternSource } from '../render/patternSource';
import { createPreview } from '../render/preview';
import type { App, Painter } from './contract';

/** Something on screen that is kept up to date. `resized` is true when its canvas has just been cleared. */
type Frame = (resized: boolean) => void;

export function createPainter(app: App): Painter {
  const source = createPatternSource();
  // Enough for both layers of every scene at one size, with some to spare while a window is resized.
  const layers = createLayerCache(20);
  const frames = new Set<Frame>();
  const pictures = new WeakMap<HTMLCanvasElement, TileDoc>();
  const pictureSource = createPatternSource();
  let running = 0;

  function loop() {
    for (const frame of frames) frame(false);
    running = requestAnimationFrame(loop);
  }

  /** When a graphics driver restarts, every picture comes back blank, including the ones kept to draw with. */
  function redrawWhenRestored(canvas: HTMLCanvasElement, redraw: () => void): () => void {
    const restored = () => {
      for (const kept of [layers, source, pictureSource]) kept.clear();
      forgetLight();
      redraw();
    };
    canvas.addEventListener('contextrestored', restored);
    return () => canvas.removeEventListener('contextrestored', restored);
  }

  function attach(frame: Frame, canvases: readonly HTMLCanvasElement[]): () => void {
    const begin = () => {
      frames.add(frame);
      if (!running) running = requestAnimationFrame(loop);
    };
    // Reports every canvas once to begin with, and there is nothing to draw on until then.
    const sizes = new ResizeObserver((entries) => {
      for (const entry of entries) fit(entry);
      // Setting the size clears the canvas, so it is drawn again before the browser shows it.
      frame(true);
      begin();
    });
    for (const canvas of canvases) sizes.observe(canvas, { box: 'device-pixel-content-box' });
    const letGo = canvases.map((canvas) => redrawWhenRestored(canvas, () => frame(true)));
    if (canvases.length === 0) begin();
    return () => {
      sizes.disconnect();
      for (const stop of letGo) stop();
      frames.delete(frame);
      if (frames.size > 0) return;
      cancelAnimationFrame(running);
      running = 0;
    };
  }

  const pictureSizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      fit(entry);
      drawPicture(entry.target as HTMLCanvasElement);
    }
  });

  function drawPicture(canvas: HTMLCanvasElement) {
    const doc = pictures.get(canvas);
    if (doc && canvas.width > 1) drawThumbnail(canvas.getContext('2d')!, doc, pictureSource, layers);
  }

  return {
    attachTile(paper, marks) {
      const paperCtx = paper.getContext('2d', { alpha: false })!;
      const marksCtx = marks.getContext('2d')!;
      const drawMarks = createMarks(app).draw;
      const place = { x: 0, y: 0, w: 0, h: 0 };
      let ratio = 1;
      let cells: Uint8Array | null = null;
      return attach(
        (resized) => {
          const { doc } = app.view();
          if (resized) {
            const inner = paper.getBoundingClientRect();
            const outer = marks.getBoundingClientRect();
            ratio = marks.width / (outer.width || 1);
            place.x = Math.round((inner.left - outer.left) * ratio);
            place.y = Math.round((inner.top - outer.top) * ratio);
            place.w = paper.width;
            place.h = paper.height;
          }
          if (resized || doc.cells !== cells) {
            drawPaper(paperCtx, doc, ratio, resized ? null : cells);
            cells = doc.cells;
          }
          drawMarks(marksCtx, place, ratio);
        },
        [paper, marks],
      );
    },

    attachPreview(canvas, covered = () => 0) {
      const preview = createPreview(canvas, app, source, layers, covered);
      let idle = 0;
      const warm = () => {
        if (preview.warm()) idle = requestIdleCallback(warm);
      };
      // Lettering drawn before the fonts arrive is in the wrong one.
      const lettering = () => preview.relabel();
      document.fonts.addEventListener('loadingdone', lettering);
      canvas.addEventListener('contextrestored', lettering);
      const detach = attach(
        (resized) => {
          preview.frame(resized);
          if (!resized) return;
          cancelIdleCallback(idle);
          idle = requestIdleCallback(warm);
        },
        [canvas],
      );
      return () => {
        detach();
        cancelIdleCallback(idle);
        document.fonts.removeEventListener('loadingdone', lettering);
        canvas.removeEventListener('contextrestored', lettering);
      };
    },

    attachMesh(canvas) {
      const ctx = canvas.getContext('2d')!;
      let points: Float32Array | null = null;
      let fit: FaceFit | null = null;
      return attach((resized) => {
        // The screen is drawn twice for every picture from the camera.
        if (!resized && points === app.mesh() && fit === app.shell().fit) return;
        points = app.mesh();
        fit = app.shell().fit;
        drawMesh(ctx, app, canvas.width / (canvas.clientWidth || 1));
      }, [canvas]);
    },

    attachCursor(element) {
      const cursor = createCursor(element, app);
      const detach = attach(cursor.frame, []);
      return () => {
        detach();
        cursor.dispose();
      };
    },

    thumbnail(canvas, doc) {
      const known = pictures.has(canvas);
      pictures.set(canvas, doc);
      if (known) drawPicture(canvas);
      // It is drawn as soon as its size is known, which is before it is first seen.
      else {
        pictureSizes.observe(canvas, { box: 'device-pixel-content-box' });
        redrawWhenRestored(canvas, () => drawPicture(canvas));
      }
    },
  };
}

function fit({ target, devicePixelContentBoxSize: [box] }: ResizeObserverEntry) {
  const canvas = target as HTMLCanvasElement;
  const width = Math.max(1, box.inlineSize);
  const height = Math.max(1, box.blockSize);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}
