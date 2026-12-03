// LOT 58: Living Himalaya tour adapter, on the page's perfApi() (src/himalaya/himalaya-app.js, LOT 19).
// Presets = the lumi-himalaya-perf scenarios A, B, C, E, prepared with the same steps as createPerfRunner()
// (prepareSummit / the overview scenario). LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf
// dates; pause / resume through the perfApi clock hooks (pauseClock / resumeClock).
// LOT 62: everest-observed - the Sentinel-2 L2A image as captured (the page drapes it unlit on GLO-30), no relighting; the
// scene time (the sky) is the image's own acquisition time. A slow approach on the score clock (cue). Ready only when the
// image is on screen. It replaces the computed sunrise of LOT 61 (owner decision, variant A).
import { skyBarSegment } from '../../../src/himalaya/himalaya-sky.js';
import { tourSceneTimes } from '../tour-times.js';
import { approachView, observedImageState, sentinelStatus } from './himalaya-tour-helpers.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api, { win = window } = {}) {
  const { scene } = api;
  const debugSnapshot = () => win.__livingHimalayaDebug?.snapshot?.() ?? null; // always present on the page (LOT 21)
  const IMAGE_POLL_MS = 100; // the page snapshot is not read every frame
  let approach = null; // { t, at, frame }

  function drawApproach() { const v = approachView(approach.t); scene.setView(v.target, v.camera); }
  function stopApproach() { if (approach?.frame) win.cancelAnimationFrame(approach.frame); if (approach) approach.frame = null; }
  function runApproach() {
    if (approach.frame) return;
    const step = () => {
      const now = win.performance.now();
      approach.t += (now - approach.at) / 1000;
      approach.at = now;
      drawApproach();
      approach.frame = win.requestAnimationFrame(step);
    };
    approach.frame = win.requestAnimationFrame(step);
  }
  async function observed(signal) {
    api.setImageMode('satellite');
    const base = await summit('everest', { time: tourSceneTimes().himalayaDay }, signal);
    if (!base.ok) return base;
    approach = { t: 0, at: win.performance.now(), frame: null };
    drawApproach(); // held at its first frame until the cue (close enough for the 20 m image)
    let last = -Infinity;
    let state = { done: false, ok: false };
    let pass = null;
    const settled = await waitUntil(() => {
      const now = win.performance.now();
      if (now - last < IMAGE_POLL_MS) return false;
      last = now;
      const d = debugSnapshot();
      state = observedImageState(d?.satellite, d?.upgradeFailed);
      pass = d?.satellite?.selection?.pass?.datetime ?? null;
      return state.done;
    }, READY_TIMEOUT_MS, signal);
    if (!settled) return { ok: false, error: `Sentinel-2 image not shown within ${READY_TIMEOUT_MS / 1000} s` };
    if (!state.ok) return { ok: false, error: state.error };
    if (pass) api.setTime(new Date(Math.floor(Date.parse(pass) / 60000) * 60000).toISOString()); // the sky of the image's own time
    drawApproach();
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
    applyPreset: async (preset, { signal } = {}) => (scene ? (stopApproach(), approach = null, preset.scenario ? scenarios[preset.scenario](signal) : observed(signal)) : { ok: false, error: 'Living Himalaya scene unavailable (no WebGL scene)' }),
    setFrameProbe: (probe) => scene?.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    cue(t) { if (approach) { approach.t = t; approach.at = win.performance.now(); runApproach(); } },
    sourceStatus: () => ({ astronomy: { state: 'ready', value: 'computed for the scene time', phase: null, reason: null, updated: null }, himalayaTerrainGlo30: { state: 'declared', value: 'LOCAL ASSET', phase: null, reason: null, updated: null }, sentinel2L2a: sentinelStatus(debugSnapshot()?.satellite) }),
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
        imageNote: debug?.imageNote ?? null, overviewIdle: scene?.snapshot?.().overviewIdle ?? null,
      };
    },
    // LOT 59: the live clock (Sun, sky, minute ticker) is the page's autonomous change; no camera motion on its own.
    pause() { stopApproach(); api.pauseClock(); return { ok: true, effect: ['scene-clock'] }; },
    resume() { api.resumeClock(); if (approach) { approach.at = win.performance.now(); runApproach(); } return { ok: true, effect: ['scene-clock'] }; },
    dispose: stopApproach,
  });
}
