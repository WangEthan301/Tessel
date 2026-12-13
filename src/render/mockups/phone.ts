import type { Context } from '../layers';
import { black, castShadow, innerShade, inside, roundRect, soft, white } from '../light';
import { drawGround } from './ground';
import type { Mockup } from './index';

const W = 398;
const H = 806;
const X = -W / 2;
const Y = -H / 2;
const R = 62;

const body = roundRect(X, Y, W, H, R);
const buttons = new Path2D();
buttons.roundRect(X - 5, Y + 190, 12, 62, 5);
buttons.roundRect(X - 5, Y + 266, 12, 62, 5);
buttons.roundRect(X + W - 7, Y + 226, 12, 96, 5);

/** The opening for the camera, with the phone's own glass inside it. */
const ISLAND = { x: X + W - 30 - 196, y: Y + 30, w: 196, h: 104, r: 46 };
const lip = roundRect(ISLAND.x, ISLAND.y, ISLAND.w, ISLAND.h, ISLAND.r);
const glass = roundRect(ISLAND.x + 7, ISLAND.y + 7, ISLAND.w - 14, ISLAND.h - 14, ISLAND.r - 7);

export const phone: Mockup = {
  id: 'phone',
  label: 'Phone case',
  across: 2,
  print: () => ({ path: body, box: { x: X, y: Y, w: W, h: H } }),
  under(ctx, view) {
    drawGround(ctx, view);
    castShadow(ctx, body, 46, 58, 44, 0.3);
    castShadow(ctx, body, 16, 20, 14, 0.34);
    castShadow(ctx, body, 3, 5, 4, 0.5);
    // Moulded in plain grey, and only their edges show past the sides.
    castShadow(ctx, buttons, 3, 5, 3, 0.4);
    ctx.fillStyle = '#596064';
    ctx.fill(buttons);
  },
  over(ctx) {
    // The back is flat and the sides roll away from it.
    innerShade(ctx, body, 0, 0, 9, black(0.5));
    innerShade(ctx, body, -8, -11, 14, black(0.3));
    inside(ctx, body, gloss);
    rim(ctx);
    island(ctx);
  },
};

/** A large soft box reflected in the case. One edge is crisp, as reflections are. */
function gloss(ctx: Context) {
  const sheen = ctx.createLinearGradient(X, Y, X + W * 0.9, Y + H * 0.46);
  sheen.addColorStop(0, white(0.3));
  sheen.addColorStop(0.5, white(0.13));
  sheen.addColorStop(1, white(0.05));
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.moveTo(X, Y);
  ctx.lineTo(X + W * 0.86, Y);
  ctx.bezierCurveTo(X + W * 0.62, Y + H * 0.28, X + W * 0.4, Y + H * 0.5, X, Y + H * 0.74);
  ctx.fill();
  const lift = ctx.createRadialGradient(X + W, Y + H, 0, X + W, Y + H, 420);
  lift.addColorStop(0, white(0.16));
  lift.addColorStop(1, white(0));
  ctx.fillStyle = lift;
  ctx.fillRect(X, Y, W, H);
}

/** A thin bright line just inside the edge, strongest towards the light. */
function rim(ctx: Context) {
  const light = ctx.createLinearGradient(X, Y, X + W, Y + H);
  light.addColorStop(0, white(0.95));
  light.addColorStop(0.3, white(0.45));
  light.addColorStop(0.55, white(0.12));
  light.addColorStop(0.82, white(0.3));
  light.addColorStop(1, white(0.65));
  ctx.strokeStyle = light;
  ctx.lineWidth = 1.8;
  ctx.stroke(roundRect(X + 7, Y + 7, W - 14, H - 14, R - 7));
  soft(ctx, 4, () => {
    ctx.lineWidth = 7;
    ctx.globalAlpha = 0.4;
    ctx.stroke(roundRect(X + 10, Y + 10, W - 20, H - 20, R - 10));
  });
  ctx.strokeStyle = black(0.4);
  ctx.lineWidth = 1.2;
  ctx.stroke(roundRect(X + 0.6, Y + 0.6, W - 1.2, H - 1.2, R));
}

function island(ctx: Context) {
  // The case stands proud of the glass, so its edge is lit on the far side and shades the near side.
  soft(ctx, 2, () => {
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = white(0.4);
    ctx.stroke(lip);
  });
  const { x, y, w, h } = ISLAND;
  const edge = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  edge.addColorStop(0, '#4b5155');
  edge.addColorStop(0.5, '#9ba1a4');
  edge.addColorStop(1, '#e3e6e7');
  ctx.fillStyle = edge;
  ctx.fill(lip);
  const dark = ctx.createLinearGradient(x, y, x + w, y + h);
  dark.addColorStop(0, '#3d4246');
  dark.addColorStop(1, '#24282b');
  ctx.fillStyle = dark;
  ctx.fill(glass);
  innerShade(ctx, glass, 5, 7, 6, black(0.7));

  const middle = y + h / 2;
  lens(ctx, x + w - 52, middle, 35);
  lens(ctx, x + 46, middle, 25);
  const flash = circle(x + 90, middle - 18, 7);
  ctx.fillStyle = '#f1ead9';
  ctx.fill(flash);
  innerShade(ctx, flash, 1, 2, 2, black(0.45));
  ctx.fillStyle = '#0a0b0c';
  ctx.fill(circle(x + 90, middle + 20, 2.6));
}

function lens(ctx: Context, x: number, y: number, r: number) {
  castShadow(ctx, circle(x, y, r), 2, 4, 5, 0.7);
  const metal = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  metal.addColorStop(0, '#c3c8cb');
  metal.addColorStop(0.45, '#5a6064');
  metal.addColorStop(1, '#95999c');
  ctx.fillStyle = metal;
  ctx.fill(circle(x, y, r));
  ctx.fillStyle = '#0c0e10';
  ctx.fill(circle(x, y, r * 0.88));
  const well = ctx.createRadialGradient(x - r * 0.1, y - r * 0.15, r * 0.08, x, y, r * 0.74);
  well.addColorStop(0, '#05070a');
  well.addColorStop(0.35, '#121c2b');
  well.addColorStop(0.62, '#0a0d12');
  well.addColorStop(0.8, '#252c35');
  well.addColorStop(1, '#0b0d0f');
  ctx.fillStyle = well;
  ctx.fill(circle(x, y, r * 0.74));
  ctx.lineWidth = 1;
  ctx.strokeStyle = white(0.16);
  ctx.stroke(circle(x, y, r * 0.5));
  // A window reflected in the glass, and its ghost on the far side.
  soft(ctx, 1.2, () => {
    ctx.fillStyle = white(0.75);
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.34, r * 0.15, r * 0.09, -0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(138,170,214,0.35)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.28, y + r * 0.3, r * 0.2, r * 0.1, -0.75, 0, Math.PI * 2);
    ctx.fill();
  });
}

function circle(x: number, y: number, r: number): Path2D {
  const path = new Path2D();
  path.arc(x, y, r, 0, Math.PI * 2);
  return path;
}
