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
const PACK: PackOptions = { langs: [LANGUAGE], processLocally: true };
/** Fetching the speech pack can hang, so after this long ask again. Asking twice doesn't fetch it twice. */
const INSTALL_TIMEOUT_MS = 5 * 60_000;
/** How long to wait after the download has failed before trying it again. */
const REFETCH_MS = 10_000;
/** Chrome can say the language isn't there when it only just arrived, so believe it the last of this many times. */
const DOUBTS = 4;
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

/**
 * Has Chrome fetch what it needs to recognise speech on this computer: about 60 MB, once. Chrome refuses
 * unless someone has just clicked or pressed a key. So call this first from a click, the moment there is
 * one; by the time the camera has been allowed, that click no longer counts.
 */
export async function fetchVoice(Recogniser = findRecogniser()): Promise<'ready' | 'needs a click' | 'failed' | 'impossible'> {
  if (!Recogniser?.available || !Recogniser.install) return 'impossible';
  try {
    const state = await Recogniser.available(PACK);
    if (state === 'available') return 'ready';
    if (state === 'unavailable') return 'impossible';
    return (await Recogniser.install(PACK)) ? 'ready' : 'failed';
  } catch (error) {
    return (error as Error | undefined)?.name === 'NotAllowedError' ? 'needs a click' : 'failed';
  }
}

export function startSpeech(options: SpeechOptions, Recogniser = findRecogniser()): Speech {
  const { source, track, onTranscript, onStatus } = options;
  let stopped = false;
  let current: Recogniser | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 0;
  let doubts = 0;
  /** Ends whatever wait is going on, early. */
  let stopWaiting = () => {};
  let biased = source === 'device' && options.phrases.length > 0;

  function finish(status: VoiceStatus) {
    stopped = true;
    onStatus(status);
  }

  /** Resolves when someone clicks or presses a key, or after `ms`. */
  function wait(ms?: number): Promise<void> {
    return new Promise((resolve) => {
      const page = globalThis as Partial<Pick<Window, 'addEventListener' | 'removeEventListener'>>;
      const done = () => {
        clearTimeout(timer);
        page.removeEventListener?.('pointerup', done, true);
        page.removeEventListener?.('keydown', done, true);
        resolve();
      };
      const timer = ms === undefined ? undefined : setTimeout(done, ms);
      page.addEventListener?.('pointerup', done, true);
      page.addEventListener?.('keydown', done, true);
      stopWaiting = done;
    });
  }

  /** True once it can start. False only if this browser can't do it at all. */
  async function prepare(): Promise<boolean> {
    if (source === 'cloud') return true;
    if (!Recogniser?.available || !Recogniser.install) return false;
    onStatus('checking');
    while (!stopped) {
      const state = await Recogniser.available(PACK);
      if (state === 'available') return true;
      if (state === 'unavailable') return false;
      if (stopped) break;
      onStatus('downloading');
      let slow: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<'failed'>((resolve) => (slow = setTimeout(() => resolve('failed'), INSTALL_TIMEOUT_MS)));
      const outcome = await Promise.race([fetchVoice(Recogniser), tooLong]);
      clearTimeout(slow);
      if (outcome === 'ready') return true;
      if (outcome === 'impossible') return false;
      if (stopped) break;
      onStatus(outcome === 'needs a click' ? 'click' : 'failed');
      await wait(outcome === 'needs a click' ? undefined : REFETCH_MS);
    }
    return false;
  }

  function begin() {
    if (!Recogniser) {
      finish('unsupported');
      return;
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
      doubts = 0;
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
      else if (error === 'language-not-supported') {
        // It never began, so it won't report having ended either.
        if (source === 'cloud' || ++doubts >= DOUBTS) finish('unavailable');
        else {
          current = null;
          recogniser.onend = null;
          clearTimeout(retry);
          retry = setTimeout(begin, 500 * 2 ** doubts);
        }
      }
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

  begin();

  return {
    stop() {
      stopped = true;
      stopWaiting();
      clearTimeout(retry);
      current?.abort();
      current = null;
    },
  };
}
