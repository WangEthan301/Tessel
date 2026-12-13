import type { Calibration, EngineInput, Layout, Settings, TileDoc } from '../core/types';
import { docFromJson, docToJson } from '../core/tile/serialise';
import { readCalibration, readSettings } from '../io/storage';

/**
 * A recording: where everything stood at the start, and every input the engine received after that.
 * There is no picture and no sound in it, only measurements. It does hold the words the recogniser
 * heard, so treat one like a transcript.
 */
export interface Session {
  calibration: Calibration | null;
  settings: Settings;
  doc: TileDoc;
  inputs: EngineInput[];
}

export function sessionToJson({ calibration, settings, doc, inputs }: Session, recordedAt: string): string {
  return JSON.stringify({
    tessel: 'session',
    version: 1,
    recordedAt,
    calibration,
    settings,
    doc: docToJson(doc),
    inputs: inputs.map((input) => (input.k === 'load' ? { ...input, doc: docToJson(input.doc) } : input)),
  }, (_, value) => (typeof value === 'number' && !Number.isInteger(value) ? Number(value.toFixed(6)) : value));
}

const KINDS = new Set<string>(['face', 'level', 'speech', 'listening', 'command', 'pointer', 'layout', 'tick', 'load', 'settings', 'calibration', 'mask', 'notice', 'mark'] satisfies EngineInput['k'][]);

/** Reads a recording, or gives null if the file isn't one. */
export function sessionFromJson(json: unknown): Session | null {
  if (typeof json !== 'object' || json === null) return null;
  const file = json as Record<string, unknown>;
  const doc = docFromJson(file.doc);
  if (file.tessel !== 'session' || file.version !== 1 || !doc || !Array.isArray(file.inputs)) return null;
  const inputs: EngineInput[] = [];
  for (const input of file.inputs as Record<string, unknown>[]) {
    if (typeof input?.t !== 'number' || !KINDS.has(input.k as string)) return null;
    if (input.k === 'load') {
      const loaded = docFromJson(input.doc);
      if (!loaded) return null;
      inputs.push({ k: 'load', t: input.t, doc: loaded });
    } else inputs.push(input as unknown as EngineInput);
  }
  return { calibration: readCalibration(file.calibration), settings: readSettings(file.settings), doc, inputs };
}

/** Feeds a recording through at the speed it happened. Returns a way to stop it. */
export function play(inputs: readonly EngineInput[], feed: (input: EngineInput) => void, onEnd: () => void): () => void {
  const began = performance.now() - (inputs[0]?.t ?? 0);
  let next = 0;
  let frame = 0;
  const step = () => {
    const t = performance.now() - began;
    while (next < inputs.length && inputs[next].t <= t) feed(inputs[next++]);
    if (next < inputs.length) frame = requestAnimationFrame(step);
    else onEnd();
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/**
 * Where a recorded pointer belongs on this screen, which may be a different size from the one it was
 * recorded on: the same part of the same button or tile.
 */
export function project(point: { x: number; y: number }, on: { kind: string; key?: string }, recorded: Layout, actual: Layout) {
  const find = ({ tile, controls }: Layout) => (on.kind === 'cell' ? tile : controls.find((c) => c.key === on.key)?.rect);
  const whole = ({ width: w, height: h }: Layout) => ({ x: 0, y: 0, w, h });
  const there = find(recorded);
  const here = find(actual);
  const [from, to] = there && here ? [there, here] : [whole(recorded), whole(actual)];
  return { x: to.x + ((point.x - from.x) / from.w) * to.w, y: to.y + ((point.y - from.y) / from.h) * to.h };
}
