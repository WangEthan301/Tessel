import type { App, SavedDesign, Shell } from '../../../src/app/contract';
import { command } from '../../../src/core/commands';
import { colourByName, colourId } from '../../../src/core/palette';
import { DEFAULT_SETTINGS, patchSettings } from '../../../src/core/settings';
import { STARTERS } from '../../../src/core/tile/starters';
import { designName, nextRepeat, nextSize, nextSymmetry } from '../../../src/core/tile/tile';
import type { EngineView, Layout, PreviewMode, Settings, UiState } from '../../../src/core/types';

export interface FakeApp extends App {
  /** Every layout the interface has reported, oldest first. */
  readonly layouts: Layout[];
  readonly pressed: string[];
  setUi(patch: Partial<UiState>): void;
  setShell(patch: Partial<Shell>): void;
}

type UiStart = Partial<Omit<UiState, 'settings'>> & { settings?: Partial<Settings> };

const HOUR = 3_600_000;

/** Nobody is at the controls. */
const STILL: Omit<EngineView, 'doc' | 'ui'> = {
  t: 0,
  pointer: { x: 0, y: 0, target: { kind: 'rest' }, status: 'none' },
  rawPointer: { x: 0, y: 0 },
  paint: { phase: 'closed' },
  dwell: null,
  voice: { active: false, onset: null, lastLoud: null, levelDb: -70, floorDb: -70 },
  gestureLevel: 0,
};

export function createFakeApp(startUi: UiStart, startShell: Partial<Shell>): FakeApp {
  const doc = STARTERS[0];
  const now = Date.now();
  const designs: SavedDesign[] = [
    { doc: { ...STARTERS[2], id: 'mine-1' }, savedAt: now - 4 * 60_000, starter: false },
    { doc: { ...STARTERS[5], id: 'mine-2' }, savedAt: now - 27 * HOUR, starter: false },
    ...STARTERS.map((starter) => ({ doc: starter, savedAt: 0, starter: true })),
  ];

  let ui: UiState = {
    screen: 'editor',
    preview: 'fabric',
    previewSince: 0,
    tool: 'paint',
    colour: colourId('coral'),
    swapFrom: null,
    penDown: false,
    paused: false,
    confirm: null,
    activity: 'ready',
    caption: null,
    notice: null,
    canUndo: true,
    canRedo: false,
    size: 16,
    symmetry: 'off',
    repeat: 'half-drop',
    tileInches: 8,
    name: designName(doc),
    calibration: null,
    calibrated: true,
    recentring: null,
    ...startUi,
    settings: patchSettings(DEFAULT_SETTINGS, startUi.settings ?? {}),
  };
  let shell: Shell = {
    stage: 'running',
    source: 'camera',
    camera: 'live',
    fit: 'good',
    voice: 'listening',
    voiceSource: 'device',
    designs: designs.slice(0, 8),
    page: 0,
    pages: 1,
    exporting: false,
    replaying: false,
    recording: false,
    prompt: null,
    debug: false,
    trouble: null,
    announcement: { text: '', n: 0 },
    ...startShell,
  };

  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  const layouts: Layout[] = [];
  const pressed: string[] = [];

  const setUi = (patch: Partial<UiState>) => {
    ui = { ...ui, ...patch };
    changed();
  };
  const setShell = (patch: Partial<Shell>) => {
    shell = { ...shell, ...patch };
    changed();
  };

  function press(key: string) {
    pressed.push(key);
    const { id, arg } = command(key);
    switch (id) {
      case 'paint':
      case 'eraser':
      case 'fill':
        return setUi({ tool: id, swapFrom: null });
      case 'swap':
        return setUi({ swapFrom: ui.colour });
      case 'colour':
        return setUi({ colour: colourByName(arg!)!, swapFrom: null });
      case 'mirror':
        return setUi({ symmetry: nextSymmetry(ui.symmetry) });
      case 'grid':
        return setUi({ size: nextSize(ui.size) });
      case 'repeat':
        return setUi({ repeat: nextRepeat(ui.repeat) });
      case 'preview':
        return setUi({ preview: arg as PreviewMode });
      case 'clear':
        return setUi({ confirm: 'clear' });
      case 'yes':
      case 'no':
        return setUi({ confirm: null });
      case 'pause':
        return setUi({ paused: true });
      case 'resume':
        return setUi({ paused: false });
      case 'gallery':
      case 'settings':
        return setUi({ screen: id });
      case 'home':
        return setUi({ screen: 'home' });
      case 'back':
      case 'open':
      case 'new':
        return setUi({ screen: 'editor' });
    }
  }

  return {
    layouts,
    pressed,
    setUi,
    setShell,
    press,
    view: () => ({ ...STILL, doc, ui }),
    ui: () => ui,
    shell: () => shell,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setLayout: (layout) => void layouts.push(layout),
    pointer: () => ({ x: 0, y: 0 }),
    start: (source) => setShell({ stage: 'running', source }),
    video: pretendCamera(),
    mesh: () => new Float32Array(),
    stats: () => ({ fps: 30, inferMs: 9, latencyP50: 60, latencyP95: 80, delegate: 'GPU' }),
    now: () => performance.now(),
    tune: () => {},
    toggleDebug: () => setShell({ debug: !shell.debug }),
    toggleRecording: () => {},
    replay: () => {},
    setPrompt: () => {},
    stopReplay: () => setShell({ replaying: false }),
  };
}

/** A grey room with someone in it, off centre so mirroring shows. */
function pretendCamera(): HTMLVideoElement {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;
  const draw = () => {
    ctx.fillStyle = '#9aa0a2';
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#5b5148';
    ctx.beginPath();
    ctx.ellipse(380, 150, 52, 68, 0, 0, 7);
    ctx.ellipse(380, 340, 130, 120, 0, 0, 7);
    ctx.fill();
  };
  draw();
  setInterval(draw, 200);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = canvas.captureStream(10);
  void video.play();
  return video;
}
