import { memo } from 'react';
import { PALETTE } from '../core/palette';
import { Icon } from './Icon';
import { ReplayMarker } from './Layers';
import { useShell, useUi } from './context';
import { ICONS } from './icons';
import { handText, messageOf, statusOf, voiceText } from './words';

/** What Tessel can see and hear, then the last thing it heard and what it did about it. */
export function StatusLine() {
  const replaying = useShell((shell) => shell.replaying);
  return (
    <div className="status">
      <State />
      <LastMessage />
      {replaying && <ReplayMarker />}
    </div>
  );
}

function State() {
  const activity = useUi((ui) => ui.activity);
  const source = useShell((shell) => shell.source);
  const camera = useShell((shell) => shell.camera);
  const { glyph, text, stuck } = statusOf(activity, { source, camera });
  return (
    <p className="state" data-stuck={stuck || undefined}>
      <Icon drawing={ICONS[glyph]} />
      <span>{text}</span>
    </p>
  );
}

function LastMessage() {
  const caption = useUi((ui) => ui.caption);
  const notice = useUi((ui) => ui.notice);
  const message = messageOf(caption, notice);
  if (!message) return null;
  const { heard, outcome, done } = message;
  return (
    <div className="message">
      {heard && <p className={outcome ? 'heard' : 'heard hearing'}>{`“${heard}”`}</p>}
      {outcome && (
        <p className="outcome">
          {done && <Icon drawing={ICONS.done} />}
          {outcome}
        </p>
      )}
    </div>
  );
}

/** Quiet reminders: where speech goes, and what is in hand. */
export const Hand = memo(function Hand() {
  const voice = useShell(voiceText);
  const replaying = useShell((shell) => shell.replaying);
  const tool = useUi((ui) => ui.tool);
  const colour = useUi((ui) => ui.colour);
  const swapFrom = useUi((ui) => ui.swapFrom);
  // A recording has its own voice and hand, and the marker needs the room.
  if (replaying) return null;
  return (
    <div className="hand">
      <p>{voice}</p>
      <p className="holding">
        {tool !== 'eraser' && <span className="chip" style={{ background: PALETTE[swapFrom ?? colour].hex }} />}
        {handText(tool, colour, swapFrom)}
      </p>
    </div>
  );
});
