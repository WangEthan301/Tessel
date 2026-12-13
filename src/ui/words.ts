import type { Shell } from '../app/contract';
import type { FaceFit } from '../core/head/faceFit';
import { PALETTE } from '../core/palette';
import type { ColourId, Tool, UiState } from '../core/types';
import type { ICONS } from './icons';

/** The words the interface puts together from what is going on. Kept apart so they can be tested. */

export interface Status {
  glyph: keyof typeof ICONS;
  text: string;
  /** Something the person has to sort out before anything else will work. */
  stuck: boolean;
}

const CAMERA_TROUBLE: Partial<Record<Shell['camera'], string>> = {
  starting: 'Starting the camera',
  asking: 'Allow the camera to begin',
  blocked: 'Camera blocked: allow it in the address bar',
  missing: 'No camera found',
  busy: 'Another app is using the camera',
  failed: 'The camera stopped. Trying again',
};

const ACTIVITY: Record<UiState['activity'], Omit<Status, 'stuck'>> = {
  ready: { glyph: 'ready', text: 'Ready' },
  painting: { glyph: 'painting', text: 'Painting' },
  talking: { glyph: 'listening', text: 'Listening' },
  paused: { glyph: 'pause', text: 'Paused' },
  lost: { glyph: 'lost', text: 'Can\'t see your face' },
  away: { glyph: 'away', text: 'Looking away' },
};

export function statusOf(
  activity: UiState['activity'],
  { source, camera }: Pick<Shell, 'source' | 'camera'>,
  { pointer, penDown }: { pointer: UiState['settings']['pointer']; penDown: boolean } = { pointer: 'head', penDown: false },
): Status {
  // With something else to point with, nothing is stuck for want of a camera.
  const trouble = source === 'camera' && pointer === 'head' ? CAMERA_TROUBLE[camera] : undefined;
  if (trouble) return { glyph: 'camera', text: trouble, stuck: true };
  // It paints the moment the pointer is back on the tile, so it has to be plain to see before then.
  if (penDown && (activity === 'ready' || activity === 'talking')) return { glyph: 'painting', text: 'Pen down', stuck: false };
  return { ...ACTIVITY[activity], stuck: false };
}

/** How to get into the oval on the camera picture. */
export const FIT_WORDS: Record<FaceFit, string> = {
  none: 'Can\'t see your face',
  good: 'Just right',
  closer: 'Move closer',
  back: 'Move back',
  left: 'Move left',
  right: 'Move right',
  up: 'Move up',
  down: 'Move down',
};

export interface Message {
  heard: string | null;
  outcome: string | null;
  /** A command ran, as opposed to a question or a piece of news. */
  done: boolean;
}

/** What to show about the last thing said or done. Whichever is fresher wins; a tie shows both. */
export function messageOf(caption: UiState['caption'], notice: UiState['notice']): Message | null {
  const said = caption && caption.kind !== 'talk' && (!notice || caption.t >= notice.t) ? caption : null;
  const news = notice && (!said || notice.t === said.t) ? notice.text : null;
  if (!said) return news === null ? null : { heard: null, outcome: news, done: false };
  if (news !== null) return { heard: said.heard, outcome: news, done: false };
  switch (said.kind) {
    case 'command':
      return { heard: said.heard, outcome: said.label ?? null, done: true };
    case 'unclear':
      return { heard: said.heard, outcome: said.label ? `Did you mean ${said.label}?` : 'Not sure what that was', done: false };
    default:
      return { heard: said.heard, outcome: null, done: false };
  }
}

export function voiceText({ voice, voiceSource }: Pick<Shell, 'voice' | 'voiceSource'>): string {
  switch (voice) {
    case 'off':
      return 'Voice off';
    case 'asking':
    case 'checking':
      return 'Getting voice ready';
    case 'downloading':
      return 'Downloading voice (60 MB)';
    case 'click':
      return 'Click anywhere to add voice';
    case 'unsupported':
      return 'Voice needs Google Chrome';
    case 'listening':
      return voiceSource === 'cloud' ? 'Voice through Google' : 'Voice on this computer';
    default:
      return 'Voice not available';
  }
}

/** Why what they say isn't being understood yet, and what to do about it. Null when it is. */
export function voiceHint(voice: Shell['voice']): string | null {
  switch (voice) {
    case 'listening':
      return null;
    case 'click':
      return 'Voice commands need a one-time download of about 60 MB. Click anywhere to allow it';
    case 'downloading':
      return 'Voice commands are still downloading, about 60 MB, once. Say the words anyway';
    case 'failed':
      return 'Voice commands could not be downloaded. Trying again';
    case 'blocked':
      return 'The microphone is blocked: allow it in the address bar';
    case 'unavailable':
      return 'This browser can\'t understand speech by itself. Voice online, in Settings, might';
    case 'unsupported':
      return 'This browser has no voice commands. Open Tessel in Google Chrome to use them';
    case 'missing':
      return 'No microphone found';
    default:
      return 'Getting voice ready';
  }
}

/** What painting right now would do. */
export function handText(tool: Tool, colour: ColourId, swapFrom: ColourId | null): string {
  if (swapFrom !== null) return `Swap ${PALETTE[swapFrom].name}`;
  const { name } = PALETTE[colour];
  switch (tool) {
    case 'paint':
      return `Paint with ${name}`;
    case 'fill':
      return `Fill with ${name}`;
    case 'eraser':
      return 'Eraser';
    case 'swap':
      return `Swap ${name}`;
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function savedAgo(savedAt: number, now: number): string {
  const age = now - savedAt;
  const count = (n: number, unit: string) => `Saved ${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (age < MINUTE) return 'Saved just now';
  if (age < HOUR) return count(Math.floor(age / MINUTE), 'minute');
  if (age < DAY) return count(Math.floor(age / HOUR), 'hour');
  return count(Math.floor(age / DAY), 'day');
}

export function seconds(ms: number): string {
  return `${Number((ms / 1000).toFixed(2))} seconds`;
}

const KEY_NAMES: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  Period: '.',
  Comma: ',',
  BracketLeft: '[',
  BracketRight: ']',
};

/** A command's key as aria-keyshortcuts wants it: "Shift+KeyM" is "Shift+M". */
export function shortcut(key: string): string {
  return key
    .split('+')
    .map((part) => KEY_NAMES[part] ?? part.replace(/^(Key|Digit)/, ''))
    .join('+');
}
