// Scores a guided recording:  node scripts/analyse.mjs recordings/<file>.session.json
import { readFileSync } from 'node:fs';
import { withModules } from './load.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/analyse.mjs <recording.session.json>');
  process.exit(1);
}
await withModules(async (load) => {
  const { sessionFromJson } = await load('/src/replay/session.ts');
  const { analyse } = await load('/src/replay/analyse.ts');
  const session = sessionFromJson(JSON.parse(readFileSync(file, 'utf8')));
  if (!session) throw new Error(`${file} isn't a Tessel recording`);
  const { camera, sources, painting, voice, suggested } = analyse(session);
  const n = (v) => v.toFixed(2).padStart(5);
  const pair = ([a, b]) => `${n(a)} ${n(b)}`;
  const say = (s) => `${s.exact} of ${s.asked} exact, ${s.messy} with extra cells, ${s.missed} missed; ${s.stray} stray strokes while talking; starts after ${s.startMs.toFixed(0)} ms${s.yawned ? `; ${s.yawned} from the yawn` : ''}`;

  console.log(`CAMERA    ${camera.fps.toFixed(1)} fps, ${camera.delayP50.toFixed(0)} ms to arrive (95%: ${camera.delayP95.toFixed(0)} ms), face found ${(100 * camera.tracked).toFixed(1)}% of the time`);
  console.log('\nHEAD      in cells of a 16x16 grid, across and down; smaller is better');
  console.log('          source             jitter       mouth opens  brows rise   leaning');
  for (const s of sources) console.log(`          ${s.source.padEnd(17)} ${pair(s.jitter)}  ${pair(s.mouth)}  ${pair(s.brows)}  ${pair(s.lean)}`);
  console.log(`\nPAINTING  ${say(painting)}`);
  console.log(`VOICE     ${voice.right} of ${voice.asked} commands understood, acted on ${voice.responseMs.toFixed(0)} ms after the last sound; ${voice.accidental.length} run by accident while talking${voice.accidental.length ? ` (${voice.accidental.join('; ')})` : ''}`);
  for (const w of voice.wrong) console.log(`          "${w.asked}" gave ${w.got}`);
  const changes = Object.entries(suggested.tuning);
  console.log(changes.length ? `\nSUGGESTED ${changes.map(([k, v]) => `${k}: ${v}`).join(', ')}\n          ${say(suggested.painting)}` : '\nSUGGESTED no change: nothing tried did better');
});
