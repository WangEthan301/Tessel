import { describe, expect, test } from 'vitest';
import { createFraming } from '../../src/core/head/framing';
import { createLeapGuard } from '../../src/core/head/leapGuard';
import { createPointerMap } from '../../src/core/head/mapper';
import { createMouthTip } from '../../src/core/head/mouthTip';
import { createOneEuro } from '../../src/core/head/oneEuro';
import { DEFAULT_TUNING } from '../../src/core/settings';
import { pickTarget, snapCell, snapControl } from '../../src/core/target/snap';
import type { GridSize, Target } from '../../src/core/types';
import { EDITOR } from '../support/layout';
import { mulberry32 } from '../support/performer';

const RANGE = { left: 15, right: 15, up: 10, down: 10 };
const screen = { width: EDITOR.width, height: EDITOR.height, tile: EDITOR.tile };
const tile = EDITOR.tile!;
const sticky = { hysteresis: 0.25, margin: 0.75 };

describe('smoothing', () => {
  test('a still head settles to a small fraction of its jitter, and a quick turn arrives within a tenth of a second', () => {
    const random = mulberry32(3);
    const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
    const still = createOneEuro();
    const out = Array.from({ length: 600 }, (_, i) => still.filter(0.25 * normal(), i * 33.3, DEFAULT_TUNING)).slice(60);
    const sd = Math.sqrt(out.reduce((a, v) => a + v * v, 0) / out.length);
    expect(sd).toBeLessThan(0.14);

    const turning = createOneEuro();
    const at = (ms: number) => Math.min(12, Math.max(0, (ms - 500) * 0.06)); // 60 degrees a second
    let lag = Infinity;
    for (let ms = 0; ms < 1500; ms += 33.3) if (turning.filter(at(ms), ms, DEFAULT_TUNING) >= 11 && lag === Infinity) lag = ms - (500 + 11 / 0.06);
    expect(lag).toBeLessThan(110);
  });

  test('the first value passes straight through, time never runs backwards, and a long gap starts afresh', () => {
    const f = createOneEuro();
    expect(f.filter(5, 100, DEFAULT_TUNING)).toBe(5);
    const second = f.filter(9, 133, DEFAULT_TUNING);
    expect(second).toBeGreaterThan(5);
    expect(second).toBeLessThan(9);
    expect(f.filter(50, 133, DEFAULT_TUNING)).toBe(second);
    expect(f.filter(50, 120, DEFAULT_TUNING)).toBe(second);
    expect(f.filter(-20, 700, DEFAULT_TUNING)).toBe(-20);
  });
});

describe('a head whose mouth opens', () => {
  const none = { yaw: 0, pitch: 0 };
  /** Feeds lips and measured angles through, frame by frame, as the engine does. */
  function follow(frames: { lips: number; yaw?: number; pitch?: number }[], rest = 0) {
    const tip = createMouthTip();
    let from = none;
    return frames.map(({ lips, yaw = 0, pitch = 0 }, i) => (from = tip.correct({ yaw, pitch }, { t: i * 33, lips, rest, tip: none, from, busy: false })));
  }

  test('seems to tip back, and is not believed', () => {
    const out = follow(Array.from({ length: 20 }, (_, i) => ({ lips: Math.min(0.12, i * 0.02), pitch: Math.min(3, i * 0.5) })));
    for (const { pitch } of out) expect(Math.abs(pitch)).toBeLessThan(1); // about a cell of a 16 by 16 grid
  });

  test('is followed exactly while the lips are still, together or resting apart', () => {
    for (const rest of [0, 0.1]) {
      const out = follow(Array.from({ length: 40 }, (_, i) => ({ lips: rest + 0.004 * Math.sin(i), yaw: i / 3, pitch: i / 5 })), rest);
      out.forEach(({ yaw, pitch }, i) => expect([yaw, pitch]).toEqual([expect.closeTo(i / 3, 6), expect.closeTo(i / 5, 6)]));
    }
  });

  test('is followed when it goes further than a mouth could explain', () => {
    const out = follow(Array.from({ length: 40 }, (_, i) => ({ lips: i % 6 < 3 ? 0.08 : 0.01, yaw: i / 2, pitch: -i / 4 })));
    expect(out[39].yaw).toBeGreaterThan(18);
    expect(out[39].pitch).toBeLessThan(-9);
  });
});

describe('leaps', () => {
  const still = (yaw = 0, pitch = 0) => ({ yaw, pitch });

  test('that last a single frame are never believed', () => {
    const guard = createLeapGuard();
    for (let i = 0; i < 200; i++) {
      const wrong = i > 0 && i % 7 === 0;
      expect(guard.believes(wrong ? still(i % 2 ? 6 : -5, 4) : still(0.2 * Math.sin(i)), i * 33)).toBe(!wrong);
    }
  });

  test('are believed as soon as a second frame agrees', () => {
    const guard = createLeapGuard();
    guard.believes(still(), 0);
    guard.believes(still(), 33);
    expect(guard.believes(still(8), 66)).toBe(false);
    expect(guard.believes(still(8.5), 99)).toBe(true);
    expect(guard.believes(still(8.4), 132)).toBe(true);
  });

  test('are not what a brisk turn looks like, or coming back into view', () => {
    const guard = createLeapGuard();
    // To 150 degrees a second within a fifth of a second, which is as fast as a neck will go in comfort.
    let yaw = 0;
    let held = 0;
    for (let i = 0; i < 20; i++) {
      yaw += 33 * 0.15 * Math.min(1, i / 6) * (i < 10 ? 1 : 0);
      if (!guard.believes(still(yaw), i * 33)) held++;
    }
    expect(yaw).toBeGreaterThan(25);
    expect(held).toBeLessThanOrEqual(1); // stopping dead may be doubted, for one frame
    expect(guard.believes(still(-20), 20 * 33 + 400)).toBe(true);
  });
});

describe('from head to screen', () => {
  const map = createPointerMap(screen, RANGE, DEFAULT_TUNING);

  test('straight ahead is the middle of the tile, and the ends of the range are the edges of the screen', () => {
    expect(map.toScreen({ yaw: 0, pitch: 0 })).toEqual({ x: tile.x + tile.w / 2, y: tile.y + tile.h / 2 });
    const near = map.toScreen({ yaw: -15, pitch: 10 });
    expect([near.x, near.y].map(Math.round)).toEqual([0, 0]);
    const far = map.toScreen({ yaw: 15, pitch: -10 });
    expect(far.x).toBeCloseTo(1280, 6);
    expect(far.y).toBeCloseTo(720, 6);
    expect(map.toScreen({ yaw: -80, pitch: 80 })).toEqual({ x: 0, y: 0 });
  });

  test('never reverses or jumps', () => {
    let before = map.toScreen({ yaw: -15, pitch: -10 });
    for (let i = 1; i <= 3000; i++) {
      const now = map.toScreen({ yaw: -15 + i * 0.01, pitch: -10 + (i * 20) / 3000 });
      expect(now.x).toBeGreaterThan(before.x);
      expect(now.y).toBeLessThan(before.y);
      expect(now.x - before.x).toBeLessThan(2.5);
      before = now;
    }
  });

  test('works backwards from anywhere on screen', () => {
    for (let x = 0; x <= 1280; x += 64) {
      for (let y = 0; y <= 720; y += 40) {
        const back = map.toScreen(map.toAngles({ x, y }));
        expect(back.x).toBeCloseTo(x, 6);
        expect(back.y).toBeCloseTo(y, 6);
      }
    }
  });

  test('a cell of a 16 by 16 grid takes about a degree to cross', () => {
    expect(map.degreesPerCell(16)).toBeGreaterThan(0.9);
    expect(map.degreesPerCell(16)).toBeLessThan(1.2);
    expect(map.degreesPerCell(8)).toBeCloseTo(2 * map.degreesPerCell(16), 9);
  });

  test('reach passes 1 exactly at the edge of the range, in whichever direction is furthest out', () => {
    expect(map.reach({ yaw: 0, pitch: 0 })).toBe(0);
    expect(map.reach({ yaw: 15, pitch: 2 })).toBe(1);
    expect(map.reach({ yaw: -3, pitch: -14 })).toBeCloseTo(1.4, 9);
  });

  test('copes with a tile that touches an edge, and with no tile', () => {
    const flush = createPointerMap({ width: 800, height: 600, tile: { x: 0, y: 0, w: 600, h: 600 } }, RANGE, DEFAULT_TUNING);
    expect(flush.toScreen({ yaw: -15, pitch: 0 }).x).toBeCloseTo(0, 6);
    expect(flush.toScreen({ yaw: 0, pitch: 10 }).y).toBeCloseTo(0, 6);
    expect(flush.toScreen({ yaw: 15, pitch: 0 }).x).toBeCloseTo(800, 6);
    const none = createPointerMap({ width: 800, height: 600, tile: null }, RANGE, DEFAULT_TUNING);
    expect(none.toScreen({ yaw: 0, pitch: 0 })).toEqual({ x: 400, y: 300 });
    expect(none.toScreen({ yaw: 7.5, pitch: 0 }).x).toBeCloseTo(600, 6);
  });
});

describe('snapping', () => {
  const middle = (row: number, column: number, size: number) => ({ x: tile.x + ((column + 0.5) * tile.w) / size, y: tile.y + ((row + 0.5) * tile.h) / size });

  test('finds every cell at every size', () => {
    for (const size of [8, 12, 16, 24] as GridSize[]) {
      for (let cell = 0; cell < size * size; cell++) expect(snapCell(middle(Math.floor(cell / size), cell % size, size), tile, size, null, sticky)).toBe(cell);
    }
  });

  test('stays put until clearly past the edge, separately across and down', () => {
    const from = 5 * 16 + 5;
    const edge = (over: number) => ({ x: tile.x + (6 + over) * 35, y: tile.y + 5.5 * 35 });
    expect(snapCell(edge(0.2), tile, 16, from, sticky)).toBe(from);
    expect(snapCell(edge(0.3), tile, 16, from, sticky)).toBe(from + 1);
    expect(snapCell({ x: tile.x + 6.3 * 35, y: tile.y + 6.2 * 35 }, tile, 16, from, sticky)).toBe(from + 1);
  });

  test('jitter across a border moves the highlight once, not back and forth', () => {
    const random = mulberry32(8);
    let cell = snapCell(middle(5, 5, 16), tile, 16, null, sticky);
    let moves = 0;
    for (let i = 0; i < 500; i++) {
      const next = snapCell({ x: tile.x + (6 + 0.4 * (random() - 0.5)) * 35, y: tile.y + 5.5 * 35 }, tile, 16, cell, sticky);
      if (next !== cell) moves++;
      cell = next;
    }
    expect(moves).toBeLessThanOrEqual(1);
  });

  test('a little outside still counts as the edge cell, and further out is off the tile', () => {
    expect(snapCell({ x: tile.x - 20, y: tile.y + 10 }, tile, 16, null, sticky)).toBe(0);
    expect(snapCell({ x: tile.x - 30, y: tile.y + 10 }, tile, 16, null, sticky)).toBeNull();
  });

  test('a control keeps the pointer a little past its edge, but gives way once well onto its neighbour', () => {
    const [paint, eraser] = EDITOR.controls;
    const y = paint.rect.y + 30;
    expect(snapControl({ x: paint.rect.x + paint.rect.w + 8, y }, EDITOR.controls, 'paint', 12)?.key).toBe('paint');
    expect(snapControl({ x: eraser.rect.x + 14, y }, EDITOR.controls, 'paint', 12)?.key).toBe('eraser');
    expect(snapControl({ x: 900, y: 400 }, EDITOR.controls, 'paint', 12)).toBeNull();
  });

  test('holding still for five seconds never flickers, with realistic jitter', () => {
    const map = createPointerMap(screen, RANGE, DEFAULT_TUNING);
    for (let seed = 0; seed < 30; seed++) {
      const random = mulberry32(seed);
      const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
      const cell = Math.floor(random() * 256);
      const aim = map.toAngles(middle(Math.floor(cell / 16), cell % 16, 16));
      const a = createOneEuro(), b = createOneEuro();
      let target: Target = { kind: 'rest' };
      const seen = new Set<string>();
      for (let t = 0; t < 5000; t += 33.3) {
        const angles = { yaw: a.filter(aim.yaw + 0.25 * normal(), t, DEFAULT_TUNING), pitch: b.filter(aim.pitch + 0.25 * normal(), t, DEFAULT_TUNING) };
        target = pickTarget(map.toScreen(angles), EDITOR, 16, target, DEFAULT_TUNING);
        if (t > 300) seen.add(JSON.stringify(target));
      }
      expect([...seen]).toEqual([JSON.stringify({ kind: 'cell', cell })]);
    }
  });

  test('a cell from a bigger grid is forgotten when the grid shrinks', () => {
    const target = pickTarget(middle(7, 7, 8), EDITOR, 8, { kind: 'cell', cell: 570 }, DEFAULT_TUNING);
    expect(target).toEqual({ kind: 'cell', cell: 63 });
  });
});

describe('the window that follows the face', () => {
  const centreOf = (crop: { x: number; size: number }) => (crop.x + crop.size / 2) / 1280;

  test('keeps the face near its middle, and never moves fast enough to lose it', () => {
    const framing = createFraming();
    let before = framing.next(1280, 720);
    for (let i = 0; i < 300; i++) {
      const face = 0.5 + 0.2 * Math.sin(i / 40);
      framing.saw(face);
      const crop = framing.next(1280, 720);
      expect(Math.abs(crop.x - before.x)).toBeLessThanOrEqual(26);
      expect(Math.abs(face - centreOf(crop)) * 1280).toBeLessThan(0.5 * 720 - 90);
      before = crop;
    }
  });

  test('searches the whole picture when there is no face, and stays inside it', () => {
    const framing = createFraming();
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      framing.saw(null);
      const { x, y, size } = framing.next(1280, 720);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + size).toBeLessThanOrEqual(1280);
      expect([y, size]).toEqual([0, 720]);
      seen.add(x);
    }
    expect(seen).toEqual(new Set([280, 0, 560]));
  });
});
