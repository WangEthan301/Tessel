import { useLayoutEffect, useRef } from 'react';
import { findRecogniser } from '../io/speech';
import { STARTERS } from '../core/tile/starters';
import { Control } from './Control';
import { Icon } from './Icon';
import { useShell, useTessel, useUi } from './context';
import { WORDMARK } from './icons';
import { messageOf } from './words';

const CLOTH = STARTERS[0];

/** A garment label sewn onto cloth: where the maker's name goes, and the promise about care. */
export function Welcome() {
  const { painter } = useTessel();
  const trouble = useShell((shell) => shell.trouble);
  const caption = useUi((ui) => ui.caption);
  const notice = useUi((ui) => ui.notice);
  const message = messageOf(caption, notice);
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
        <p className="line">Design with your head, mouth, and voice.</p>
        <div className="starts">
          <Control of="start:camera" className="primary" />
          <Control of="calibrate" />
          <Control of="start:demo" />
          <Control of="start:mouse" />
        </div>
        <p className="promise" role="status">
          {trouble ?? message?.outcome ?? (findRecogniser() ? '' : 'For voice commands, open this in Google Chrome. ') + 'Your camera picture never leaves this computer.'}
        </p>
        <svg className="stitches" aria-hidden="true">
          <rect width="100%" height="100%" />
        </svg>
      </div>
    </div>
  );
}
