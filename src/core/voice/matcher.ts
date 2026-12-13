import { COMMANDS, commandKey, findCommand, swapArg, type CommandDef, type Mode } from '../commands';
import type { CommandId, Tuning } from '../types';
import { likeness, normalise, similarity, sounded, type Likeness, type Sounded } from './text';

/**
 * Works out whether something said was a command.
 *
 * The microphone stays live while people talk to each other, so a command only counts when it is the
 * whole of what was said. When in doubt nothing happens: saying a command again is easy, and noticing
 * and undoing the wrong one is not.
 */

export interface Matched {
  id: CommandId;
  arg?: string;
  label: string;
}

export type MatchResult =
  | { kind: 'commands'; commands: Matched[]; exact: boolean }
  /** Short and close to something, but not close enough. `nearest` is that command's label. */
  | { kind: 'unclear'; nearest: string }
  /** Speech that isn't addressed to Tessel. */
  | { kind: 'talk' }
  /** Empty, or only fillers. */
  | { kind: 'nothing' };

export interface Matcher {
  /** For a finished utterance. Guesses are ordered best first. */
  match(texts: readonly string[], mode: Mode): MatchResult;
  /** For one that may still grow. Null unless more words couldn't change the meaning. */
  early(texts: readonly string[], mode: Mode): MatchResult | null;
}

const TESSEL = ['tessel', 'tassel', 'tassle', 'tessell', 'tessle', 'tesla'];
const BEFORE = new Set(['um', 'uh', 'er', 'erm', 'ah', 'oh', 'ok', 'okay', 'hey', 'please', ...TESSEL]);
const AFTER = new Set(['please', ...TESSEL]);
/** Often how ordinary talk begins too, so only dropped when a phrase is all that follows. */
const LEADING = new Set(['now', 'and', 'then', 'so']);

/**
 * Everyday words a letter or two away from the words of a command. The recogniser knows them well, so
 * hearing one means it was said: "black" is someone asking for black, not "back", and "exported" is
 * someone describing what just happened.
 */
const ORDINARY = new Set(
  (
    'a and do found get have if in leave my no not of open or that the this to under we ' +
    'beggar black class clean cleared closed closer closes closet clues coal collar conform contain ' +
    'dream ease eyes lose moral must oral pack pint plump point print read red rest roast ski soap step strings willow ' +
    'centered centers central century confirmed continued continues designs downloaded downloads enter erased expect expired expiry exported ' +
    'live paused pauses phones recent recently repeated saved setup sitting stops'
  ).split(' '),
);

/**
 * What people say between things. When the recogniser's best guess is one of these, its other guesses
 * don't count: "great" must not change the grid because "grid" was second on the list.
 */
const REPLIES = new Set('great good right nice cool well yeah yep yes no thanks thank you what wait see look there here like this that it is'.split(' '));

const MOST_IN_A_CHAIN = 4;
const MOST_WORDS_FOR_SIMILAR = 5;
const MOST_WORDS_FOR_UNCLEAR = 3;
const UNCLEAR_MIN = 0.55;
const WORD_MIN = 0.5;

/** How close is close enough. */
type Closeness = Pick<Tuning, 'fuzzyMin' | 'fuzzyMargin'>;

interface Entry {
  command: CommandDef;
  misheard: boolean;
}

/** Everything that can be said in one mode. */
interface Grammar {
  entries: ReadonlyMap<string, Entry>;
  phrases: readonly { command: CommandDef; sound: Sounded }[];
  mostWords: number;
  /** "swap coral for navy", capturing the verb and the two colours. The first colour may be missing. */
  swap: RegExp | null;
  /** Anything that could be the beginning of that. */
  swapBegun: RegExp | null;
}

/** An utterance taken word for word. No commands means it was understood but makes no sense. */
interface Reading {
  commands: Matched[];
  misheard: number;
  /** Put together from parts, rather than being a phrase as it stands. */
  pieced?: boolean;
}

const grammars = new Map<Mode, Grammar>();

function grammarFor(mode: Mode): Grammar {
  const known = grammars.get(mode);
  if (known) return known;
  const commands = COMMANDS.filter((c) => c.modes.includes(mode));
  const entries = new Map<string, Entry>();
  for (const command of commands) for (const text of command.misheard) entries.set(normalise(text), { command, misheard: true });
  for (const command of commands) for (const text of [command.label, ...command.say]) entries.set(normalise(text), { command, misheard: false });

  const textsOf = (id: CommandId) => [...entries].filter(([, e]) => e.command.id === id).map(([text]) => text);
  const verb = `(${[...textsOf('swap'), 'change', 'replace'].join('|')})`;
  const colour = `(${textsOf('colour').join('|')})`;
  const canSwap = commands.some((c) => c.id === 'swap');
  const grammar: Grammar = {
    entries,
    phrases: [...entries].filter(([, e]) => !e.misheard).map(([text, { command }]) => ({ command, sound: sounded(text) })),
    mostWords: Math.max(...[...entries.keys()].map((text) => text.split(' ').length)),
    swap: canSwap ? new RegExp(`^${verb}(?: ${colour})?(?: (?:for|with|to|into|and|4|2))? ${colour}$`) : null,
    swapBegun: canSwap ? new RegExp(`^${verb}(?: ${colour})?$`) : null,
  };
  grammars.set(mode, grammar);
  return grammar;
}

/** For telling the recogniser what to expect. */
export function phrasesFor(mode: Mode): string[] {
  return grammarFor(mode).phrases.map((p) => p.sound.text);
}

export function createMatcher(tuning: () => Closeness): Matcher {
  return {
    match(texts, mode) {
      const heard = texts.map((text) => withoutFillers(normalise(text)));
      if (!heard[0]) return { kind: 'nothing' };
      const guesses = heard[0].split(' ').every((word) => REPLIES.has(word)) ? [heard[0]] : heard;
      const grammar = grammarFor(mode);
      return exactly(guesses, grammar) ?? similar(guesses, grammar, tuning());
    },

    early(texts, mode) {
      const text = withoutFillers(normalise(texts[0] ?? ''));
      const grammar = grammarFor(mode);
      // Mishearings wait for the finished utterance. Plenty of sentences start with "tell" or "all of".
      if (read(text, grammar)?.misheard) return null;
      const result = exactly([text], grammar);
      return result?.kind === 'commands' && !couldChange(text, result.commands, grammar) ? result : null;
    },
  };
}

function exactly(guesses: readonly string[], grammar: Grammar): MatchResult | null {
  let best: (Reading & { guess: string }) | null = null;
  for (const guess of guesses) {
    const reading = read(guess, grammar);
    if (reading && (!best || reading.misheard < best.misheard)) best = { ...reading, guess };
  }
  if (!best) return null;
  if (best.commands.length === 0) return { kind: 'unclear', nearest: labelOf('swap') };
  if (best.pieced) {
    const whole = oneSlipFrom(best.guess, grammar);
    if (whole && !sameCommands([matched(whole)], best.commands)) return { kind: 'unclear', nearest: whole.label };
  }
  return { kind: 'commands', commands: best.commands, exact: true };
}

/** "Single tale" could be two commands, but it is more likely to be "single tile" misheard. */
function oneSlipFrom(text: string, grammar: Grammar): CommandDef | undefined {
  const heard = sounded(text);
  return grammar.phrases.find(({ sound }) => Math.abs(sound.text.length - text.length) <= 1 && likeness(heard, sound).edits === 1)?.command;
}

function withoutFillers(text: string): string {
  const words = text.split(' ');
  while (words.length > 0 && BEFORE.has(words[0])) words.shift();
  while (words.length > 0 && AFTER.has(words[words.length - 1])) words.pop();
  return words.join(' ');
}

function withoutLeading(text: string): string {
  const words = text.split(' ');
  while (words.length > 1 && (LEADING.has(words[0]) || BEFORE.has(words[0]))) words.shift();
  return words.join(' ');
}

function read(text: string, grammar: Grammar): Reading | null {
  const entry = grammar.entries.get(text);
  if (entry) return { commands: [matched(entry.command)], misheard: entry.misheard ? 1 : 0 };
  return readSwap(text, grammar) ?? readChain(text, grammar) ?? readAfterLeading(text, grammar);
}

function readAfterLeading(text: string, grammar: Grammar): Reading | null {
  const entry = grammar.entries.get(withoutLeading(text));
  return entry && !entry.misheard ? { commands: [matched(entry.command)], misheard: 0, pieced: true } : null;
}

function readSwap(text: string, grammar: Grammar): Reading | null {
  const found = grammar.swap?.exec(text);
  if (!found) return null;
  const [, verb, first, second] = found;
  if (!first) return readChain(`${verb} ${second}`, grammar); // "swap for navy"
  const parts = [verb, first, second].map((part) => grammar.entries.get(part));
  const misheard = parts.filter((part) => part?.misheard).length;
  const [from, to] = [parts[1]?.command.arg ?? '', parts[2]?.command.arg ?? ''];
  if (from === to) return { commands: [], misheard };
  return { commands: [{ id: 'swap', arg: swapArg(from, to), label: `${labelOf('swap')} ${from} for ${to}` }], misheard };
}

/** Several commands in one breath: "mirror both, teal". */
function readChain(text: string, grammar: Grammar): Reading | null {
  const pieces = split(text.split(' '), 0, MOST_IN_A_CHAIN, 1, grammar);
  if (!pieces) return null;
  const commands = pieces.map((piece) => matched(piece.command));
  // "Yeah, no" means no, but not clearly enough to act on.
  if (commands.some((c) => c.id === 'yes') && commands.some((c) => c.id === 'no')) return null;
  return { commands, misheard: pieces.filter((piece) => piece.misheard).length, pieced: true };
}

/**
 * Accounts for every word from `at` on, or gives null. Only one piece may be a mishearing, because
 * ordinary words such as "tell", "all of" and "deal" are on those lists and often come together.
 */
function split(words: readonly string[], at: number, piecesLeft: number, misheardLeft: number, grammar: Grammar): Entry[] | null {
  if (at === words.length) return [];
  if (piecesLeft === 0) return null;
  for (let end = Math.min(words.length, at + grammar.mostWords); end > at; end--) {
    const entry = grammar.entries.get(words.slice(at, end).join(' '));
    if (!entry || (entry.misheard && misheardLeft === 0)) continue;
    const rest = split(words, end, piecesLeft - 1, entry.misheard ? misheardLeft - 1 : misheardLeft, grammar);
    if (rest) return [entry, ...rest];
  }
  return null;
}

/** Whether carrying on could turn what was said so far into something else, as "both" does to "mirror". */
function couldChange(text: string, commands: readonly Matched[], grammar: Grammar): boolean {
  if (grammar.swapBegun?.test(withoutLeading(text))) return true;
  const words = text.split(' ');
  return words.some((_, i) => {
    const before = words.slice(0, i).map((word) => `${word} `).join('');
    const begun = `${words.slice(i).join(' ')} `;
    return grammar.phrases.some(({ sound }) => {
      if (!sound.text.startsWith(begun)) return false;
      const longer = read(before + sound.text, grammar);
      return longer !== null && !sameCommands(commands, longer.commands.slice(0, commands.length));
    });
  });
}

function similar(guesses: readonly string[], grammar: Grammar, { fuzzyMin, fuzzyMargin }: Closeness): MatchResult {
  if (wordCount(guesses[0]) > MOST_WORDS_FOR_SIMILAR) return { kind: 'talk' };
  const closest = new Map<CommandDef, Likeness & { guess: string; phrase: string }>();
  for (const guess of new Set(guesses)) {
    if (!guess || wordCount(guess) > MOST_WORDS_FOR_SIMILAR) continue;
    const heard = sounded(guess);
    for (const { command, sound } of grammar.phrases) {
      // Skipped for speed: with one over twice as long as the other, they can't be close enough.
      if (guess.length > 2 * sound.text.length || sound.text.length > 2 * guess.length) continue;
      const found = likeness(heard, sound);
      const before = closest.get(command);
      if (!before || found.score > before.score) closest.set(command, { ...found, guess, phrase: sound.text });
    }
  }
  const [best, ...others] = [...closest].sort(([, a], [, b]) => b.score - a.score);
  if (!best) return { kind: 'talk' };
  const [command, { score, edits, guess, phrase }] = best;
  const clear =
    score >= fuzzyMin &&
    others.every(([, other]) => score - other.score >= fuzzyMargin && edits < other.edits) &&
    !command.exact &&
    couldMean(guess, phrase) &&
    couldMean(guesses[0], phrase);
  if (clear) return { kind: 'commands', commands: [matched(command)], exact: false };
  if (wordCount(guesses[0]) <= MOST_WORDS_FOR_UNCLEAR && score >= UNCLEAR_MIN) return { kind: 'unclear', nearest: command.label };
  return { kind: 'talk' };
}

/** Whether the words that differ could each be a slip, rather than something else that was said. */
function couldMean(guess: string, phrase: string): boolean {
  const heard = guess.split(' ');
  const expected = phrase.split(' ');
  return heard.every((word, i) => {
    if (expected.includes(word)) return true;
    // A different number is a different request, never a near miss: "grid 32" doesn't mean "grid 12".
    if (ORDINARY.has(word) || /\d/.test(word)) return false;
    // Most of a long phrase can match while one word is plainly another: "teal everything", "clear everything".
    return heard.length !== expected.length || similarity(word, expected[i]) >= WORD_MIN;
  });
}

function wordCount(text: string): number {
  return text.split(' ').length;
}

function matched({ id, arg, label }: CommandDef): Matched {
  return { id, arg, label };
}

function sameCommands(a: readonly Matched[], b: readonly Matched[]): boolean {
  return a.length === b.length && a.every((c, i) => commandKey(c.id, c.arg) === commandKey(b[i].id, b[i].arg));
}

function labelOf(id: CommandId): string {
  return findCommand(id)?.label ?? '';
}
