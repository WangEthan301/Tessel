import type { CameraStatus } from '../app/contract';

export interface Opened {
  stream: MediaStream | null;
  /** Why there isn't one. Null when there is. */
  problem: Extract<CameraStatus, 'blocked' | 'missing' | 'busy' | 'failed'> | null;
}

export interface Devices {
  camera: Promise<Opened>;
  microphone: Promise<Opened>;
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
 *
 * Someone who has only ever allowed the camera gets it straight away, with the microphone asked for
 * afterwards. Their prompt could stay up for good, if there is nobody there who can click on it.
 */
export async function openDevices(want: { video: boolean; audio: boolean }): Promise<Devices> {
  const cameraOnly = (await allowed('camera')) && !(await allowed('microphone'));
  if (want.video && want.audio && !cameraOnly) {
    try {
      const both = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: AUDIO });
      const opened = (tracks: MediaStreamTrack[]) => Promise.resolve({ stream: new MediaStream(tracks), problem: null });
      return { camera: opened(both.getVideoTracks()), microphone: opened(both.getAudioTracks()) };
    } catch {
      // One of them is the trouble. Find out which.
    }
  }
  const camera = want.video ? open({ video: VIDEO }) : NOTHING;
  return { camera, microphone: camera.then(() => (want.audio ? open({ audio: AUDIO }) : NOTHING)) };
}

const NOTHING: Promise<Opened> = Promise.resolve({ stream: null, problem: 'missing' });

async function allowed(name: 'camera' | 'microphone'): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: name as PermissionName })).state === 'granted';
  } catch {
    return false;
  }
}

async function open(want: MediaStreamConstraints): Promise<Opened> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia(want), problem: null };
  } catch (error) {
    return { stream: null, problem: reason(error) };
  }
}

function reason(error: unknown): Opened['problem'] {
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
