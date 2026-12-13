import type { RepeatType } from '../core/types';

/** How the tile at one place on the cloth is turned, and how far down it sits, in tiles. */
export interface Placement {
  drop: number;
  flipX: number;
  flipY: number;
}

/**
 * The same three repeats as core/tile/repeat.ts, for whole tiles instead of cells. The numbers in
 * between mean something too, so changing from one repeat to another can be shown as movement.
 */
export function placement(repeat: RepeatType, col: number, row: number): Placement {
  const oddCol = col % 2 !== 0;
  const oddRow = row % 2 !== 0;
  return {
    drop: repeat === 'half-drop' && oddCol ? 0.5 : 0,
    flipX: repeat === 'mirror' && oddCol ? -1 : 1,
    flipY: repeat === 'mirror' && oddRow ? -1 : 1,
  };
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** Arrives gently. */
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Mostly arriving, but without the jolt at the start. */
const setOff = (t: number) => easeOut(t ** 1.25);
/** Leaves and arrives gently. */
export const easeInOut = (t: number) => t * t * (3 - 2 * t);
/** How far `t` has got from `start` to `end`, from 0 to 1. */
export const during = (t: number, start: number, end: number) => clamp01((t - start) / (end - start));

/** One tile's part in the reveal: where it ends up, and when it comes out. */
export interface Arrival extends Placement {
  /** Centre, in tiles from the first one. */
  x: number;
  y: number;
  /** How far from the first tile. */
  distance: number;
  start: number;
}

const EACH_TAKES = 0.4;
const ALL_OUT_BY = 0.8;

/**
 * Every tile of the cloth, farthest first. They are drawn in that order because each slides out from
 * underneath the one nearer the middle. `reachX` and `reachY` say how far the cloth goes from the middle
 * of the first tile, in tiles.
 */
export function arrivals(repeat: RepeatType, reachX: number, reachY: number): Arrival[] {
  const cols = Math.ceil(reachX + 0.5);
  const rows = Math.ceil(reachY + 0.5) + 1;
  const tiles: Arrival[] = [];
  for (let col = -cols; col <= cols; col++) {
    for (let row = -rows; row <= rows; row++) {
      const place = placement(repeat, col, row);
      const y = row + place.drop;
      const onCloth = Math.abs(col) - 0.5 < reachX && Math.abs(y) - 0.5 < reachY;
      if (onCloth) tiles.push({ ...place, x: col, y, distance: Math.hypot(col, y), start: 0 });
    }
  }
  tiles.sort((a, b) => b.distance - a.distance);
  const farthest = Math.max(1, tiles[0].distance - 1);
  for (const tile of tiles) tile.start = (Math.max(0, tile.distance - 1) / farthest) * (ALL_OUT_BY - EACH_TAKES);
  return tiles;
}

/** How far out a tile has come at `t`, from 0 (hidden beneath its neighbour) to 1 (in place). */
export const arrived = (tile: Arrival, t: number) => setOff(during(t, tile.start, tile.start + EACH_TAKES));

/** A tile starts one step closer to the middle than it ends. This scales its position to match. */
export const reach = ({ distance }: Arrival, out: number) => (distance === 0 ? 0 : (distance - 1 + out) / distance);

/** The camera: 0 close up on one tile, 1 far enough back to see the cloth. */
export const pullBack = (t: number) => setOff(t);
