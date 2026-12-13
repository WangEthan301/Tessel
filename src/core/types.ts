/**
 * The contract every module shares.
 *
 * Nothing in src/core touches the DOM or reads a clock. Time always arrives as `t`, in milliseconds
 * since the session started, so a recorded list of inputs replays to exactly the same result.
 */

export type Ms = number;

/**
 * Unit quaternion, [w, x, y, z]. Rotates the canonical face into camera space:
 * x to the right in the raw (unmirrored) image, y up, z towards the viewer.
 */
export type Quat = readonly [number, number, number, number];

export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------- tile

export type GridSize = 8 | 12 | 16 | 24;
/** Index into a tile's cells: row * size + column. */
export type Cell = number;
/** Index into PALETTE (see palette.ts). */
export type ColourId = number;
export type Symmetry = 'off' | 'left-right' | 'top-bottom' | 'both';
export type RepeatType = 'straight' | 'half-drop' | 'mirror';

/**
 * The single source of truth for a design. Treat it as immutable: every change makes a new object
 * with a higher `rev`. There are no empty cells. A new tile is filled with `ground`, and the eraser
 * paints `ground`.
 */
export interface TileDoc {
  readonly id: string;
  readonly rev: number;
  readonly size: GridSize;
  readonly cells: Uint8Array;
  readonly ground: ColourId;
  readonly symmetry: Symmetry;
  readonly repeat: RepeatType;
  /** Printed width of one tile, in inches. */
  readonly tileInches: number;
}

export type TileOp =
  | { op: 'paint'; cells: readonly Cell[]; colour: ColourId }
  | { op: 'flood'; from: Cell; colour: ColourId }
  | { op: 'swap'; from: ColourId; to: ColourId }
  | { op: 'resize'; size: GridSize }
  | { op: 'clear' };

// ---------------------------------------------------------------- inputs

/** One camera frame, as measured. Unfiltered, so filters can be re-tuned against recordings. */
export interface FaceSignals {
  /** False when there is no face, or when it jumped in a way we don't trust. */
  tracked: boolean;
  /** Head rotation, fitted to upper-face landmarks that don't move with the jaw. */
  head: Quat;
  /** 0..1 as reported by the face model; calibration turns these into a personal scale. */
  jawOpen: number;
  browUp: number;
  /** Gap between the lips, as a share of the width of the face. It notices a mouth opening before `jawOpen` does. */
  lips?: number;
  /** When the camera captured the frame, for measuring latency. */
  capturedAt?: Ms;
  /**
   * Other head sources, recorded only so they can be compared. Never drive the pointer. `points` is x, y, z
   * in picture widths for each landmark of UPPER_FACE in turn, from the middle of the picture, y up.
   */
  compare?: { matrix: Quat; nose: readonly [number, number]; points?: readonly number[] };
}

/** Raw recogniser output, before any matching. Guesses are ordered best first. */
export interface Transcript {
  /** Stays the same while one utterance is being refined, and changes for the next one. */
  utterance: number;
  texts: readonly string[];
  final: boolean;
}

export type Via = 'voice' | 'dwell' | 'key' | 'click';

export interface CommandEvent {
  id: CommandId;
  arg?: string;
  via: Via;
}

/** A control the head pointer can dwell on. */
export interface ControlRect {
  /** `commandKey(id, arg)`; unique on screen. */
  key: string;
  id: CommandId;
  arg?: string;
  rect: Rect;
}

/**
 * Where things are on screen right now, in CSS pixels. Only lists what is usable: while a
 * confirmation is open, `controls` holds just its buttons and `tile` is null.
 */
export interface Layout {
  width: number;
  height: number;
  tile: Rect | null;
  controls: readonly ControlRect[];
}

export type EngineInput =
  | { k: 'face'; t: Ms; face: FaceSignals }
  /** Microphone loudness in dBFS, every 20 ms or so. Never audio. */
  | { k: 'level'; t: Ms; db: number }
  | { k: 'speech'; t: Ms; transcript: Transcript }
  /** Whether the recogniser is running. Until it says so, nothing anybody says will arrive as words. */
  | { k: 'listening'; t: Ms; on: boolean }
  | { k: 'command'; t: Ms; command: CommandEvent }
  /** Mouse, or a system-wide head pointer. `down` is the primary button. */
  | { k: 'pointer'; t: Ms; x: number; y: number; down: boolean }
  | { k: 'layout'; t: Ms; layout: Layout }
  /** Moves time forward when nothing else is arriving, so dwell still completes. */
  | { k: 'tick'; t: Ms }
  /** A design was opened from the gallery, or a new one was made. */
  | { k: 'load'; t: Ms; doc: TileDoc }
  | { k: 'settings'; t: Ms; patch: SettingsPatch }
  | { k: 'calibration'; t: Ms; calibration: Calibration }
  /** Tessel is making a sound until `until`; ignore the microphone meanwhile. */
  | { k: 'mask'; t: Ms; until: Ms }
  /** Something the app wants shown and read out, such as "Exported". */
  | { k: 'notice'; t: Ms; text: string }
  /** In recordings only: what the person was asked to do at this moment. */
  | { k: 'mark'; t: Ms; note: string };

// ---------------------------------------------------------------- pointer, paint, dwell

export type Target =
  | { kind: 'cell'; cell: Cell }
  | { kind: 'control'; key: string; id: CommandId; arg?: string }
  | { kind: 'rest' };

/**
 * ok: following the head. held: frozen while the mouth opens or closes. lost: no face.
 * away: head turned well past the calibrated range, so nothing responds.
 */
export type PointerStatus = 'ok' | 'held' | 'lost' | 'away' | 'none';

export interface PointerState {
  x: number;
  y: number;
  target: Target;
  status: PointerStatus;
}

export type PaintState =
  | { phase: 'closed' }
  /** Mouth open, waiting to be sure it isn't speech. `ghost` is outlined, not painted. */
  | { phase: 'arming'; since: Ms; ghost: readonly Cell[] }
  | { phase: 'painting'; since: Ms }
  | { phase: 'blocked'; reason: 'voice' | 'tracking' | 'unsteady' };

/** Speech-band loudness against a moving noise floor. */
export interface VoiceState {
  /** Someone is speaking, including a short tail after the last sound. */
  active: boolean;
  /** When the current (or, if inactive, the latest) stretch of voice began. */
  onset: Ms | null;
  /** The last moment that was actually loud, without the tail. */
  lastLoud: Ms | null;
  levelDb: number;
  floorDb: number;
}

// ---------------------------------------------------------------- calibration

/** Comfortable head travel from neutral, in degrees. All positive. */
export interface HeadRange {
  left: number;
  right: number;
  up: number;
  down: number;
}

export interface Calibration {
  neutral: Quat;
  range: HeadRange;
  /** Resting, comfortably open, and the most it opened while speaking. */
  jaw: { rest: number; open: number; speech: number };
  brow: { rest: number; raised: number };
  /** How far apart the lips rest, as `FaceSignals.lips` measures it. Together, if it isn't known. */
  lips?: number;
  /**
   * How far the head turns by itself, in degrees, as the mouth goes from resting to comfortably open.
   * Everyone's tips back a little. Taken off again before the head moves the pointer.
   */
  tip: { yaw: number; pitch: number };
}

export type CalibrationStep = 'centre' | 'corners' | 'gesture' | 'speech' | 'done';

/** What the calibration screen shows. */
export interface CalibrationProgress {
  step: CalibrationStep;
  /** Within the step: which corner (0..3 clockwise from top left), or which opening (0..1). */
  index: number;
  /** 0..1 within the current step. */
  progress: number;
  /** Short instruction, shown large and read aloud. */
  prompt: string;
  /** Where to look, as a fraction of the screen. Null when there is nothing to look at. */
  dot: Point | null;
  /** Words to say, and whether each has been heard. Only while they are being asked for. */
  words?: readonly { word: string; heard: boolean }[];
}

// ---------------------------------------------------------------- settings

export type PaintWith = 'mouth' | 'eyebrows' | 'voice';
export type PointerSource = 'head' | 'system';
export type VoiceSource = 'device' | 'cloud' | 'off';

/** Everything adjustable in the debug panel. Defaults live in settings.ts. */
export interface Tuning {
  // One Euro filter, on head angles in degrees
  minCutoff: number;
  beta: number;
  dCutoff: number;
  // Pointer
  cellHysteresis: number;
  tileMargin: number;
  controlGrow: number;
  weightTile: number;
  weightPreview: number;
  awayFactor: number;
  // Paint gate. Levels are 0 = at rest, 1 = comfortably open.
  gateStart: number;
  gateOpen: number;
  gateClose: number;
  holdMs: number;
  quietMs: number;
  rollbackMs: number;
  lostMs: number;
  // Voice detector
  voiceOnDb: number;
  voiceMinDb: number;
  voiceOnMs: number;
  voiceOffMs: number;
  // Matching
  endpointMs: number;
  fuzzyMin: number;
  fuzzyMargin: number;
}

export interface Settings {
  paintWith: PaintWith;
  pointer: PointerSource;
  voice: VoiceSource;
  dwellMs: number;
  sounds: boolean;
  camera: boolean;
  tuning: Tuning;
}

export type SettingsPatch = Partial<Omit<Settings, 'tuning'>> & { tuning?: Partial<Tuning> };

// ---------------------------------------------------------------- what the app shows

export type Screen = 'home' | 'editor' | 'gallery' | 'settings' | 'calibration';
export type PreviewMode = 'tile' | 'fabric' | 'tote' | 'phone' | 'cushion' | 'wallpaper';
export type Tool = 'paint' | 'eraser' | 'fill' | 'swap';

/** The one word the status area leads with. */
export type Activity = 'ready' | 'painting' | 'talking' | 'paused' | 'lost' | 'away';

export interface Caption {
  t: Ms;
  heard: string;
  /** hearing: still listening. command: it ran. unclear: no confident match. talk: not a command. */
  kind: 'hearing' | 'command' | 'unclear' | 'talk';
  /** The command that ran, or the nearest one when unclear. */
  label?: string;
}

/** Everything React draws. A new object only when something in it changed. */
export interface UiState {
  readonly screen: Screen;
  readonly preview: PreviewMode;
  /** When the preview last changed, so the reveal can animate from it. */
  readonly previewSince: Ms;
  readonly tool: Tool;
  readonly colour: ColourId;
  /** While swap is armed: the colour about to be replaced. */
  readonly swapFrom: ColourId | null;
  readonly penDown: boolean;
  readonly paused: boolean;
  readonly confirm: 'clear' | null;
  readonly activity: Activity;
  readonly caption: Caption | null;
  readonly notice: { t: Ms; text: string } | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly size: GridSize;
  readonly symmetry: Symmetry;
  readonly repeat: RepeatType;
  readonly tileInches: number;
  readonly name: string;
  readonly settings: Settings;
  readonly calibration: CalibrationProgress | null;
  readonly calibrated: boolean;
  /** While waiting for the head to settle on the centre dot: how close it is, from 0 to 1. Otherwise null. */
  readonly recentring: number | null;
}

export interface EngineView {
  readonly t: Ms;
  readonly pointer: PointerState;
  /** Before smoothing and holding, for the debug panel. */
  readonly rawPointer: Point;
  readonly paint: PaintState;
  readonly dwell: { key: string; progress: number } | null;
  readonly voice: VoiceState;
  /** Mouth or eyebrow opening on the person's own scale: 0 at rest, 1 comfortably open. */
  readonly gestureLevel: number;
  readonly doc: TileDoc;
  readonly ui: UiState;
}

// ---------------------------------------------------------------- outputs

export type Cue = 'start' | 'end' | 'accept' | 'dwell' | 'cancel' | 'lost';

export type Effect =
  | { e: 'cue'; cue: Cue }
  /** For the live region. `speak` also reads it aloud, used by calibration. */
  | { e: 'announce'; text: string; speak?: boolean }
  | { e: 'save'; doc: TileDoc }
  | { e: 'export' }
  | { e: 'new' }
  /** They chose how to begin, on the landing page. */
  | { e: 'start'; source: 'camera' | 'mouse' | 'demo' }
  /** The camera is needed now, whatever was being used before. */
  | { e: 'watch' }
  /** 1-based position on the gallery page that is showing. */
  | { e: 'open'; index: number }
  | { e: 'page'; step: 1 | -1 }
  | { e: 'settings'; settings: Settings }
  | { e: 'calibrated'; calibration: Calibration };

export interface Engine {
  handle(input: EngineInput): Effect[];
  view(): EngineView;
}

// ---------------------------------------------------------------- commands

export type CommandId =
  | 'colour'
  | 'paint'
  | 'eraser'
  | 'fill'
  | 'swap'
  | 'undo'
  | 'redo'
  | 'clear'
  | 'mirror'
  | 'grid'
  | 'repeat'
  | 'preview'
  | 'print'
  | 'gallery'
  | 'open'
  | 'page'
  | 'new'
  | 'home'
  | 'start'
  | 'back'
  | 'save'
  | 'export'
  | 'recentre'
  | 'calibrate'
  | 'settings'
  | 'set'
  | 'pen'
  | 'pause'
  | 'resume'
  | 'yes'
  | 'no';
