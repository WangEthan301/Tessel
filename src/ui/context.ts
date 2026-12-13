import { createContext, use, useSyncExternalStore } from 'react';
import type { App, Painter, Shell } from '../app/contract';
import type { UiState } from '../core/types';

export const Tessel = createContext<{ app: App; painter: Painter; subscribe: App['subscribe'] } | null>(null);

export function useTessel() {
  const tessel = use(Tessel);
  if (!tessel) throw new Error('Outside the interface');
  return tessel;
}

/**
 * One thing from the app's state. The component draws again only when that thing changes, so `pick` has
 * to return something that is already there rather than make a new object.
 */
export function useUi<T>(pick: (ui: UiState) => T): T {
  const { app, subscribe } = useTessel();
  return useSyncExternalStore(subscribe, () => pick(app.ui()));
}

export function useShell<T>(pick: (shell: Shell) => T): T {
  const { app, subscribe } = useTessel();
  return useSyncExternalStore(subscribe, () => pick(app.shell()));
}
