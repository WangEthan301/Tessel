import { memo, useLayoutEffect, useRef } from 'react';
import type { SavedDesign } from '../app/contract';
import { designName } from '../core/tile/tile';
import { Control } from './Control';
import { StatusLine } from './StatusLine';
import { useShell, useTessel } from './context';
import { ICONS } from './icons';
import { savedAgo } from './words';

export function Gallery() {
  const designs = useShell((shell) => shell.designs);
  const page = useShell((shell) => shell.page);
  const pages = useShell((shell) => shell.pages);
  return (
    <div className="gallery">
      <header className="header">
        <Control of="home" icon={ICONS.home} />
        <Control of="back" icon={ICONS.back} />
        <Control of="new" icon={ICONS.new} />
        <StatusLine />
        {pages > 1 && (
          <>
            <Control of="page:previous" icon={ICONS.back} idle={page === 0} />
            <Control of="page:next" icon={ICONS.forward} idle={page === pages - 1} detail={`Page ${page + 1} of ${pages}`} />
          </>
        )}
      </header>
      <div className="cards">
        {designs.map((design, i) => (
          <Card key={design.doc.id} design={design} place={i + 1} />
        ))}
      </div>
    </div>
  );
}

/** A cloth sample on a card, as in a pattern book. */
const Card = memo(function Card({ design, place }: { design: SavedDesign; place: number }) {
  const { doc, savedAt, starter } = design;
  return (
    <Control of={`open:${place}`} className="card" detail={`${designName(doc)}\n${starter ? 'Classic pattern' : savedAgo(savedAt, Date.now())}`}>
      <Sample doc={doc} />
    </Control>
  );
});

const Sample = memo(function Sample({ doc }: Pick<SavedDesign, 'doc'>) {
  const { painter } = useTessel();
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => painter.thumbnail(canvas.current!, doc), [painter, doc]);
  return <canvas ref={canvas} className="sample" aria-hidden="true" />;
});
