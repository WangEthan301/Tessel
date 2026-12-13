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
  await page.keyboard.press('Shift+Digit7');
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

await check('recording: one begun partway through plays back the same', {}, async (page) => {
  await open(page, '&source=mouse&design=almost');
  await page.waitForSelector('[data-tile]');
  for (const key of ['KeyT', 'KeyE']) await page.keyboard.press(key);
  for (const key of ['colour:teal', 'preview:tote']) await control(page, key).click();
  await page.evaluate(() => window.tessel.toggleRecording());
  await paint(page, [7, 3], [7, 1]);
  const state = () => page.evaluate(() => { const { doc, ui } = window.tessel.view(); return { cells: [...doc.cells].join(), colour: ui.colour, preview: ui.preview }; });
  const done = await state();
  expect(await colourAt(page, 8, 13), 8, 'the last leaf, mirrored');
  await shot(page, 'almost-finished');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.tessel.toggleRecording())]);
  await control(page, 'undo').click();
  await control(page, 'colour:navy').click();
  const json = JSON.parse(readFileSync(await saved.path(), 'utf8'));
  // As it was the moment before it ended, since it goes back to the present after that.
  const last = await page.evaluate(async (session) => {
    let seen = null;
    window.tessel.replay(session);
    while (window.tessel.shell().replaying) {
      const { doc, ui } = window.tessel.view();
      seen = { cells: [...doc.cells].join(), colour: ui.colour, preview: ui.preview };
      await new Promise(requestAnimationFrame);
    }
    return seen;
  }, json);
  expect(last, done, 'the replay');
});

await check('starting: a demo that will not load says so, and a mouse can be swapped for the camera', { camera, tolerate: /demo\.session\.json|ERR_FAILED/ }, async (page) => {
  await page.route('**/demo.session.json', (route) => route.abort());
  await open(page);
  await page.getByRole('button', { name: 'Watch a demo' }).click();
  await page.getByText('The demo could not be loaded').waitFor();
  await page.getByRole('button', { name: 'Use a mouse' }).click();
  await control(page, 'settings').click();
  await control(page, 'set:pointer-head').click();
  await page.waitForFunction(() => window.tessel.shell().camera === 'live' && window.tessel.ui().screen === 'calibration', undefined, { timeout: 20_000 });
});

await check('pages: each has its own address, Home is always there, and the camera stays on between them', { camera }, async (page) => {
  const path = () => page.evaluate(() => location.pathname);
  const screen = () => page.evaluate(() => window.tessel.ui().screen);
  const at = (address, shown) => page.waitForFunction(([a, s]) => location.pathname === a && window.tessel.ui().screen === s, [address, shown], { timeout: 30_000 }).catch(async () => {
    throw new Error(`expected ${shown} at ${address}, but it is ${await screen()} at ${await path()}`);
  });
  const visit = async (address) => {
    await page.goto(new URL(`${address}?test`, server.url).href);
    await page.waitForFunction(() => window.tessel);
  };

  await visit('/');
  await at('/', 'home');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.tessel.shell().camera), 'off', 'nobody has asked for the camera yet');
  // From a mouse to calibrating, which needs the camera.
  await control(page, 'start:mouse').click();
  await at('/mouse', 'editor');
  await control(page, 'settings').click();
  await control(page, 'calibrate').click();
  await at('/calibrate', 'calibration');
  await page.waitForFunction(() => window.tessel.shell().camera === 'live' && window.tessel.ui().calibration, undefined, { timeout: 30_000 });
  await page.waitForTimeout(900);
  await shot(page, 'calibrating');
  await control(page, 'home').click();
  await at('/', 'home');
  expect(await page.evaluate(() => window.tessel.shell().camera), 'off', 'it was only borrowed from the mouse');
  // Home from each screen, with the same camera running throughout.
  await control(page, 'start:camera').click();
  await at('/calibrate', 'calibration');
  await page.waitForFunction(() => window.tessel.shell().camera === 'live', undefined, { timeout: 30_000 });
  await page.evaluate(() => (window.same = window.tessel.video.srcObject));
  await control(page, 'home').click();
  await at('/', 'home');
  await page.waitForTimeout(500);
  await shot(page, 'home-with-camera');
  await control(page, 'calibrate').click();
  await at('/calibrate', 'calibration');
  await control(page, 'back').click();
  await at('/', 'home');
  expect(await page.evaluate(() => window.same === window.tessel.video.srcObject && window.same.active), true, 'the same camera');
  await control(page, 'start:mouse').click();
  await at('/mouse', 'editor');
  expect(await page.evaluate(() => [window.same.active, window.tessel.shell().camera]), [false, 'off'], 'choosing a mouse turns the camera off');
  for (const key of ['gallery', 'settings']) {
    await control(page, key).click();
    await control(page, 'home').click();
    await at('/', 'home');
    await control(page, 'start:mouse').click();
    await at('/mouse', 'editor');
  }
  // The browser's own Back and Forward.
  await page.goBack();
  await at('/', 'home');
  await page.goForward();
  await at('/mouse', 'editor');

  // Opened directly.
  await visit('/mouse');
  await at('/mouse', 'editor');
  await visit('/calibrate');
  await at('/calibrate', 'calibration');
  await page.waitForFunction(() => window.tessel.shell().camera === 'live', undefined, { timeout: 30_000 });
  await visit('/demo');
  await page.waitForFunction(() => location.pathname === '/demo' && window.tessel.shell().replaying);
  await page.getByText('REPLAY').first().click();
  await at('/', 'home');
  await visit('/studio');
  await at('/calibrate', 'calibration'); // nobody has calibrated here yet
  await page.goto(`${server.url}?test&source=mouse&design=almost`);
  await page.waitForSelector('[data-tile]');
  expect(await page.evaluate(() => location.pathname + location.search), '/mouse?test&design=almost', 'the old kind of address');
});

await check('print size: changes what is shown, whichever view it starts from', {}, async (page) => {
  await open(page, '&source=mouse&design=almost');
  await page.waitForSelector('[data-tile]');
  const picture = () => page.evaluate(() => document.querySelector('.picture > canvas').toDataURL('image/webp', 0.3));
  for (const view of ['preview:tile', 'preview:fabric', 'preview:tote', 'preview:phone', 'preview:cushion', 'preview:wallpaper']) {
    await control(page, view).click();
    await page.waitForTimeout(1100);
    const before = await picture();
    await control(page, 'print:bigger').click();
    await page.waitForTimeout(1100);
    ok((await picture()) !== before, `${view} looks the same after a bigger print`);
    expect(await page.evaluate(() => window.tessel.ui().tileInches), 12, view);
    await control(page, 'print:smaller').click();
    await page.waitForTimeout(600);
  }
  await control(page, 'preview:fabric').click();
  await control(page, 'print:bigger').click();
  await page.waitForTimeout(180);
  await shot(page, 'print-zooming');
  await page.waitForTimeout(600);
  await shot(page, 'print-bigger');
});

/** Follows the rule Chrome has had since it began asking for a click before fetching its speech pack. */
const fussySpeech = (page) =>
  page.addInitScript(() => {
    window.fetched = 0;
    // Not navigator.userActivation, because every question this test asks the page counts as a click there.
    let clicked = -Infinity;
    for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, () => (clicked = performance.now()), true);
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      static available = async () => (window.fetched ? 'available' : 'downloadable');
      static install = async () => {
        if (performance.now() - clicked > 5000) throw new DOMException('Requires handling a user gesture', 'NotAllowedError');
        await new Promise((done) => setTimeout(done, 300));
        window.fetched++;
        return true;
      };
      start() { window.recogniser = this; setTimeout(() => this.onstart?.()); }
      abort() {}
    };
  });

await check('voice: is fetched by the click that starts the camera', { camera }, async (page) => {
  await fussySpeech(page);
  await open(page);
  await control(page, 'start:camera').click();
  await page.waitForFunction(() => window.tessel.shell().voice === 'listening', undefined, { timeout: 20_000 });
});

await check('voice: opened without a click, it asks for one and then works', { camera }, async (page) => {
  await fussySpeech(page);
  await open(page, '&source=camera');
  await page.waitForFunction(() => window.tessel.shell().voice === 'click' && window.tessel.ui().screen === 'calibration', undefined, { timeout: 20_000 });
  await page.evaluate(() => window.tessel.press('back'));
  await page.getByText('Click anywhere to add voice').waitFor();
  await page.mouse.click(930, 400);
  await page.waitForFunction(() => window.tessel.shell().voice === 'listening', undefined, { timeout: 5000 });
  await page.evaluate(() => window.recogniser.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Teal' }], { isFinal: true })] }));
  await page.waitForFunction(() => window.tessel.ui().colour === 8, undefined, { timeout: 2000 });
});

// ---------------------------------------------------------------- when things go wrong

/** Someone who has calibrated before: the camera starts by itself and the editor opens. */
const been = (page) =>
  page.addInitScript(() => {
    localStorage.setItem(
      'tessel.calibration.2',
      JSON.stringify({ neutral: [1, 0, 0, 0], range: { left: 15, right: 15, up: 10, down: 10 }, jaw: { rest: 0.02, open: 0.5, speech: 0.2 }, brow: { rest: 0.02, raised: 0.5 }, tip: { yaw: 0, pitch: 0 } }),
    );
  });
const until = (page, what, test, ms = 15_000) => page.waitForFunction(test, undefined, { timeout: ms, polling: 100 }).catch(() => Promise.reject(new Error(`waited ${ms} ms for ${what}`)));
const cameraIs = (page, status, ms) => page.waitForFunction((wanted) => window.tessel.shell().camera === wanted, status, { timeout: ms ?? 15_000, polling: 50 }).catch(async () => {
  throw new Error(`the camera should be ${status}, but is ${await page.evaluate(() => window.tessel.shell().camera)}`);
});
const pointing = () => window.tessel.view().pointer.status === 'ok' && window.tessel.ui().recentring === null;
/** Stands in for the devices. `window.refuse` is the error to give, and `window.prompting` leaves the microphone's prompt unanswered. */
const devices = (page, { refuse = null, prompting = false } = {}) =>
  page.addInitScript(
    ([refuse, prompting]) => {
      Object.assign(window, { refuse, prompting, asked: 0, streams: [] });
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (want) => {
        window.asked++;
        if (want.video && window.refuse) throw new DOMException('', window.refuse);
        while (want.audio && window.prompting) await new Promise((done) => setTimeout(done, 50));
        const stream = await real(want);
        window.streams.push(stream);
        return stream;
      };
      const query = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = (what) => (what.name === 'microphone' && prompting ? Promise.resolve({ state: 'prompt' }) : what.name === 'camera' ? Promise.resolve({ state: 'granted' }) : query(what));
    },
    [refuse, prompting],
  );

await check('trouble: the graphics driver restarts', { camera, tolerate: /./ }, async (page, context) => {
  await been(page);
  await open(page, '&source=camera');
  await until(page, 'the pointer', pointing);
  await page.evaluate(() => window.tessel.press('preview:tote'));
  await page.waitForTimeout(1200);
  const colours = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.paper, .picture > canvas')].map((c) => {
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        const seen = new Set();
        for (let i = 0; i < data.length; i += 4 * 997) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        return { black: seen.size === 1 && seen.has(0), shades: seen.size };
      }),
    );
  const before = await colours();
  await shot(page, 'before-graphics-restart');
  const cdp = await context.browser().newBrowserCDPSession();
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  process.kill(processInfo.find((p) => /gpu/i.test(p.type)).id);
  const killed = Date.now();
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.since = window.tessel.now()));
  await until(page, 'the pointer to come back', () => window.tessel.view().pointer.status === 'ok' && window.tessel.stats().fps > 10 && window.tessel.now() - window.since > 1000, 25_000);
  const took = Date.now() - killed;
  const after = await colours();
  await shot(page, 'after-graphics-restart');
  ok(!after.some((c) => c.black), `something is still black: ${JSON.stringify(after)}`);
  ok(after[1].shades > before[1].shades * 0.9, `the cloth has lost its weave and folds: ${JSON.stringify({ before, after })}`);
  return `pointing again ${(took / 1000).toFixed(1)} s later, on the ${await page.evaluate(() => window.tessel.stats().delegate)}`;
});

await check('trouble: another app has the camera, and later takes it away', { camera }, async (page) => {
  await been(page);
  await devices(page, { refuse: 'NotReadableError' });
  await open(page, '&source=camera');
  await cameraIs(page, 'busy');
  await page.evaluate(() => (window.refuse = null));
  await cameraIs(page, 'live');
  await until(page, 'the pointer', pointing);
  await page.evaluate(() => {
    window.refuse = 'NotFoundError';
    const [track] = window.tessel.video.srcObject.getVideoTracks();
    track.stop();
    track.dispatchEvent(new Event('ended'));
  });
  await page.waitForTimeout(1500);
  ok(['failed', 'missing'].includes(await page.evaluate(() => window.tessel.shell().camera)), 'it should say that the camera has gone');
  await page.evaluate(() => (window.refuse = null));
  await cameraIs(page, 'live');
  await until(page, 'the pointer to come back', pointing);
});

await check('trouble: nobody is there to answer the microphone prompt', { camera }, async (page) => {
  await been(page);
  await devices(page, { prompting: true });
  await open(page); // nothing clicked: it starts by itself
  await cameraIs(page, 'live');
  await until(page, 'the pointer', pointing);
  expect(await page.evaluate(() => window.tessel.shell().voice), 'asking', 'voice');
  await page.evaluate(() => (window.prompting = false));
  await until(page, 'the microphone', () => window.tessel.shell().voice !== 'asking');
});

await check('trouble: the network goes away', { camera, tolerate: /ERR_INTERNET_DISCONNECTED/ }, async (page, context) => {
  await been(page);
  await open(page, '&source=camera');
  await until(page, 'the pointer', pointing);
  await context.setOffline(true);
  await page.evaluate(() => window.tessel.press('colour:teal'));
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('KeyX')]);
  ok(/\.zip$/.test(file.suggestedFilename()), 'export should still work');
  await page.evaluate(() => window.tessel.toggleRecording());
  await page.waitForTimeout(1500);
  const compared = await page.evaluate(() => window.tessel.shell().recording && window.tessel.view().pointer.status);
  expect(compared, 'ok', 'the pointer while recording');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.tessel.toggleRecording())]);
  const session = JSON.parse(readFileSync(await saved.path(), 'utf8'));
  ok(session.inputs.some((i) => i.k === 'face' && i.face.compare), 'a recording should compare the ways of following a head');
  return `${session.inputs.length} inputs recorded`;
});

await check('trouble: the face model cannot be fetched', { camera, tolerate: /./ }, async (page) => {
  let workers = 0;
  page.on('worker', () => workers++);
  await page.route('**/face_landmarker.task', (route) => route.abort());
  await open(page, '&source=camera');
  await cameraIs(page, 'failed');
  await page.waitForTimeout(6000);
  ok(workers <= 7, `it started ${workers} trackers`);
  await page.unroute('**/face_landmarker.task');
  await cameraIs(page, 'live');
  return `${workers} tries, then it worked`;
});

await check('trouble: voice is switched about while the prompt is up', { camera }, async (page) => {
  await been(page);
  await devices(page);
  await page.addInitScript(() => {
    window.listening = 0;
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      static available = async () => 'available';
      static install = async () => true;
      start() { window.listening++; this.on = true; setTimeout(() => this.onstart?.()); }
      abort() { if (this.on) window.listening--; this.on = false; }
    };
  });
  await open(page, '&source=camera');
  await until(page, 'voice', () => window.tessel.shell().voice === 'listening');
  const choose = (option) => page.evaluate((key) => window.tessel.press(key), `set:voice-${option}`);
  const microphones = () => page.evaluate(() => window.streams.flatMap((s) => s.getAudioTracks()).filter((t) => t.readyState === 'live').length);
  await page.evaluate(() => window.tessel.press('settings'));
  await choose('off');
  expect([await microphones(), await page.evaluate(() => window.listening)], [0, 0], 'microphones and recognisers with voice off');
  await page.evaluate(() => (window.prompting = true));
  await choose('device');
  await choose('cloud');
  await page.evaluate(() => (window.prompting = false));
  await until(page, 'voice again', () => window.tessel.shell().voice === 'listening');
  await page.waitForTimeout(400);
  expect([await microphones(), await page.evaluate(() => window.listening)], [1, 1], 'microphones and recognisers after changing twice');
  await page.evaluate(() => (window.prompting = true));
  await choose('off');
  await choose('device');
  await choose('off');
  await page.evaluate(() => (window.prompting = false));
  await page.waitForTimeout(400);
  expect([await microphones(), await page.evaluate(() => window.listening)], [0, 0], 'microphones and recognisers after switching off again');
});

/** A recogniser that hears whatever `window.say` is given. */
const listener = (page) =>
  page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      static available = async () => 'available';
      static install = async () => true;
      start() {
        this.said = [];
        window.say = (transcript) => {
          this.said.push(Object.assign([{ transcript }], { isFinal: true }));
          this.onresult({ resultIndex: this.said.length - 1, results: this.said });
        };
        setTimeout(() => this.onstart?.());
      }
      abort() {}
    };
  });

await check('hands-free: coming back, centring, and starting and stopping the demo without a click', { camera }, async (page) => {
  await been(page);
  await devices(page);
  await listener(page);
  await open(page);
  await until(page, 'the landing page to centre itself', () => window.tessel.view().pointer.status === 'ok' && window.tessel.ui().notice?.text === 'Centred', 30_000);
  expect(await page.evaluate(() => [location.pathname, window.tessel.ui().recentring]), ['/', null], 'nothing in the way of reading it');
  await until(page, 'voice', () => window.say && window.tessel.shell().voice === 'listening');
  await page.evaluate(() => window.say('start demo'));
  await until(page, 'the demo', () => window.tessel.shell().replaying && location.pathname === '/demo');
  await page.getByText('Say \u201cstop\u201d').first().waitFor();
  await page.waitForTimeout(2500);
  const before = await page.evaluate(() => window.tessel.ui().screen);
  ok(before === 'editor', 'the demo should be showing the editor');
  await page.evaluate(() => window.say('stop'));
  await until(page, 'the landing page', () => !window.tessel.shell().replaying && location.pathname === '/');
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => [location.pathname, window.tessel.ui().screen]), ['/', 'home'], 'nothing chosen by itself afterwards');
});

await check('hands-free: opening the demo directly ends with the camera ready', { camera }, async (page) => {
  await been(page);
  await devices(page);
  await page.goto(new URL('demo?test', server.url).href);
  await page.waitForFunction(() => window.tessel?.shell().replaying);
  await page.evaluate(() => window.tessel.stopReplay());
  await cameraIs(page, 'live', 30_000);
  expect(await page.evaluate(() => location.pathname), '/', 'the address');
});

await check('camera: a prompt that was closed is shown again when asked, and a mouse keeps it off', { camera }, async (page) => {
  await devices(page, { refuse: 'NotAllowedError' });
  await page.addInitScript(() => {
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (what) => (what.name === 'camera' ? Promise.resolve({ state: 'prompt' }) : query(what));
  });
  await open(page);
  await control(page, 'start:camera').click();
  await cameraIs(page, 'blocked');
  await page.evaluate(() => (window.refuse = null));
  await control(page, 'home').click();
  await control(page, 'start:camera').click();
  await cameraIs(page, 'live', 30_000);
  // Calibrating from the mouse borrows the camera, and Back returns it.
  await page.evaluate(() => window.tessel.press('home'));
  await control(page, 'start:mouse').click();
  await page.waitForSelector('[data-tile]');
  await control(page, 'settings').click();
  await control(page, 'calibrate').click();
  await cameraIs(page, 'live', 30_000);
  await control(page, 'back').click();
  await cameraIs(page, 'off');
  await control(page, 'back').click();
  await page.waitForSelector('[data-tile]');
  await paint(page, [3, 3]);
  ok((await colourAt(page, 3, 3)) === 3, 'the mouse should still paint');
});

await check('mirroring: the ring marks the square being pointed at', {}, async (page) => {
  await open(page, '&source=mouse');
  await page.waitForSelector('[data-tile]');
  expect(await page.evaluate(() => window.tessel.view().doc.size), 8, 'the grid a new design begins with');
  const ring = async () => {
    const { x, y } = await cell(page, 2, 1);
    await page.mouse.move(x, y);
    await page.waitForTimeout(150);
    return page.evaluate(() => document.querySelector('.pointer').dataset.state);
  };
  expect(await ring(), 'hidden', 'without a mirror, the outlined square is enough');
  await control(page, 'mirror:next').click();
  await control(page, 'mirror:next').click();
  await control(page, 'mirror:next').click();
  expect(await ring(), 'ok', 'with one, the ring shows');
  await shot(page, 'mirrored-pointer');
});

for (const [width, height] of [[1280, 720], [1280, 632], [1024, 600], [1920, 1080], [800, 450]]) {
  await check(`layout at ${width}x${height}: every control is on screen, big enough and clear of the others`, { size: { width, height } }, async (page) => {
    await open(page, '&source=mouse');
    await page.waitForSelector('[data-tile]');
    const problems = [];
    const inspect = async (screen) => {
      await page.waitForTimeout(250);
      // Under a question, nothing but its answers can be pressed.
      const boxes = await page.evaluate(() => [...(document.querySelector('[data-modal]') ?? document).querySelectorAll('[data-control]')].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(); return { key: e.dataset.control, x: r.x, y: r.y, w: r.width, h: r.height }; }));
      ok(boxes.length > 0, `no controls on the ${screen}`);
      const unit = Math.max(0.5, Math.min(width / 1280, height / 720));
      const rest = await page.evaluate(() => { const r = document.querySelector('[data-tile]')?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      for (const b of boxes) {
        const near = 60 * unit;
        if (rest && rest.x > b.x - near && rest.x < b.x + b.w + near && rest.y > b.y - near && rest.y < b.y + b.h + near) problems.push(`${screen}: ${b.key} is where the pointer rests`);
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
