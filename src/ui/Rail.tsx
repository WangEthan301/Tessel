import { memo, type ReactNode } from 'react';
import { RAIL } from '../core/commands';
import { PALETTE } from '../core/palette';
import type { UiState } from '../core/types';
import { Control } from './Control';
import { useShell, useUi } from './context';
import { GRID_ICONS, ICONS, MIRROR_ICONS, REPEAT_ICONS, type Drawing } from './icons';

const PLAIN: Record<string, Drawing> = ICONS;

export const Rail = memo(function Rail() {
  return (
    <nav className="rail" aria-label="Tools">
      {RAIL.map((key) => {
        const Special = SPECIAL[key];
        return Special ? <Special key={key} /> : <Control key={key} of={key} icon={PLAIN[key]} />;
      })}
    </nav>
  );
});

/** The ones whose look depends on what is going on. Each watches only its own part of it. */
const SPECIAL: Record<string, () => ReactNode> = {
  paint: () => <ToolControl of="paint" />,
  eraser: () => <ToolControl of="eraser" />,
  fill: () => <ToolControl of="fill" />,
  swap: Swap,
  undo: () => <Control of="undo" icon={ICONS.undo} idle={!useUi((ui) => ui.canUndo)} />,
  redo: () => <Control of="redo" icon={ICONS.redo} idle={!useUi((ui) => ui.canRedo)} />,
  'mirror:next': () => {
    const symmetry = useUi((ui) => ui.symmetry);
    return <Control of="mirror:next" icon={MIRROR_ICONS[symmetry]} detail={symmetry} />;
  },
  'grid:next': () => {
    const size = useUi((ui) => ui.size);
    return <Control of="grid:next" icon={GRID_ICONS[size]} detail={String(size)} />;
  },
  'repeat:next': () => {
    const repeat = useUi((ui) => ui.repeat);
    return <Control of="repeat:next" icon={REPEAT_ICONS[repeat]} detail={repeat} />;
  },
  export: () => {
    const exporting = useShell((shell) => shell.exporting);
    return <Control of="export" icon={ICONS.export} detail={exporting ? 'saving' : undefined} />;
  },
};

const inHand = (ui: UiState) => (ui.swapFrom === null ? ui.tool : 'swap');

function ToolControl({ of }: { of: 'paint' | 'eraser' | 'fill' }) {
  return <Control of={of} icon={ICONS[of]} chosen={useUi(inHand) === of} />;
}

function Swap() {
  const from = useUi((ui) => ui.swapFrom);
  const chosen = useUi(inHand) === 'swap';
  if (from === null) return <Control of="swap" icon={ICONS.swap} chosen={chosen} />;
  const { name, hex } = PALETTE[from];
  return (
    <Control of="swap" chosen detail={name}>
      <span className="swapping">
        <span style={{ background: hex }} />
        <span />
      </span>
    </Control>
  );
}
