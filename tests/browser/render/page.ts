import type { App } from '../../../src/app/contract';
import { createPainter } from '../../../src/app/painter';
import { DEFAULT_COLOUR } from '../../../src/core/palette';
import { DEFAULT_SETTINGS } from '../../../src/core/settings';
import { STARTERS } from '../../../src/core/tile/starters';
import { applyOp, createDoc, designName } from '../../../src/core/tile/tile';
import type { EngineView, TileDoc, UiState } from '../../../src/core/types';
import { UPPER_FACE } from '../../../src/core/head/rotationFit';
import { buildExport } from '../../../src/export/bundle';

/**
 * The painter with a stand-in for the app, so every scene, state and moment can be looked at without a
 * camera. tests/browser/render/shots.mjs drives it through `window.stage`.
 */

const plain = createDoc('plain');
const DOCS: Record<string, TileDoc> = Object.fromEntries(STARTERS.map((doc) => [doc.id.replace('classic-', ''), doc]));
DOCS.plain = applyOp(plain, { op: 'paint', cells: [119, 120, 135, 136], colour: DEFAULT_COLOUR });

let view = {
  t: 0,
  pointer: { x: 0, y: 0, target: { kind: 'rest' }, status: 'ok' },
  paint: { phase: 'closed' },
  dwell: null,
  doc: DOCS.flower,
} as unknown as EngineView;
let ui = {
  screen: 'editor',
  preview: 'fabric',
  previewSince: 0,
  tool: 'paint',
  colour: DEFAULT_COLOUR,
  settings: DEFAULT_SETTINGS,
  name: designName(DOCS.flower),
} as unknown as UiState;
let clock: number | null = null;
let mesh = new Float32Array();

const app = {
  view: () => view,
  ui: () => ui,
  pointer: () => view.pointer,
  mesh: () => mesh,
  shell: () => ({ prompt: null, fit: 'good' }),
  now: () => clock ?? performance.now(),
  video: document.createElement('video'),
} as unknown as App;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const preview = $<HTMLCanvasElement>('preview');
const query = new URLSearchParams(location.search);
preview.style.width = `${query.get('w') ?? 512}px`;
preview.style.height = `${query.get('h') ?? 500}px`;

// Only the painter goes through this, so it is the painter that gets timed.
const nextFrame = window.requestAnimationFrame.bind(window);
let timings: { script: number[]; total: number[] } | null = null;
window.requestAnimationFrame = (draw) =>
  nextFrame((t) => {
    const start = performance.now();
    draw(t);
    if (!timings) return;
    timings.script.push(performance.now() - start);
    finish($<HTMLCanvasElement>('paper'));
    finish(preview);
    timings.total.push(performance.now() - start);
  });

const painter = createPainter(app);
painter.attachTile($<HTMLCanvasElement>('paper'), $<HTMLCanvasElement>('marks'));
painter.attachPreview(preview);
painter.attachMesh($<HTMLCanvasElement>('mesh'));
painter.attachCursor($('cursor'));
for (const doc of Object.values(DOCS)) {
  const card = document.createElement('canvas');
  $('cards').append(card);
  painter.thumbnail(card, doc);
}

const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise(nextFrame);
};

/**
 * Waits for the graphics card too, by reading a pixel back. Through another canvas each time, because
 * Chrome moves a canvas that is read often off the graphics card.
 */
function finish(canvas: HTMLCanvasElement) {
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  probe.drawImage(canvas, 0, 0, 1, 1);
  probe.getImageData(0, 0, 1, 1);
}

const stage = {
  docs: Object.keys(DOCS),
  frames,
  async show(patch: { doc?: string | Partial<TileDoc>; ui?: Partial<UiState>; view?: Partial<EngineView>; clock?: number | null }) {
    if (patch.clock !== undefined) clock = patch.clock;
    const doc = typeof patch.doc === 'string' ? DOCS[patch.doc] : { ...view.doc, ...patch.doc };
    view = { ...view, ...patch.view, doc: patch.doc ? doc : view.doc };
    ui = { ...ui, ...patch.ui, name: designName(view.doc) };
    await frames(2);
  },
  /** A rough oval of points, with the real places for the ones that matter. */
  async face() {
    mesh = new Float32Array(478 * 2);
    for (let id = 0; id < 478; id++) {
      const angle = id * 2.399963;
      const out = Math.sqrt(id / 478);
      mesh.set([0.5 + Math.cos(angle) * out * 0.16, 0.5 + Math.sin(angle) * out * 0.4], id * 2);
    }
    for (const { id, p } of UPPER_FACE) mesh.set([0.5 + p[0] * 0.019, 0.5 - p[1] * 0.034], id * 2);
    [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95].forEach((id, i) => {
      const angle = Math.PI + (i / 20) * Math.PI * 2;
      mesh.set([0.5 + Math.cos(angle) * 0.04, 0.68 + Math.sin(angle) * 0.05], id * 2);
    });
    await frames(2);
  },
  /**
   * One cell painted, over and over: milliseconds to draw the tile, the preview and everything else.
   * Without `painting` it times frames where only the marks move. Reading the pixels back costs the same
   * in both, so the difference between them is what a change to the design takes.
   */
  async timeRedraw(painting = true, times = 60) {
    timings = { script: [], total: [] };
    for (let i = 0; i < times; i++) {
      if (painting) view = { ...view, doc: applyOp(view.doc, { op: 'paint', cells: [i % view.doc.cells.length], colour: i % 12 }) };
      ui = { ...ui, name: designName(view.doc) };
      await frames(1);
    }
    const { script, total } = timings;
    timings = null;
    const at = (list: number[], share: number) => Number(list.sort((a, b) => a - b)[Math.floor((list.length - 1) * share)].toFixed(2));
    return { script: at(script, 0.5), script95: at(script, 0.95), total: at(total, 0.5), total95: at(total, 0.95) };
  },
  async buildExport() {
    const start = performance.now();
    const { name, zip } = await buildExport(view.doc);
    const took = performance.now() - start;
    const bytes = await new Promise<string>((done) => {
      const reader = new FileReader();
      reader.onload = () => done((reader.result as string).split(',')[1]);
      reader.readAsDataURL(new Blob([zip]));
    });
    return { name, took, bytes };
  },
};

export type Stage = typeof stage;
Object.assign(window, { stage });
