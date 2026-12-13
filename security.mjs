/**
 * Tessel promises that video never leaves the computer. These headers make the browser enforce it:
 * the page and its workers may only contact the site they came from.
 *
 * They have to be real response headers rather than a <meta> tag, because the face tracker runs in a
 * worker, and a worker follows the policy on its own script's response, not the page's.
 *
 * vercel.json carries the same values; tests/unit/security.test.ts fails if they drift apart.
 */
export const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "connect-src 'self'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "style-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Permissions-Policy': 'camera=(self), microphone=(self), on-device-speech-recognition=(self)',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
