import type { App } from '../app/contract';
import { OVAL } from '../core/head/faceFit';
import { UPPER_FACE } from '../core/head/rotationFit';
import { GUIDE } from './ink';
import type { Context } from './layers';

/** Round the inside of the lips, in order, on MediaPipe's face mesh. */
const INNER_LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];

/**
 * What the tracker sees: every point finely, the ones that steer the pointer larger, and the lips that
 * paint as a line. The picture fills its box the way `object-fit: contain` does, and so must this.
 */
export function drawMesh(ctx: Context, app: App, ratio: number) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const points = app.mesh();
  const { videoWidth, videoHeight } = app.video;
  const scale = videoWidth > 0 ? Math.min(width / videoWidth, height / videoHeight) : 0;
  const w = scale > 0 ? videoWidth * scale : width;
  const h = scale > 0 ? videoHeight * scale : height;
  drawOval(ctx, width / 2 + OVAL.x * h, height / 2 + OVAL.y * h, OVAL.width * h, OVAL.height * h, app.shell().fit === 'good', ratio);
  if (points.length === 0) return;
  const x = (id: number) => (width - w) / 2 + points[id * 2] * w;
  const y = (id: number) => (height - h) / 2 + points[id * 2 + 1] * h;

  const fine = Math.max(1, ratio * 0.9);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let id = 0; id < points.length / 2; id++) ctx.fillRect(x(id) - fine / 2, y(id) - fine / 2, fine, fine);

  ctx.beginPath();
  INNER_LIPS.forEach((id, i) => (i === 0 ? ctx.moveTo(x(id), y(id)) : ctx.lineTo(x(id), y(id))));
  ctx.closePath();
  outlined(ctx, 1.75 * ratio, ratio);

  ctx.beginPath();
  for (const { id } of UPPER_FACE) {
    ctx.moveTo(x(id) + 2 * ratio, y(id));
    ctx.arc(x(id), y(id), 2 * ratio, 0, Math.PI * 2);
  }
  outlined(ctx, 0.5 * ratio, ratio);
  ctx.fillStyle = GUIDE;
  ctx.fill();
}

/** Where a face should be, and how large. Broken until one is there, and whole once it fits. */
function drawOval(ctx: Context, x: number, y: number, w: number, h: number, fits: boolean, ratio: number) {
  const thick = Math.max(2 * ratio, h * 0.018);
  const around = Math.PI * (w / 2 + h / 2);
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.setLineDash(fits ? [] : [around / 40, around / 40]);
  ctx.lineWidth = thick + 2.5 * ratio;
  ctx.strokeStyle = 'rgba(20,28,32,0.6)';
  ctx.stroke();
  ctx.lineWidth = thick;
  ctx.strokeStyle = fits ? GUIDE : '#fff';
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Non-photo blue is close to the tone of skin, so it needs a dark edge to show. */
function outlined(ctx: Context, width: number, ratio: number) {
  ctx.lineJoin = 'round';
  ctx.lineWidth = width + 1.5 * ratio;
  ctx.strokeStyle = 'rgba(20,28,32,0.5)';
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = GUIDE;
  ctx.stroke();
}
