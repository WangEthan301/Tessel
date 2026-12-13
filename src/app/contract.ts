import type { FaceFit } from '../core/head/faceFit';
import type { Cell, EngineView, Layout, Ms, Point, SettingsPatch, TileDoc, UiState, VoiceSource } from '../core/types';

/**
 * What the interface needs from the running app. The interface never touches the engine, the camera or
 * storage itself; it reads from here and reports clicks and where things are.
 */

export interface SavedDesign {
  readonly doc: TileDoc;
  /** Milliseconds since 1970. */
  readonly savedAt: number;
  /** One of the classic patterns that come with Tessel. */
  readonly starter: boolean;
}

/**
 * asking: the browser's permission prompt is up. busy: another app has the camera.
 * starting: allowed, waiting for the first picture or for the face model to load.
 */
export type CameraStatus = 'off' | 'asking' | 'starting' | 'live' | 'blocked' | 'missing' | 'busy' | 'failed';

/**
 * downloading: Chrome is fetching its speech pack, which happens once. click: it won't until someone clicks.
 * unavailable: this browser can't do it on this computer. unsupported: it can't do it at all, as Firefox can't.
 */
export type VoiceStatus = 'off' | 'asking' | 'checking' | 'downloading' | 'click' | 'listening' | 'blocked' | 'missing' | 'unavailable' | 'unsupported' | 'failed';

export interface Shell {
  /** Whether a way of working has been chosen yet. Until then neither the camera nor the mouse is in use. */
  readonly stage: 'welcome' | 'running';
  readonly source: 'camera' | 'mouse' | 'demo';
  readonly camera: CameraStatus;
  /** Whether they're sitting in a good place for it. */
  readonly fit: FaceFit;
  readonly voice: VoiceStatus;
  /** Where speech is being recognised right now. Null when it isn't. */
  readonly voiceSource: Exclude<VoiceSource, 'off'> | null;
  /** Designs on the current gallery page, newest first. */
  readonly designs: readonly SavedDesign[];
  readonly page: number;
  readonly pages: number;
  readonly exporting: boolean;
  /** A recording is playing instead of the live camera. Always shown on screen. */
  readonly replaying: boolean;
  readonly recording: boolean;
  /** During a guided recording: what to do now, and the cell of a 16 by 16 grid it's about, if it is. */
  readonly prompt: { text: string; cell: Cell | null } | null;
  readonly debug: boolean;
  /** Why the thing just chosen on the landing screen didn't start. */
  readonly trouble: string | null;
  /** The latest thing to read out to screen readers. `n` changes every time, even if the words don't. */
  readonly announcement: { text: string; n: number };
}

export interface Stats {
  fps: number;
  inferMs: number;
  /** Camera to cursor, in ms, over the last few seconds. */
  latencyP50: number;
  latencyP95: number;
  delegate: 'GPU' | 'CPU' | null;
}

export interface App {
  view(): EngineView;
  ui(): UiState;
  shell(): Shell;
  /** Called after anything in ui() or shell() has changed. Returns a way to stop. */
  subscribe(listener: () => void): () => void;

  /** A real click on a control, by command key such as "colour:teal". */
  press(key: string): void;
  /** Where the tile and the usable controls are. Call whenever the screen changes or is resized. */
  setLayout(layout: Layout): void;
  /** Where to draw the pointer. Not always view().pointer: a recording may come from another window size. */
  pointer(): Point;

  start(source: 'camera' | 'mouse' | 'demo'): void;
  /** The live camera picture. Never recorded, never sent anywhere. */
  readonly video: HTMLVideoElement;
  /** x,y pairs from 0 to 1 for the mesh over the picture. Empty without a face. */
  mesh(): Float32Array;

  stats(): Stats;
  now(): Ms;
  tune(patch: SettingsPatch): void;
  toggleDebug(): void;
  /** Asks the person to do something, and marks the cell it's about. Null to stop asking. */
  setPrompt(prompt: Shell['prompt']): void;
  /** Starts recording, or stops and saves it as a file. `guided` runs the capture script. */
  toggleRecording(guided?: boolean): void;
  /** Plays a recording through the real engine. */
  replay(json: unknown): void;
  stopReplay(): void;
}

/**
 * Draws everything that isn't text or a button. Components put a canvas on the page and attach it; the
 * painter follows its size, redraws when it needs to, and lets go when the returned function is called.
 */
export interface Painter {
  /** `paper` shows the cells, `marks` sits on top for the cursor, outlines and mirror lines. */
  attachTile(paper: HTMLCanvasElement, marks: HTMLCanvasElement): () => void;
  /** `covered` says how much of the bottom lies behind something else, in CSS pixels, so products keep clear of it. */
  attachPreview(canvas: HTMLCanvasElement, covered?: () => number): () => void;
  /** The face mesh, drawn over the webcam picture. */
  attachMesh(canvas: HTMLCanvasElement): () => void;
  /**
   * The pointer ring, for when it isn't over the tile. Moved with a transform; `--dwell` on it goes from
   * 0 to 1, and `data-state` is one of ok, held, away, lost, hidden.
   */
  attachCursor(element: HTMLElement): () => void;
  /** A still picture of a design as cloth, for the gallery. */
  thumbnail(canvas: HTMLCanvasElement, doc: TileDoc): void;
}

/**
 * The painter also marks the control under the pointer, by setting `data-aimed` on the element whose
 * `data-control` is its command key, along with the same `--dwell` from 0 to 1. Styling that is the
 * interface's job. Nothing here causes React to render.
 */
export const CONTROL_ATTRIBUTE = 'data-control';
export const TILE_ATTRIBUTE = 'data-tile';
