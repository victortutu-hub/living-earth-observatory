// LOT 58: Living Himalaya tour adapter, on the page's perfApi() (src/himalaya/himalaya-app.js, LOT 19).
// Presets = the lumi-himalaya-perf scenarios A, B, C, E, prepared with the same steps as createPerfRunner()
// (prepareSummit / the overview scenario). LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf
// dates; pause / resume through the perfApi clock hooks (pauseClock / resumeClock).
// LOT 62: everest-observed - the Sentinel-2 L2A image as captured (the page drapes it unlit on GLO-30), no relighting; the
// scene time (the sky) is the image's own acquisition time. Ready only when the image is on screen.
// LOT 71: an orbit above the summit on the score clock (cue), the two routes and the camps (everest-overlay.js, OpenStreetMap)
// and the 10 m bands of the same pass, composed in a worker (everest-image-worker.js); without them the 20 m image stays.
import { skyBarSegment } from '../../../src/himalaya/himalaya-sky.js';
import { tourSceneTimes } from '../tour-times.js';
import { HIMALAYA_ALL_PEAKS } from '../../../src/config/himalaya-peaks.js';
import { getTerrainPatch } from '../../../src/config/himalaya-terrain-patches.js';
import { orbitFor, orbitView } from './everest-path.js';
import { observedImageState, routesStatus, selectionKey, sentinelStatus } from './himalaya-tour-helpers.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

// From the preset's start: a later answer is dropped (no change of image in the shot). Only the pre-flight (?tourWarm=1) downloads
// the bands and waits for them; the run reads the image it kept (everest-image-worker.js).
export const TEN_METRE_WAIT_MS = 10500;
export const TEN_METRE_WARM_WAIT_MS = 55000;

/** The 10 m image of the pass the page selected, composed in a worker; rejects on failure / abort. */
export function loadTenMetre({ win, signal, warm = false }) {
  const record = win.sessionStorage.getItem(selectionKey('everest', new Date()));
  const pass = record ? JSON.parse(record).value?.pass : null;
  if (!pass) return Promise.reject(new Error('no selected pass'));
  return new Promise((resolve, reject) => {
    const worker = new win.Worker(new URL('./everest-image-worker.js', import.meta.url), { type: 'module' });
    const end = (fn, x) => { worker.terminate(); signal?.removeEventListener('abort', onAbort); fn(x); };
    const onAbort = () => end(reject, signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = ({ data }) => (data.ok ? end(resolve, data) : end(reject, new Error(data.error)));
    worker.onerror = (e) => end(reject, new Error(e.message || 'worker failed'));
    worker.postMessage({ peak: { ...HIMALAYA_ALL_PEAKS.find((p) => p.id === 'everest') }, meta: { ...getTerrainPatch('everest') }, pass, warm });
  });
}

const defaultOverlay = (o) => import('./everest-overlay.js').then((m) => m.createEverestOverlay(o));

export function createTourAdapter(api, { win = window, makeOverlay = defaultOverlay, tenMetre = loadTenMetre } = {}) {
  const { scene } = api;
  const warm = new URLSearchParams(win.location?.search ?? '').get('tourWarm') === '1';
  const debugSnapshot = () => win.__livingHimalayaDebug?.snapshot?.() ?? null; // always present on the page (LOT 21)
  const IMAGE_POLL_MS = 100; // the page snapshot is not read every frame
  let orbit = null; // { t, at, frame }
  let overlay = null;
  let overlayError = null;
  let overlayController = null;
  let image = { res: null, error: null, requests: null, ms: null };
  let outerProbe = null;
  let grabbing = null;

  // One probe on the scene: the tour's own (first frame) and the overlay's.
  const probe = {
    before(renderer) {
      if (grabbing) { // the page's scene and camera, from one render call
        const done = grabbing;
        const render = renderer.render;
        grabbing = null;
        renderer.render = function once(s, c) { renderer.render = render; done({ scene: s, camera: c }); return render.call(renderer, s, c); };
      }
      overlay?.beforeRender();
      outerProbe?.before(renderer);
    },
    after(renderer) { outerProbe?.after(renderer); },
  };
  const syncProbe = () => scene?.setFrameProbe(overlay || grabbing || outerProbe ? probe : null);
  const grab = (signal) => new Promise((resolve, reject) => {
    grabbing = resolve;
    syncProbe();
    signal?.addEventListener('abort', () => { grabbing = null; syncProbe(); reject(signal.reason); }, { once: true });
  });

  // LOT 72: the 9:16 frame has its own orbit (framed on its content). In a narrow window the page moves the principal point to the band
  // above its bottom sheet (mobile framing); the tour hides that sheet and frames for the whole frame, so the shift is held at 0 here.
  function drawOrbit() {
    if (scene.viewOffsetY?.()) scene.setViewOffsetY(0);
    const v = orbitView(orbit.t, orbitFor({ width: win.innerWidth, height: win.innerHeight })); scene.setView(v.target, v.camera); overlay?.setTime(orbit.t);
  }
  function stopOrbit() { if (orbit?.frame) win.cancelAnimationFrame(orbit.frame); if (orbit) orbit.frame = null; }
  function runOrbit() {
    if (orbit.frame) return;
    const step = () => {
      const now = win.performance.now();
      orbit.t += (now - orbit.at) / 1000;
      orbit.at = now;
      drawOrbit();
      orbit.frame = win.requestAnimationFrame(step);
    };
    orbit.frame = win.requestAnimationFrame(step);
  }
  function clearOverlay() {
    overlayController?.abort(new DOMException('preset changed', 'AbortError'));
    overlayController = null;
    overlay?.dispose();
    overlay = null;
    overlayError = null;
    syncProbe();
  }

  /** The 10 m image, or null (with the reason in image.error) when it failed or is later than the wait. */
  function startTenMetre(signal, started) {
    const controller = new AbortController();
    const stop = () => controller.abort(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    const limit = warm ? TEN_METRE_WARM_WAIT_MS : TEN_METRE_WAIT_MS;
    const timer = setTimeout(() => controller.abort(new Error('10 m image later than the wait')), Math.max(0, limit - (win.performance.now() - started)));
    return Promise.resolve().then(() => tenMetre({ win, signal: controller.signal, warm }))
      .catch((error) => { image.error = String(error?.message || error); return null; })
      .finally(() => { clearTimeout(timer); signal.removeEventListener('abort', stop); });
  }

  async function observed(signal) {
    const started = win.performance.now();
    const own = new AbortController();
    overlayController = own;
    signal?.addEventListener('abort', () => own.abort(signal.reason), { once: true });
    image = { res: null, error: null, requests: null, ms: null };
    api.setImageMode('satellite');
    const base = await summit('everest', { time: tourSceneTimes().himalayaDay }, signal);
    if (!base.ok) return base;
    orbit = { t: 0, at: win.performance.now(), frame: null };
    drawOrbit(); // held at its first frame until the cue (close enough for the 20 m image)
    let last = -Infinity;
    let state = { done: false, ok: false };
    let pass = null;
    let finer = null;
    const settled = await waitUntil(() => {
      const now = win.performance.now();
      if (now - last < IMAGE_POLL_MS) return false;
      last = now;
      const d = debugSnapshot();
      state = observedImageState(d?.satellite, d?.upgradeFailed);
      pass = d?.satellite?.selection?.pass?.datetime ?? null;
      if (pass && !finer) finer = startTenMetre(own.signal, started);
      return state.done;
    }, READY_TIMEOUT_MS, signal);
    if (!settled) return { ok: false, error: `Sentinel-2 image not shown within ${READY_TIMEOUT_MS / 1000} s` };
    if (!state.ok) return { ok: false, error: state.error };
    if (pass) api.setTime(new Date(Math.floor(Date.parse(pass) / 60000) * 60000).toISOString()); // the sky of the image's own time
    try {
      const made = await makeOverlay({ grab, win, signal: own.signal });
      if (own.signal.aborted) { made?.dispose(); throw own.signal.reason; }
      overlay = made;
      overlay?.show(true);
      syncProbe();
    } catch (error) {
      if (own.signal.aborted) throw error;
      overlayError = String(error?.message || error);
      console.warn('[Luminomorphism] Everest routes not shown.', overlayError);
    }
    const ten = await finer;
    if (own.signal.aborted) throw own.signal.reason;
    if (ten) {
      scene.setSatelliteImage('everest', ten.image);
      image = { ...image, res: 10, requests: ten.requests, ms: Math.round(win.performance.now() - started) };
    } else image.res = state.ok && debugSnapshot()?.satellite?.level === 1 ? 20 : 40;
    drawOrbit();
    await settle(10, signal);
    return { ok: true };
  }
  const reliefReady = (id) => { const s = scene.patchStatus(); return s.id === id && s.visible && !s.fading && !s.flying; };

  async function summit(id, { time, routes = false }, signal) {
    api.setTerrainMode('glo30');
    api.setRoutes({ showRoutes: routes, showCamps: routes });
    api.setTime(time);
    api.select(id);
    if (!(await waitUntil(() => reliefReady(id), READY_TIMEOUT_MS, signal))) return { ok: false, error: `${id} relief not ready within ${READY_TIMEOUT_MS / 1000} s` };
    if (routes && !(await waitUntil(() => api.routesReady() && scene.snapshot().routes.lines.length > 0, 30000, signal))) return { ok: false, error: 'route lines not ready within 30 s' };
    await waitUntil(() => scene.skySnapshot().status !== 'loading', 30000, signal);
    await settle(10, signal);
    return { ok: true };
  }

  const scenarios = {
    A: (signal) => summit('everest', { time: tourSceneTimes().himalayaDay }, signal),
    B: (signal) => summit('everest', { time: tourSceneTimes().himalayaDay, routes: true }, signal),
    C: (signal) => summit('everest', { time: tourSceneTimes().himalayaNight }, signal),
    E: async (signal) => {
      api.setRoutes({ showRoutes: false, showCamps: false });
      api.setTime(tourSceneTimes().himalayaDay);
      api.overview();
      if (!(await waitUntil(() => scene.snapshot().overviewIdle === true, 30000, signal))) return { ok: false, error: 'overview not idle within 30 s' };
      await settle(10, signal);
      return { ok: true };
    },
  };

  return Object.freeze({
    applyPreset: async (preset, { signal } = {}) => (scene ? (stopOrbit(), orbit = null, clearOverlay(), preset.scenario ? scenarios[preset.scenario](signal) : observed(signal)) : { ok: false, error: 'Living Himalaya scene unavailable (no WebGL scene)' }),
    setFrameProbe: (p) => { outerProbe = p; syncProbe(); },
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    cue(t) { if (orbit) { orbit.t = t; orbit.at = win.performance.now(); runOrbit(); } },
    sourceStatus: () => ({ astronomy: { state: 'ready', value: 'computed for the scene time', phase: null, reason: null, updated: null }, himalayaTerrainGlo30: { state: 'declared', value: 'LOCAL ASSET', phase: null, reason: null, updated: null }, sentinel2L2a: sentinelStatus(debugSnapshot()?.satellite, image.res), everestRoutesOsm: routesStatus(Boolean(overlay?.info().shown), overlayError) }),
    scene: () => {
      const s = api.state();
      const sky = scene?.skySnapshot?.() || null;
      const debug = debugSnapshot();
      return {
        sceneTime: debug?.time?.date ?? null,
        skyText: sky ? skyBarSegment(sky) : null, activeId: s.activeId, terrainMode: s.terrainMode,
        routes: { showRoutes: s.showRoutes, showCamps: s.showCamps }, time: s.time, view: s.view,
        sky: sky ? { status: sky.status, regime: sky.regime ?? null } : null,
        runtime: debug?.runtime ?? null, provenance: debug?.provenance ?? null, clockPaused: api.clockPaused(), chrome: api.chrome(),
        // LOT 60: the Sentinel-2 image of the summit (shown, or why not) and the Terrarium overview tiles
        satellite: debug?.satellite ? { status: debug.satellite.status, shown: debug.satellite.shown, level: debug.satellite.level, pass: debug.satellite.selection?.pass?.datetime ?? null, reason: debug.satellite.reason ?? null } : null,
        orbit: orbit ? { t: orbit.t } : null, image, overlay: overlay ? { ...overlay.info(), layout: overlay.layout() } : null, // LOT 71
        imageNote: debug?.imageNote ?? null, overviewIdle: scene?.snapshot?.().overviewIdle ?? null,
      };
    },
    // LOT 59: the live clock (Sun, sky, minute ticker) is the page's autonomous change; no camera motion on its own.
    pause() { stopOrbit(); api.pauseClock(); return { ok: true, effect: ['scene-clock'] }; },
    resume() { api.resumeClock(); if (orbit) { orbit.at = win.performance.now(); runOrbit(); } return { ok: true, effect: ['scene-clock'] }; },
    dispose() { stopOrbit(); clearOverlay(); },
  });
}
