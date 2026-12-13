import type { App } from '../../app/contract';

export interface Practice {
  rounds: number;
  done: number;
  /** Times the very first cell painted was the one asked for. */
  hits: number;
  /** From the cell being marked to painting starting, on average. */
  seconds: number;
}

const ROUNDS = 10;

/** Marks one cell after another to be painted, and keeps score. Returns a way to stop. */
export function practise(app: App, report: (practice: Practice) => void): () => void {
  const practice: Practice = { rounds: ROUNDS, done: 0, hits: 0, seconds: 0 };
  let wanted = -1;
  let since = 0;
  let painting = false;

  const next = () => {
    if (practice.done === ROUNDS) return stop();
    const before = wanted;
    while (wanted === before) wanted = Math.floor(Math.random() * 256);
    since = app.now();
    app.setPrompt({ text: `Paint the marked cell. ${practice.done + 1} of ${ROUNDS}`, cell: wanted });
  };
  const timer = setInterval(() => {
    const { paint, pointer, doc } = app.view();
    const now = paint.phase === 'painting';
    if (now && !painting && pointer.target.kind === 'cell' && doc.size === 16) {
      const took = (app.now() - since) / 1000;
      practice.seconds = (practice.seconds * practice.done + took) / (practice.done + 1);
      practice.done++;
      if (pointer.target.cell === wanted) practice.hits++;
      report({ ...practice });
      next();
    }
    painting = now;
  }, 16);
  function stop() {
    clearInterval(timer);
    app.setPrompt(null);
  }
  if (app.view().doc.size !== 16) app.press('grid:16');
  report({ ...practice });
  next();
  return stop;
}
