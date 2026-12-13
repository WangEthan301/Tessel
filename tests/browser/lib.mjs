// Shared by the browser tests: serves the production build with its real headers, and opens it in the
// installed Chrome with a stand-in webcam and microphone.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const LOCAL = join(dirname(fileURLToPath(import.meta.url)), '.local');
mkdirSync(LOCAL, { recursive: true });

export async function serveBuild() {
  const server = await preview({ root: ROOT, logLevel: 'silent' });
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

/** Opens Chrome. `camera` and `mic` are files standing in for the real devices. */
export async function openChrome({ camera, mic, headless = true, args = [], size = { width: 1280, height: 720 } } = {}) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      ...(camera ? [`--use-file-for-fake-video-capture=${camera}`] : []),
      ...(mic ? [`--use-file-for-fake-audio-capture=${mic}`] : []),
      ...args,
    ],
  });
  const context = await browser.newContext({ viewport: size, acceptDownloads: true });
  // Left alone, every fresh profile would start fetching Chrome's 60 MB speech pack.
  await context.addInitScript(() => {
    if (window.SpeechRecognition) Object.assign(window.SpeechRecognition, { available: async () => 'unavailable', install: async () => false });
  });
  return { browser, context };
}

/**
 * The stand-in portrait as a 1280x720 webcam recording in raw Y4M, which is what Chrome's fake camera
 * reads. `place(i, count)` says how far to move the picture on each frame, in pixels. The face is about
 * 168 px wide at scale 1, like someone sitting 85 cm from a laptop webcam.
 */
export async function portraitCamera(name = 'portrait', { count = 30, fps = 30, place = () => ({}) } = {}) {
  const out = join(LOCAL, `${name}.y4m`);
  if (existsSync(out)) return out;
  const photo = join(LOCAL, 'portrait.jpg');
  if (!existsSync(photo)) {
    throw new Error(`Missing ${photo}. Download it from https://storage.googleapis.com/mediapipe-assets/portrait.jpg`);
  }
  const W = 1280;
  const H = 720;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const file = openSync(out, 'w');
  try {
    const page = await browser.newPage();
    const src = `data:image/jpeg;base64,${readFileSync(photo).toString('base64')}`;
    writeSync(file, `YUV4MPEG2 W${W} H${H} F${fps}:1 Ip A1:1 C420jpeg\n`);
    for (let i = 0; i < count; i++) {
      const b64 = await page.evaluate(
        async ({ src, W, H, at }) => {
          const img = (window.img ??= await new Promise((ok, no) => {
            const el = new Image();
            el.onload = () => ok(el);
            el.onerror = no;
            el.src = src;
          }));
          const canvas = new OffscreenCanvas(W, H);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.fillStyle = '#b9bcc0';
          ctx.fillRect(0, 0, W, H);
          const h = H * at.scale;
          const w = (h * img.width) / img.height;
          ctx.drawImage(img, (W - w) / 2 + at.x, (H - h) / 2 + at.y, w, h);
          const { data } = ctx.getImageData(0, 0, W, H);
          const yuv = new Uint8Array((W * H * 3) / 2);
          let u = W * H;
          let v = u + (W * H) / 4;
          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              const p = (y * W + x) * 4;
              const r = data[p], g = data[p + 1], b = data[p + 2];
              yuv[y * W + x] = 0.299 * r + 0.587 * g + 0.114 * b;
              if (y % 2 === 0 && x % 2 === 0) {
                yuv[u++] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
                yuv[v++] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
              }
            }
          }
          let s = '';
          for (let k = 0; k < yuv.length; k += 32768) s += String.fromCharCode(...yuv.subarray(k, k + 32768));
          return btoa(s);
        },
        { src, W, H, at: { x: 0, y: 0, scale: 1, ...place(i, count) } },
      );
      writeSync(file, 'FRAME\n');
      writeSync(file, Buffer.from(b64, 'base64'));
    }
  } finally {
    closeSync(file);
    await browser.close();
  }
  return out;
}

export const percentile = (values, p) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
