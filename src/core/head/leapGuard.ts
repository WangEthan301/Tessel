import type { Ms } from '../types';
import type { HeadAngles } from './rotationFit';

/**
 * Now and then the face model gets a single frame badly wrong, and the head seems to be somewhere else
 * for an instant. A real head can't do that: it has to pass through everywhere in between. So a leap
 * isn't believed until the next frame says the same. An ordinary turn, however brisk, is never held up,
 * because it is already moving that way.
 */
export interface LeapGuard {
  /** False if this is better ignored. */
  believes(angles: HeadAngles, t: Ms): boolean;
  reset(): void;
}

/** Degrees, beyond where the head would have been had it carried on as it was. 90 degrees a second, from a standstill. */
const LEAP = 3;
/** With the last good frame longer ago than this, anything could have happened since. */
const FORGET_MS = 250;

const distance = (a: HeadAngles, b: HeadAngles) => Math.hypot(a.yaw - b.yaw, a.pitch - b.pitch);

export function createLeapGuard(): LeapGuard {
  let last: (HeadAngles & { t: Ms }) | null = null;
  let speed: HeadAngles = { yaw: 0, pitch: 0 }; // degrees a millisecond
  let doubted: HeadAngles | null = null;

  return {
    believes(angles, t) {
      if (last && t - last.t <= FORGET_MS && t > last.t) {
        const since = t - last.t;
        const expected = { yaw: last.yaw + speed.yaw * since, pitch: last.pitch + speed.pitch * since };
        const leapt = Math.min(distance(angles, last), distance(angles, expected)) > LEAP;
        // Near the one that was doubted, or further the same way, is as good as saying it again.
        const agrees = doubted !== null && (distance(angles, doubted) <= LEAP || (angles.yaw - doubted.yaw) * (doubted.yaw - last.yaw) + (angles.pitch - doubted.pitch) * (doubted.pitch - last.pitch) > 0);
        if (leapt && !agrees) {
          doubted = angles;
          return false;
        }
        speed = { yaw: (angles.yaw - last.yaw) / since, pitch: (angles.pitch - last.pitch) / since };
      } else speed = { yaw: 0, pitch: 0 };
      last = { ...angles, t };
      doubted = null;
      return true;
    },
    reset() {
      last = null;
      doubted = null;
    },
  };
}
