// LOT 58: Living Himalaya tour adapter, on the page's perfApi() (src/himalaya/himalaya-app.js, LOT 19).
// Presets = the lumi-himalaya-perf scenarios A, B, C, E, prepared with the same steps as createPerfRunner()
// (prepareSummit / the overview scenario). LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf
// dates; pause / resume through the perfApi clock hooks (pauseClock / resumeClock).
import { tourSceneTimes } from '../tour-times.js';
import { sentinelStatus } from './himalaya-tour-helpers.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api, { win = window } = {}) {
  const { scene } = api;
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
    applyPreset: async (preset, { signal } = {}) => (scene ? scenarios[preset.scenario](signal) : { ok: false, error: 'Living Himalaya scene unavailable (no WebGL scene)' }),
    setFrameProbe: (probe) => scene?.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    sourceStatus: () => ({ sentinel2L2a: sentinelStatus(win.__livingHimalayaDebug?.snapshot?.().satellite) }),
    scene: () => {
      const s = api.state();
      const sky = scene?.skySnapshot?.() || null;
      const debug = win.__livingHimalayaDebug?.snapshot?.() || null; // always present on the page (LOT 21)
      return {
        sceneTime: debug?.time?.date ?? null, activeId: s.activeId, terrainMode: s.terrainMode,
        routes: { showRoutes: s.showRoutes, showCamps: s.showCamps }, time: s.time, view: s.view,
        sky: sky ? { status: sky.status, regime: sky.regime ?? null } : null,
        runtime: debug?.runtime ?? null, provenance: debug?.provenance ?? null, clockPaused: api.clockPaused(), chrome: api.chrome(),
        // LOT 60: the Sentinel-2 image of the summit (shown, or why not) and the Terrarium overview tiles
        satellite: debug?.satellite ? { status: debug.satellite.status, shown: debug.satellite.shown, level: debug.satellite.level, pass: debug.satellite.selection?.pass?.datetime ?? null, reason: debug.satellite.reason ?? null } : null,
        imageNote: debug?.imageNote ?? null, overviewIdle: scene?.snapshot?.().overviewIdle ?? null,
      };
    },
    // LOT 59: the live clock (Sun, sky, minute ticker) is the page's autonomous change; no camera motion on its own.
    pause() { api.pauseClock(); return { ok: true, effect: ['scene-clock'] }; },
    resume() { api.resumeClock(); return { ok: true, effect: ['scene-clock'] }; },
  });
}
