// LOT 58: Living Earth tour adapter, on the page's perfApi() (src/earth/living-earth-module.js, LOT 28).
// Presets = the lumi-earth-perf scenarios A-D, prepared with the same steps as createEarthPerfRunner().prepare.
// LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf dates; the frame scene carries the
// runtime's pending core signals (a LIVE record can coexist with EONET / the surface still pending, within their
// grace, src/earth/earth-runtime-state.js) and the EONET event chosen by editorialSelection (pinned with ?tourEonet=<id>).
import * as THREE from 'three';
import { DEFAULT_VIEW, nightView } from '../../../src/earth/perf/earth-perf-run.js';
import { editorialSelection } from '../../../src/earth/reel-timeline.js';
import { createEventUtils } from '../../../src/earth/event-utils.js';
import { categoryColors, fallbackColor, futureDateToleranceMs } from '../../../src/earth/eonet-config.js';
import { tourSceneTimes } from '../tour-times.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

/** The EONET event of the tour: the first of editorialSelection over the page's filtered events (the reel's own
 *  choice), or the pinned id when it is among them. Reads the events from the page's ?debug state (existing hook). */
export function chooseEonetEvent({ events, pinnedId = null, utils }) {
  if (!Array.isArray(events) || events.length === 0) return { status: 'no-events', chosen: null, candidates: 0, pinned: pinnedId };
  const pinned = pinnedId ? events.find((e) => e.id === pinnedId) : null;
  const picks = editorialSelection(events, 3, utils).filter((e) => utils.eventLonLat(e));
  const event = pinned || picks[0] || null;
  if (!event) return { status: 'no-located-event', chosen: null, candidates: events.length, pinned: pinnedId };
  const where = utils.eventLonLat(event);
  const date = event.geometry?.at?.(-1)?.date || event.geometry?.[0]?.date || null;
  return {
    status: pinned ? 'pinned' : pinnedId ? 'pin-not-found (editorial choice used)' : 'editorial-selection',
    chosen: { id: event.id, title: event.title, category: utils.eventCategory(event), date, lon: where?.lon ?? null, lat: where?.lat ?? null, link: event.link || null },
    candidates: events.length,
    alternatives: picks.filter((e) => e !== event).map((e) => ({ id: e.id, title: e.title })),
    pinned: pinnedId,
  };
}

export function createTourAdapter(api, { win = window } = {}) {
  let pausedState = null;
  const utils = createEventUtils({ THREE, categoryColors, fallbackColor, futureDateToleranceMs });
  const pinnedId = new URLSearchParams(win.location.search).get('tourEonet');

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
    C: (signal) => prepare({ time: tourSceneTimes().earthHistoricalDay }, signal),
    D: async (signal) => {
      api.setTime(null); // live: the night side at the time of the run
      await settle(5, signal);
      return prepare({ time: null, view: nightView(api.sunDirection()) }, signal);
    },
  };

  return Object.freeze({
    applyPreset: (preset, { signal } = {}) => scenarios[preset.scenario](signal),
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    scene: () => {
      const time = api.timeSnapshot();
      const debugState = win.__livingEarthDebug?.state;
      return {
        sceneTime: time.iso, time, fields: api.fieldStatus(), view: api.view(),
        runtime: api.runtime(),
        eonet: debugState ? chooseEonetEvent({ events: debugState.filtered, pinnedId, utils }) : { status: 'events-unavailable (load the page with ?debug)', chosen: null, candidates: 0, pinned: pinnedId },
      };
    },
    /** Earth's autonomous motion is the auto-rotation and the data-rhythm camera: both stop, and come back on resume. */
    pause() {
      if (!pausedState) { pausedState = api.state(); api.prepare(); }
      return { ok: true, effect: ['auto-rotate', 'data-rhythm'] };
    },
    async resume() {
      if (!pausedState) return { ok: true, effect: [] };
      const saved = pausedState;
      pausedState = null;
      const now = api.state();
      await api.restore({ ...saved, view: now.view, time: now.time, fields: now.fields });
      return { ok: true, effect: ['auto-rotate', 'data-rhythm'] };
    },
  });
}
