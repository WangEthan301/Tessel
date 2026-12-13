import { describe, expect, test } from 'vitest';
import { commandForKey } from '../../src/io/keys';
import { createStore } from '../../src/io/storage';
import { COMMANDS } from '../../src/core/commands';
import { DEFAULT_CALIBRATION, DEFAULT_SETTINGS } from '../../src/core/settings';
import { applyOp, createDoc } from '../../src/core/tile/tile';
import { STARTERS } from '../../src/core/tile/starters';

function fakeStorage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}
const drawn = (id: string, cell = 5) => applyOp(createDoc(id), { op: 'paint', cells: [cell], colour: 8 });

describe('designs', () => {
  test('come back newest first, each only once, followed by the classic patterns', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.save(drawn('a'), 1000);
    store.save(drawn('b'), 2000);
    store.save(drawn('a', 9), 3000);
    const again = createStore(storage).designs();
    expect(again.slice(0, 2).map((d) => [d.doc.id, d.savedAt])).toEqual([['a', 3000], ['b', 2000]]);
    expect(again[0].doc.cells[9]).toBe(8);
    expect(again.slice(2).map((d) => d.doc.id)).toEqual(STARTERS.map((d) => d.id));
    expect(again.slice(2).every((d) => d.starter)).toBe(true);
  });

  test('saved in two windows at once are all kept, each in its newest version', () => {
    const storage = fakeStorage();
    const [one, two] = [createStore(storage), createStore(storage)];
    one.save(drawn('a'), 1000);
    one.save(drawn('b'), 2000);
    two.save(drawn('c'), 3000);
    one.save(drawn('a', 9), 4000);
    two.save(drawn('c', 7), 5000);
    for (const store of [two, createStore(storage)]) {
      const mine = store.designs().filter((d) => !d.starter);
      expect(mine.map((d) => [d.doc.id, d.savedAt])).toEqual([['c', 5000], ['a', 4000], ['b', 2000]]);
      expect(mine[1].doc.cells[9]).toBe(8);
    }
  });

  test('one damaged design does not take the others with it', () => {
    const storage = fakeStorage();
    createStore(storage).save(drawn('good'), 1);
    const list = JSON.parse(storage.map.get('tessel.designs')!);
    storage.setItem('tessel.designs', JSON.stringify([{ savedAt: 5, design: { tessel: 1 } }, null, 7, ...list]));
    expect(createStore(storage).designs().filter((d) => !d.starter).map((d) => d.doc.id)).toEqual(['good']);
  });

  test('work with storage switched off, full or scrambled', () => {
    expect(createStore(null).designs()).toHaveLength(STARTERS.length);
    const full = { getItem: () => '{oops', setItem: () => { throw new Error('QuotaExceededError'); } };
    const store = createStore(full);
    expect(store.save(drawn('kept'), 1)).toBe(false);
    expect(store.designs()[0].doc.id).toBe('kept');
    expect(createStore(null).save(drawn('lost'), 1)).toBe(false);
    expect(createStore(fakeStorage()).save(drawn('safe'), 1)).toBe(true);
    expect(store.settings()).toEqual(DEFAULT_SETTINGS);
    expect(store.calibration()).toBeNull();
  });
});

describe('settings and calibration', () => {
  test('survive the trip', () => {
    const storage = fakeStorage();
    const settings = { ...DEFAULT_SETTINGS, paintWith: 'eyebrows' as const, dwellMs: 1100, tuning: { ...DEFAULT_SETTINGS.tuning, beta: 0.2 } };
    const calibration = { ...DEFAULT_CALIBRATION, range: { left: 9, right: 12, up: 5, down: 7 }, tip: { yaw: 0.4, pitch: 2.2 } };
    createStore(storage).saveSettings(settings);
    createStore(storage).saveCalibration(calibration);
    expect(createStore(storage).settings()).toEqual(settings);
    expect(createStore(storage).calibration()).toEqual(calibration);
  });

  test('nonsense is replaced by something that works', () => {
    const storage = fakeStorage({
      'tessel.settings.2': JSON.stringify({ paintWith: 'nose', dwellMs: 5, sounds: 'yes', tuning: { beta: null, holdMs: 300, extra: 1 } }),
      'tessel.calibration.2': JSON.stringify({ ...DEFAULT_CALIBRATION, range: { left: 0, right: 15, up: 10, down: 10 } }),
    });
    const settings = createStore(storage).settings();
    expect(settings).toMatchObject({ paintWith: 'mouth', dwellMs: 500, sounds: true });
    expect(settings.tuning).toEqual({ ...DEFAULT_SETTINGS.tuning, holdMs: 300 });
    expect(createStore(storage).calibration()).toBeNull();
  });
});

describe('the keyboard', () => {
  const press = (code: string, more = {}) => ({ code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...more });
  const up = { penDown: false };

  test('reaches every command in every screen it belongs to', () => {
    for (const c of COMMANDS) {
      const shift = c.key.startsWith('Shift+');
      for (const mode of c.modes) {
        expect(commandForKey(press(c.key.replace('Shift+', ''), { shiftKey: shift }), mode, { penDown: c.arg === 'up' })).toEqual({ id: c.id, arg: c.arg });
      }
    }
  });

  test('leaves the browser its own shortcuts', () => {
    expect(commandForKey(press('KeyT', { ctrlKey: true }), 'editor', up)).toBeNull();
    expect(commandForKey(press('KeyR', { metaKey: true }), 'editor', up)).toBeNull();
  });

  test('the space bar puts the pen down and then lifts it', () => {
    expect(commandForKey(press('Space'), 'editor', up)).toEqual({ id: 'pen', arg: 'down' });
    expect(commandForKey(press('Space'), 'editor', { penDown: true })).toEqual({ id: 'pen', arg: 'up' });
  });
});
