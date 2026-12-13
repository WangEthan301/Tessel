import { createFraming, type Crop } from '../core/head/framing';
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
  /** It won't recover by itself. Called at most once; stop it and make another. */
  onFailure(message: string): void;
  delegate?: 'GPU' | 'CPU';
}

export interface Tracker {
  /** Starts following a playing video. Calling it again switches to a new one. */
  follow(video: HTMLVideoElement): void;
  /** Also report the other head sources, for comparing them. Costs a little time on every frame. */
  compare(on: boolean): void;
  stop(): void;
}

/** The landmark on the tip of the nose, near the middle of the face. */
const NOSE = 4;
/** This many pictures refused in a row, or an answer this long in coming, means it has broken for good. */
const REFUSALS = 5;
const NO_ANSWER_MS = 3000;
/** The first answer can take a good while, because that's when the graphics code is compiled. */
const NO_FIRST_ANSWER_MS = 20_000;

/**
 * Feeds camera frames to the worker, one at a time. If frames arrive while it's busy, it gets the
 * newest one the moment it's free, so a slow spell costs some frames but never builds up a delay.
 */
export function createTracker({ onFrame, onReady, onFailure, delegate = 'GPU' }: TrackerOptions): Tracker {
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
  let sentAt = 0;
  let answered = false;
  let refused = 0;
  let failed = false;

  function fail(message: string) {
    if (failed) return;
    failed = true;
    onFailure(message);
  }

  worker.onmessage = ({ data }: MessageEvent<TrackerReply>) => {
    if (data.type === 'ready') {
      ready = true;
      onReady(data.delegate);
    } else {
      busy = false;
      if (data.type === 'failed') fail(data.message);
      else {
        answered = true;
        framing.saw(data.mesh.length ? data.mesh[NOSE * 2] : null);
        onFrame(data);
      }
    }
    pump();
  };
  worker.onerror = (e) => fail(e.message || 'The face tracker could not start');

  const arrived = (now: number, meta: VideoFrameCallbackMetadata) => {
    if (!video) return;
    callback = video.requestVideoFrameCallback(arrived);
    fresh = { now, capturedAt: meta.captureTime ?? now };
    if (busy && now - sentAt > (answered ? NO_ANSWER_MS : NO_FIRST_ANSWER_MS)) fail('The face tracker stopped answering');
    pump();
  };

  function pump() {
    if (!video || !ready || busy || failed || !fresh || video.videoWidth === 0) return;
    const { now, capturedAt } = fresh;
    fresh = null;
    busy = true;
    // The model insists on timestamps that always increase.
    const at = Math.max(now, lastAt + 1);
    lastAt = at;
    sentAt = performance.now();
    const { videoWidth: width, videoHeight: height } = video;
    const crop = framing.next(width, height);
    cut(video, crop).then(
      (bitmap) => {
        refused = 0;
        send({ type: 'frame', bitmap, crop, width, height, at, capturedAt }, [bitmap]);
      },
      () => {
        // Now and then this is only the video being swapped or stopped mid-copy.
        busy = false;
        if (video && ++refused >= REFUSALS) fail('The camera picture could not be read');
      },
    );
  }

  send({ type: 'start', wasm: url('mediapipe/wasm'), model: url('mediapipe/face_landmarker.task'), delegate });

  return {
    follow(source) {
      if (video) video.cancelVideoFrameCallback(callback);
      video = source;
      callback = source.requestVideoFrameCallback(arrived);
    },
    compare(on) {
      send({ type: 'compare', on });
    },
    stop() {
      if (video) video.cancelVideoFrameCallback(callback);
      video = null;
      worker.terminate();
    },
  };
}

/** Once a graphics driver has restarted, Chrome won't copy from the video any more, but will from a frame of it. */
async function cut(video: HTMLVideoElement, { x, y, size }: Crop): Promise<ImageBitmap> {
  const frame = new VideoFrame(video);
  try {
    return await createImageBitmap(frame, x, y, size, size);
  } finally {
    frame.close();
  }
}
