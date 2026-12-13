import type { Cell, ControlRect, GridSize, Layout, Point, Rect, Target, Tuning } from '../types';

/**
 * What the pointer is on. A head is never perfectly still, so everything here is a little sticky: once
 * on something, the pointer has to go clearly past its edge to leave.
 */

/** `hysteresis` and `margin` are in cells. Null when the point is nowhere near the tile. */
export function snapCell(
  p: Point,
  tile: Rect,
  size: GridSize,
  previous: Cell | null,
  { hysteresis, margin }: { hysteresis: number; margin: number },
): Cell | null {
  const across = ((p.x - tile.x) / tile.w) * size;
  const down = ((p.y - tile.y) / tile.h) * size;
  // Points a little outside count as the edge cell, so the edges are as easy to hit as the middle.
  if (across < -margin || down < -margin || across > size + margin || down > size + margin) return null;

  const along = (position: number, before: number | null) => {
    if (before !== null && position >= before - hysteresis && position <= before + 1 + hysteresis) return before;
    return Math.min(size - 1, Math.max(0, Math.floor(position)));
  };
  const column = along(across, previous === null ? null : previous % size);
  const row = along(down, previous === null ? null : Math.floor(previous / size));
  return row * size + column;
}

export function snapControl(p: Point, controls: readonly ControlRect[], previous: string | null, grow: number): ControlRect | null {
  const under = controls.find((c) => within(p, c.rect, 0)) ?? null;
  const before = controls.find((c) => c.key === previous);
  if (!before || under === before || !within(p, before.rect, grow)) return under;
  // Just past its edge. It only lets go once the point is well onto a neighbour.
  return under && within(p, under.rect, -grow) ? under : before;
}

/**
 * A pointer pushed against the edge of the window goes no further, which makes the edge the easiest place
 * of all to hit. So a control this close to it, as a share of the window, reaches all the way.
 */
const EDGE = 0.04;

function toEdge(rect: Rect, { width, height }: Layout): Rect {
  const near = EDGE * Math.min(width, height);
  const left = rect.x <= near ? 0 : rect.x;
  const top = rect.y <= near ? 0 : rect.y;
  const right = rect.x + rect.w >= width - near ? width : rect.x + rect.w;
  const bottom = rect.y + rect.h >= height - near ? height : rect.y + rect.h;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function pickTarget(
  p: Point,
  layout: Layout,
  size: GridSize,
  previous: Target,
  tuning: Pick<Tuning, 'cellHysteresis' | 'tileMargin' | 'controlGrow'>,
): Target {
  const controls = layout.controls.map((c) => ({ ...c, rect: toEdge(c.rect, layout) }));
  const control = snapControl(p, controls, previous.kind === 'control' ? previous.key : null, tuning.controlGrow);
  if (control) return { kind: 'control', key: control.key, id: control.id, arg: control.arg };
  if (layout.tile) {
    // The grid may have changed size since.
    const before = previous.kind === 'cell' && previous.cell < size * size ? previous.cell : null;
    const cell = snapCell(p, layout.tile, size, before, { hysteresis: tuning.cellHysteresis, margin: tuning.tileMargin });
    if (cell !== null) return { kind: 'cell', cell };
  }
  return { kind: 'rest' };
}

function within(p: Point, r: Rect, grow: number) {
  return p.x >= r.x - grow && p.x <= r.x + r.w + grow && p.y >= r.y - grow && p.y <= r.y + r.h + grow;
}
