import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { VoiceStatus } from '../../src/app/contract';
import type { Transcript } from '../../src/core/types';
import { fetchVoice, startSpeech, type RecogniserClass, type SpeechOptions } from '../../src/io/speech';

/** A stand-in for Chrome's recogniser that the test drives by hand. */
class Fake {
  static all: Fake[] = [];
  static state = 'available';
  static available = async () => Fake.state;
  static install: () => Promise<boolean> = async () => true;
  processLocally = false;
  phrases: unknown[] = [];
  started: unknown[] | null = null;
  aborted = false;
  onstart: (() => void) | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    Fake.all.push(this);
  }
  start(...args: unknown[]) {
    this.started = args;
    this.onstart?.();
  }
  abort() {
    this.aborted = true;
  }
  /** What Chrome would report: every result so far, each a list of guesses. */
  hear(from: number, ...results: [guesses: string[], final: boolean][]) {
    const list = results.map(([guesses, isFinal]) => Object.assign(guesses.map((transcript) => ({ transcript })), { isFinal }));
    this.onresult?.({ resultIndex: from, results: list });
  }
}

const track = {} as MediaStreamTrack;
let heard: Transcript[];
let states: VoiceStatus[];
const listen = (options: Partial<SpeechOptions> = {}) =>
  startSpeech(
    { source: 'device', track, phrases: ['teal', 'mirror both'], onTranscript: (t) => heard.push(t), onStatus: (s) => states.push(s), ...options },
    Fake as unknown as RecogniserClass,
  );
const settle = () => vi.advanceTimersByTimeAsync(0);
const last = () => Fake.all[Fake.all.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  Fake.all = [];
  Fake.state = 'available';
  Fake.install = async () => true;
  heard = [];
  states = [];
});
afterEach(() => void vi.useRealTimers());

describe('on this computer', () => {
  test('never sends anything away: local processing is set before it starts', async () => {
    listen();
    await settle();
    expect(last().processLocally).toBe(true);
    expect(last().started).toEqual([track]);
    expect(states).toEqual(['checking', 'listening']);
  });

  test('fetches the speech pack first if it has to', async () => {
    Fake.state = 'downloadable';
    let done = (_: boolean) => {};
    Fake.install = () => new Promise((resolve) => (done = resolve));
    listen();
    await settle();
    expect(states).toEqual(['checking', 'downloading']);
    expect(Fake.all).toEqual([]);
    done(true);
    await settle();
    expect(states).toEqual(['checking', 'downloading', 'listening']);
  });

  test('says so, rather than quietly using the cloud, when it cannot', async () => {
    Fake.state = 'unavailable';
    listen();
    await settle();
    expect(states).toEqual(['checking', 'unavailable']);
    expect(Fake.all).toEqual([]);
  });

  test('owns up to a download that never finishes, and asks again', async () => {
    Fake.state = 'downloadable';
    let asked = 0;
    Fake.install = () => new Promise(() => void asked++);
    listen();
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10);
    expect(states[states.length - 1]).toBe('failed');
    Fake.state = 'available'; // it got there in the end
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toBe(1);
    expect(states[states.length - 1]).toBe('listening');
  });

  test('tries a failed download again by itself', async () => {
    Fake.state = 'downloadable';
    const answers = [false, false, true];
    Fake.install = async () => answers.shift()!;
    listen();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(answers).toEqual([]);
    expect(states[states.length - 1]).toBe('listening');
  });

  test('says so in a browser that has no recogniser at all', () => {
    startSpeech({ source: 'device', track, phrases: [], onTranscript: () => {}, onStatus: (s) => states.push(s) }, null);
    expect(states).toEqual(['unsupported']);
  });

  test('when Chrome will not fetch it without a click, says so and takes the next one', async () => {
    Fake.state = 'downloadable';
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
    let clicked = false;
    Fake.install = async () => {
      if (!clicked) throw Object.assign(new Error('Requires handling a user gesture'), { name: 'NotAllowedError' });
      return true;
    };
    listen();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(states).toEqual(['checking', 'downloading', 'click']);
    clicked = true;
    page.dispatchEvent(new Event('pointerup'));
    await settle();
    expect(states.slice(3)).toEqual(['downloading', 'listening']);
    vi.unstubAllGlobals();
  });

  test('can have it fetched from a click, before there is a microphone', async () => {
    const fetch = () => fetchVoice(Fake as unknown as RecogniserClass);
    expect(await fetch()).toBe('ready');
    Fake.state = 'downloadable';
    expect(await fetch()).toBe('ready');
    Fake.install = async () => false;
    expect(await fetch()).toBe('failed');
    Fake.install = async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); };
    expect(await fetch()).toBe('needs a click');
    Fake.state = 'unavailable';
    expect(await fetch()).toBe('impossible');
    expect(await fetchVoice(null)).toBe('impossible');
  });

  test('believes it when Chrome says the language is missing, but not the first time', async () => {
    listen();
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(10_000);
      last().onerror?.({ error: 'language-not-supported' });
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(Fake.all).toHaveLength(4);
    expect(states[states.length - 1]).toBe('listening');
    last().onerror?.({ error: 'language-not-supported' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(Fake.all).toHaveLength(4);
    expect(states[states.length - 1]).toBe('unavailable');
  });

  test('carries on without a phrase list if the model does not take one', async () => {
    listen();
    await settle();
    last().onerror?.({ error: 'phrases-not-supported' });
    last().onend?.();
    await vi.advanceTimersByTimeAsync(300);
    expect(Fake.all).toHaveLength(2);
    expect(last().phrases).toEqual([]);
  });
});

describe('what was said', () => {
  test('finished results come with every guess, unfinished ones are joined up', async () => {
    listen();
    await settle();
    last().hear(0, [['mirror'], false], [[' both'], false]);
    last().hear(0, [['mirror both', 'mirror boats'], true]);
    last().hear(1, [['mirror both'], true], [['teal'], false]);
    expect(heard).toEqual([
      { utterance: 0, texts: ['mirror both'], final: false },
      { utterance: 0, texts: ['mirror both', 'mirror boats'], final: true },
      { utterance: 1, texts: ['teal'], final: false },
    ]);
  });

  test('utterance numbers are never reused, even after Chrome ends the session', async () => {
    listen();
    await settle();
    last().hear(0, [['teal'], true]);
    await vi.advanceTimersByTimeAsync(60_000);
    last().onend?.();
    await vi.advanceTimersByTimeAsync(1);
    last().hear(0, [['coral'], true]);
    expect(new Set(heard.map((h) => h.utterance)).size).toBe(2);
    // Nor when they choose another recogniser.
    listen();
    await settle();
    last().hear(0, [['navy'], true]);
    expect(new Set(heard.map((h) => h.utterance)).size).toBe(3);
  });
});

describe('staying on', () => {
  test('starts again at once after a normal session, and backs off if it keeps failing', async () => {
    listen();
    await settle();
    await vi.advanceTimersByTimeAsync(20_000);
    last().onend?.();
    await vi.advanceTimersByTimeAsync(1);
    expect(Fake.all).toHaveLength(2);
    for (let i = 0; i < 8; i++) {
      last().onerror?.({ error: 'network' });
      last().onend?.();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(Fake.all.length).toBeLessThan(5);
  });

  test('stops for good when the microphone is refused, and when asked to', async () => {
    listen();
    await settle();
    last().onerror?.({ error: 'not-allowed' });
    last().onend?.();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(Fake.all).toHaveLength(1);
    expect(states[states.length - 1]).toBe('blocked');

    const speech = listen();
    await settle();
    speech.stop();
    expect(last().aborted).toBe(true);
    last().onend?.();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(Fake.all).toHaveLength(2);
  });
});
