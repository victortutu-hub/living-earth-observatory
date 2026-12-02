// LOT 58: Living Himalaya tour adapter, on the page's perfApi() (src/himalaya/himalaya-app.js, LOT 19).
// Presets = the lumi-himalaya-perf scenarios A, B, C, E, prepared with the same steps as createPerfRunner()
// (prepareSummit / the overview scenario).
import { PERF_TIMES } from '../../../src/himalaya/perf/perf-run.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api) {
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
    A: (signal) => summit('everest', { time: PERF_TIMES.day }, signal),
    B: (signal) => summit('everest', { time: PERF_TIMES.day, routes: true }, signal),
    C: (signal) => summit('everest', { time: PERF_TIMES.night }, signal),
    E: async (signal) => {
      api.setRoutes({ showRoutes: false, showCamps: false });
      api.setTime(PERF_TIMES.day);
      api.overview();
      if (!(await waitUntil(() => scene.snapshot().overviewIdle === true, 30000, signal))) return { ok: false, error: 'overview not idle within 30 s' };
      await settle(10, signal);
      return { ok: true };
    },
  };

  return Object.freeze({
    applyPreset: async (preset, { signal } = {}) => (scene ? scenarios[preset.scenario](signal) : { ok: false, error: 'Living Himalaya scene unavailable (no WebGL scene)' }),
    setFrameProbe: (probe) => scene?.setFrameProbe(probe),
    scene: () => {
      const s = api.state();
      const sky = scene?.skySnapshot?.() || null;
      return { activeId: s.activeId, terrainMode: s.terrainMode, routes: { showRoutes: s.showRoutes, showCamps: s.showCamps }, time: s.time, view: s.view, sky: sky ? { status: sky.status, regime: sky.regime ?? null } : null };
    },
    // No hook in perfApi() for the live clock (Sun, sky) or the camera flights; LOT 58 adds no API: nothing paused.
    pause: () => ({ ok: false, error: 'Living Himalaya exposes no pause hook (live clock, camera flights); nothing paused', effect: [] }),
    resume: () => ({ ok: false, error: 'Living Himalaya exposes no pause hook; nothing to resume', effect: [] }),
  });
}
