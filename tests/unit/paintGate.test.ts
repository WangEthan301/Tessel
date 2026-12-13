import { describe, expect, test } from 'vitest';
import { type GateEvent, type GateInput, createPaintGate } from '../../src/core/paint/paintGate';
import { createVoiceActivity } from '../../src/core/paint/voiceActivity';
import { DEFAULT_TUNING } from '../../src/core/settings';
import type { Ms, VoiceState } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

type Timed = GateEvent & { t: Ms };

const CAMERA_DELAY = 80;
const MIC_DELAY = 20;
const ROOM_DB = -62;
const VOICE_DB = -28;
const SILENT: VoiceState = { active: false, onset: null, lastLoud: null, levelDb: ROOM_DB, floorDb: ROOM_DB };

const smooth = (x: number) => x * x * (3 - 2 * x);

/** What one person's jaw and voice do, millisecond by millisecond. */
class Scene {
  readonly jaw: Float32Array;
  readonly sound: Float32Array;
  constructor(readonly length: Ms) {
    this.jaw = new Float32Array(length);
    this.sound = new Float32Array(length).fill(ROOM_DB);
  }

  /** Opens the jaw to `level` and closes it again. `wobble` is a share of the level. */
  open(from: Ms, { rise, hold, fall, level = 1, wobble = 0 }: { rise: Ms; hold: Ms; fall: Ms; level?: number; wobble?: number }) {
    for (let i = 0; i < rise + hold + fall; i++) {
      const at = Math.floor(from + i);
      const shape = i < rise ? smooth(i / rise) : i < rise + hold ? 1 : 1 - smooth((i - rise - hold) / fall);
      if (at < this.length) this.jaw[at] = Math.max(this.jaw[at], level * shape * (1 + wobble * Math.sin(i / 37)));
    }
    return this;
  }

  speak(from: Ms, to: Ms, db = VOICE_DB) {
    this.sound.fill(db, Math.floor(from), Math.floor(to));
    return this;
  }

  /** Everything the gate does about it, hearing through the real voice detector. */
  play({ micLive = true, phase = 0, random = (): number => 0.5 } = {}): Timed[] {
    const gate = createPaintGate();
    const voice = createVoiceActivity();
    const events: Timed[] = [];
    let level = 0;
    for (let t = 0; t < this.length; t++) {
      const frame = t >= CAMERA_DELAY && (t + phase) % 33 === 0;
      const loudness = micLive && t >= MIC_DELAY && t % 20 === 0;
      if (frame) level = this.jaw[t - CAMERA_DELAY];
      if (loudness) voice.push(t, this.sound[t - MIC_DELAY] + 3 * (random() - 0.5), DEFAULT_TUNING);
      if (!frame && !loudness) continue;
      const input = { t, level, voice: voice.state, micLive, tracked: true, allowed: true };
      for (const event of gate.update(input, DEFAULT_TUNING)) events.push({ ...event, t });
    }
    return events;
  }
}

/** Drives a gate by hand, a camera frame at a time. */
function byHand() {
  const gate = createPaintGate();
  const events: Timed[] = [];
  let t = 0;
  return {
    gate,
    events,
    types: () => events.map((e) => e.type),
    get now() {
      return t;
    },
    /** Holds these conditions for `ms`. */
    run(ms: Ms, input: Partial<GateInput>) {
      for (const end = t + ms; t < end; ) {
        t += 33;
        const full = { t, level: 0, voice: SILENT, micLive: true, tracked: true, allowed: true, ...input };
        events.push(...gate.update(full, DEFAULT_TUNING).map((e) => ({ ...e, t })));
      }
      return this;
    },
  };
}

const speakingSince = (onset: Ms): VoiceState => ({ ...SILENT, active: true, onset, lastLoud: onset + 1e6 });

describe('opening the mouth to paint', () => {
  test('an opening holds the pointer, outlines the cell, paints, and lets go when the mouth has closed', () => {
    const { events } = byHand().run(99, {}).run(66, { level: 0.4 }).run(1000, { level: 1 }).run(300, { level: 0 });
    expect(events.map((e) => e.type)).toEqual(['hold', 'arm', 'start', 'release', 'end', 'hold', 'release']);
    expect(events.find((e) => e.type === 'end')).toMatchObject({ after: null });
  });

  // Without a microphone there is nothing to catch speech with, so the mouth has to be steady for longer.
  test.each([[true, 350], [false, 420]])('every deliberate opening paints (microphone on: %s), within %i ms', (micLive, limit) => {
    const random = mulberry32(21);
    let slowest = 0;
    for (let i = 0; i < 1500; i++) {
      const span = (from: number, to: number) => Math.round(from + (to - from) * random());
      const hold = i % 2 ? span(300, 600) : span(300, 10_000);
      const opening = { rise: span(120, 300), hold, fall: span(120, 300), level: 0.8 + 0.4 * random(), wobble: 0.05 };
      const scene = new Scene(1500 + opening.rise + hold + opening.fall).open(600, opening);
      const events = scene.play({ micLive, phase: span(0, 32), random });
      const strokes = events.filter((e) => ['start', 'end', 'rollback'].includes(e.type));
      expect(strokes.map((e) => e.type)).toEqual(['start', 'end']);
      const crossed = scene.jaw.findIndex((level) => level >= DEFAULT_TUNING.gateOpen) + CAMERA_DELAY;
      slowest = Math.max(slowest, strokes[0].t - crossed);
    }
    expect(slowest).toBeLessThanOrEqual(limit);
  });

  test('dabs 150 ms apart all paint, and none of them starts late', () => {
    const random = mulberry32(22);
    const scene = new Scene(200_000);
    const crossings: Ms[] = [];
    for (let at = 600; at < 199_000; ) {
      const dab = { rise: 120 + 80 * random(), hold: 300 + 200 * random(), fall: 120 + 80 * random() };
      scene.open(at, dab);
      crossings.push(at + dab.rise / 2 + CAMERA_DELAY);
      at += dab.rise + dab.hold + dab.fall + 150;
    }
    const starts = scene.play({ random }).filter((e) => e.type === 'start');
    expect(starts).toHaveLength(crossings.length);
    expect(Math.max(...starts.map((e, i) => e.t - crossings[i]))).toBeLessThanOrEqual(350);
  });

  test('a mouth resting slightly open does not keep the pointer held', () => {
    const resting = byHand().run(99, {}).run(5000, { level: 0.3 });
    expect(resting.types()).toEqual(['hold', 'release']);
    expect(resting.events[1].t - resting.events[0].t).toBeLessThanOrEqual(500);
    // Painting still works from there, and resting there again afterwards is no different.
    resting.run(800, { level: 1 }).run(5000, { level: 0.3 });
    expect(resting.types().slice(2)).toEqual(['hold', 'arm', 'start', 'release', 'end', 'hold', 'release']);
  });

  test('an open mouth carried in from outside never paints until it has closed', () => {
    const carried = byHand().run(500, { level: 1, allowed: false }).run(5000, { level: 1 });
    expect(carried.types()).toEqual([]);
    carried.run(200, { level: 0 }).run(700, { level: 1 });
    expect(carried.types()).toContain('start');
  });
});

describe('interruptions', () => {
  test("someone else's voice does not end a stroke while the mouth is steady", () => {
    const painting = byHand().run(99, {}).run(1500, { level: 1 });
    const before = painting.events.length;
    painting.run(4000, { level: 0.95, voice: speakingSince(painting.now) });
    expect(painting.events).toHaveLength(before);
    expect(painting.gate.phase).toBe('painting');
  });

  test("closing the mouth while someone else has been talking for a while keeps what was painted meanwhile", () => {
    const painting = byHand().run(99, {}).run(1500, { level: 1 });
    const voice = speakingSince(painting.now);
    painting.run(3000, { level: 1, voice });
    const closedAt = painting.now;
    for (const level of [0.8, 0.5, 0.2, 0]) painting.run(33, { level, voice });
    const end = painting.events.find((e) => e.type === 'end');
    expect(end?.type === 'end' && (end.after ?? Infinity)).toBeGreaterThanOrEqual(closedAt - 300);
  });

  test('speaking partway through a stroke ends it at the moment the voice began', () => {
    const scene = new Scene(5000).open(600, { rise: 200, hold: 1800, fall: 100 });
    for (let at = 2700; at < 4000; at += 220) scene.open(at, { rise: 90, hold: 20, fall: 90, level: 0.6 });
    const events = scene.speak(2500, 4200).play();
    const ends = events.filter((e) => e.type === 'end' || e.type === 'rollback');
    expect(ends).toEqual([expect.objectContaining({ type: 'end', after: 2520 })]);
  });

  test('a voice just after painting starts takes the stroke back', () => {
    const painting = byHand().run(99, {}).run(330, { level: 1 });
    expect(painting.types()).toContain('start');
    painting.run(99, { level: 1, voice: speakingSince(painting.now) });
    expect(painting.types().slice(-1)).toEqual(['rollback']);
    expect(painting.gate).toMatchObject({ phase: 'blocked', blockedBy: 'voice' });
  });

  test('losing the face ends the stroke where it was last seen', () => {
    const painting = byHand().run(99, {}).run(1500, { level: 1 });
    const lastSeen = painting.now;
    painting.run(132, { tracked: false });
    expect(painting.gate.phase).toBe('painting');
    painting.run(99, { tracked: false });
    expect(painting.events.at(-1)).toMatchObject({ type: 'end', after: lastSeen });
    expect(painting.gate).toMatchObject({ phase: 'blocked', blockedBy: 'tracking' });
    // Coming back with the mouth still open is not a new opening.
    const before = painting.events.length;
    painting.run(2000, { level: 1 });
    expect(painting.events).toHaveLength(before);
  });

  test('a blink of lost tracking does not break a stroke', () => {
    const painting = byHand().run(99, {}).run(1000, { level: 1 });
    painting.run(99, { tracked: false }).run(1000, { level: 1 });
    expect(painting.types()).not.toContain('end');
  });

  test('cancelling finishes the stroke, and the same opening cannot start another', () => {
    const painting = byHand().run(99, {}).run(1000, { level: 1 });
    expect(painting.gate.cancel(painting.now)).toEqual([{ type: 'end', after: null }]);
    const before = painting.events.length;
    painting.run(2000, { level: 1 });
    expect(painting.events).toHaveLength(before);
  });
});

test('whatever happens, holds and releases alternate and every stroke finishes exactly once', () => {
  let strokes = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const random = mulberry32(seed);
    const gate = createPaintGate();
    const voice = createVoiceActivity();
    let level = 0;
    let aim = 0;
    let pace = 0.1;
    let loud = false;
    let tracked = true;
    let allowed = true;
    let held = false;
    let painting = false;
    const check = (events: GateEvent[], t: Ms) => {
      for (const event of events) {
        if (event.type === 'hold' || event.type === 'release') {
          expect(event.type).toBe(held ? 'release' : 'hold');
          held = !held;
        } else if (event.type === 'start') {
          expect(painting).toBe(false);
          painting = true;
          strokes++;
        } else if (event.type === 'end' || event.type === 'rollback') {
          expect(painting).toBe(true);
          painting = false;
          if (event.type === 'end') expect(event.after ?? t).toBeLessThanOrEqual(t);
        }
      }
      expect(painting).toBe(gate.phase === 'painting');
    };
    for (let t = 0; t < 120_000; t++) {
      const frame = t % 33 === 0;
      const loudness = t % 20 === 0;
      if (!frame && !loudness) continue;
      if (frame) {
        if (random() < 0.04) [aim, pace] = [random() < 0.4 ? 0 : 1.2 * random(), 0.05 + 0.5 * random()];
        if (random() < 0.02) loud = random() < 0.3;
        if (random() < (tracked ? 0.005 : 0.2)) tracked = !tracked;
        if (random() < (allowed ? 0.005 : 0.1)) allowed = !allowed;
        level += (aim - level) * pace + 0.04 * (random() - 0.5);
      }
      if (loudness) voice.push(t, (loud ? VOICE_DB : ROOM_DB) + 3 * random(), DEFAULT_TUNING);
      check(gate.update({ t, level, voice: voice.state, micLive: true, tracked, allowed }, DEFAULT_TUNING), t);
      if (random() < 0.002) check(gate.cancel(t), t);
    }
  }
  expect(strokes).toBeGreaterThan(500);
});

describe('speaking', () => {
  /**
   * Syllables are drawn out to 800 ms at most. Stretched for longer, a word looks just like a mouth held open
   * to paint in a noisy room, and that has to work.
   */
  /** One utterance from `at`. Returns when it ends, and how it began. */
  function utter(scene: Scene, at: Ms, random: () => number) {
    const between = (from: number, to: number) => from + (to - from) * random();
    const lead = between(0, 200);
    const rate = between(3, 6);
    const drawnOut = random() < 0.2;
    const breath = random() < 0.35 ? between(150, 450) : 0;
    const shut = breath > 0 && random() < 0.5; // closes the lips for an m or a p after breathing in
    if (breath) {
      scene.open(at, { rise: 100, hold: breath - 100, fall: 100, level: between(0.3, 0.9) });
      at += breath + (shut ? between(60, 150) : 0);
    }
    for (let syllables = 2 + Math.floor(12 * random()); syllables > 0; syllables--) {
      const lasts = drawnOut && random() < 0.4 ? between(400, 800) : (1000 / rate) * between(0.8, 1.2);
      const swing = Math.min(lasts / 2, 150);
      scene.open(at, { rise: swing, hold: lasts - 2 * swing, fall: swing, level: between(0.1, 0.8) });
      scene.speak(at + lead, at + lead + lasts * 0.85, VOICE_DB - 8 * random());
      at += lasts + (random() < 0.3 ? between(40, 120) : 0) + (random() < 0.05 ? between(300, 700) : 0);
    }
    return { end: at + lead, lead, breath, shut };
  }

  // What gets through is a silent breath of over 400 ms, then the lips meeting as if for an "m", then a
  // jaw that opens well over 100 ms before the sound. Catching it would mean holding back real painting.
  test('five thousand utterances leave at most thirty strokes behind, nearly all from one rare pattern', () => {
    let begun = 0;
    const survived: { lead: Ms; breath: Ms; shut: boolean }[] = [];
    for (let session = 0; session < 250; session++) {
      const random = mulberry32(7000 + session);
      const scene = new Scene(150_000);
      const said: ({ from: Ms } & ReturnType<typeof utter>)[] = [];
      let at = 1000;
      for (let i = 0; i < 20; i++) {
        const utterance = utter(scene, at, random);
        said.push({ from: at, ...utterance });
        at = utterance.end + 400 + 1100 * random();
      }
      expect(at).toBeLessThan(scene.length);
      let startedAt = 0;
      for (const event of scene.play({ random })) {
        if (event.type === 'start') {
          begun++;
          startedAt = event.t;
        }
        if (event.type === 'end') {
          survived.push(said.findLast(({ from }) => from < startedAt)!);
        }
      }
    }
    expect(begun).toBeGreaterThan(300); // or this would prove nothing about taking them back
    // The price of not having to open wide to paint. It was 9 when that took more than half a full opening.
    expect(survived.length).toBeLessThanOrEqual(30);
    expect(survived.filter(({ lead, breath, shut }) => !(shut && breath > 400 && lead > 100)).length).toBeLessThanOrEqual(8);
  });

  test('answering someone who was talking a moment ago leaves a stroke less than one time in seventy', () => {
    let said = 0;
    let survived = 0;
    for (let session = 0; session < 100; session++) {
      const random = mulberry32(3000 + session);
      const scene = new Scene(170_000);
      let at = 1000;
      for (; at < 155_000; said++) {
        const until = at + 1500 + 3500 * random();
        for (; at < until; at += 240) scene.speak(at, at + 190, VOICE_DB - 4 * random());
        at = utter(scene, at + 100 + 1400 * random(), random).end + 300;
      }
      survived += scene.play({ random }).filter((event) => event.type === 'end').length;
    }
    expect(said).toBeGreaterThan(1500);
    expect(survived / said).toBeLessThan(1 / 70);
  });
});
