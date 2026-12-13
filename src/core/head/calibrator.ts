import type { Calibration, CalibrationProgress, CalibrationStep, FaceSignals, HeadRange, Ms, PaintWith, Point, Quat, VoiceState } from '../types';
import { anglesFrom, medianPose, turnBetween, type HeadAngles } from './rotationFit';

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
  /** Where the head is now, as near as can be told with the glitches left out. */
  readonly pose: Quat | null;
}

export interface SettlerOptions {
  minWait: Ms;
  stillFor: Ms;
  /** Degrees. How close together the poses have to be. */
  spread: number;
  timeout: Ms;
}

/** A camera has its bad frames, so this share of them may be anywhere at all. */
const GLITCHES = 0.2;
/** A poor camera makes the stillest head look shaky, so by half time what counts as still is this much looser. */
const LENIENT = 2.5;
/**
 * But a head that is going somewhere isn't still. Degrees, from the first half of the wait to the second, or
 * this many times the wobble in each half, since a shaky picture makes the two halves differ by itself.
 */
const DRIFT = 0.9;
const DRIFT_PER_WOBBLE = 1.4;

export function createSettler(start: Ms, { minWait, stillFor, spread, timeout }: SettlerOptions): Settler {
  let still: { t: Ms; head: Quat }[] = [];
  /** Still or not. If time runs out, the middle of all of it is a better guess than the latest few. */
  let lately: typeof still = [];
  let last: Ms | null = null;
  let progress = 0;
  let pose: Quat | null = null;

  const middle = (of: typeof still) => medianPose(of.map((s) => s.head));
  function steady(allowed: number) {
    const at = middle(still);
    const strays = still.filter((s) => turnBetween(s.head, at) > allowed).length;
    if (strays > GLITCHES * still.length) return false;
    if (still.length < 8) return true;
    const halves = [still.slice(0, still.length >> 1), still.slice(still.length >> 1)];
    const [from, to] = halves.map(middle);
    const wobble = percentile([...halves[0].map((s) => turnBetween(s.head, from)), ...halves[1].map((s) => turnBetween(s.head, to))], 0.5);
    return turnBetween(from, to) <= Math.max(DRIFT, DRIFT_PER_WOBBLE * wobble);
  }

  return {
    push(t, head) {
      if (last !== null && t - last > 400) {
        // The face was gone for a while. Start again, and don't count the time against them.
        start += t - last;
        still = [];
        lately = [];
      }
      last = t;
      still.push({ t, head });
      lately.push({ t, head });
      while (lately[0].t < t - Math.max(1000, stillFor)) lately.shift();
      // There is nothing to gain from remembering more than this, and it would be slower to get over.
      while (still.length > 2 && still[1].t <= t - stillFor) still.shift();
      const waited = Math.min(1, (2 * (t - start)) / timeout);
      const allowed = spread * (1 + (LENIENT - 1) * waited);
      while (still.length > 1 && !steady(allowed)) still.shift();
      // The later half, because a head that is just arriving has crept a little further since the earlier one.
      pose = middle(still.slice(still.length >> 1));
      const held = t - still[0].t;
      progress = Math.min(1, held / stillFor);
      if (held >= stillFor && t - start >= minWait) return middle(still);
      return t - start >= timeout ? middle(lately) : null;
    },
    get progress() {
      return progress;
    },
    get pose() {
      return pose;
    },
  };
}

export interface Calibrator {
  /** `interrupted` is true while Tessel itself is talking, when nobody can be expected to answer. */
  face(t: Ms, face: FaceSignals, voice: VoiceState, interrupted?: boolean): void;
  /** One of WORDS has been recognised. */
  heard(word: string): void;
  /** Whether words are being recognised, or only loudness is known. */
  listening(on: boolean): void;
  progress(): CalibrationProgress;
  /** How the head rests, as soon as that's known. */
  readonly neutral: Quat | null;
  /** Null until it's finished. */
  result(): Calibration | null;
}

export interface CalibratorOptions {
  paintWith: PaintWith;
  /** Whether there is a microphone to hear them speak, asked when it matters, since it can start later than the camera. */
  mic: () => boolean;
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

const CENTRE: SettlerOptions = { minWait: 600, stillFor: 700, spread: 1.4, timeout: 4000 };
const CORNER: SettlerOptions = { minWait: 500, stillFor: 450, spread: 1.4, timeout: 4000 };
/** Someone who turns slowly and is still on their way gets this much longer, but never more than that. */
const STILL_GOING = { within: 700, gained: 1, most: 8000 };
/** Someone who hasn't set off yet may still be reading, or deciding how to. */
const SETTING_OFF_MS = 6500;
/** Having got there, they have to have gone no further for this long. A pause on the way isn't a corner. */
const ARRIVED_MS = 450;
/** Degrees towards a corner that show someone has set off for it. */
const SET_OFF = 2.5;
/** An opening is brought in a little, so reaching it isn't a stretch. */
const EASE = 0.9;
/** The edges of the screen are where the corners were. Any nearer and the pointer feels twitchy. */
const REACH = 1;
const LIMITS = { across: [4, 35], along: [3, 25] } as const;

const OPENINGS = 2;
const OPENING_RISE = 0.12;
const GESTURE_TIMEOUT = 9000;
const SMALLEST_OPENING = 0.1;
/** Once the mouth has closed for the last time, the head takes this long to come to rest again. */
const COMING_TO_REST = 450;
/**
 * What opening the mouth does to the head is taken off again, for good, every time it opens. Learned wrongly
 * it would throw the pointer about, which is far worse than leaving it alone. So it is believed only if the
 * head came back to where it was before each opening, and each opening did the same. Degrees.
 */
const CAME_BACK = 1.2;
const AGREES = 1.5;
const FEWEST = 4;
const TIP_LIMITS = { yaw: [-2.5, 2.5], pitch: [-4, 8] } as const;

/** What they are asked to say: mouths open to different widths for each. */
export const WORDS = ['teal', 'coral', 'navy'] as const;
const SPEECH_ENOUGH = 900;
const SPEECH_QUIET = 900;
const SPEECH_TIMEOUT = 12_000;
/** A voice only counts as theirs if their jaw moved by at least this much around then, as the camera measures it. */
const JAW_STIRS = 0.03;
const JAW_STIRS_MS = 400;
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
  let lips = previous.lips ?? 0;
  const resting = { jaw: [] as number[], brow: [] as number[], lips: [] as number[] };

  const corners: { across: number; along: number }[] = [];
  let tries: { across: number; along: number }[] = [];

  const openings: { from: Ms; to: Ms; peak: number }[] = [];
  let opening: { from: Ms; peak: number } | null = null;
  const watched: ({ t: Ms; signal: number } & HeadAngles)[] = [];
  let tip = { yaw: 0, pitch: 0 };
  /** The furthest towards the corner so far, and when they last got further. */
  let furthestOut = 0;
  let gainedAt: Ms = 0;

  const speaking: number[] = [];
  let spokeFor: Ms = 0;
  let spokeAt: Ms = 0;
  const said = new Set<string>();
  let recognising = false;
  let jaws: { t: Ms; jaw: number }[] = [];

  const eyebrows = paintWith === 'eyebrows';

  function go(next: CalibrationStep) {
    step = next;
    began = clock;
    index = 0;
    progress = 0;
    if (step === 'gesture' && paintWith === 'voice') go('done');
    else if (step === 'speech' && (!mic() || paintWith !== 'mouth')) {
      jaw = { ...jaw, speech: assumedSpeech() };
      go('done');
    }
  }

  const assumedSpeech = () => jaw.rest + TYPICAL_SPEECH * (jaw.open - jaw.rest);

  function centreStep(face: FaceSignals) {
    resting.jaw.push(face.jawOpen);
    resting.brow.push(face.browUp);
    resting.lips.push(face.lips ?? 0);
    const pose = settler.push(clock, face.head);
    progress = settler.progress;
    if (!pose) return;
    neutral = pose;
    lips = percentile(resting.lips, 0.5);
    // Keep the old opening, but never let resting and open run into each other.
    const restJaw = percentile(resting.jaw, 0.5);
    const restBrow = percentile(resting.brow, 0.5);
    jaw = { rest: restJaw, open: Math.max(previous.jaw.open, restJaw + SMALLEST_OPENING), speech: previous.jaw.speech };
    brow = { rest: restBrow, raised: Math.max(previous.brow.raised, restBrow + SMALLEST_OPENING) };
    go('corners');
    settler = createSettler(clock, CORNER);
  }

  function cornerStep(face: FaceSignals, interrupted: boolean) {
    const corner = CORNERS[index];
    const towards = ({ yaw, pitch }: HeadAngles) => ({ across: yaw * corner.yaw, along: pitch * corner.pitch });
    tries.push(towards(anglesFrom(neutral, face.head)));

    // It gives a pose when time is up as well, which is not the same as being still.
    const still = settler.push(clock, face.head) !== null && settler.progress === 1;
    const now = towards(anglesFrom(neutral, settler.pose ?? face.head));
    const out = (now.across + now.along) / Math.SQRT2;
    if (out > furthestOut + STILL_GOING.gained) {
      furthestOut = out;
      gainedAt = clock;
    }
    // Nobody need hurry while the instructions are still being read out.
    if (interrupted && furthestOut < SET_OFF) began = clock;
    const spent = clock - began;
    const late = spent >= (furthestOut < SET_OFF ? SETTING_OFF_MS : CORNER.timeout) && (clock - gainedAt >= STILL_GOING.within || spent >= STILL_GOING.most);
    // On the way from one corner to the next the head is already well out to one side, so it has to be on
    // the right side of neutral both ways before it counts as having arrived.
    const arrived = now.across > -1 && now.along > -1 && out >= SET_OFF && clock - gainedAt >= ARRIVED_MS;
    progress = arrived ? settler.progress : 0;
    if (!late && !(still && arrived)) return;

    // Out of time: use how far they got, short of the very furthest, which could just be a shake.
    const furthest = (way: 'across' | 'along') => percentile(tries.map((a) => a[way]), 0.9);
    corners.push(still && arrived ? now : { across: furthest('across'), along: furthest('along') });
    tries = [];
    furthestOut = 0;
    gainedAt = began = clock;
    settler = createSettler(clock, CORNER);
    progress = 0;
    if (++index === CORNERS.length) go('gesture');
  }

  function gestureStep(face: FaceSignals) {
    const signal = eyebrows ? face.browUp : face.jawOpen;
    const rest = eyebrows ? brow.rest : jaw.rest;
    watched.push({ t: clock, signal, ...anglesFrom(neutral, face.head) });
    if (opening === null) {
      if (openings.length < OPENINGS && signal >= rest + OPENING_RISE) opening = { from: clock, peak: signal };
    } else {
      opening.peak = Math.max(opening.peak, signal);
      if (signal <= rest + 0.4 * (opening.peak - rest)) {
        openings.push({ ...opening, to: clock });
        opening = null;
        index = Math.min(openings.length, OPENINGS - 1);
      }
    }
    progress = (openings.length + (opening === null ? 0 : 0.5)) / OPENINGS;
    const finished = openings.length === OPENINGS && clock - openings[OPENINGS - 1].to >= COMING_TO_REST;
    if (!finished && clock - began < GESTURE_TIMEOUT) return;

    if (openings.length > 0) {
      const mean = openings.reduce((sum, o) => sum + o.peak, 0) / openings.length;
      const open = rest + Math.max(SMALLEST_OPENING, EASE * (mean - rest));
      if (eyebrows) brow = { rest, raised: open };
      else {
        jaw = { ...jaw, open };
        tip = tipping();
      }
    }
    go('speech');
  }

  /** How far the head turns by itself for a full opening. Nothing at all, unless both openings say the same. */
  function tipping(): HeadAngles {
    const none = { yaw: 0, pitch: 0 };
    const told: HeadAngles[] = [];
    for (const { from, to, peak } of openings) {
      const wide = jaw.rest + 0.75 * (peak - jaw.rest);
      const before = watched.filter((w) => w.t >= from - 500 && w.t <= from - 100);
      const during = watched.filter((w) => w.t >= from && w.t <= to && w.signal >= wide);
      const after = watched.filter((w) => w.t >= to + 130 && w.t <= to + COMING_TO_REST);
      if (Math.min(before.length, during.length, after.length) < FEWEST) return none;
      const usual = (of: typeof watched, way: 'yaw' | 'pitch') => percentile(of.map((w) => w[way]), 0.5);
      const level = (percentile(during.map((w) => w.signal), 0.5) - jaw.rest) / (jaw.open - jaw.rest);
      const turned = (way: 'yaw' | 'pitch') => {
        if (Math.abs(usual(before, way) - usual(after, way)) > CAME_BACK) return null;
        return (usual(during, way) - (usual(before, way) + usual(after, way)) / 2) / level;
      };
      const [yaw, pitch] = [turned('yaw'), turned('pitch')];
      if (yaw === null || pitch === null) return none;
      told.push({ yaw, pitch });
    }
    if (told.length < OPENINGS) return none;
    const [a, b] = told;
    if (Math.abs(a.yaw - b.yaw) > AGREES || Math.abs(a.pitch - b.pitch) > AGREES) return none;
    const within = (value: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, value));
    return { yaw: within((a.yaw + b.yaw) / 2, TIP_LIMITS.yaw), pitch: within((a.pitch + b.pitch) / 2, TIP_LIMITS.pitch) };
  }

  function speechStep(face: FaceSignals, voice: VoiceState, elapsed: Ms, interrupted: boolean) {
    jaws.push({ t: clock, jaw: face.jawOpen });
    jaws = jaws.filter((j) => j.t >= clock - JAW_STIRS_MS);
    if (interrupted) {
      began = clock;
      jaws = [];
      return;
    }
    const stirred = Math.max(...jaws.map((j) => j.jaw)) - Math.min(...jaws.map((j) => j.jaw)) >= JAW_STIRS;
    if (voice.active && stirred) {
      speaking.push(face.jawOpen);
      spokeFor += elapsed;
      spokeAt = clock;
    }
    // Hearing the words is the only sure sign they've been said. Without a recogniser, go by the sound and the jaw.
    const all = said.size === WORDS.length;
    progress = all ? 1 : recognising ? said.size / WORDS.length : Math.min(1, spokeFor / SPEECH_ENOUGH);
    const finished = all || (!recognising && spokeFor >= SPEECH_ENOUGH && clock - spokeAt >= SPEECH_QUIET);
    if (!finished && clock - began < SPEECH_TIMEOUT) return;
    const measured = speaking.length > 0 ? percentile(speaking, 0.95) : assumedSpeech();
    jaw = { ...jaw, speech: Math.min(jaw.open, Math.max(jaw.rest, measured)) };
    go('done');
  }

  function range(): HeadRange {
    const mean = (a: number, b: number) => (REACH * (a + b)) / 2;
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
    heard(word) {
      if (step !== 'speech' || said.has(word)) return;
      said.add(word);
      began = clock; // they're getting there, so there's no hurry
    },
    listening(on) {
      recognising = on;
    },
    face(t, face, voice, interrupted = false) {
      const elapsed = Math.min(100, Math.max(0, t - last));
      last = t;
      if (!face.tracked) return;
      clock += elapsed;
      if (step === 'centre') centreStep(face);
      else if (step === 'corners') cornerStep(face, interrupted);
      else if (step === 'gesture') gestureStep(face);
      else if (step === 'speech') speechStep(face, voice, elapsed, interrupted);
    },
    progress() {
      const prompts: Record<CalibrationStep, string> = {
        centre: 'Point your nose at the dot and hold still',
        corners: index === 0 ? 'Turn your head to each corner, as far as is comfortable' : 'And the next corner',
        gesture: eyebrows ? 'Face the dot. Raise your eyebrows, then relax. Twice' : 'Face the dot. Open your mouth, then close it. Twice',
        speech: `Say ${WORDS.join(', ')}`,
        done: 'Ready',
      };
      const dot = step === 'corners' ? CORNERS[index].dot : step === 'centre' || step === 'gesture' ? centre : null;
      return {
        step,
        index,
        progress: step === 'done' ? 1 : progress,
        prompt: prompts[step],
        dot,
        ...(step === 'speech' && { words: WORDS.map((word) => ({ word, heard: said.has(word) })) }),
      };
    },
    get neutral() {
      return step === 'centre' ? null : neutral;
    },
    result() {
      return step === 'done' ? { neutral, range: range(), jaw, brow, lips, tip } : null;
    },
  };
}

function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}
