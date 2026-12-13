import type { UiState } from '../core/types';
import type { Shell } from './contract';

/** Every page has an address of its own, so it can be opened directly and the browser's Back button works. */
export type Route = 'home' | 'studio' | 'calibrate' | 'demo' | 'mouse';

const PATHS: Record<Route, string> = { home: '/', studio: '/studio', calibrate: '/calibrate', demo: '/demo', mouse: '/mouse' };

export const TITLES: Record<Route, string> = {
  home: 'Tessel: design fabric hands-free',
  studio: 'Studio - Tessel',
  calibrate: 'Calibrate - Tessel',
  demo: 'Demo - Tessel',
  mouse: 'Studio with a mouse - Tessel',
};

/** What an address asks for. `?source=` is how it used to be done, and still works. */
export function routeOf(pathname: string, search = ''): Route {
  const source = new URLSearchParams(search).get('source');
  if (source === 'camera') return 'studio';
  if (source === 'demo' || source === 'mouse') return source;
  const path = pathname.replace(/\/+$/, '') || '/';
  return (Object.keys(PATHS) as Route[]).find((route) => PATHS[route] === path) ?? 'home';
}

/** The page that is showing. */
export function routeFor({ screen }: Pick<UiState, 'screen'>, { source }: Pick<Shell, 'source'>): Route {
  if (source === 'demo') return 'demo';
  if (screen === 'home') return 'home';
  if (screen === 'calibration') return 'calibrate';
  return source === 'mouse' ? 'mouse' : 'studio';
}

/** The address of a page, keeping whatever else was asked for, such as `?design=almost`. */
export function addressOf(route: Route, search = ''): string {
  const asked = new URLSearchParams(search);
  asked.delete('source');
  const query = asked.toString().replace(/=(?=&|$)/g, '');
  return PATHS[route] + (query && `?${query}`);
}
