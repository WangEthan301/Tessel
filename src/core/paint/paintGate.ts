import { DEFAULT_TUNING } from '../settings';
import type { Ms, Tuning, VoiceState } from '../types';

/**
 * Decides when an open mouth means "paint".
 *
 * Speaking opens the mouth too, and must never paint. Three things tell them apart: speech comes with
 * a voice, it moves the jaw several times a second, and it follows the mouth opening by a fraction of a
 * second. So painting waits for a steady, quiet moment, and takes itself back if a voice turns up
 * just afterwards.
 *
 * Opening the mouth also tips the head back, and closing it tips it forward, so the pointer is held
 * still during both.
 */

export type GatePhase = 'closed' | 'ajar' | 'opening' | 'arming' | 'painting' | 'closing' | 'blocked';

export type GateEvent =
  /** Freeze the pointer where it was just before the mouth started moving. */
  | { type: 'hold' }
  /** Let the pointer move again. */
  | { type: 'release' }
  /** Outline the held cell. Nothing is painted yet. */
  | { type: 'arm' }
  /** Begin a stroke at the held cell. */
  | { type: 'start' }
  /** Undo the stroke completely: it was speech. */
  | { type: 'rollback' }
  /** Finish the stroke, dropping anything painted later than `after`. */
  | { type: 'end'; after: Ms | null };

export interface GateInput {
  t: Ms;
  /** Mouth or eyebrow opening on the person's own scale: 0 at rest, 1 comfortably open. */
  level: number;
  voice: VoiceState;
  micLive: boolean;
  tracked: boolean;
  /** Whether opening the mouth here and now is meant to paint. */
  allowed: boolean;
}

export interface PaintGate {
  /** Call for every camera frame, and for every loudness sample with the last known level. */
  update(input: GateInput, tuning: Tuning): GateEvent[];
  /** Something else has taken over, such as a pause or a dialog. */
  cancel(t: Ms): GateEvent[];
  readonly phase: GatePhase;
  /** When the phase began. */
  readonly since: Ms;
  readonly blockedBy: 'voice' | 'tracking' | 'unsteady' | null;
}

const HELD: readonly GatePhase[] = ['opening', 'arming', 'closing'];

export function createPaintGate(): PaintGate {
  let phase: GatePhase = 'closed';
  let since: Ms = 0;
  let blockedBy: PaintGate['blockedBy'] = null;

  let events: GateEvent[] = [];
  let now: Ms = 0;
  let tuning = DEFAULT_TUNING;
  let level = 0;
  let recent: { t: Ms; level: number }[] = [];
  let trackedAt: Ms = 0;
  let lostAt: Ms | null = null;

  let held = false;
  let heldChangedAt: Ms = 0;
  let top = 0;
  let shut = false;

  function setHeld(value: boolean) {
    if (held === value) return;
    held = value;
    heldChangedAt = now;
    events.push({ type: held ? 'hold' : 'release' });
  }

  function enter(next: GatePhase) {
    phase = next;
    since = now;
    blockedBy = null;
    shut = false;
    setHeld(HELD.includes(next));
  }

  function block(reason: PaintGate['blockedBy']) {
    enter('blocked');
    blockedBy = reason;
  }

  function settle() {
    enter(level < tuning.gateStart ? 'closed' : 'ajar');
  }

  function levelsSince(from: Ms) {
    return recent.filter((r) => r.t >= from).map((r) => r.level);
  }

  function swing(ms: Ms) {
    const levels = levelsSince(now - ms);
    return Math.max(...levels) - Math.min(...levels);
  }

  return {
    update(input, currentTuning) {
      const { t, voice, micLive, tracked, allowed } = input;
      events = [];
      now = t;
      tuning = currentTuning;
      if (tracked) {
        trackedAt = t;
        lostAt = null;
        level = input.level;
        recent.push({ t, level });
        while (recent[0].t < t - 400) recent.shift();
      } else {
        lostAt ??= t;
      }
      const speaking = micLive && voice.active;
      const quiet = !speaking && (!micLive || voice.lastLoud === null || t - voice.lastLoud >= tuning.quietMs);

      if (lostAt !== null && t - lostAt >= tuning.lostMs && (phase === 'painting' || HELD.includes(phase))) {
        if (phase === 'painting') events.push({ type: 'end', after: trackedAt });
        block('tracking');
        return events;
      }

      if (speaking) {
        const onset = voice.onset ?? t;
        if (phase === 'opening' || phase === 'arming' || phase === 'ajar') {
          block('voice');
          return events;
        }
        if (phase === 'painting') {
          if (onset <= since + tuning.rollbackMs) {
            events.push({ type: 'rollback' });
            block('voice');
            return events;
          }
          if (t - onset >= 120 && swing(300) >= 0.25) {
            // The jaw only moved just now. If the voice is older than that it was somebody else's, and
            // what was painted while they talked stays.
            events.push({ type: 'end', after: Math.max(onset, t - 300) });
            block('voice');
            return events;
          }
        }
      }

      if (!tracked) return events;
      const open = (next: 'opening' | 'arming') => {
        if (!allowed) block(null);
        else if (!quiet) block('voice');
        else {
          enter(next);
          if (next === 'arming') events.push({ type: 'arm' });
        }
      };
      switch (phase) {
        case 'closed':
          if (level >= tuning.gateStart) open('opening');
          break;
        case 'ajar':
          if (level < 0.75 * tuning.gateStart) enter('closed');
          else if (level >= tuning.gateOpen) open('arming');
          break;
        case 'opening':
          if (level >= tuning.gateOpen) {
            enter('arming');
            events.push({ type: 'arm' });
          } else if (level < 0.75 * tuning.gateStart) enter('closed');
          else if (t - since >= 450) enter('ajar');
          break;
        case 'arming':
          if (level < tuning.gateClose) settle();
          else if (t - since >= tuning.holdMs * (micLive ? 1 : 1.6) && quiet && swing(120) <= 0.3) {
            events.push({ type: 'start' });
            enter('painting');
          } else if (t - since >= 900) block('unsteady');
          break;
        case 'painting':
          if (level < tuning.gateClose) shut = true;
          if (shut) {
            // A breath taken before speaking can open and close the mouth before any sound arrives, so
            // a very short stroke isn't finished until a voice would have been heard.
            if (micLive && t - since < tuning.rollbackMs + tuning.voiceOnMs) setHeld(true);
            else {
              events.push({ type: 'end', after: null });
              enter('closing');
            }
          } else if (held) {
            if (level >= top - 0.1 || t - heldChangedAt >= 300) setHeld(false);
          } else {
            top = Math.max(...levelsSince(Math.max(t - 400, heldChangedAt)));
            if (level <= top - 0.2) setHeld(true);
          }
          break;
        case 'closing':
          if (level < tuning.gateStart || t - since >= 250) settle();
          break;
        case 'blocked':
          if (level < tuning.gateClose && quiet) settle();
          break;
      }
      return events;
    },
    cancel(t) {
      events = [];
      now = t;
      if (phase === 'painting') events.push({ type: 'end', after: null });
      if (level >= tuning.gateClose) block(null);
      else settle();
      return events;
    },
    get phase() {
      return phase;
    },
    get since() {
      return since;
    },
    get blockedBy() {
      return blockedBy;
    },
  };
}
