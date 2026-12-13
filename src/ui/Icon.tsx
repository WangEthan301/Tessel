import { memo } from 'react';
import { pathOf, type Drawing } from './icons';

/** Always decoration: the words beside it say the same thing. */
export const Icon = memo(function Icon({ drawing, className = 'icon' }: { drawing: Drawing; className?: string }) {
  const width = Math.max(...drawing.map((row) => row.length));
  return (
    <svg className={className} viewBox={`0 0 ${width} ${drawing.length}`} aria-hidden="true" focusable="false">
      <path d={pathOf(drawing)} fill="currentColor" />
    </svg>
  );
});
