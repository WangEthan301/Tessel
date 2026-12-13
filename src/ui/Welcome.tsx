import { useLayoutEffect, useRef } from 'react';
import { STARTERS } from '../core/tile/starters';
import { Icon } from './Icon';
import { useShell, useTessel } from './context';
import { WORDMARK } from './icons';

const CLOTH = STARTERS[0];

/** A garment label sewn onto cloth: where the maker's name goes, and the promise about care. */
export function Welcome() {
  const { app, painter } = useTessel();
  const trouble = useShell((shell) => shell.trouble);
  const cloth = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => painter.thumbnail(cloth.current!, CLOTH), [painter]);
  return (
    <div className="welcome">
      <canvas ref={cloth} className="cloth-behind" aria-hidden="true" />
      <div className="label-sewn">
        <h1>
          <span className="unseen">Tessel</span>
          <Icon drawing={WORDMARK} className="wordmark" />
        </h1>
        <p className="line">Design fabric with your head, your mouth and your voice.</p>
        <div className="starts">
          <button type="button" className="control primary" onClick={() => app.start('camera')}>
            Start with my camera
          </button>
          <button type="button" className="control" onClick={() => app.start('demo')}>
            Watch a demo
          </button>
          <button type="button" className="control" onClick={() => app.start('mouse')}>
            Use a mouse
          </button>
        </div>
        <p className="promise" role="status">
          {trouble ?? 'Your camera picture never leaves this computer.'}
        </p>
        <svg className="stitches" aria-hidden="true">
          <rect width="100%" height="100%" />
        </svg>
      </div>
    </div>
  );
}
