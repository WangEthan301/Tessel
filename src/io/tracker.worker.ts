import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Crop } from '../core/head/framing';
import { fitHead, quatFromMatrix, UPPER_FACE } from '../core/head/rotationFit';
import type { FaceSignals, Quat } from '../core/types';

/**
 * Runs the face model off the main thread, so a slow frame never makes the cursor stutter. Frames
 * come in, a handful of numbers go out, and the picture itself is dropped straight away.
 */

export type TrackerRequest =
  | { type: 'start'; wasm: string; model: string; delegate: 'GPU' | 'CPU' }
  /** Whether to send the other ways of following a head along too. */
  | { type: 'compare'; on: boolean }
  /** `bitmap` is just the `crop` square out of a `width` by `height` picture. */
  | { type: 'frame'; bitmap: ImageBitmap; crop: Crop; width: number; height: number; at: number; capturedAt: number };

export type TrackerReply =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'failed'; message: string }
  /** `mesh` is x,y pairs from 0 to 1 across the whole picture, for the overlay. Empty without a face. */
  | { type: 'face'; at: number; capturedAt: number; face: FaceSignals; mesh: Float32Array; inferMs: number };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<TrackerRequest>) => void) | null;
  postMessage(message: TrackerReply, transfer?: Transferable[]): void;
  import?: (url: string) => Promise<unknown>;
};

// MediaPipe looks for this hook before falling back to a bare import(), which bundlers rewrite.
scope.import = (url) => import(/* @vite-ignore */ url);

const NO_FACE: Quat = [1, 0, 0, 0];
let landmarker: FaceLandmarker | null = null;
let comparing = false;

scope.onmessage = ({ data }) => {
  if (data.type === 'start') void start(data);
  else if (data.type === 'compare') compare(data.on);
  else detect(data);
};

function compare(on: boolean) {
  comparing = on;
  void landmarker?.setOptions({ outputFacialTransformationMatrixes: on });
}

async function start({ wasm, model, delegate }: Extract<TrackerRequest, { type: 'start' }>) {
  const create = async (using: 'GPU' | 'CPU') => {
    const files = await FilesetResolver.forVisionTasks(wasm, true);
    const canvas = new OffscreenCanvas(1, 1);
    // After the graphics driver restarts, the model goes on answering, but never finds a face again.
    canvas.addEventListener('webglcontextlost', () => scope.postMessage({ type: 'failed', message: 'The graphics driver restarted' }));
    return FaceLandmarker.createFromOptions(files, {
      canvas,
      baseOptions: { modelAssetPath: model, delegate: using },
      runningMode: 'VIDEO',
      numFaces: 1,
      // Finding a face is lenient, so someone sitting well back is still picked up. Keeping hold of
      // one is stricter, because a poor hold is what would move the cursor by mistake.
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.6,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: comparing,
    });
  };
  try {
    let using = delegate;
    try {
      landmarker = await create(using);
    } catch (error) {
      if (using === 'CPU') throw error;
      using = 'CPU';
      landmarker = await create(using);
    }
    if (comparing) compare(true); // it may have been asked for while this was loading
    scope.postMessage({ type: 'ready', delegate: using });
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
}

function detect({ bitmap, crop, width, height, at, capturedAt }: Extract<TrackerRequest, { type: 'frame' }>) {
  if (!landmarker) {
    bitmap.close();
    return;
  }
  const began = performance.now();
  let result;
  try {
    result = landmarker.detectForVideo(bitmap, at);
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
    return;
  } finally {
    bitmap.close();
  }
  const inferMs = performance.now() - began;

  // From positions within the crop to positions within the whole picture.
  const landmarks = result.faceLandmarks[0]?.map((l) => ({
    x: (crop.x + l.x * crop.size) / width,
    y: (crop.y + l.y * crop.size) / height,
    z: (l.z * crop.size) / width,
  }));
  const head = landmarks ? fitHead(landmarks, width, height) : null;
  if (!landmarks || !head) {
    const face: FaceSignals = { tracked: false, head: NO_FACE, jawOpen: 0, browUp: 0 };
    scope.postMessage({ type: 'face', at, capturedAt, face, mesh: new Float32Array(0), inferMs });
    return;
  }

  let jawOpen = 0;
  let browUp = 0;
  for (const { categoryName, score } of result.faceBlendshapes[0]?.categories ?? []) {
    if (categoryName === 'jawOpen') jawOpen = score;
    else if (categoryName === 'browInnerUp') browUp = score;
  }

  const mesh = new Float32Array(landmarks.length * 2);
  for (let i = 0; i < landmarks.length; i++) {
    mesh[i * 2] = landmarks[i].x;
    mesh[i * 2 + 1] = landmarks[i].y;
  }

  const between = (a: number, b: number) => Math.hypot((landmarks[a].x - landmarks[b].x) * width, (landmarks[a].y - landmarks[b].y) * height);
  const lips = between(13, 14) / Math.max(1, between(127, 356));

  const face: FaceSignals = { tracked: true, head, jawOpen, browUp, lips };
  const matrix = result.facialTransformationMatrixes[0]?.data;
  if (matrix) {
    const points = UPPER_FACE.flatMap(({ id }) => {
      const { x, y, z } = landmarks[id];
      return [x - 0.5, ((0.5 - y) * height) / width, -z];
    });
    face.compare = { matrix: quatFromMatrix(matrix), nose: [landmarks[4].x, landmarks[4].y], points };
  }
  scope.postMessage({ type: 'face', at, capturedAt, face, mesh, inferMs }, [mesh.buffer]);
}
