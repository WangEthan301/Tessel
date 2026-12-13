import type { Cue } from '../core/types';

/**
 * Short, soft sounds for people who can't keep their eyes on the screen. Each is a few notes:
 * frequency in hertz, when it starts and how long it lasts in milliseconds.
 */
const SOUNDS: Record<Cue, readonly (readonly [hz: number, at: number, ms: number])[]> = {
  start: [[440, 0, 70]],
  end: [[330, 0, 70]],
  accept: [[523, 0, 80], [784, 70, 110]],
  dwell: [[659, 0, 90]],
  cancel: [[392, 0, 80], [294, 70, 110]],
  lost: [[262, 0, 130], [196, 140, 200]],
};

const VOLUME = 0.06;

export interface Cues {
  /** Returns how long it will sound for, in milliseconds. */
  play(cue: Cue): number;
}

/** Call it after a click, or once the camera or microphone is live. Any earlier and Chrome keeps it silent. */
export function createCues(): Cues {
  const context = new AudioContext();
  return {
    play(cue) {
      if (context.state !== 'running') return 0;
      let ends = 0;
      for (const [hz, at, ms] of SOUNDS[cue]) {
        const from = context.currentTime + at / 1000;
        const to = from + ms / 1000;
        const note = new OscillatorNode(context, { type: 'triangle', frequency: hz });
        const volume = new GainNode(context, { gain: 0 });
        // Fading in and out avoids a click at either end.
        volume.gain.setValueAtTime(0, from);
        volume.gain.linearRampToValueAtTime(VOLUME, from + 0.012);
        volume.gain.exponentialRampToValueAtTime(0.0005, to);
        note.connect(volume).connect(context.destination);
        note.start(from);
        note.stop(to + 0.02);
        ends = Math.max(ends, at + ms);
      }
      return ends;
    },
  };
}
