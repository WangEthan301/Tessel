import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { DEV_HEADERS, SECURITY_HEADERS } from '../../security.mjs';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));

test('production sends the same security headers that local checks run with', () => {
  const everywhere = vercel.headers.find((h: { source: string }) => h.source === '/(.*)');
  const sent = Object.fromEntries(everywhere.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
  expect(sent).toEqual(SECURITY_HEADERS);
});

const read = (headers: Record<string, string>) =>
  Object.fromEntries(headers['Content-Security-Policy'].split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

test('nothing but our own site may be contacted', () => {
  const policy = read(SECURITY_HEADERS);
  expect(policy['connect-src']).toEqual(["'self'"]);
  expect(policy['default-src']).toEqual(["'self'"]);
  expect(JSON.stringify(policy)).not.toMatch(/https?:|\*/);
});

test('nor while developing, apart from the socket for live reloading', () => {
  const policy = read(DEV_HEADERS);
  expect(policy['connect-src']).toEqual(["'self'", 'ws://localhost:*']);
  expect(JSON.stringify({ ...policy, 'connect-src': [] })).not.toMatch(/https?:|wss?:|\*/);
});

test('the face tracker stays on the last release that sends no usage data', () => {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  expect(lock.packages['node_modules/@mediapipe/tasks-vision'].version).toBe('0.10.35');
});
