// Copies the face tracker's wasm out of the pinned MediaPipe package, so it is served from our own
// site and never from a CDN. The model next to it (face_landmarker.task) is committed.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules/@mediapipe/tasks-vision');
const out = join(root, 'public/mediapipe/wasm');

// 1.0 and later send usage metrics to Google. Don't upgrade past 0.10.35 without solving that.
const PINNED = '0.10.35';
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
if (version !== PINNED) throw new Error(`Expected @mediapipe/tasks-vision ${PINNED}, found ${version}`);

const MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';
const model = join(root, 'public/mediapipe/face_landmarker.task');
const actual = createHash('sha256').update(readFileSync(model)).digest('hex');
if (actual !== MODEL_SHA256) throw new Error('public/mediapipe/face_landmarker.task is not the model Tessel was tuned with');

mkdirSync(out, { recursive: true });
for (const file of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  const from = join(pkg, 'wasm', file);
  const to = join(out, file);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
}
