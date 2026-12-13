import type { CameraStatus } from '../app/contract';

export interface Devices {
  video: MediaStream | null;
  audio: MediaStream | null;
  camera: CameraStatus;
  microphone: 'live' | 'blocked' | 'missing' | 'failed';
}

const VIDEO: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' };
/**
 * Echo cancellation keeps Tessel's own sounds, and a call's, out of the voice detector. Automatic gain is
 * off because it turns a quiet room up until it looks like someone is speaking.
 */
const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: false };

/**
 * Asks for the camera and microphone together, so there is one permission prompt to answer rather than
 * two. If that fails, tries each alone: no microphone is no reason to lose the camera.
 */
export async function openDevices(want: { video: boolean; audio: boolean }): Promise<Devices> {
  try {
    if (!want.video || !want.audio) throw new Error('only one to ask for');
    const both = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: AUDIO });
    return { video: new MediaStream(both.getVideoTracks()), audio: new MediaStream(both.getAudioTracks()), camera: 'starting', microphone: 'live' };
  } catch {
    const video = want.video ? await open({ video: VIDEO }) : NOTHING;
    const audio = want.audio ? await open({ audio: AUDIO }) : NOTHING;
    return {
      video: video.stream,
      audio: audio.stream,
      camera: video.stream ? 'starting' : video.problem,
      microphone: audio.stream ? 'live' : audio.problem === 'busy' ? 'failed' : audio.problem,
    };
  }
}

type Attempt = { stream: MediaStream | null; problem: 'blocked' | 'missing' | 'busy' | 'failed' };
const NOTHING: Attempt = { stream: null, problem: 'missing' };

async function open(want: MediaStreamConstraints): Promise<Attempt> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia(want), problem: 'failed' };
  } catch (error) {
    return { stream: null, problem: reason(error) };
  }
}

function reason(error: unknown): 'blocked' | 'missing' | 'busy' | 'failed' {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'blocked';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'failed';
  }
}
