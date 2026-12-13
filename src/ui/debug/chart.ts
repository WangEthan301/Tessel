import type { EngineView, PaintState } from '../../core/types';
import { GUIDE, GUIDE_STRONG, INK, INK_SOFT, SHEET } from '../../render/ink';

const SECONDS = 8;

interface Moment {
  t: number;
  level: number;
  db: number;
  floor: number;
  speaking: boolean;
  phase: PaintState['phase'];
}

export interface Trace {
  add(view: EngineView): void;
  readonly moments: readonly Moment[];
}

export function createTrace(): Trace {
  const moments: Moment[] = [];
  return {
    moments,
    add({ t, gestureLevel, voice, paint }) {
      if (moments[moments.length - 1]?.t === t) return;
      moments.push({ t, level: gestureLevel, db: voice.levelDb, floor: voice.floorDb, speaking: voice.active, phase: paint.phase });
      while (moments[0].t < t - SECONDS * 1000) moments.shift();
    },
  };
}

/**
 * The last few seconds of the mouth (dark line, against its three thresholds) and the microphone (blue,
 * against the noise floor). Bands behind them show what the paint gate was doing, and a strip along the
 * bottom shows when it thought someone was speaking.
 */
export function drawChart(canvas: HTMLCanvasElement, { moments }: Trace, view: EngineView): void {
  const scale = devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = SHEET;
  ctx.fillRect(0, 0, width, height);

  const x = (t: number) => width - ((view.t - t) / (SECONDS * 1000)) * width;
  const opening = (level: number) => height - 8 - Math.max(-0.1, Math.min(1.4, level)) * (height - 20) * 0.7;
  const loudness = (db: number) => height - 8 - ((Math.max(-90, db) + 90) / 90) * (height - 20);

  moments.forEach((m, i) => {
    const from = x(m.t);
    const to = i + 1 < moments.length ? x(moments[i + 1].t) : width;
    if (m.phase !== 'closed') {
      ctx.fillStyle = m.phase === 'painting' ? 'rgb(31 38 41 / 0.28)' : m.phase === 'arming' ? 'rgb(31 38 41 / 0.12)' : 'rgb(143 207 228 / 0.35)';
      ctx.fillRect(from, 0, to - from + 0.5, height);
    }
    if (m.speaking) {
      ctx.fillStyle = GUIDE_STRONG;
      ctx.fillRect(from, height - 5, to - from + 0.5, 5);
    }
  });

  const { gateStart, gateOpen, gateClose } = view.ui.settings.tuning;
  ctx.font = '11px system-ui';
  for (const [level, name] of [[gateOpen, 'open'], [gateClose, 'close'], [gateStart, 'start']] as const) {
    ctx.strokeStyle = INK_SOFT;
    ctx.setLineDash([3, 4]);
    line(ctx, [[0, opening(level)], [width, opening(level)]]);
    ctx.fillStyle = INK_SOFT;
    ctx.fillText(name, 4, opening(level) - 3);
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = GUIDE;
  line(ctx, moments.map((m) => [x(m.t), loudness(m.floor)]));
  ctx.strokeStyle = GUIDE_STRONG;
  line(ctx, moments.map((m) => [x(m.t), loudness(m.db)]));
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  line(ctx, moments.map((m) => [x(m.t), opening(m.level)]));
  ctx.lineWidth = 1;

  // Where the pointer is, and (hollow) where it would be without smoothing or holding.
  const map = { w: 96, h: 54 };
  ctx.strokeStyle = INK_SOFT;
  ctx.strokeRect(width - map.w - 6.5, 6.5, map.w, map.h);
  const dot = (p: { x: number; y: number }, filled: boolean) => {
    ctx.beginPath();
    ctx.arc(width - map.w - 6.5 + (p.x / innerWidth) * map.w, 6.5 + (p.y / innerHeight) * map.h, 3, 0, 7);
    if (filled) ctx.fill();
    else ctx.stroke();
  };
  dot(view.rawPointer, false);
  ctx.fillStyle = INK;
  dot(view.pointer, true);
}

function line(ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[]) {
  ctx.beginPath();
  points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.stroke();
}
