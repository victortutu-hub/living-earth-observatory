// LOT 58: Living Earth tour adapter, on the page's perfApi() (src/earth/living-earth-module.js, LOT 28).
// Presets = the lumi-earth-perf scenarios A-D, prepared with the same steps as createEarthPerfRunner().prepare.
import { EARTH_PERF_TIMES } from '../../../src/earth/perf/earth-perf-schema.js';
import { DEFAULT_VIEW, nightView } from '../../../src/earth/perf/earth-perf-run.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api) {
  let pausedState = null;

  async function prepare({ time = null, fields = { wind: false, currents: false }, view = DEFAULT_VIEW }, signal) {
    api.prepare(); // as the perf run: auto-rotate and data rhythm off (a static camera)
    await api.setFields(fields);
    api.setTime(time);
    api.setView(view.target, view.camera);
    if (fields.wind || fields.currents) {
      const ok = await waitUntil(() => { const s = api.fieldStatus(); return (!fields.wind || s.wind === 'on') && (!fields.currents || s.currents === 'on'); }, READY_TIMEOUT_MS, signal);
      if (!ok) return { ok: false, error: `live wind / currents not ready within ${READY_TIMEOUT_MS / 1000} s (${JSON.stringify(api.fieldStatus())})` };
    }
    await settle(10, signal);
    return { ok: true };
  }

  const scenarios = {
    A: (signal) => prepare({}, signal),
    B: (signal) => prepare({ fields: { wind: true, currents: true } }, signal),
    C: (signal) => prepare({ time: EARTH_PERF_TIMES.historicalDay }, signal),
    D: async (signal) => {
      api.setTime(EARTH_PERF_TIMES.night);
      await settle(5, signal); // the Sun moves to the scene time first
      return prepare({ time: EARTH_PERF_TIMES.night, view: nightView(api.sunDirection()) }, signal);
    },
  };

  return Object.freeze({
    applyPreset: (preset, { signal } = {}) => scenarios[preset.scenario](signal),
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    scene: () => ({ time: api.timeSnapshot(), fields: api.fieldStatus(), view: api.view() }),
    /** Earth's autonomous motion is the auto-rotation and the data-rhythm camera: both stop, and come back on resume. */
    pause() {
      if (!pausedState) { pausedState = api.state(); api.prepare(); }
      return { ok: true, effect: ['auto-rotate', 'data-rhythm'] };
    },
    async resume() {
      if (!pausedState) return { ok: true, effect: [] };
      const saved = pausedState;
      pausedState = null;
      await api.restore({ ...saved, view: api.state().view, time: api.state().time, fields: api.state().fields });
      return { ok: true, effect: ['auto-rotate', 'data-rhythm'] };
    },
  });
}
