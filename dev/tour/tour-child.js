// LOT 58: the observatory side of the tour, loaded only through src/core/tour-gate.js (local host + ?tour=1).
// Listens for lumi:tour/* commands from the parent window (this origin or its dev peer, the parent as the source), confirms each one
// at once (ack), applies a preset with the observatory adapter and answers `ready` after the first frame drawn with
// it - or ready ok:false with the reason (never a silent success). Owns its listener, its pending preset (aborted on
// a newer goTo and on stop) and its frame probe; nothing it started outlives stop().
import { acceptTourMessage, tourMessage, TOUR_DIRECTION, TOUR_ID_PATTERN, TOUR_MESSAGE_PREFIX, validateTourMessage } from './tour-messages.js';
import { tourParentOrigin } from './tour-origins.js';
import { tourPreset } from './tour-presets.js';
import { buildFrameState } from './frame-state.js';

const ADAPTERS = Object.freeze({
  'living-earth': () => import('./adapters/earth-tour-adapter.js'),
  'living-himalaya': () => import('./adapters/himalaya-tour-adapter.js'),
  'living-protein': () => import('./adapters/protein-tour-adapter.js'),
  moon: () => import('./adapters/moon-tour-adapter.js'), // LOT 67
});

export const FIRST_FRAME_TIMEOUT_MS = 5000;

/** Resolves after the first frame the page draws (frame probe after()) and one more animation frame. */
export function firstFrameDrawn(adapter, { signal = null, timeoutMs = FIRST_FRAME_TIMEOUT_MS, win = window } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      win.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      adapter.setFrameProbe(null);
      fn(value);
    };
    const onAbort = () => finish(reject, new DOMException('first frame wait aborted', 'AbortError'));
    const timer = win.setTimeout(() => finish(reject, new Error(`no frame drawn within ${timeoutMs / 1000} s (tab hidden or render loop stopped?)`)), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    adapter.setFrameProbe({ before() {}, after() { win.requestAnimationFrame(() => finish(resolve)); } });
  });
}

export function mountTourChild({ id, api, win = window, loadAdapter = ADAPTERS[id] }) {
  const parentWin = win.parent;
  if (!parentWin || parentWin === win || !loadAdapter) {
    console.info(`[Luminomorphism] Tour adapter for ${id}: no parent window or no adapter; inactive.`);
    return () => {};
  }
  const origin = tourParentOrigin(win); // LOT 65: this origin or its dev peer
  if (!origin) { console.info(`[Luminomorphism] Tour adapter for ${id}: parent origin refused; inactive.`); return () => {}; }
  let stopped = false;
  let preset = null;
  let paused = false;
  let goToController = null;
  const adapterReady = loadAdapter().then((module) => module.createTourAdapter(api));
  let adapter = null;
  adapterReady.then((a) => { adapter = a; }, (error) => console.warn(`[Luminomorphism] Tour adapter for ${id} failed to load.`, error));

  // TOUR-FIX-01: with the size of this page, which its parent cannot read from another origin.
  const frame = () => ({ viewport: { width: win.innerWidth, height: win.innerHeight }, ...buildFrameState({ observatory: id, preset, paused, scene: adapter ? adapter.scene() : {}, sourceStatus: adapter?.sourceStatus?.() ?? null }) });
  const post = (kind, fields) => { if (!stopped) parentWin.postMessage(tourMessage(TOUR_DIRECTION.REPLY, kind, { observatory: id, ...fields }), origin); };

  async function goTo(message) {
    goToController?.abort(new DOMException('superseded by a newer goTo', 'AbortError'));
    const controller = new AbortController();
    goToController = controller;
    const { signal } = controller;
    post('ack', { id: message.id, ok: true });
    try {
      const a = await adapterReady;
      if (message.chrome) a.setChrome(message.chrome); // LOT 60: the clean frame before the preset's first frame
      const result = await a.applyPreset(tourPreset(id, message.preset), { signal });
      if (signal.aborted || stopped) return;
      if (!result.ok) {
        preset = null; // the scene is partly changed: no preset is claimed
        post('ready', { id: message.id, preset: message.preset, ok: false, error: result.error, frame: frame() });
        return;
      }
      await firstFrameDrawn(a, { signal, win });
      if (signal.aborted || stopped) return;
      preset = message.preset;
      post('ready', { id: message.id, preset: message.preset, ok: true, frame: frame() });
    } catch (error) {
      if (signal.aborted || stopped) return;
      preset = null;
      post('ready', { id: message.id, preset: message.preset, ok: false, error: String(error?.message || error), frame: frame() });
    } finally {
      if (goToController === controller) goToController = null;
    }
  }

  async function pauseOrResume(message, kind) {
    try {
      const a = await adapterReady;
      const result = await (kind === 'pause' ? a.pause() : a.resume());
      if (result.ok) paused = kind === 'pause';
      post('ack', { id: message.id, ok: result.ok, effect: result.effect, ...(result.ok ? {} : { error: result.error }) });
    } catch (error) {
      post('ack', { id: message.id, ok: false, error: String(error?.message || error) });
    }
  }

  function onMessage(event) {
    if (stopped) return;
    const message = acceptTourMessage(event, { origin, source: parentWin, direction: TOUR_DIRECTION.COMMAND, observatory: id });
    if (!message) {
      // From the right window and origin but invalid: refuse with a confirmation when the id can carry one.
      const data = event.data;
      if (event.origin === origin && event.source === parentWin && typeof data?.type === 'string' && data.type.startsWith(TOUR_MESSAGE_PREFIX)
        && typeof data.id === 'string' && TOUR_ID_PATTERN.test(data.id) && data.observatory === id) {
        const result = validateTourMessage(data, TOUR_DIRECTION.COMMAND);
        post('ack', { id: data.id, ok: false, error: result.ok ? 'not-accepted' : `${result.error}${result.detail ? `: ${result.detail}` : ''}` });
      }
      return;
    }
    const kind = message.type.slice(TOUR_MESSAGE_PREFIX.length);
    if (kind === 'goTo') void goTo(message);
    else if (kind === 'pause' || kind === 'resume') void pauseOrResume(message, kind);
    else if (kind === 'cue') { if (!paused) adapter?.cue?.(message.t); post('ack', { id: message.id, ok: Boolean(adapter), ...(adapter ? { effect: adapter.cue ? ['cue'] : [] } : { error: 'adapter not loaded' }) }); }
    else if (kind === 'frameState') post('frameState', { id: message.id, frame: frame() });
  }

  win.addEventListener('message', onMessage);
  return () => {
    stopped = true;
    goToController?.abort(new DOMException('tour stopped', 'AbortError'));
    goToController = null;
    win.removeEventListener('message', onMessage);
    try { adapter?.setFrameProbe(null); adapter?.dispose?.(); } catch { /* the scene may already be disposed */ }
  };
}
