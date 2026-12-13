import type { CSSProperties } from 'react';
import type { CalibrationProgress, CalibrationStep, PaintWith } from '../core/types';
import { Control } from './Control';
import { Dot } from './Dot';
import { Icon } from './Icon';
import { useUi } from './context';
import { ICONS } from './icons';

const STEPS: readonly CalibrationStep[] = ['centre', 'corners', 'gesture', 'speech'];

export function Calibration() {
  const calibration = useUi((ui) => ui.calibration);
  const paintWith = useUi((ui) => ui.settings.paintWith);
  return (
    <div className="calibration">
      {calibration && (
        <>
          <Steps {...calibration} />
          <h1>{calibration.prompt}</h1>
          {calibration.step === 'gesture' && <Demonstration paintWith={paintWith} />}
          {calibration.dot && (
            <div className="spot" style={{ left: `${calibration.dot.x * 100}%`, top: `${calibration.dot.y * 100}%` }}>
              <Dot progress={calibration.progress} />
            </div>
          )}
        </>
      )}
      <Control of="back" icon={ICONS.back} />
    </div>
  );
}

function Steps({ step, index, progress }: CalibrationProgress) {
  const current = step === 'done' ? STEPS.length : STEPS.indexOf(step);
  return (
    <ol className="steps" aria-label={`Step ${Math.min(current + 1, STEPS.length)} of ${STEPS.length}`}>
      {STEPS.map((name, i) => {
        const done = i < current ? 1 : i > current ? 0 : name === 'corners' ? (index + progress) / 4 : name === 'gesture' ? (index + progress) / 2 : progress;
        return <li key={name} style={{ '--done': done } as CSSProperties} />;
      })}
    </ol>
  );
}

/** Two drawings taking turns: at rest, and doing it. */
function Demonstration({ paintWith }: { paintWith: PaintWith }) {
  const [rest, doing] = paintWith === 'eyebrows' ? [ICONS.eyebrowsDown, ICONS.eyebrowsUp] : [ICONS.ready, ICONS.painting];
  return (
    <div className="demonstration">
      <Icon drawing={rest} className="rest" />
      <Icon drawing={doing} className="doing" />
    </div>
  );
}
