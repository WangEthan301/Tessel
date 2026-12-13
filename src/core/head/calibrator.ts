import type { Calibration, CalibrationProgress, CalibrationStep, FaceSignals, HeadRange, Ms, PaintWith, Point, Quat, VoiceState } from '../types';
import { angleBetween, anglesFrom, medianPose, type HeadAngles } from './rotationFit';

/**
 * Learns how this person moves: how their head rests, how far it turns comfortably each way, and what
 * their open mouth (or raised eyebrows) and their speaking mouth look like to the camera.
 *
 * Nobody can get stuck in it. Every step moves on by itself after a while with the best it has, and
 * time only counts while there is a face to watch.
 */

export interface Settler {
  /** Give it every pose. Returns one to use once the head has been still for long enough. */
  push(t: Ms, head: Quat): Quat | null;
  readonly progress: number;
}

export function createSettler(
  start: Ms,
  { minWait, stillFor, spread, timeout }: { minWait: Ms; stillFor: Ms; spread: number; timeout: Ms },
): Settler {
  let still: { t: Ms; head: Quat }[] = [];
  let last: Ms | null = null;
  let progress = 0;

  return {
    push(t, head) {
      if (last !== null && t - last > 400) {
        // The face was gone for a while. Start again, and don't count the time against them.
        start += t - last;
        still = [];
      }
      last = t;
      still.push({ t, head });
      const middle = () => medianPose(still.map((s) => s.head));
      while (still.length > 1) {
        const pose = middle();
        if (still.every((s) => angleBetween(s.head, pose) <= spread)) break;
        still.shift();
      }
      const held = t - still[0].t;
      progress = Math.min(1, held / stillFor);
      if (held >= stillFor && t - start >= minWait) return middle();
      return t - start >= timeout ? middle() : null;
    },
    get progress() {
      return progress;
    },
  };
}

export interface Calibrator {
  face(t: Ms, face: FaceSignals, voice: VoiceState): void;
  progress(): CalibrationProgress;
  /** How the head rests, as soon as that's known. */
  readonly neutral: Quat | null;
  /** Null until it's finished. */
  result(): Calibration | null;
}

export interface CalibratorOptions {
  paintWith: PaintWith;
  /** Whether there is a microphone to hear them speak. */
  mic: boolean;
  /** Where facing straight ahead points to, as a fraction of the screen. */
  centre: Point;
  previous: Calibration;
}

/** Clockwise from the top left. `yaw` and `pitch` say which way is towards the corner. */
const CORNERS = [
  { dot: { x: 0.04, y: 0.04 }, yaw: -1, pitch: 1 },
  { dot: { x: 0.96, y: 0.04 }, yaw: 1, pitch: 1 },
  { dot: { x: 0.96, y: 0.96 }, yaw: 1, pitch: -1 },
  { dot: { x: 0.04, y: 0.96 }, yaw: -1, pitch: -1 },
];

const CENTRE = { minWait: 600, stillFor: 800, spread: 1.2, timeout: 8000 };
const CORNER = { minWait: 500, stillFor: 450, spread: 1.5, timeout: 6000 };
/** Degrees towards a corner that show someone has set off for it. */
const SET_OFF = 2.5;
/** Edges are brought in a little, so reaching one isn't a stretch. */
const EASE = 0.9;
const LIMITS = { across: [4, 35], along: [3, 25] } as const;

const OPENINGS = 2;
const OPENING_RISE = 0.12;
const GESTURE_TIMEOUT = 9000;
const SMALLEST_OPENING = 0.1;
const LARGEST_TIP = 8;

const SPEECH_ENOUGH = 700;
const SPEECH_QUIET = 700;
const SPEECH_TIMEOUT = 6000;
/** How far the jaw opens in speech when there's no measurement, as a share of a comfortable opening. */
const TYPICAL_SPEECH = 0.35;

export function createCalibrator(start: Ms, { paintWith, mic, centre, previous }: CalibratorOptions): Calibrator {
  let clock: Ms = 0; // time spent with a face in view
  let last = start;
  let step: CalibrationStep = 'centre';
  let began: Ms = 0;
  let index = 0;
  let progress = 0;

  let neutral = previous.neutral;
  let jaw = previous.jaw;
  let brow = previous.brow;
  let settler = createSettler(0, CENTRE);
  const resting = { jaw: [] as number[], brow: [] as number[] };

  const corners: { across: number; along: number }[] = [];
  let tries: { across: number; along: number }[] = [];

  const peaks: number[] = [];
  let peak: number | null = null;
  const opened: { signal: number; yaw: number; pitch: number }[] = [];
  let tip = { yaw: 0, pitch: 0 };

  const speaking: number[] = [];
  let spokeFor: Ms = 0;
  let spokeAt: Ms = 0;

  const eyebrows = paintWith === 'eyebrows';

  function go(next: CalibrationStep) {
    step = next;
    began = clock;
    index = 0;
    progress = 0;
    if (step === 'gesture' && paintWith === 'voice') go('done');
    else if (step === 'speech' && (!mic || paintWith !== 'mouth')) {
      jaw = { ...jaw, speech: assumedSpeech() };
      go('done');
    }
  }

  const assumedSpeech = () => jaw.rest + TYPICAL_SPEECH * (jaw.open - jaw.rest);

  function centreStep(face: FaceSignals) {
    resting.jaw.push(face.jawOpen);
    resting.brow.push(face.browUp);
    const pose = settler.push(clock, face.head);
    progress = settler.progress;
    if (!pose) return;
    neutral = pose;
    // Keep the old opening, but never let resting and open run into each other.
    const restJaw = percentile(resting.jaw, 0.5);
    const restBrow = percentile(resting.brow, 0.5);
    jaw = { rest: restJaw, open: Math.max(previous.jaw.open, restJaw + SMALLEST_OPENING), speech: previous.jaw.speech };
    brow = { rest: restBrow, raised: Math.max(previous.brow.raised, restBrow + SMALLEST_OPENING) };
    go('corners');
    settler = createSettler(clock, CORNER);
  }

  function cornerStep(face: FaceSignals) {
    const corner = CORNERS[index];
    const towards = ({ yaw, pitch }: HeadAngles) => ({ across: yaw * corner.yaw, along: pitch * corner.pitch });
    const now = towards(anglesFrom(neutral, face.head));
    tries.push(now);

    const pose = settler.push(clock, face.head);
    const late = clock - began >= CORNER.timeout;
    // On the way from one corner to the next the head is already well out to one side, so it has to be on
    // the right side of neutral both ways before it counts as having arrived.
    const arrived = now.across > -1 && now.along > -1 && (now.across + now.along) / Math.SQRT2 >= SET_OFF;
    progress = arrived ? settler.progress : 0;
    if (!late && !(pose && arrived)) return;

    // Out of time: use how far they got, short of the very furthest, which could just be a shake.
    const furthest = (way: 'across' | 'along') => percentile(tries.map((a) => a[way]), 0.9);
    corners.push(late || !pose ? { across: furthest('across'), along: furthest('along') } : towards(anglesFrom(neutral, pose)));
    tries = [];
    began = clock;
    settler = createSettler(clock, CORNER);
    progress = 0;
    if (++index === CORNERS.length) go('gesture');
  }

  function gestureStep(face: FaceSignals) {
    const signal = eyebrows ? face.browUp : face.jawOpen;
    const rest = eyebrows ? brow.rest : jaw.rest;
    // During the first opening they may still be turning back from the last corner.
    if (!eyebrows && peaks.length > 0) opened.push({ signal, ...anglesFrom(neutral, face.head) });
    if (peak === null) {
      if (signal >= rest + OPENING_RISE) peak = signal;
    } else {
      peak = Math.max(peak, signal);
      if (signal <= rest + 0.4 * (peak - rest)) {
        peaks.push(peak);
        peak = null;
        index = Math.min(peaks.length, OPENINGS - 1);
      }
    }
    progress = (peaks.length + (peak === null ? 0 : 0.5)) / OPENINGS;
    if (peaks.length < OPENINGS && clock - began < GESTURE_TIMEOUT) return;

    if (peaks.length > 0) {
      const mean = peaks.reduce((sum, p) => sum + p, 0) / peaks.length;
      const open = rest + Math.max(SMALLEST_OPENING, EASE * (mean - rest));
      if (eyebrows) brow = { rest, raised: open };
      else {
        jaw = { ...jaw, open };
        tip = { yaw: tipping('yaw'), pitch: tipping('pitch') };
      }
    }
    go('speech');
  }

  /**
   * How far the head turned for a full opening: the slope of the best straight line through every moment
   * of the second one. Anyone who looked around instead of at the dot gives nonsense, so it's kept within reason.
   */
  function tipping(way: 'yaw' | 'pitch') {
    const mean = (pick: (o: (typeof opened)[number]) => number) => opened.reduce((sum, o) => sum + pick(o), 0) / opened.length;
    const signal = mean((o) => o.signal);
    const angle = mean((o) => o[way]);
    const spread = opened.reduce((sum, o) => sum + (o.signal - signal) ** 2, 0);
    if (!(spread > 0)) return 0; // no second opening to learn from
    const slope = opened.reduce((sum, o) => sum + (o.signal - signal) * (o[way] - angle), 0) / spread;
    return Math.max(-LARGEST_TIP, Math.min(LARGEST_TIP, slope * (jaw.open - jaw.rest)));
  }

  function speechStep(face: FaceSignals, voice: VoiceState, elapsed: Ms) {
    if (voice.active) {
      speaking.push(face.jawOpen);
      spokeFor += elapsed;
      spokeAt = clock;
    }
    progress = Math.min(1, spokeFor / SPEECH_ENOUGH);
    const finished = spokeFor >= SPEECH_ENOUGH && clock - spokeAt >= SPEECH_QUIET;
    if (!finished && clock - began < SPEECH_TIMEOUT) return;
    const measured = speaking.length > 0 ? percentile(speaking, 0.95) : assumedSpeech();
    jaw = { ...jaw, speech: Math.min(jaw.open, Math.max(jaw.rest, measured)) };
    go('done');
  }

  function range(): HeadRange {
    const mean = (a: number, b: number) => (EASE * (a + b)) / 2;
    const limit = (value: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, value));
    const [tl, tr, br, bl] = corners;
    return {
      left: limit(mean(tl.across, bl.across), LIMITS.across),
      right: limit(mean(tr.across, br.across), LIMITS.across),
      up: limit(mean(tl.along, tr.along), LIMITS.along),
      down: limit(mean(br.along, bl.along), LIMITS.along),
    };
  }

  return {
    face(t, face, voice) {
      const elapsed = Math.min(100, Math.max(0, t - last));
      last = t;
      if (!face.tracked) return;
      clock += elapsed;
      if (step === 'centre') centreStep(face);
      else if (step === 'corners') cornerStep(face);
      else if (step === 'gesture') gestureStep(face);
      else if (step === 'speech') speechStep(face, voice, elapsed);
    },
    progress() {
      const prompts: Record<CalibrationStep, string> = {
        centre: 'Look at the dot and hold still',
        corners: index === 0 ? 'Point your nose at each corner, as far as is comfortable' : 'And the next corner',
        gesture: eyebrows ? 'Look at the dot. Raise your eyebrows, then relax. Twice' : 'Look at the dot. Open your mouth, then close it. Twice',
        speech: 'Say teal, coral, navy',
        done: 'Ready',
      };
      const dot = step === 'corners' ? CORNERS[index].dot : step === 'centre' || step === 'gesture' ? centre : null;
      return { step, index, progress: step === 'done' ? 1 : progress, prompt: prompts[step], dot };
    },
    get neutral() {
      return step === 'centre' ? null : neutral;
    },
    result() {
      return step === 'done' ? { neutral, range: range(), jaw, brow, tip } : null;
    },
  };
}

function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}
