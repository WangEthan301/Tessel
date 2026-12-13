import { createEngine } from '../core/engine';
import { anglesFrom, medianPose } from '../core/head/rotationFit';
import { DEFAULT_CALIBRATION, DEFAULT_TUNING, patchSettings } from '../core/settings';
import type { EngineInput, FaceSignals, Ms, Quat, TileDoc, Tuning } from '../core/types';
import { createMatcher } from '../core/voice/matcher';
import type { Session } from './session';

/**
 * Scores a guided recording (see capture.ts). Every stretch of it says what the person was trying to do,
 * so it's possible to say how well Tessel would have done, and which settings would have done better.
 */

type Axis = readonly [across: number, down: number];
type Face = { t: Ms; face: FaceSignals };
interface Stretch {
  kind: string;
  about: string;
  from: Ms;
  to: Ms;
}

export interface SourceScore {
  source: 'upper face' | 'built-in matrix' | 'nose position';
  /** All in cells of a 16 by 16 grid, across and down. Smaller is better. */
  jitter: Axis;
  /** How far the pointer drifts as the mouth opens fully, or the eyebrows rise fully. */
  mouth: Axis;
  brows: Axis;
  /** How far it drifts while the person leans about but keeps pointing at the same cell. */
  lean: Axis;
}

export interface Score {
  asked: number;
  /** Painted the right cell, and nothing else. */
  exact: number;
  /** Painted the right cell, but others too. */
  messy: number;
  missed: number;
  /** Strokes left on the tile while the person was only talking. */
  stray: number;
  /** The same, for a pretend yawn. Expected: a silent yawn looks just like painting. */
  yawned: number;
  /** Mouth open to first paint. */
  startMs: number;
}

export interface Heard {
  asked: number;
  right: number;
  wrong: { asked: string; got: string }[];
  /** End of the last sound to the command running. */
  responseMs: number;
  /** Commands that ran while the person was only talking. */
  accidental: string[];
}

export interface Report {
  camera: { fps: number; delayP50: number; delayP95: number; tracked: number };
  sources: SourceScore[];
  painting: Score;
  voice: Heard;
  suggested: { tuning: Partial<Tuning>; painting: Score };
}

export function analyse(session: Session): Report {
  const stretches = stretchesOf(session.inputs);
  const painting = scorePainting(session, stretches, {});
  return {
    camera: cameraQuality(session.inputs),
    sources: compareSources(session.inputs, stretches),
    painting,
    voice: scoreVoice(session, stretches),
    suggested: search(session, stretches, painting),
  };
}

function stretchesOf(inputs: readonly EngineInput[]): Stretch[] {
  const marks = inputs.filter((i) => i.k === 'mark');
  const end = inputs[inputs.length - 1]?.t ?? 0;
  return marks.map(({ note, t }, i) => {
    const [kind, ...about] = note.split(' ');
    return { kind, about: about.join(' '), from: t, to: marks[i + 1]?.t ?? end };
  });
}

// ---------------------------------------------------------------- the camera and the head

function cameraQuality(inputs: readonly EngineInput[]): Report['camera'] {
  const faces = inputs.filter((i) => i.k === 'face');
  const seconds = ((faces[faces.length - 1]?.t ?? 0) - (faces[0]?.t ?? 0)) / 1000;
  const delays = faces.flatMap(({ t, face }) => (face.capturedAt === undefined ? [] : [t - face.capturedAt]));
  return {
    fps: faces.length / Math.max(1, seconds),
    delayP50: percentile(delays, 0.5),
    delayP95: percentile(delays, 0.95),
    tracked: faces.filter((f) => f.face.tracked).length / Math.max(1, faces.length),
  };
}

function compareSources(inputs: readonly EngineInput[], stretches: readonly Stretch[]): SourceScore[] {
  const faces: Face[] = inputs.flatMap((i) => (i.k === 'face' && i.face.tracked ? [{ t: i.t, face: i.face }] : []));
  /** Leaves out the first moments of a stretch, while the person is still getting there. */
  const during = ({ from, to }: Stretch, settle = 1500) => faces.filter((f) => f.t >= from + settle && f.t < to);
  const ready = stretches.find((s) => s.kind === 'ready');
  const holds = stretches.filter((s) => s.kind === 'hold');
  if (!ready || holds.length < 5) return [];

  const resting = during(ready).slice(-40);
  const neutral = (pick: (f: FaceSignals) => Quat | undefined) => {
    const poses = resting.map(({ face }) => pick(face)).filter((pose) => pose !== undefined);
    return poses.length > 0 ? medianPose(poses) : null;
  };
  const turned = (pick: (f: FaceSignals) => Quat | undefined) => {
    const from = neutral(pick);
    return (f: FaceSignals): Axis | null => {
      const pose = pick(f);
      if (!from || !pose) return null;
      const { yaw, pitch } = anglesFrom(from, pose);
      return [yaw, -pitch];
    };
  };
  const ways: [SourceScore['source'], (f: FaceSignals) => Axis | null][] = [
    ['upper face', turned((f) => f.head)],
    ['built-in matrix', turned((f) => f.compare?.matrix)],
    ['nose position', (f) => (f.compare ? [-f.compare.nose[0], f.compare.nose[1]] : null)],
  ];

  return ways.flatMap(([source, read]) => {
    const series = (s: Stretch) => during(s).flatMap(({ face }) => {
      const at = read(face);
      return at ? [{ at, face }] : [];
    });
    const centres = holds.map((h) => ({ cell: Number(h.about), at: meanOf(series(h).map((p) => p.at)) }));
    if (centres.some((c) => c.at === null)) return [];
    // How far this source moves for each cell, from holding still on cells a known distance apart.
    const perCell = [0, 1].map((axis) => {
      const line = centres.map(({ cell, at }) => [axis === 0 ? cell % 16 : Math.floor(cell / 16), at![axis]] as const);
      return slope(line);
    });
    if (perCell.some((p) => !(Math.abs(p) > 1e-9))) return [];
    const inCells = (value: number, axis: number) => Math.abs(value / perCell[axis]);
    const both = (measure: (axis: 0 | 1) => number): Axis => [inCells(measure(0), 0), inCells(measure(1), 1)];

    const still = holds.map((h) => series(h).map((p) => p.at));
    const during1 = (kind: string) => {
      const stretch = stretches.find((s) => s.kind === kind);
      return stretch ? series(stretch) : [];
    };
    const drift = (kind: string, signal: (f: FaceSignals) => number) => {
      const points = during1(kind);
      const values = points.map((p) => signal(p.face));
      const full = percentile(values, 0.95) - percentile(values, 0.1);
      return both((axis) => slope(points.map((p, i) => [values[i], p.at[axis]] as const)) * full);
    };
    const leaning = during1('lean').map((p) => p.at);
    return [{
      source,
      jitter: both((axis) => Math.sqrt(mean(still.map((points) => variance(withoutDrift(points.map((p) => p[axis]))))))),
      mouth: drift('couple', (f) => f.jawOpen),
      brows: drift('brows', (f) => f.browUp),
      lean: both((axis) => percentile(leaning.map((p) => p[axis]), 0.95) - percentile(leaning.map((p) => p[axis]), 0.05)),
    }];
  });
}

// ---------------------------------------------------------------- painting

function scorePainting(session: Session, stretches: readonly Stretch[], tuning: Partial<Tuning>): Score {
  // Commands are left out, so that each stretch is judged on the mouth alone.
  const settings = patchSettings(session.settings, { voice: 'off', tuning });
  const engine = createEngine({ ...session, settings });
  const score: Score = { asked: 0, exact: 0, messy: 0, missed: 0, stray: 0, yawned: 0, startMs: 0 };
  const starts: Ms[] = [];
  let current = -1;
  let before: TileDoc = engine.view().doc;
  let openedAt: Ms | null = null;
  let strokes = 0;

  const finish = () => {
    const stretch = stretches[current];
    if (!stretch) return;
    const { doc } = engine.view();
    if (stretch.kind === 'paint') {
      const painted = new Set<number>();
      doc.cells.forEach((c, i) => c !== before.cells[i] && painted.add(i));
      score.asked++;
      if (!painted.has(Number(stretch.about))) score.missed++;
      else if (painted.size === 1) score.exact++;
      else score.messy++;
    } else if (stretch.kind === 'yawn') score.yawned += strokes;
    else if (stretch.kind === 'say' || stretch.kind === 'talk') score.stray += strokes;
  };

  for (const input of session.inputs) {
    if (input.k === 'command' || input.k === 'load') continue;
    while (current + 1 < stretches.length && input.t >= stretches[current + 1].from) {
      finish();
      current++;
      // A clean tile each time, so that painting over an earlier cell still counts.
      engine.handle({ k: 'load', t: input.t, doc: session.doc });
      before = engine.view().doc;
      strokes = 0;
      openedAt = null;
    }
    const effects = engine.handle(input);
    const { gestureLevel } = engine.view();
    if (gestureLevel >= settings.tuning.gateOpen) openedAt ??= input.t;
    else openedAt = null;
    for (const effect of effects) {
      if (effect.e !== 'cue') continue;
      if (effect.cue === 'start') {
        strokes++;
        if (stretches[current]?.kind === 'paint' && openedAt !== null) starts.push(input.t - openedAt);
      } else if (effect.cue === 'cancel') strokes--;
    }
  }
  finish();
  score.startMs = percentile(starts, 0.5);
  return score;
}

// ---------------------------------------------------------------- voice

function scoreVoice(session: Session, stretches: readonly Stretch[]): Heard {
  const matcher = createMatcher(() => session.settings.tuning);
  const label = (text: string) => {
    for (const mode of ['editor', 'gallery', 'paused'] as const) {
      const result = matcher.match([text], mode);
      if (result.kind === 'commands') return result.commands.map((c) => c.label).join(', ');
    }
    return null;
  };
  const engine = createEngine({ ...session, calibration: session.calibration ?? DEFAULT_CALIBRATION });
  const heard: Heard = { asked: 0, right: 0, wrong: [], responseMs: 0, accidental: [] };
  const responses: Ms[] = [];
  let current = -1;
  let got: string[] = [];
  let seen: Ms | null = null;

  const finish = () => {
    const stretch = stretches[current];
    if (stretch?.kind === 'say') {
      const wanted = label(stretch.about);
      heard.asked++;
      if (wanted !== null && got.includes(wanted)) heard.right++;
      else heard.wrong.push({ asked: stretch.about, got: got.join(', ') || 'nothing' });
    } else if (stretch?.kind === 'talk') heard.accidental.push(...got);
    got = [];
  };
  for (const input of session.inputs) {
    while (current + 1 < stretches.length && input.t >= stretches[current + 1].from) {
      finish();
      current++;
    }
    engine.handle(input);
    const { ui, voice } = engine.view();
    if (ui.caption?.kind === 'command' && ui.caption.t !== seen) {
      seen = ui.caption.t;
      const ran = ui.caption.label ?? '';
      if (got[got.length - 1] !== ran && voice.lastLoud !== null) responses.push(ui.caption.t - voice.lastLoud);
      got.push(ran);
    }
  }
  finish();
  heard.responseMs = percentile(responses, 0.5);
  return heard;
}

// ---------------------------------------------------------------- finding better settings

const OPTIONS: Partial<Record<keyof Tuning, readonly number[]>> = {
  holdMs: [180, 220, 260, 320],
  gateOpen: [0.45, 0.55, 0.65, 0.75],
  rollbackMs: [350, 500, 700],
  voiceOnDb: [6, 8, 10, 13],
  minCutoff: [0.6, 0.8, 1, 1.4],
  beta: [0.04, 0.08, 0.14],
  cellHysteresis: [0.2, 0.25, 0.35],
};

/** A stray stroke spoils someone's work, a missed cell makes them try again, a slow start is only a nuisance. */
const cost = (s: Score) => 12 * s.stray + 5 * s.missed + 2 * s.messy + s.startMs / 200;

/** Changes one setting at a time, keeping whatever helps, until nothing does. */
function search(session: Session, stretches: readonly Stretch[], start: Score): Report['suggested'] {
  let best = { tuning: {} as Partial<Tuning>, painting: start };
  for (let improved = true; improved; ) {
    improved = false;
    for (const key of Object.keys(OPTIONS) as (keyof Tuning)[]) {
      for (const value of OPTIONS[key]!) {
        if (value === (best.tuning[key] ?? session.settings.tuning[key] ?? DEFAULT_TUNING[key])) continue;
        const tuning = { ...best.tuning, [key]: value };
        const painting = scorePainting(session, stretches, tuning);
        // Only for a real gain, not to chase noise.
        if (cost(painting) < cost(best.painting) - 0.2) {
          best = { tuning, painting };
          improved = true;
        }
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- arithmetic

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
const variance = (values: readonly number[]) => {
  const m = mean(values);
  return mean(values.map((v) => (v - m) ** 2));
};
function percentile(values: readonly number[], share: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}
function meanOf(points: readonly Axis[]): Axis | null {
  return points.length > 0 ? [mean(points.map((p) => p[0])), mean(points.map((p) => p[1]))] : null;
}
/** Of the best straight line through some points. */
function slope(points: readonly (readonly [number, number])[]) {
  const x = mean(points.map((p) => p[0]));
  const y = mean(points.map((p) => p[1]));
  const spread = points.reduce((sum, p) => sum + (p[0] - x) ** 2, 0);
  return spread > 0 ? points.reduce((sum, p) => sum + (p[0] - x) * (p[1] - y), 0) / spread : 0;
}
/** What is left after taking away slow wandering, which is the person rather than the measurement. */
function withoutDrift(values: readonly number[]) {
  return values.map((v, i) => v - mean(values.slice(Math.max(0, i - 7), i + 8)));
}
