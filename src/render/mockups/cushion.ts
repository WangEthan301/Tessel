import { black, castShadow, fillWeave, innerShade, inside, relief, soft, threadFor, wander, white } from '../light';
import { drawGround } from './ground';
import type { Mockup } from './index';

const HALF = 352;
const BOW = 20;
const PIPING = 10;

/** Square at heart, but stuffed: the middle of each side is drawn in and the corners stay out. */
const cover = new Path2D();
cover.moveTo(-HALF + 12, -HALF);
for (let side = 0; side < 4; side++) {
  const turn = (x: number, y: number): [number, number] =>
    side === 0 ? [x, y] : side === 1 ? [-y, x] : side === 2 ? [-x, -y] : [y, -x];
  const drawnIn = -HALF + BOW * 1.25;
  cover.bezierCurveTo(...turn(-HALF * 0.45, drawnIn), ...turn(HALF * 0.45, drawnIn), ...turn(HALF - 12, -HALF));
  cover.quadraticCurveTo(...turn(HALF + 1, -HALF - 1), ...turn(HALF, -HALF + 12));
}
cover.closePath();

const ripple = wander(5);
const slack = wander(23);

/** Plump in the middle, gathered at the corners, with a little slack in between. */
function surface(x: number, y: number): number {
  const u = Math.min(1, Math.abs(x) / (HALF - 4));
  const v = Math.min(1, Math.abs(y) / (HALF - 4));
  const plump = 165 * ((1 - u ** 2.5) * (1 - v ** 2.5)) ** 0.62;
  // Puckers run out of each corner like the folds of a fan.
  const fromCorner = Math.hypot(HALF - Math.abs(x), HALF - Math.abs(y));
  const angle = Math.atan2(HALF - Math.abs(y), HALF - Math.abs(x));
  const corner = (x < 0 ? 0 : 17) + (y < 0 ? 0 : 41);
  const fan = Math.exp(-(((fromCorner - 95) / 85) ** 2));
  const puckers = 11 * fan * ripple(angle * 6.5 + corner + ripple(fromCorner / 70 + corner) * 0.5);
  const loose = 9 * slack(x / 130 + 60 + slack(y / 150) * 0.8) * slack(y / 145 + 120);
  return plump + puckers + loose;
}

export const cushion: Mockup = {
  id: 'cushion',
  label: 'Cushion',
  across: 2.5,
  print: () => ({ path: cover, box: { x: -HALF, y: -HALF, w: 2 * HALF, h: 2 * HALF } }),
  under(ctx, view) {
    drawGround(ctx, view);
    castShadow(ctx, cover, 52, 64, 52, 0.36);
    castShadow(ctx, cover, 20, 26, 17, 0.34);
    castShadow(ctx, cover, 5, 8, 6, 0.4);
  },
  over(ctx) {
    inside(ctx, cover, (cut) => {
      relief(cut, { x: -HALF - 10, y: -HALF - 10, w: 2 * HALF + 20, h: 2 * HALF + 20 }, surface, 0.86);
      fillWeave(cut, threadFor(ctx.canvas), 0.18);
    });
    // The cover dives into the seam all round.
    innerShade(ctx, cover, 0, 0, 15, black(0.4));

    ctx.lineJoin = 'round';
    soft(ctx, 3, () => {
      ctx.lineWidth = PIPING + 3;
      ctx.strokeStyle = black(0.35);
      ctx.translate(2, 3);
      ctx.stroke(cover);
    });
    ctx.lineWidth = PIPING;
    ctx.strokeStyle = '#b5ab98';
    ctx.stroke(cover);
    ctx.lineWidth = PIPING - 2.5;
    ctx.strokeStyle = '#e9e2d3';
    ctx.stroke(cover);
    // The threads of the binding run across the cord.
    ctx.setLineDash([1.2, 3.4]);
    ctx.lineWidth = PIPING - 3;
    ctx.strokeStyle = black(0.1);
    ctx.stroke(cover);
    ctx.setLineDash([]);
    soft(ctx, 1.6, () => {
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = white(0.85);
      ctx.translate(-1.8, -2);
      ctx.stroke(cover);
    });
  },
};
