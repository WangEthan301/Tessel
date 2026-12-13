import type { Painter } from '../../../src/app/contract';
import { PALETTE } from '../../../src/core/palette';
import { repeatUnit } from '../../../src/core/tile/repeat';
import type { TileDoc } from '../../../src/core/types';
import type { FakeApp } from './fakeApp';

export interface Aim {
  key: string | null;
  dwell: number;
  state: string;
}

/** Enough of a picture to judge the screens by. The real one is in src/render. */
export function createFakePainter(app: FakeApp, aim: Aim): Painter {
  return {
    attachTile(paper, marks) {
      const stop = follow(paper, (ctx, size) => {
        const { doc } = app.view();
        cloth(ctx, { ...doc, repeat: 'straight' }, size / doc.size, size, size);
      });
      const stopMarks = follow(marks, (ctx, size) => {
        const u = size / 592;
        ctx.strokeStyle = '#8fcfe4';
        ctx.lineWidth = 2 * u;
        ctx.strokeRect(16 * u, 16 * u, 560 * u, 560 * u);
      });
      return () => {
        stop();
        stopMarks();
      };
    },
    attachPreview: (canvas) => follow(canvas, (ctx, w, h) => cloth(ctx, app.view().doc, w / 56, w, h)),
    attachMesh: () => () => {},
    attachCursor(element) {
      const timer = setInterval(() => {
        const control = aim.key && document.querySelector<HTMLElement>(`[data-control="${aim.key}"]`);
        element.dataset.state = control ? aim.state : 'hidden';
        element.style.setProperty('--dwell', String(aim.dwell));
        if (!control) return;
        control.dataset.aimed = '';
        control.style.setProperty('--dwell', String(aim.dwell));
        const { x, y, width, height } = control.getBoundingClientRect();
        element.style.transform = `translate(${x + width * 0.7}px, ${y + height * 0.6}px)`;
      }, 50);
      return () => clearInterval(timer);
    },
    thumbnail: (canvas, doc) =>
      void follow(canvas, (ctx, w, h) => cloth(ctx, doc, (w > 1000 ? w / 56 : w / 40) * (16 / doc.size), w, h)),
  };
}

function follow(canvas: HTMLCanvasElement, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const observer = new ResizeObserver(() => {
    const { ctx, w, h } = sized(canvas);
    draw(ctx, w, h);
  });
  observer.observe(canvas);
  return () => observer.disconnect();
}

function sized(canvas: HTMLCanvasElement) {
  canvas.width = canvas.clientWidth * devicePixelRatio;
  canvas.height = canvas.clientHeight * devicePixelRatio;
  return { ctx: canvas.getContext('2d')!, w: canvas.width, h: canvas.height };
}

function cloth(ctx: CanvasRenderingContext2D, doc: TileDoc, cell: number, w: number, h: number) {
  const unit = repeatUnit(doc);
  const edge = (i: number) => Math.round(i * cell);
  for (let v = 0; edge(v) < h; v++) {
    for (let u = 0; edge(u) < w; u++) {
      ctx.fillStyle = PALETTE[unit.cells[(v % unit.rows) * unit.cols + (u % unit.cols)]].hex;
      ctx.fillRect(edge(u), edge(v), edge(u + 1) - edge(u), edge(v + 1) - edge(v));
    }
  }
}
