import type { Rect } from '../../core/types';
import type { Context } from '../layers';
import { black, castShadow, innerShade, inside, random, roundRect, soft, white } from '../light';
import type { Mockup } from './index';

/** Measured up from the bottom of the picture, so the furniture always stands on the floor. */
const FLOOR = 96;
const SKIRTING = 46;

export const wallpaper: Mockup = {
  id: 'wallpaper',
  label: 'Wallpaper',
  across: 9,
  fills: true,
  print(view) {
    const path = new Path2D();
    path.rect(view.x, view.y, view.w, view.h);
    return { path, box: view };
  },
  // The paper covers everything, so there is nothing to see beneath it.
  under() {},
  over(ctx, view) {
    const floor = view.y + view.h - FLOOR;
    daylight(ctx, view);
    floorboards(ctx, view, floor);
    ctx.translate(0, floor + 34);
    sideboard(ctx);
    lamp(ctx, -196, TOP - 4);
    books(ctx, 4, TOP - 4);
    plant(ctx, 206, TOP - 4);
  },
};

function daylight(ctx: Context, view: Rect) {
  // Strips of paper butt together. The join only shows where the light catches it.
  const strip = 262;
  for (let x = -strip * 4.5; x < view.x + view.w; x += strip) {
    ctx.fillStyle = black(0.13);
    ctx.fillRect(x, view.y, 1.2, view.h);
    ctx.fillStyle = white(0.16);
    ctx.fillRect(x + 1.2, view.y, 1.2, view.h);
  }

  const across = ctx.createLinearGradient(view.x, view.y, view.x + view.w, view.y + view.h * 0.55);
  across.addColorStop(0, white(0.1));
  across.addColorStop(0.3, black(0.06));
  across.addColorStop(1, black(0.36));
  ctx.fillStyle = across;
  ctx.fillRect(view.x, view.y, view.w, view.h);

  // Sun through a window out of sight on the left: two panes by three, leaning as they fall.
  soft(ctx, 9, () => {
    ctx.fillStyle = white(0.2);
    for (let column = 0; column < 2; column++) {
      for (let row = 0; row < 3; row++) {
        const x = -330 + column * 176;
        const y = -470 + row * 172 + column * 52;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 160, y + 47);
        ctx.lineTo(x + 160, y + 203);
        ctx.lineTo(x, y + 156);
        ctx.fill();
      }
    }
  });
}

function floorboards(ctx: Context, { x, w }: Rect, floor: number) {
  soft(ctx, 10, () => {
    ctx.fillStyle = black(0.25);
    ctx.fillRect(x - 40, floor - SKIRTING - 6, w + 80, 20);
  });
  const skirting = ctx.createLinearGradient(0, floor - SKIRTING, 0, floor);
  skirting.addColorStop(0, '#f4f5f4');
  skirting.addColorStop(0.16, '#d5d9d8');
  skirting.addColorStop(0.24, '#e6e9e8');
  skirting.addColorStop(1, '#cdd2d1');
  ctx.fillStyle = skirting;
  ctx.fillRect(x, floor - SKIRTING, w, SKIRTING);

  const boards = ctx.createLinearGradient(0, floor, 0, floor + FLOOR);
  boards.addColorStop(0, '#a9aeac');
  boards.addColorStop(1, '#c6cac8');
  ctx.fillStyle = boards;
  ctx.fillRect(x, floor, w, FLOOR + 2);
  ctx.strokeStyle = black(0.1);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  // They run towards you, so they fan out from the wall.
  for (let board = -16; board <= 16; board++) {
    ctx.moveTo(board * 74 + 20, floor);
    ctx.lineTo(board * 104 + 20, floor + FLOOR);
  }
  ctx.stroke();
  const shade = ctx.createLinearGradient(x, 0, x + w, 0);
  shade.addColorStop(0, white(0.14));
  shade.addColorStop(1, black(0.22));
  ctx.fillStyle = shade;
  ctx.fillRect(x, floor - SKIRTING, w, SKIRTING + FLOOR + 2);
  soft(ctx, 5, () => {
    ctx.fillStyle = black(0.3);
    ctx.fillRect(x - 40, floor - 1, w + 80, 8);
  });
}

// From here on, y = 0 is where the sideboard's legs meet the floor.
const TOP = -330;
const HALF = 322;
const DEPTH = 226;

function sideboard(ctx: Context) {
  const cabinet = roundRect(-HALF, TOP, HALF * 2, DEPTH, 5);
  castShadow(ctx, cabinet, 46, 12, 30, 0.34);
  castShadow(ctx, cabinet, 14, 6, 9, 0.3);
  soft(ctx, 9, () => {
    ctx.fillStyle = black(0.42);
    ctx.beginPath();
    ctx.ellipse(16, -2, HALF + 6, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * (HALF - 46), TOP + DEPTH - 4);
    ctx.lineTo(side * (HALF - 18), TOP + DEPTH - 4);
    ctx.lineTo(side * (HALF - 13), 0);
    ctx.lineTo(side * (HALF - 25), 0);
    ctx.fillStyle = side < 0 ? '#7d8382' : '#666c6b';
    ctx.fill();
  }

  const front = ctx.createLinearGradient(-HALF, TOP, HALF, TOP + DEPTH);
  front.addColorStop(0, '#dfe2e1');
  front.addColorStop(1, '#b3b9b7');
  ctx.fillStyle = front;
  ctx.fill(cabinet);
  grain(ctx, cabinet);
  const third = (HALF * 2 - 20) / 3;
  for (let i = 0; i < 3; i++) {
    const door = roundRect(-HALF + 10 + i * third + 2, TOP + 23, third - 4, 193, 2);
    ctx.save();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = black(0.42);
    ctx.stroke(door);
    ctx.translate(1.6, 1.8);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = white(0.5);
    ctx.stroke(door);
    ctx.restore();
  }
  for (const x of [-HALF + third - 12, -HALF + 2 * third - 12, -HALF + 2 * third + 32]) {
    const pull = roundRect(x, TOP + 92, 5, 42, 2.5);
    castShadow(ctx, pull, 4, 4, 3, 0.45);
    ctx.fillStyle = '#50575a';
    ctx.fill(pull);
  }
  // The top overhangs, and is the brightest thing on the front.
  const top = roundRect(-HALF - 6, TOP - 4, HALF * 2 + 12, 17, 3);
  castShadow(ctx, top, 2, 7, 5, 0.4);
  ctx.fillStyle = '#d4d8d6';
  ctx.fill(top);
  ctx.fillStyle = white(0.75);
  ctx.fillRect(-HALF - 4, TOP - 4, HALF * 2 + 8, 3);
}

function grain(ctx: Context, shape: Path2D) {
  const next = random(17);
  inside(ctx, shape, (cut) => {
    for (let i = 0; i < 46; i++) {
      const y = TOP + next() * DEPTH;
      cut.strokeStyle = next() > 0.5 ? black(0.05) : white(0.12);
      cut.lineWidth = 0.8 + next() * 2.4;
      cut.beginPath();
      cut.moveTo(-HALF, y);
      cut.bezierCurveTo(-HALF / 3, y + next() * 10 - 5, HALF / 3, y + next() * 10 - 5, HALF, y + next() * 8 - 4);
      cut.stroke();
    }
  });
}

function contact(ctx: Context, x: number, y: number, r: number) {
  soft(ctx, 4, () => {
    ctx.fillStyle = black(0.4);
    ctx.beginPath();
    ctx.ellipse(x + 6, y, r, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function lamp(ctx: Context, x: number, y: number) {
  const shade = new Path2D();
  shade.moveTo(x - 58, y - 262);
  shade.lineTo(x + 58, y - 262);
  shade.lineTo(x + 84, y - 148);
  shade.quadraticCurveTo(x, y - 141, x - 84, y - 148);
  shade.closePath();

  // It throws light up and down the wall, not sideways through the shade.
  for (const [from, to, spread] of [[y - 262, y - 560, 192], [y - 148, y + 10, 243]]) {
    const glow = ctx.createLinearGradient(0, from, 0, to);
    glow.addColorStop(0, 'rgba(255,248,234,0.62)');
    glow.addColorStop(0.5, 'rgba(255,248,234,0.2)');
    glow.addColorStop(1, 'rgba(255,248,234,0)');
    soft(ctx, 20, () => {
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.moveTo(x - 62, from);
      ctx.lineTo(x + 62, from);
      ctx.lineTo(x + spread, to);
      ctx.lineTo(x - spread, to);
      ctx.fill();
    });
  }

  contact(ctx, x, y, 48);
  ctx.fillStyle = '#6b7274';
  ctx.fillRect(x - 4, y - 160, 8, 70);
  const base = new Path2D();
  base.moveTo(x - 13, y - 104);
  base.bezierCurveTo(x - 16, y - 88, x - 47, y - 74, x - 47, y - 42);
  base.bezierCurveTo(x - 47, y - 14, x - 34, y, x - 26, y);
  base.lineTo(x + 26, y);
  base.bezierCurveTo(x + 34, y, x + 47, y - 14, x + 47, y - 42);
  base.bezierCurveTo(x + 47, y - 74, x + 16, y - 88, x + 13, y - 104);
  base.closePath();
  ctx.fillStyle = '#aeb5b5';
  ctx.fill(base);
  innerShade(ctx, base, -14, -6, 13, black(0.55));
  innerShade(ctx, base, 5, 4, 6, white(0.5));
  soft(ctx, 3, () => {
    ctx.fillStyle = white(0.8);
    ctx.beginPath();
    ctx.ellipse(x - 20, y - 56, 5, 13, 0.35, 0, Math.PI * 2);
    ctx.fill();
  });

  castShadow(ctx, shade, 12, 10, 14, 0.16);
  const lit = ctx.createRadialGradient(x, y - 196, 4, x, y - 200, 96);
  lit.addColorStop(0, '#fffdf7');
  lit.addColorStop(0.5, '#f6f1e6');
  lit.addColorStop(1, '#dcd8ce');
  ctx.fillStyle = lit;
  ctx.fill(shade);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(140,134,122,0.55)';
  ctx.beginPath();
  ctx.moveTo(x - 59, y - 258);
  ctx.lineTo(x + 59, y - 258);
  ctx.moveTo(x - 82, y - 152);
  ctx.quadraticCurveTo(x, y - 145, x + 82, y - 152);
  ctx.stroke();
}

function books(ctx: Context, x: number, y: number) {
  contact(ctx, x, y, 62);
  let foot = y;
  for (const { w, h, at, colour } of [
    { w: 132, h: 15, at: -2, colour: '#8d9493' },
    { w: 118, h: 12, at: 4, colour: '#e6e8e6' },
    { w: 104, h: 17, at: -5, colour: '#5d6466' },
  ]) {
    foot -= h;
    const book = roundRect(x - w / 2 + at, foot, w, h, 2);
    ctx.fillStyle = colour;
    ctx.fill(book);
    innerShade(ctx, book, 0, -3, 3, black(0.4));
    ctx.fillStyle = white(0.35);
    ctx.fillRect(x - w / 2 + at + 1, foot, w - 2, 1.6);
  }
}

function plant(ctx: Context, x: number, y: number) {
  const next = random(29);
  const rim = y - 78;
  // From the back of the clump to the front: how far each leans, and how tall it stands.
  const leaves = [[-34, 236], [30, 246], [-2, 262], [-78, 168], [74, 178], [-52, 204], [50, 208], [-96, 112], [94, 122], [14, 190], [-18, 176]].map(([lean, height]) => {
    const width = 15 + next() * 6;
    const middleX = x + lean * 0.42;
    const middleY = rim - height * 0.56;
    const tipX = x + lean * 1.5;
    const tipY = rim - height;
    const path = new Path2D();
    path.moveTo(x + lean * 0.12 - 3, rim + 8);
    path.bezierCurveTo(middleX - width * 0.6, middleY + height * 0.16, middleX - width, middleY - height * 0.12, tipX, tipY);
    path.bezierCurveTo(middleX + width * 1.5, middleY - height * 0.06, middleX + width * 0.9, middleY + height * 0.2, x + lean * 0.12 + 3, rim + 8);
    return { path, lean, height };
  });
  // All their shadows on the wall first, or each leaf would dirty the one behind.
  for (const { path } of leaves) castShadow(ctx, path, 30, 14, 11, 0.16);
  leaves.forEach(({ path, lean, height }, i) => {
    const grey = 84 + i * 7;
    ctx.fillStyle = `rgb(${grey},${grey + 8},${grey + 4})`;
    ctx.fill(path);
    innerShade(ctx, path, -5, -2, 5, black(0.4));
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = white(0.28);
    ctx.beginPath();
    ctx.moveTo(x + lean * 0.12, rim);
    ctx.quadraticCurveTo(x + lean * 0.5, rim - height * 0.52, x + lean * 1.46, rim - height * 0.95);
    ctx.stroke();
  });

  contact(ctx, x, y, 42);
  const pot = new Path2D();
  pot.moveTo(x - 50, rim);
  pot.lineTo(x + 50, rim);
  pot.lineTo(x + 39, y - 4);
  pot.quadraticCurveTo(x + 38, y, x + 34, y);
  pot.lineTo(x - 34, y);
  pot.quadraticCurveTo(x - 38, y, x - 39, y - 4);
  pot.closePath();
  ctx.fillStyle = '#eceeec';
  ctx.fill(pot);
  innerShade(ctx, pot, -20, -2, 18, black(0.45));
  ctx.beginPath();
  ctx.ellipse(x, rim, 50, 4.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = black(0.5);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f8f9f8';
  ctx.stroke();
}
