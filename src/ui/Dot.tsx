import type { CSSProperties } from 'react';

/** Somewhere to look. The rings close in on the dot as `progress` goes from 0 to 1. */
export function Dot({ progress = 0 }: { progress?: number }) {
  return (
    <span className="dot" style={{ '--progress': progress } as CSSProperties}>
      <i />
      <i />
      <i />
    </span>
  );
}
