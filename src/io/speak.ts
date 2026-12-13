/**
 * Reads something aloud, with a voice that runs on this computer. Some of Chrome's voices are spoken by
 * Google's servers; those are never used. `onChange` says when it starts and stops, so that Tessel
 * doesn't listen to itself.
 */
export function speak(text: string, onChange: (speaking: boolean) => void): void {
  const synth = globalThis.speechSynthesis;
  const voice = synth?.getVoices().find((v) => v.localService && v.lang.startsWith('en'));
  if (!voice) return;
  synth.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.voice = voice;
  words.rate = 1.05;
  words.onstart = () => onChange(true);
  words.onend = words.onerror = () => onChange(false);
  synth.speak(words);
}

/** The list of voices loads in the background, so ask for it before it's needed. */
export function prepareVoices(): void {
  globalThis.speechSynthesis?.getVoices();
}
