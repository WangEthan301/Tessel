import { memo, type ReactNode } from 'react';
import { command } from '../core/commands';
import { Icon } from './Icon';
import type { Drawing } from './icons';
import { useTessel } from './context';
import { shortcut } from './words';

interface Props {
  /** A command key, such as "colour:teal". Its label is what the button says, because saying it works. */
  of: string;
  className?: string;
  icon?: Drawing;
  /** For one of several choices: whether it is the current one. */
  chosen?: boolean;
  /** Nothing to do right now. It can still be aimed at, so the pointer never falls through it. */
  idle?: boolean;
  /** A short value or explanation under the label. */
  detail?: string;
  /** Drawn behind the words. */
  children?: ReactNode;
}

export const Control = memo(function Control({ of, className = '', icon, chosen, idle, detail, children }: Props) {
  const { app } = useTessel();
  const { label, key } = command(of);
  return (
    <button
      type="button"
      className={`control ${className}`}
      data-control={of}
      aria-label={label}
      aria-description={detail}
      aria-pressed={chosen}
      aria-disabled={idle || undefined}
      aria-keyshortcuts={shortcut(key)}
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
      onClick={() => app.press(of)}
    >
      {children}
      {icon && <Icon drawing={icon} />}
      <span className="words">
        <span className="label">{label}</span>
        {detail && <span className="detail">{detail}</span>}
      </span>
    </button>
  );
});

/** Clicking must not leave focus on a button, or Space would press it again instead of putting the pen down. */
export function keepFocus(event: { preventDefault(): void }) {
  event.preventDefault();
}
