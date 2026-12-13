import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../../src/core/commands';
import type { Caption } from '../../src/core/types';
import { handText, messageOf, savedAgo, seconds, shortcut, statusOf, voiceText } from '../../src/ui/words';

const caption = (t: number, kind: Caption['kind'], label?: string): Caption => ({ t, heard: 'mirror both', kind, label });

describe('the last message', () => {
  it('shows what was heard and what it did', () => {
    expect(messageOf(caption(5, 'command', 'Mirror both'), null)).toEqual({ heard: 'mirror both', outcome: 'Mirror both', done: true });
    expect(messageOf(caption(5, 'unclear', 'Mirror both'), null)?.outcome).toBe('Did you mean Mirror both?');
    expect(messageOf(caption(5, 'hearing'), null)?.outcome).toBeNull();
  });

  it('gives way to whichever is fresher', () => {
    const notice = { t: 5, text: 'Exported' };
    expect(messageOf(caption(4, 'command', 'Undo'), notice)).toEqual({ heard: null, outcome: 'Exported', done: false });
    expect(messageOf(caption(6, 'command', 'Undo'), notice)?.outcome).toBe('Undo');
  });

  it('keeps the words when the notice is the answer to them', () => {
    expect(messageOf(caption(5, 'command', 'Swap'), { t: 5, text: 'Swap coral for which colour?' })).toEqual({
      heard: 'mirror both',
      outcome: 'Swap coral for which colour?',
      done: false,
    });
  });

  it('never shows ordinary talk', () => {
    expect(messageOf(caption(5, 'talk'), null)).toBeNull();
    expect(messageOf(caption(5, 'talk'), { t: 1, text: 'Saved' })?.outcome).toBe('Saved');
  });
});

describe('the state', () => {
  it('leads with the camera while that is what is stopping things', () => {
    expect(statusOf('lost', { source: 'camera', camera: 'busy' }).text).toBe('Another app is using the camera');
    expect(statusOf('lost', { source: 'camera', camera: 'live' }).text).toBe("Can't see your face");
    expect(statusOf('ready', { source: 'mouse', camera: 'missing' }).text).toBe('Ready');
    expect(statusOf('ready', { source: 'camera', camera: 'blocked' }, { pointer: 'system', penDown: false }).text).toBe('Ready');
    expect(statusOf('ready', { source: 'camera', camera: 'live' }, { pointer: 'head', penDown: true }).text).toBe('Pen down');
    expect(statusOf('lost', { source: 'camera', camera: 'live' }, { pointer: 'head', penDown: true }).text).toBe("Can't see your face");
  });

  it('says where speech is going', () => {
    expect(voiceText({ voice: 'listening', voiceSource: 'cloud' })).toBe('Voice through Google');
    expect(voiceText({ voice: 'downloading', voiceSource: null })).toBe('Downloading voice (60 MB)');
    expect(voiceText({ voice: 'click', voiceSource: null })).toBe('Click anywhere to add voice');
    expect(voiceText({ voice: 'blocked', voiceSource: null })).toBe('Voice not available');
  });

  it('says what is in hand', () => {
    expect(handText('fill', 3, null)).toBe('Fill with coral');
    expect(handText('paint', 9, 3)).toBe('Swap coral');
  });
});

it('says how long ago a design was saved', () => {
  const now = 1e12;
  expect(savedAgo(now - 20_000, now)).toBe('Saved just now');
  expect(savedAgo(now - 61_000, now)).toBe('Saved 1 minute ago');
  expect(savedAgo(now - 5 * 3_600_000, now)).toBe('Saved 5 hours ago');
  expect(savedAgo(now - 50 * 3_600_000, now)).toBe('Saved 2 days ago');
});

it('writes a dwell time without stray digits', () => {
  expect(seconds(800)).toBe('0.8 seconds');
  expect(seconds(950)).toBe('0.95 seconds');
});

it('names every shortcut the way screen readers expect', () => {
  expect(shortcut('Shift+Digit4')).toBe('Shift+4');
  expect(shortcut('BracketLeft')).toBe('[');
  for (const { key } of COMMANDS) expect(shortcut(key)).not.toMatch(/Key|Digit|Bracket|Minus|Equal|Period|Comma/);
});
