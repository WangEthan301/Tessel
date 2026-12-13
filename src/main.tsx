// Temporary: proves the tracker runs in a production build. Replaced by the real app.
import { createTracker } from './io/tracker';

const stats = { frames: 0, faces: 0, infer: [] as number[], latency: [] as number[], delegate: '', error: '', last: null as unknown };
Object.assign(window, { stats });
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
document.getElementById('root')!.append(video);
const tracker = createTracker({
  compare: location.search.includes('compare'),
  delegate: new URLSearchParams(location.search).get('delegate') === 'cpu' ? 'CPU' : 'GPU',
  onReady: (d) => (stats.delegate = d),
  onFailure: (m) => (stats.error = m),
  onFrame: (f) => {
    stats.frames++;
    if (f.face.tracked) stats.faces++;
    stats.infer.push(f.inferMs);
    stats.latency.push(performance.now() - f.capturedAt);
    stats.last = f.face;
  },
});
navigator.mediaDevices
  .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } })
  .then(async (stream) => {
    video.srcObject = stream;
    await video.play();
    tracker.follow(video);
  })
  .catch((e) => (stats.error = String(e)));
