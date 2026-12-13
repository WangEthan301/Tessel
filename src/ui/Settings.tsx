import { DWELL_MAX_MS, DWELL_MIN_MS } from '../core/settings';
import type { Settings as Choices } from '../core/types';
import { Control } from './Control';
import { StatusLine } from './StatusLine';
import { useUi } from './context';
import { ICONS } from './icons';
import { seconds } from './words';

interface Option {
  of: string;
  detail: string;
  chosen?: (settings: Choices) => boolean;
  idle?: (settings: Choices) => boolean;
}

interface Row {
  title: string;
  about: string | ((settings: Choices) => string);
  options: readonly Option[];
}

const ROWS: readonly Row[] = [
  {
    title: 'How you paint',
    about: 'Pick whichever is most comfortable to do again and again.',
    options: [
      { of: 'set:paint-mouth', detail: 'Open your mouth to paint.', chosen: (s) => s.paintWith === 'mouth' },
      { of: 'set:paint-eyebrows', detail: 'Raise your eyebrows to paint.', chosen: (s) => s.paintWith === 'eyebrows' },
      { of: 'set:paint-voice', detail: 'Say “pen down”, then “pen up”.', chosen: (s) => s.paintWith === 'voice' },
    ],
  },
  {
    title: 'What moves the pointer',
    about: 'Calibrate again if you have moved, or if pointing feels like hard work.',
    options: [
      { of: 'set:pointer-head', detail: 'The camera follows your head.', chosen: (s) => s.pointer === 'head' },
      { of: 'set:pointer-system', detail: 'A mouse, or other pointing aid.', chosen: (s) => s.pointer === 'system' },
      { of: 'calibrate', detail: 'Fit Tessel to your head and mouth.' },
    ],
  },
  {
    title: 'Pressing by holding still',
    about: ({ dwellMs }) => `Hold the pointer on a button for ${seconds(dwellMs)} to press it.`,
    options: [
      { of: 'set:dwell-faster', detail: 'Less waiting.', idle: (s) => s.dwellMs <= DWELL_MIN_MS },
      { of: 'set:dwell-slower', detail: 'Fewer presses by accident.', idle: (s) => s.dwellMs >= DWELL_MAX_MS },
    ],
  },
  {
    title: 'Who listens to your voice',
    about: 'Everything you can say is also a button, so voice can be off.',
    options: [
      { of: 'set:voice-device', detail: 'What you say stays on this computer.', chosen: (s) => s.voice === 'device' },
      {
        of: 'set:voice-cloud',
        detail: 'Google\'s servers do the listening. Choose this only if the one on this computer doesn\'t understand you.',
        chosen: (s) => s.voice === 'cloud',
      },
      { of: 'set:voice-off', detail: 'Use buttons for everything.', chosen: (s) => s.voice === 'off' },
    ],
  },
  {
    title: 'Sounds',
    about: 'So you can tell what happened without looking away.',
    options: [
      { of: 'set:sounds-on', detail: 'A soft sound when you paint or press.', chosen: (s) => s.sounds },
      { of: 'set:sounds-off', detail: 'Silent.', chosen: (s) => !s.sounds },
    ],
  },
  {
    title: 'Your camera picture',
    about: 'It never leaves this computer, shown or not.',
    options: [
      { of: 'set:camera-on', detail: 'See yourself in the corner.', chosen: (s) => s.camera },
      { of: 'set:camera-off', detail: 'Tracking carries on without it.', chosen: (s) => !s.camera },
    ],
  },
];

export function Settings() {
  const settings = useUi((ui) => ui.settings);
  return (
    <div className="settings">
      <header className="header">
        <Control of="home" icon={ICONS.home} />
        <Control of="back" icon={ICONS.back} />
        <StatusLine />
      </header>
      {ROWS.map(({ title, about, options }) => (
        <section key={title} className="setting">
          <div className="about">
            <h2>{title}</h2>
            <p>{typeof about === 'string' ? about : about(settings)}</p>
          </div>
          {options.map(({ of, detail, chosen, idle }) => (
            <Control key={of} of={of} detail={detail} chosen={chosen?.(settings)} idle={idle?.(settings)} />
          ))}
        </section>
      ))}
    </div>
  );
}
