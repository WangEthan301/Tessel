export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not start a canvas');
  return ctx;
}

export function makeLayer(width: number, height: number, draw: (ctx: Context) => void): OffscreenCanvas {
  const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
  draw(context(canvas));
  return canvas;
}

export interface LayerCache {
  /** How many it has drawn so far. */
  readonly drawn: number;
  get(name: string, width: number, height: number, draw: (ctx: Context) => void): OffscreenCanvas;
  /** Throws everything away, for when the graphics driver has already done so. */
  clear(): void;
}

/**
 * Keeps whatever doesn't depend on the design: shading, weave, scenery. They take tens of milliseconds
 * to draw and one drawImage to use. The least recently used go first.
 */
export function createLayerCache(limit: number): LayerCache {
  const layers = new Map<string, OffscreenCanvas>();
  let drawn = 0;
  return {
    get drawn() {
      return drawn;
    },
    get(name, width, height, draw) {
      const key = `${name} ${width}x${height}`;
      let layer = layers.get(key);
      if (layer) layers.delete(key);
      else {
        layer = makeLayer(width, height, draw);
        drawn++;
      }
      layers.set(key, layer);
      if (layers.size > limit) layers.delete(layers.keys().next().value!);
      return layer;
    },
    clear: () => layers.clear(),
  };
}
