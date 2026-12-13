/** How often loudness is reported. Short enough to catch the start of a word within a syllable. */
const EVERY_MS = 20;
const SILENCE_DB = -100;

export interface Mic {
  readonly track: MediaStreamTrack;
  stop(): void;
}

/**
 * Reports how loud the microphone is, and nothing else. Call it only once the stream is live: Chrome lets
 * a page that is already using the microphone run audio without a click, and a context made any earlier
 * would stay silent for someone who can't click.
 */
export function openMic(stream: MediaStream, onLevel: (db: number) => void): Mic {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const source = context.createMediaStreamSource(stream);
  // Only the band voices live in, so rumble and hiss don't count.
  const low = new BiquadFilterNode(context, { type: 'highpass', frequency: 150 });
  const high = new BiquadFilterNode(context, { type: 'lowpass', frequency: 3500 });
  const analyser = new AnalyserNode(context, { fftSize: 2048 });
  source.connect(low).connect(high).connect(analyser);

  const samples = new Float32Array(analyser.fftSize);
  let before = context.currentTime;
  const timer = setInterval(() => {
    if (context.state !== 'running') {
      void context.resume();
      return; // saying nothing is right: the engine then knows there is no microphone to rely on
    }
    const now = context.currentTime;
    const fresh = Math.min(samples.length, Math.max(256, Math.round((now - before) * context.sampleRate)));
    before = now;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = samples.length - fresh; i < samples.length; i++) sum += samples[i] * samples[i];
    const db = 10 * Math.log10(sum / fresh);
    onLevel(Math.max(SILENCE_DB, db));
  }, EVERY_MS);

  return {
    track: stream.getAudioTracks()[0],
    stop() {
      clearInterval(timer);
      void context.close();
      for (const track of stream.getTracks()) track.stop();
    },
  };
}
