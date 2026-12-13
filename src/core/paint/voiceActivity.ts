import type { Ms, Tuning, VoiceState } from '../types';

/**
 * Tells when someone is speaking, from loudness alone.
 *
 * The noise floor is the quietest tenth of the last ten seconds. A fan or a ventilator never stops, so
 * it lifts the floor and ceases to count as a voice. Talking barely lifts it, because even fast speech
 * is full of gaps. A noise that starts up partway through, and goes on without a gap, becomes the floor
 * sooner than that: what the room was like before it no longer matters.
 */
export interface VoiceActivity {
  push(t: Ms, db: number, tuning: Tuning): VoiceState;
  /** Ignore whatever is heard before `until`: Tessel itself is making a sound. */
  mask(until: Ms): void;
  readonly state: VoiceState;
}

const WINDOW_MS = 10_000;
/** Room for the window even if loudness came every 10 ms instead of every 20. */
const CAPACITY = 1024;
const SILENCE_DB = -100;
const FLOOR_SHARE = 0.1;
/** Until there is this much to go on, assume the room is no noisier than this. */
const SETTLE_MS = 500;
const SETTLE_DB = -50;
/** Nobody speaks for this long without a gap, and a gap is at least this long. */
const STEADY_MS = 3000;
const BREAK_MS = 40;
/** Once going, a voice may dip this far under the threshold without ending. */
const DIP_DB = 3;
/** With nothing for this long, the microphone has stopped. */
const GAP_MS = 500;

export function createVoiceActivity(): VoiceActivity {
  // A ring of recent samples, and how many of them fall on each whole decibel.
  const times = new Float64Array(CAPACITY);
  const levels = new Uint8Array(CAPACITY);
  const counts = new Uint16Array(-SILENCE_DB + 1);
  let next = 0;
  let size = 0;

  let heardAt: Ms = -Infinity;
  let maskedUntil: Ms = -Infinity;
  let loudSince: Ms | null = null;
  let sustainedAt: Ms = -Infinity;
  let unbrokenSince: Ms = -Infinity;
  let state: VoiceState = { active: false, onset: null, lastLoud: null, levelDb: SILENCE_DB, floorDb: SETTLE_DB };

  const oldest = () => (next - size + CAPACITY) % CAPACITY;

  function forgetOldest() {
    counts[levels[oldest()]]--;
    size--;
  }

  function remember(t: Ms, db: number) {
    while (size === CAPACITY || (size > 0 && times[oldest()] <= t - WINDOW_MS)) forgetOldest();
    const level = Math.round(db) - SILENCE_DB;
    times[next] = t;
    levels[next] = level;
    counts[level]++;
    next = (next + 1) % CAPACITY;
    size++;
  }

  function noiseFloor(t: Ms): number {
    let level = 0;
    for (let seen = counts[0]; seen < size * FLOOR_SHARE; seen += counts[level]) level++;
    const db = level + SILENCE_DB;
    return t - times[oldest()] < SETTLE_MS ? Math.min(db, SETTLE_DB) : db;
  }

  return {
    push(t, db, tuning) {
      let { active, onset, lastLoud } = state;
      const stopped = t - heardAt > GAP_MS;
      heardAt = t;
      if (stopped) loudSince = null;
      if (stopped || t - sustainedAt >= tuning.voiceOffMs) active = false;

      if (t < maskedUntil) {
        loudSince = null;
        state = { ...state, active };
        return state;
      }

      const levelDb = db > SILENCE_DB ? Math.min(db, 0) : SILENCE_DB; // silence can arrive as -Infinity
      remember(t, levelDb);
      const floorDb = noiseFloor(t);
      const threshold = Math.max(floorDb + tuning.voiceOnDb, tuning.voiceMinDb);

      if (levelDb > threshold - DIP_DB) {
        if (t - sustainedAt > BREAK_MS) unbrokenSince = t;
        else if (t - unbrokenSince >= STEADY_MS) while (times[oldest()] < unbrokenSince) forgetOldest();
        sustainedAt = t;
      }
      if (levelDb > threshold) {
        loudSince ??= t;
        lastLoud = t;
        if (!active && t - loudSince >= tuning.voiceOnMs) {
          active = true;
          onset = loudSince;
        }
      } else {
        loudSince = null;
      }
      state = { active, onset, lastLoud, levelDb, floorDb };
      return state;
    },
    mask(until) {
      maskedUntil = Math.max(maskedUntil, until);
    },
    get state() {
      return state;
    },
  };
}
