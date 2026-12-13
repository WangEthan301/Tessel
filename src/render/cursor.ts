import { type App, CONTROL_ATTRIBUTE } from '../app/contract';

/** Moves the pointer ring, and marks whichever control it is on. React never hears about either. */
export function createCursor(element: HTMLElement, app: App) {
  let aimed: HTMLElement | null = null;
  let transform = '';

  function aimAt(key: string | null) {
    if (key === null ? aimed === null : aimed?.isConnected && aimed.getAttribute(CONTROL_ATTRIBUTE) === key) return;
    if (aimed) {
      aimed.removeAttribute('data-aimed');
      aimed.style.removeProperty('--dwell');
    }
    aimed = key === null ? null : document.querySelector<HTMLElement>(`[${CONTROL_ATTRIBUTE}="${CSS.escape(key)}"]`);
    aimed?.setAttribute('data-aimed', '');
  }

  return {
    frame() {
      const { pointer, dwell, doc } = app.view();
      const { target, status } = pointer;
      const at = app.pointer();
      // On the tile the outlined cell is enough to go by, unless there are reflections that look just like it.
      const marked = target.kind === 'cell' && doc.symmetry === 'off';
      const hidden = status === 'none' || marked || app.ui().screen === 'calibration';
      const state = hidden ? 'hidden' : status;
      if (element.dataset.state !== state) element.dataset.state = state;
      element.toggleAttribute('data-pen', app.ui().penDown);
      const moved = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
      if (moved !== transform) element.style.transform = transform = moved;
      aimAt(target.kind === 'control' ? target.key : null);
      setDwell(element, dwell?.progress ?? 0);
      if (aimed) setDwell(aimed, dwell && target.kind === 'control' && dwell.key === target.key ? dwell.progress : 0);
    },
    dispose: () => aimAt(null),
  };
}

function setDwell(element: HTMLElement, progress: number) {
  const value = progress.toFixed(3);
  if (element.style.getPropertyValue('--dwell') !== value) element.style.setProperty('--dwell', value);
}
