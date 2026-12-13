import { commandKey, GALLERY_PAGE, type Mode } from '../core/commands';
import { createEngine } from '../core/engine';
import { createFaceFit } from '../core/head/faceFit';
import { PALETTE } from '../core/palette';
import { DEFAULT_CALIBRATION } from '../core/settings';
import { ALMOST } from '../core/tile/starters';
import { coloursUsed, createDoc } from '../core/tile/tile';
import type { Calibration, CommandEvent, Effect, Engine, EngineInput, Layout, Ms, Settings, TileDoc, UiState } from '../core/types';
import { phrasesFor } from '../core/voice/matcher';
import { normalise } from '../core/voice/text';
import { buildExport } from '../export/bundle';
import { createCues, type Cues } from '../io/cues';
import { openDevices, type Opened } from '../io/devices';
import { listenForKeys } from '../io/keys';
import { openMic, type Mic } from '../io/mic';
import { prepareVoices, speak } from '../io/speak';
import { fetchVoice, startSpeech, type Speech } from '../io/speech';
import { createStore } from '../io/storage';
import { createTracker, type Tracker } from '../io/tracker';
import { keepAwake } from '../io/wakeLock';
import { CAPTURE } from '../replay/capture';
import { play, project, sessionFromJson, sessionToJson, type Session } from '../replay/session';
import type { App, CameraStatus, Shell, Stats, VoiceStatus } from './contract';
import { addressOf, routeFor, routeOf, TITLES, type Route } from './routes';

/** Tessel's own sounds reach the microphone a little after they're played. */
const ECHO_MS = 80;
const STATS_WINDOW_MS = 3000;
const TICK_MS = 33;
/** How often to see whether a camera that was busy or unplugged has come back. */
const REOPEN_MS = 3000;
/** How long to wait before starting the tracker again each time it fails: not at all, and then longer and longer. */
const RESTART_MS = [0, 0, 1000, 2000, 4000, 8000];
/** Said, or done, to stop a recording that is playing. */
const STOP_WORDS = ['stop', 'stop demo', 'stop the demo', 'back', 'go back', 'home', 'go home', 'close'];
const STOP_HOLD_MS = 1500;
/** This many pictures in a row without trouble, and earlier failures no longer count. */
const RECOVERED_FRAMES = 90;

const CAMERA_LOST: readonly CameraStatus[] = ['busy', 'missing', 'failed'];
const VOICE_LOST: readonly VoiceStatus[] = ['blocked', 'missing', 'unavailable', 'failed'];

/** Connects the engine to a real camera, microphone, keyboard, storage and screen. */
export function createRuntime(): App {
  const origin = performance.now();
  const now = (): Ms => performance.now() - origin;
  const store = createStore(safeStorage());
  const newId = () => crypto.randomUUID();
  /** Large squares to begin with, which are the easiest to hit. */
  const newDoc = () => createDoc(newId(), { size: 8 });
  const asked = new URLSearchParams(location.search);

  const latest = store.designs().find((d) => !d.starter)?.doc ?? newDoc();
  let calibration: Calibration | null = store.calibration();
  // "?design=almost" opens a flower that is a line or two from finished.
  const live: Engine = createEngine({ doc: asked.get('design') === 'almost' ? { ...ALMOST, id: newId() } : latest, settings: store.settings(), calibration, screen: 'home' });
  /** The live engine, or the one a recording is playing through. */
  let engine = live;
  let heldUi = engine.view().ui;

  let shell: Shell = {
    stage: 'welcome',
    source: 'camera',
    camera: 'off',
    fit: 'none',
    voice: 'off',
    voiceSource: null,
    ...galleryPage(0),
    exporting: false,
    replaying: false,
    recording: false,
    prompt: null,
    debug: false,
    trouble: null,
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
  /** `then` is what to go back to afterwards. */
  let replay: { stop(): void; layout: Layout; then: Partial<Shell> } | null = null;
  let introduced = false;
  /** Counts up every time the microphone is wanted, or not wanted any more, so that a late answer can be told from a current one. */
  let hearing = 0;
  /** The same for the camera. */
  let watching = 0;
  /** The camera is only on because someone with a mouse is calibrating. */
  let lentByMouse = false;
  let reopening = false;
  let failures = 0;
  let restart: ReturnType<typeof setTimeout> | undefined;
  /** Files saved since the last real click or key press. See exportDesign(). */
  let unasked = 0;

  // ================================================================ feeding the engine

  function feed(input: EngineInput) {
    if (replay) {
      if (asksToStop(input)) stopReplay();
      return;
    }
    fedAt = input.t;
    recording?.session.inputs.push({ ...input, t: input.t - recording.from });
    live.handle(input).forEach(act);
    changed();
  }

  let openSince: Ms | null = null;
  /** Whoever started a demo hands-free has to be able to stop it the same way: by saying so, or with a mouth held open. */
  function asksToStop(input: EngineInput): boolean {
    if (input.k === 'speech') return input.transcript.texts.some((text) => STOP_WORDS.includes(normalise(text)));
    if (input.k !== 'face') return false;
    const { rest, open } = (calibration ?? DEFAULT_CALIBRATION).jaw;
    if (!input.face.tracked || input.face.jawOpen < rest + 0.6 * (open - rest)) openSince = null;
    else openSince ??= input.t;
    return openSince !== null && input.t - openSince >= STOP_HOLD_MS;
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
            // Roughly how long it takes to say, so Tessel doesn't listen to itself, and then a moment for the echo.
            feed({ k: 'mask', t: now(), until: now() + (speaking ? 300 + effect.text.length * 80 : 300) });
          });
        }
        break;
      case 'save':
        save(effect.doc);
        break;
      case 'export':
        void exportDesign();
        break;
      case 'start':
        begin(effect.source);
        break;
      case 'watch':
        lentByMouse = shell.source === 'mouse';
        if (shell.camera !== 'live' || shell.source !== 'camera') useCamera();
        introduced = true; // this is the introduction
        break;
      case 'new':
        feed({ k: 'load', t: now(), doc: newDoc() });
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
        lentByMouse = false;
        calibration = effect.calibration;
        store.saveCalibration(calibration);
        break;
    }
  }

  function save(doc: TileDoc) {
    // An untouched tile isn't worth a place in the gallery, unless it's one they made and then cleared.
    const known = store.designs().some((d) => d.doc.id === doc.id);
    if (!known && coloursUsed(doc).length === 1) return;
    const kept = store.save(doc, Date.now());
    setShell(galleryPage(shell.page));
    if (!kept) feed({ k: 'notice', t: now(), text: 'This browser has no room to save in. Export to keep your design' });
  }

  function galleryPage(page: number): Pick<Shell, 'designs' | 'page' | 'pages'> {
    const all = store.designs();
    const pages = Math.max(1, Math.ceil(all.length / GALLERY_PAGE));
    const at = Math.min(pages - 1, Math.max(0, page));
    return { designs: all.slice(at * GALLERY_PAGE, (at + 1) * GALLERY_PAGE), page: at, pages };
  }

  let used = live.view().ui.settings;
  function remember(settings: Settings) {
    // Choosing the mouse on the way in is for this visit only, not a change of setting.
    const visiting = shell.source === 'mouse' && settings.pointer === 'system';
    store.saveSettings(visiting ? { ...settings, pointer: store.settings().pointer } : settings);
    const before = used;
    used = settings;
    if (shell.stage !== 'running') return;
    if (settings.pointer === 'head' && before.pointer !== 'head') introduced = false;
    if (shell.source === 'mouse' && settings.pointer === 'head') {
      // They came in with a mouse, and would now like to use their head.
      useCamera();
    } else if (shell.source === 'camera' && (settings.voice !== before.voice || (settings.voice !== 'off' && VOICE_LOST.includes(shell.voice)))) {
      // Choosing the same one again is how to say "try again".
      void changeVoice();
    }
  }

  async function exportDesign() {
    if (shell.exporting) return;
    setShell({ exporting: true });
    feed({ k: 'notice', t: now(), text: 'Making your files' });
    const { doc } = live.view();
    try {
      const { name, zip } = await buildExport(doc);
      // Chrome saves one file for a page that hasn't been clicked, and then holds back the rest until someone
      // has chosen Allow, once. It doesn't say which happened, so don't claim more than is known.
      unasked = navigator.userActivation.isActive ? 1 : unasked + 1;
      download(name, new Blob([zip], { type: 'application/zip' }));
      save(doc);
      const text = unasked === 1 ? `Saved ${name} to your downloads` : `Made ${name}. If it isn’t in your downloads, choose Allow in Chrome`;
      feed({ k: 'notice', t: now(), text });
    } catch {
      feed({ k: 'notice', t: now(), text: 'The files could not be made. Your design is safe in the gallery' });
    } finally {
      setShell({ exporting: false });
    }
  }

  // ================================================================ telling the interface

  function setShell(patch: Partial<Shell>) {
    shell = { ...shell, ...patch };
    showAddress();
    listeners.forEach((listener) => listener());
  }

  function changed() {
    const { ui } = engine.view();
    if (ui === heldUi) return;
    heldUi = ui;
    if (lentByMouse && !replay && ui.screen !== 'calibration') {
      // They thought better of calibrating, so they go back to the mouse they came with.
      lentByMouse = false;
      begin('mouse');
    }
    showAddress();
    listeners.forEach((listener) => listener());
  }

  function mode(): Mode {
    const { paused, confirm, screen } = engine.view().ui;
    return paused ? 'paused' : confirm ? 'dialog' : screen;
  }

  // ================================================================ pages

  let shown: Route = routeOf(location.pathname, location.search);
  /** Going somewhere that was asked for, by the address or the Back button, so the address is already right. */
  let moving = false;
  /** Nobody asked to go there, so Back shouldn't stop at where they were. */
  let byItself = false;

  /** Keeps the address in step with what is on screen. */
  function showAddress() {
    if (moving) return;
    const route = routeFor(live.view().ui, shell);
    if (route === shown) return;
    const passing = byItself || (shown === 'calibrate' && route !== 'home');
    history[passing ? 'replaceState' : 'pushState'](null, '', addressOf(route, location.search));
    shown = route;
    document.title = TITLES[route];
  }

  function go(route: Route) {
    const command = (id: CommandEvent['id'], arg?: string) => feed({ k: 'command', t: now(), command: { id, arg, via: 'key' } });
    moving = true;
    stopReplay();
    const { paused, confirm } = live.view().ui;
    if (paused) command('resume');
    if (confirm) command('no');
    if (route === 'calibrate') command('calibrate');
    else {
      if (live.view().ui.screen !== 'home') command('home');
      if (route === 'demo') {
        shown = route;
        document.title = TITLES[route];
        void startDemo().finally(() => {
          moving = false;
          showAddress();
        });
        return;
      }
      if (route !== 'home') command('start', route === 'mouse' ? 'mouse' : 'camera');
    }
    moving = false;
    shown = route;
    document.title = TITLES[route];
    byItself = true;
    showAddress();
    byItself = false;
  }

  window.addEventListener('popstate', () => go(routeOf(location.pathname, location.search)));

  // ================================================================ starting

  /** Fetched while the landing page is up, so it's there to fall back on if the connection goes. */
  let demo: Promise<unknown> | null = null;
  function fetchDemo(): Promise<unknown> {
    demo ??= fetch('demo.session.json')
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((json) => {
        if (!json) demo = null;
        return json;
      });
    return demo;
  }

  async function startDemo() {
    const json = await fetchDemo();
    if (json) startReplay(json, 'demo');
    else setShell({ trouble: 'The demo could not be loaded. Check the connection and try again.' });
  }

  function begin(source: Shell['source']) {
    setShell({ trouble: null });
    if (source === 'demo') void startDemo();
    else if (source === 'camera') useCamera();
    else {
      stopCamera();
      setShell({ stage: 'running', source });
      feed({ k: 'settings', t: now(), patch: { pointer: 'system' } });
      keepAwake();
    }
  }

  /** Follows their head from now on. If it already was, makes sure of where the middle is. */
  function useCamera() {
    const { source } = shell;
    setShell({ stage: 'running', source: 'camera' });
    if (source === 'mouse') feed({ k: 'settings', t: now(), patch: { pointer: store.settings().pointer } });
    // This is most likely a click, which is what Chrome wants to see before it will fetch this.
    if (live.view().ui.settings.voice === 'device') void fetchVoice();
    if (shell.camera === 'live') introduced = false;
    else if (!video.srcObject && shell.camera !== 'asking') void startCamera();
    keepAwake();
  }

  // ================================================================ the camera

  async function startCamera() {
    prepareVoices();
    const request = ++hearing;
    const turn = ++watching;
    const voice = live.view().ui.settings.voice !== 'off';
    setShell({ camera: 'asking', voice: voice ? 'asking' : 'off' });
    const { camera, microphone } = await openDevices({ video: true, audio: voice });
    if (voice) void microphone.then((opened) => hear(opened, request));
    await look(await camera, turn);
  }

  /** `turn` is which time of asking this answers. They may have chosen a mouse while the prompt was up. */
  async function look({ stream, problem }: Opened, turn: number) {
    if (turn !== watching) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      return;
    }
    setShell({ camera: problem ?? 'starting' });
    if (!stream) return;
    cues ??= createCues();
    video.srcObject = stream;
    stream.getVideoTracks()[0].onended = () => {
      // Unplugged, or another app has taken it. `reopen` will keep asking for it back.
      stopTracking();
      video.srcObject = null;
      setShell({ camera: 'failed' });
    };
    await video.play();
    if (turn !== watching) return;
    failures = 0;
    track();
  }

  /** And the microphone, which is only there to go with it. */
  function stopCamera() {
    if (shell.camera === 'off') return;
    watching++;
    hearing++;
    stopTracking();
    for (const track of (video.srcObject as MediaStream | null)?.getTracks() ?? []) track.stop();
    video.srcObject = null;
    mesh = new Float32Array(0);
    stopListening();
    stopMic();
    introduced = false;
    setShell({ camera: 'off', fit: 'none', voice: 'off', voiceSource: null });
  }

  /** There may be nobody there who can press Reload, so whatever was busy, unplugged or refused is tried again. */
  async function reopen() {
    if (reopening || shell.source !== 'camera' || shell.stage !== 'running') return;
    reopening = true;
    const turn = watching;
    try {
      if (!video.srcObject && (CAMERA_LOST.includes(shell.camera) || (shell.camera === 'blocked' && (await permitted()))) && turn === watching) {
        introduced = false; // it may well be pointing somewhere else now
        const { camera } = await openDevices({ video: true, audio: false });
        await look(await camera, turn);
      }
    } finally {
      reopening = false;
    }
  }

  async function permitted() {
    const { state } = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return state === 'granted';
  }

  setInterval(reopen, REOPEN_MS);
  navigator.mediaDevices?.addEventListener('devicechange', () => {
    void reopen();
    if (shell.source === 'camera' && shell.stage === 'running' && shell.voice === 'missing') void changeVoice();
  });

  function track() {
    stopTracking();
    let frames = 0;
    const judge = createFaceFit();
    const next = createTracker({
      // A graphics driver can restart, and then a new tracker is all it takes. If that fails too, the
      // processor is slower but dependable.
      delegate: failures > 1 || asked.get('delegate') === 'cpu' ? 'CPU' : 'GPU',
      onReady: (using) => {
        stats.delegate = using;
      },
      onFailure: () => {
        stopTracking();
        restart = setTimeout(track, RESTART_MS[Math.min(failures, RESTART_MS.length - 1)]);
        if (++failures > 2) setShell({ camera: 'failed' });
      },
      onFrame: ({ face, mesh: points, capturedAt, inferMs }) => {
        mesh = points;
        stats.arrived(inferMs, capturedAt);
        if (++frames === RECOVERED_FRAMES) failures = 0;
        if (shell.camera !== 'live') setShell({ camera: 'live' });
        const fit = judge(now(), points, video.videoWidth, video.videoHeight);
        if (fit !== shell.fit) setShell({ fit });
        feed({ k: 'face', t: now(), face: { ...face, capturedAt: capturedAt - origin } });
        if (face.tracked) introduce();
      },
    });
    tracker = next;
    if (recording) next.compare(true);
    next.follow(video);
  }

  function stopTracking() {
    clearTimeout(restart);
    tracker?.stop();
    tracker = null;
  }

  /**
   * As soon as there's a face: calibrate someone new, and just centre someone who has been here before.
   * Both begin by waiting for the head to be still.
   */
  function introduce() {
    const { screen, calibrated } = live.view().ui;
    // Someone new is left to read the landing page. Anyone else needs to be able to point at it.
    if (introduced || replay || (screen === 'home' && !calibrated)) return;
    introduced = true;
    if (live.view().ui.settings.pointer !== 'head') return;
    byItself = true;
    feed({ k: 'command', t: now(), command: { id: live.view().ui.calibrated ? 'recentre' : 'calibrate', via: 'key' } });
    byItself = false;
  }

  // ================================================================ the microphone

  /** Voice off means the microphone is off too, not just ignored. Without it, steadiness alone decides what paints. */
  async function changeVoice() {
    const request = ++hearing;
    stopListening();
    if (live.view().ui.settings.voice === 'off') {
      stopMic();
      setShell({ voice: 'off', voiceSource: null });
    } else if (mic) listen(mic);
    else {
      setShell({ voice: 'asking', voiceSource: null });
      const { microphone } = await openDevices({ video: false, audio: true });
      hear(await microphone, request);
    }
  }

  /** `request` is which time of asking this answers. They may have changed their mind while the prompt was up. */
  function hear({ stream, problem }: Opened, request: number) {
    if (request !== hearing) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      return;
    }
    stopMic();
    if (!stream) {
      setShell({ voice: problem === 'busy' ? 'failed' : (problem ?? 'failed'), voiceSource: null });
      return;
    }
    cues ??= createCues();
    mic = openMic(stream, (db) => feed({ k: 'level', t: now(), db }));
    mic.track.onended = () => {
      // A headset that went flat, perhaps. There is usually another microphone to fall back on.
      stopMic();
      void changeVoice();
    };
    listen(mic);
  }

  function listen({ track }: Mic) {
    const source = live.view().ui.settings.voice;
    if (source === 'off') return;
    stopListening();
    speech = startSpeech({
      source,
      track,
      phrases: [...new Set((['home', 'editor', 'gallery', 'settings', 'dialog', 'paused'] as const).flatMap(phrasesFor))],
      onTranscript: (transcript) => feed({ k: 'speech', t: now(), transcript }),
      onStatus: (voice) => {
        setShell({ voice, voiceSource: voice === 'listening' ? source : null });
        feed({ k: 'listening', t: now(), on: voice === 'listening' });
      },
    });
  }

  function stopListening() {
    if (!speech) return;
    speech.stop();
    speech = null;
    feed({ k: 'listening', t: now(), on: false });
  }

  function stopMic() {
    mic?.stop();
    mic = null;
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
    // What it asks people to point at are cells of this grid.
    if (guided && !recording) feed({ k: 'command', t: now(), command: { id: 'grid', arg: '16', via: 'key' } });
    if (recording) {
      clearTimeout(capturing);
      const at = new Date();
      const name = `tessel-${at.toISOString().slice(0, 19).replaceAll(':', '-')}.session.json`;
      download(name, new Blob([sessionToJson(recording.session, at.toISOString())], { type: 'application/json' }));
      recording = null;
      tracker?.compare(false);
      setShell({ recording: false, prompt: null });
      return;
    }
    const { doc, ui } = live.view();
    const inputs: EngineInput[] = [{ k: 'layout', t: 0, layout }, { k: 'listening', t: 0, on: shell.voice === 'listening' }, ...retrace(ui).map((command): EngineInput => ({ k: 'command', t: 0, command }))];
    recording = { from: now(), session: { calibration: ui.calibrated ? calibration : null, settings: ui.settings, doc, inputs } };
    tracker?.compare(true);
    setShell({ recording: true });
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
    stopReplay();
    cues ??= createCues();
    engine = createEngine(session);
    const { stage, source: before } = shell;
    const playing = {
      then: { stage, source: before },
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
    const { then } = replay;
    const was = engine.view().ui.screen;
    openSince = null;
    replay.stop();
    replay = null;
    engine = live;
    heldUi = engine.view().ui;
    setShell({ replaying: false, ...then });
    // What was measured meanwhile was the recording's screen. If that isn't this one, the real one will be reported.
    if (live.view().ui.screen === was) feed({ k: 'layout', t: now(), layout });
    if (live.view().ui.screen === 'home') welcomeBack();
  }

  // ================================================================ measuring

  const stats = createStats();

  /**
   * Someone who has been here before has already allowed the camera and shown us how they move. Asking them
   * to click a button would be asking for the one thing they may not be able to do, so from the moment they
   * reach the landing page they can choose one with their head.
   */
  function welcomeBack() {
    if (!calibration || shell.stage !== 'welcome') return;
    permitted().then(
      (yes) => {
        if (!yes || replay || shell.stage !== 'welcome') return;
        setShell({ stage: 'running', source: 'camera' });
        void startCamera();
        keepAwake();
      },
      () => {},
    );
  }
  if (shown === 'home') welcomeBack();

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
    start: (source) => go(source === 'camera' ? 'studio' : source),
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
  history.replaceState(null, '', addressOf(shown, location.search));
  if (shown === 'home') requestIdleCallback(() => void fetchDemo());
  else go(shown);
  return app;
}

/** The commands that bring a fresh engine to where this one is, so a recording can begin partway through. */
function retrace(ui: UiState): CommandEvent[] {
  const via = 'key';
  const commands: CommandEvent[] = [
    { id: 'preview', arg: ui.preview, via },
    { id: 'colour', arg: PALETTE[ui.colour].name, via },
  ];
  if (ui.tool === 'eraser' || ui.tool === 'fill') commands.push({ id: ui.tool, via });
  if (ui.penDown) commands.push({ id: 'pen', arg: 'down', via });
  if (ui.screen === 'gallery' || ui.screen === 'settings') commands.push({ id: ui.screen, via });
  if (ui.paused) commands.push({ id: 'pause', via });
  return commands;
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
