import type { Context } from '../layers';
import { black, castShadow, fillWeave, innerShade, inside, relief, soft, threadFor, wander, white } from '../light';
import { drawGround } from './ground';
import type { Mockup } from './index';

const CANVAS = '#ece5d5';
const CANVAS_DARK = '#c3b9a4';
const THREAD = '#a89c86';

const LEFT = -268;
const RIGHT = 268;
const HEM = -172;
const BASE = 424;
const STRAP = 33;
const STRAP_X = 124;
const STRAP_END = HEM + 84;

/** The front of the bag: nearly straight at the hem, a little fuller at the bottom, where things sit. */
const front = new Path2D();
front.moveTo(LEFT, HEM);
front.bezierCurveTo(LEFT + 120, HEM + 9, RIGHT - 120, HEM + 9, RIGHT, HEM);
front.bezierCurveTo(RIGHT + 6, HEM + 180, RIGHT + 13, BASE - 190, RIGHT + 9, BASE - 22);
front.quadraticCurveTo(RIGHT + 7, BASE - 2, RIGHT - 14, BASE);
front.bezierCurveTo(RIGHT - 170, BASE + 11, LEFT + 170, BASE + 11, LEFT + 14, BASE);
front.quadraticCurveTo(LEFT - 7, BASE - 2, LEFT - 9, BASE - 22);
front.bezierCurveTo(LEFT - 13, BASE - 190, LEFT - 6, HEM + 180, LEFT, HEM);
front.closePath();

/** The inside of the back, showing above the front where the bag falls open. */
const mouth = new Path2D();
mouth.moveTo(LEFT + 1, HEM + 2);
mouth.bezierCurveTo(LEFT + 90, HEM - 20, RIGHT - 90, HEM - 20, RIGHT - 1, HEM + 2);
mouth.bezierCurveTo(RIGHT - 120, HEM + 14, LEFT + 120, HEM + 14, LEFT + 1, HEM + 2);

function handle(x: number, bottom: number, top: number, lean: number): Path2D {
  const path = new Path2D();
  path.moveTo(-x, bottom);
  path.lineTo(-x, HEM - 8);
  path.bezierCurveTo(-x + 2, HEM - 130, -x + 8 + lean, top + 4, -20 + lean, top);
  path.bezierCurveTo(20 + lean, top - 3, x - 6 + lean, top + 2, x - 2, HEM - 130);
  path.lineTo(x, HEM - 8);
  path.lineTo(x, bottom);
  return path;
}

const backHandle = handle(STRAP_X - 5, HEM + 4, HEM - 232, 10);
const frontHandle = handle(STRAP_X, STRAP_END, HEM - 272, -4);

/** The cloth pulls down from each strap, sags between them, and is fuller towards the bottom. */
const drift = wander(3);
const drape = wander(11);
function surface(x: number, y: number): number {
  const down = (y - HEM) / (BASE - HEM);
  const belly = 30 * (1 - (x / RIGHT) ** 4) * Math.sin(Math.PI * Math.min(1, Math.max(0, 0.16 + down * 0.8)));
  let pulls = 0;
  for (const side of [-1, 1]) {
    const fromStrap = (x - side * (STRAP_X + down * 26)) / (26 + down * 74);
    pulls += 9 * Math.exp(-fromStrap * fromStrap) * Math.max(0, 1 - down * 1.15);
  }
  const folds = 11 * drift(x / 92 + drape(y / 210) * 0.9 + 40) * (0.25 + 0.75 * down);
  const creases = 5 * drape((y + x * 0.35) / 92 + drift(x / 120) + 90) * down;
  return belly + pulls + folds + creases;
}

export const tote: Mockup = {
  id: 'tote',
  label: 'Tote bag',
  across: 3,
  print: () => ({ path: front, box: { x: LEFT, y: HEM, w: RIGHT - LEFT, h: BASE - HEM } }),
  under(ctx, view) {
    drawGround(ctx, view);
    castShadow(ctx, front, 34, 44, 46, 0.3);
    castShadow(ctx, front, 12, 15, 12, 0.3);
    castShadow(ctx, front, 2, 4, 3, 0.35);
    strap(ctx, backHandle, 0.28);
    ctx.fillStyle = CANVAS;
    ctx.fill(mouth);
    innerShade(ctx, mouth, 0, 7, 8, black(0.62));
    inside(ctx, mouth, (cut) => fillWeave(cut, threadFor(ctx.canvas), 0.12));
  },
  over(ctx) {
    inside(ctx, front, (cut) => {
      relief(cut, { x: LEFT - 20, y: HEM - 10, w: RIGHT - LEFT + 40, h: BASE - HEM + 30 }, surface, 1.5);
      fillWeave(cut, threadFor(ctx.canvas), 0.18);
      hem(cut);
    });
    innerShade(ctx, front, 0, 0, 13, black(0.34));
    innerShade(ctx, front, -5, -8, 9, black(0.3));
    strap(ctx, frontHandle, 0.36);
    for (const x of [-STRAP_X, STRAP_X]) patch(ctx, x);
  },
};

/** The top is folded over and sewn down, which leaves a soft ridge along the stitches. */
function hem(ctx: Context) {
  const along = (below: number) => {
    const path = new Path2D();
    path.moveTo(LEFT - 10, HEM + below);
    path.bezierCurveTo(LEFT + 120, HEM + below + 9, RIGHT - 120, HEM + below + 9, RIGHT + 10, HEM + below);
    return path;
  };
  soft(ctx, 2.5, () => {
    ctx.lineWidth = 5;
    ctx.strokeStyle = black(0.3);
    ctx.stroke(along(49));
    ctx.strokeStyle = white(0.3);
    ctx.stroke(along(42));
  });
  ctx.setLineDash([7, 4]);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = black(0.35);
  ctx.stroke(along(47.2));
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = CANVAS;
  ctx.stroke(along(46));
  ctx.setLineDash([]);
  // The turned edge itself catches the light.
  ctx.lineWidth = 3;
  ctx.strokeStyle = white(0.35);
  ctx.stroke(along(1));
}

/** Webbing: a flat strip with a turned edge and a row of stitches down each side. */
function strap(ctx: Context, path: Path2D, shadow: number) {
  soft(ctx, 6, () => {
    ctx.translate(9, 12);
    ctx.lineWidth = STRAP;
    ctx.strokeStyle = black(shadow);
    ctx.stroke(path);
  });
  const line = (width: number, colour: string) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke(path);
  };
  line(STRAP, CANVAS_DARK);
  line(STRAP - 2.4, CANVAS);
  // Two rows of stitches: one dashed line as wide as both, with its middle covered again.
  ctx.setLineDash([7, 3.5]);
  line(STRAP - 9, THREAD);
  ctx.setLineDash([]);
  line(STRAP - 12, CANVAS);
  soft(ctx, 5, () => {
    ctx.translate(-5, -3);
    line(7, white(0.3));
  });
}

/** Where a strap is sewn on: a box of stitches with a cross in it, which is what takes the weight. */
function patch(ctx: Context, x: number) {
  const half = STRAP / 2 - 5;
  const top = HEM + 38;
  const bottom = STRAP_END - 6;
  ctx.strokeStyle = THREAD;
  ctx.lineWidth = 1.7;
  ctx.setLineDash([5.5, 3]);
  ctx.beginPath();
  ctx.rect(x - half, top, 2 * half, bottom - top);
  ctx.moveTo(x - half, top);
  ctx.lineTo(x + half, bottom);
  ctx.moveTo(x + half, top);
  ctx.lineTo(x - half, bottom);
  ctx.stroke();
  ctx.setLineDash([]);
}
