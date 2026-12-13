import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { App } from '../../app/contract';
import { DEFAULT_TUNING } from '../../core/settings';
import type { Tuning } from '../../core/types';
import { useShell, useUi } from '../context';
import { drawChart, createTrace } from './chart';
import { practise, type Practice } from './practice';
import './debug.css';

/** Lowest, highest and step for each slider. */
const RANGES: Record<keyof Tuning, readonly [number, number, number]> = {
  minCutoff: [0.2, 4, 0.1],
  beta: [0, 0.5, 0.01],
  dCutoff: [0.2, 4, 0.1],
  cellHysteresis: [0, 0.5, 0.01],
  tileMargin: [0, 2, 0.05],
  controlGrow: [0, 40, 1],
  weightTile: [0.5, 3, 0.05],
  weightPreview: [0.2, 2, 0.05],
  awayFactor: [1, 3, 0.05],
  gateStart: [0.05, 0.5, 0.01],
  gateOpen: [0.2, 1, 0.01],
  gateClose: [0.1, 0.9, 0.01],
  holdMs: [60, 800, 10],
  quietMs: [0, 800, 10],
  rollbackMs: [0, 1200, 10],
  lostMs: [50, 800, 10],
  voiceOnDb: [3, 30, 1],
  voiceMinDb: [-90, -20, 1],
  voiceOnMs: [20, 200, 10],
  voiceOffMs: [60, 800, 10],
  endpointMs: [40, 800, 10],
  fuzzyMin: [0.4, 1, 0.01],
  fuzzyMargin: [0, 0.5, 0.01],
};

/** For tuning Tessel to a person, and for seeing why it did what it did. Press D. */
export function DebugPanel({ app }: { app: App }) {
  const tuning = useUi((ui) => ui.settings.tuning);
  const recording = useShell((shell) => shell.recording);
  const chart = useRef<HTMLCanvasElement>(null);
  const [numbers, setNumbers] = useState('');
  const [practice, setPractice] = useState<Practice | null>(null);

  useEffect(() => {
    const trace = createTrace();
    let frame = 0;
    const draw = () => {
      const view = app.view();
      trace.add(view);
      if (chart.current) drawChart(chart.current, trace, view);
      frame = requestAnimationFrame(draw);
    };
    draw();
    const timer = setInterval(() => {
      const { fps, inferMs, latencyP50, latencyP95, delegate } = app.stats();
      const { pointer, paint } = app.view();
      const on = pointer.target.kind === 'cell' ? `cell ${pointer.target.cell}` : pointer.target.kind === 'control' ? pointer.target.key : 'nothing';
      setNumbers(
        `${delegate ?? 'No tracker'}  ${fps.toFixed(1)} fps  ${inferMs.toFixed(0)} ms a frame\n` +
          `Camera to cursor ${latencyP50.toFixed(0)} ms, 95% under ${latencyP95.toFixed(0)} ms\n` +
          `Pointer ${pointer.status} on ${on}\nPaint ${paint.phase}${paint.phase === 'blocked' ? ` by ${paint.reason}` : ''}`,
      );
    }, 250);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [app]);

  // Leaving the panel partway through shouldn't leave a cell marked for ever.
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const openRecording = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      app.replay(JSON.parse(await file.text()));
    } catch {
      app.replay(null); // which says that it isn't a recording
    }
  };

  return (
    <div className="panel">
      <pre>{numbers}</pre>
      <canvas ref={chart} />
      <div className="actions">
        <button type="button" onClick={() => app.toggleRecording()}>{recording ? 'Stop and save' : 'Record'}</button>
        <button type="button" disabled={recording} onClick={() => app.toggleRecording(true)}>Guided recording</button>
        <label>
          Replay a file
          <input type="file" accept="application/json,.json" onChange={openRecording} />
        </label>
        <button type="button" onClick={() => {
          stop.current?.();
          stop.current = practise(app, setPractice);
        }}>Target practice</button>
        <button type="button" onClick={() => void navigator.clipboard.writeText(JSON.stringify(tuning, null, 2))}>Copy settings</button>
        <button type="button" onClick={() => app.tune({ tuning: DEFAULT_TUNING })}>Defaults</button>
      </div>
      {practice && (
        <p>{`Target practice: ${practice.hits} of ${practice.done} first time, ${practice.seconds.toFixed(1)} s on average${practice.done < practice.rounds ? '' : '. Finished'}`}</p>
      )}
      <div className="sliders">
        {(Object.keys(RANGES) as (keyof Tuning)[]).map((key) => {
          const [min, max, step] = RANGES[key];
          return (
            <label key={key} data-changed={tuning[key] !== DEFAULT_TUNING[key] || undefined}>
              <span>{key}</span>
              <input type="range" min={min} max={max} step={step} value={tuning[key]} onChange={(e) => app.tune({ tuning: { [key]: Number(e.target.value) } })} />
              <output>{tuning[key]}</output>
            </label>
          );
        })}
      </div>
    </div>
  );
}
