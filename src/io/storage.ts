import type { SavedDesign } from '../app/contract';
import { DEFAULT_SETTINGS, DEFAULT_TUNING, DWELL_MAX_MS, DWELL_MIN_MS } from '../core/settings';
import { docFromJson, docToJson } from '../core/tile/serialise';
import { STARTERS } from '../core/tile/starters';
import type { Calibration, Settings, TileDoc, Tuning } from '../core/types';

/**
 * Everything Tessel remembers, in this browser only. Nothing read back is trusted: a damaged or older
 * entry is dropped or filled in with defaults, because someone who can't use their hands can't clear out
 * their browser's storage to get going again.
 */
export interface Store {
  /** Saved designs, newest first, then the classic patterns. */
  designs(): SavedDesign[];
  /** False if this browser has no room left, or storage is switched off. */
  save(doc: TileDoc, now: number): boolean;
  settings(): Settings;
  saveSettings(settings: Settings): void;
  calibration(): Calibration | null;
  saveCalibration(calibration: Calibration): void;
}

const DESIGNS = 'tessel.designs';
const SETTINGS = 'tessel.settings.2';
/** The second way of measuring. What the first one saved could hold a bad guess at how a mouth tips a head, so it isn't read. */
const CALIBRATION = 'tessel.calibration.2';

export function createStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null): Store {
  const read = (key: string): unknown => {
    try {
      return JSON.parse(storage?.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  };
  const write = (key: string, value: unknown): boolean => {
    try {
      storage?.setItem(key, JSON.stringify(value));
      return storage !== null;
    } catch {
      return false;
    }
  };

  const starters = STARTERS.map((doc): SavedDesign => ({ doc, savedAt: 0, starter: true }));
  let saved = readDesigns(read(DESIGNS));

  return {
    designs: () => [...saved, ...starters],
    save(doc, now) {
      // Another window may have saved designs of its own since this one last looked.
      const known = new Map<string, SavedDesign>();
      for (const design of [...saved, ...readDesigns(read(DESIGNS))]) {
        if (design.savedAt >= (known.get(design.doc.id)?.savedAt ?? -1)) known.set(design.doc.id, design);
      }
      known.delete(doc.id);
      saved = [{ doc, savedAt: now, starter: false }, ...[...known.values()].sort((a, b) => b.savedAt - a.savedAt)];
      return write(DESIGNS, saved.map((d) => ({ savedAt: d.savedAt, design: docToJson(d.doc) })));
    },
    settings: () => readSettings(read(SETTINGS)),
    // Only the adjustments that were made, so that better starting values reach people who never made any.
    saveSettings: (settings) => void write(SETTINGS, { ...settings, tuning: Object.fromEntries(Object.entries(settings.tuning).filter(([key, value]) => value !== DEFAULT_TUNING[key as keyof Tuning])) }),
    calibration: () => readCalibration(read(CALIBRATION)),
    saveCalibration: (calibration) => void write(CALIBRATION, calibration),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function readDesigns(value: unknown): SavedDesign[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): SavedDesign[] => {
      const doc = isObject(entry) ? docFromJson(entry.design) : null;
      return doc ? [{ doc, savedAt: isObject(entry) && isNumber(entry.savedAt) ? entry.savedAt : 0, starter: false }] : [];
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function readSettings(value: unknown): Settings {
  if (!isObject(value)) return DEFAULT_SETTINGS;
  const oneOf = <T extends string>(options: readonly T[], key: string, otherwise: T) =>
    options.includes(value[key] as T) ? (value[key] as T) : otherwise;
  const flag = (key: string, otherwise: boolean) => (typeof value[key] === 'boolean' ? (value[key] as boolean) : otherwise);
  const tuning = { ...DEFAULT_TUNING };
  if (isObject(value.tuning)) {
    for (const key of Object.keys(tuning) as (keyof Tuning)[]) {
      const stored = value.tuning[key];
      if (isNumber(stored)) tuning[key] = stored;
    }
  }
  return {
    paintWith: oneOf(['mouth', 'eyebrows', 'voice'], 'paintWith', DEFAULT_SETTINGS.paintWith),
    pointer: oneOf(['head', 'system'], 'pointer', DEFAULT_SETTINGS.pointer),
    voice: oneOf(['device', 'cloud', 'off'], 'voice', DEFAULT_SETTINGS.voice),
    dwellMs: isNumber(value.dwellMs) ? Math.min(DWELL_MAX_MS, Math.max(DWELL_MIN_MS, value.dwellMs)) : DEFAULT_SETTINGS.dwellMs,
    sounds: flag('sounds', DEFAULT_SETTINGS.sounds),
    camera: flag('camera', DEFAULT_SETTINGS.camera),
    tuning,
  };
}

export function readCalibration(value: unknown): Calibration | null {
  if (!isObject(value) || !isObject(value.range) || !isObject(value.jaw) || !isObject(value.brow)) return null;
  const { neutral, range, jaw, brow } = value;
  const tip = isObject(value.tip) ? value.tip : {};
  if (!Array.isArray(neutral) || neutral.length !== 4 || !neutral.every(isNumber)) return null;
  if (Math.abs(Math.hypot(...(neutral as number[])) - 1) > 0.01) return null;
  const numbers = [range.left, range.right, range.up, range.down, jaw.rest, jaw.open, jaw.speech, brow.rest, brow.raised];
  if (!numbers.every(isNumber)) return null;
  const [left, right, up, down, rest, open, speech, browRest, raised] = numbers as number[];
  if (Math.min(left, right, up, down) < 1 || open <= rest || raised <= browRest) return null;
  return {
    neutral: neutral as unknown as Calibration['neutral'],
    range: { left, right, up, down },
    jaw: { rest, open, speech },
    brow: { rest: browRest, raised },
    ...(isNumber(value.lips) && { lips: value.lips }),
    tip: { yaw: isNumber(tip.yaw) ? tip.yaw : 0, pitch: isNumber(tip.pitch) ? tip.pitch : 0 },
  };
}
