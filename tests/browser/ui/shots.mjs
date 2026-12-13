// Pictures of every screen in its usual and its awkward states, for looking at.
// node tests/browser/ui/shots.mjs [folder] [part of a name]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { LOCAL, ROOT } from '../lib.mjs';

const out = process.argv[2] ?? join(LOCAL, 'ui');
const only = process.argv[3] ?? '';
mkdirSync(out, { recursive: true });

const SIZES = { laptop: [1280, 720], squat: [1280, 632], small: [1024, 600], large: [1920, 1080], tall: [1024, 768] };
const EVERY = Object.keys(SIZES);

const calibration = (step, prompt, dot, index = 0, progress = 0.6, shell = {}) => ({ ui: { screen: 'calibration', calibration: { step, index, progress, prompt, dot, ...(step === 'speech' && { words: [{ word: 'teal', heard: true }, { word: 'coral', heard: false }, { word: 'navy', heard: false }] }) } }, shell });
const said = (heard, kind, label) => ({ t: 5, heard, kind, label });

const STATES = {
  welcome: { ui: { screen: 'home' }, shell: { stage: 'welcome', camera: 'off' }, sizes: EVERY },
  'welcome-camera': { ui: { screen: 'home' }, shell: { fit: 'closer' }, sizes: ['laptop', 'squat'], aim: 'start:camera' },
  editor: { sizes: EVERY, aim: 'fill' },
  'editor-dwell': {
    ui: { preview: 'tote', tool: 'fill', symmetry: 'both', caption: said('mirror both', 'command', 'Mirror both') },
    aim: 'colour:teal',
  },
  'editor-chosen-dwell': { ui: { tool: 'eraser', activity: 'painting', canRedo: true, size: 24, symmetry: 'left-right', repeat: 'mirror' }, aim: 'eraser' },
  'editor-swap': {
    ui: { colour: 3, swapFrom: 3, size: 8, caption: said('swap', 'command', 'Swap'), notice: { t: 5, text: 'Swap coral for which colour?' } },
    sizes: ['laptop', 'small'],
    aim: 'colour:navy',
  },
  'editor-unclear': {
    ui: { caption: said('mirror boats or something', 'unclear', 'Mirror both'), colour: 1, activity: 'talking' },
    shell: { voice: 'downloading', voiceSource: null },
    sizes: ['laptop', 'small'],
  },
  'editor-hearing': { ui: { caption: said('could you make it', 'hearing'), colour: 9, activity: 'talking' }, shell: { voiceSource: 'cloud' } },
  'editor-notice': {
    ui: { notice: { t: 9, text: 'All set. A smaller grid will be easier to point at' }, activity: 'lost', canUndo: false },
    shell: { voice: 'unavailable', voiceSource: null },
    sizes: ['laptop', 'small'],
  },
  'editor-blocked': { shell: { camera: 'blocked', voice: 'off' }, sizes: ['laptop', 'small'] },
  'editor-replay': {
    ui: { caption: said('show tote bag', 'command', 'Tote'), preview: 'tote' },
    shell: { source: 'demo', replaying: true },
    sizes: ['laptop', 'small'],
  },
  'editor-mouse': { ui: { settings: { camera: false } }, shell: { source: 'mouse', camera: 'off' } },
  gallery: { ui: { screen: 'gallery' }, sizes: EVERY, aim: 'open:2' },
  'gallery-pages': { ui: { screen: 'gallery', notice: { t: 9, text: 'Saved' } }, shell: { pages: 3, page: 1 } },
  'gallery-replay': { ui: { screen: 'gallery' }, shell: { replaying: true } },
  settings: { ui: { screen: 'settings' }, sizes: EVERY, aim: 'set:voice-cloud' },
  'settings-chosen': { ui: { screen: 'settings', settings: { dwellMs: 500, voice: 'cloud' } }, aim: 'set:paint-mouth' },
  'calibration-centre': { ...calibration('centre', 'Point your nose at the dot and hold still', { x: 0.364, y: 0.48 }, 0, 0.6, { fit: 'back' }), sizes: EVERY },
  'calibration-corners': { ...calibration('corners', 'Turn your head to each corner, as far as is comfortable', { x: 0.96, y: 0.96 }, 2), sizes: EVERY },
  'calibration-gesture': { ...calibration('gesture', 'Face the dot. Open your mouth, then close it. Twice', { x: 0.364, y: 0.48 }, 1), sizes: ['laptop', 'small'] },
  'calibration-speech': { ...calibration('speech', 'Say teal, coral, navy', null, 0, 0.3, { voice: 'downloading', voiceSource: null }), sizes: ['laptop', 'small'] },
  'calibration-lost': { ...calibration('centre', 'Point your nose at the dot', { x: 0.364, y: 0.48 }, 0, 0.2, { fit: 'none' }), sizes: ['laptop', 'small'] },
  'editor-closer': { ui: { tileInches: 12 }, shell: { fit: 'closer', voice: 'click', voiceSource: null }, sizes: ['laptop', 'small'] },
  recentring: { ui: { recentring: 0.4 }, sizes: EVERY },
  paused: { ui: { paused: true }, sizes: ['laptop', 'small'], aim: 'resume' },
  confirm: { ui: { confirm: 'clear' }, sizes: ['laptop', 'small'], aim: 'no' },
};

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5182, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [name, { ui = {}, shell = {}, sizes = ['laptop'], aim }] of Object.entries(STATES)) {
    if (!name.includes(only)) continue;
    for (const size of sizes) {
      const [width, height] = SIZES[size];
      const page = await browser.newPage({ viewport: { width, height } });
      page.on('pageerror', (error) => console.error(name, error.message));
      page.on('console', (message) => message.type() === 'error' && console.error(name, message.text()));
      const query = new URLSearchParams({ ui: JSON.stringify(ui), shell: JSON.stringify(shell), ...(aim && { aim }) });
      await page.goto(`http://localhost:5182/tests/browser/ui/?${query}`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(name === 'welcome' ? 1500 : 300);
      await page.screenshot({ path: join(out, `${name}-${size}.png`) });
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`Pictures are in ${out}`);
