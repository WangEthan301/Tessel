/**
 * Which part of the camera picture to show the face model.
 *
 * The model's face finder shrinks whatever it is given to 128 pixels, so a wide picture leaves a face
 * tiny. Given a whole 1280x720 frame it can't find anyone sitting more than about a metre away. A
 * square window the height of the picture extends that to well over a metre and a half, so this keeps a
 * square around the last known face, and sweeps the picture when there isn't one.
 */

export interface Crop {
  x: number;
  y: number;
  size: number;
}

/** Keep looking in the same place this many frames before sweeping. Covers a hand passing by. */
const PATIENCE = 8;
/** Frames spent on each position while sweeping. */
const LINGER = 2;
/** The face may drift this far off-centre, as a fraction of the window, before the window follows. */
const SLACK = 0.2;
/** Once following, carry on until it is this close to the middle. */
const SETTLED = 0.03;
/**
 * Fastest the window follows, as a fraction of its size per frame. The model expects the face near
 * where it last was, so a window that jumped would lose it for a moment.
 */
const GLIDE = 0.035;

/** Where to look while sweeping, as a fraction of the free space: middle, left, middle, right. */
const SWEEP = [0.5, 0, 0.5, 1];

export interface Framing {
  next(width: number, height: number): Crop;
  /** Reports where the face was, from 0 to 1 across the whole picture, or null if there was none. */
  saw(faceX: number | null): void;
}

export function createFraming(): Framing {
  let position = 0.5; // left edge of the window, as a fraction of the free space
  let following = false;
  let missed = 0;
  let face: number | null = null;

  return {
    next(width, height) {
      const size = Math.min(width, height);
      const free = width - size;
      if (free > 0 && face !== null) {
        const off = face * width - (position * free + size / 2);
        if (Math.abs(off) > SLACK * size) following = true;
        else if (Math.abs(off) < SETTLED * size) following = false;
        if (following) {
          const step = Math.max(-GLIDE * size, Math.min(GLIDE * size, off));
          position = Math.max(0, Math.min(1, position + step / free));
        }
      } else if (missed > PATIENCE) {
        following = false;
        position = SWEEP[Math.floor((missed - PATIENCE - 1) / LINGER) % SWEEP.length];
      }
      return { x: Math.round(position * free), y: Math.round((height - size) / 2), size };
    },
    saw(faceX) {
      face = faceX;
      missed = faceX === null ? missed + 1 : 0;
    },
  };
}
