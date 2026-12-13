// Checks what pictures can't show: that every control is big enough, in view and clear of the others at
// each window size, and that focus and the camera survive moving between screens.
// node tests/browser/ui/check.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { ROOT } from '../lib.mjs';

const SIZES = [[1280, 720], [1280, 632], [1024, 600], [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [800, 450]];
const SCREENS = {
  home: [{ screen: 'home' }, 4],
  editor: [{}, 36],
  swapping: [{ swapFrom: 3 }, 36],
  gallery: [{ screen: 'gallery' }, 13],
  settings: [{ screen: 'settings' }, 17],
  calibration: [{ screen: 'calibration', calibration: { step: 'centre', index: 0, progress: 0.5, prompt: 'Point your nose at the dot and hold still', dot: { x: 0.364, y: 0.48 } } }, 2],
  paused: [{ paused: true }, 1],
  confirm: [{ confirm: 'clear' }, 2],
};

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5182, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => assert.fail(error));
  const open = async (ui) => {
    await page.goto(`http://localhost:5182/tests/browser/ui/?${new URLSearchParams({ ui: JSON.stringify(ui), shell: '{"pages":3,"page":1}' })}`);
    await page.waitForFunction(() => document.fonts.status === 'loaded' && window.app?.layouts.length > 1);
  };

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [name, [ui, count]] of Object.entries(SCREENS)) {
      await open(ui);
      const { controls, tile, spilling } = await page.evaluate(() => ({
        ...app.layouts.at(-1),
        spilling: [...document.querySelectorAll('.control, .screen')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
          .map((el) => el.dataset.control ?? el.className),
      }));
      const where = `${name} at ${width}x${height}`;
      const u = Math.max(0.5, Math.min(width / 1280, height / 720));
      assert.equal(controls.length, count, where);
      assert.deepEqual(spilling, [], where);
      if (tile) assert.ok(Math.abs(tile.w - 560 * u) < 1 && Math.abs(tile.h - tile.w) < 0.1, where);
      for (const { key, rect } of controls) {
        assert.ok(rect.w >= 76 * u - 0.5 && rect.h >= 64 * u - 0.5, `${key} is small: ${where}`);
        assert.ok(rect.x > -1 && rect.y > -1 && rect.x + rect.w < width + 1 && rect.y + rect.h < height + 1, `${key} is out of view: ${where}`);
        for (const other of controls) {
          if (other.key === key) continue;
          const o = other.rect;
          const clear = o.x > rect.x + rect.w - 0.5 || rect.x > o.x + o.w - 0.5 || o.y > rect.y + rect.h - 0.5 || rect.y > o.y + o.h - 0.5;
          assert.ok(clear, `${key} overlaps ${other.key}: ${where}`);
        }
      }
    }
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await open({});
  const focus = () => page.evaluate(() => document.activeElement.dataset.control ?? document.activeElement.className);
  await page.click('[data-control="fill"]');
  assert.equal(await focus(), '', 'a click leaves no focus behind');
  await page.keyboard.press('Tab');
  const reached = await focus();
  assert.notEqual(reached, '');
  await page.evaluate(() => app.setUi({ confirm: 'clear' }));
  await page.waitForFunction(() => document.activeElement.className === 'over confirm');
  await page.evaluate(() => app.setUi({ confirm: null }));
  await page.waitForFunction((key) => document.activeElement.dataset.control === key, reached);

  const drawn = await page.evaluate(async () => {
    let changes = 0;
    new MutationObserver((list) => (changes += list.length)).observe(document.querySelector('.rail'), { subtree: true, childList: true, attributes: true });
    app.setUi({ caption: { t: 9, heard: 'hello', kind: 'hearing' } });
    await new Promise((done) => setTimeout(done, 100));
    return changes;
  });
  assert.equal(drawn, 0, 'a caption leaves the tools alone');

  // Head tracking reads this video, so it has to keep playing on the screens that don't show it.
  for (const screen of ['gallery', 'settings', 'calibration', 'editor']) {
    const frames = await page.evaluate(async (screen) => {
      app.setUi({ screen });
      let count = 0;
      const tick = () => {
        count++;
        app.video.requestVideoFrameCallback(tick);
      };
      app.video.requestVideoFrameCallback(tick);
      await new Promise((done) => setTimeout(done, 1000));
      return app.video.paused ? 0 : count;
    }, screen);
    assert.ok(frames >= 2, `the camera stopped on the ${screen} screen`);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('The screens are sound');
