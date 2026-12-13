import { describe, expect, test } from 'vitest';
import { createVoiceActivity } from '../../src/core/paint/voiceActivity';
import { DEFAULT_TUNING } from '../../src/core/settings';
import type { Ms, VoiceState } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

const ROOM_DB = -65;

/** A room with a microphone in it. Loudness arrives every 20 ms, give or take `jitter` dB. */
function room(seed = 1, jitter = 1) {
  const random = mulberry32(seed);
  const detector = createVoiceActivity();
  let t = 0;
  return {
    detector,
    get now() {
      return t;
    },
    /** Hears `db` for `ms`, and returns the state after each sample. */
    hear(ms: Ms, db: number | ((since: Ms) => number)): (VoiceState & { t: Ms })[] {
      const from = t;
      const states = [];
      while (t < from + ms) {
        const level = typeof db === 'number' ? db : db(t - from);
        states.push({ ...detector.push(t, level + jitter * (2 * random() - 1), DEFAULT_TUNING), t });
        t += 20;
      }
      return states;
    },
    skip(ms: Ms) {
      t += ms;
    },
  };
}

/** Syllables of 160 ms with short gaps down to whatever else is in the room, and a breath every 2 s or so. */
const speech = (db: number, under: number) => (since: Ms) => (since % 2300 > 2000 || since % 220 >= 160 ? under : db);

describe('steady noise', () => {
  test.each([-60, -50, -40, -30, -20, -10, 0])('a fan at %i dB, already going, stops counting within a second', (db) => {
    const states = room().hear(30_000, db);
    expect(states.filter((s) => s.active && s.t > 1000)).toEqual([]);
  });

  test.each([-60, -50, -40, -30, -20, -10, 0])('a fan at %i dB, switched on in a quiet room, stops counting within four seconds', (db) => {
    const { hear } = room();
    hear(15_000, ROOM_DB);
    const states = hear(30_000, db);
    expect(states.filter((s) => s.active && s.t > 19_000)).toEqual([]);
  });

  test('talking for a minute never becomes background noise', () => {
    const { hear } = room();
    hear(2000, ROOM_DB);
    const states = hear(60_000, speech(-30, ROOM_DB));
    const words = states.filter((s) => (s.t - 2000) % 2300 > 200 && (s.t - 2000) % 2300 < 2000);
    expect(words.filter((s) => !s.active)).toEqual([]);
  });

  test('speech over a fan 12 dB quieter is noticed within 60 ms, however long the fan has been on', () => {
    for (const before of [1000, 5000, 20_000]) {
      for (let seed = 1; seed <= 50; seed++) {
        const { hear } = room(seed);
        hear(2000, ROOM_DB);
        hear(before + 4000, -40);
        const states = hear(400, -28);
        const noticed = states.find((s) => s.active);
        expect(noticed!.t - states[0].t).toBeLessThanOrEqual(60);
        expect(noticed!.onset).toBe(states[0].t);
      }
    }
  });
});

describe('beginnings and endings', () => {
  test('a click one sample long is not a voice', () => {
    const { hear } = room();
    hear(2000, ROOM_DB);
    for (let i = 0; i < 50; i++) {
      const states = [...hear(20, -5), ...hear(300, ROOM_DB)];
      expect(states.some((s) => s.active)).toBe(false);
    }
  });

  test('a voice begins at its first loud sample and ends a quarter of a second after its last', () => {
    const { hear } = room();
    hear(2000, ROOM_DB);
    const states = [...hear(500, -30), ...hear(1000, ROOM_DB)];
    expect(states.find((s) => s.active)).toMatchObject({ t: 2040, onset: 2000 });
    expect(states.findLast((s) => s.active)!.t).toBe(2480 + 240);
    expect(states.at(-1)).toMatchObject({ active: false, onset: 2000, lastLoud: 2480 });
  });

  test('absolute silence, which arrives as minus infinity, is simply quiet', () => {
    const { hear } = room();
    const silence = hear(5000, -Infinity);
    expect(silence.every((s) => !s.active && s.levelDb === -100 && Number.isFinite(s.floorDb))).toBe(true);
    expect(hear(200, -30).at(-1)!.active).toBe(true);
    expect(hear(1000, -Infinity).at(-1)!.active).toBe(false);
  });
});

describe('not listening', () => {
  test("Tessel's own sounds are ignored while masked, and leave the noise floor alone", () => {
    const { detector, hear, now } = room();
    hear(3000, ROOM_DB);
    const floor = detector.state.floorDb;
    detector.mask(now + 3400);
    detector.mask(now + 3100); // a shorter mask doesn't cut a longer one short
    const masked = hear(400, -10);
    expect(masked.some((s) => s.active || s.lastLoud !== null || s.floorDb !== floor)).toBe(false);
    // A voice carrying on past the mask counts from where the mask ends.
    expect(hear(200, -30).find((s) => s.active)).toMatchObject({ t: 3440, onset: 3400 });
  });

  test('a voice is not left going by a mask that covers its end', () => {
    const { detector, hear } = room();
    hear(2000, ROOM_DB);
    expect(hear(400, -30).at(-1)!.active).toBe(true);
    detector.mask(3400);
    expect(hear(1000, -30).at(-1)!.active).toBe(false);
  });

  test('a microphone that stopped mid-word has no voice when it comes back', () => {
    const microphone = room();
    microphone.hear(2000, ROOM_DB);
    microphone.hear(400, -30);
    microphone.skip(5000);
    const back = microphone.hear(300, -30);
    expect(back[0].active).toBe(false);
    expect(back.find((s) => s.active)).toMatchObject({ t: back[0].t + 40, onset: back[0].t });
  });
});
