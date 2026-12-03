// LOT 58: Living Earth tour adapter, on the page's perfApi() (src/earth/living-earth-module.js, LOT 28).
// Perf presets = the lumi-earth-perf scenarios A-D, prepared with the same steps as createEarthPerfRunner().prepare.
// LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf dates; the frame scene carries the
// runtime's pending core signals and the EONET event chosen by editorialSelection (pinned with ?tourEonet=<id>).
// LOT 60: the tour presets (documentary: slow camera, long shots, no spectacular zoom), all at the real time of the run:
//   terminator   - the camera above the dawn terminator at the equator (the longitude 90 deg west of the subsolar point,
//                  from the Sun direction the scene renders), almost still;
//   living-earth - the sunlit disc, turning slowly;
//   eonet-event  - a 6.5 s camera move to the chosen event (focusOnLonLat), then still, the event centred.
// setChrome: the page's existing capture mode (panels hidden), the tour's caption carries the provenance.
import * as THREE from 'three';
import { DEFAULT_VIEW, nightView } from '../../../src/earth/perf/earth-perf-run.js';
import { createEventUtils } from '../../../src/earth/event-utils.js';
import { createGeoUtils } from '../../../src/earth/geo.js';
import { categoryColors, fallbackColor, futureDateToleranceMs } from '../../../src/earth/eonet-config.js';
import { chooseEonetEvent, gibsStatus, sunlitLon, terminatorAtEquator } from './earth-tour-helpers.js';
import { tourSceneTimes } from '../tour-times.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export const DISC_VIEW = Object.freeze({ lat: 12, distance: 6.6 }); // the whole disc, centred
export const LIVING_EARTH_ROTATE_SPEED = 0.22; // OrbitControls units; slower than the reel's slowOrbit (0.34)
export const EONET_FLIGHT = Object.freeze({ distance: 3.9, durationSec: 6.5 });

export function createTourAdapter(api, { win = window } = {}) {
  let pausedState = null;
  let afterFlight = null; // owned timer: the camera held still once a flight ends
  const utils = createEventUtils({ THREE, categoryColors, fallbackColor, futureDateToleranceMs });
  const geo = createGeoUtils(THREE);
  const pinnedId = new URLSearchParams(win.location.search).get('tourEonet');
  const eonet = () => {
    const debugState = win.__livingEarthDebug?.state;
    return debugState ? chooseEonetEvent({ events: debugState.filtered, pinnedId, utils }) : { status: 'events-unavailable (load the page with ?debug)', chosen: null, candidates: 0, pinned: pinnedId };
  };
  const terminator = () => terminatorAtEquator(geo.vec3ToLonLat(new THREE.Vector3(...api.sunDirection())));
  const clearAfterFlight = () => { if (afterFlight !== null) win.clearTimeout(afterFlight); afterFlight = null; };
  const holdAfter = (seconds) => { clearAfterFlight(); afterFlight = win.setTimeout(() => { afterFlight = null; api.setAutoRotate(false); }, seconds * 1000 + 150); };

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

  const discView = (lon) => ({ target: [0, 0, 0], camera: geo.lonLatToVec3(lon, DISC_VIEW.lat, DISC_VIEW.distance).toArray() });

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

  const tourPresets = {
    async terminator(signal) {
      const base = await prepare({}, signal); // live time, fields off, still camera
      if (!base.ok) return base;
      await settle(5, signal); // the Sun at the scene time first
      const view = discView(terminator().dawnLon);
      api.setView(view.target, view.camera);
      await settle(5, signal);
      return { ok: true };
    },
    async 'living-earth'(signal) {
      const base = await prepare({}, signal);
      if (!base.ok) return base;
      const view = discView(sunlitLon(terminator().subsolarLon, eonet().chosen?.lon));
      api.setView(view.target, view.camera);
      api.setAutoRotate(true, LIVING_EARTH_ROTATE_SPEED);
      return { ok: true };
    },
    async 'eonet-event'(signal) {
      const choice = eonet();
      if (!choice.chosen || !Number.isFinite(choice.chosen.lon)) return { ok: false, error: `no EONET event to show (${choice.status})` };
      if (pinnedId && choice.status !== 'pinned') return { ok: false, error: `the pre-flight event ${pinnedId} is no longer in the page's events` };
      await api.setFields({ wind: false, currents: false });
      api.setTime(null);
      api.prepare();
      api.focusOnLonLat(choice.chosen.lon, choice.chosen.lat, EONET_FLIGHT.distance, { durationSec: EONET_FLIGHT.durationSec, centred: true });
      holdAfter(EONET_FLIGHT.durationSec); // still once arrived (the flight's end turns the auto-rotation on)
      await settle(3, signal); // the move itself is the shot: ready as soon as it is under way
      return { ok: true };
    },
  };

  return Object.freeze({
    applyPreset: (preset, { signal } = {}) => { clearAfterFlight(); return preset.scenario ? scenarios[preset.scenario](signal) : tourPresets[preset.id](signal); },
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }),
    sourceStatus: () => ({ gibs: gibsStatus(win.__livingEarthDebug?.appServices?.runtimeSignals?.().surface) }),
    scene: () => {
      const time = api.timeSnapshot();
      return {
        sceneTime: time.iso, time, fields: api.fieldStatus(), view: api.view(), chrome: api.chrome(),
        runtime: api.runtime(),
        terminator: terminator(),
        eonet: eonet(),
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
    dispose: clearAfterFlight,
  });
}
