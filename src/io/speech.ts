import type { VoiceStatus } from '../app/contract';
import type { Transcript } from '../core/types';

/**
 * Chrome's speech recognition, kept running for as long as it's wanted.
 *
 * With `source: 'device'` everything stays on this computer. If that isn't possible it says so and stops.
 * It never switches to Google's servers by itself; only the person can choose that.
 */

export interface SpeechOptions {
  source: 'device' | 'cloud';
  /** The microphone Tessel already has open, so there is nothing more to allow. */
  track: MediaStreamTrack | null;
  /** What people are likely to say, to nudge the recogniser towards it. */
  phrases: readonly string[];
  onTranscript(transcript: Transcript): void;
  onStatus(status: VoiceStatus): void;
}

export interface Speech {
  stop(): void;
}

const LANGUAGE = 'en-US';
/** Fetching the speech pack can hang for ever in browsers that don't provide it. */
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const BOOST = 4;
/** Chrome ends a session every so often. If one lasted this long, that was normal, so start again at once. */
const HEALTHY_MS = 1000;
const MAX_DELAY_MS = 5000;

/** Utterance numbers carry on from one session to the next, and from one recogniser to another, so no two are the same. */
let firstId = 0;

// The parts of the API used here; TypeScript doesn't know the newer ones yet.
interface Result {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { readonly transcript: string };
}
interface ResultEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: Result };
}
interface Recogniser {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  phrases?: unknown[];
  onstart: (() => void) | null;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  abort(): void;
}
interface PackOptions {
  langs: string[];
  processLocally: boolean;
}
export interface RecogniserClass {
  new (): Recogniser;
  available?(options: PackOptions): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  install?(options: PackOptions): Promise<boolean>;
}

export function findRecogniser(scope: object = globalThis): RecogniserClass | null {
  const found = scope as { SpeechRecognition?: RecogniserClass; webkitSpeechRecognition?: RecogniserClass };
  return found.SpeechRecognition ?? found.webkitSpeechRecognition ?? null;
}

export function startSpeech(options: SpeechOptions, Recogniser = findRecogniser()): Speech {
  const { source, track, onTranscript, onStatus } = options;
  let stopped = false;
  let current: Recogniser | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 0;
  let biased = source === 'device' && options.phrases.length > 0;

  function finish(status: VoiceStatus) {
    stopped = true;
    onStatus(status);
  }

  async function prepare(): Promise<boolean> {
    if (!Recogniser) return false;
    if (source === 'cloud') return true;
    if (!Recogniser.available || !Recogniser.install) return false;
    const pack = { langs: [LANGUAGE], processLocally: true };
    onStatus('checking');
    const state = await Recogniser.available(pack);
    if (state === 'available') return true;
    if (state === 'unavailable') return false;
    if (!stopped) onStatus('downloading');
    const gaveUp = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), INSTALL_TIMEOUT_MS));
    return Promise.race([Recogniser.install(pack), gaveUp]);
  }

  function listen() {
    if (stopped || !Recogniser) return;
    const recogniser = new Recogniser();
    current = recogniser;
    recogniser.lang = LANGUAGE;
    recogniser.continuous = true;
    recogniser.interimResults = true;
    recogniser.maxAlternatives = 5;
    if (source === 'device') recogniser.processLocally = true;
    if (biased) bias(recogniser);

    const began = Date.now();
    const first = firstId;
    recogniser.onstart = () => onStatus('listening');
    recogniser.onresult = ({ resultIndex, results }) => {
      if (stopped) return;
      firstId = Math.max(firstId, first + results.length);
      // Finished results each stand alone. Chrome may split what is still being said across several
      // unfinished ones, so those are joined and reported as one utterance.
      let unfinished = results.length;
      for (let i = results.length - 1; i >= 0 && !results[i].isFinal; i--) unfinished = i;
      for (let i = resultIndex; i < unfinished; i++) {
        const texts = Array.from({ length: results[i].length }, (_, n) => results[i][n].transcript.trim());
        onTranscript({ utterance: first + i, texts, final: true });
      }
      if (unfinished < results.length) {
        let text = '';
        for (let i = unfinished; i < results.length; i++) text += results[i][0].transcript;
        onTranscript({ utterance: first + unfinished, texts: [text.trim()], final: false });
      }
    };
    recogniser.onerror = ({ error }) => {
      if (stopped) return;
      if (error === 'phrases-not-supported') {
        biased = false;
        delay = 0;
      } else if (error === 'not-allowed' || error === 'service-not-allowed') finish('blocked');
      else if (error === 'language-not-supported') finish('unavailable');
      else if (error === 'audio-capture') finish('missing');
      else if (error === 'network') onStatus('failed'); // keeps trying: the connection may come back
      // no-speech and aborted are part of normal life
    };
    recogniser.onend = () => {
      if (current === recogniser) current = null;
      if (stopped) return;
      delay = Date.now() - began >= HEALTHY_MS ? 0 : Math.min(MAX_DELAY_MS, Math.max(250, delay * 2));
      retry = setTimeout(listen, delay);
    };

    try {
      if (track) recogniser.start(track);
      else recogniser.start();
    } catch {
      try {
        recogniser.start(); // older versions don't take a track
      } catch {
        finish('failed');
      }
    }
  }

  function bias(recogniser: Recogniser) {
    const Phrase = (globalThis as { SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown }).SpeechRecognitionPhrase;
    if (!Phrase || !('phrases' in recogniser)) return;
    try {
      recogniser.phrases = options.phrases.map((phrase) => new Phrase(phrase, BOOST));
    } catch {
      biased = false;
    }
  }

  prepare().then(
    (ready) => {
      if (stopped) return;
      if (ready) listen();
      else finish('unavailable');
    },
    () => {
      if (!stopped) finish('unavailable');
    },
  );

  return {
    stop() {
      stopped = true;
      clearTimeout(retry);
      current?.abort();
      current = null;
    },
  };
}
