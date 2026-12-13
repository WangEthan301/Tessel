import type { Ms } from '../types';

/** Choosing a control by holding the pointer on it. */
export interface Dwell {
  /** Call often. Null when there is nothing to show. `fired` is true exactly once each time. */
  update(t: Ms, target: { key: string; repeats: boolean } | null, ms: Ms): { key: string; progress: number; fired: boolean } | null;
  /** The control was used some other way, so it must be left before it can fire. */
  lock(key: string): void;
  reset(): void;
}

/** Progress stays at zero this long, so sweeping across a toolbar doesn't set everything flashing. */
const QUIET_MS = 120;
/** Slipping off costs progress at this many times the rate it was earned. */
const DRAIN = 2;
/** A control that has fired must be left alone for this long before it can fire again. */
const LEAVE_MS = 150;
const REPEAT_MS = 1200;
/** If the app stalls, the time lost doesn't count as holding still. */
const LONGEST_STEP_MS = 100;

export function createDwell(): Dwell {
  let at: Ms | null = null;
  let key: string | null = null;
  let spent = 0; // share of the dwell completed, 0 to 1
  let onFor: Ms = 0;

  let locked: string | null = null;
  let leftAt: Ms | null = null;
  let repeating = false;
  let waited: Ms = 0;

  function begin(next: string | null) {
    key = next;
    spent = 0;
    onFor = 0;
  }

  return {
    update(t, target, ms) {
      const step = at === null ? 0 : Math.min(LONGEST_STEP_MS, Math.max(0, t - at));
      at = t;

      if (locked !== null) {
        if (target?.key === locked) leftAt = null;
        else {
          leftAt ??= t;
          if (t - leftAt >= LEAVE_MS) locked = null;
        }
      }

      if (!target) {
        if (key === null) return null;
        spent -= (DRAIN * step) / ms;
        if (spent <= 0) {
          begin(null);
          return null;
        }
        return { key, progress: spent, fired: false };
      }

      if (target.key === locked) {
        if (key !== target.key) begin(target.key);
        if (!repeating || !target.repeats) return null;
        waited += step;
        if (waited < REPEAT_MS) return { key: target.key, progress: waited / REPEAT_MS, fired: false };
        waited = 0;
        return { key: target.key, progress: 1, fired: true };
      }

      if (key !== target.key) begin(target.key);
      else {
        spent += step / ms;
        onFor += step;
      }
      if (spent < 1) return { key: target.key, progress: onFor < QUIET_MS ? 0 : spent, fired: false };

      begin(target.key);
      locked = target.key;
      leftAt = null;
      repeating = true;
      waited = 0;
      return { key: target.key, progress: 1, fired: true };
    },
    lock(which) {
      locked = which;
      leftAt = null;
      repeating = false;
      if (key === which) begin(which);
    },
    reset() {
      begin(null);
      locked = null;
    },
  };
}
