import { describe, expect, test } from 'vitest';
import { UPPER_FACE, angleBetween, anglesFrom, fitHead, medianPose, multiply, normalise, poseAt, quatFromMatrix, type Landmark } from '../../src/core/head/rotationFit';
import type { Quat } from '../../src/core/types';
import { mulberry32 } from '../support/performer';

const W = 1280;
const H = 720;
const STRAIGHT: Quat = [1, 0, 0, 0];
const FOCAL = 1.35 * H;

function rotate([w, x, y, z]: Quat, [a, b, c]: readonly number[]): [number, number, number] {
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}

/**
 * A face as a real camera would see it: turned, somewhere in front of the lens, in true perspective.
 *
 * The face model only ever looks at a crop, so it can't know the face is off to one side. The depths it
 * gives are therefore along the line of sight to the face, not along the camera's axis.
 */
function photograph(head: Quat, { x = 0, y = 0, distance = 60, noise = 0, random = (): number => 0.5 } = {}): Landmark[] {
  const marks: Landmark[] = [];
  const normal = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const away = Math.hypot(x, y, distance);
  for (const { id, p } of UPPER_FACE) {
    const [px, py, pz] = rotate(head, p);
    const depth = distance - pz;
    const towardsCamera = (pz * distance - px * x - py * y) / away;
    const u = (FOCAL * (x + px)) / depth, v = (FOCAL * (y + py)) / depth;
    marks[id] = {
      x: 0.5 + (u + noise * normal()) / W,
      y: 0.5 - (v + noise * normal()) / H,
      z: -((towardsCamera * FOCAL) / away + 3 * noise * normal()) / W,
    };
  }
  return marks;
}

describe('fitting the head', () => {
  test('finds the direction a face is turned, to within a degree and a half', () => {
    for (const [yaw, pitch] of [[0, 0], [15, 0], [-15, 0], [0, 10], [0, -10], [12, 8], [-20, -6]]) {
      const neutral = fitHead(photograph(STRAIGHT), W, H)!;
      const found = anglesFrom(neutral, fitHead(photograph(poseAt(STRAIGHT, yaw, pitch)), W, H)!);
      expect(Math.abs(found.yaw - yaw)).toBeLessThan(1.5);
      expect(Math.abs(found.pitch - pitch)).toBeLessThan(1.5);
    }
  });

  test('leaning sideways or sitting lower does not count as turning', () => {
    const neutral = fitHead(photograph(STRAIGHT), W, H)!;
    for (const [x, y] of [[8, 0], [-8, 0], [0, 6], [0, -6]]) {
      const { yaw, pitch } = anglesFrom(neutral, fitHead(photograph(STRAIGHT, { x, y }), W, H)!);
      // Uncorrected, 8 cm at 60 cm away would read as more than 7 degrees.
      expect(Math.abs(yaw)).toBeLessThan(1);
      expect(Math.abs(pitch)).toBeLessThan(1);
    }
  });

  test('nothing the jaw does makes any difference', () => {
    const face = photograph(poseAt(STRAIGHT, 5, 3));
    const before = fitHead(face, W, H);
    for (const jawline of [136, 365, 152, 132, 361, 13, 14, 17]) face[jawline] = { x: Math.sin(jawline), y: 0.9, z: 0.2 };
    expect(fitHead(face, W, H)).toEqual(before);
  });

  test('gives up rather than guess when a landmark is missing', () => {
    const face = photograph(STRAIGHT);
    delete face[168];
    expect(fitHead(face, W, H)).toBeNull();
    face[168] = { x: NaN, y: 0, z: 0 };
    expect(fitHead(face, W, H)).toBeNull();
  });

  test('is steadier than half a degree with half a pixel of noise on every landmark', () => {
    const random = mulberry32(4);
    const yaws = Array.from({ length: 400 }, () => anglesFrom(STRAIGHT, fitHead(photograph(STRAIGHT, { distance: 85, noise: 0.5, random }), W, H)!).yaw);
    const mean = yaws.reduce((a, b) => a + b) / yaws.length;
    expect(Math.sqrt(yaws.reduce((a, y) => a + (y - mean) ** 2, 0) / yaws.length)).toBeLessThan(0.5);
  });
});

describe('directions', () => {
  test('turning to your own right is positive, and so is looking up', () => {
    // The camera faces the person, so their right is the left of its picture.
    const toTheirRight: Quat = normalise([Math.cos(0.1), 0, -Math.sin(0.1), 0]);
    expect(anglesFrom(STRAIGHT, toTheirRight).yaw).toBeGreaterThan(10);
    const up: Quat = normalise([Math.cos(0.1), -Math.sin(0.1), 0, 0]);
    expect(anglesFrom(STRAIGHT, up).pitch).toBeGreaterThan(10);
  });

  test('poseAt and anglesFrom undo each other, from any neutral pose', () => {
    const tilted = normalise([0.95, 0.1, -0.15, 0.22]);
    for (const [yaw, pitch] of [[0, 0], [14, -9], [-30, 20]]) {
      const found = anglesFrom(tilted, poseAt(tilted, yaw, pitch));
      expect(found.yaw).toBeCloseTo(yaw, 6);
      expect(found.pitch).toBeCloseTo(pitch, 6);
    }
  });

  test('someone whose head rests at a tilt still moves the pointer straight across', () => {
    const leaning = normalise([Math.cos(0.2), 0, 0, Math.sin(0.2)]); // about 23 degrees towards a shoulder
    const turned = multiply(leaning, normalise([Math.cos(0.08), 0, -Math.sin(0.08), 0]));
    const { yaw, pitch } = anglesFrom(leaning, turned);
    expect(yaw).toBeGreaterThan(9);
    expect(Math.abs(pitch)).toBeLessThan(1e-9);
  });

  test('a matrix and a quaternion for the same rotation agree', () => {
    for (const q of [normalise([0.9, 0.2, -0.3, 0.1]), normalise([0.05, 0.9, 0.3, 0.2]), normalise([0.05, 0.1, 0.95, 0.2]), normalise([0.02, 0.1, 0.2, 0.97])]) {
      const columns = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => rotate(q, axis).map((v) => v * 1.7));
      const matrix = columns.flatMap((c) => [...c, 0]).concat([3, 4, 5, 1]);
      expect(angleBetween(quatFromMatrix(matrix), q)).toBeLessThan(1e-4);
    }
  });

  test('the representative pose ignores an outlier', () => {
    const poses = [0, 0.2, -0.1, 0.1, 25].map((yaw) => poseAt(STRAIGHT, yaw, 0));
    expect(Math.abs(anglesFrom(STRAIGHT, medianPose(poses)).yaw)).toBeLessThanOrEqual(0.2);
  });
});
