import type { Calibration, Settings, SettingsPatch, Tuning } from './types';

/** Starting values. Every one can be changed live in the debug panel (press D). */
export const DEFAULT_TUNING: Tuning = {
  // Smoothing works on degrees, not pixels, so it feels the same on any screen, and someone with a
  // small range of movement gets more smoothing without asking for it.
  minCutoff: 1.0,
  beta: 0.08,
  dCutoff: 1.0,

  cellHysteresis: 0.25, // of a cell, past the shared edge, before moving to the next cell
  tileMargin: 0.75, // cells outside the tile that still count as its edge cells
  controlGrow: 12, // px a control grows while the pointer is on it
  weightTile: 1.35, // share of head movement given to the tile, relative to its size
  weightPreview: 0.6,
  awayFactor: 1.4, // times the calibrated range

  gateStart: 0.2,
  gateOpen: 0.55,
  gateClose: 0.35,
  holdMs: 220,
  quietMs: 250,
  rollbackMs: 350,
  lostMs: 150,

  voiceOnDb: 10, // above the noise floor
  voiceMinDb: -58, // never treat anything quieter than this as a voice
  voiceOnMs: 40,
  voiceOffMs: 250,

  endpointMs: 150, // of silence after an exact match before acting on it
  fuzzyMin: 0.75,
  fuzzyMargin: 0.1,
};

export const DEFAULT_SETTINGS: Settings = {
  paintWith: 'mouth',
  pointer: 'head',
  voice: 'device',
  dwellMs: 800,
  sounds: true,
  camera: true,
  tuning: DEFAULT_TUNING,
};

export const DWELL_MIN_MS = 500;
export const DWELL_MAX_MS = 2000;
export const DWELL_STEP_MS = 150;

/** Used until someone calibrates. A comfortable range for most necks, facing the camera. */
export const DEFAULT_CALIBRATION: Calibration = {
  neutral: [1, 0, 0, 0],
  range: { left: 15, right: 15, up: 10, down: 10 },
  jaw: { rest: 0.02, open: 0.5, speech: 0.2 },
  brow: { rest: 0.05, raised: 0.6 },
  tip: { yaw: 0, pitch: 0 },
};

export function patchSettings(settings: Settings, patch: SettingsPatch): Settings {
  const { tuning, ...rest } = patch;
  return { ...settings, ...rest, tuning: tuning ? { ...settings.tuning, ...tuning } : settings.tuning };
}
