import { commandKey, findCommand, parseSwapArg, type CommandDef, type Mode } from './commands';
import { createCalibrator, createSettler, type Calibrator, type Settler } from './head/calibrator';
import { createPointerMap, type PointerMap } from './head/mapper';
import { createOneEuro } from './head/oneEuro';
import { anglesFrom, type HeadAngles } from './head/rotationFit';
import { cellsBetween } from './paint/line';
import { createPaintGate, type GateEvent } from './paint/paintGate';
import { createVoiceActivity } from './paint/voiceActivity';
import { DEFAULT_COLOUR, PALETTE, colourByName } from './palette';
import { DEFAULT_CALIBRATION, DEFAULT_SETTINGS, DWELL_MAX_MS, DWELL_MIN_MS, DWELL_STEP_MS, patchSettings } from './settings';
import { createDwell } from './target/dwell';
import { pickTarget } from './target/snap';
import { createHistory } from './tile/history';
import { applyOp, coloursUsed, designName, nextRepeat, nextSize, nextSymmetry, stepInches, withInches, withRepeat, withSymmetry } from './tile/tile';
import type {
  Activity,
  Calibration,
  CalibrationProgress,
  Caption,
  Cell,
  ColourId,
  CommandEvent,
  Cue,
  Effect,
  Engine,
  EngineInput,
  EngineView,
  FaceSignals,
  GridSize,
  Layout,
  Ms,
  PaintState,
  Point,
  PointerStatus,
  PreviewMode,
  Rect,
  RepeatType,
  Screen,
  Settings,
  SettingsPatch,
  Symmetry,
  Target,
  TileDoc,
  Tool,
  Transcript,
  Tuning,
  UiState,
} from './types';
import { createMatcher, type Matched, type MatchResult } from './voice/matcher';
import { normalise } from './voice/text';

/**
 * Everything Tessel decides, in one place and with no browser in sight. Inputs go in with their
 * timestamps, effects come out, and the same inputs always give the same result, which is what makes
 * recordings useful as tests.
 */

const REST: Target = { kind: 'rest' };

/** When the mouth starts to open, the pointer goes back to where it was this long before. */
const LOOKBACK_MS = 80;
/** When the pointer is let go, where the head is now is taken from this much of its latest movement. */
const SETTLE_MS = 100;
/** After the pointer has been held, any difference from the head's real direction fades over this long. */
const FADE_MS = 250;
/** How far back "where were you pointing when you started speaking" can reach. */
const TRAIL_MS = 4000;
/** Microphone silent this long means there isn't one. */
const MIC_GONE_MS = 600;
/** Interim words must have stopped changing for this long before they can be acted on. */
const SETTLED_WORDS_MS = 100;
/** The same, when there is no microphone level to show that the person has stopped speaking. */
const SETTLED_WORDS_NO_MIC_MS = 400;
/** If the voice detector missed the start of an utterance, assume it began this long before its words arrived. */
const ASSUMED_SPEECH_MS = 700;
/** No camera frames at all for this long means the camera has stopped, not just lost sight of the face. */
const CAMERA_GONE_MS = 1000;
const CAPTION_MS = 5000;
const NOTICE_MS = 4500;
const RESUME_DWELL_MS = 2000;
/** A cell this small, in degrees of head movement, is hard to hold. */
const SMALL_CELL_DEG = 0.6;

interface Vector {
  a: number;
  b: number;
}

/** Where the pointer was, kept for a few seconds. `at` is in degrees for the head, pixels for a mouse. */
interface Sample {
  t: Ms;
  at: Vector;
  target: Target;
}

type PenSource = 'gesture' | 'voice' | 'mouse';

interface Stroke {
  source: PenSource;
  before: TileDoc;
  /** Null for a flood fill, which happens once and then just waits for the mouth to close. */
  colour: ColourId | null;
  touched: { cell: Cell; t: Ms }[];
  last: Cell | null;
}

const labels = (commands: readonly Matched[]) => commands.map((c) => c.label).join(', ');
const sameCommand = (a: Matched, b: Matched | undefined) => b !== undefined && a.id === b.id && a.arg === b.arg;

export interface EngineOptions {
  doc: TileDoc;
  settings?: Settings;
  calibration?: Calibration | null;
}

export function createEngine(options: EngineOptions): Engine {
  // ---- what's on screen
  let t: Ms = 0;
  let layout: Layout = { width: 1280, height: 720, tile: null, controls: [] };
  let tileRect: Rect | null = null; // the last tile shown, so the pointer feels the same on every screen
  let settings = options.settings ?? DEFAULT_SETTINGS;
  let screen: Screen = 'editor';
  let returnTo: Screen = 'editor';
  let preview: PreviewMode = 'tile';
  let previewSince: Ms = 0;
  let paused = false;
  let confirm: 'clear' | null = null;
  let caption: Caption | null = null;
  let notice: { t: Ms; text: string } | null = null;

  // ---- the design
  let doc = options.doc;
  const history = createHistory();
  let tool: Tool = 'paint';
  let colour: ColourId = doc.ground === DEFAULT_COLOUR ? (DEFAULT_COLOUR + 1) % PALETTE.length : DEFAULT_COLOUR;
  let swapFrom: ColourId | null = null;
  let stroke: Stroke | null = null;
  let penDown = false;
  let mouseDown = false;

  // ---- the pointer
  let calibration = options.calibration ?? DEFAULT_CALIBRATION;
  let calibrated = options.calibration != null;
  let map: PointerMap;
  const filterA = createOneEuro();
  const filterB = createOneEuro();
  let current: Vector = { a: 0, b: 0 }; // filtered, before holding or offsets
  let recent: { t: Ms; yaw: number; pitch: number }[] = []; // the same, unfiltered
  let offset: Vector = { a: 0, b: 0 };
  let fadeSince: Ms | null = null; // null while painting, when the offset must not drift
  let held: Sample | null = null;
  let trail: Sample[] = [];
  let point: Point = { x: 640, y: 360 };
  let rawPoint: Point = point;
  let target: Target = REST;
  let status: PointerStatus = 'none';
  let trackedAt: Ms | null = null;
  let face: FaceSignals | null = null;
  let faceAt: Ms | null = null;

  // ---- paint, voice, dwell
  const gate = createPaintGate();
  const voice = createVoiceActivity();
  const dwell = createDwell();
  const matcher = createMatcher(() => settings.tuning);
  let gestureLevel = 0;
  let levelAt: Ms | null = null;
  let dwelling: { key: string; progress: number } | null = null;
  /** Set when the screen changes: whatever control ends up under the pointer has to be left before it can fire. */
  let landing = false;

  // ---- speech in progress
  let utterance = -1;
  let spokenFrom: Ms = 0;
  let finished = false;
  /** What this utterance has already done. The recogniser may go on adding to it. */
  let acted: Matched[] = [];
  let actedWords = 0;
  let pending: { texts: string[]; t: Ms } | null = null;

  // ---- calibration
  let calibrator: Calibrator | null = null;
  let calibrating: CalibrationProgress | null = null;
  let settler: Settler | null = null;

  let effects: Effect[] = [];
  let name = designName(doc);
  let namedRev = doc.rev;
  let ui: UiState = snapshot();
  rebuildMap();

  // ================================================================ inputs

  function handle(input: EngineInput): Effect[] {
    effects = [];
    t = Math.max(t, input.t);
    switch (input.k) {
      case 'face':
        onFace(input.face);
        break;
      case 'level':
        levelAt = t;
        voice.push(t, input.db, settings.tuning);
        runGate();
        break;
      case 'speech':
        onSpeech(input.transcript);
        break;
      case 'command':
        if (input.command.via === 'click') dwell.lock(commandKey(input.command.id, input.command.arg));
        execute(input.command, t);
        break;
      case 'pointer':
        onPointer(input.x, input.y, input.down);
        break;
      case 'layout':
        layout = input.layout;
        if (layout.tile) tileRect = layout.tile;
        rebuildMap();
        retarget();
        if (landing && target.kind === 'control') dwell.lock(target.key);
        landing = false;
        break;
      case 'tick':
        break;
      case 'load':
        finishStroke(null);
        doc = input.doc;
        history.clear();
        swapFrom = null;
        if (tool !== 'eraser') tool = 'paint';
        // A blank design has nothing to show as cloth yet, so start from the single tile again.
        if (coloursUsed(doc).length === 1) show('tile');
        goTo('editor');
        break;
      case 'settings':
        changeSettings(input.patch);
        break;
      case 'calibration':
        calibration = input.calibration;
        calibrated = true;
        rebuildMap();
        break;
      case 'mask':
        voice.mask(input.until);
        break;
      case 'notice':
        say(input.text);
        break;
      case 'mark':
        break;
    }
    if (face?.tracked && faceAt !== null && t - faceAt > CAMERA_GONE_MS) onFace({ ...face, tracked: false });
    actOnSettledWords();
    stepDwell();
    if (caption && t - caption.t > CAPTION_MS) caption = null;
    if (notice && t - notice.t > NOTICE_MS) notice = null;
    refresh();
    return effects;
  }

  function onFace(next: FaceSignals) {
    face = next;
    faceAt = t;
    if (next.tracked) trackedAt = t;

    if (calibrator) stepCalibration(next);
    if (settler && next.tracked) stepRecentre(next);

    if (next.tracked) {
      const { rest, open } = settings.paintWith === 'eyebrows' ? { rest: calibration.brow.rest, open: calibration.brow.raised } : calibration.jaw;
      const signal = settings.paintWith === 'eyebrows' ? next.browUp : next.jawOpen;
      gestureLevel = (signal - rest) / Math.max(0.05, open - rest);
    }

    if (settings.pointer === 'head') {
      if (next.tracked) {
        const angles = withoutTip(anglesFrom(calibration.neutral, next.head), next.jawOpen);
        rawPoint = map.toScreen(angles);
        recent.push({ t, ...angles });
        while (recent[0].t < t - SETTLE_MS) recent.shift();
        current = {
          a: filterA.filter(angles.yaw, t, settings.tuning),
          b: filterB.filter(angles.pitch, t, settings.tuning),
        };
        const away = map.reach({ yaw: current.a, pitch: current.b }) > settings.tuning.awayFactor;
        status = away ? 'away' : 'ok';
        follow();
      } else if (trackedAt === null || t - trackedAt >= settings.tuning.lostMs) {
        if (status !== 'lost') {
          if (trackedAt !== null) cue('lost');
          status = 'lost';
        }
        retarget();
      }
    }
    runGate();
  }

  function onPointer(x: number, y: number, down: boolean) {
    if (settings.pointer !== 'system') return;
    current = { a: x, b: y };
    rawPoint = { x, y };
    status = 'ok';
    const pressed = down && !mouseDown;
    const lifted = !down && mouseDown;
    mouseDown = down;
    follow();
    if (pressed && target.kind === 'cell' && mode() === 'editor') beginStroke('mouse', target.cell);
    if (lifted && stroke?.source === 'mouse') finishStroke(null);
  }

  // ================================================================ pointer

  function rebuildMap() {
    map = createPointerMap({ width: layout.width, height: layout.height, tile: tileRect }, calibration.range, settings.tuning);
  }

  /** The head's direction with any leftover from holding the pointer added on. */
  function steered(): Vector {
    const left = fadeSince === null ? 1 : Math.max(0, 1 - (t - fadeSince) / FADE_MS);
    return { a: current.a + offset.a * left, b: current.b + offset.b * left };
  }

  function follow() {
    const at = held ? held.at : steered();
    point = settings.pointer === 'system' ? { x: at.a, y: at.b } : map.toScreen({ yaw: at.a, pitch: at.b });
    retarget();
    trail.push({ t, at, target });
    while (trail.length > 1 && trail[0].t < t - TRAIL_MS) trail.shift();
  }

  function retarget() {
    const next = held ? held.target : locate();
    const entered = next.kind === 'cell' && (target.kind !== 'cell' || target.cell !== next.cell);
    target = next;
    if (stroke) {
      if (next.kind !== 'cell') stroke.last = null;
      else if (entered && !held) paintTo(next.cell);
    } else if (penDown && next.kind === 'cell' && mode() === 'editor') {
      beginStroke('voice', next.cell);
    }
  }

  function locate(): Target {
    if (status === 'lost' || status === 'none' || status === 'away') return REST;
    const found = pickTarget(point, layout, doc.size, target, settings.tuning);
    if (found.kind === 'cell' && mode() !== 'editor') return REST;
    if (found.kind === 'control' && !findCommand(found.id, found.arg)?.modes.includes(mode())) return REST;
    return found;
  }

  /** The last sample at or before a moment, or the oldest one left. */
  function sampleAt(when: Ms): Sample | null {
    for (let i = trail.length - 1; i >= 0; i--) if (trail[i].t <= when) return trail[i];
    return trail[0] ?? null;
  }

  function hold() {
    const before = sampleAt(t - LOOKBACK_MS);
    // Someone who opens their mouth just as they arrive on the tile means the cell they reached.
    const use = before?.target.kind === 'cell' ? before : trail[trail.length - 1];
    held = use ?? { t, at: steered(), target };
    follow();
  }

  /** Takes off what opening the mouth does to the head by itself. */
  function withoutTip({ yaw, pitch }: HeadAngles, jawOpen: number): HeadAngles {
    const { rest, open } = calibration.jaw;
    const level = Math.min(1.5, Math.max(0, (jawOpen - rest) / Math.max(0.05, open - rest)));
    return { yaw: yaw - calibration.tip.yaw * level, pitch: pitch - calibration.tip.pitch * level };
  }

  /** Lets go without a jump: the pointer stays put, and any difference is either kept (painting) or faded out. */
  function release() {
    if (!held) return;
    if (settings.pointer === 'head' && recent.length > 0) {
      // Smoothing lags behind, so it still has some of the head's tipping to come. Anchoring to it would
      // leave the pointer creeping off afterwards. Start it again from where the head really is.
      const mean = (pick: (r: (typeof recent)[number]) => number) => recent.reduce((sum, r) => sum + pick(r), 0) / recent.length;
      current = { a: mean((r) => r.yaw), b: mean((r) => r.pitch) };
      const { t: at } = recent[recent.length - 1];
      filterA.settleAt(current.a, at);
      filterB.settleAt(current.b, at);
    }
    offset = { a: held.at.a - current.a, b: held.at.b - current.b };
    fadeSince = gate.phase === 'painting' ? null : t;
    held = null;
    follow();
  }

  // ================================================================ painting

  function runGate() {
    if (calibrator || settings.paintWith === 'voice') return;
    const jaw = calibration.jaw;
    const speaking = (jaw.speech - jaw.rest) / Math.max(0.05, jaw.open - jaw.rest);
    const tuning: Tuning =
      settings.paintWith === 'mouth'
        ? { ...settings.tuning, gateOpen: Math.min(Math.max(settings.tuning.gateOpen, speaking * 1.15), 0.8) }
        : settings.tuning;
    const events = gate.update(
      {
        t,
        level: gestureLevel,
        voice: voice.state,
        micLive: micLive(),
        tracked: face?.tracked ?? false,
        allowed: target.kind === 'cell' && mode() === 'editor' && !penDown && !mouseDown,
      },
      tuning,
    );
    events.forEach(onGate);
    // However a stroke ends, what's left of the offset has to fade, or the pointer would stay off-target.
    if (gate.phase !== 'painting' && !held && fadeSince === null) fadeSince = t;
  }

  function onGate(event: GateEvent) {
    switch (event.type) {
      case 'hold':
        hold();
        break;
      case 'release':
        release();
        break;
      case 'start':
        if (held?.target.kind === 'cell') beginStroke('gesture', held.target.cell);
        break;
      case 'rollback':
        if (stroke?.source === 'gesture') undoStroke();
        break;
      case 'end':
        // Closing the mouth tips the head as well. If the pointer is being held for that, anything painted
        // since the moment it was held at was the head tipping, not the person drawing.
        if (stroke?.source === 'gesture') finishStroke(event.after ?? held?.t ?? null);
        break;
      case 'arm':
        break; // shown from the gate's phase
    }
  }

  function beginStroke(source: PenSource, cell: Cell) {
    finishStroke(null);
    if (tool === 'swap') {
      // Painting instead of picking a colour means they changed their mind.
      cancelSwap();
      return;
    }
    stroke = { source, before: doc, colour: tool === 'eraser' ? doc.ground : colour, touched: [], last: null };
    cue('start');
    if (tool === 'fill') {
      doc = applyOp(doc, { op: 'flood', from: cell, colour });
      stroke.colour = null;
      tool = 'paint';
    } else paintTo(cell);
  }

  function paintTo(cell: Cell) {
    if (!stroke || stroke.colour === null) return;
    const cells = stroke.last === null ? [cell] : cellsBetween(stroke.last, cell, doc.size);
    stroke.last = cell;
    for (const c of cells) stroke.touched.push({ cell: c, t });
    doc = applyOp(doc, { op: 'paint', cells, colour: stroke.colour });
  }

  /** Ends the stroke and keeps it, minus anything painted after `after`. */
  function finishStroke(after: Ms | null) {
    if (!stroke) return;
    const { before, colour: used, touched } = stroke;
    stroke = null;
    if (after !== null && used !== null && touched.some((c) => c.t > after)) {
      const keep = touched.filter((c) => c.t <= after).map((c) => c.cell);
      const trimmed = keep.length ? applyOp(before, { op: 'paint', cells: keep, colour: used }) : before;
      doc = { ...trimmed, rev: doc.rev + 1 };
    }
    cue('end');
    record(before);
  }

  function undoStroke() {
    if (!stroke) return;
    doc = { ...stroke.before, rev: doc.rev + 1 };
    if (stroke.colour === null) tool = 'fill'; // it was a fill that turned out to be speech, so fill is still wanted
    stroke = null;
    cue('cancel');
  }

  /** Files the previous state for undo, if the design really changed, and saves the new one. */
  function record(before: TileDoc) {
    const same = before.size === doc.size && before.ground === doc.ground && before.repeat === doc.repeat && before.tileInches === doc.tileInches && before.cells.every((c, i) => c === doc.cells[i]);
    if (same) return;
    history.push(before);
    effects.push({ e: 'save' });
  }

  function change(next: TileDoc) {
    const before = doc;
    doc = next;
    record(before);
  }

  // ================================================================ speech

  function micLive() {
    return levelAt !== null && t - levelAt < MIC_GONE_MS;
  }

  function onSpeech({ utterance: id, texts, final }: Transcript) {
    if (settings.voice === 'off') return;
    if (id !== utterance) {
      utterance = id;
      finished = false;
      acted = [];
      actedWords = 0;
      const { onset, lastLoud } = voice.state;
      spokenFrom = onset !== null && lastLoud !== null && t - lastLoud < 2000 ? onset : t - ASSUMED_SPEECH_MS;
    }
    pending = null;
    if (finished) return;
    finished = final;
    const said = texts.map(normalise).filter(Boolean);
    if (said.length === 0) return;
    if (final) understand(said, (guesses) => matcher.match(guesses, mode()));
    else {
      pending = { texts: said, t };
      if (mode() !== 'paused') caption = { t, heard: said[0], kind: 'hearing' };
    }
  }

  /** Acts on words that clearly form a command as soon as the person stops, without waiting for the recogniser to finish. */
  function actOnSettledWords() {
    if (!pending) return;
    const { lastLoud } = voice.state;
    const audible = micLive() && lastLoud !== null;
    if (t - pending.t < (audible ? SETTLED_WORDS_MS : SETTLED_WORDS_NO_MIC_MS)) return;
    if (audible && t - lastLoud < settings.tuning.endpointMs) return;
    const { texts } = pending;
    if (understand(texts, (guesses) => matcher.early(guesses, mode()))) pending = null;
  }

  /**
   * Works out what is new in an utterance and does it. Part of it may have been acted on already: after
   * "show phone", hearing "show phone case" adds nothing, and hearing "show phone teal" adds teal.
   * Returns false if it's too soon to say.
   */
  function understand(said: readonly string[], recognise: (guesses: readonly string[]) => MatchResult | null): boolean {
    let result = recognise(said);
    let fresh = said;
    if (acted.length > 0) {
      const all = result?.kind === 'commands' ? result.commands : [];
      if (acted.every((a, i) => sameCommand(a, all[i]))) {
        const more = all.slice(acted.length);
        if (more.length === 0) {
          caption = { t, heard: said[0], kind: 'command', label: labels(acted) };
          actedWords = said[0].split(' ').length;
          return true;
        }
        result = { kind: 'commands', commands: more, exact: true };
      } else {
        // It doesn't add up to a phrase as a whole, perhaps because the first part changed the screen.
        const added = said.map((text) => text.split(' ').slice(actedWords).join(' '));
        if (!added[0]) return true; // the best guess has nothing new, whatever the others say
        fresh = added.filter(Boolean);
        result = recognise(fresh);
      }
    }
    if (!result) return false;
    respond(said[0], result);
    if (result.kind === 'commands') {
      acted = [...acted, ...result.commands];
      actedWords = said[0].split(' ').length;
      spokenFrom = t; // anything they add now, they began saying after this
    }
    return true;
  }

  function respond(heard: string, result: MatchResult) {
    if (result.kind === 'commands') {
      caption = { t, heard, kind: 'command', label: labels(result.commands) };
      const from = spokenFrom;
      for (const { id, arg } of result.commands) execute({ id, arg, via: 'voice' }, from);
      cue('accept');
    } else if (paused) {
      caption = null; // they're talking to someone else
    } else if (result.kind === 'unclear') {
      caption = { t, heard, kind: 'unclear', label: result.nearest };
    } else if (result.kind === 'talk') {
      caption = { t, heard, kind: 'talk' };
    }
  }

  // ================================================================ commands

  function mode(): Mode {
    if (paused) return 'paused';
    if (confirm) return 'dialog';
    return screen;
  }

  /** `from` is when the person started asking: for speech, some time before the words were recognised. */
  function execute({ id, arg, via }: CommandEvent, from: Ms) {
    const def: CommandDef | undefined = findCommand(id, id === 'swap' ? undefined : arg);
    if (!def || !def.modes.includes(mode())) return;

    switch (id) {
      case 'colour':
        pickColour(colourByName(arg ?? '') ?? colour);
        break;
      case 'paint':
      case 'eraser':
        finishStroke(null);
        swapFrom = null;
        tool = id;
        break;
      case 'fill': {
        finishStroke(null);
        swapFrom = null;
        const where = via === 'voice' ? sampleAt(from)?.target : via === 'key' ? target : undefined;
        if (where?.kind === 'cell') {
          tool = 'paint';
          change(applyOp(doc, { op: 'flood', from: where.cell, colour }));
        } else {
          tool = 'fill';
          say(`Fill is ready. ${gestureHint()} on the area to fill`);
        }
        break;
      }
      case 'swap':
        startSwap(arg);
        break;
      case 'undo':
      case 'redo': {
        finishStroke(null);
        const next = id === 'undo' ? history.undo(doc) : history.redo(doc);
        if (next) {
          doc = next;
          effects.push({ e: 'save' });
        } else say(id === 'undo' ? 'Nothing to undo' : 'Nothing to redo');
        break;
      }
      case 'clear':
        finishStroke(null);
        if (coloursUsed(doc).length === 1 && doc.cells[0] === doc.ground) say('The tile is already clear');
        else {
          confirm = 'clear';
          interrupt();
          effects.push({ e: 'announce', text: 'Clear the whole tile?' });
        }
        break;
      case 'yes':
        confirm = null;
        interrupt();
        change(applyOp(doc, { op: 'clear' }));
        say('Cleared. Undo brings it back');
        break;
      case 'no':
        confirm = null;
        interrupt();
        break;

      case 'mirror':
        finishStroke(null);
        doc = withSymmetry(doc, arg === 'next' ? nextSymmetry(doc.symmetry) : (arg as Symmetry));
        effects.push({ e: 'save' });
        break;
      case 'grid': {
        finishStroke(null);
        change(applyOp(doc, { op: 'resize', size: arg === 'next' ? nextSize(doc.size) : (Number(arg) as GridSize) }));
        if (settings.pointer === 'head' && tileRect && map.degreesPerCell(doc.size) < SMALL_CELL_DEG) {
          say('These cells are small for your range of movement');
        }
        break;
      }
      case 'repeat':
        finishStroke(null);
        if (arg === 'next' && preview !== 'fabric') show('fabric');
        else {
          change(withRepeat(doc, arg === 'next' ? nextRepeat(doc.repeat) : (arg as RepeatType)));
          if (preview === 'tile') show('fabric');
        }
        break;
      case 'preview':
        show(arg as PreviewMode);
        break;
      case 'print':
        change(withInches(doc, stepInches(doc.tileInches, arg === 'bigger' ? 1 : -1)));
        say(`One tile prints ${doc.tileInches} inches wide`);
        break;

      case 'pen':
        if (arg === 'down') {
          penDown = true;
          if (target.kind === 'cell' && !stroke) beginStroke('voice', target.cell);
        } else {
          penDown = false;
          // Saying "pen up" takes a moment, and the head keeps moving. Stop where they began to say it.
          if (stroke?.source === 'voice') finishStroke(via === 'voice' ? from : null);
        }
        break;

      case 'gallery':
      case 'settings':
        goTo(id);
        break;
      case 'back':
        if (screen === 'editor') {
          cancelSwap();
          if (tool === 'fill') tool = 'paint';
        } else leave();
        break;
      case 'open':
        effects.push({ e: 'open', index: Number(arg) });
        break;
      case 'page':
        effects.push({ e: 'page', step: arg === 'next' ? 1 : -1 });
        break;
      case 'new':
        effects.push({ e: 'new' });
        break;
      case 'save':
        effects.push({ e: 'save' });
        say('Saved');
        break;
      case 'export':
        finishStroke(null);
        effects.push({ e: 'export' });
        break;

      case 'recentre':
        if (settings.pointer === 'head') {
          settler = createSettler(t, { minWait: 350, stillFor: 450, spread: 1.2, timeout: 5000 });
          effects.push({ e: 'announce', text: 'Look at the dot and hold still' });
        }
        break;
      case 'calibrate':
        startCalibration();
        break;
      case 'set':
        changeOption(arg ?? '');
        break;
      case 'pause':
        finishStroke(null);
        penDown = false;
        paused = true;
        pending = null;
        interrupt();
        effects.push({ e: 'announce', text: 'Paused' });
        break;
      case 'resume':
        paused = false;
        interrupt();
        effects.push({ e: 'announce', text: 'Resumed' });
        break;
    }
  }

  function pickColour(next: ColourId) {
    if (swapFrom !== null) {
      const from = swapFrom;
      swapFrom = null;
      tool = 'paint';
      if (next !== from) swapColours(from, next);
      colour = next;
      return;
    }
    if (tool === 'eraser') tool = 'paint';
    // Changing colour partway through a voice-pen line starts a new line in the new colour.
    if (stroke?.source === 'voice' && next !== colour) finishStroke(null);
    colour = next;
    if (penDown && !stroke && target.kind === 'cell' && mode() === 'editor') beginStroke('voice', target.cell);
  }

  function startSwap(arg: string | undefined) {
    finishStroke(null);
    const pair = parseSwapArg(arg);
    const from = pair && colourByName(pair.from);
    const to = pair && colourByName(pair.to);
    if (from != null && to != null) {
      swapFrom = null;
      tool = 'paint';
      swapColours(from, to);
      if (colour === from) colour = to;
    } else if (swapFrom !== null) cancelSwap();
    else if (!coloursUsed(doc).includes(colour)) say(`There's no ${PALETTE[colour].name} on the tile to swap`);
    else {
      swapFrom = colour;
      tool = 'swap';
      say(`Swap ${PALETTE[colour].name} for which colour?`);
    }
  }

  function swapColours(from: ColourId, to: ColourId) {
    if (!coloursUsed(doc).includes(from)) say(`There's no ${PALETTE[from].name} on the tile to swap`);
    else change(applyOp(doc, { op: 'swap', from, to }));
  }

  function cancelSwap() {
    if (swapFrom === null) return;
    swapFrom = null;
    tool = 'paint';
    say('Swap cancelled');
  }

  function show(next: PreviewMode) {
    if (preview === next) return;
    preview = next;
    previewSince = t;
  }

  function goTo(next: Screen) {
    if (screen === next) return;
    finishStroke(null);
    penDown = false;
    screen = next;
    interrupt();
  }

  function leave() {
    const next = screen === 'calibration' ? returnTo : 'editor';
    calibrator = null;
    goTo(next);
  }

  /** The screen is about to change under the pointer, so whatever was in progress no longer makes sense. */
  function interrupt() {
    landing = true;
    gate.cancel(t).forEach(onGate);
    dwell.reset();
    dwelling = null;
    retarget();
  }

  function say(text: string) {
    notice = { t, text };
    effects.push({ e: 'announce', text });
  }

  function cue(which: Cue) {
    effects.push({ e: 'cue', cue: which });
  }

  function gestureHint() {
    if (settings.pointer === 'system') return 'Click';
    return settings.paintWith === 'eyebrows' ? 'Raise your eyebrows' : settings.paintWith === 'mouth' ? 'Open your mouth' : 'Say pen down';
  }

  // ================================================================ settings

  function changeOption(option: string) {
    const step = option === 'dwell-faster' ? -DWELL_STEP_MS : DWELL_STEP_MS;
    const patches: Record<string, SettingsPatch> = {
      'paint-mouth': { paintWith: 'mouth' },
      'paint-eyebrows': { paintWith: 'eyebrows' },
      'paint-voice': { paintWith: 'voice' },
      'pointer-head': { pointer: 'head' },
      'pointer-system': { pointer: 'system' },
      'dwell-faster': { dwellMs: Math.max(DWELL_MIN_MS, settings.dwellMs + step) },
      'dwell-slower': { dwellMs: Math.min(DWELL_MAX_MS, settings.dwellMs + step) },
      'voice-device': { voice: 'device' },
      'voice-cloud': { voice: 'cloud' },
      'voice-off': { voice: 'off' },
      'sounds-on': { sounds: true },
      'sounds-off': { sounds: false },
      'camera-on': { camera: true },
      'camera-off': { camera: false },
    };
    if (patches[option]) changeSettings(patches[option]);
  }

  function changeSettings(patch: SettingsPatch) {
    const before = settings;
    settings = patchSettings(settings, patch);
    if (settings.pointer !== before.pointer) {
      // Angles and pixels don't mix, so start the pointer afresh.
      finishStroke(null);
      held = null;
      trail = [];
      recent = [];
      offset = { a: 0, b: 0 };
      fadeSince = null;
      filterA.reset();
      filterB.reset();
      current = settings.pointer === 'system' ? { a: point.x, b: point.y } : { a: 0, b: 0 };
      status = 'none';
      settler = null;
      target = REST;
    }
    if (settings.paintWith !== before.paintWith) gate.cancel(t).forEach(onGate);
    rebuildMap();
    effects.push({ e: 'settings', settings });
  }

  // ================================================================ calibration

  function startCalibration() {
    returnTo = screen === 'calibration' ? 'editor' : screen;
    settler = null;
    const centre = tileRect
      ? { x: (tileRect.x + tileRect.w / 2) / layout.width, y: (tileRect.y + tileRect.h / 2) / layout.height }
      : { x: 0.5, y: 0.5 };
    calibrator = createCalibrator(t, { paintWith: settings.paintWith, mic: micLive() && settings.voice !== 'off', centre, previous: calibration });
    calibrating = null;
    goTo('calibration');
  }

  function stepCalibration(next: FaceSignals) {
    if (!calibrator) return;
    calibrator.face(t, next, voice.state);
    const progress = calibrator.progress();
    if (progress.prompt !== calibrating?.prompt) effects.push({ e: 'announce', text: progress.prompt, speak: true });
    calibrating = progress;
    const result = calibrator.result();
    if (!result) return;
    calibrator = null;
    calibration = result;
    calibrated = true;
    recalibrated();
    goTo('editor');
    const tooSmall = tileRect && map.degreesPerCell(doc.size) < SMALL_CELL_DEG;
    say(tooSmall ? 'All set. A smaller grid will be easier to point at' : 'All set');
  }

  function stepRecentre(next: FaceSignals) {
    const neutral = settler?.push(t, next.head);
    if (!neutral) return;
    settler = null;
    calibration = { ...calibration, neutral };
    recalibrated();
    say('Centred');
  }

  function recalibrated() {
    rebuildMap();
    filterA.reset();
    filterB.reset();
    offset = { a: 0, b: 0 };
    fadeSince = null;
    effects.push({ e: 'calibrated', calibration });
  }

  // ================================================================ dwell

  function stepDwell() {
    const on = target.kind === 'control' && !stroke && !held && status === 'ok' ? target : null;
    const def = on ? findCommand(on.id, on.arg) : undefined;
    const ms = paused ? RESUME_DWELL_MS : settings.dwellMs;
    const result = dwell.update(t, on && def ? { key: on.key, repeats: def.repeats } : null, ms);
    dwelling = result ? { key: result.key, progress: result.progress } : null;
    if (result?.fired && on) {
      cue('dwell');
      execute({ id: on.id, arg: on.arg, via: 'dwell' }, t);
    }
  }

  // ================================================================ what the app sees

  function activity(): Activity {
    if (paused) return 'paused';
    if (stroke) return 'painting';
    if (settings.pointer === 'head') {
      if (status === 'lost' || status === 'none') return 'lost';
      if (status === 'away') return 'away';
    }
    return voice.state.active && micLive() ? 'talking' : 'ready';
  }

  function snapshot(): UiState {
    if (namedRev !== doc.rev && !stroke) {
      name = designName(doc);
      namedRev = doc.rev;
    }
    return {
      screen,
      preview,
      previewSince,
      tool,
      colour,
      swapFrom,
      penDown,
      paused,
      confirm,
      activity: activity(),
      caption,
      notice,
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      size: doc.size,
      symmetry: doc.symmetry,
      repeat: doc.repeat,
      tileInches: doc.tileInches,
      name,
      settings,
      calibration: calibrator ? calibrating : null,
      calibrated,
      recentring: settler?.progress ?? null,
    };
  }

  function refresh() {
    const next = snapshot();
    const keys = Object.keys(next) as (keyof UiState)[];
    if (keys.some((k) => !Object.is(next[k], ui[k]))) ui = next;
  }

  function paintState(): PaintState {
    if (stroke) return { phase: 'painting', since: stroke.touched[0]?.t ?? t };
    if (gate.phase === 'arming' || gate.phase === 'opening') {
      return { phase: 'arming', since: gate.since, ghost: held?.target.kind === 'cell' ? [held.target.cell] : [] };
    }
    if (gate.phase === 'blocked' && gate.blockedBy) return { phase: 'blocked', reason: gate.blockedBy };
    return { phase: 'closed' };
  }

  function view(): EngineView {
    return {
      t,
      pointer: { x: point.x, y: point.y, target, status: held ? 'held' : status },
      rawPointer: rawPoint,
      paint: paintState(),
      dwell: dwelling,
      voice: voice.state,
      gestureLevel,
      doc,
      ui,
    };
  }

  return { handle, view };
}
