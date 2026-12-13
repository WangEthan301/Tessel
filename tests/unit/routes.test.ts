import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { addressOf, routeFor, routeOf, type Route } from '../../src/app/routes';

const ROUTES: Route[] = ['home', 'studio', 'calibrate', 'demo', 'mouse'];

test('the landing page is the root, and every address leads back to its own page', () => {
  expect(addressOf('home')).toBe('/');
  for (const route of ROUTES) expect(routeOf(addressOf(route))).toBe(route);
  expect(routeOf('/studio/')).toBe('studio');
  expect(routeOf('/nothing-here')).toBe('home');
});

test('the old way of asking still works, and is tidied up', () => {
  expect(routeOf('/', '?source=camera')).toBe('studio');
  expect(routeOf('/', '?source=demo')).toBe('demo');
  expect(routeOf('/', '?source=mouse&design=almost')).toBe('mouse');
  expect(addressOf('mouse', '?test&source=mouse&design=almost')).toBe('/mouse?test&design=almost');
  expect(addressOf('studio', '?source=camera')).toBe('/studio');
});

test('each screen has the right address', () => {
  expect(routeFor({ screen: 'home' }, { source: 'camera' })).toBe('home');
  expect(routeFor({ screen: 'home' }, { source: 'mouse' })).toBe('home');
  expect(routeFor({ screen: 'editor' }, { source: 'camera' })).toBe('studio');
  expect(routeFor({ screen: 'gallery' }, { source: 'mouse' })).toBe('mouse');
  expect(routeFor({ screen: 'calibration' }, { source: 'camera' })).toBe('calibrate');
  expect(routeFor({ screen: 'home' }, { source: 'demo' })).toBe('demo');
});

test('production serves the app at every address', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const served = new RegExp(`^${rewrites[0].source}$`);
  for (const route of ROUTES) if (route !== 'home') expect(addressOf(route)).toMatch(served);
  expect(rewrites[0].destination).toBe('/index.html');
});
