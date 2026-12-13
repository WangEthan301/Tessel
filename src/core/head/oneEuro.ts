import type { Ms } from '../types';

/**
 * The One Euro filter (Casiez, Roussel and Vogel, 2012): smooths hard while the head is nearly still,
 * so the pointer doesn't shiver, and hardly at all while it moves fast, so it doesn't lag.
 */
export interface OneEuroParams {
  /** Hz. Lower is steadier at rest. */
  minCutoff: number;
  /** How quickly smoothing lets go as the head speeds up, per degree a second. */
  beta: number;
  /** Hz, for smoothing the speed itself. */
  dCutoff: number;
}

export interface OneEuro {
  /** Parameters come with every call, so they can be tuned while it runs. */
  filter(value: number, t: Ms, params: OneEuroParams): number;
  /** Carry on from a known value, as if it had been still there all along. */
  settleAt(value: number, t: Ms): void;
  reset(): void;
}

/** After a gap this long the face was lost, and where it was before says nothing about where it is now. */
const GAP_MS = 400;

const blend = (cutoff: number, seconds: number) => {
  const r = 2 * Math.PI * cutoff * seconds;
  return r / (r + 1);
};

export function createOneEuro(): OneEuro {
  let smooth: number | null = null;
  let raw = 0;
  let speed = 0;
  let at: Ms = 0;

  return {
    filter(value, t, { minCutoff, beta, dCutoff }) {
      if (smooth === null || t - at > GAP_MS) {
        smooth = value;
        speed = 0;
      } else {
        if (t <= at) return smooth;
        const seconds = (t - at) / 1000;
        speed += blend(dCutoff, seconds) * ((value - raw) / seconds - speed);
        smooth += blend(minCutoff + beta * Math.abs(speed), seconds) * (value - smooth);
      }
      raw = value;
      at = t;
      return smooth;
    },
    settleAt(value, t) {
      smooth = raw = value;
      speed = 0;
      at = t;
    },
    reset() {
      smooth = null;
    },
  };
}
