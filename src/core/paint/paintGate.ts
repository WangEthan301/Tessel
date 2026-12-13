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
  /** How far the jaw is open, on the same scale, for someone who paints with something other than their mouth. */
  jaw?: number;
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

/** Movement is judged over this long. Anything slower is a drift and not a word. */
const MEMORY_MS = 400;
const STILL_SWING = 0.12;
/** A mouth that is still on its way open tips the head as it goes, so painting waits until it has nearly finished. */
const STEADY_ENOUGH = 0.12;
/**
 * A voice heard for this long while the mouth stays shut and still is somebody else's, because nobody talks
 * without moving their jaw. So a television or a helper needn't stop anyone painting. But they could be
 * about to join in, so it only counts for the very next opening, and is forgotten once they have moved.
 */
const SOMEONE_ELSE_MS = 1200;
const FORGOTTEN_MS = 300;
/** With no microphone to go by, or nothing to learn from it, the mouth has to be held open this much longer. */
const HOLD_WITHOUT_MIC = 1.6;
const HOLD_DESPITE_VOICE = 4.5;
/** If it still isn't steady this long after it could have started painting, it isn't going to be. */
const GIVE_UP_MS = 680;
/** A mouth that has dropped to this share of its widest, and stayed there, has stopped painting. */
const SAGGED = 0.55;
const SAG_MS = 300;
/** From a mouth that rests open, painting takes opening it this much further, not just a wobble. */
const FRESH_RISE = 0.2;

/**
 * Nobody talks with their mouth held open and still. So if it has been for this long, whatever is being heard
 * is a breath, a fan or someone else, and they are waiting to paint.
 */
const HELD_OPEN_MS = 1100;
const HELD_OPEN_SWING = 0.18;

const HELD: readonly GatePhase[] = ['opening', 'arming', 'closing'];

export function createPaintGate(): PaintGate {
  let phase: GatePhase = 'closed';
  let since: Ms = 0;
  let blockedBy: PaintGate['blockedBy'] = null;

  let events: GateEvent[] = [];
  let now: Ms = 0;
  let tuning = DEFAULT_TUNING;
  let level = 0;
  let recent: { t: Ms; level: number; jaw: number }[] = [];
  let trackedAt: Ms = 0;
  let lostAt: Ms | null = null;

  let held = false;
  let heldChangedAt: Ms = 0;
  let top = 0;
  let widest = 0;
  let lowest = 0;
  let saggedAt: Ms | null = null;
  /** How much has been heard, since this mouth last moved, that can't have come from it. */
  let elsewhere: Ms = 0;
  let movingSince: Ms | null = null;
  /** This opening began while someone else was speaking, so a voice says nothing about it. */
  let despiteVoice = false;
  let shut = false;
  /** This opening has already been held still for long enough to show that it isn't speech. */
  let heldOpen = false;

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
    widest = level;
    lowest = level;
    saggedAt = null;
    if (next === 'closed' || next === 'blocked') despiteVoice = heldOpen = false;
    setHeld(HELD.includes(next));
  }

  function block(reason: PaintGate['blockedBy']) {
    enter('blocked');
    blockedBy = reason;
    if (reason === 'voice') elsewhere = 0;
  }

  function settle() {
    enter(level < tuning.gateStart ? 'closed' : 'ajar');
  }

  function levelsSince(from: Ms, of: 'level' | 'jaw' = 'level') {
    return recent.filter((r) => r.t >= from).map((r) => r[of]);
  }

  function swing(ms: Ms, of: 'level' | 'jaw' = 'level') {
    const levels = levelsSince(now - ms, of);
    return Math.max(...levels) - Math.min(...levels);
  }

  return {
    update(input, currentTuning) {
      const { t, voice, micLive, tracked, allowed } = input;
      events = [];
      const elapsed = Math.min(100, Math.max(0, t - now));
      now = t;
      tuning = currentTuning;
      if (tracked) {
        trackedAt = t;
        lostAt = null;
        level = input.level;
        recent.push({ t, level, jaw: input.jaw ?? level });
        while (recent[0].t < t - MEMORY_MS) recent.shift();
      } else {
        lostAt ??= t;
      }
      const still = swing(MEMORY_MS, 'jaw') <= STILL_SWING;
      // Raised eyebrows aren't speech, so to them a voice only matters while this person's own jaw is moving.
      const listening = micLive && (input.jaw === undefined || !still);
      const heard = listening && voice.active;
      const silent = !heard && (!listening || voice.lastLoud === null || t - voice.lastLoud >= tuning.quietMs);
      if (silent && phase === 'ajar') despiteVoice = false;
      if (still && level < tuning.gateStart) {
        movingSince = null;
        if (heard) elsewhere += elapsed;
      } else {
        movingSince ??= t;
        if (t - movingSince >= FORGOTTEN_MS) elsewhere = 0;
      }
      const speaking = heard && !despiteVoice;
      const quiet = silent || despiteVoice;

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
        const others = !quiet && elsewhere >= SOMEONE_ELSE_MS;
        if (!allowed) block(null);
        else if (!quiet && !others) block('voice');
        else {
          despiteVoice ||= others;
          enter(next);
          if (next === 'arming') events.push({ type: 'arm' });
        }
      };
      switch (phase) {
        case 'closed':
          if (level >= tuning.gateStart) open('opening');
          break;
        case 'ajar':
          lowest = Math.min(lowest, level);
          if (level < 0.75 * tuning.gateStart) enter('closed');
          else if (level >= Math.max(tuning.gateOpen, lowest + FRESH_RISE)) open('arming');
          break;
        case 'opening':
          if (level >= tuning.gateOpen) {
            enter('arming');
            events.push({ type: 'arm' });
          } else if (level < 0.75 * tuning.gateStart) enter('closed');
          else if (t - since >= 450) enter('ajar');
          break;
        case 'arming': {
          const hold = tuning.holdMs * (heldOpen ? 1 : despiteVoice ? HOLD_DESPITE_VOICE : micLive ? 1 : HOLD_WITHOUT_MIC);
          if (level < tuning.gateClose) settle();
          else if (t - since >= hold && quiet && swing(despiteVoice ? MEMORY_MS : 120) <= STEADY_ENOUGH) {
            events.push({ type: 'start' });
            enter('painting');
          } else if (t - since >= hold + GIVE_UP_MS) block('unsteady');
          break;
        }
        case 'painting':
          widest = Math.max(widest, level);
          if (level >= SAGGED * Math.min(1, widest)) saggedAt = null;
          else saggedAt ??= t;
          if (level < tuning.gateClose) shut = true;
          if (!shut && saggedAt !== null && t - saggedAt >= SAG_MS) {
            events.push({ type: 'end', after: saggedAt });
            enter('closing');
          } else if (shut) {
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
          if (quiet && (level < tuning.gateClose || (level < tuning.gateOpen && swing(MEMORY_MS) <= STILL_SWING))) settle();
          else if (elsewhere >= SOMEONE_ELSE_MS && level < tuning.gateStart) settle();
          else if (blockedBy === 'voice' && allowed && level >= tuning.gateOpen && t - since >= HELD_OPEN_MS && swing(MEMORY_MS) <= HELD_OPEN_SWING && still) {
            despiteVoice = heldOpen = true;
            enter('arming');
            events.push({ type: 'arm' });
          }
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
