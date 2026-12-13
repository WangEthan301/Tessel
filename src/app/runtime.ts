import { commandKey, GALLERY_PAGE, type Mode } from '../core/commands';
import { createEngine } from '../core/engine';
import { coloursUsed, createDoc } from '../core/tile/tile';
import type { Effect, Engine, EngineInput, Layout, Ms, Settings, TileDoc } from '../core/types';
import { phrasesFor } from '../core/voice/matcher';
import { createCues, type Cues } from '../io/cues';
import { openDevices, type Devices } from '../io/devices';
import { listenForKeys } from '../io/keys';
import { openMic, type Mic } from '../io/mic';
import { prepareVoices, speak } from '../io/speak';
import { startSpeech, type Speech } from '../io/speech';
import { createStore } from '../io/storage';
import { createTracker, type Tracker } from '../io/tracker';
import { keepAwake } from '../io/wakeLock';
import { CAPTURE } from '../replay/capture';
import { play, project, sessionFromJson, sessionToJson, type Session } from '../replay/session';
import type { App, Shell, Stats } from './contract';

/** Tessel's own sounds reach the microphone a little after they're played. */
const ECHO_MS = 80;
/** The face has to have been there this long before calibration starts, so it doesn't start on a passer-by. */
const STEADY_FACE_MS = 600;
const STATS_WINDOW_MS = 3000;
const TICK_MS = 33;

/** Connects the engine to a real camera, microphone, keyboard, storage and screen. */
export function createRuntime(): App {
  const origin = performance.now();
  const now = (): Ms => performance.now() - origin;
  const store = createStore(safeStorage());
  const newId = () => crypto.randomUUID();

  const latest = store.designs().find((d) => !d.starter);
  const live: Engine = createEngine({ doc: latest?.doc ?? createDoc(newId()), settings: store.settings(), calibration: store.calibration() });
  /** The live engine, or the one a recording is playing through. */
  let engine = live;
  let heldUi = engine.view().ui;

  let shell: Shell = {
    stage: 'welcome',
    source: 'camera',
    camera: 'off',
    voice: 'off',
    voiceSource: null,
    ...galleryPage(0),
    exporting: false,
    replaying: false,
    recording: false,
    prompt: null,
    debug: false,
    announcement: { text: '', n: 0 },
  };
  const listeners = new Set<() => void>();

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  let mesh: Float32Array = new Float32Array(0);
  let tracker: Tracker | null = null;
  let mic: Mic | null = null;
  let cues: Cues | null = null;
  let speech: Speech | null = null;

  let layout: Layout = { width: innerWidth, height: innerHeight, tile: null, controls: [] };
  let fedAt: Ms = 0;
  let recording: { session: Session; from: Ms } | null = null;
  let replay: { stop(): void; layout: Layout } | null = null;
  let faceSince: Ms | null = null;
  let introduced = false;

  // ================================================================ feeding the engine

  function feed(input: EngineInput) {
    if (replay) return;
    fedAt = input.t;
    recording?.session.inputs.push({ ...input, t: input.t - recording.from });
    live.handle(input).forEach(act);
    changed();
  }

  function act(effect: Effect) {
    switch (effect.e) {
      case 'cue':
        if (cues && engine.view().ui.settings.sounds) {
          const ms = cues.play(effect.cue);
          if (ms > 0) feed({ k: 'mask', t: now(), until: now() + ms + ECHO_MS });
        }
        break;
      case 'announce':
        setShell({ announcement: { text: effect.text, n: shell.announcement.n + 1 } });
        if (effect.speak && engine.view().ui.settings.sounds) {
          speak(effect.text, (speaking) => {
            // Roughly how long it takes to say, so Tessel doesn't listen to itself.
            if (speaking) feed({ k: 'mask', t: now(), until: now() + 300 + effect.text.length * 60 });
          });
        }
        break;
      case 'save':
        save(live.view().doc);
        break;
      case 'export':
        void exportDesign();
        break;
      case 'new':
        feed({ k: 'load', t: now(), doc: createDoc(newId()) });
        break;
      case 'open': {
        const chosen = shell.designs[effect.index - 1];
        // Opening a classic pattern gives them their own copy to change.
        if (chosen) feed({ k: 'load', t: now(), doc: chosen.starter ? { ...chosen.doc, id: newId() } : chosen.doc });
        else feed({ k: 'notice', t: now(), text: `There is no design ${effect.index}` });
        break;
      }
      case 'page':
        setShell(galleryPage(shell.page + effect.step));
        break;
      case 'settings':
        remember(effect.settings);
        break;
      case 'calibrated':
        store.saveCalibration(effect.calibration);
        break;
    }
  }

  function save(doc: TileDoc) {
    // An untouched tile isn't worth a place in the gallery, unless it's one they made and then cleared.
    const known = store.designs().some((d) => d.doc.id === doc.id);
    if (!known && coloursUsed(doc).length === 1) return;
    store.save(doc, Date.now());
    setShell(galleryPage(shell.page));
  }

  function galleryPage(page: number): Pick<Shell, 'designs' | 'page' | 'pages'> {
    const all = store.designs();
    const pages = Math.max(1, Math.ceil(all.length / GALLERY_PAGE));
    const at = Math.min(pages - 1, Math.max(0, page));
    return { designs: all.slice(at * GALLERY_PAGE, (at + 1) * GALLERY_PAGE), page: at, pages };
  }

  let usedVoice: Settings['voice'] = live.view().ui.settings.voice;
  function remember(settings: Settings) {
    // Choosing the mouse on the way in is for this visit only, not a change of setting.
    store.saveSettings(shell.source === 'mouse' ? { ...settings, pointer: store.settings().pointer } : settings);
    if (settings.voice !== usedVoice) {
      usedVoice = settings.voice;
      if (shell.source === 'camera' && shell.stage === 'running') void changeVoice();
    }
  }

  async function exportDesign() {
    if (shell.exporting) return;
    setShell({ exporting: true });
    feed({ k: 'notice', t: now(), text: 'Making your files' });
    try {
      const { buildExport } = await import('../export/bundle');
      const { name, zip } = await buildExport(live.view().doc);
      download(name, new Blob([zip], { type: 'application/zip' }));
      save(live.view().doc);
      feed({ k: 'notice', t: now(), text: `Saved ${name} to your downloads` });
    } catch {
      feed({ k: 'notice', t: now(), text: 'The files could not be made. Your design is safe in the gallery' });
    } finally {
      setShell({ exporting: false });
    }
  }

  // ================================================================ telling the interface

  function setShell(patch: Partial<Shell>) {
    shell = { ...shell, ...patch };
    listeners.forEach((listener) => listener());
  }

  function changed() {
    const { ui } = engine.view();
    if (ui === heldUi) return;
    heldUi = ui;
    listeners.forEach((listener) => listener());
  }

  function mode(): Mode {
    const { paused, confirm, screen } = engine.view().ui;
    return paused ? 'paused' : confirm ? 'dialog' : screen;
  }

  // ================================================================ starting

  function start(source: Shell['source']) {
    if (source === 'demo') {
      void fetch('demo.session.json')
        .then((response) => response.json())
        .then((json) => startReplay(json, 'demo'));
      return;
    }
    setShell({ stage: 'running', source });
    if (source === 'mouse') feed({ k: 'settings', t: now(), patch: { pointer: 'system' } });
    else void startCamera();
    keepAwake();
  }

  async function startCamera() {
    prepareVoices();
    const hearing = live.view().ui.settings.voice !== 'off';
    setShell({ camera: 'asking', voice: hearing ? 'asking' : 'off' });
    const devices = await openDevices({ video: true, audio: hearing });
    if (devices.video || devices.audio) cues = createCues();
    setShell({ camera: devices.camera });
    if (hearing) hear(devices);
    if (devices.video) {
      video.srcObject = devices.video;
      devices.video.getVideoTracks()[0].onended = () => setShell({ camera: 'failed' });
      await video.play();
      track('GPU');
    }
  }

  function track(delegate: 'GPU' | 'CPU') {
    tracker?.stop();
    tracker = createTracker({
      delegate: new URLSearchParams(location.search).get('delegate') === 'cpu' ? 'CPU' : delegate,
      compare: shell.recording,
      onReady: (using) => {
        stats.delegate = using;
      },
      onFailure: () => {
        // A graphics driver can give out partway through. The processor is slower but dependable.
        if (stats.delegate !== 'CPU') track('CPU');
        else setShell({ camera: 'failed' });
      },
      onFrame: ({ face, mesh: points, capturedAt, inferMs }) => {
        mesh = points;
        stats.arrived(inferMs, capturedAt);
        if (shell.camera !== 'live') setShell({ camera: 'live' });
        feed({ k: 'face', t: now(), face: { ...face, capturedAt: capturedAt - origin } });
        introduce(face.tracked);
      },
    });
    tracker.follow(video);
  }

  /** Once there's a face to work with: calibrate someone new, and just centre someone who has been here before. */
  function introduce(tracked: boolean) {
    if (introduced) return;
    if (!tracked) faceSince = null;
    else faceSince ??= now();
    if (faceSince === null || now() - faceSince < STEADY_FACE_MS) return;
    introduced = true;
    if (live.view().ui.settings.pointer !== 'head') return;
    feed({ k: 'command', t: now(), command: { id: live.view().ui.calibrated ? 'recentre' : 'calibrate', via: 'key' } });
  }

  /** Voice off means the microphone is off too, not just ignored. Without it, steadiness alone decides what paints. */
  async function changeVoice() {
    speech?.stop();
    speech = null;
    if (live.view().ui.settings.voice === 'off') {
      mic?.stop();
      mic = null;
      setShell({ voice: 'off', voiceSource: null });
    } else if (mic) listen();
    else {
      setShell({ voice: 'asking' });
      hear(await openDevices({ video: false, audio: true }));
    }
  }

  function hear({ audio, microphone }: Devices) {
    if (audio) {
      mic = openMic(audio, (db) => feed({ k: 'level', t: now(), db }));
      listen();
    } else setShell({ voice: microphone === 'live' ? 'failed' : microphone, voiceSource: null });
  }

  function listen() {
    const source = live.view().ui.settings.voice;
    if (source === 'off' || !mic) return;
    speech = startSpeech({
      source,
      track: mic.track,
      phrases: [...new Set((['editor', 'gallery', 'settings', 'dialog', 'paused'] as const).flatMap(phrasesFor))],
      onTranscript: (transcript) => feed({ k: 'speech', t: now(), transcript }),
      onStatus: (voice) => setShell({ voice, voiceSource: voice === 'listening' ? source : null }),
    });
  }

  // ================================================================ mouse, keyboard, time

  const onPointer = (event: PointerEvent) => {
    if (live.view().ui.settings.pointer === 'system' && shell.stage === 'running') {
      feed({ k: 'pointer', t: now(), x: event.clientX, y: event.clientY, down: (event.buttons & 1) === 1 });
    }
  };
  for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) window.addEventListener(type, onPointer);

  listenForKeys({
    mode,
    penDown: () => engine.view().ui.penDown,
    onDebug: () => setShell({ debug: !shell.debug }),
    onCommand: (id, arg) => {
      if (shell.stage !== 'running') return;
      if (replay) {
        if (id === 'back' || id === 'no') stopReplay();
      } else feed({ k: 'command', t: now(), command: { id, arg, via: 'key' } });
    },
  });

  setInterval(() => {
    if (shell.stage === 'running' && now() - fedAt >= TICK_MS) feed({ k: 'tick', t: now() });
  }, TICK_MS);

  // ================================================================ recording and replaying

  let capturing: ReturnType<typeof setTimeout> | undefined;

  function toggleRecording(guided = false) {
    if (recording) {
      clearTimeout(capturing);
      const at = new Date();
      const name = `tessel-${at.toISOString().slice(0, 19).replaceAll(':', '-')}.session.json`;
      download(name, new Blob([sessionToJson(recording.session, at.toISOString())], { type: 'application/json' }));
      recording = null;
      setShell({ recording: false, prompt: null });
      if (tracker) track('GPU');
      return;
    }
    const { doc, ui } = live.view();
    const from = now();
    recording = { from, session: { calibration: ui.calibrated ? store.calibration() : null, settings: ui.settings, doc, inputs: [{ k: 'layout', t: 0, layout }] } };
    setShell({ recording: true });
    if (tracker) track('GPU'); // again, this time also measuring the other ways of following a head
    if (guided) prompt(0);
  }

  function prompt(index: number) {
    const step = CAPTURE[index];
    if (!recording || !step) {
      if (recording) toggleRecording();
      return;
    }
    feed({ k: 'mark', t: now(), note: step.mark });
    setShell({ prompt: { text: step.text, cell: step.cell ?? null } });
    capturing = setTimeout(() => prompt(index + 1), step.ms);
  }

  function startReplay(json: unknown, source: Shell['source'] = shell.source) {
    const session = sessionFromJson(json);
    if (!session) {
      feed({ k: 'notice', t: now(), text: 'That file isn’t a Tessel recording' });
      return;
    }
    replay?.stop();
    cues ??= createCues();
    engine = createEngine(session);
    const playing = {
      layout: session.inputs.find((i) => i.k === 'layout')?.layout ?? layout,
      stop: play(session.inputs, (input) => {
        if (input.k === 'layout') playing.layout = input.layout;
        for (const effect of engine.handle(input)) {
          // What was saved, opened or exported then is already in the recording. Only sights and sounds repeat.
          if (effect.e === 'cue') cues?.play(effect.cue);
          else if (effect.e === 'announce') setShell({ announcement: { text: effect.text, n: shell.announcement.n + 1 } });
        }
        changed();
      }, stopReplay),
    };
    replay = playing;
    setShell({ replaying: true, stage: 'running', source });
    changed();
  }

  function stopReplay() {
    if (!replay) return;
    replay.stop();
    replay = null;
    engine = live;
    heldUi = engine.view().ui;
    setShell({ replaying: false, ...(shell.source === 'demo' ? { stage: 'welcome', source: 'camera' } : {}) });
    feed({ k: 'layout', t: now(), layout });
  }

  // ================================================================ measuring

  const stats = createStats();

  // Someone who has been here before has already allowed the camera and shown us how they move. Asking
  // them to click a button would be asking for the one thing they may not be able to do.
  if (store.calibration() && !new URLSearchParams(location.search).has('source')) {
    navigator.permissions.query({ name: 'camera' as PermissionName }).then(
      ({ state }) => {
        if (state === 'granted' && shell.stage === 'welcome') start('camera');
      },
      () => {},
    );
  }

  const app: App = {
    view: () => engine.view(),
    ui: () => heldUi,
    shell: () => shell,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    press(key) {
      if (replay) {
        stopReplay();
        return;
      }
      const [id, arg] = split(key);
      feed({ k: 'command', t: now(), command: { id, arg, via: 'click' } });
    },
    setLayout(next) {
      layout = next;
      feed({ k: 'layout', t: now(), layout });
    },
    pointer() {
      const { pointer } = engine.view();
      return replay ? project(pointer, pointer.target, replay.layout, layout) : pointer;
    },
    start,
    video,
    mesh: () => mesh,
    stats: () => stats.read(),
    now,
    tune: (patch) => feed({ k: 'settings', t: now(), patch }),
    toggleDebug: () => setShell({ debug: !shell.debug }),
    setPrompt: (prompt) => setShell({ prompt }),
    toggleRecording,
    replay: (json) => startReplay(json),
    stopReplay,
  };
  const asked = new URLSearchParams(location.search).get('source');
  if (asked === 'camera' || asked === 'mouse' || asked === 'demo') start(asked);
  return app;
}

function split(key: string) {
  const at = key.indexOf(':');
  const [id, arg] = at < 0 ? [key, undefined] : [key.slice(0, at), key.slice(at + 1)];
  return [id as Parameters<typeof commandKey>[0], arg] as const;
}

/** Camera to cursor, measured to the next time the screen is drawn. */
function createStats() {
  let frames: { at: number; inferMs: number }[] = [];
  let waits: { at: number; ms: number }[] = [];
  let waiting: number | null = null;
  const recent = <T extends { at: number }>(list: T[]) => list.filter((f) => f.at > performance.now() - STATS_WINDOW_MS);
  const share = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;

  return {
    delegate: null as Stats['delegate'],
    arrived(inferMs: number, capturedAt: number) {
      frames = recent(frames);
      frames.push({ at: performance.now(), inferMs });
      if (waiting === null) {
        requestAnimationFrame(() => {
          waits = recent(waits);
          if (waiting !== null) waits.push({ at: performance.now(), ms: performance.now() - waiting });
          waiting = null;
        });
      }
      waiting = capturedAt;
    },
    read(): Stats {
      const current = recent(frames);
      const sorted = recent(waits).map((w) => w.ms).sort((a, b) => a - b);
      return {
        fps: current.length / (STATS_WINDOW_MS / 1000),
        inferMs: share(current.map((f) => f.inferMs).sort((a, b) => a - b), 0.5),
        latencyP50: share(sorted, 0.5),
        latencyP95: share(sorted, 0.95),
        delegate: this.delegate,
      };
    },
  };
}

/** Saves a file the way a link would, with nothing to click or choose. */
function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Storage can be switched off, and then merely mentioning it throws. */
function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
