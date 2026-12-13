import { CONTROL_ATTRIBUTE, TILE_ATTRIBUTE } from '../app/contract';
import { command } from '../core/commands';
import type { ControlRect, Layout, Rect } from '../core/types';

/** Marks a layer that has to be answered first. While there is one, nothing beneath it can be used. */
export const MODAL_ATTRIBUTE = 'data-modal';

export function measureLayout(): Layout {
  const modal = document.querySelector(`[${MODAL_ATTRIBUTE}]`);
  const tile = modal ? null : document.querySelector(`[${TILE_ATTRIBUTE}]`);
  const controls: ControlRect[] = [];
  for (const element of (modal ?? document).querySelectorAll(`[${CONTROL_ATTRIBUTE}]`)) {
    const rect = rectOf(element);
    if (rect.w === 0 || rect.h === 0) continue;
    const key = element.getAttribute(CONTROL_ATTRIBUTE)!;
    const { id, arg } = command(key);
    controls.push({ key, id, arg, rect });
  }
  return { width: window.innerWidth, height: window.innerHeight, tile: tile && rectOf(tile), controls };
}

function rectOf(element: Element): Rect {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, w: width, h: height };
}
