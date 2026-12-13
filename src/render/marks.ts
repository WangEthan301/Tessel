import type { App } from '../app/contract';
import { inkOn, PALETTE } from '../core/palette';
import { mirrored } from '../core/tile/symmetry';
import { floodRegion } from '../core/tile/tile';
import type { Cell, ColourId, GridSize, Rect, TileDoc } from '../core/types';
import { GUIDE_STRONG, INK } from './ink';
import type { Context } from './layers';
import { edge } from './paper';

const LIGHT = 'rgba(255,255,255,0.92)';

type Outline = 'plain' | 'dashed' | 'heavy' | 'hatched';

export interface Marks {
  /** `paper` is where the tile lies on this canvas, in device pixels. `ratio` is device pixels per CSS pixel. */
  draw(ctx: Context, paper: Rect, ratio: number): void;
}

export function createMarks(app: App): Marks {
  let region: { doc: TileDoc; cell: Cell; width: number; path: Path2D; hatch: Path2D } | null = null;

  /** Everything a fill from here would colour, reflections included. Worked out once for each cell. */
  function regionFrom(doc: TileDoc, cell: Cell, width: number, ratio: number) {
    if (region?.doc !== doc || region.cell !== cell || region.width !== width) {
      const cells = new Set(mirrored(cell, doc.size, doc.symmetry).flatMap((from) => floodRegion(doc.cells, doc.size, from, doc.repeat)));
      region = { doc, cell, width, path: borderOf(cells, doc.size, width), hatch: hatchOver(cells, doc.size, width, ratio) };
    }
    return region;
  }

  return {
    draw(ctx, paper, ratio) {
      ctx.resetTransform();
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.translate(paper.x, paper.y);
      const { doc, pointer, paint } = app.view();
      const { tool, colour } = app.ui();
      const room = Math.min(paper.x, paper.y);
      if (doc.symmetry !== 'off') drawAxes(ctx, doc, paper.w, room, ratio);
      const wanted = app.shell().prompt?.cell;
      if (wanted != null && doc.size === 16) drawBullseye(ctx, cellRect(wanted, doc.size, paper.w), ratio);

      if (pointer.target.kind !== 'cell' || (pointer.status !== 'ok' && pointer.status !== 'held')) return;
      const at = paint.phase === 'arming' && paint.ghost.length > 0 ? paint.ghost[0] : pointer.target.cell;
      // For one frame after the grid changes, the pointer can still be on a cell that has gone.
      if (at >= doc.cells.length) return;
      const style: Outline =
        paint.phase === 'arming' ? 'dashed' : paint.phase === 'painting' ? 'heavy' : paint.phase === 'blocked' && paint.reason === 'voice' ? 'hatched' : 'plain';

      if (tool === 'fill') {
        const { path, hatch } = regionFrom(doc, at, paper.w, ratio);
        drawHatch(ctx, hatch, ratio);
        strokeOutline(ctx, path, style === 'hatched' ? 'plain' : style, ratio);
      }
      const shown = tool === 'eraser' ? doc.ground : tool === 'swap' ? null : colour;
      mirrored(at, doc.size, doc.symmetry).forEach((cell, i) => {
        const rect = cellRect(cell, doc.size, paper.w);
        // Only the cell being pointed at gets the full outline, and the pointer's ring. Reflections are faint and
        // small, so it's plain which is which. Their colour isn't fainter: a mixture would be one nobody chose.
        ctx.globalAlpha = i === 0 ? 1 : 0.4;
        drawCell(ctx, rect, i === 0 || style === 'hatched' ? style : 'plain', ratio);
        ctx.globalAlpha = 1;
        if (shown !== null) drawDisc(ctx, rect, shown, tool === 'eraser', ratio, i === 0 ? 0.23 : 0.14);
      });
    },
  };
}

function cellRect(cell: Cell, size: GridSize, width: number): Rect {
  const x = edge(cell % size, size, width);
  const y = edge(Math.floor(cell / size), size, width);
  return { x, y, w: edge((cell % size) + 1, size, width) - x, h: edge(Math.floor(cell / size) + 1, size, width) - y };
}

function drawCell(ctx: Context, rect: Rect, style: Outline, ratio: number) {
  const path = new Path2D();
  path.rect(rect.x, rect.y, rect.w, rect.h);
  if (style === 'hatched') drawHatchedFrame(ctx, rect, ratio);
  strokeOutline(ctx, path, style, ratio);
}

/** Something to aim at, while practising or recording. Wide enough to find at a glance, and open in the middle. */
function drawBullseye(ctx: Context, { x, y, w, h }: Rect, ratio: number) {
  for (const reach of [0.85, 1.45]) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w * reach, 0, Math.PI * 2);
    ctx.lineWidth = 6 * ratio;
    ctx.strokeStyle = LIGHT;
    ctx.stroke();
    ctx.lineWidth = 3 * ratio;
    ctx.strokeStyle = GUIDE_STRONG;
    ctx.stroke();
  }
}

/** The colour about to go down. */
function drawDisc(ctx: Context, { x, y, w, h }: Rect, colour: ColourId, ring: boolean, ratio: number, size: number) {
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, w * size, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE[colour].hex;
  ctx.fill();
  if (!ring) return;
  // The eraser puts the ground colour back, so it would often be a disc nobody could see.
  ctx.lineWidth = ratio * 1.25;
  ctx.strokeStyle = inkOn(colour);
  ctx.stroke();
}

/** A dark line with a light one either side, so it reads on any colour. */
function strokeOutline(ctx: Context, path: Path2D, style: Outline, ratio: number) {
  const dark = (style === 'heavy' ? 3.5 : 1.75) * ratio;
  ctx.lineJoin = 'round';
  ctx.lineWidth = dark + 3 * ratio;
  ctx.strokeStyle = LIGHT;
  ctx.stroke(path);
  if (style === 'dashed') ctx.setLineDash([5 * ratio, 4 * ratio]);
  ctx.lineWidth = dark;
  ctx.strokeStyle = INK;
  ctx.stroke(path);
  ctx.setLineDash([]);
}

/** Barred like a closed road: what you hear is being taken as speech, so nothing will be painted. */
function drawHatchedFrame(ctx: Context, { x, y, w, h }: Rect, ratio: number) {
  const depth = 6 * ratio;
  ctx.save();
  const frame = new Path2D();
  frame.rect(x - depth, y - depth, w + 2 * depth, h + 2 * depth);
  ctx.fillStyle = LIGHT;
  const ringOnly = new Path2D(frame);
  ringOnly.rect(x, y, w, h);
  ctx.clip(ringOnly, 'evenodd');
  ctx.fill(frame);
  ctx.lineWidth = 2 * ratio;
  ctx.strokeStyle = INK;
  ctx.stroke(diagonals({ x: x - depth, y: y - depth, w: w + 2 * depth, h: h + 2 * depth }, 5.5 * ratio));
  ctx.restore();
}

function drawHatch(ctx: Context, hatch: Path2D, ratio: number) {
  ctx.save();
  ctx.lineWidth = 2.5 * ratio;
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.stroke(hatch);
  ctx.lineWidth = ratio;
  ctx.strokeStyle = 'rgba(31,38,41,0.5)';
  ctx.stroke(hatch);
  ctx.restore();
}

function diagonals({ x, y, w, h }: Rect, step: number): Path2D {
  const path = new Path2D();
  for (let along = step; along < w + h; along += step) {
    path.moveTo(x + Math.max(0, along - h), y + Math.min(h, along));
    path.lineTo(x + Math.min(w, along), y + Math.max(0, along - w));
  }
  return path;
}

/** Diagonal lines over a set of cells, continuous from one to the next. */
function hatchOver(cells: ReadonlySet<Cell>, size: GridSize, width: number, ratio: number): Path2D {
  const step = 9 * ratio;
  const path = new Path2D();
  for (const cell of cells) {
    const { x, y, w, h } = cellRect(cell, size, width);
    // Lines where x + y is a whole number of steps, whichever cell they are in.
    for (let sum = Math.ceil((x + y) / step) * step; sum < x + y + w + h; sum += step) {
      path.moveTo(Math.max(x, sum - y - h), Math.min(y + h, sum - x));
      path.lineTo(Math.min(x + w, sum - y), Math.max(y, sum - x - w));
    }
  }
  return path;
}

/** The line around a set of cells. A region that wraps round the tile is closed off at its edges. */
function borderOf(cells: ReadonlySet<Cell>, size: GridSize, width: number): Path2D {
  const path = new Path2D();
  const has = (col: number, row: number) => col >= 0 && row >= 0 && col < size && row < size && cells.has(row * size + col);
  for (const cell of cells) {
    const col = cell % size;
    const row = Math.floor(cell / size);
    const { x, y, w, h } = cellRect(cell, size, width);
    const side = (open: boolean, fromX: number, fromY: number, toX: number, toY: number) => {
      if (open) return;
      path.moveTo(fromX, fromY);
      path.lineTo(toX, toY);
    };
    side(has(col, row - 1), x, y, x + w, y);
    side(has(col, row + 1), x, y + h, x + w, y + h);
    side(has(col - 1, row), x, y, x, y + h);
    side(has(col + 1, row), x + w, y, x + w, y + h);
  }
  return path;
}

/** Mirror lines, drawn as draughtsmen draw a centre line, running out past the paper to a small cross. */
function drawAxes(ctx: Context, { symmetry }: TileDoc, width: number, room: number, ratio: number) {
  const over = Math.min(room * 0.8, 18 * ratio);
  const middle = width / 2;
  const tick = 5 * ratio;
  const line = new Path2D();
  const ticks = new Path2D();
  const axis = (point: (along: number, across: number) => [number, number]) => {
    line.moveTo(...point(-over + tick, 0));
    line.lineTo(...point(width + over - tick, 0));
    for (const end of [-over + tick, width + over - tick]) {
      ticks.moveTo(...point(end, -tick));
      ticks.lineTo(...point(end, tick));
      ticks.moveTo(...point(end - tick, 0));
      ticks.lineTo(...point(end + tick, 0));
      const [x, y] = point(end, 0);
      ticks.moveTo(x + tick * 0.55, y);
      ticks.arc(x, y, tick * 0.55, 0, Math.PI * 2);
    }
  };
  if (symmetry !== 'top-bottom') axis((along, across) => [middle + across, along]);
  if (symmetry !== 'left-right') axis((along, across) => [along, middle + across]);

  ctx.lineWidth = 3.5 * ratio;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.stroke(line);
  ctx.strokeStyle = GUIDE_STRONG;
  ctx.lineWidth = 1.25 * ratio;
  ctx.stroke(ticks);
  ctx.setLineDash([14 * ratio, 4 * ratio, 2 * ratio, 4 * ratio]);
  ctx.lineWidth = 1.5 * ratio;
  ctx.stroke(line);
  ctx.setLineDash([]);
}
