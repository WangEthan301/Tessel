import { PALETTE } from './palette';
import type { CommandId } from './types';

/**
 * The one list of everything Tessel can do. Buttons, the voice grammar, keyboard shortcuts and the
 * tests that keep them honest are all generated from it, so every command is guaranteed at least two
 * ways in: by voice, and by something that needs no voice.
 *
 * The words on a button are always also the words that trigger it.
 */

export type Mode = 'home' | 'editor' | 'gallery' | 'settings' | 'calibration' | 'dialog' | 'paused';

/**
 * How to reach a command without speaking.
 * steps: by stepping a button that cycles through options. gesture: opening the mouth or raising the
 * eyebrows. automatic: it happens by itself.
 */
export type Reach =
  | 'home'
  | 'palette'
  | 'rail'
  | 'tabs'
  | 'picture'
  | 'topbar'
  | 'gallery'
  | 'settings'
  | 'dialog'
  | 'paused'
  | 'screen'
  | 'steps'
  | 'gesture'
  | 'automatic';

export interface CommandDef {
  readonly id: CommandId;
  readonly arg?: string;
  /** The words on the button. */
  readonly label: string;
  /** Other ways to say it. */
  readonly say: readonly string[];
  /** What recognisers tend to hear instead. Accepted exactly as written, and never shown. */
  readonly misheard: readonly string[];
  /** A KeyboardEvent.code, with "Shift+" in front when Shift is held. */
  readonly key: string;
  readonly reach: Reach;
  readonly modes: readonly Mode[];
  /** Never accept a merely similar word. For names too close to another command. */
  readonly exact: boolean;
  /** Fires again while the pointer stays on it. */
  readonly repeats: boolean;
}

type Extra = Partial<Pick<CommandDef, 'say' | 'misheard' | 'exact' | 'repeats' | 'modes'>>;

const EDITOR: readonly Mode[] = ['editor'];
const ANYWHERE: readonly Mode[] = ['editor', 'gallery', 'settings'];

function def(id: CommandId, arg: string | undefined, label: string, key: string, reach: Reach, extra: Extra = {}): CommandDef {
  return { id, arg, label, key, reach, say: [], misheard: [], exact: false, repeats: false, modes: EDITOR, ...extra };
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

const COLOUR_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];

const COLOUR_EXTRAS: Record<string, Extra> = {
  white: { misheard: ['wight', 'wite', 'wide'] },
  cream: { misheard: ['creme', 'scream', 'creams'] },
  mustard: { misheard: ['mustered', 'custard', 'mastered'] },
  coral: { misheard: ['choral', 'corral', 'quarrel', 'carol', 'corals'] },
  rust: { misheard: ['trust', 'crust', 'roost', 'rusty'] },
  plum: { misheard: ['plumb', 'plume', 'plums'] },
  lavender: { misheard: ['lavendar', 'lavenders'] },
  sky: { say: ['sky blue'], misheard: ['skye', 'skies'] },
  teal: { misheard: ['teel', 'till', 'tell', 'deal', 'tale', 'tail', 'steel', 'teals'], exact: true },
  navy: { say: ['navy blue'], misheard: ['navi', 'navvy'] },
  olive: { misheard: ['olives', 'alive', 'all of', 'o live'] },
  charcoal: { misheard: ['char coal', 'chalk coal'] },
};

/** How many designs the gallery shows on a page, and so how many "open" commands there are. */
export const GALLERY_PAGE = 8;

export const COMMANDS: readonly CommandDef[] = [
  ...PALETTE.map(({ name }, i) => def('colour', name, capital(name), COLOUR_KEYS[i], 'palette', COLOUR_EXTRAS[name])),

  def('paint', undefined, 'Paint', 'KeyB', 'rail', { say: ['brush', 'paint brush'], misheard: ['pain', 'pained', 'paints'] }),
  def('eraser', undefined, 'Eraser', 'KeyE', 'rail', { say: ['erase', 'rubber'], misheard: ['a razor', 'racer', 'erasure', 'erasers'] }),
  def('fill', undefined, 'Fill', 'KeyF', 'rail', {
    say: ['fill area', 'flood fill', 'fill it'],
    misheard: ['phil', 'fil', 'phill', 'feel', 'fell', 'fills'],
    exact: true,
  }),
  def('swap', undefined, 'Swap', 'KeyW', 'rail', { say: ['swap colour', 'swap color'], misheard: ['swab', 'swamp', 'swaps'] }),

  def('undo', undefined, 'Undo', 'KeyZ', 'rail', { repeats: true, say: ['undo that'], misheard: ['and do', 'on do', 'undue', 'un do'] }),
  def('redo', undefined, 'Redo', 'KeyY', 'rail', { repeats: true, say: ['redo that'], misheard: ['re do', 'read do', 'read you'] }),
  def('clear', undefined, 'Clear', 'KeyC', 'rail', { say: ['clear all', 'clear everything'], misheard: ['claire', 'clears'] }),

  def('mirror', 'next', 'Mirror', 'KeyM', 'rail', { misheard: ['mira', 'mirrors'] }),
  def('mirror', 'off', 'Mirror off', 'Shift+Digit1', 'steps', { say: ['no mirror', 'mirrors off'], misheard: ['mirror of', 'mere off'] }),
  def('mirror', 'left-right', 'Mirror left-right', 'Shift+Digit2', 'steps', {
    say: ['mirror left and right', 'mirror left to right', 'mirror sideways'],
    misheard: ['mirror left write', 'mirror left', 'mere left right'],
  }),
  def('mirror', 'top-bottom', 'Mirror top-bottom', 'Shift+Digit3', 'steps', {
    say: ['mirror top and bottom', 'mirror top to bottom', 'mirror up down'],
    misheard: ['mirror top', 'mirror stop bottom', 'mere top bottom'],
  }),
  def('mirror', 'both', 'Mirror both', 'Shift+Digit4', 'steps', {
    say: ['mirror all', 'mirror both ways'],
    misheard: ['mirror boat', 'mirror booth', 'mirror bolt', 'mirror bath', 'mere both', 'mirror boats', 'mirror bows'],
  }),

  def('grid', 'next', 'Grid', 'KeyQ', 'rail', { misheard: ['grit', 'grids'] }),
  def('grid', '8', 'Grid 8', 'Shift+Digit5', 'steps', { say: ['8 by 8', 'grid 8 by 8'], misheard: ['great 8', 'grade 8', 'grit 8'] }),
  def('grid', '12', 'Grid 12', 'Shift+Digit6', 'steps', { say: ['12 by 12', 'grid 12 by 12'], misheard: ['great 12', 'grade 12', 'grit 12'] }),
  def('grid', '16', 'Grid 16', 'Shift+Digit7', 'steps', { say: ['16 by 16', 'grid 16 by 16'], misheard: ['great 16', 'grade 16', 'grit 16', 'grid 60'] }),
  def('grid', '24', 'Grid 24', 'Shift+Digit8', 'steps', { say: ['24 by 24', 'grid 24 by 24'], misheard: ['great 24', 'grade 24', 'grit 24'] }),

  // "Repeat" first shows the pattern as cloth. Once the cloth is showing, it steps through the types.
  def('repeat', 'next', 'Repeat', 'KeyR', 'rail', { misheard: ['repeats', 're peat', 'repeat it'] }),
  def('repeat', 'straight', 'Straight repeat', 'Shift+KeyS', 'steps', { misheard: ['strait repeat', 'straight repeats', 'repeat straight'] }),
  def('repeat', 'half-drop', 'Half-drop', 'Shift+KeyH', 'steps', {
    say: ['half drop repeat'],
    misheard: ['half dropped', 'have drop', 'half drops', 'hard drop', 'repeat half drop'],
  }),
  def('repeat', 'mirror', 'Mirror repeat', 'Shift+KeyM', 'steps', { say: ['mirrored repeat'], misheard: ['mirror repeats', 'repeat mirror'] }),

  // Not called "Tile": that sounds like "teal".
  def('preview', 'tile', 'Single', 'KeyA', 'tabs', { say: ['show single', 'single tile'], misheard: ['singles', 'signal'] }),
  def('preview', 'fabric', 'Fabric', 'KeyV', 'tabs', { say: ['show fabric', 'cloth', 'show cloth'], misheard: ['fabrics', 'show fabrics'] }),
  def('preview', 'tote', 'Tote', 'KeyT', 'tabs', {
    say: ['show tote', 'tote bag', 'show tote bag', 'show bag'],
    misheard: ['toad', 'totes', 'show toad', 'show totes', 'tote back', 'show tote back', 'show toast'],
  }),
  def('preview', 'phone', 'Phone case', 'KeyH', 'tabs', {
    say: ['show phone case', 'phone', 'show phone', 'show case'],
    misheard: ['phone cases', 'show phone cases', 'foam case', 'show foam case'],
  }),
  def('preview', 'cushion', 'Cushion', 'KeyU', 'tabs', { say: ['show cushion', 'pillow', 'show pillow'], misheard: ['cushions', 'show cushions'] }),
  def('preview', 'wallpaper', 'Wallpaper', 'KeyI', 'tabs', { say: ['show wallpaper', 'wall paper', 'show wall'], misheard: ['wallpapers'] }),

  def('print', 'bigger', 'Bigger print', 'Period', 'picture', { say: ['bigger'], misheard: ['bigger prints', 'bigger prince', 'bigger paint'] }),
  def('print', 'smaller', 'Smaller print', 'Comma', 'picture', { say: ['smaller'], misheard: ['smaller prints', 'smaller prince', 'smaller paint'] }),

  def('pen', 'down', 'Pen down', 'Space', 'gesture', {
    say: ['start painting'],
    misheard: ['pin down', '10 down', 'pan down', 'pen town', 'pendown', 'pen downs'],
  }),
  def('pen', 'up', 'Pen up', 'Space', 'gesture', {
    say: ['stop painting', 'stop'],
    misheard: ['pin up', '10 up', 'pan up', 'penup', 'pen ups'],
  }),

  def('gallery', undefined, 'Gallery', 'KeyG', 'rail', { modes: ['editor', 'settings'], say: ['open gallery', 'show gallery', 'my designs'], misheard: ['galleries', 'open galleries'] }),
  ...Array.from({ length: GALLERY_PAGE }, (_, i) =>
    def('open', String(i + 1), `Open ${i + 1}`, COLOUR_KEYS[i], 'gallery', { modes: ['gallery'], misheard: [`opens ${i + 1}`, `opened ${i + 1}`, `hope in ${i + 1}`] }),
  ),
  def('page', 'next', 'Next page', 'BracketRight', 'gallery', { modes: ['gallery'], say: ['more', 'show more'], misheard: ['next paige', 'next pages'] }),
  def('page', 'previous', 'Previous page', 'BracketLeft', 'gallery', { modes: ['gallery'], say: ['last page'], misheard: ['previous paige', 'previous pages'] }),
  def('new', undefined, 'New design', 'KeyN', 'gallery', { modes: ['editor', 'gallery'], say: ['new pattern', 'start again'], misheard: ['new designs', 'nude design', 'knew design'] }),
  def('save', undefined, 'Save', 'KeyS', 'automatic', { say: ['save design', 'save it'], misheard: ['safe', 'saves'] }),
  def('export', undefined, 'Export', 'KeyX', 'rail', { say: ['export design', 'export files', 'download'], misheard: ['exports', 'expert', 'x port', 'ex port', 'experts'] }),
  def('recentre', undefined, 'Recentre', 'KeyO', 'rail', {
    modes: ['home', ...ANYWHERE],
    say: ['recenter', 're centre', 're center', 'centre', 'center'],
    misheard: ['re enter', 'reenter', 'recent or', 'recentered', 'recentred'],
  }),
  def('settings', undefined, 'Settings', 'KeyL', 'rail', { modes: ['editor', 'gallery'], say: ['open settings', 'show settings'], misheard: ['setting', 'sittings'] }),
  def('back', undefined, 'Back', 'Escape', 'screen', { modes: ['editor', 'gallery', 'settings', 'calibration'], say: ['go back', 'close'], misheard: ['bach', 'bak'] }),

  def('home', undefined, 'Home', 'Home', 'topbar', { modes: ['editor', 'gallery', 'settings', 'calibration'], say: ['go home', 'home page', 'landing page', 'start page'], misheard: ['homes', 'hone', 'go hone'] }),
  def('start', 'camera', 'Start with my camera', 'KeyS', 'home', { modes: ['home'], exact: true, say: ['start', 'start with camera', 'start camera', 'use my camera', 'open studio'], misheard: ['start with my cameras', 'starts'] }),
  def('start', 'demo', 'Watch a demo', 'KeyT', 'home', { modes: ['home'], exact: true, say: ['watch demo', 'watch the demo', 'demo', 'show demo', 'show the demo', 'start demo', 'start the demo', 'start a demo', 'play demo', 'play the demo'], misheard: ['watch a demos', 'demos', 'watch a memo'] }),
  def('start', 'mouse', 'Use a mouse', 'KeyM', 'home', { modes: ['home'], exact: true, say: ['mouse', 'use mouse', 'use my mouse', 'use the mouse', 'start mouse', 'start with mouse', 'start with a mouse'], misheard: ['use a house'] }),

  def('calibrate', undefined, 'Calibrate', 'KeyK', 'settings', { modes: ['home', ...ANYWHERE, 'calibration'], say: ['recalibrate', 'calibrate again'], misheard: ['calibrates', 'calibrated', 'celebrate'] }),
  def('set', 'paint-mouth', 'Paint with mouth', 'Digit1', 'settings', { modes: ['settings'], say: ['use mouth', 'use my mouth'] }),
  def('set', 'paint-eyebrows', 'Paint with eyebrows', 'Digit2', 'settings', { modes: ['settings'], say: ['use eyebrows', 'use my eyebrows'] }),
  def('set', 'paint-voice', 'Paint with voice', 'Digit3', 'settings', { modes: ['settings'], say: ['use voice', 'use my voice'] }),
  def('set', 'pointer-head', 'Head pointer', 'Digit4', 'settings', { modes: ['settings'], misheard: ['head pointers'] }),
  def('set', 'pointer-system', 'System pointer', 'Digit5', 'settings', { modes: ['settings'], say: ['use mouse'], misheard: ['system pointers'] }),
  def('set', 'dwell-faster', 'Faster dwell', 'Digit6', 'settings', { modes: ['settings'], repeats: true, say: ['dwell faster'], misheard: ['faster dwelling', 'faster well'] }),
  def('set', 'dwell-slower', 'Slower dwell', 'Digit7', 'settings', { modes: ['settings'], repeats: true, say: ['dwell slower'], misheard: ['slower dwelling', 'slower well'] }),
  def('set', 'voice-device', 'Voice on device', 'Digit8', 'settings', { modes: ['settings'], say: ['voice on this device'] }),
  def('set', 'voice-cloud', 'Voice online', 'Digit9', 'settings', { modes: ['settings'], say: ['online voice'] }),
  def('set', 'voice-off', 'Voice off', 'Digit0', 'settings', { modes: ['settings'], say: ['turn voice off'], misheard: ['voice of'] }),
  def('set', 'sounds-on', 'Sounds on', 'Minus', 'settings', { modes: ['settings'], say: ['sound on'] }),
  def('set', 'sounds-off', 'Sounds off', 'Equal', 'settings', { modes: ['settings'], say: ['sound off', 'mute'], misheard: ['sounds of', 'sound of'] }),
  def('set', 'camera-on', 'Show camera', 'BracketLeft', 'settings', { modes: ['editor', 'settings'], say: ['camera on'], misheard: ['show cameras'] }),
  def('set', 'camera-off', 'Hide camera', 'BracketRight', 'settings', { modes: ['editor', 'settings'], say: ['camera off'], misheard: ['hide cameras', 'high camera', 'camera of'] }),

  def('pause', undefined, 'Pause', 'KeyP', 'topbar', { modes: ANYWHERE, say: ['pause tessel'], misheard: ['paws', 'pores', 'pose', 'pours'] }),
  def('resume', undefined, 'Resume', 'KeyP', 'paused', { modes: ['paused'], say: ['continue', 'carry on'], misheard: ['resumed', 'resumes', 'presume', 'rezoom'] }),

  def('yes', undefined, 'Yes, clear it', 'Enter', 'dialog', { modes: ['dialog'], say: ['yes', 'confirm', 'yes please', 'yes clear'], misheard: ['yeah', 'yep'] }),
  def('no', undefined, 'No, keep it', 'Escape', 'dialog', { modes: ['dialog'], say: ['no', 'cancel', 'keep it'], misheard: ['know', 'nope'] }),
];

/** Pairs that share a key, because only one of the two ever makes sense. */
export const TOGGLES: readonly (readonly [string, string])[] = [
  ['pen:down', 'pen:up'],
  ['pause', 'resume'],
];

export function commandKey(id: CommandId, arg?: string): string {
  return arg === undefined ? id : `${id}:${arg}`;
}

const BY_KEY = new Map(COMMANDS.map((c) => [commandKey(c.id, c.arg), c]));

export function findCommand(id: CommandId, arg?: string): CommandDef | undefined {
  return BY_KEY.get(commandKey(id, arg));
}

/** For code that knows the command exists, such as the button lists below. */
export function command(key: string): CommandDef {
  const found = BY_KEY.get(key);
  if (!found) throw new Error(`No command ${key}`);
  return found;
}

/** "swap coral for navy" is one command carrying both colours. */
export function swapArg(from: string, to: string): string {
  return `${from}>${to}`;
}
export function parseSwapArg(arg: string | undefined): { from: string; to: string } | null {
  const parts = arg?.split('>');
  return parts?.length === 2 ? { from: parts[0], to: parts[1] } : null;
}

// ---------------------------------------------------------------- what appears where, in order

export const RAIL: readonly string[] = [
  'paint', 'eraser',
  'fill', 'swap',
  'undo', 'redo',
  'mirror:next', 'grid:next',
  'repeat:next', 'clear',
  'gallery', 'export',
  'recentre', 'settings',
];

export const TABS: readonly string[] = ['preview:tile', 'preview:fabric', 'preview:tote', 'preview:phone', 'preview:cushion', 'preview:wallpaper'];

export const PALETTE_KEYS: readonly string[] = PALETTE.map((c) => commandKey('colour', c.name));
