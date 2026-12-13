import { describe, expect, test } from 'vitest';
import { COMMANDS, PALETTE_KEYS, RAIL, TABS, TOGGLES, commandKey, findCommand, type Mode } from '../../src/core/commands';
import { normalise } from '../../src/core/voice/text';

const MODES: Mode[] = ['home', 'editor', 'gallery', 'settings', 'calibration', 'dialog', 'paused'];
const keyOf = (c: (typeof COMMANDS)[number]) => commandKey(c.id, c.arg);

test('every command has its own id and arg, and somewhere to use it', () => {
  expect(new Set(COMMANDS.map(keyOf)).size).toBe(COMMANDS.length);
  for (const c of COMMANDS) expect(c.modes, keyOf(c)).not.toHaveLength(0);
});

test('every command can be spoken, pressed on a keyboard and reached without either', () => {
  for (const c of COMMANDS) {
    expect(normalise(c.label), keyOf(c)).not.toBe('');
    expect(c.key, keyOf(c)).not.toBe('');
    expect(c.reach, keyOf(c)).toBeTruthy();
  }
});

describe.each(MODES)('in %s mode', (mode) => {
  const commands = COMMANDS.filter((c) => c.modes.includes(mode));

  test('a key does one thing, unless it is a toggle', () => {
    for (const key of new Set(commands.map((c) => c.key))) {
      const sharing = commands.filter((c) => c.key === key);
      if (sharing.length === 1) continue;
      const pair = sharing.map(keyOf);
      expect(TOGGLES.some((toggle) => toggle.length === pair.length && toggle.every((k) => pair.includes(k))), `${key}: ${pair}`).toBe(true);
    }
  });

  test('a phrase, misheard or not, belongs to one command', () => {
    const owners = new Map<string, string>();
    for (const c of commands) {
      for (const phrase of [c.label, ...c.say, ...c.misheard].map(normalise)) {
        expect(owners.get(phrase) ?? keyOf(c), phrase).toBe(keyOf(c));
        owners.set(phrase, keyOf(c));
      }
    }
  });
});

test('the button lists and toggles name only real commands', () => {
  for (const key of [...RAIL, ...TABS, ...PALETTE_KEYS, ...TOGGLES.flat()]) {
    const [id, arg] = key.split(':');
    const found = findCommand(id as (typeof COMMANDS)[number]['id'], arg);
    expect(found, key).toBeDefined();
  }
  for (const key of [...RAIL, ...TABS, ...PALETTE_KEYS]) {
    expect(COMMANDS.find((c) => keyOf(c) === key)?.modes, key).toContain('editor');
  }
});
