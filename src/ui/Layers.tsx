import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Control } from './Control';
import { Dot } from './Dot';
import { LastMessage } from './StatusLine';
import { useShell, useTessel, useUi } from './context';
import { ICONS } from './icons';

/** Things that lie over whichever screen is showing. */

function Dialog({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    // The dialog itself takes focus, not a button, because Enter and Escape already answer it.
    dialog.current!.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  return (
    <div ref={dialog} className={`over ${className}`} data-modal="" role="alertdialog" aria-modal="true" aria-label={label} tabIndex={-1}>
      {children}
    </div>
  );
}

export function Confirm() {
  const open = useUi((ui) => ui.confirm !== null && !ui.paused);
  if (!open) return null;
  return (
    <Dialog label="Clear the whole tile?" className="confirm">
      <div className="question">
        <h2>Clear the whole tile?</h2>
        <div className="reply">
          <LastMessage />
        </div>
      </div>
      {/* The harmless answer is the one nearer to where the pointer rests. */}
      <Control of="no" />
      <Control of="yes" />
    </Dialog>
  );
}

export function Paused() {
  if (!useUi((ui) => ui.paused)) return null;
  return (
    <Dialog label="Paused" className="paused">
      <h2>Paused</h2>
      <Control of="resume" icon={ICONS.play} detail={'Say \u201cResume\u201d, or hold the pointer here'} />
    </Dialog>
  );
}

export function Recentring() {
  const progress = useUi((ui) => (ui.paused ? null : ui.recentring));
  if (progress === null) return null;
  return (
    <div className="over recentring">
      <div className="spot">
        <Dot progress={progress} />
        <p>Look at the dot and hold still</p>
      </div>
    </div>
  );
}

/** That a recording is being made, and what the person is being asked to do. */
export function Coach() {
  const recording = useShell((shell) => shell.recording);
  const prompt = useShell((shell) => shell.prompt);
  if (!recording && !prompt) return null;
  return (
    <div className="coach">
      {recording && <strong>Recording</strong>}
      {prompt && <p>{prompt.text}</p>}
    </div>
  );
}

export function ReplayMarker({ floating = false }: { floating?: boolean }) {
  return (
    <div className="replay" data-floating={floating || undefined}>
      <strong>REPLAY</strong>
      <span>Press Escape to stop</span>
    </div>
  );
}

/** No size of its own, so the painter can put it exactly on the point. The ring is drawn around it. */
export function Pointer() {
  const { painter } = useTessel();
  const pointer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => painter.attachCursor(pointer.current!), [painter]);
  return <div ref={pointer} className="pointer" data-state="hidden" aria-hidden="true" />;
}
