// Checks the production build in the installed Chrome: privacy, the camera, painting, the demo, export and
// how every screen is laid out. Leaves screenshots in tests/browser/.local/shots.
//   npm run test:browser            everything
//   node tests/browser/run.mjs demo  just the checks whose names contain "demo", on the last build
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { LOCAL, openChrome, percentile, portraitCamera, serveBuild } from './lib.mjs';

const SHOTS = join(LOCAL, 'shots');
mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2];
const server = await serveBuild();
const results = [];

function expect(actual, wanted, what) {
  const [a, w] = [JSON.stringify(actual), JSON.stringify(wanted)];
  if (a !== w) throw new Error(`${what}: expected ${w}, got ${a}`);
}
function ok(condition, what) {
  if (!condition) throw new Error(what);
}

/** `tolerate` is for a check that provokes a refusal on purpose. */
async function check(name, { tolerate, ...options }, work) {
  if (only && !name.includes(only)) return;
  const { browser, context } = await openChrome(options);
  const page = await context.newPage();
  const outside = [];
  const errors = [];
  context.on('request', (r) => {
    if (!r.url().startsWith(server.url) && !/^(data|blob):/.test(r.url())) outside.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // MediaPipe reports ordinary progress as errors.
    if (m.type() === 'error' && !/^(INFO|[IW]\d{4})/.test(m.text())) errors.push(m.text());
  });
  const began = Date.now();
  try {
    const notes = await work(page, context);
    const unexpected = (list) => list.filter((line) => !tolerate?.test(line));
    expect(unexpected(outside), [], 'requests to other sites');
    expect(unexpected(errors), [], 'errors in the console');
    results.push(true);
    console.log(`  ok    ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)${notes ? `\n          ${notes}` : ''}`);
  } catch (error) {
    results.push(false);
    await page.screenshot({ path: join(SHOTS, `failed-${name.replaceAll(/\W+/g, '-')}.png`) }).catch(() => {});
    console.log(`  FAIL  ${name}\n          ${error.message.split('\n').slice(0, 6).join('\n          ')}`);
  } finally {
    await browser.close();
  }
}

const open = async (page, query = '') => {
  await page.goto(`${server.url}?test${query}`);
  await page.waitForFunction(() => window.tessel);
};
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const control = (page, key) => page.locator(`[data-control="${key}"]`).first();
/** The middle of a cell, in page pixels. */
const cell = (page, row, column) =>
  page.evaluate(([r, c]) => {
    const box = document.querySelector('[data-tile]').getBoundingClientRect();
    const n = window.tessel.view().doc.size;
    return { x: box.x + ((c + 0.5) * box.width) / n, y: box.y + ((r + 0.5) * box.height) / n };
  }, [row, column]);
async function paint(page, ...cells) {
  for (const [i, at] of cells.entries()) {
    const { x, y } = await cell(page, ...at);
    await page.mouse.move(x, y, { steps: i ? 6 : 1 });
    if (!i) await page.mouse.down();
  }
  await page.mouse.up();
}
const colourAt = (page, row, column) => page.evaluate(([r, c]) => { const { doc } = window.tessel.view(); return doc.cells[r * doc.size + c]; }, [row, column]);

const camera = await portraitCamera();

await check('privacy: nothing can reach another site, not even the face tracker', { camera, tolerate: /example\.com/ }, async (page) => {
  await open(page, '&source=camera');
  await page.waitForFunction(() => window.tessel.shell().camera === 'live', null, { timeout: 40_000 });
  const tryOut = () => fetch('https://example.com/').then(() => 'reached it', () => 'blocked');
  expect(await page.evaluate(tryOut), 'blocked', 'the page');
  const [worker] = page.workers();
  ok(worker, 'the tracker should be running in a worker');
  expect(await worker.evaluate(tryOut), 'blocked', 'the tracker');
});

await check('camera: finds the face, then starts calibrating someone new', { camera }, async (page) => {
  await open(page);
  await shot(page, 'welcome');
  await page.getByRole('button', { name: 'Start with my camera' }).click();
  await page.waitForFunction(() => window.tessel.view().ui.screen === 'calibration', null, { timeout: 40_000 });
  await page.waitForTimeout(400);
  await shot(page, 'calibration');
  await page.waitForTimeout(3000);
  const stats = await page.evaluate(() => window.tessel.stats());
  ok(stats.fps >= 24, `only ${stats.fps.toFixed(1)} frames a second`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.tessel.view().ui.screen === 'editor');
  await page.waitForTimeout(400);
  await shot(page, 'editor-camera');
  return `${stats.fps.toFixed(1)} fps on the ${stats.delegate}, ${stats.inferMs.toFixed(0)} ms a frame, camera to cursor ${stats.latencyP50.toFixed(0)} ms (95%: ${stats.latencyP95.toFixed(0)} ms)`;
});

await check('mouse: drawing, mirroring, the reveal and every product', {}, async (page) => {
  await open(page);
  await page.getByRole('button', { name: 'Use a mouse' }).click();
  await page.waitForSelector('[data-tile]');
  await page.keyboard.press('Shift+Digit4');
  expect(await page.evaluate(() => window.tessel.ui().symmetry), 'both', 'mirroring');
  await control(page, 'colour:teal').click();
  await paint(page, [3, 3], [3, 6], [6, 6]);
  for (const at of [[3, 3], [3, 5], [6, 6], [3, 12], [12, 3], [12, 12]]) expect(await colourAt(page, ...at), 8, `cell ${at}`);
  await control(page, 'colour:coral').click();
  await control(page, 'fill').click();
  await paint(page, [7, 7]);
  expect(await colourAt(page, 8, 8), 3, 'the filled middle');
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(250);
  await shot(page, 'reveal');
  await page.waitForTimeout(1100);
  for (const [name, key] of [['single', 'preview:tile'], ['fabric', 'preview:fabric'], ['tote', 'preview:tote'], ['phone', 'preview:phone'], ['cushion', 'preview:cushion'], ['wallpaper', 'preview:wallpaper']]) {
    await control(page, key).click();
    await page.mouse.move(700, 30);
    await page.waitForTimeout(700);
    await shot(page, `product-${name}`);
  }
  await page.keyboard.press('KeyZ');
  expect(await colourAt(page, 8, 8), 1, 'the middle after undo');
});

await check('saving: a reload brings the design back, and the gallery has it', {}, async (page) => {
  await open(page, '&source=mouse');
  await page.waitForSelector('[data-tile]');
  await paint(page, [2, 2], [2, 9]);
  await page.reload();
  await page.waitForSelector('[data-tile]');
  expect(await colourAt(page, 2, 5), 3, 'a painted cell after reloading');
  await control(page, 'gallery').click();
  await page.waitForSelector('[data-control="open:1"]');
  await page.waitForTimeout(500);
  await shot(page, 'gallery');
  await control(page, 'open:2').click();
  await page.waitForSelector('[data-tile]');
  const id = await page.evaluate(() => window.tessel.view().doc.id);
  ok(!id.startsWith('classic-'), 'opening a classic pattern should give a copy');
});

await check('export: one zip, with a tile that prints at the size it says', {}, async (page) => {
  await open(page, '&source=mouse');
  await page.waitForSelector('[data-tile]');
  await paint(page, [2, 2], [13, 13]);
  const save = async () => {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.keyboard.press('KeyX')]);
    return { name: download.suggestedFilename(), data: new Uint8Array(readFileSync(await download.path())) };
  };
  const began = Date.now();
  const { name, data } = await save();
  const took = Date.now() - began;
  expect(name, 'coral-on-cream.zip', 'the file name');
  const files = unzipSync(data);
  const names = Object.keys(files).sort();
  for (const wanted of ['tile.png', 'tile.svg', 'design.tessel.json']) ok(names.includes(wanted), `${wanted} is missing from ${names}`);
  const png = Buffer.from(files['tile.png']);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 1200], 'tile.png in pixels');
  const phys = png.indexOf('pHYs');
  ok(phys > 0, 'tile.png does not say how big it prints');
  expect(Math.round(1200 / (png.readUInt32BE(phys + 4) * 0.0254)), 8, 'tile.png in inches');
  ok(strFromU8(files['tile.svg']).startsWith('<svg'), 'tile.svg is not an SVG');
  for (const [file, bytes] of Object.entries(files)) {
    if (/\.(png|jpe?g)$/.test(file)) writeFileSync(join(SHOTS, `export-${file.replaceAll('/', '-')}`), bytes);
  }
  await page.waitForFunction(() => !window.tessel.shell().exporting);
  await save(); // and again straight away
  return `${names.length} files, ${(data.length / 1e6).toFixed(1)} MB, in ${took} ms`;
});

await check('demo: plays through to the end, always marked as a replay', {}, async (page) => {
  await open(page);
  await page.getByRole('button', { name: 'Watch a demo' }).click();
  await page.waitForFunction(() => window.tessel.shell().replaying);
  // How steadily the screen keeps up while everything is moving.
  await page.evaluate(() => {
    window.gaps = [];
    let before = performance.now();
    const tick = (now) => { window.gaps.push(now - before); before = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  for (const [at, name] of [[9000, 'drawing'], [22_000, 'nearly'], [30_500, 'cloth'], [38_500, 'tote'], [51_500, 'swapped'], [59_500, 'wallpaper']]) {
    await page.waitForFunction((t) => window.tessel.view().t >= t || !window.tessel.shell().replaying, at, { timeout: 60_000 });
    ok(await page.getByText('REPLAY').first().isVisible(), `not marked as a replay at ${at} ms`);
    await shot(page, `demo-${name}`);
  }
  const gaps = await page.evaluate(() => window.gaps);
  await page.waitForFunction(() => !window.tessel.shell().replaying, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.tessel.shell().stage), 'welcome', 'afterwards');
  return `frame gaps: 50% ${percentile(gaps, 50).toFixed(1)} ms, 95% ${percentile(gaps, 95).toFixed(1)} ms, worst ${Math.max(...gaps).toFixed(0)} ms`;
});

for (const [width, height] of [[1280, 720], [1280, 632], [1024, 600], [1920, 1080]]) {
  await check(`layout at ${width}x${height}: every control is on screen, big enough and clear of the others`, { size: { width, height } }, async (page) => {
    await open(page, '&source=mouse');
    await page.waitForSelector('[data-tile]');
    const problems = [];
    const inspect = async (screen) => {
      await page.waitForTimeout(250);
      const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-control]')].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(); return { key: e.dataset.control, x: r.x, y: r.y, w: r.width, h: r.height }; }));
      ok(boxes.length > 0, `no controls on the ${screen}`);
      const unit = Math.max(0.8, Math.min(width / 1280, height / 720));
      for (const b of boxes) {
        if (b.x < -1 || b.y < -1 || b.x + b.w > width + 1 || b.y + b.h > height + 1) problems.push(`${screen}: ${b.key} goes off the screen`);
        if (b.w < 72 * unit || b.h < 48 * unit) problems.push(`${screen}: ${b.key} is only ${b.w.toFixed(0)}x${b.h.toFixed(0)}`);
        for (const o of boxes) {
          if (o.key <= b.key) continue;
          const across = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x);
          const down = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
          if (across > 2 && down > 2) problems.push(`${screen}: ${b.key} overlaps ${o.key}`);
        }
      }
      const scrolls = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1);
      if (scrolls) problems.push(`${screen}: the page scrolls`);
    };
    await inspect('editor');
    await page.keyboard.press('KeyL');
    await inspect('settings');
    await shot(page, `settings-${width}x${height}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('KeyG');
    await inspect('gallery');
    await page.keyboard.press('Escape');
    await page.keyboard.press('KeyP');
    await inspect('paused');
    await shot(page, `paused-${width}x${height}`);
    await page.keyboard.press('KeyP');
    await paint(page, [4, 4], [4, 9]);
    await shot(page, `editor-${width}x${height}`);
    await page.keyboard.press('KeyC');
    await inspect('confirmation');
    await shot(page, `confirm-${width}x${height}`);
    expect(problems, [], 'layout');
  });
}

await server.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);
