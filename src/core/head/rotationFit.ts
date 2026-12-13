import type { Quat } from '../types';

/**
 * Head rotation from the face landmarks furthest from the jaw.
 *
 * The face model ships its own head-pose matrix, but that is partly fitted to the jawline, so opening the
 * mouth wide tilts it by several degrees. Fitting only the nose bridge, eye corners, temples and
 * cheekbones roughly halves that. The same goes for the eyebrow gesture, which is why the forehead counts
 * for very little.
 *
 * It doesn't remove it. Measured with a turning model of a head, every landmark the model gives moves with
 * the mouth, and most of it happens as the lips part. No choice of landmarks avoids that, and nor does
 * leaving out their depths. So the engine also keeps the pointer where it is while the mouth is moving.
 */

export interface Landmark {
  /** 0..1 across the image. */
  x: number;
  /** 0..1 down the image. */
  y: number;
  /** Depth on the same scale as x. Smaller is closer to the camera. */
  z: number;
}

/**
 * Landmark index, weight, and position in centimetres on MediaPipe's canonical face
 * (x right, y up, z towards the viewer). Positions are from geometry_pipeline_metadata_landmarks
 * in google-ai-edge/mediapipe, Apache-2.0.
 */
export const UPPER_FACE: readonly { id: number; w: number; p: readonly [number, number, number] }[] = [
  // nose bridge and tip
  { id: 168, w: 1, p: [0, 3.271, 5.236] },
  { id: 6, w: 1, p: [0, 2.4733, 5.7886] },
  { id: 197, w: 1, p: [0, 1.7284, 6.3167] },
  { id: 195, w: 1, p: [0, 1.0594, 6.7746] },
  { id: 5, w: 1, p: [0, 0.3657, 7.2429] },
  { id: 4, w: 1, p: [0, -0.4632, 7.5866] },
  // eye corners
  { id: 33, w: 1.2, p: [-4.4459, 2.664, 3.1734] },
  { id: 133, w: 1, p: [-1.8564, 2.5852, 3.7579] },
  { id: 263, w: 1.2, p: [4.4459, 2.664, 3.1734] },
  { id: 362, w: 1, p: [1.8564, 2.5852, 3.7579] },
  // temples
  { id: 127, w: 1.2, p: [-7.7431, 2.365, -2.0052] },
  { id: 356, w: 1.2, p: [7.7431, 2.365, -2.0052] },
  { id: 162, w: 1, p: [-7.5558, 4.1068, -0.9919] },
  { id: 389, w: 1, p: [7.5558, 4.1068, -0.9919] },
  { id: 21, w: 0.6, p: [-7.088, 5.4348, 0.0996] },
  { id: 251, w: 0.6, p: [7.088, 5.4348, 0.0996] },
  // forehead, lightly: it rides up with the eyebrows
  { id: 54, w: 0.4, p: [-6.2793, 6.6154, 1.4259] },
  { id: 284, w: 0.4, p: [6.2793, 6.6154, 1.4259] },
  { id: 10, w: 0.3, p: [0, 8.2618, 4.4815] },
  // cheekbones
  { id: 143, w: 1, p: [-6.4076, 2.236, 1.5608] },
  { id: 372, w: 1, p: [6.4076, 2.236, 1.5608] },
  { id: 116, w: 1, p: [-6.4652, 0.9371, 1.6899] },
  { id: 345, w: 1, p: [6.4652, 0.9371, 1.6899] },
  { id: 117, w: 1, p: [-5.2587, 0.9458, 2.9743] },
  { id: 346, w: 1, p: [5.2587, 0.9458, 2.9743] },
  { id: 111, w: 0.8, p: [-5.7333, 1.4117, 2.4317] },
  { id: 340, w: 0.8, p: [5.7333, 1.4117, 2.4317] },
  // sides of the nose
  { id: 129, w: 0.8, p: [-1.7858, -0.9783, 4.8505] },
  { id: 358, w: 0.8, p: [1.7858, -0.9783, 4.8505] },
];

const DEG = 180 / Math.PI;

/**
 * Focal length as a multiple of image height. Laptop webcams are close to this; being 15% out leaves
 * 15% of the lean uncorrected, which is well under a cell.
 */
const FOCAL = 1.35;

// Canonical points, centred on their weighted mean. Never changes, so work it out once.
const TOTAL = UPPER_FACE.reduce((sum, l) => sum + l.w, 0);
const MEAN = [0, 1, 2].map((k) => UPPER_FACE.reduce((sum, l) => sum + l.w * l.p[k], 0) / TOTAL);
const CENTRED = UPPER_FACE.map((l) => l.p.map((v, k) => v - MEAN[k]));

/**
 * Best-fit head rotation, or null if a landmark is missing. `width` and `height` are the image size in
 * pixels, which only matter for their ratio.
 */
export function fitHead(landmarks: ArrayLike<Landmark>, width: number, height: number): Quat | null {
  // Landmarks into pixels, with y up and z towards the viewer.
  const n = UPPER_FACE.length;
  const pts = new Float64Array(n * 3);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const l = landmarks[UPPER_FACE[i].id];
    if (!l || !Number.isFinite(l.x + l.y + l.z)) return null;
    const w = UPPER_FACE[i].w;
    const x = (l.x - 0.5) * width;
    const y = (0.5 - l.y) * height;
    const z = -l.z * width;
    pts[i * 3] = x;
    pts[i * 3 + 1] = y;
    pts[i * 3 + 2] = z;
    cx += w * x;
    cy += w * y;
    cz += w * z;
  }
  cx /= TOTAL;
  cy /= TOTAL;
  cz /= TOTAL;

  // Horn's method: the best rotation is the dominant eigenvector of a 4x4 matrix built from the
  // correlation between the two point sets. Scale drops out, so distance from the camera doesn't matter.
  let xx = 0, xy = 0, xz = 0, yx = 0, yy = 0, yz = 0, zx = 0, zy = 0, zz = 0;
  for (let i = 0; i < n; i++) {
    const w = UPPER_FACE[i].w;
    const [a, b, c] = CENTRED[i];
    const x = w * (pts[i * 3] - cx);
    const y = w * (pts[i * 3 + 1] - cy);
    const z = w * (pts[i * 3 + 2] - cz);
    xx += a * x; xy += a * y; xz += a * z;
    yx += b * x; yy += b * y; yz += b * z;
    zx += c * x; zy += c * y; zz += c * z;
  }
  const apparent = dominantEigenvector([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ]);

  // A face away from the middle of the picture is seen at an angle, so it looks turned even when it
  // isn't. Undo that, or leaning sideways would drag the pointer along.
  return multiply(fromForward(-cx, -cy, FOCAL * height), apparent);
}

/** Rotation from a column-major 4x4 matrix such as MediaPipe's facial transformation matrix. */
export function quatFromMatrix(m: ArrayLike<number>): Quat {
  const sx = Math.hypot(m[0], m[1], m[2]) || 1;
  const sy = Math.hypot(m[4], m[5], m[6]) || 1;
  const sz = Math.hypot(m[8], m[9], m[10]) || 1;
  const r00 = m[0] / sx, r10 = m[1] / sx, r20 = m[2] / sx;
  const r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy;
  const r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
  const trace = r00 + r11 + r22;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return normalise([s / 4, (r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s]);
  }
  if (r00 > r11 && r00 > r22) {
    const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
    return normalise([(r21 - r12) / s, s / 4, (r01 + r10) / s, (r02 + r20) / s]);
  }
  if (r11 > r22) {
    const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
    return normalise([(r02 - r20) / s, (r01 + r10) / s, s / 4, (r12 + r21) / s]);
  }
  const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
  return normalise([(r10 - r01) / s, (r02 + r20) / s, (r12 + r21) / s, s / 4]);
}

export interface HeadAngles {
  /** Degrees. Positive when the person turns to their own right. */
  yaw: number;
  /** Degrees. Positive when they look up. */
  pitch: number;
}

/**
 * Where the head points, relative to a neutral pose. Measured in the neutral head's own frame, so
 * someone whose head rests at a tilt still moves the pointer straight left and right.
 */
export function anglesFrom(neutral: Quat, head: Quat): HeadAngles {
  const [w, x, y, z] = multiply(conjugate(neutral), head);
  const fx = 2 * (x * z + w * y);
  const fy = 2 * (y * z - w * x);
  const fz = 1 - 2 * (x * x + y * y);
  // The camera faces the person, so their right is the image's left.
  return { yaw: Math.atan2(-fx, fz) * DEG, pitch: Math.atan2(fy, Math.hypot(fx, fz)) * DEG };
}

/** The pose that is `yaw` and `pitch` away from neutral. The inverse of `anglesFrom`. */
export function poseAt(neutral: Quat, yaw: number, pitch: number): Quat {
  const a = -yaw / DEG;
  const b = pitch / DEG;
  return multiply(neutral, fromForward(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)));
}

/** A representative pose from several, ignoring outliers: the sample closest to all the others. */
export function medianPose(poses: readonly Quat[]): Quat {
  let best = poses[0];
  let bestSum = Infinity;
  for (const a of poses) {
    let sum = 0;
    for (const b of poses) sum += angleBetween(a, b);
    if (sum < bestSum) {
      bestSum = sum;
      best = a;
    }
  }
  return best;
}

/** Degrees between two rotations. */
export function angleBetween(a: Quat, b: Quat): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, dot)) * DEG;
}

/** Degrees between the ways two heads are facing. Tilting towards a shoulder makes no difference to that. */
export function turnBetween(a: Quat, b: Quat): number {
  const [w, x, y, z] = multiply(conjugate(a), b);
  return Math.atan2(2 * Math.hypot(x * z + w * y, y * z - w * x), 1 - 2 * (x * x + y * y)) * DEG;
}

export function multiply(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a;
  const [bw, bx, by, bz] = b;
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
  ];
}

export function conjugate(q: Quat): Quat {
  return [q[0], -q[1], -q[2], -q[3]];
}

export function normalise(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const sign = q[0] < 0 ? -1 : 1; // q and -q are the same rotation; keep one
  return [(sign * q[0]) / len, (sign * q[1]) / len, (sign * q[2]) / len, (sign * q[3]) / len];
}

/** The shortest rotation that turns straight ahead (0, 0, 1) to face (x, y, z). */
function fromForward(x: number, y: number, z: number): Quat {
  const len = Math.hypot(x, y, z) || 1;
  return normalise([1 + z / len, -y / len, x / len, 0]);
}

/** Jacobi iteration on a symmetric 4x4 matrix. Exact to rounding after a few sweeps. */
function dominantEigenvector(a: number[][]): Quat {
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let sweep = 0; sweep < 12; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q];
    const scale = a[0][0] ** 2 + a[1][1] ** 2 + a[2][2] ** 2 + a[3][3] ** 2;
    if (off <= 1e-24 * scale) break;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 4; q++) {
        if (a[p][q] === 0) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k++) {
          const kp = a[k][p];
          const kq = a[k][q];
          a[k][p] = c * kp - s * kq;
          a[k][q] = s * kp + c * kq;
        }
        for (let k = 0; k < 4; k++) {
          const pk = a[p][k];
          const qk = a[q][k];
          a[p][k] = c * pk - s * qk;
          a[q][k] = s * pk + c * qk;
        }
        for (let k = 0; k < 4; k++) {
          const kp = v[k][p];
          const kq = v[k][q];
          v[k][p] = c * kp - s * kq;
          v[k][q] = s * kp + c * kq;
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  return normalise([v[0][best], v[1][best], v[2][best], v[3][best]]);
}
