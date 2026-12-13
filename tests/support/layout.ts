import { PALETTE_KEYS, RAIL, TABS, command, commandKey } from '../../src/core/commands';
import type { ControlRect, Layout, Rect } from '../../src/core/types';

const control = (key: string, rect: Rect): ControlRect => {
  const { id, arg } = command(key);
  return { key: commandKey(id, arg), id, arg, rect };
};

/** The editor as it is laid out in a 1280x720 window, close enough for testing how it handles. */
export const EDITOR: Layout = {
  width: 1280,
  height: 720,
  tile: { x: 184, y: 66, w: 560, h: 560 },
  controls: [
    ...RAIL.map((key, i) => control(key, { x: 8 + (i % 2) * 84, y: 66 + Math.floor(i / 2) * 80, w: 80, h: 76 })),
    ...TABS.map((key, i) => control(key, { x: 760 + i * 86, y: 66, w: 82, h: 64 })),
    ...PALETTE_KEYS.map((key, i) => control(key, { x: 8 + i * 105.5, y: 640, w: 101, h: 72 })),
    control('pause', { x: 1140, y: 4, w: 132, h: 52 }),
  ],
};

export const PAUSED: Layout = { ...EDITOR, tile: null, controls: [control('resume', { x: 280, y: 464, w: 720, h: 220 })] };

export const CONFIRM: Layout = {
  ...EDITOR,
  tile: null,
  controls: [control('no', { x: 258, y: 430, w: 380, h: 170 }), control('yes', { x: 642, y: 430, w: 380, h: 170 })],
};

export const GALLERY: Layout = {
  ...EDITOR,
  tile: null,
  controls: [
    control('back', { x: 24, y: 16, w: 160, h: 72 }),
    control('new', { x: 200, y: 16, w: 200, h: 72 }),
    ...Array.from({ length: 8 }, (_, i) => control(`open:${i + 1}`, { x: 24 + (i % 4) * 312, y: 110 + Math.floor(i / 4) * 300, w: 296, h: 284 })),
  ],
};

export const CALIBRATING: Layout = { ...EDITOR, tile: null, controls: [control('back', { x: 540, y: 620, w: 200, h: 72 })] };

export function centreOf(rect: Rect) {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}
