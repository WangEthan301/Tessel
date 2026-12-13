import { createFraming } from '../core/head/framing';
import type { FaceSignals } from '../core/types';
import type { TrackerReply, TrackerRequest } from './tracker.worker';

export interface TrackedFrame {
  face: FaceSignals;
  /** x,y pairs from 0 to 1, for drawing the mesh over the webcam picture. Empty without a face. */
  mesh: Float32Array;
  /** performance.now() when the camera captured the frame, as near as Chrome can tell. */
  capturedAt: number;
  inferMs: number;
}

export interface TrackerOptions {
  onFrame(frame: TrackedFrame): void;
  onReady(delegate: 'GPU' | 'CPU'): void;
  onFailure(message: string): void;
  delegate?: 'GPU' | 'CPU';
  /** Also report the other head sources, for comparing them. Costs a little time on every frame. */
  compare?: boolean;
}

export interface Tracker {
  /** Starts following a playing video. Calling it again switches to a new one. */
  follow(video: HTMLVideoElement): void;
  stop(): void;
}

/** The landmark on the tip of the nose, near the middle of the face. */
const NOSE = 4;

/**
 * Feeds camera frames to the worker, one at a time. If frames arrive while it's busy, it gets the
 * newest one the moment it's free, so a slow spell costs some frames but never builds up a delay.
 */
export function createTracker({ onFrame, onReady, onFailure, delegate = 'GPU', compare = false }: TrackerOptions): Tracker {
  const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
  const send = (message: TrackerRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer);
  const url = (path: string) => new URL(path, document.baseURI).href;

  const framing = createFraming();
  let video: HTMLVideoElement | null = null;
  let callback = 0;
  let ready = false;
  let busy = false;
  let fresh: { now: number; capturedAt: number } | null = null;
  let lastAt = 0;

  worker.onmessage = ({ data }: MessageEvent<TrackerReply>) => {
    if (data.type === 'ready') {
      ready = true;
      onReady(data.delegate);
    } else {
      busy = false;
      if (data.type === 'failed') onFailure(data.message);
      else {
        framing.saw(data.mesh.length ? data.mesh[NOSE * 2] : null);
        onFrame(data);
      }
    }
    pump();
  };
  worker.onerror = (e) => onFailure(e.message || 'The face tracker could not start');

  const arrived = (now: number, meta: VideoFrameCallbackMetadata) => {
    if (!video) return;
    callback = video.requestVideoFrameCallback(arrived);
    fresh = { now, capturedAt: meta.captureTime ?? now };
    pump();
  };

  function pump() {
    if (!video || !ready || busy || !fresh || video.videoWidth === 0) return;
    const { now, capturedAt } = fresh;
    fresh = null;
    busy = true;
    // The model insists on timestamps that always increase.
    const at = Math.max(now, lastAt + 1);
    lastAt = at;
    const { videoWidth: width, videoHeight: height } = video;
    const crop = framing.next(width, height);
    createImageBitmap(video, crop.x, crop.y, crop.size, crop.size).then(
      (bitmap) => send({ type: 'frame', bitmap, crop, width, height, at, capturedAt }, [bitmap]),
      () => {
        busy = false; // the video was swapped or stopped mid-copy
      },
    );
  }

  send({ type: 'start', wasm: url('mediapipe/wasm'), model: url('mediapipe/face_landmarker.task'), delegate, compare });

  return {
    follow(source) {
      if (video) video.cancelVideoFrameCallback(callback);
      video = source;
      callback = source.requestVideoFrameCallback(arrived);
    },
    stop() {
      if (video) video.cancelVideoFrameCallback(callback);
      video = null;
      worker.terminate();
    },
  };
}
