import type { TileDoc } from '../types';

export interface History {
  /** Records the design as it was before a change. Anything that could be redone is gone after this. */
  push(before: TileDoc): void;
  undo(current: TileDoc): TileDoc | null;
  redo(current: TileDoc): TileDoc | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  clear(): void;
}

/** Undo by keeping whole designs. The largest is 576 bytes, so there is nothing to gain from storing less. */
export function createHistory(limit = 200): History {
  const past: TileDoc[] = [];
  const future: TileDoc[] = [];

  function step(from: TileDoc[], to: TileDoc[], current: TileDoc): TileDoc | null {
    const restored = from.pop();
    if (!restored) return null;
    to.push(current);
    // `rev` only ever goes up, or views would think they had already drawn this. The mirror mode is a
    // setting of the brush, not part of the picture, so undoing a stroke leaves it alone.
    return { ...restored, id: current.id, symmetry: current.symmetry, rev: current.rev + 1 };
  }

  return {
    push(before) {
      past.push(before);
      if (past.length > limit) past.shift();
      future.length = 0;
    },
    undo: (current) => step(past, future, current),
    redo: (current) => step(future, past, current),
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    clear() {
      past.length = 0;
      future.length = 0;
    },
  };
}
