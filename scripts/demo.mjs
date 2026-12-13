// Writes public/demo.session.json, which "Watch a demo" plays. Run it again after changing
// tests/support/demo.ts or anything that affects how the engine behaves.
import { writeFileSync } from 'node:fs';
import { withModules } from './load.mjs';

await withModules(async (load) => {
  const { demoSession } = await load('/tests/support/demo.ts');
  const { sessionToJson } = await load('/src/replay/session.ts');
  const json = sessionToJson(demoSession(), '2026-12-13T00:00:00.000Z');
  writeFileSync('public/demo.session.json', json);
  console.log(`public/demo.session.json: ${(json.length / 1024).toFixed(0)} KB`);
});
