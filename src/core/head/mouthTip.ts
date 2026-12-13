import type { Ms } from '../types';
import type { HeadAngles } from './rotationFit';

/**
 * Takes off what opening the mouth does to the measured angle of the head.
 *
 * To the face model, a head seems to tip back as the lips part, by two or three degrees, without moving at
 * all. Most of that comes in the first few millimetres, and how much it is differs from one moment to the
 * next, so it can't simply be subtracted. But it can't be more than the gap between the lips accounts for.
 * So while that gap is changing, the pointer is taken to be where it was, as far as the gap allows, and any
 * movement beyond that is real. With the lips together there is nothing to allow for, and a head turning
 * with its mouth shut is followed exactly.
 */
export interface MouthTip {
  /**
   * `from` is where the head was taken to be a frame ago, and `rest` how far apart the lips rest. While a line
   * is being drawn, or the pointer is being held for one, `busy` leaves things as they are: the line has an
   * anchor of its own.
   */
  correct(angles: HeadAngles, at: { t: Ms; lips: number; rest: number; tip: HeadAngles; from: HeadAngles; busy: boolean }): HeadAngles;
  /** The pointer was held while the mouth moved, and nothing came of it. Takes the head to have stayed at `at`, as far as the lips allow, and says by how much that changes things. */
  stayed(at: HeadAngles): HeadAngles;
  reset(): void;
}

/** Most of the effect has happened once the lips are this far apart, in widths of the face. */
const PARTED = 0.03;
/** The most there is to it, in degrees, with the mouth wide open. Some of it is the head really tipping back. */
const MOST = { yaw: 1, pitch: 4.5 };
/**
 * How much of a turn can be put down to the lips having moved in the last moment, in degrees: for a change in
 * that share of the effect, and for each width of the face on top, because a head really does tip back as the
 * jaw drops. Small changes are only the mouth wavering as someone draws, and explain nothing.
 */
const EXPLAINS = { share: { yaw: 1.2, pitch: 6, waver: 0.1 }, width: { yaw: 5, pitch: 45, waver: 0.022 } };
const WITHIN_MS = 200;
/** Lips that then stay apart may just be resting that way, so what was put down to them drains away, over about this long. */
const DRAINS_MS = 3500;

/** Lips at rest don't measure as quite still, and less so the further apart they rest, as in a smile. */
const STIR = { least: 0.008, share: 0.14 };

/** How much of the effect there is with the lips this far apart. Negative if they are closer than they rest. */
function parted(lips: number, rest: number): number {
  const by = Math.max(0, Math.abs(lips - rest) - STIR.least - STIR.share * rest);
  return Math.sign(lips - rest) * (1 - Math.exp(-by / PARTED));
}

export function createMouthTip(): MouthTip {
  let seen: { t: Ms; open: number; lips: number; extra: HeadAngles }[] = [];
  let extra: HeadAngles = { yaw: 0, pitch: 0 };
  let known: HeadAngles = extra;
  let limits = { yaw: [0, 0], pitch: [0, 0] };

  const within = (value: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), value));
  const allowed = (value: number, way: 'yaw' | 'pitch') => within(value, limits[way][0], limits[way][1]);

  return {
    correct({ yaw, pitch }, { t, lips, rest, tip, from, busy }) {
      // Negative if their lips were apart when the middle was measured, and are together now.
      const open = parted(lips, rest);
      seen.push({ t, open, lips, extra });
      while (seen[0].t < t - WITHIN_MS) seen.shift();
      known = { yaw: yaw - tip.yaw * open, pitch: pitch - tip.pitch * open };
      limits = { yaw: [-MOST.yaw * open, MOST.yaw * open], pitch: [-tip.pitch * open, (MOST.pitch - tip.pitch) * open] };
      if (!busy) {
        const swing = (of: 'open' | 'lips') => Math.max(...seen.map((s) => s[of])) - Math.min(...seen.map((s) => s[of]));
        const changed = { share: Math.max(0, swing('open') - EXPLAINS.share.waver), width: Math.max(0, swing('lips') - EXPLAINS.width.waver) };
        if (changed.share < 0.05 && changed.width === 0) {
          const left = Math.max(0, 1 - (t - (seen[seen.length - 2]?.t ?? t)) / DRAINS_MS);
          extra = { yaw: allowed(extra.yaw, 'yaw') * left, pitch: allowed(extra.pitch, 'pitch') * left };
        } else {
          const { extra: before } = seen[0];
          const taken = (way: 'yaw' | 'pitch') => {
            const explained = EXPLAINS.share[way] * changed.share + EXPLAINS.width[way] * changed.width;
            return allowed(within(known[way] - from[way], before[way] - explained, before[way] + explained), way);
          };
          extra = { yaw: taken('yaw'), pitch: taken('pitch') };
        }
      }
      return { yaw: known.yaw - extra.yaw, pitch: known.pitch - extra.pitch };
    },
    stayed(at) {
      const before = extra;
      extra = { yaw: allowed(known.yaw - at.yaw, 'yaw'), pitch: allowed(known.pitch - at.pitch, 'pitch') };
      for (const s of seen) s.extra = extra;
      return { yaw: before.yaw - extra.yaw, pitch: before.pitch - extra.pitch };
    },
    reset() {
      seen = [];
      extra = { yaw: 0, pitch: 0 };
    },
  };
}
