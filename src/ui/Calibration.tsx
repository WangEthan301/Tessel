import type { CSSProperties } from 'react';
import type { CalibrationProgress, CalibrationStep, PaintWith } from '../core/types';
import { Control } from './Control';
import { Dot } from './Dot';
import { Icon } from './Icon';
import { useShell, useUi } from './context';
import { ICONS } from './icons';
import { statusOf, voiceHint } from './words';

const STEPS: readonly CalibrationStep[] = ['centre', 'corners', 'gesture', 'speech'];

export function Calibration() {
  const calibration = useUi((ui) => ui.calibration);
  const paintWith = useUi((ui) => ui.settings.paintWith);
  const trouble = useTrouble();
  return (
    <div className="calibration">
      {calibration && <Steps {...calibration} />}
      {/* Nothing moves on while the camera can't see them, so that has to be said first. */}
      <h1 data-stuck={trouble ? '' : undefined}>{trouble ?? calibration?.prompt ?? 'Getting ready'}</h1>
      {calibration && !trouble && (
        <>
          {calibration.step === 'gesture' && <Demonstration paintWith={paintWith} />}
          {calibration.words && <Words words={calibration.words} />}
          {calibration.dot && (
            <div className="spot" style={{ left: `${calibration.dot.x * 100}%`, top: `${calibration.dot.y * 100}%` }}>
              <Dot progress={calibration.progress} />
            </div>
          )}
        </>
      )}
      <div className="ways-out">
        <Control of="home" icon={ICONS.home} />
        <Control of="back" icon={ICONS.back} />
      </div>
    </div>
  );
}

function useTrouble(): string | null {
  const source = useShell((shell) => shell.source);
  const camera = useShell((shell) => shell.camera);
  const fit = useShell((shell) => shell.fit);
  const replaying = useShell((shell) => shell.replaying);
  if (replaying) return null;
  const { text, stuck } = statusOf('ready', { source, camera });
  if (stuck) return text;
  return fit === 'none' ? 'Can\'t see your face' : null;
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

/** Ticked off as they're heard, which is also how someone finds out that their voice works here. */
function Words({ words }: { words: NonNullable<CalibrationProgress['words']> }) {
  const voice = useShell((shell) => shell.voice);
  const hint = voiceHint(voice);
  return (
    <div className="words-to-say">
      <ul>
        {words.map(({ word, heard }) => (
          <li key={word} data-heard={heard || undefined}>
            {word}
            {heard && <Icon drawing={ICONS.done} />}
          </li>
        ))}
      </ul>
      {hint && <p>{hint}</p>}
    </div>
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
