import { memo, useLayoutEffect, useRef, type ComponentType } from 'react';
import type { App } from '../app/contract';
import { TABS } from '../core/commands';
import { Control } from './Control';
import { Palette } from './Palette';
import { Rail } from './Rail';
import { Hand, StatusLine } from './StatusLine';
import { useShell, useTessel, useUi } from './context';
import { ICONS } from './icons';

export function Editor() {
  return (
    <div className="editor">
      <header className="topbar">
        <StatusLine />
        <Hand />
        <Control of="pause" icon={ICONS.pause} />
      </header>
      <Rail />
      <Tile />
      <Preview />
      <Palette />
    </div>
  );
}

const Tile = memo(function Tile() {
  const { painter } = useTessel();
  const paper = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLCanvasElement>(null);
  const name = useUi((ui) => ui.name);
  useLayoutEffect(() => painter.attachTile(paper.current!, marks.current!), [painter]);
  return (
    <section className="tile" data-tile="">
      <canvas ref={paper} className="paper" role="img" aria-label={`The tile: ${name}`} />
      <canvas ref={marks} className="marks" aria-hidden="true" />
    </section>
  );
});

// Built separately, so the interface has to work whether or not it is there.
const panels = import.meta.glob<{ DebugPanel: ComponentType<{ app: App }> }>('./debug/DebugPanel.tsx', { eager: true });
const DebugPanel = Object.values(panels)[0]?.DebugPanel;

const Preview = memo(function Preview() {
  const { app, painter } = useTessel();
  const canvas = useRef<HTMLCanvasElement>(null);
  const print = useRef<HTMLDivElement>(null);
  const shown = useUi((ui) => ui.preview);
  const debug = useShell((shell) => shell.debug);
  // Again whenever what lies over the bottom of it comes or goes.
  useLayoutEffect(() => painter.attachPreview(canvas.current!, () => print.current?.offsetHeight ?? 0), [painter, debug]);
  return (
    <section className="preview">
      <div className="tabs" role="group" aria-label="Preview">
        {TABS.map((key) => (
          <Control key={key} of={key} chosen={key === `preview:${shown}`} />
        ))}
      </div>
      <div className="picture">
        <canvas ref={canvas} role="img" aria-label="The pattern, repeated" />
        {debug && DebugPanel ? (
          <div className="debug">
            <DebugPanel app={app} />
          </div>
        ) : (
          <div ref={print} className="print">
            <Control of="print:smaller" />
            <Control of="print:bigger" />
          </div>
        )}
      </div>
    </section>
  );
});
