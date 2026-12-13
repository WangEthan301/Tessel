import { createEngine } from '../../src/core/engine';
import { DEFAULT_CALIBRATION, DEFAULT_SETTINGS, patchSettings } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Calibration, Cell, Effect, Engine, EngineInput, EngineView, Ms, SettingsPatch, TileDoc } from '../../src/core/types';

export interface Run {
  engine: Engine;
  view: EngineView;
  effects: (Effect & { t: Ms })[];
  /** Every design the engine went through, so a test can see what was painted and then taken back. */
  docs: TileDoc[];
}

export function run(inputs: readonly EngineInput[], options: { doc?: TileDoc; settings?: SettingsPatch; calibration?: Calibration | null; each?: (view: EngineView, input: EngineInput) => void } = {}): Run {
  const engine = createEngine({
    doc: options.doc ?? createDoc('test'),
    settings: patchSettings(DEFAULT_SETTINGS, options.settings ?? {}),
    calibration: options.calibration === undefined ? DEFAULT_CALIBRATION : options.calibration,
  });
  const effects: Run['effects'] = [];
  const docs: TileDoc[] = [];
  for (const input of inputs) {
    for (const effect of engine.handle(input)) effects.push({ ...effect, t: input.t });
    const view = engine.view();
    if (docs[docs.length - 1] !== view.doc) docs.push(view.doc);
    options.each?.(view, input);
  }
  return { engine, view: engine.view(), effects, docs };
}

/** Cells that differ between two designs of the same size. */
export function changed(a: TileDoc, b: TileDoc): Cell[] {
  const out: Cell[] = [];
  a.cells.forEach((c, i) => {
    if (c !== b.cells[i]) out.push(i);
  });
  return out;
}

export const at = (row: number, column: number, size = 16): Cell => row * size + column;

export const NARRATION = [
  'so this is tessel and it lets you design fabric without using your hands',
  'my hands are flat on the desk the whole time',
  "I'm moving the cursor with my head and when I open my mouth it paints",
  "now I'll say repeat and watch what happens to the fabric",
  'every colour on the left can be picked just by looking at it',
  'let me pause there for a second because this is the important part',
  'surface pattern design is something people do for love',
  'and you can undo anything which matters a lot when your input is shaky',
  'what you see on the right is the tote bag updating live',
  "I'm going to open the gallery in a moment",
  'the export gives you a file that is ready to print',
  'if you clear the tile it asks you first',
  'most people who try this with their eyes end up with a scribble',
  'the mirror does most of the work so you only draw a quarter of it',
  'and back in the editor nothing has been lost',
  'white and navy would look good together here',
];
