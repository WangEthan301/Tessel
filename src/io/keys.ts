import { COMMANDS, TOGGLES, commandKey, type CommandDef, type Mode } from '../core/commands';
import type { CommandId } from '../core/types';

type Press = Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/** Which command a key press means, if any. `on` says which half of a pair such as pen down and pen up comes next. */
export function commandForKey(press: Press, mode: Mode, on: { penDown: boolean }): { id: CommandId; arg?: string } | null {
  if (press.ctrlKey || press.metaKey || press.altKey) return null;
  const key = (press.shiftKey ? 'Shift+' : '') + press.code;
  const found = COMMANDS.filter((c) => c.key === key && c.modes.includes(mode));
  const pick = found.length > 1 ? found.find((c) => isNext(c, on)) : found[0];
  return pick ? { id: pick.id, arg: pick.arg } : null;
}

function isNext(def: CommandDef, { penDown }: { penDown: boolean }) {
  const key = commandKey(def.id, def.arg);
  const pair = TOGGLES.find((t) => t.includes(key));
  return pair ? key === pair[penDown ? 1 : 0] : false;
}

export interface KeyHandlers {
  mode(): Mode;
  penDown(): boolean;
  onCommand(id: CommandId, arg?: string): void;
  onDebug(): void;
}

export function listenForKeys({ mode, penDown, onCommand, onDebug }: KeyHandlers): () => void {
  const onKey = (event: KeyboardEvent) => {
    const at = event.target as HTMLElement | null;
    if (at?.closest('input, select, textarea')) return;
    // On a button reached with Tab, these two press that button.
    if ((event.code === 'Space' || event.code === 'Enter') && at?.closest('button')) return;
    if (event.code === 'KeyD' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      if (!event.repeat) onDebug();
      return;
    }
    const command = commandForKey(event, mode(), { penDown: penDown() });
    if (!command) return;
    event.preventDefault();
    const repeats = command.id === 'undo' || command.id === 'redo';
    if (!event.repeat || repeats) onCommand(command.id, command.arg);
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
