// LOT 58: Living Himalaya tour adapter, on the page's perfApi() (src/himalaya/himalaya-app.js, LOT 19).
// Presets = the lumi-himalaya-perf scenarios A, B, C, E, prepared with the same steps as createPerfRunner()
// (prepareSummit / the overview scenario). LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf
// dates; pause / resume through the perfApi clock hooks (pauseClock / resumeClock).
// LOT 61: everest-sunrise - the latest past sunrise (Astronomy Engine), a time-lapse driven by the director's cue (the score
// clock): the page's own Sun, sky and lit terrain at the scene instant, sub-minute steps. The Sentinel-2 image is not used:
// the page drapes it unlit (lighting as captured), so it cannot show a sunrise.
import { loadAstronomyEngine } from '../../../src/earth/astronomy-runtime.js';
import { computeSun } from '../../../src/himalaya/sun-position.js';
import { skyBarSegment } from '../../../src/himalaya/himalaya-sky.js';
import { EVEREST, latestEverestSunrise, tourSceneTimes } from '../tour-times.js';
import { lapseMs, lapseSpan, sentinelStatus } from './himalaya-tour-helpers.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api, { win = window } = {}) {
  const { scene } = api;
  // From the Kangshung side (east), inside the GLO-30 patch, looking up at the lit face: terrain and sky only in the frame.
  const SUNRISE_VIEW = { target: [582.1, 6.6, 375.3], camera: [589, 7.05, 374.6] };
  let lapse = null; // { span, Astronomy, t, at, frame, minute }

  const sceneMs = () => lapseMs(lapse.span.iso, lapse.t);
  function drawLapse() {
    const date = new Date(sceneMs());
    const minute = Math.floor(date.getTime() / 60000);
    if (minute !== lapse.minute) { lapse.minute = minute; api.setTime(new Date(minute * 60000).toISOString()); } // the page's own clock
    const sun = computeSun({ date, lat: EVEREST.lat, lon: EVEREST.lon, heightM: EVEREST.elevationM, Astronomy: lapse.Astronomy });
    scene.setSun({ ...sun, lat: EVEREST.lat, lon: EVEREST.lon });
    scene.setSky({ date, lat: EVEREST.lat, lon: EVEREST.lon, heightM: EVEREST.elevationM, sun, Astronomy: lapse.Astronomy });
  }
  function stopLapse() { if (lapse?.frame) win.cancelAnimationFrame(lapse.frame); if (lapse) lapse.frame = null; }
  function runLapse() {
    if (lapse.frame) return;
    const step = () => {
      const now = win.performance.now();
      lapse.t += (now - lapse.at) / 1000;
      lapse.at = now;
      drawLapse();
      lapse.frame = win.requestAnimationFrame(step);
    };
    lapse.frame = win.requestAnimationFrame(step);
  }
  async function sunrise(signal) {
    const Astronomy = await loadAstronomyEngine();
    const found = Astronomy ? latestEverestSunrise(Astronomy) : null;
    if (!found) return { ok: false, error: 'sunrise not computed (Astronomy Engine unavailable)' };
    const span = lapseSpan(found.iso);
    const base = await summit('everest', { time: span.from }, signal);
    if (!base.ok) return base;
    api.setImageMode('lit');
    scene.setView(SUNRISE_VIEW.target, SUNRISE_VIEW.camera);
    lapse = { span, Astronomy, t: 0, at: win.performance.now(), frame: null, minute: null };
    drawLapse(); // held at its first instant until the cue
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
    applyPreset: async (preset, { signal } = {}) => (scene ? (stopLapse(), lapse = null, preset.scenario ? scenarios[preset.scenario](signal) : sunrise(signal)) : { ok: false, error: 'Living Himalaya scene unavailable (no WebGL scene)' }),
    setFrameProbe: (probe) => scene?.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    cue(t) { if (lapse) { lapse.t = t; lapse.at = win.performance.now(); runLapse(); } },
    sourceStatus: () => ({ astronomy: { state: 'ready', value: 'computed for the scene time', phase: null, reason: null, updated: null }, himalayaTerrainGlo30: lapse ? { state: 'ready', value: 'local asset, uniform albedo lit by the computed Sun', phase: null, reason: null, updated: null } : { state: 'declared', value: 'LOCAL ASSET', phase: null, reason: null, updated: null }, sentinel2L2a: sentinelStatus(win.__livingHimalayaDebug?.snapshot?.().satellite) }),
    scene: () => {
      const s = api.state();
      const sky = scene?.skySnapshot?.() || null;
      const debug = win.__livingHimalayaDebug?.snapshot?.() || null; // always present on the page (LOT 21)
      return {
        sceneTime: lapse ? new Date(sceneMs()).toISOString() : debug?.time?.date ?? null, sunrise: lapse?.span ?? null,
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
    pause() { stopLapse(); api.pauseClock(); return { ok: true, effect: ['scene-clock'] }; },
    resume() { api.resumeClock(); if (lapse) { lapse.at = win.performance.now(); lapse.minute = null; runLapse(); } return { ok: true, effect: ['scene-clock'] }; },
    dispose: stopLapse,
  });
}
