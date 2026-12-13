import { memo, type CSSProperties } from 'react';
import { PALETTE_KEYS } from '../core/commands';
import { PALETTE, inkOn } from '../core/palette';
import { Control } from './Control';
import { useUi } from './context';

/** A row of cloth samples. While a swap is under way, one of them has been taken out to be replaced. */
export const Palette = memo(function Palette() {
  const colour = useUi((ui) => ui.colour);
  const swapFrom = useUi((ui) => ui.swapFrom);
  const swapping = swapFrom !== null;
  return (
    <div className="palette" data-swapping={swapping || undefined} role="group" aria-label="Colours">
      {swapping && <p className="ask">Choose a colour to replace {PALETTE[swapFrom].name}</p>}
      {PALETTE_KEYS.map((key, id) => (
        <div
          key={key}
          className="swatch"
          data-leaving={id === swapFrom || undefined}
          style={{ '--cloth': PALETTE[id].hex, '--on-cloth': inkOn(id) } as CSSProperties}
        >
          <Control of={key} chosen={swapping ? undefined : id === colour} detail={id === swapFrom ? 'to replace' : undefined}>
            <Cloth />
          </Control>
        </div>
      ))}
    </div>
  );
});

const Cloth = memo(() => <span className="cloth" />);
