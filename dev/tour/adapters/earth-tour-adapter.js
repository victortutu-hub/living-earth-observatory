// LOT 58: Living Earth tour adapter, on the page's perfApi() (src/earth/living-earth-module.js, LOT 28).
// Perf presets = the lumi-earth-perf scenarios A-D, prepared with the same steps as createEarthPerfRunner().prepare.
// LOT 59: scene times from the run (dev/tour/tour-times.js), not the perf dates; the frame scene carries the
// runtime's pending core signals and the EONET event chosen by editorialSelection (pinned with ?tourEonet=<id>).
// LOT 60: the tour presets (documentary: slow camera, long shots, no spectacular zoom), all at the real time of the run:
//   terminator   - the camera above the dawn terminator at the equator (the longitude 90 deg west of the subsolar point,
//                  from the Sun direction the scene renders), almost still;
//   living-earth - the sunlit disc, turning slowly;
//   himalaya-descent (LOT 61) - 5.2 -> 3.1 (the minimum distance) above Everest, the peaks layer on; live time when the
//                  Himalaya is in daylight, else the latest past 06:15 UTC (said by the caption's date and time);
//   eonet-event  - a 6.5 s camera move to the chosen event (focusOnLonLat), then still, the event centred. LOT 77: behind a dip, from the
//                  disc with the event 16 deg (9:16: 8 deg) off centre (approachStart), so it stays in the central third.
// setChrome: the page's existing capture mode (panels hidden), the tour's caption carries the provenance.
import * as THREE from 'three';
import { DEFAULT_VIEW, nightView } from '../../../src/earth/perf/earth-perf-run.js';
import { createEventUtils } from '../../../src/earth/event-utils.js';
import { createGeoUtils } from '../../../src/earth/geo.js';
import { categoryColors, fallbackColor, futureDateToleranceMs } from '../../../src/earth/eonet-config.js';
import { loadAstronomyEngine } from '../../../src/earth/astronomy-runtime.js';
import { approachStart, chooseEonetEvent, gibsStatus, himalayaSunlit, sunlitLon, terminatorAtEquator, terrainStatus, viirsStatus } from './earth-tour-helpers.js';
import { tourSceneTimes } from '../tour-times.js';
import { simulatedTime } from '../simulated-time.js';
import { EONET_ANSWER, eventsReady, keptAnswerStatus } from './eonet-answer.js';
import { atlasStatus } from '../../../src/core/status-store.js';
import { runtimeControl } from '../../../src/core/runtime/runtime-control.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export const DISC_VIEW = Object.freeze({ lat: 12, distance: 6.6 }); // the whole disc, centred
export const LIVING_EARTH_ROTATE_SPEED = 0.22; // OrbitControls units; slower than the reel's slowOrbit (0.34)
export const DESCENT = Object.freeze({ lon: 86.92521, lat: 27.98806, from: { lon: 74, lat: 16, distance: 5.2 }, distance: 3.1, durationSec: 5.2 });
// LOT 72, 9:16: the narrow frame ends on the whole chain, not on Everest - the 20 peaks of the layer (Nanga Parbat and the Karakoram to
// Kangchenjunga; their markers stand at 1.07 globe radii) across 0.11-0.80 of the width and in 0.43-0.71 of the height (offline projection,
// fov 45 degrees, checked on a render). Same start, same length.
export const DESCENT_PORTRAIT = Object.freeze({ lon: 82.5, lat: 34, distance: 3.46 });
// LOT 77: the shot opens (behind a dip) on the disc with the event a few degrees from the centre, then a slow arc and push-in onto
// it: the event in the central third for the whole shot (v4 1009Z: a 140 deg move from the dawn terminator left it at the edge at
// 20 s). 16 deg in 16:9; 8 deg in 9:16 (its narrow width: the central third and the subject zone 0.40-0.76 of the height).
export const EONET_FLIGHT = Object.freeze({ distance: 3.9, durationSec: 6.5, fromDistance: 6.6, approachDeg: Object.freeze({ landscape: 16, portrait: 8 }) });

export function createTourAdapter(api, { win = window } = {}) {
  let pausedState = null;
  let afterFlight = null; // owned timer: the camera held still once a flight ends
  const utils = createEventUtils({ THREE, categoryColors, fallbackColor, futureDateToleranceMs });
  const geo = createGeoUtils(THREE);
  const pinnedId = new URLSearchParams(win.location.search).get('tourEonet');
  // TOUR-FIX-02: the events, asked for from the start (eonet-answer.js: the answer of the pre-flight when NASA is slow); a preset of a
  // run waits for them. In the pre-flight nothing waits here: it looks for them itself.
  const receivedAt = new URLSearchParams(win.location.search).get('tourEonetAt');
  const eonetRecord = () => atlasStatus.getSourceStatus('eonet');
  const eventsOwner = new AbortController(); // aborted by dispose()
  let answer = null;
  const debug = win.__livingEarthDebug;
  const arriving = !debug?.appServices ? Promise.resolve(null) : eventsReady({
    signal: eventsOwner.signal, receivedAt, limits: pinnedId ? EONET_ANSWER : { ...EONET_ANSWER, limitMs: EONET_ANSWER.warmLimitMs },
    page: { count: () => debug.state.events?.length ?? 0, status: eonetRecord, load: () => debug.appServices.eonetApp.loadEvents({ silent: true }), control: runtimeControl },
  }).then((x) => { answer = x; return x; });
  arriving.catch(() => {}); // disposed meanwhile
  const events = async () => (pinnedId && (await arriving)) || { ok: true };
  // The page's "Loading ..." line covers its whole view and, once a second load replaces the first, is never hidden: not in the tour's frame.
  let noLoadingLine = null;
  function hideLoadingLine(on) {
    if (on && !noLoadingLine) { noLoadingLine = win.document.createElement('style'); noLoadingLine.textContent = '#loading { display: none !important; }'; win.document.head.append(noLoadingLine); }
    if (!on) { noLoadingLine?.remove(); noLoadingLine = null; }
  }
  // LOT 67: the scene time of the terminator (the Moon's instant): live (null), or the simulated one (development, said on every
  // frame by the director). The other presets keep the real time: at a later scene time the page has no EONET event to show.
  const runTime = simulatedTime(win.location.search, 'tourAt')?.toISOString() ?? null;
  // At the simulated time the page drops its events: the choice made before it, with the real observation date, is kept.
  let keptEonet = null;
  // LOT 76: the Sun at the event (Astronomy Engine, the module the page itself loads); the choice waits for it.
  let astronomy = null;
  loadAstronomyEngine().then((A) => { astronomy = A; }, () => {});
  const eonet = () => {
    if (keptEonet) return keptEonet;
    const debugState = win.__livingEarthDebug?.state;
    if (!debugState) return { status: 'events-unavailable (load the page with ?debug)', chosen: null, candidates: 0, pinned: pinnedId };
    if (!astronomy) return { status: 'sun ephemeris loading (Astronomy Engine)', chosen: null, candidates: debugState.filtered?.length ?? 0, pinned: pinnedId };
    return chooseEonetEvent({ events: debugState.filtered, pinnedId, utils, astronomy, at: new Date() }); // the event is shown at the real time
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

  /** LOT 70: the page's damped controls go on turning for a while after the auto-rotation stops (0.2-0.3 degrees, 5-7 px of sky): the view
   *  is set again until it stays where it was put. */
  async function placeStill(view, signal) {
    for (let i = 0; i < 40; i++) {
      api.setView(view.target, view.camera);
      await settle(10, signal);
      const at = api.view().camera;
      if (Math.hypot(...at.map((x, k) => x - view.camera[k])) < 5e-5) break;
    }
    api.setView(view.target, view.camera);
    await settle(2, signal);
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

  // LOT 70: the programs of the event marks (MeshBasicMaterial variants) are compiled at their first draw, at 16 s on screen: 50-117 ms
  // when the driver has not cached them. They are drawn once here, while the page waits behind the Moon; three.js drops a program with
  // the last material that uses it (the marks are rebuilt at each change), so one material of each kind is kept until dispose().
  const warmMaterials = [];
  async function warmMarks(signal) {
    const e = eonet().chosen;
    if (warmMaterials.length || !e || !Number.isFinite(e.lon)) return;
    api.setMarkers({ eventId: e.id, lon: e.lon, lat: e.lat, color: categoryColors[e.category] || fallbackColor });
    const view = { target: [0, 0, 0], camera: geo.lonLatToVec3(e.lon, e.lat, EONET_FLIGHT.distance).toArray() };
    api.setView(view.target, view.camera);
    const copies = [];
    try {
      await settle(5, signal);
      const kinds = new Set(); const found = [];
      api.scene.traverse((o) => {
        const m = o.material;
        if (!o.isMesh || !m?.isMeshBasicMaterial) return;
        const kind = [o.isInstancedMesh, o.instanceColor !== null, m.transparent, m.side, m.blending, Boolean(m.map), m.vertexColors, m.fog, m.toneMapped, m.alphaTest > 0, Boolean(o.geometry.attributes.uv)].join();
        if (!kinds.has(kind)) { kinds.add(kind); found.push(o); }
      });
      for (const o of found) {
        const copy = o.clone(false); copy.material = o.material.clone(); copy.visible = true; copy.frustumCulled = false;
        copy.userData = {}; // outside the marker groups: the page does not update the copy
        warmMaterials.push(copy.material); copies.push(copy); api.scene.add(copy);
      }
      await settle(5, signal);
    } finally {
      for (const copy of copies) { copy.removeFromParent(); if (copy.isInstancedMesh) copy.dispose(); }
      api.setMarkers({ eventId: null });
    }
  }

  const tourPresets = {
    async terminator(signal) {
      const there = await events();
      if (!there.ok) return there;
      if (runTime && !keptEonet) { await waitUntil(() => Boolean(eonet().chosen), 15000, signal); if (eonet().chosen) keptEonet = eonet(); }
      await warmMarks(signal);
      const base = await prepare({ time: runTime }, signal); // live time, fields off, still camera
      if (!base.ok) return base;
      await settle(5, signal); // the Sun at the scene time first
      const view = discView(terminator().dawnLon);
      await placeStill(view, signal);
      return { ok: true };
    },
    async 'living-earth'(signal) {
      const there = await events();
      if (!there.ok) return there;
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
      api.setMarkers({ eventId: choice.chosen.id, lon: choice.chosen.lon, lat: choice.chosen.lat, color: categoryColors[choice.chosen.category] || fallbackColor });
      const start = approachStart(api.view().camera, geo.lonLatToVec3(choice.chosen.lon, choice.chosen.lat, 1).toArray(), EONET_FLIGHT.approachDeg[win.innerWidth < win.innerHeight ? 'portrait' : 'landscape']); // LOT 77
      api.setView([0, 0, 0], start.map((x) => x * EONET_FLIGHT.fromDistance));
      api.focusOnLonLat(choice.chosen.lon, choice.chosen.lat, EONET_FLIGHT.distance, { durationSec: EONET_FLIGHT.durationSec, centred: true });
      holdAfter(EONET_FLIGHT.durationSec); // still once arrived (the flight's end turns the auto-rotation on)
      await settle(3, signal); // the move itself is the shot: ready as soon as it is under way
      return { ok: true };
    },
    async 'himalaya-descent'(signal) {
      api.setTime(null);
      await settle(5, signal);
      const t = terminator();
      const time = himalayaSunlit({ lon: t.subsolarLon, lat: t.subsolarLat }) ? null : tourSceneTimes().himalayaDay;
      const base = await prepare({ time, view: { target: [0, 0, 0], camera: geo.lonLatToVec3(DESCENT.from.lon, DESCENT.from.lat, DESCENT.from.distance).toArray() } }, signal);
      if (!base.ok) return base;
      await api.showHimalayaPeaks();
      const end = win.innerWidth < win.innerHeight ? DESCENT_PORTRAIT : DESCENT;
      api.focusOnLonLat(end.lon, end.lat, end.distance, { durationSec: DESCENT.durationSec, centred: true });
      holdAfter(DESCENT.durationSec);
      await settle(3, signal);
      return { ok: true };
    },
  };

  return Object.freeze({
    applyPreset: (preset, { signal } = {}) => { clearAfterFlight(); api.setMarkers({ eventId: null }); return preset.scenario ? scenarios[preset.scenario](signal) : tourPresets[preset.id](signal); },
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => { hideLoadingLine(mode === 'none'); return api.setChrome(mode, { labels }); },
    sourceStatus: () => {
      const signals = win.__livingEarthDebug?.appServices?.runtimeSignals?.();
      const kept = keptAnswerStatus(answer, eonetRecord());
      return {
        ...(kept ? { eonet: kept } : {}),
        gibs: gibsStatus(signals?.surface, signals?.regional, signals?.observedSurface), terrariumTiles: terrainStatus(signals?.terrain),
        gibsViirs: viirsStatus(signals?.observedSurface), // LOT 78
        // A past scene time is computed, not live.
        ...(api.timeSnapshot().mode === 'live' ? {} : { astronomy: { state: 'ready', value: 'computed for the scene time', phase: null, reason: null, updated: null } }),
      };
    },
    scene: () => {
      const time = api.timeSnapshot();
      return {
        sceneTime: time.iso, simulated: Boolean(runTime) && time.iso === runTime, time, fields: api.fieldStatus(), view: api.view(), chrome: api.chrome(),
        runtime: api.runtime(),
        terminator: terminator(),
        regional: win.__livingEarthDebug?.appServices?.runtimeSignals?.().regional ?? null,
        terrain: win.__livingEarthDebug?.appServices?.runtimeSignals?.().terrain ?? null,
        observedSurface: win.__livingEarthDebug?.appServices?.runtimeSignals?.().observedSurface ?? null, // LOT 78
        eonet: eonet(),
        eonetAnswer: answer?.ok ? { from: answer.from, receivedAt: answer.receivedAt } : null, // TOUR-FIX-02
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
    dispose: () => { clearAfterFlight(); eventsOwner.abort(new DOMException('tour stopped', 'AbortError')); hideLoadingLine(false); for (const m of warmMaterials.splice(0)) m.dispose(); },
  });
}
