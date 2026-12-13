import { describe, expect, test } from 'vitest';
import { createDwell } from '../../src/core/target/dwell';

const undo = { key: 'undo', repeats: true };
const gallery = { key: 'gallery', repeats: false };

/** Holds each target for a time, in 20 ms steps, and lists when things fired. */
function hold(dwell: ReturnType<typeof createDwell>, plan: [target: typeof undo | null, ms: number][], from = 0) {
  const fired: [string, number][] = [];
  let t = from;
  let last: ReturnType<typeof dwell.update> = null;
  for (const [target, ms] of plan) {
    for (const end = t + ms; t < end; t += 20) {
      last = dwell.update(t, target, 800);
      if (last?.fired) fired.push([last.key, t - from]);
    }
  }
  return { fired, last, t };
}

describe('holding still on a control', () => {
  test('chooses it once, after the dwell time', () => {
    const { fired } = hold(createDwell(), [[gallery, 5000]]);
    expect(fired).toEqual([['gallery', 800]]);
  });

  test('has to leave before choosing it again', () => {
    const { fired } = hold(createDwell(), [[gallery, 1000], [null, 60], [gallery, 1500], [null, 400], [gallery, 1000]]);
    expect(fired.map(([, t]) => t)).toEqual([800, 1000 + 60 + 1500 + 400 + 800]);
  });

  test('undo repeats while the pointer stays', () => {
    const { fired } = hold(createDwell(), [[undo, 3300]]);
    expect(fired.map(([, t]) => t)).toEqual([800, 2000, 3200]);
  });

  test('a brief slip off the edge costs a little, not everything', () => {
    const { fired } = hold(createDwell(), [[gallery, 600], [null, 100], [gallery, 600]]);
    // 580 ms earned by the last look, 200 lost, so 420 more to go. Starting over would have taken 800.
    expect(fired).toEqual([['gallery', 700 + 400]]);
  });

  test('moving to another control starts from nothing', () => {
    const { fired } = hold(createDwell(), [[gallery, 700], [undo, 700], [gallery, 700]]);
    expect(fired).toEqual([]);
  });

  test('sweeping across a toolbar shows nothing', () => {
    const dwell = createDwell();
    let t = 0;
    for (let i = 0; i < 10; i++) {
      for (const end = t + 100; t < end; t += 20) expect(dwell.update(t, { key: `c${i}`, repeats: false }, 800)?.progress ?? 0).toBe(0);
    }
  });

  test('a stall does not count as holding still', () => {
    const dwell = createDwell();
    dwell.update(0, gallery, 800);
    expect(dwell.update(5000, gallery, 800)?.fired).toBe(false);
  });

  test('a click locks the control, and does not set off repeating', () => {
    const dwell = createDwell();
    hold(dwell, [[undo, 200]]);
    dwell.lock('undo');
    expect(hold(dwell, [[undo, 4000]], 200).fired).toEqual([]);
  });
});
