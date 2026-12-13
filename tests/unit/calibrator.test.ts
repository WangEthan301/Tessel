import { describe, expect, test } from 'vitest';
import { createCalibrator, createSettler } from '../../src/core/head/calibrator';
import { angleBetween, anglesFrom, normalise, poseAt } from '../../src/core/head/rotationFit';
import { DEFAULT_CALIBRATION } from '../../src/core/settings';
import type { Calibration, PaintWith, Quat, VoiceState } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

interface Person {
  rest?: Quat;
  /** Furthest they can comfortably turn each way. */
  left?: number; right?: number; up?: number; down?: number;
  jawRest?: number; jawOpen?: number; speech?: number;
  opensMouth?: boolean; speaks?: boolean; still?: number; paintWith?: PaintWith; mic?: boolean;
  /** Degrees their head tips back as the mouth opens. */
  tips?: number;
  /** How many times they open their mouth, whatever they were asked. */
  opens?: number;
  /** Where they look from their second opening on, instead of at the dot. */
  glance?: { yaw: number; pitch: number };
  /** Share of frames in which the camera gets it badly wrong. */
  glitches?: number;
  /** Share of frames without a face. */
  hidden?: number;
  /** Degrees a second. */
  turns?: number;
  seed?: number;
}

/** Someone who watches the dot and does what they're asked, as well as they can. */
function calibrate(person: Person = {}) {
  const p = { rest: [1, 0, 0, 0] as Quat, left: 18, right: 16, up: 11, down: 12, jawRest: 0.03, jawOpen: 0.55, speech: 0.22, opensMouth: true, speaks: true, still: 0.25, paintWith: 'mouth' as PaintWith, mic: true, tips: 0, opens: Infinity, glance: { yaw: 0, pitch: 0 }, glitches: 0, hidden: 0, turns: Infinity, seed: 5, ...person };
  const random = mulberry32(p.seed);
  const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const calibrator = createCalibrator(0, { paintWith: p.paintWith, mic: () => p.mic, centre: { x: 0.36, y: 0.48 }, previous: DEFAULT_CALIBRATION });
  let yaw = 0, pitch = 0, t = 0, stepped = 0, asked = 0, before = '';
  const steps: string[] = [];
  const waits: Record<string, number> = {};
  while (!calibrator.result() && t < 120_000) {
    t += 33.3;
    const { step, index, dot } = calibrator.progress();
    if (step + index !== before) {
      before = step + index;
      stepped = t;
      if (steps[steps.length - 1] !== step) steps.push(step);
    }
    const since = t - stepped;
    waits[before] = since / 1000;
    const goal = { yaw: 0, pitch: 0 };
    if (step === 'corners' && dot && since > 250) {
      goal.yaw = dot.x < 0.5 ? -p.left : p.right;
      goal.pitch = dot.y < 0.5 ? p.up : -p.down;
    }
    // It takes a moment to read what to do next.
    if (step !== 'gesture') asked = t;
    const reading = t - asked - 800;
    const round = Math.floor(reading / 1400);
    if (step === 'gesture' && round >= 1) Object.assign(goal, p.glance);
    if (step !== 'corners' || since > 250) {
      const most = (p.turns * 33.3) / 1000;
      const towards = (from: number, to: number) => Math.max(-most, Math.min(most, (to - from) * 0.16));
      yaw += towards(yaw, goal.yaw);
      pitch += towards(pitch, goal.pitch);
    }
    const opening = step === 'gesture' && p.opensMouth && round >= 0 && round < p.opens && reading % 1400 < 700 ? 1 : 0;
    const talking = step === 'speech' && p.speaks && since > 500 && since < 2000;
    const voice: VoiceState = { active: talking, onset: null, lastLoud: null, levelDb: 0, floorDb: 0 };
    const wrong = random() < p.glitches ? 6 : 0;
    calibrator.face(t, {
      tracked: random() >= p.hidden,
      head: poseAt(p.rest, yaw + p.still * normal() + wrong, pitch + p.tips * opening + p.still * normal() - wrong),
      jawOpen: talking ? p.jawRest + (p.speech - p.jawRest) * Math.abs(Math.sin(t / 60)) : p.jawRest + opening * (p.jawOpen - p.jawRest) + 0.005 * normal(),
      browUp: 0.05 + opening * 0.5,
    }, voice);
  }
  return { result: calibrator.result() as Calibration, seconds: t / 1000, steps, waits };
}

describe('calibration', () => {
  test('measures someone who does as they are asked, in under twenty seconds', () => {
    const { result, seconds, steps } = calibrate();
    expect(steps).toEqual(['centre', 'corners', 'gesture', 'speech']);
    expect(seconds).toBeLessThan(20);
    expect(result.range.left).toBeCloseTo(18 * 0.9, 0);
    expect(result.range.right).toBeCloseTo(16 * 0.9, 0);
    expect(result.range.up).toBeCloseTo(11 * 0.9, 0);
    expect(result.range.down).toBeCloseTo(12 * 0.9, 0);
    expect(result.jaw.rest).toBeCloseTo(0.03, 1);
    expect(result.jaw.open).toBeGreaterThan(0.45);
    expect(result.jaw.open).toBeLessThan(0.55);
    expect(result.jaw.speech).toBeGreaterThan(0.17);
    expect(result.jaw.speech).toBeLessThan(0.23);
  });

  test('learns how far the head tips back as the mouth opens', () => {
    for (const tips of [0, 3, 6]) {
      const { result } = calibrate({ tips });
      expect(Math.abs(result.tip.pitch - 0.9 * tips)).toBeLessThan(0.5);
      expect(Math.abs(result.tip.yaw)).toBeLessThan(0.5);
    }
  });

  test('would rather not know how far the head tips than get it wrong', () => {
    const none = { yaw: 0, pitch: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      expect(calibrate({ seed, tips: 3, opens: 1 }).result.tip).toEqual(none);
      for (const glance of [{ yaw: 5, pitch: -3 }, { yaw: -2.5, pitch: 0 }, { yaw: 0, pitch: -6 }]) {
        expect(calibrate({ seed, tips: 3, glance }).result.tip).toEqual(none);
      }
    }
  });

  test('never keeps anyone waiting on a circle, however shaky the picture', () => {
    for (const still of [0.25, 0.5, 0.7, 1]) {
      for (const glitches of [0, 0.1]) {
        for (let seed = 1; seed <= 20; seed++) {
          const { seconds, waits, result } = calibrate({ still, glitches, seed });
          const circles = Object.entries(waits).filter(([step]) => /^(centre|corners)/.test(step));
          expect(circles).toHaveLength(5);
          for (const [step, wait] of circles) expect(wait, `${step} with ${still} degrees of shake`).toBeLessThan(4.1);
          expect(seconds).toBeLessThan(20);
          // Being quick must not come at the cost of measuring the wrong thing.
          expect(Math.abs(result.range.left - 16.2)).toBeLessThan(2);
          expect(Math.abs(result.range.up - 9.9)).toBeLessThan(2);
        }
      }
    }
  });

  test('gives someone who turns slowly the time to get there', () => {
    const { result } = calibrate({ turns: 6 });
    expect(result.range.left).toBeGreaterThan(14.5);
    expect(result.range.right).toBeGreaterThan(13);
  });

  test('takes a tilted resting pose as neutral', () => {
    const rest = normalise([0.96, 0.12, 0.05, 0.2]);
    const { result } = calibrate({ rest });
    expect(angleBetween(result.neutral, rest)).toBeLessThan(1.2);
    const { yaw, pitch } = anglesFrom(result.neutral, poseAt(rest, 10, 0));
    expect(yaw).toBeGreaterThan(8.5);
    expect(Math.abs(pitch)).toBeLessThan(1.5);
  });

  test('respects someone who can hardly turn one way', () => {
    const { result } = calibrate({ left: 14, right: 1.5, up: 4, down: 0 });
    expect(result.range.left).toBeGreaterThan(11);
    expect(result.range.right).toBe(4);
    expect(result.range.down).toBe(3);
  });

  test('always finishes, even when nothing it asks for happens', () => {
    const { result, seconds } = calibrate({ left: 0, right: 0, up: 0, down: 0, opensMouth: false, speaks: false });
    expect(seconds).toBeLessThan(60);
    expect(result.range).toEqual({ left: 4, right: 4, up: 3, down: 3 });
    expect(result.jaw.open).toBe(DEFAULT_CALIBRATION.jaw.open);
    expect(result.jaw.speech).toBeGreaterThan(result.jaw.rest);
    expect(result.jaw.speech).toBeLessThan(result.jaw.open);
  });

  test('does not mistake a strong shake for a wide range', () => {
    const { result } = calibrate({ left: 0, right: 0, up: 0, down: 0, still: 2 });
    for (const reach of Object.values(result.range)) expect(reach).toBeLessThan(5);
  });

  test('leaves out what does not apply', () => {
    expect(calibrate({ paintWith: 'voice' }).steps).toEqual(['centre', 'corners']);
    expect(calibrate({ mic: false }).steps).toEqual(['centre', 'corners', 'gesture']);
    const brows = calibrate({ paintWith: 'eyebrows' });
    expect(brows.steps).toEqual(['centre', 'corners', 'gesture']);
    expect(brows.result.brow.raised).toBeGreaterThan(0.45);
    expect(brows.result.jaw.open).toBe(DEFAULT_CALIBRATION.jaw.open);
  });

  test('keeps resting and open apart for someone whose mouth rests open', () => {
    const { result } = calibrate({ jawRest: 0.48, opensMouth: false });
    expect(result.jaw.open - result.jaw.rest).toBeGreaterThan(0.0999);
  });
});

describe('asking for three colours', () => {
  const silence: VoiceState = { active: false, onset: null, lastLoud: null, levelDb: -70, floorDb: -70 };
  const sound = { ...silence, active: true };

  /** Someone who has got as far as being asked to speak. */
  function asked({ recognising = false } = {}) {
    const c = createCalibrator(0, { paintWith: 'mouth', mic: () => true, centre: { x: 0.5, y: 0.5 }, previous: DEFAULT_CALIBRATION });
    c.listening(recognising);
    let t = 0;
    const frame = (jawOpen: number, voice = silence, interrupted = false) => c.face((t += 33), { tracked: true, head: [1, 0, 0, 0], jawOpen, browUp: 0 }, voice, interrupted);
    for (let i = 0; c.progress().step !== 'speech' && t < 60_000; i++) frame(c.progress().step === 'gesture' && i % 40 < 20 ? 0.5 : 0.02);
    const during = (ms: number, act: (i: number) => void) => { for (let i = 0; i * 33 < ms; i++) act(i); };
    const talk = (i: number) => frame(0.02 + 0.15 * Math.abs(Math.sin(i / 2)), sound);
    return { c, frame, during, talk };
  }

  test('a noisy room, or Tessel reading the question out, is not an answer', () => {
    const { c, frame, during } = asked();
    during(800, () => frame(0.02)); // their mouth has only just closed
    during(5000, () => frame(0.02, sound)); // the television
    during(8000, (i) => frame(0.02 + 0.15 * Math.abs(Math.sin(i / 2)), sound, true)); // they are practising while it talks
    during(8000, () => frame(0.02, sound));
    expect(c.progress()).toMatchObject({ step: 'speech', progress: 0 });
  });

  test('waits for the words themselves when it can recognise them, and ticks them off in any order', () => {
    const { c, during, talk, frame } = asked({ recognising: true });
    during(4000, talk); // asking somebody else what to say
    during(4000, () => frame(0.02));
    expect(c.progress().step).toBe('speech');
    c.heard('navy');
    c.heard('navy');
    expect(c.progress().words).toEqual([{ word: 'teal', heard: false }, { word: 'coral', heard: false }, { word: 'navy', heard: true }]);
    during(9000, () => frame(0.02));
    c.heard('teal');
    during(9000, () => frame(0.02));
    expect(c.progress()).toMatchObject({ step: 'speech' });
    c.heard('coral');
    frame(0.02);
    expect(c.result()?.jaw.speech).toBeGreaterThan(0.1);
  });

  test('and nobody who cannot speak is kept there', () => {
    const { c, during, frame } = asked({ recognising: true });
    during(12_500, () => frame(0.02));
    expect(c.result()).not.toBeNull();
  });
});

describe('waiting for the head to settle', () => {
  const options = { minWait: 300, stillFor: 450, spread: 1.2, timeout: 5000 };

  test('waits out movement, then gives the resting place', () => {
    const settler = createSettler(0, options);
    let found: Quat | null = null;
    let t = 0;
    for (; !found && t < 6000; t += 33) found = settler.push(t, poseAt([1, 0, 0, 0], t < 1000 ? 20 - t / 50 : 0, 0));
    expect(t).toBeGreaterThan(1200);
    expect(t).toBeLessThan(1700);
    expect(Math.abs(anglesFrom([1, 0, 0, 0], found!).yaw)).toBeLessThan(1.2);
  });

  test('does not wait for ever, and does not count time without a face', () => {
    const settler = createSettler(0, options);
    const shaky = (t: number) => poseAt([1, 0, 0, 0], 6 * Math.sin(t / 50), 0);
    for (let t = 0; t < 4000; t += 33) expect(settler.push(t, shaky(t))).toBeNull();
    for (let t = 20_000; t < 20_900; t += 33) expect(settler.push(t, shaky(t))).toBeNull();
    let found: Quat | null = null;
    for (let t = 20_900; !found && t < 23_000; t += 33) found = settler.push(t, shaky(t));
    expect(found).not.toBeNull();
  });
});
