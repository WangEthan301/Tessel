import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { Calibration } from './Calibration';
import { Editor } from './Editor';
import { Gallery } from './Gallery';
import { Coach, Confirm, Paused, Pointer, Recentring, ReplayMarker } from './Layers';
import { Settings } from './Settings';
import { Webcam } from './Webcam';
import { Welcome } from './Welcome';
import { useShell, useTessel, useUi } from './context';
import { measureLayout } from './measure';

const SCREENS: Record<string, () => ReactNode> = {
  editor: Editor,
  gallery: Gallery,
  settings: Settings,
  calibration: Calibration,
};

export function Studio() {
  const welcome = useShell((shell) => shell.stage === 'welcome');
  const screen = useUi((ui) => ui.screen);
  const covered = useUi((ui) => ui.paused || ui.confirm !== null || ui.recentring !== null);
  const replaying = useShell((shell) => shell.replaying);
  const Screen = welcome ? Welcome : SCREENS[screen];
  return (
    <>
      <main className="screen" inert={covered}>
        <Screen />
      </main>
      <Webcam />
      <Confirm />
      <Paused />
      <Recentring />
      <Coach />
      {replaying && <div className="replay-frame" />}
      {replaying && (covered || screen === 'calibration') && <ReplayMarker floating />}
      <Pointer />
      <Announcement />
      <LayoutReporter />
    </>
  );
}

function Announcement() {
  const { text, n } = useShell((shell) => shell.announcement);
  return (
    <div className="unseen" aria-live="polite">
      <p key={n}>{text}</p>
    </div>
  );
}

/** Tells the app where everything is, after each change that moves, adds or removes a control. */
function LayoutReporter() {
  const { app } = useTessel();
  const stage = useShell((shell) => shell.stage);
  const designs = useShell((shell) => shell.designs);
  const pages = useShell((shell) => shell.pages);
  const debug = useShell((shell) => shell.debug);
  const screen = useUi((ui) => ui.screen);
  const paused = useUi((ui) => ui.paused);
  const confirm = useUi((ui) => ui.confirm);

  useLayoutEffect(() => app.setLayout(measureLayout()), [app, stage, designs, pages, debug, screen, paused, confirm]);

  useEffect(() => {
    let there = true;
    const report = () => {
      if (there) app.setLayout(measureLayout());
    };
    addEventListener('resize', report);
    // Only in windows too small for everything. Scrolling doesn't bubble, so it has to be caught.
    addEventListener('scroll', report, { capture: true, passive: true });
    void document.fonts.ready.then(report);
    return () => {
      there = false;
      removeEventListener('resize', report);
      removeEventListener('scroll', report, { capture: true });
    };
  }, [app]);
  return null;
}
