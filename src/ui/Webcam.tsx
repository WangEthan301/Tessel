import { useLayoutEffect, useRef } from 'react';
import { useShell, useTessel, useUi } from './context';
import { FIT_WORDS } from './words';

/**
 * The webcam picture stays on the page for good, and only moves: the browser pauses a video that is
 * taken out, and the head tracking would stop with it. An oval on it shows where a face should be.
 */
export function Webcam() {
  const { app, painter } = useTessel();
  const frame = useRef<HTMLDivElement>(null);
  const mesh = useRef<HTMLCanvasElement>(null);
  const live = useShell((shell) => shell.stage === 'running' && shell.source === 'camera' && shell.camera === 'live' && !shell.replaying);
  const wanted = useUi((ui) => ui.settings.camera);
  const screen = useUi((ui) => ui.screen);
  const debug = useShell((shell) => shell.debug); // which needs the corner for its own controls
  const recentring = useUi((ui) => ui.recentring !== null && !ui.paused);
  const fit = useShell((shell) => shell.fit);
  const place = !live ? 'away' : screen === 'calibration' ? 'calibration' : recentring ? 'recentring' : screen === 'editor' && wanted && !debug ? 'picture' : screen === 'home' && wanted ? 'home' : 'away';
  const large = place === 'calibration' || place === 'recentring';

  useLayoutEffect(() => frame.current!.prepend(app.video), [app]);
  useLayoutEffect(() => painter.attachMesh(mesh.current!), [painter]);

  return (
    <div ref={frame} className="webcam" data-place={place} aria-hidden="true">
      <canvas ref={mesh} />
      {(large || fit !== 'good') && <p className="fit">{FIT_WORDS[fit]}</p>}
    </div>
  );
}
