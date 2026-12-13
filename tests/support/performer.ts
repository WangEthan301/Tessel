import { createPointerMap } from '../../src/core/head/mapper';
import { poseAt } from '../../src/core/head/rotationFit';
import { DEFAULT_CALIBRATION, DEFAULT_TUNING } from '../../src/core/settings';
import type { Calibration, Cell, CommandId, EngineInput, GridSize, Layout, Ms, Point, TileDoc, Via } from '../../src/core/types';
import { EDITOR, centreOf } from './layout';

/** A small, fast, seeded random generator, so every test run sees the same "person". */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PerformerOptions {
  layout?: Layout;
  size?: GridSize;
  calibration?: Calibration;
  seed?: number;
  /** Frame-to-frame wobble in the measured head angle, in degrees (standard deviation). */
  angleNoise?: number;
  /** How far the head tips back when the mouth is comfortably open, in degrees. Real people do this. */
  tilt?: number;
  /**
   * How far the head seems to tip back, in degrees, as the mouth opens, without moving at all. Most of it comes
   * as the lips part. Measured with the real face model: about 4 for someone whose range is 10 each way.
   */
  flinch?: number;
  /** Some conditions shake the head at a steady rhythm. */
  tremor?: { hz: number; degrees: number };
  fps?: number;
  /** Real movement to the engine hearing about it. */
  cameraDelay?: Ms;
  micDelay?: Ms;
  /** Word spoken to the recogniser reporting it, and the end of the sentence to its final version. */
  recogniserDelay?: Ms;
  finalDelay?: Ms;
  mic?: boolean;
  roomDb?: number;
  voiceDb?: number;
  /** Widest the jaw opens while speaking, where 1 is the comfortable painting opening. */
  speechJaw?: number;
  /** Also report the other head sources, with the faults they have in life. */
  compare?: boolean;
}

interface Move {
  from: Ms;
  to: Ms;
  yaw: number;
  pitch: number;
}
interface Bump {
  from: Ms;
  rise: Ms;
  hold: Ms;
  fall: Ms;
  level: number;
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x));

/**
 * A simulated person in front of the camera and microphone. Tell it what to do, in order, and `inputs()`
 * gives what the engine would have received: noisy, late, and with the mouth, head and voice tangled up
 * together the way they really are.
 */
export class Performer {
  now: Ms = 1000; // a moment of stillness first, as there would be
  private readonly o: Required<Omit<PerformerOptions, 'tremor'>> & Pick<PerformerOptions, 'tremor'>;
  private readonly random: () => number;
  private moves: Move[] = [];
  private jaw: Bump[] = [];
  private brow: Bump[] = [];
  private voices: { from: Ms; to: Ms; db: number }[] = [];
  private hidden: { from: Ms; to: Ms }[] = [];
  private leans: { from: Ms; to: Ms; cm: number }[] = [];
  private others: EngineInput[] = [];
  private utterance = 0;
  private size: GridSize;
  private layout: Layout;

  constructor(options: PerformerOptions = {}) {
    this.o = {
      layout: EDITOR, size: 16, calibration: DEFAULT_CALIBRATION, seed: 1, angleNoise: 0.25, tilt: 3, flinch: 0, fps: 30, cameraDelay: 80, micDelay: 20, compare: false,
      recogniserDelay: 240, finalDelay: 650, mic: true, roomDb: -62, voiceDb: -28, speechJaw: 0.6, ...options,
    };
    this.random = mulberry32(this.o.seed);
    this.size = this.o.size;
    this.layout = this.o.layout;
    this.others.push({ k: 'layout', t: 0, layout: this.layout });
  }

  /** The app put a different screen up. */
  shows(layout: Layout): this {
    this.layout = layout;
    this.others.push({ k: 'layout', t: this.now, layout });
    return this;
  }

  useGrid(size: GridSize): this {
    this.size = size;
    return this;
  }

  wait(ms: Ms): this {
    this.now += ms;
    return this;
  }

  /** Turns the head to point at a cell, a control (by its key) or a place on screen. */
  pointAt(target: Cell | string | Point, ms?: Ms): this {
    const { yaw, pitch } = this.anglesTo(this.place(target));
    const before = this.moves[this.moves.length - 1] ?? { yaw: 0, pitch: 0 };
    const distance = Math.hypot(yaw - before.yaw, pitch - before.pitch);
    const takes = ms ?? 250 + 35 * distance;
    this.moves.push({ from: this.now, to: this.now + takes, yaw, pitch });
    this.now += takes;
    return this;
  }

  /** Opens the mouth, holds it, and closes it again. */
  openMouth(hold: Ms, { rise = 200, fall = 180, level = 1 } = {}): this {
    this.jaw.push({ from: this.now, rise, hold, fall, level });
    this.now += rise + hold + fall;
    return this;
  }

  raiseEyebrows(hold: Ms, { rise = 160, fall = 180, level = 1 } = {}): this {
    this.brow.push({ from: this.now, rise, hold, fall, level });
    this.now += rise + hold + fall;
    return this;
  }

  /** Points at the first cell, opens the mouth, visits the rest in order, and closes it. */
  paintThrough(cells: readonly Cell[], perCell: Ms = 350): this {
    this.pointAt(cells[0]).wait(350);
    const from = this.now;
    this.wait(650); // open, and let painting begin
    for (const cell of cells.slice(1)) this.pointAt(cell, perCell * 0.6).wait(perCell * 0.4);
    this.wait(250);
    this.jaw.push({ from, rise: 200, hold: this.now - from - 200, fall: 180, level: 1 });
    return this.wait(400);
  }

  /**
   * Says something. The jaw opens a little before each syllable sounds, by up to `lead` ms, and the
   * recogniser's guesses arrive late. `breath` opens the mouth silently that long before speaking.
   * `heard` is what the recogniser makes of it, if not the words themselves. A comma is a pause of `commas`
   * ms that the recogniser doesn't take for the end.
   */
  say(text: string, { lead = 110, breath = 0, heard = text, loud = this.o.voiceDb, jaw = this.o.speechJaw, pace = 1, commas = 0 } = {}): this {
    const id = ++this.utterance;
    const words = text.split(/\s+/).filter(Boolean);
    const guesses = heard.replaceAll(',', '').split(/\s+/).filter(Boolean);
    if (breath) {
      this.jaw.push({ from: this.now, rise: 130, hold: breath, fall: 60, level: 0.35 + 0.35 * this.random() });
      this.now += breath + 60;
    }
    this.now += lead;
    words.forEach((word, w) => {
      const syllables = Math.max(1, (word.toLowerCase().match(/[aeiouy]+/g) ?? []).length);
      for (let s = 0; s < syllables; s++) {
        const lasts = (130 + 110 * this.random()) / pace;
        const ahead = lead * (w === 0 && s === 0 ? 1 : 0.4) * (0.6 + 0.4 * this.random());
        const level = jaw * (0.25 + 0.75 * this.random());
        this.jaw.push({ from: this.now - ahead, rise: lasts * 0.35 + ahead * 0.5, hold: lasts * 0.25, fall: lasts * 0.4, level });
        // Consonants break the sound up for a moment.
        this.voices.push({ from: this.now, to: this.now + lasts * 0.85, db: loud + 5 * (this.random() - 0.5) });
        this.now += lasts;
      }
      const soFar = guesses.slice(0, Math.ceil(((w + 1) * guesses.length) / words.length)).join(' ');
      this.others.push({ k: 'speech', t: this.now + this.o.recogniserDelay, transcript: { utterance: id, texts: [soFar], final: false } });
      this.now += (40 + 50 * this.random()) / pace + (word.endsWith(',') ? commas : 0);
    });
    this.others.push({ k: 'speech', t: this.now + this.o.finalDelay, transcript: { utterance: id, texts: [guesses.join(' ')], final: true } });
    return this;
  }

  /** Somebody else in the room talks, or the television does. Sound, but no jaw. */
  background(ms: Ms, db = this.o.voiceDb - 4): this {
    for (let from = this.now; from < this.now + ms; from += 230) this.voices.push({ from, to: from + 190, db: db + 4 * (this.random() - 0.5) });
    return this;
  }

  /** The camera loses the face for a while. */
  lose(ms: Ms): this {
    this.hidden.push({ from: this.now, to: this.now + ms });
    this.now += ms;
    return this;
  }

  /** Sways to one side and back, still pointing at the same place. */
  lean(ms: Ms, cm: number): this {
    this.leans.push({ from: this.now, to: this.now + ms, cm });
    this.now += ms;
    return this;
  }

  does(id: CommandId, arg?: string, via: Via = 'key'): this {
    this.others.push({ k: 'command', t: this.now, command: { id, arg, via } });
    return this;
  }

  loads(doc: TileDoc): this {
    this.others.push({ k: 'load', t: this.now, doc });
    return this;
  }

  mark(note: string): this {
    this.others.push({ k: 'mark', t: this.now, note });
    return this;
  }

  /** Everything the engine would have received, in order of arrival, up to a second after the last action. */
  inputs(): EngineInput[] {
    const { calibration, fps, cameraDelay, micDelay, mic, tilt, flinch, tremor, angleNoise, roomDb } = this.o;
    const out: EngineInput[] = [...this.others];
    const lipNoise = mulberry32(this.o.seed + 1000);
    const end = Math.max(this.now, ...this.others.map((i) => i.t)) + 1000;

    for (let at = 0; at < end; at += 1000 / fps) {
      const captured = at + 3 * (this.random() - 0.5);
      const open = this.level(this.jaw, captured);
      const raised = this.level(this.brow, captured);
      const { yaw, pitch } = this.head(captured);
      const shake = tremor ? tremor.degrees * Math.sin((2 * Math.PI * tremor.hz * captured) / 1000) : 0;
      const sway = this.leans.reduce((sum, l) => sum + (captured > l.from && captured < l.to ? l.cm * Math.sin((Math.PI * (captured - l.from)) / (l.to - l.from)) : 0), 0);
      const tracked = !this.hidden.some((h) => captured >= h.from && captured < h.to);
      out.push({
        k: 'face',
        t: captured + cameraDelay,
        face: {
          tracked,
          head: poseAt(calibration.neutral, yaw + angleNoise * this.normal() + shake, pitch + tilt * open + flinch * (1 - Math.exp(-open / 0.15)) + angleNoise * this.normal() + shake * 0.6),
          jawOpen: calibration.jaw.rest + open * (calibration.jaw.open - calibration.jaw.rest) + 0.006 * this.normal(),
          browUp: calibration.brow.rest + raised * (calibration.brow.raised - calibration.brow.rest) + 0.01 * this.normal(),
          lips: 0.002 + 0.13 * open + 0.004 * (lipNoise() - 0.5),
          capturedAt: captured,
          // The matrix follows the jawline as well as the head. The nose follows the whole body.
          ...(this.o.compare && {
            compare: {
              matrix: poseAt(calibration.neutral, yaw + 0.38 * this.normal(), pitch + (tilt + 5.8) * open + 0.39 * this.normal()),
              nose: [0.5 - 0.0021 * yaw - 0.0125 * sway + 0.0003 * this.normal(), 0.5 - 0.0038 * (pitch + tilt * open) + 0.0005 * this.normal()] as const,
            },
          }),
        },
      });
    }
    if (mic) {
      for (let at = 0; at < end; at += 20) {
        const sounding = this.voices.filter((v) => at >= v.from && at < v.to).map((v) => v.db);
        out.push({ k: 'level', t: at + micDelay, db: Math.max(roomDb + 1.5 * this.normal(), ...sounding.map((db) => db + 1.5 * this.normal())) });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // ----------------------------------------------------------------

  private place(target: Cell | string | Point): Point {
    if (typeof target === 'object') return target;
    if (typeof target === 'string') {
      const control = this.layout.controls.find((c) => c.key === target);
      if (!control) throw new Error(`Nothing on screen called ${target}`);
      return centreOf(control.rect);
    }
    const tile = this.layout.tile ?? EDITOR.tile!;
    const cell = tile.w / this.size;
    return { x: tile.x + ((target % this.size) + 0.5) * cell, y: tile.y + (Math.floor(target / this.size) + 0.5) * cell };
  }

  private anglesTo(point: Point) {
    const tile = this.layout.tile ?? EDITOR.tile;
    return createPointerMap({ width: this.layout.width, height: this.layout.height, tile }, this.o.calibration.range, DEFAULT_TUNING).toAngles(point);
  }

  private head(at: Ms) {
    let yaw = 0;
    let pitch = 0;
    for (const m of this.moves) {
      if (at <= m.from) break;
      const k = ease((at - m.from) / (m.to - m.from));
      yaw += (m.yaw - yaw) * k;
      pitch += (m.pitch - pitch) * k;
    }
    return { yaw, pitch };
  }

  /** The widest of any overlapping openings. */
  private level(bumps: readonly Bump[], at: Ms) {
    let widest = 0;
    for (const { from, rise, hold, fall, level } of bumps) {
      const since = at - from;
      if (since <= 0 || since >= rise + hold + fall) continue;
      const k = since < rise ? ease(since / rise) : since < rise + hold ? 1 : 1 - ease((since - rise - hold) / fall);
      widest = Math.max(widest, level * k);
    }
    return widest;
  }

  private normal() {
    return Math.sqrt(-2 * Math.log(this.random() + 1e-12)) * Math.cos(2 * Math.PI * this.random());
  }
}
