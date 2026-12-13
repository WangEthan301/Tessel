// Draws every scene, size and state, and saves a picture of each to look at.
//   node tests/browser/render/shots.mjs <folder> [part of a name ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { openChrome, ROOT } from '../lib.mjs';

const [out, ...only] = process.argv.slice(2);
if (!out) throw new Error('Say which folder to save the pictures in');
mkdirSync(out, { recursive: true });
const wanted = (name) => only.length === 0 || only.some((part) => name.includes(part));

const SCENES = ['tile', 'fabric', 'tote', 'phone', 'cushion', 'wallpaper'];
const SIZES = [
  { width: 512, height: 500, ratio: 1 },
  { width: 512, height: 500, ratio: 1.5 },
  { width: 1000, height: 900, ratio: 1 },
  { width: 1000, height: 900, ratio: 1.5 },
];

// Its own cache and no reloading, so it can run while someone else is working on the app.
const server = await createServer({
  root: ROOT,
  logLevel: 'warn',
  cacheDir: join(tmpdir(), 'tessel-render-vite'),
  server: { port: 5181, strictPort: true, hmr: false, watch: null },
});
await server.listen();
const { browser } = await openChrome();

async function open({ width, height, ratio }) {
  const context = await browser.newContext({ viewport: { width: 1720, height: 1500 }, deviceScaleFactor: ratio });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error(error.message));
  page.on('console', (message) => message.type() === 'error' && console.error(message.text()));
  await page.goto(`http://localhost:5181/tests/browser/render/index.html?w=${width}&h=${height}`);
  await page.waitForFunction(() => window.stage && document.fonts.status === 'loaded');
  const show = (patch) => page.evaluate((p) => window.stage.show(p), patch);
  const shoot = async (name, target) => {
    await page.locator(target).screenshot({ path: join(out, `${name}.png`) });
    console.log(name);
  };
  return { page, show, shoot, close: () => context.close() };
}

try {
  for (const size of SIZES) {
    const label = `${size.width}x${size.height}@${size.ratio}`;
    const { page, show, shoot, close } = await open(size);
    for (const scene of SCENES) {
      for (const doc of ['flower', 'star', 'plain']) {
        const name = `${scene}-${doc}-${label}`;
        if (!wanted(name)) continue;
        await show({ doc, ui: { preview: scene } });
        await page.waitForTimeout(300);
        await shoot(name, '#preview');
      }
    }
    if (wanted(`timing-${label}`)) {
      for (const scene of SCENES) {
        await show({ doc: 'star', ui: { preview: scene } });
        await page.waitForTimeout(400);
        const [still, painting] = await page.evaluate(async () => [await window.stage.timeRedraw(false), await window.stage.timeRedraw(true)]);
        console.log(`timing-${label}`, scene, 'still', JSON.stringify(still), 'painting', JSON.stringify(painting));
      }
    }
    await close();
  }

  const { page, show, shoot, close } = await open(SIZES[1]);

  if (wanted('reveal')) {
    for (const doc of ['flower', 'star']) {
      await show({ doc, clock: 0, ui: { preview: 'tile', previewSince: 0 } });
      await show({ clock: 1000 });
      await show({ clock: 1000, ui: { preview: 'fabric', previewSince: 1000 } });
      for (const ms of [0, 60, 120, 200, 280, 360, 450, 540, 640, 740, 840, 899, 900]) {
        await show({ clock: 1000 + ms });
        await shoot(`reveal-${doc}-${String(ms).padStart(3, '0')}`, '#preview');
      }
    }
    await show({ clock: null });
  }

  if (wanted('slide')) {
    await show({ doc: 'diamonds', clock: 0, ui: { preview: 'fabric' } });
    let at = 5000;
    for (const repeat of ['half-drop', 'mirror', 'straight']) {
      await show({ clock: at });
      await show({ doc: { repeat } });
      for (const ms of [100, 200, 300, 400]) {
        await show({ clock: at + ms });
        await shoot(`slide-${repeat}-${ms}`, '#preview');
      }
      at += 1000;
    }
    await show({ clock: null });
  }

  if (wanted('marks')) {
    const over = (cell) => ({ pointer: { x: 0, y: 0, target: { kind: 'cell', cell }, status: 'ok' } });
    const closed = { phase: 'closed' };
    const states = {
      hover: { doc: 'flower', ui: { tool: 'paint' }, view: { ...over(38), paint: closed } },
      mirrored: { doc: { symmetry: 'both' }, view: over(38) },
      arming: { view: { paint: { phase: 'arming', since: 0, ghost: [38] } } },
      painting: { view: { paint: { phase: 'painting', since: 0 } } },
      blocked: { view: { paint: { phase: 'blocked', reason: 'voice' } } },
      eraser: { ui: { tool: 'eraser' }, view: { paint: closed } },
      fill: { doc: 'flower', ui: { tool: 'fill' }, view: over(100) },
      'fill-ground': { view: over(0) },
      star: { doc: 'star', ui: { tool: 'paint' }, view: over(200) },
      'star-mirrored': { doc: { symmetry: 'left-right' } },
      lost: { view: { pointer: { ...over(38).pointer, status: 'lost' } } },
    };
    for (const [name, patch] of Object.entries(states)) {
      await show(patch);
      await shoot(`marks-${name}`, '#marks');
    }
    // Every colour of the palette, so the ruling can be judged on each.
    await show({ doc: { size: 12, symmetry: 'off', cells: Uint8Array.from({ length: 144 }, (_, i) => Math.floor((i % 12) / 3) + 4 * Math.floor(i / 48)) } });
    await shoot('marks-ruling', '#marks');
    await page.evaluate(() => window.stage.face());
    await shoot('marks-mesh', '#mesh');
  }

  if (wanted('cards')) await shoot('cards', '#cards');

  if (wanted('export')) {
    await show({ doc: 'flower' });
    const { name, took, bytes } = await page.evaluate(() => window.stage.buildExport());
    writeFileSync(join(out, name), Buffer.from(bytes, 'base64'));
    console.log(name, `${Math.round(took)} ms`, `${(bytes.length * 0.75e-6).toFixed(1)} MB`);
  }
  await close();
} finally {
  await browser.close();
  await server.close();
}
