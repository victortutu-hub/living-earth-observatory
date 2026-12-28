// COS-02: the page of Living Cosmos: what is asked for and when, the interface, the loop.
// Local page: it is linked from nowhere and is not in the deploy archive, so it is not in the registry of observatories
// either; it starts here directly and not through the module host (COS-05 will register it).
//
// Order of the requests: the metadata and the 25 pc set, then (the first picture drawn) the Gaia map and, on the desktop,
// the 100 pc set. On a phone the full set is asked for only with "Load all stars". Everything is local.
// COS-03: two views of the same stars, the 3D one and the colour-brightness diagram, with the flight between them.
// COS-04: a star is chosen (pointer, search), has its panel, and the camera flies to it; the stars with planets. The names and
// the planets (cosmos-names.json) are asked for after the first picture.
// COS-04c: the Gaia DR4 numbers of all the stars (cosmos-ids.bin, 2.4 MB) are asked for only when a star without a name is chosen
// or a Gaia number is searched.
// COS-06: the sky from another star: the flight to the star, then into it, turned to the Sun; the camera only turns and zooms
// there; the panel "This sky" says what the data hold and what they lack. No new request: everything comes from the loaded set.
// COS-06c: no light cap: brightness above magnitude 0 is a glare (cosmos-scene.js), in every view; the way into the star changes
// everything that differs between the two views gradually; below 0.1 pc distances are written in AU.
// COS-06b: the Time mode: the stars move on straight lines (PREDICTED from OBSERVED data), on the GPU, over ±2 million years, in
// the 3D view and in the sky of another star; the motions (cosmos-motion.bin) are asked for only when the mode is first opened.
// COS-06g: the sky from Earth (the Sun as the host, by the same rules) and the figures of the constellations (INTERPRETIVE), which
// follow their stars in time; cosmos-figures.json is asked for only when the figures are first shown.
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { createCosmosData, relationTeff, starColoursOf } from './cosmos-data.js';
import { LEGEND, RAMP, legendGradient, legendPosition, rampGradient, starColour } from './cosmos-colour.js';
import { FOV_DEG, cameraPosition, createCameraControl, direction, finalView, ringEdgeFade } from './cosmos-camera.js';
import { MAP_TEXT, SKY_VIEW, apparentMagnitude, brightestFrom, createSkyLook, earthTexts, entryPose, formatMagnitude, formatSkyDistance, lookToward, skyTexts, sunMagnitudeFrom } from './cosmos-sky-view.js';
import { FIGURES_TEXT, createFigures, figureLines, figuresNote, missingPlace } from './cosmos-figures.js';
import { countDiagram, createFlight, flightLook, toData, toScreen } from './cosmos-hr.js';
import { createDiagramView } from './cosmos-hr-view.js';
import { createGaiaIds, gaiaNumber } from './cosmos-ids.js';
import { createStarSearch, starTitle } from './cosmos-names.js';
import { createSearchBox, createStarPanel } from './cosmos-panel.js';
import { createPointGrid, createProjector, drawnRadius, pickInSpace, pickOnDiagram } from './cosmos-pick.js';
import { SHORT_PC, formatDistance, formatLightYears, hostsWithin, shortDistanceParts, starFacts } from './cosmos-star.js';
import { arrivalDistance, arrivalView, travelMs, travelPose } from './cosmos-travel.js';
import { PARALLAX_TEXT, createOpening, openingMode, openingState } from './cosmos-opening.js';
import { GALAXY_WARNING, HALO_TEXT, escapeText, TICKS, TIME, barToYears, createCosmosMotion, formatYears, publishedText, yearsToBar } from './cosmos-motion.js';

const BASE = new URL('../../assets/cosmos/', import.meta.url);
const NO_CACHE = Object.freeze({ // local files: the browser's own cache is enough (as src/core/sky/sky-assets.js)
  get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null,
});
const SET_NEAR = 'stars-25pc'; const SET_ALL = 'stars-100pc';
const SET_RADIUS = Object.freeze({ [SET_NEAR]: 25, [SET_ALL]: 100 });
const FADE_MS = 1200;
export const SKY_BEHIND_STARS = 0.65; // after the opening the Milky Way is 35 % darker than in its flat sky, so that the neighbours stand out
const CLICK = Object.freeze({ movePx: 5, ms: 600, mouse: 8, touch: 18 }); // a press that hardly moves chooses; how far from the star it may be (px)
export const FOCUS_BLUR_PX = 2.5; // out of focus in flight, far from the distance in focus; desktop only
const SLOW_FRAME_MS = 24; // a flight whose frames take longer goes on without the blur
const SLICE = 12000; // stars prepared at a time: the loop of the opening goes on between two slices

export const isSmallDevice = (win) => Boolean(win.matchMedia?.('(max-width: 760px), (pointer: coarse)')?.matches);
export const formatCount = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** What the page asks for, in order (small: phones and tablets). */
export function loadPlan({ small }) {
  return small
    ? { first: SET_NEAR, then: null, sky: 'gaia-edr3-sky-2000.jpg' }
    : { first: SET_NEAR, then: SET_ALL, sky: 'gaia-edr3-sky-4000.jpg' };
}

/** The text of each ring: the stars within it, or what the catalogue holds when that set is not loaded. */
/**
 * COS-06f: where the label of the chosen star goes (w x h, beside the star at `at`): the first of the places around the star
 * that stays on screen and touches neither another label (`taken`) nor the interface (`avoid`), the one of before (`keep`)
 * while it still fits. When none fits, the one that covers the least interface. -> index in LABEL_SIDES(w, h).
 */
export const LABEL_SIDES = (w, h) => [[26, -54], [-26 - w, -54], [26, 20], [-26 - w, 20], [26, -h / 2], [-26 - w, -h / 2], [-w / 2, 24], [-w / 2, -24 - h]]; // right above, left above, right below, left below, right, left, under, over
const LABEL_GAP = 6;
const touches = (a, b) => a.x < b.x + b.w + LABEL_GAP && b.x < a.x + a.w + LABEL_GAP && a.y < b.y + b.h + LABEL_GAP && b.y < a.y + a.h + LABEL_GAP;
const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export function labelSpot({ at, w, h, keep = 0, taken = [], avoid = [], width, height, margin = 8 }) {
  const boxes = LABEL_SIDES(w, h).map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy, w, h }));
  const fits = (b) => b.x >= margin && b.y >= margin && b.x + b.w <= width - margin && b.y + b.h <= height - margin && !taken.some((t) => touches(b, t)) && !avoid.some((t) => touches(b, t));
  if (fits(boxes[keep]) && (keep === 0 || !fits(boxes[0]))) return keep;
  const first = boxes.findIndex(fits); if (first >= 0) return first;
  const outside = (b) => b.w * b.h - area(b, { x: margin, y: margin, w: width - 2 * margin, h: height - 2 * margin });
  const cost = boxes.map((b) => outside(b) + avoid.reduce((s, t) => s + area(b, t), 0) + 0.5 * taken.reduce((s, t) => s + area(b, t), 0));
  return cost.indexOf(Math.min(...cost));
}

export function ringTexts(radii, counts, catalogue) {
  return radii.map((r, i) => `${r} pc · ${formatCount(counts[i] ?? catalogue[r])} stars${counts[i] === null ? ' (not loaded)' : ''}`);
}

function safeStorage(win) { try { return win.sessionStorage; } catch (_) { return null; } }

export async function startCosmos({ doc = document, win = window, runtime = createRequestRuntime({ cache: NO_CACHE }), loadScene = () => import('./cosmos-scene.js'), storage = safeStorage(win) } = {}) {
  const $ = (id) => doc.getElementById(id);
  const owner = new AbortController(); const { signal } = owner;
  const canvas = $('cosmosStage'); const body = doc.body;
  const small = isSmallDevice(win); const plan = loadPlan({ small });
  const reducedMotion = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const status = (text) => { $('cosmosStatus').textContent = text; $('cosmosStatus').hidden = !text; };
  const timing = { firstFrameMs: null, allStarsMs: null, skyMs: null, idsMs: null }; // since the navigation; idsMs: how long the request took
  const request = async (key, file, responseType) => (await runtime.fetchResource({
    key: `cosmos:${key}`, url: new URL(file, BASE).href, responseType, ttl: 0, staleTtl: 0, timeout: 120_000, retries: 1, signal,
  })).data;

  let scene = null; let opening = null; let raf = 0; let destroyed = false;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    owner.abort(); runtime.abortAll('cosmos-destroyed');
    if (raf) win.cancelAnimationFrame(raf);
    raf = 0;
    opening?.skip(); // its guard too
    scene?.dispose(); scene = null;
  };
  const api = { destroy, timing, get scene() { return scene; }, get opening() { return opening; } };

  function legend(onDiagram) {
    $('cosmosLegendTitle').textContent = onDiagram ? 'Colour = measured BP−RP' : 'Colour = temperature';
    $('cosmosLegendNote').textContent = onDiagram ? 'A scale on the axis, not a temperature.' : 'Grey-white: no temperature can be read from the colour.';
    $('cosmosLegendBar').style.background = onDiagram ? rampGradient() : legendGradient();
    const ticks = onDiagram ? [-1, 0, 1, 2, 3, 4, 5, 6].map((v) => [String(v).replace('-', '−'), (v - RAMP.from) / (RAMP.to - RAMP.from)]) : LEGEND.ticks.map((t) => [`${formatCount(t)} K`, legendPosition(t)]);
    $('cosmosLegendTicks').replaceChildren(...ticks.map(([text, at]) => { const el = doc.createElement('span'); el.textContent = text; el.style.left = `${(100 * at).toFixed(1)}%`; return el; }));
  }
  legend(false);

  // ---- The first set, then the scene.
  const showInterface = () => body.classList.remove('is-starting', 'is-opening');
  let meta; let data = null; let kit; let starColours = null;
  try {
    let bytes; let colours;
    [meta, kit, bytes, colours] = await Promise.all([
      request('meta', 'cosmos-meta.json', 'json'), loadScene(), request(plan.first, `${plan.first}.bin`, 'arrayBuffer'), request('star-colour', 'cosmos-star-colour.json', 'json').catch((error) => { if (!destroyed) win.console?.warn(`cosmos: the B−V of the brightest stars could not be loaded (${error.message}); they keep the colour of Gaia`); return null; }),
    ]);
    if (destroyed) return api;
    starColours = colours && starColoursOf(meta, colours); // COS-V2-17b
    data = createCosmosData(meta, bytes, null, plan.first, starColours);
    scene = kit.createCosmosScene({ canvas, width: win.innerWidth, height: win.innerHeight, dpr: Math.min(win.devicePixelRatio || 1, 2), bloom: !small, sun: meta.sun });
  } catch (error) {
    if (destroyed) return api;
    showInterface();
    status(data ? 'The 3D view needs WebGL, which this browser does not give.' : `The star data could not be loaded (${error.message}).`);
    return api;
  }
  const { total, byRadiusPc: catalogue, bySource } = meta.counts;
  $('cosmosSources').textContent = `${formatCount(bySource['Gaia DR4'])} places from Gaia DR4; ${total - bySource['Gaia DR4']} stars that it lacks, most of them bright, from Hipparcos and other published parallaxes.`;

  let arrays = kit.createStarArrays(data.starCount());
  kit.fillStarArrays(arrays, data, 0, arrays.count);
  scene.setStars(data.positions, arrays);
  let set = plan.first;
  const nearCount = data.starCount();

  // ---- State.
  const homeView = () => finalView(win.innerWidth / win.innerHeight, small ? 25 : 100);
  let home = homeView(); let touched = false;
  const control = createCameraControl(home);
  const shows = { rings: $('cosmosShowRings').checked, uncertainty: $('cosmosShowUncertainty').checked, sky: $('cosmosShowSky').checked };
  const fades = { late: { value: 1, to: 1 }, sky: { value: 0, to: 0 }, rings: { value: shows.rings ? 1 : 0, to: shows.rings ? 1 : 0 }, calm: { value: 0, to: 0 }, hosts: { value: 0, to: 0 } };
  const pointers = new Map(); // the fingers (or the mouse button) that are down
  let skyReady = false; let dirty = true; let last = null; let continuous = false;
  const narrow = () => win.innerWidth <= 760;
  let names = null; let search = null; let hosts = null; let planetsShown = false;
  let chosen = null; let near = []; // the star in the panel; after a flight the named neighbours around it
  let travel = null; let waiting = null; let settled = 0; // the flight of the camera; the one that waits for the 3D view; 1 once at a star
  let blurAllowed = !small; let slow = { frames: 0, ms: 0 }; let camera = null;
  let sky = null; let skyWanted = null; // COS-06: the sky from a star; the star whose sky is opened at the end of the flight
  // COS-06b: the Time mode. years: from the epoch of the catalogue; rate: years per second of playback (0: paused).
  const time = { open: false, years: 0, rate: 0, speed: TIME.speeds[1], hideStill: false, details: false, motion: null, source: null, asked: null, listedAt: -1e9 };
  let moved = null; // the places of all the stars at time.years, made only on demand (picking, the brightest of a sky)
  // COS-06g: the figures. on: drawn in a sky (by default from Earth only); set: cosmos-figures.json once asked for; last: what was drawn.
  const figs = { on: false, partial: false, set: null, asked: null, last: null, drawMs: 0 };
  const figureCanvas = $('cosmosFigures'); const fctx = figureCanvas?.getContext?.('2d') ?? null;
  /** Where star i is at the time shown (the place of today without the motions, or for a star that is not moved). */
  const placeOf = (i) => (time.motion && time.years && i < time.motion.count && time.motion.moving[i] ? time.motion.placeAt(data.positions, i, time.years) : [data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2]]);
  function herePositions() {
    if (!time.motion || !time.years || time.motion.count !== data.starCount()) return data.positions;
    if (moved?.years !== time.years || moved.motion !== time.motion) moved = { years: time.years, motion: time.motion, positions: time.motion.placesAt(data.positions, time.years) };
    return moved.positions;
  }
  const timeShown = () => (time.motion && time.years ? 0 : 1); // the lines of the distance uncertainty are those of today
  const applyTime = () => scene.setTime(time.motion ? time.years / 1e6 : 0, time.open && time.motion ? (time.hideStill ? 0 : TIME.stillLight) : 1);
  const homeShift = () => (narrow() ? -0.09 : 0.055); // the Sun a little below the middle; on a phone above the panel
  const starShift = () => (narrow() ? -0.12 : 0); // a star flown to: in the middle; on a phone in the middle of what the panel leaves
  const shiftY = (k) => win.innerHeight * (homeShift() + (starShift() - homeShift()) * k);

  const diagram = createDiagramView({ doc, win, sun: meta.sun, formatCount });
  const flight = createFlight({ reducedMotion, onEnd: (target) => arrived(target) });

  // ---- Labels.
  const label = (className, text) => { const el = doc.createElement('div'); el.className = className; el.textContent = text; $('cosmosLabels').append(el); return el; };
  const widths = new Map(); // of the labels, measured when their text changes
  const sunLabel = label('cosmos-label cosmos-label-sun', 'Sun');
  const marker = label('cosmos-marker', ''); const markerLabel = label('cosmos-label cosmos-label-star', '');
  const nearLabels = [0, 1, 2, 3].map(() => label('cosmos-label cosmos-label-near', ''));
  const ringLabels = kit.RING_RADII_PC.map(() => label('cosmos-label cosmos-label-ring', ''));
  const place = (el, at, shown, dx, dy) => {
    const on = Boolean(at) && shown > 0.01 && at.x > -40 && at.x < win.innerWidth + 40 && at.y > 0 && at.y < win.innerHeight;
    el.style.visibility = on ? 'visible' : 'hidden';
    if (on) { el.style.opacity = shown.toFixed(3); el.style.transform = `translate(${Math.min(at.x + dx, win.innerWidth - (widths.get(el) ?? 0) - 8).toFixed(1)}px, ${(at.y + dy).toFixed(1)}px)`; }
  };
  const updateCounts = () => {
    const counts = kit.countWithinRings(data.columns.dist50, SET_RADIUS[set]);
    ringTexts(kit.RING_RADII_PC, counts, catalogue).forEach((text, i) => { ringLabels[i].textContent = text; widths.set(ringLabels[i], ringLabels[i].offsetWidth); });
    if (names) hosts = hostsWithin(names.entries, data.starCount());
    const withPlanets = planetsShown && hosts;
    $('cosmosCount').textContent = formatCount(withPlanets ? hosts.hosts : data.starCount());
    $('cosmosCountNote').textContent = withPlanets ? `stars with planets within ${SET_RADIUS[set]} pc` : `stars within ${SET_RADIUS[set]} pc · Gaia DR4`;
    $('cosmosHostNote').hidden = !withPlanets;
    $('cosmosHostText').textContent = withPlanets ? `${formatCount(hosts.planets)} planets, ${hosts.disputed} of them disputed · NASA Exoplanet Archive` : '';
    api.ringCounts = counts;
    diagram.setCounts(countDiagram(arrays, meta.sun.absG));
  };
  updateCounts();
  /** Where the text of a ring goes: on its near side, a little to the right; the first place that is free on screen. */
  function ringAnchor(r, cameraAt) {
    const toCamera = Math.atan2(cameraAt[1], cameraAt[0]);
    const [left, right, below] = narrow() ? [12, 150, 320] : [260, 190, 150];
    for (const turn of [0.35, 0.8, -0.8, 1.25, -1.25, Math.PI]) {
      const p = scene.project(r * Math.cos(toCamera + turn), r * Math.sin(toCamera + turn), 0);
      if (p && p.x > left && p.x < win.innerWidth - right && p.y > 110 && p.y < win.innerHeight - below) return p;
    }
    return null;
  }

  // ---- One picture.
  function draw() {
    if (sky) { drawSky(); return; }
    const u = opening.progress;
    const inOpening = u < 1;
    const way = !inOpening && travel ? travelPose(travel.from, travel.view, travel.clock.t) : null;
    const state = openingState(u, home);
    const position = inOpening ? state.position : way ? way.position : cameraPosition(control.view);
    const forward = inOpening ? state.forward : way ? way.forward : direction(control.view.az, control.view.el).map((v) => -v);
    const atStar = travel ? travel.fromSettled + (travel.toSettled - travel.fromSettled) * way.done : settled;
    camera = { position, forward, fovDeg: inOpening ? state.fovDeg : FOV_DEG, shiftY: shiftY(atStar) * state.settle };
    scene.setCamera(camera);
    scene.setFocus(way ? way.left : 1, way && blurAllowed ? FOCUS_BLUR_PX * Math.sin(Math.PI * Math.min(1, travel.clock.t)) ** 0.5 : 0);
    const { space, axes } = flightLook(flight.t);
    const rings = state.rings.map((v, i) => v * fades.rings.value * space * ringEdgeFade(position, forward, kit.RING_RADII_PC[i]));
    scene.setRings(rings); scene.setSun(state.sun); scene.setSegmentsShown(space * timeShown()); scene.setHostsShown(fades.hosts.value * space); applyTime();
    scene.setDiagram({ t: flight.t, frame: diagram.frame, rect: diagram.rect, point: diagram.point });
    scene.setReveal(fades.late.value); scene.setSkyShown(fades.sky.value * (1 + (SKY_BEHIND_STARS - 1) * fades.calm.value) * (1 - 0.5 * fades.hosts.value) * space);
    scene.render(); drawFigures(0);
    place(sunLabel, scene.project(0, 0, 0), state.sun * Math.min(1, state.settle * 1.5) * space, 14, -24);
    const taken = drawChosen(space); // the names of the stars first, then the rings where there is room
    ringLabels.forEach((el, i) => { const p = rings[i] > 0.01 ? ringAnchor(kit.RING_RADII_PC[i], position) : null; const free = p && claim(taken, boxOf(el, p, 0, 6, 19)); place(el, free ? p : null, rings[i], 0, 6); });
    if (way) {
      const t = travel.clock.t; $('cosmosTravel').style.opacity = (Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.06)).toFixed(3);
      $('cosmosTravelLeft').textContent = `${formatLightYears(way.left)} light-years to go`;
    }
    $('cosmosCaption').style.opacity = state.text.toFixed(3);
    diagram.draw(axes);
  }
  // COS-06f: the places of the interface that a star's label must not cover; read again at most every 250 ms (a layout read).
  const UI_PARTS = ['.cosmos-brand', '#cosmosSearchBox', '#cosmosSearchOpen', '.cosmos-return', '#cosmosSuggestions', '.cosmos-views', '.cosmos-show', '#cosmosTime', '#cosmosStar', '#cosmosSky', '.cosmos-legend', '.cosmos-total', '.cosmos-credits', '#cosmosHrPanel'];
  let ui = { at: -1e9, boxes: [] };
  function interfaceBoxes() {
    const now = win.performance.now(); if (now - ui.at < 250 && ui.size === win.innerWidth * 1e5 + win.innerHeight) return ui.boxes;
    const boxes = [];
    for (const part of UI_PARTS) {
      const el = doc.querySelector?.(part); if (!el || el.hidden || el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) continue;
      const r = el.getBoundingClientRect?.(); if (r && r.width > 0 && r.height > 0) boxes.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    ui = { at: now, size: win.innerWidth * 1e5 + win.innerHeight, boxes }; return boxes;
  }
  /** Where a label goes on screen, as place() puts it. */
  const boxOf = (el, at, dx, dy, h) => { const w = widths.get(el) ?? 0; return { x: Math.min(at.x + dx, win.innerWidth - w - 8), y: at.y + dy, w, h }; };
  const overlaps = (a, b) => a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 && a.y < b.y + b.h && b.y < a.y + a.h;
  const claim = (taken, box) => { if (taken.some((t) => overlaps(box, t))) return false; taken.push(box); return true; };
  let side = 0; // of the star's label (LABEL_SIDES); kept during a flight
  /** The ring and the name of the star in the panel, in 3D or on the diagram; after a flight the names of its neighbours. Gives the places taken. */
  function drawChosen(space) {
    let at = null; const resting = !flight.moving && !travel;
    if (chosen && opening.done && !flight.moving) {
      if (flight.t) { const { star } = chosen; at = star.bpRp === null || star.absG === null ? null : toScreen(star.bpRp, star.absG, diagram.frame, diagram.rect); if (at && !diagram.holds(at.x, at.y)) at = null; }
      else at = scene.project(...placeOf(chosen.i));
    }
    marker.style.visibility = at ? 'visible' : 'hidden'; marker.style.opacity = '1'; if (at) marker.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    const taken = []; const sunAt = opening.done && space > 0 ? scene.project(0, 0, 0) : null; if (sunAt) taken.push({ x: sunAt.x - 6, y: sunAt.y - 24, w: 54, h: 30 });
    if (at) {
      const w = widths.get(markerLabel) ?? 0; const sides = LABEL_SIDES(w, 34);
      if (!travel) side = labelSpot({ at, w, h: 34, keep: side, taken, avoid: interfaceBoxes(), width: win.innerWidth, height: win.innerHeight }); // COS-06f: never over the interface
      taken.push({ x: at.x - 17, y: at.y - 17, w: 28, h: 34 }, boxOf(markerLabel, at, ...sides[side], 34)); place(markerLabel, at, 1, ...sides[side]);
    } else place(markerLabel, null, 0, 0, 0);
    nearLabels.forEach((el, k) => {
      const n = resting && space === 1 && chosen ? near[k] : null; const nAt = n && placeOf(n.i); const p = nAt && scene.project(...nAt); if (!p) { place(el, null, 0, 0, 0); return; }
      const dx = 7 + 2 * drawnRadius(kit.starLight(n.absG, Math.hypot(...nAt.map((v, a) => v - camera.position[a])))); // beside the glow
      const free = p.x < win.innerWidth - 8 && claim(taken, boxOf(el, p, dx, -7, 14)); place(el, free ? p : null, 0.9, dx, -7);
    });
    return taken;
  }
  // ---- COS-06: the picture from inside a star.
  /** Where the camera is: on its way into the star, or in it, turned as the hand left it. */
  function skyPose() {
    const end = { position: sky.at, forward: direction(sky.look.az, sky.look.el), fovDeg: sky.look.fovDeg };
    return sky.entry ? entryPose(sky.from, end, sky.entry.t) : { ...end, hostFade: 1, done: 1 };
  }
  const setText = (el, text) => { if (el.textContent !== text) { el.textContent = text; widths.set(el, el.offsetWidth); } };
  /**
   * COS-06c: on the way in (k = pose.done, 0 at the end of the flight .. 1 in the star) everything that differs between the
   * neighbourhood and this sky changes with the camera, never in one frame: the Sun from marker to star, the Milky Way to its
   * dimmer light, the rings, the lines and the look's place on screen; the names of the neighbourhood go, those of this sky come.
   */
  function drawSky() {
    const earth = sky.i === 'sun'; // COS-06g: the Sun as the host
    if (time.motion && !earth) sky.at = placeOf(sky.i); // COS-06b: the camera goes with its star
    const pose = skyPose(); const k = pose.done; const out = 1 - k;
    const early = 1 - Math.min(1, 2 * k); const late = Math.max(0, 2 * k - 1); // the names: those of before in the first half, those of this sky in the second
    camera = { position: pose.position, forward: pose.forward, fovDeg: pose.fovDeg, shiftY: shiftY(1) * out + (narrow() ? -0.15 * win.innerHeight : 0) * k }; // on a phone the look is above the sheet
    scene.setCamera(camera); scene.setFocus(1, 0);
    const state = openingState(1, home);
    const rings = state.rings.map((v, i) => v * fades.rings.value * out * ringEdgeFade(pose.position, pose.forward, kit.RING_RADII_PC[i]));
    scene.setRings(rings); scene.setSun(earth ? 1 - pose.hostFade : 1); scene.setSegmentsShown(out * timeShown()); scene.setHostsShown(fades.hosts.value * out); applyTime();
    scene.setDiagram({ t: 0, frame: diagram.frame, rect: diagram.rect, point: diagram.point });
    const before = (1 + (SKY_BEHIND_STARS - 1) * fades.calm.value) * (1 - 0.5 * fades.hosts.value); // the Milky Way as the 3D view had it
    scene.setReveal(fades.late.value); scene.setSkyShown(fades.sky.value * (before * out + SKY_BEHIND_STARS * SKY_VIEW.mapLight * k));
    scene.setHostStar(earth ? -1 : sky.i, pose.hostFade); scene.setSunAsStar(earth ? null : sunColour, k);
    scene.render(); drawFigures(k);
    const taken = [];
    const sheet = $('cosmosSky').getBoundingClientRect?.(); if (sheet?.width) taken.push({ x: sheet.left, y: sheet.top, w: sheet.width, h: sheet.height }); // no name under the panel
    const sunAt = scene.project(0, 0, 0); const sunDx = 14 - 2 * k; const sunDy = -24 + 2 * k;
    setText(sunLabel, k < 0.5 || earth ? 'Sun' : sky.sunText); place(sunLabel, sunAt, earth ? early : Math.max(early, late), sunDx, sunDy); if (sunAt && (!earth || early > 0)) taken.push(boxOf(sunLabel, sunAt, sunDx, sunDy, 18));
    const picked = chosen && chosen.i !== sky.i ? chosen : null; const leaving = chosen?.i === sky.i && early > 0; // the host's own ring and name go first
    const at = picked && k === 1 ? scene.project(...placeOf(picked.i)) : leaving ? scene.project(...sky.at) : null;
    marker.style.visibility = at ? 'visible' : 'hidden'; marker.style.opacity = (leaving ? early : 1).toFixed(3); if (at) marker.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    const w = widths.get(markerLabel) ?? 0;
    if (at && !leaving) side = labelSpot({ at, w, h: 34, keep: side, taken, avoid: interfaceBoxes(), width: win.innerWidth, height: win.innerHeight }); // COS-06f: never over the interface
    const [dx, dy] = LABEL_SIDES(w, 34)[side];
    if (at) { taken.push({ x: at.x - 17, y: at.y - 17, w: 28, h: 34 }, boxOf(markerLabel, at, dx, dy, 34)); place(markerLabel, at, leaving ? early : 1, dx, dy); } else place(markerLabel, null, 0, 0, 0);
    nearLabels.forEach((el, n) => {
      if (early > 0) { // the named neighbours of the 3D view, beside their glow
        const b = sky.before[n]; const bAt = b && placeOf(b.i); const p = bAt && scene.project(...bAt); if (!p) { place(el, null, 0, 0, 0); return; }
        setText(el, b.text); const off = 7 + 2 * drawnRadius(kit.starLight(b.absG, Math.hypot(...bAt.map((v, a) => v - camera.position[a]))));
        const free = p.x < win.innerWidth - 8 && claim(taken, boxOf(el, p, off, -7, 14)); place(el, free ? p : null, 0.9 * early, off, -7); return;
      }
      const s = sky.labels[n]; const p = s && late > 0 && s.i !== picked?.i ? scene.project(...placeOf(s.i)) : null; if (!p) { place(el, null, 0, 0, 0); return; }
      setText(el, sky.labelTexts[n]); const free = p.x < win.innerWidth - 8 && claim(taken, boxOf(el, p, 10, -7, 14)); place(el, free ? p : null, 0.9 * late, 10, -7);
    });
    ringLabels.forEach((el, i) => { const p = rings[i] > 0.01 ? ringAnchor(kit.RING_RADII_PC[i], pose.position) : null; const free = p && claim(taken, boxOf(el, p, 0, 6, 19)); place(el, free ? p : null, rings[i], 0, 6); });
    $('cosmosCaption').style.opacity = '0';
    diagram.draw(0);
  }

  let firstFrameDrawn; const firstFrame = new Promise((resolve) => { firstFrameDrawn = resolve; });
  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const dt = last === null ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    if (!opening.done) { opening.frame(now); dirty = true; } else if (flight.moving) { flight.frame(now); dirty = true; } else if (travel) { watchSpeed(dt); travel.clock.frame(now); dirty = true; } else if (sky?.entry) { sky.entry.frame(now); dirty = true; } else if (!sky && !flight.t && !pointers.size && control.update(dt)) dirty = true; // inertia only once the hand lets go
    if (time.rate) { dirty = true; if (dt) setYears(time.years + time.rate * dt); } // COS-06b: the playback
    for (const fade of Object.values(fades)) {
      if (fade.value === fade.to) continue;
      const step = (dt * 1000) / FADE_MS;
      fade.value = fade.to > fade.value ? Math.min(fade.to, fade.value + step) : Math.max(fade.to, fade.value - step);
      dirty = true;
    }
    if (!dirty && !continuous) { last = null; return; } // at rest: nothing is drawn until something changes
    dirty = false;
    draw(); opening.drawn();
    if (timing.firstFrameMs === null) { timing.firstFrameMs = Math.round(win.performance.now()); firstFrameDrawn(); }
    wake();
  }
  function wake() { if (!raf && !destroyed) raf = win.requestAnimationFrame(frame); }
  const change = () => { dirty = true; wake(); };

  // ---- The opening.
  const skip = $('cosmosSkip');
  opening = createOpening({
    mode: openingMode({ storage, reducedMotion }),
    onEnd: () => {
      if (destroyed) return;
      showInterface(); skip.hidden = true;
      control.set(home);
      fades.calm = { value: opening.mode === 'none' ? 1 : 0, to: 1 }; change();
    },
  });
  $('cosmosCaption').textContent = PARALLAX_TEXT;
  if (opening.mode !== 'none') { body.classList.add('is-opening'); body.classList.remove('is-starting'); skip.hidden = false; }
  opening.begin();
  const skipNow = () => { if (!opening.done) opening.skip(); else { flight.skip(); travel?.clock.skip(); sky?.entry?.skip(); change(); } }; // a flight that waited for the 3D view starts and ends too
  skip.addEventListener('click', skipNow, { signal });
  win.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (sky?.entry) { event.preventDefault(); exitSky(); } // COS-06: Esc on the way in goes back out
    else if (!opening.done || flight.moving || travel) { event.preventDefault(); skyWanted = null; skipNow(); } // a flight that was to open a sky ends at the star
    else if (body.classList.contains('is-searching')) searching(false);
    else if (sky) { event.preventDefault(); exitSky(); canvas.focus?.(); }
    else if (chosen) { event.preventDefault(); choose(null); canvas.focus?.(); }
  }, { signal });
  change();

  // ---- The two views. The camera of the 3D view is not touched while the diagram is shown: the way back ends on it.
  const tabs = { space: $('cosmosView3d'), diagram: $('cosmosViewHr'), sky: $('cosmosViewSky'), earth: $('cosmosViewEarth'), planets: $('cosmosViewPlanets') };
  const markTabs = () => { const on = sky ? (sky.i === 'sun' ? 'earth' : 'sky') : flight.target ? 'diagram' : planetsShown ? 'planets' : 'space'; for (const [key, el] of Object.entries(tabs)) el[key === on ? 'setAttribute' : 'removeAttribute']('aria-current', 'true'); };
  function showPlanets(on) {
    if (planetsShown === on) return;
    planetsShown = on; fades.hosts.to = on ? 1 : 0; body.classList[on ? 'add' : 'remove']('is-planets'); if (reducedMotion) fades.hosts.value = fades.hosts.to;
    updateCounts(); markTabs(); change();
  }
  const spaceText = canvas.getAttribute('aria-label');
  function arrived(target) {
    if (destroyed) return;
    skip.hidden = true; legend(Boolean(target)); action();
    body.classList.remove('is-flying'); if (!target) body.classList.remove('is-diagram');
    canvas.setAttribute('aria-label', target ? 'The same stars by colour and absolute brightness: hot ones on the left, bright ones at the top. Drag to move, scroll or pinch to zoom; arrow keys move, plus and minus zoom.' : spaceText);
    change();
    if (!target && waiting) { const next = waiting; waiting = null; flyTo(next.i); }
    if (!target && skyWanted === 'sun') { skyWanted = null; enterSky('sun'); } // COS-06g: from the diagram to the sky from Earth
  }
  function show(target) {
    if (destroyed || !opening.done || travel || flight.target === target) return;
    if (target) { waiting = null; time.rate = 0; markPlay(); } // COS-06b: the diagram does not change in time (M_G stays)
    if (target && !flight.t) { control.halt(); diagram.home(); }
    pointers.clear();
    body.classList.add('is-diagram', 'is-flying'); skip.hidden = false;
    flight.to(target); markTabs(); change();
  }
  tabs.space.addEventListener('click', () => { if (!opening.done || travel) return; if (sky) { exitSky(); return; } if (!flight.target && !flight.moving && !planetsShown && settled) { flyTo(null); return; } showPlanets(false); show(0); }, { signal }); // a second time: back to the Sun
  tabs.diagram.addEventListener('click', () => { if (!opening.done || travel) return; exitSky(); showPlanets(false); show(1); }, { signal });
  tabs.planets.addEventListener('click', () => { if (!opening.done || travel) return; exitSky(); showPlanets(true); show(0); }, { signal });
  tabs.sky.addEventListener('click', () => { if (!opening.done || travel || (sky && sky.i !== 'sun')) return; if (sky) exitSky(); openSky(chosen ? chosen.i : proxima()); }, { signal }); // without a chosen star: Proxima Centauri
  const toEarth = () => { if (!opening.done || travel || sky?.i === 'sun' || sky?.entry) return; if (sky) exitSky(); openSky('sun'); }; // COS-06g
  tabs.earth.addEventListener('click', toEarth, { signal });
  $('cosmosHrBack').addEventListener('click', () => { show(0); tabs.space.focus?.(); }, { signal });

  // ---- COS-04: the chosen star, its panel, the flight to it.
  const panel = createStarPanel({ doc });
  const nameOf = (i) => starTitle(data.entryAt(i))?.text ?? null;
  function action() {
    if (!chosen) return;
    panel.setAction(settled && chosen.i === chosen.visited && !flight.target ? 'Back to the Sun' : `Fly to ${nameOf(chosen.i) ?? 'this star'}`);
    $('cosmosStarOff').hidden = !flight.target || chosen.facts.onDiagram;
  }
  // The Gaia numbers: one request, kept; a failed one is made again at the next need.
  let ids = null; let idsAsked = null; let namesFailed = false;
  function needIds() {
    if (ids || idsAsked || destroyed) return;
    const from = win.performance.now();
    idsAsked = request('ids', 'cosmos-ids.bin', 'arrayBuffer').then((bytes) => {
      if (destroyed) return;
      ids = createGaiaIds(bytes, total); timing.idsMs = Math.round(win.performance.now() - from);
    }).catch((error) => { if (!destroyed) idsAsked = { failed: error.message }; }).then(() => {
      if (destroyed) return;
      if (chosen && !data.entryAt(chosen.i)) { const failed = idsAsked?.failed; choose(chosen.i, !failed); if (sky && chosen.i !== sky.i) skyMarker(); else if (sky) panel.hide(); }
      if (sky && ids) refreshSky(); // COS-06c: the stars without a name of "Brightest in this sky" get their numbers
      searchBox.again(); if (idsAsked?.failed) idsAsked = null;
    });
  }
  function gaiaOf(i, ask) {
    const entry = data.entryAt(i); if (entry) return { id: entry.gaiaDr4 ?? null, state: null };
    if (!names && !namesFailed) return { id: null, state: 'names' };
    if (ask) needIds();
    return ids ? { id: ids.at(i), state: null } : { id: null, state: idsAsked?.failed ? 'failed' : 'loading' };
  }
  function choose(i, ask = true) {
    const star = i === null ? null : data.starAt(i);
    if (!star) { chosen = null; near = []; panel.hide(); body.classList.remove('has-star'); change(); return; }
    const facts = starFacts(star, data.entryAt(i), i, meta.temperature.relation.points, gaiaOf(i, ask));
    if (chosen?.i !== i) near = [];
    chosen = { i, star, facts, visited: chosen?.i === i ? chosen.visited : null };
    markerText(chosenLines(chosen));
    panel.show({ ...facts, fast: fastNote(i) }); body.classList.add('has-star'); action(); change();
  }
  /** COS-06d: a star faster than the threshold of the data, once the motions are loaded: flagged, neither hidden nor corrected. */
  function fastNote(i) {
    const e = time.motion?.escapeAt(i);
    if (e) return `${escapeText(time.motion.escapeCut)} Catalogue speed: ${e.speedKmS.toFixed(1)} km/s relative to the Sun, ${e.galactocentricKmS.toFixed(1)} km/s relative to the centre of the Galaxy.`; // COS-06e
    const h = time.motion?.haloAt(i); if (!h) return null; const band = time.motion.haloBand; // COS-06f
    return `${HALO_TEXT} ${h.galactocentricKmS.toFixed(1)} km/s relative to the centre of the Galaxy (${h.speedKmS.toFixed(1)} km/s relative to the Sun); above ${band.aboveKmS} km/s, as the high-velocity halo stars of ${band.short}. Shown and moved as measured.`;
  }
  /** The stars near the end of a flight, for the last view and for their names. */
  const around = (star, i) => data.nearest(...placeOf(i), 40).filter((k) => k !== i).map((k) => { const s = data.starAt(k); return { i: k, at: placeOf(k), absG: s.absG, weight: 0.3 + Math.min(1, s.absG === null ? 0 : 10 ** (-0.1 * (s.absG - 8))) }; }); // COS-06b: at the time shown
  function arrivedAt() {
    const { view, i, toSettled } = travel; travel = null; settled = toSettled;
    if (destroyed) return;
    control.set(view); touched = i !== null; skip.hidden = true; body.classList.remove('is-travelling'); $('cosmosTravel').style.opacity = '0';
    if (i !== null && chosen) { chosen.visited = i; nameNear(i); } else { near = []; if (chosen) chosen.visited = null; }
    action(); change();
    if (skyWanted !== null) { const k = skyWanted; skyWanted = null; if (k === i) enterSky(k, false); } // COS-06: the flight was the way to a sky (its names were never shown)
  }
  /** The named neighbours of a star the camera has come to. */
  function nameNear(i) {
    near = around(chosen.star, i).filter((n) => nameOf(n.i)).slice(0, nearLabels.length).sort((a, b) => (a.absG ?? 99) - (b.absG ?? 99)); // the brighter one has its name first
    nearLabels.forEach((el, k) => { if (near[k]) { el.textContent = nameOf(near[k].i); widths.set(el, el.offsetWidth); } });
  }
  /** The camera to a star, or back to the Sun (null). From the diagram the stars go back to their places first. */
  function flyTo(i) {
    if (destroyed || !opening.done || travel) return;
    if (flight.t || flight.moving) { waiting = { i }; show(0); return; }
    if (i !== null && chosen?.i !== i) choose(i);
    control.halt(); pointers.clear(); near = [];
    const from = { position: cameraPosition(control.view), forward: direction(control.view.az, control.view.el).map((v) => -v) };
    const star = i === null ? null : chosen.star; const wide = win.innerWidth / win.innerHeight;
    const view = star ? arrivalView({ star: placeOf(i), absG: star.absG, from: from.position, neighbours: [{ at: [0, 0, 0], weight: 1.5 }, ...around(star, i)],
      free: narrow() ? { left: -0.8 * wide, right: 0.6 * wide, bottom: -0.3, top: 0.45 } : { left: -0.6 * wide, right: 0.4 * wide, bottom: -0.6, top: 0.6 } }) : home;
    const way = Math.hypot(...from.position.map((v, k) => v - view.target[k])); slow = { frames: 0, ms: 0 };
    travel = { i, from, view, fromSettled: settled, toSettled: star ? 1 : 0, clock: createFlight({ reducedMotion, ms: travelMs(star ? way : view.distance), onEnd: arrivedAt }) };
    $('cosmosTravelText').textContent = star ? `${chosen.facts.lightYears} light-years from the Sun` : 'Back to the Sun';
    body.classList.add('is-travelling'); skip.hidden = false; travel.clock.to(1); change();
  }
  // ---- COS-06: the sky from another star.
  const sunColour = starColour(relationTeff(meta.temperature.relation.points, meta.sun.bpRp)); // the Sun as a star, by the rule of the others
  /** Proxima Centauri: by its name once the names are here; it is the nearest star, index 0, before. */
  const proxima = () => data.byName('Proxima Centauri') ?? 0;
  /** COS-06c: a star without a name by its Gaia DR4 number when the numbers are loaded already (never asked for here). */
  const skyName = (i) => { if (i === 'sun') return 'Sun'; const name = nameOf(i); if (name) return name; if (data.starAt(i)?.source !== 'Gaia DR4') return 'Star'; const id = ids?.at(i); return id ? `Gaia DR4 ${id}` : 'Gaia DR4 star'; };
  /** The flight to the star first (unless the camera is at it already), then into it. */
  function openSky(i) {
    if (destroyed || !opening.done || travel || sky) return;
    if (i === 'sun') { showPlanets(false); if (flight.t || flight.moving) { skyWanted = 'sun'; show(0); } else enterSky('sun'); return; } // COS-06g: no flight, straight in
    if (!Number.isInteger(i) || i >= data.starCount()) return;
    showPlanets(false);
    if (chosen?.i !== i) choose(i);
    if (settled && chosen.visited === i && !flight.t && !flight.moving) { enterSky(i); return; }
    skyWanted = i; flyTo(i);
  }
  function enterSky(i, named = true) {
    const earth = i === 'sun'; const star = earth ? null : data.starAt(i); if (destroyed || (!earth && !star)) return;
    const at = earth ? [0, 0, 0] : placeOf(i);
    const before = named ? near.map((n) => ({ i: n.i, absG: n.absG, text: nameOf(n.i) })) : []; // COS-06c: the names shown at the star fade on the way in
    control.halt(); pointers.clear(); near = [];
    const from = { position: cameraPosition(control.view), forward: direction(control.view.az, control.view.el).map((v) => -v), fovDeg: FOV_DEG };
    const look = earth ? lookToward([0, 0, 0], from.forward) : lookToward(at, [0, 0, 0]); // COS-06g: from Earth, on along the look of before
    sky = { i, at, star, from, before, look: createSkyLook({ ...look, fovDeg: SKY_VIEW.fovDeg }), entry: null, list: [], labels: [], labelTexts: [], sunText: 'Sun', sunMag: earth ? null : sunMagnitudeFrom(at, meta.sun.absG) };
    showFigures(earth); // COS-06g: by default the figures are drawn from Earth only
    refreshSky(); panel.hide(); // the panel of the star steps aside for "This sky"; the Sun becomes a star frame by frame, in drawSky
    if (earth && chosen) skyMarker();
    body.classList.add('is-sky', 'is-travelling'); body.classList[earth ? 'add' : 'remove']('is-earth'); skip.hidden = false; markTabs();
    sky.entry = createFlight({ reducedMotion, ms: SKY_VIEW.entryMs, onEnd: () => {
      if (destroyed || !sky) return;
      sky.entry = null; skip.hidden = true; body.classList.remove('is-travelling'); change();
    } });
    sky.entry.to(1); change();
  }
  /** The numbers of this sky, from the set loaded now (again when the full set or the names come). */
  function refreshSky() {
    if (!sky) return;
    const radius = SET_RADIUS[set]; const earth = sky.i === 'sun'; const host = earth ? 'Earth' : skyName(sky.i);
    if (!earth) { sky.at = placeOf(sky.i); sky.sunMag = sunMagnitudeFrom(sky.at, meta.sun.absG); } time.listedAt = win.performance.now(); // COS-06b: from where the star is at the time shown
    sky.list = brightestFrom({ positions: herePositions(), absG: arrays.absG, count: data.starCount(), host: sky.i, at: sky.at, sunAbsG: meta.sun.absG });
    sky.labels = sky.list.filter((s) => s.i !== 'sun').slice(0, SKY_VIEW.labels);
    sky.labelTexts = sky.labels.map((s) => `${skyName(s.i)} · ${formatMagnitude(s.m)}`); sky.sunText = earth ? 'Sun' : `Sun · ${formatMagnitude(sky.sunMag)}`; // written by drawSky
    const dSun = Math.hypot(...sky.at); const t = earth ? earthTexts({ radius }) : skyTexts({ hostName: host, dSun, radius, sunMag: sky.sunMag });
    $('cosmosSkySunBox').hidden = earth; $('cosmosSkyEarth').hidden = earth; noteFigures();
    $('cosmosSkyHost').textContent = `From ${host}`; $('cosmosSkySentence').textContent = t.sentence;
    $('cosmosSkyLimit').textContent = t.limit; $('cosmosSkyReach').textContent = t.coverage;
    $('cosmosSkyFar').textContent = t.far ?? ''; $('cosmosSkyFar').hidden = !t.far; $('cosmosSky').classList[t.far ? 'add' : 'remove']('is-far');
    $('cosmosSkySet').textContent = t.set ?? ''; $('cosmosSkySet').hidden = !t.set;
    if (!earth) { $('cosmosSkySun').textContent = `magnitude ${formatMagnitude(sky.sunMag)}`; $('cosmosSkySunNote').textContent = `${formatSkyDistance(dSun)} away · absolute G magnitude ${meta.sun.absG}`; }
    $('cosmosSkyMapText').textContent = MAP_TEXT;
    $('cosmosSkyList').replaceChildren(...sky.list.map((s) => {
      const row = doc.createElement('li'); const button = doc.createElement('button'); button.type = 'button'; button.className = 'cosmos-sky-star';
      const parts = [['cosmos-sky-name', skyName(s.i)], ['cosmos-sky-mag', formatMagnitude(s.m)], ['cosmos-sky-dist', s.d < SHORT_PC ? shortDistanceParts(s.d).length : formatSkyDistance(s.d)]];
      let last = null; for (const [className, text] of parts) { last = doc.createElement('span'); last.className = className; last.textContent = text; button.append(last); }
      if (s.d < SHORT_PC) { const time = doc.createElement('small'); time.textContent = shortDistanceParts(s.d).time; last.append(time); } // COS-06c: AU, its light time below
      button.setAttribute('aria-label', `${skyName(s.i)}, magnitude ${formatMagnitude(s.m)}, ${formatSkyDistance(s.d)} from here`);
      if (s.i !== 'sun' && chosen?.i === s.i) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => skySelect(s.i), { signal });
      row.append(button); return row;
    }));
    $('cosmosSky').hidden = false; change();
  }
  /** A star of this sky chosen (list, pointer, search): marked, named with its magnitude from here, and turned to. */
  function skySelect(i) {
    if (!sky || sky.entry || i === sky.i) return;
    const target = i === 'sun' ? [0, 0, 0] : data.starAt(i) && placeOf(i); if (!target) return;
    if (i !== 'sun') { choose(i); skyMarker(); }
    sky.look.set(lookToward(sky.at, target));
    refreshSky();
  }
  /** The chosen star of this sky: its name, its magnitude and distance from here (the panel of the star stays aside). */
  function skyMarker() {
    panel.hide(); const { star } = chosen; const d = Math.hypot(...placeOf(chosen.i).map((v, k) => v - sky.at[k])); const m = apparentMagnitude(star.absG ?? 99, d);
    markerText([chosen.facts.title, `${star.absG === null ? 'no G magnitude' : `magnitude ${formatMagnitude(m)} from here`} · ${formatSkyDistance(d)}`]);
  }
  /** Back to the neighbourhood: at the star, seen from behind it along the look, the panel of the star again. */
  function exitSky() {
    if (!sky) return;
    const { i, at, star, look } = sky; sky = null; skyWanted = null;
    scene.setHostStar(-1, 0); scene.setSunAsStar(null);
    body.classList.remove('is-sky', 'is-travelling', 'is-earth'); skip.hidden = true; $('cosmosSky').hidden = true;
    sunLabel.textContent = 'Sun'; widths.set(sunLabel, sunLabel.offsetWidth);
    const back = direction(look.az, look.el).map((v) => -v);
    if (i === 'sun') { // COS-06g: out of the Solar System, behind the look, the star of before chosen still
      control.set({ target: [0, 0, 0], distance: home.distance, az: Math.atan2(back[1], back[0]), el: Math.asin(back[2]) }); settled = 0;
      if (chosen) choose(chosen.i); markTabs(); action(); change(); return;
    }
    control.set({ target: at, distance: arrivalDistance(star.absG), az: Math.atan2(back[1], back[0]), el: Math.asin(back[2]) });
    settled = 1; choose(i); chosen.visited = i; nameNear(i);
    markTabs(); action(); change();
  }

  // ---- COS-06g: the figures of the constellations, over the stars of a sky.
  function sizeFigures() {
    if (!figureCanvas || !fctx) return;
    const dpr = Math.min(win.devicePixelRatio || 1, 2); figureCanvas.width = Math.round(win.innerWidth * dpr); figureCanvas.height = Math.round(win.innerHeight * dpr);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  sizeFigures();
  /** One request, kept; a failed one is made again when the figures are asked for again. */
  function needFigures() {
    if (figs.set || figs.asked || destroyed) return;
    $('cosmosFiguresNote').textContent = 'Loading the figures…'; $('cosmosFiguresNote').hidden = false;
    figs.asked = request('figures', 'cosmos-figures.json', 'json').then((json) => {
      if (destroyed) return;
      figs.set = createFigures(json); noteFigures(); change();
    }).catch((error) => {
      if (destroyed) return;
      figs.asked = null; $('cosmosFiguresNote').textContent = `The figures could not be loaded (${error.message}).`;
    });
  }
  function noteFigures() {
    $('cosmosFiguresLegend').hidden = !figs.on; $('cosmosFiguresPartialText').hidden = !(figs.on && figs.partial);
    if (!figs.set) { if (!figs.on) $('cosmosFiguresNote').hidden = true; return; }
    $('cosmosFiguresNote').hidden = !figs.on; $('cosmosFiguresNote').textContent = figs.on ? figuresNote(figs.set, { partial: figs.partial, count: data.starCount(), total }) : '';
  }
  function showFigures(on) { figs.on = on; $('cosmosSkyFigures').checked = on; $('cosmosSkyPartial').disabled = !on; if (on) needFigures(); noteFigures(); change(); }
  function showPartial(on) { figs.partial = on; $('cosmosSkyPartial').checked = on; noteFigures(); change(); }
  const FIGURE_STYLE = { line: ['rgba(165, 168, 245, 0.5)', []], approximate: ['rgba(165, 168, 245, 0.55)', [1.5, 4]], still: ['rgba(165, 168, 245, 0.55)', [6, 3, 1.5, 3]], missing: ['rgba(252, 211, 77, 0.6)', [6, 5]] }; // COS-06h: approximate, dotted; a star not moved, dash-dot
  /** The lines of the figures at the time shown, in the sky of the host (alpha: how far the way in has come). */
  function drawFigures(alpha) {
    const from = win.performance.now();
    if (fctx) fctx.clearRect(0, 0, win.innerWidth, win.innerHeight);
    if (!sky || !figs.on || !figs.set || alpha <= 0.01) { figs.last = null; return; }
    figs.last = figureLines(figs.set, { count: data.starCount(), partial: figs.partial, moving: time.motion?.count === data.starCount() ? time.motion.moving : null, inTime: Boolean(time.motion && time.years) });
    if (!fctx) return;
    const seen = new Map();
    const at = (e) => { if (!seen.has(e)) seen.set(e, scene.project(...(e >= 0 ? placeOf(e) : missingPlace(figs.set.missing[-e - 1])))); return seen.get(e); };
    fctx.save(); fctx.globalAlpha = Math.min(1, alpha); fctx.lineWidth = 1.2; fctx.lineCap = 'round';
    const centres = new Map(); const ends = [];
    for (const style of ['line', 'approximate', 'still', 'missing']) {
      const [colour, dash] = FIGURE_STYLE[style]; fctx.strokeStyle = colour; fctx.setLineDash(dash); fctx.beginPath(); let any = false;
      for (const l of figs.last.lines) {
        if (l.style !== style) continue;
        const a = at(l.a); const b = at(l.b); if (!a || !b) continue;
        fctx.moveTo(a.x, a.y); fctx.lineTo(b.x, b.y); any = true;
        if (style !== 'missing') { const c = centres.get(l.figure) ?? { x: 0, y: 0, n: 0 }; c.x += a.x + b.x; c.y += a.y + b.y; c.n += 2; centres.set(l.figure, c); } else ends.push([l.a < 0 ? l.a : l.b, l.a < 0 ? a : b]);
      }
      if (any) fctx.stroke();
    }
    fctx.setLineDash([]); fctx.font = '11px Inter, system-ui, sans-serif'; fctx.textAlign = 'center';
    fctx.fillStyle = 'rgba(199, 202, 250, 0.6)';
    for (const [n, c] of centres) { const x = c.x / c.n; const y = c.y / c.n; if (x > 0 && x < win.innerWidth && y > 0 && y < win.innerHeight) fctx.fillText(figs.set.figures[n].name, x, y); }
    fctx.fillStyle = 'rgba(252, 211, 77, 0.75)'; fctx.textAlign = 'left'; const named = new Set();
    for (const [e, p] of ends) { if (named.has(e) || named.size >= 16 || p.x < 0 || p.x > win.innerWidth || p.y < 0 || p.y > win.innerHeight) continue; named.add(e); const m = figs.set.missing[-e - 1]; fctx.fillText(`${m.name ?? m.ref} · not in this data`, p.x + 6, p.y - 4); }
    fctx.restore(); figs.drawMs = win.performance.now() - from;
  }

  // ---- COS-06b: the stars in time.
  /** The two lines beside the chosen star; written again only when they change. */
  function markerText(lines) {
    if (lines.join('\n') === markerLabel.dataset?.text) return;
    if (markerLabel.dataset) markerLabel.dataset.text = lines.join('\n');
    markerLabel.replaceChildren(...lines.map((text) => { const el = doc.createElement('div'); el.textContent = text; return el; }));
    widths.set(markerLabel, markerLabel.offsetWidth);
  }
  /** The chosen star in the 3D view: its distance today, or, in the Time mode, where it is then (PREDICTED). */
  function chosenLines({ i, facts }) {
    if (!time.motion || !time.years) return [facts.title, `${facts.distance.value} · ${facts.lightYears} light-years`];
    if (!time.motion.moving[i]) return [facts.title, `${time.motion.escapeAt(i) ? 'radial velocity probably wrong' : time.motion.kindAt(i)}: shown where it is today`];
    if (time.motion.moving[i] === 2) return [facts.title, `${facts.distance.value} from the Sun, kept as today · moved across the sky only · predicted`]; // COS-06h
    return [facts.title, `${formatSkyDistance(Math.hypot(...placeOf(i)))} from the Sun at ${formatYears(time.years)} · predicted`];
  }
  /** The stars dimmed, 255 each: COS-06h, moved across the sky only (moving 2), or not moved (0); the others 0. */
  const stillOf = (motion) => { const out = new Uint8Array(motion.count); for (let i = 0; i < out.length; i += 1) out[i] = motion.moving[i] === 1 ? 0 : 255; return out; };
  /** One request for the two files, kept; a failed one is made again at the next opening. */
  function needMotion() {
    if (time.source || time.asked || destroyed) return;
    $('cosmosTimeNote').textContent = 'Loading the motions of the stars…'; $('cosmosTimeNote').hidden = false;
    time.asked = Promise.all([request('motion-meta', 'cosmos-motion.json', 'json'), request('motion', 'cosmos-motion.bin', 'arrayBuffer')]).then(([json, bytes]) => {
      if (destroyed) return;
      time.source = { json, bytes }; applyMotion(); $('cosmosTimeNote').hidden = true;
    }).catch((error) => {
      if (destroyed) return;
      time.asked = null; $('cosmosTimeNote').textContent = `The motions of the stars could not be loaded (${error.message}).`;
    });
  }
  /** The motions of the set loaded now, to the scene (again when the full set comes). */
  function applyMotion() {
    time.motion = createCosmosMotion(time.source.json, time.source.bytes, data.starCount()); moved = null;
    scene.setMotion({ velocity: time.motion.velocity, still: stillOf(time.motion) }); setHosts();
    $('cosmosTimeStill').textContent = formatCount(time.motion.still);
    $('cosmosTimeEscapeText').textContent = escapeText(time.motion.escapeCut) ?? ''; $('cosmosTimeEscape').hidden = !time.motion.escapeCut; // COS-06e
    for (const id of ['cosmosTimeBack', 'cosmosTimePause', 'cosmosTimeForward', 'cosmosTimeRange', 'cosmosTimeReset', 'cosmosTimeSpeed']) $(id).disabled = false;
    markMoments(); if (chosen && !sky) choose(chosen.i); timeChanged(true); change();
  }
  const pcText = (pc) => (pc < SHORT_PC ? `${pc.toFixed(3)} pc (${formatCount(Math.round((pc * 206264.806) / 100) * 100)} AU)` : `${pc.toFixed(2)} pc`);
  const momentText = (e) => `${e.label} closest to the Sun: ${formatYears(e.years)}, ${pcText(e.pc)}`;
  const momentRange = (e) => `90 % of the draws within the errors: ${pcText(e.sampled.pc[0])} to ${pcText(e.sampled.pc[2])}, ${formatYears(e.sampled.years[0])} to ${formatYears(e.sampled.years[2])}`;
  /** The closest approaches computed from the data (cosmos-motion.json), on the bar and in a list. */
  function markMoments() {
    const list = (time.motion?.encounters ?? []).filter((e) => Math.abs(e.years) <= TIME.maxYears);
    const go = (e) => () => { time.rate = 0; markPlay(); setYears(e.years); if (!sky && e.i < data.starCount()) choose(e.i); timeChanged(true); };
    $('cosmosTimeMoments').replaceChildren(...list.map((e) => {
      const mark = doc.createElement('button'); mark.type = 'button'; mark.className = 'cosmos-time-moment'; mark.style.left = `${(50 * (1 + yearsToBar(e.years))).toFixed(2)}%`;
      mark.title = momentText(e); mark.setAttribute('aria-label', momentText(e)); mark.addEventListener('click', go(e), { signal }); return mark;
    }));
    $('cosmosTimeList').replaceChildren(...list.map((e) => {
      const row = doc.createElement('li'); const button = doc.createElement('button'); button.type = 'button'; button.className = 'cosmos-time-item';
      const main = doc.createElement('span'); main.textContent = momentText(e); const small = doc.createElement('small'); small.textContent = momentRange(e);
      button.append(main, small);
      const published = publishedText(e.published); // COS-06d: read from the data, with its citation
      if (published) { const p = doc.createElement('small'); p.className = 'cosmos-time-published'; p.textContent = published; p.title = `${e.published.citation}, doi:${e.published.doi}; ${e.published.model}`; button.append(p); } button.addEventListener('click', go(e), { signal }); row.append(button); return row;
    }));
  }
  /** The time shown (years from the epoch of the catalogue), within ±2 million years; the playback stops at the ends. */
  function setYears(years) {
    const y = Math.max(-TIME.maxYears, Math.min(TIME.maxYears, years));
    if ((y === TIME.maxYears && time.rate > 0) || (y === -TIME.maxYears && time.rate < 0)) { time.rate = 0; markPlay(); }
    if (y === time.years) return;
    time.years = y;
    $('cosmosTimeRange').value = String(Math.round(yearsToBar(y) * TIME.steps));
    $('cosmosTimeNow').textContent = formatYears(y);
    $('cosmosTimeWarning').hidden = Math.abs(y) <= TIME.warnYears; $('cosmosTimePredicted').hidden = !y;
    timeChanged(!time.rate); change();
  }
  /** What is written from the places: the label of the chosen star, the brightest of a sky (at most every 0.4 s while it plays). */
  function timeChanged(now = false) {
    if (!now && win.performance.now() - time.listedAt < 400) return;
    time.listedAt = win.performance.now();
    if (sky) { refreshSky(); if (chosen && chosen.i !== sky.i) skyMarker(); } else if (chosen) markerText(chosenLines(chosen));
  }
  function markPlay() {
    for (const [id, on] of [['cosmosTimeBack', time.rate < 0], ['cosmosTimePause', !time.rate], ['cosmosTimeForward', time.rate > 0]]) $(id).setAttribute('aria-pressed', String(on));
  }
  /** The Time mode on or off; off, the time goes back to now and the picture is the one of before. */
  function openTime(on = true) {
    if (destroyed || time.open === on) return;
    time.open = on; body.classList[on ? 'add' : 'remove']('is-time'); $('cosmosTime').hidden = !on; $('cosmosTimeOpen').setAttribute('aria-expanded', String(on));
    $('cosmosTimeWarning').hidden = Math.abs(time.years) <= TIME.warnYears;
    if (on) needMotion(); else { time.rate = 0; setYears(0); }
    markPlay(); change();
  }
  const play = (direction) => { if (!time.motion) return; time.rate = direction * time.speed; markPlay(); change(); };
  $('cosmosTimeOpen').addEventListener('click', () => openTime(!time.open), { signal });
  $('cosmosTimeClose').addEventListener('click', () => { openTime(false); $('cosmosTimeOpen').focus?.(); }, { signal });
  $('cosmosTimeBack').addEventListener('click', () => play(-1), { signal });
  $('cosmosTimeForward').addEventListener('click', () => play(1), { signal });
  $('cosmosTimePause').addEventListener('click', () => { time.rate = 0; markPlay(); timeChanged(true); change(); }, { signal });
  $('cosmosTimeReset').addEventListener('click', () => { time.rate = 0; markPlay(); setYears(0); timeChanged(true); }, { signal });
  $('cosmosTimeSpeed').addEventListener('change', (event) => { time.speed = Number(event.target.value) || TIME.speeds[1]; if (time.rate) time.rate = Math.sign(time.rate) * time.speed; change(); }, { signal });
  $('cosmosTimeRange').addEventListener('input', (event) => { time.rate = 0; markPlay(); setYears(barToYears(Number(event.target.value) / TIME.steps)); }, { signal });
  /** COS-06d: the panel is a narrow bar; Details shows the moments, the option to hide, the provenance. */
  function showDetails(on) { time.details = on; $('cosmosTimeMore').hidden = !on; $('cosmosTimeDetails').setAttribute('aria-expanded', String(on)); $('cosmosTimeDetails').textContent = on ? 'Less' : 'Details'; change(); }
  $('cosmosTimeDetails').addEventListener('click', () => showDetails(!time.details), { signal });
  $('cosmosTimeHide').addEventListener('change', (event) => { time.hideStill = Boolean(event.target.checked); change(); }, { signal });
  $('cosmosTimeWarning').textContent = GALAXY_WARNING;
  $('cosmosTimeMore').hidden = true; $('cosmosTimeDetails').setAttribute('aria-expanded', 'false'); $('cosmosTimePredicted').hidden = true; // COS-06d: narrow at first
  $('cosmosTimeTicks').replaceChildren(...TICKS.map(([years, text]) => { const el = doc.createElement('span'); el.textContent = text; el.style.left = `${(50 * (1 + yearsToBar(years))).toFixed(2)}%`; return el; }));
  $('cosmosTimeSpeed').replaceChildren(...TIME.speeds.map((v) => { const el = doc.createElement('option'); el.value = String(v); el.textContent = `${formatCount(v)} years / s`; if (v === time.speed) el.selected = true; return el; }));
  markPlay();

  /** The blur is a luxury: a flight that runs slowly drops it. */
  function watchSpeed(dt) { if (!blurAllowed || !dt) return; slow.frames += 1; slow.ms += dt * 1000; if (slow.frames >= 20 && slow.ms / slow.frames > SLOW_FRAME_MS) blurAllowed = false; }
  $('cosmosStarClose').addEventListener('click', () => { choose(null); canvas.focus?.(); }, { signal });
  $('cosmosStarCopy').addEventListener('click', async () => {
    const id = chosen?.facts.gaiaId; if (!id) return;
    let ok = true; try { await win.navigator.clipboard.writeText(id); } catch (_) { ok = false; }
    if (!destroyed && chosen?.facts.gaiaId === id) panel.setCopied(ok);
  }, { signal });
  $('cosmosStarFly').addEventListener('click', () => { if (chosen) flyTo(settled && chosen.visited === chosen.i && !flight.target ? null : chosen.i); }, { signal });

  // Which star is under the pointer: the grids are made once for each set.
  let grids = null;
  function gridsOfSet() {
    const a = arrays; const p = herePositions(); // COS-06b: the places at the time shown
    if (grids?.data !== data) grids = { data, positions: null, space: null, diagram: createPointGrid(a.count, (i, axis) => (axis === 0 ? a.bpRp[i] : axis === 1 ? a.absG[i] : 0), [0.1, 0.25, 1], (i) => a.reason[i] === 0) };
    if (grids.positions !== p) { grids.positions = p; grids.space = createPointGrid(a.count, (i, axis) => p[i * 3 + axis], [8, 8, 8]); }
    return grids;
  }
  function starUnder(x, y, radius) {
    const g = gridsOfSet();
    if (flight.t) return pickOnDiagram({ grid: g.diagram, bpRp: arrays.bpRp, absG: arrays.absG, x, y, radius, toScreen: (c, m) => toScreen(c, m, diagram.frame, diagram.rect), toData: (px, py) => toData(px, py, diagram.frame, diagram.rect) })?.i ?? null;
    const only = planetsShown && hosts ? new Set(hosts.indices) : null; const host = sky ? sky.i : -1; // COS-06: the star the camera stands in is not there
    const projector = createProjector({ ...camera, width: win.innerWidth, height: win.innerHeight });
    return pickInSpace({ grid: g.space, positions: g.positions, projector, x, y, radius, allow: only ? (i) => only.has(i) : (i) => i !== host, light: (i, d) => Math.max(only ? 0.12 : 0, kit.starLight(arrays.absG[i], d)) })?.i ?? null;
  }
  function press(event, p) {
    if (!p.still || p.pan || win.performance.now() - p.at > CLICK.ms || travel || flight.moving || sky?.entry) return;
    const i = starUnder(event.clientX, event.clientY, event.pointerType === 'touch' ? CLICK.touch : CLICK.mouse); if (i !== null) { if (sky) skySelect(i); else choose(i); }
  }

  // The search.
  /** COS-06c: in the sky from a star, the distance from there (in AU when it is below 0.1 pc); elsewhere from the Sun. */
  const distanceNote = (i) => {
    const s = data.starAt(i); const at = placeOf(i);
    if (!sky) return time.motion && time.years && time.motion.moving[i] ? `${formatSkyDistance(Math.hypot(...at))} from the Sun then` : formatDistance(s).value;
    return i === sky.i ? 'here' : `${formatSkyDistance(Math.hypot(...at.map((v, k) => v - sky.at[k])))} from here`;
  };
  const suggestion = (i, title, matched) => { const off = i >= data.starCount(); return { i, title, off, note: off ? `beyond ${SET_RADIUS[set]} pc: load all the stars first` : [matched !== title && matched, distanceNote(i)].filter(Boolean).join(' · ') }; };
  function findStars(text) {
    const byName = search ? search(text) : []; const digits = gaiaNumber(text);
    if (digits && byName[0]?.rank !== 0) { // not the number of a star with a name: in the file of all the numbers
      needIds(); if (!ids) return idsAsked?.failed ? 'The Gaia numbers could not be loaded' : 'Loading the Gaia numbers…';
      const i = ids.find(digits); if (i !== null) return [suggestion(i, nameOf(i) ?? `Gaia DR4 ${digits}`, null)];
      if (!byName.length) return 'No star with this Gaia DR4 number in the data';
    }
    return byName.map((s) => suggestion(s.i, s.title, s.matched));
  }
  function searching(on) { body.classList[on ? 'add' : 'remove']('is-searching'); $('cosmosSearchOpen').setAttribute('aria-expanded', String(on)); if (on) $('cosmosSearch').focus?.(); }
  const searchBox = createSearchBox({
    doc, signal,
    find: findStars,
    onPick: (i) => { if (!opening.done || travel || sky?.entry) return; searching(false); if (sky) { skySelect(i); return; } choose(i); $('cosmosStarName').focus?.(); },
  });
  $('cosmosSearchOpen').addEventListener('click', () => searching(!body.classList.contains('is-searching')), { signal });

  function setHosts() {
    if (!names) return;
    hosts = hostsWithin(names.entries, data.starCount());
    const pick = (from, n) => { const out = new Float32Array(hosts.hosts * n); hosts.indices.forEach((i, k) => { for (let a = 0; a < n; a += 1) out[k * n + a] = from[i * n + a]; }); return out; };
    scene.setHosts({ positions: pick(data.positions, 3), colour: pick(arrays.colour, 3), absG: pick(arrays.absG, 1), velocity: time.motion?.count === data.starCount() ? pick(time.motion.velocity, 3) : null, still: time.motion?.count === data.starCount() ? Float32Array.from(hosts.indices, (i) => (time.motion.moving[i] === 1 ? 0 : 1)) : null });
  }
  async function loadNames() {
    const next = await request('names', 'cosmos-names.json', 'json');
    if (destroyed) return;
    names = next; data.setNames(names); search = createStarSearch([...names.entries, ...(names.supplement?.entries ?? [])]); // COS-06g: the Gliese names too setHosts(); updateCounts(); if (chosen) choose(chosen.i); if (sky) { if (chosen && chosen.i !== sky.i) skyMarker(); panel.hide(); refreshSky(); } change();
  }

  // ---- The controls.
  let gestureAt = 0;
  const hand = (part) => { const now = win.performance.now(); control.drag(part, (now - gestureAt) / 1000); gestureAt = now; touched = true; change(); };
  canvas.addEventListener('pointerdown', (event) => {
    if (!opening.done || flight.moving || travel || sky?.entry || (flight.t && !diagram.holds(event.clientX, event.clientY))) return;
    canvas.setPointerCapture?.(event.pointerId); control.halt(); gestureAt = win.performance.now();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pan: event.button === 2 || event.button === 1 || event.shiftKey || event.ctrlKey, x0: event.clientX, y0: event.clientY, at: gestureAt, still: !pointers.size });
    if (pointers.size > 1) for (const p of pointers.values()) p.still = false; // two fingers never choose
  }, { signal });
  canvas.addEventListener('pointermove', (event) => {
    const p = pointers.get(event.pointerId); if (!p) return;
    if (Math.hypot(event.clientX - p.x0, event.clientY - p.y0) > CLICK.movePx) p.still = false;
    const perPx = (2 * Math.tan((FOV_DEG * Math.PI) / 360)) / win.innerHeight; // in the plane of the target, for a distance of 1
    const dx = event.clientX - p.x; const dy = event.clientY - p.y;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (sky) { // COS-06: from inside a star only turning (the sky follows the hand) and the field (two fingers)
      if (other) sky.look.zoom(Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)) / Math.max(10, Math.hypot(event.clientX - other.x, event.clientY - other.y)));
      else { const perPx = (2 * Math.tan((sky.look.fovDeg * Math.PI) / 360)) / win.innerHeight; sky.look.turn(dx * perPx, dy * perPx); }
      p.x = event.clientX; p.y = event.clientY; change(); return;
    }
    if (flight.t) { // on the diagram: one finger moves, two also zoom around their middle
      if (other) { diagram.pan(dx / 2, dy / 2); diagram.zoom(Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)) / Math.max(10, Math.hypot(event.clientX - other.x, event.clientY - other.y)), (event.clientX + other.x) / 2, (event.clientY + other.y) / 2); } else diagram.pan(dx, dy);
      change();
    } else if (other) {
      const before = Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)); const after = Math.max(10, Math.hypot(event.clientX - other.x, event.clientY - other.y));
      hand({ zoom: Math.log(before / after), x: -(dx / 2) * perPx, y: (dy / 2) * perPx });
    } else if (p.pan) hand({ x: -dx * perPx, y: dy * perPx });
    else hand({ az: -dx * 0.0045, el: dy * 0.0045 });
    p.x = event.clientX; p.y = event.clientY;
  }, { signal });
  const release = (event) => {
    const pressed = pointers.get(event.pointerId); if (!pointers.delete(event.pointerId)) return;
    if (event.type !== 'pointercancel') press(event, pressed);
    if (flight.t) return;
    if (win.performance.now() - gestureAt > 80) control.halt(); // held still, then let go
    change();
  };
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, release, { signal });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (!opening.done || flight.moving || travel || sky?.entry) return;
    const amount = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    if (sky) { sky.look.zoom(Math.exp(Math.max(-0.5, Math.min(0.5, amount * 0.0016)))); change(); return; } // COS-06: the field, 30 to 120 degrees
    if (flight.t) { if (diagram.holds(event.clientX, event.clientY)) { diagram.zoom(Math.exp(Math.max(-0.5, Math.min(0.5, amount * 0.0016))), event.clientX, event.clientY); change(); } return; }
    control.push({ zoom: Math.max(-0.5, Math.min(0.5, amount * 0.0016)) }); touched = true; change();
  }, { signal, passive: false });
  const KEYS = { ArrowLeft: { az: -0.15 }, ArrowRight: { az: 0.15 }, ArrowUp: { el: 0.12 }, ArrowDown: { el: -0.12 }, '+': { zoom: -0.25 }, '=': { zoom: -0.25 }, '-': { zoom: 0.25 } };
  const DIAGRAM_KEYS = { ArrowLeft: () => diagram.pan(60, 0), ArrowRight: () => diagram.pan(-60, 0), ArrowUp: () => diagram.pan(0, 60), ArrowDown: () => diagram.pan(0, -60), '+': () => diagram.zoom(0.8), '=': () => diagram.zoom(0.8), '-': () => diagram.zoom(1.25) };
  canvas.addEventListener('keydown', (event) => {
    if (!KEYS[event.key] || !opening.done || flight.moving || travel || sky?.entry) return;
    event.preventDefault();
    if (sky) { const k = KEYS[event.key]; if (k.zoom) sky.look.zoom(Math.exp(k.zoom)); else sky.look.turn(-(k.az ?? 0) * 0.6, (k.el ?? 0) * 0.6); change(); return; } // the arrows turn the look: left looks left, up looks up
    if (flight.t) { DIAGRAM_KEYS[event.key](); change(); return; }
    control.push(KEYS[event.key]); touched = true; change();
  }, { signal });
  win.addEventListener('resize', () => {
    scene.resize(win.innerWidth, win.innerHeight); diagram.resize(); sizeFigures();
    home = homeView(); if (!touched) control.set(home);
    change();
  }, { signal });
  canvas.addEventListener('webglcontextlost', () => status('The graphics card stopped the 3D view. Reload the page.'), { signal });

  // ---- "Show".
  function updateUncertainty() {
    scene.setSegments(shows.uncertainty ? kit.uncertaintySegments(data.positions, arrays, small ? nearCount : data.starCount()) : null);
    change();
  }
  $('cosmosShowRings').addEventListener('change', (event) => { shows.rings = event.target.checked; fades.rings.to = shows.rings ? 1 : 0; change(); }, { signal });
  $('cosmosShowUncertainty').addEventListener('change', (event) => { shows.uncertainty = event.target.checked; updateUncertainty(); }, { signal });
  const showMap = (on) => { shows.sky = on; $('cosmosShowSky').checked = on; $('cosmosSkyMap').checked = on; fades.sky.to = shows.sky && skyReady ? 1 : 0; change(); }; // one switch, in "Show" and in "This sky"
  $('cosmosShowSky').addEventListener('change', (event) => showMap(event.target.checked), { signal });
  $('cosmosSkyMap').addEventListener('change', (event) => showMap(event.target.checked), { signal });
  $('cosmosSkyBack').addEventListener('click', () => { exitSky(); canvas.focus?.(); }, { signal });
  $('cosmosSkyEarth').addEventListener('click', toEarth, { signal });
  $('cosmosSkyFigures').addEventListener('change', (event) => showFigures(Boolean(event.target.checked)), { signal });
  $('cosmosSkyPartial').addEventListener('change', (event) => showPartial(Boolean(event.target.checked)), { signal });
  $('cosmosFiguresInterpretive').textContent = FIGURES_TEXT.interpretive; $('cosmosFiguresPredicted').textContent = FIGURES_TEXT.predicted; $('cosmosFiguresPartialText').textContent = FIGURES_TEXT.partial;
  $('cosmosStarSky').addEventListener('click', () => { if (chosen) openSky(chosen.i); }, { signal });
  if (shows.uncertainty) updateUncertainty();

  // ---- After the first picture: the sky, all the stars.
  async function loadAll() {
    const bytes = await request(SET_ALL, `${SET_ALL}.bin`, 'arrayBuffer');
    if (destroyed) return;
    const all = createCosmosData(meta, bytes, null, SET_ALL, starColours);
    const next = kit.createStarArrays(all.starCount());
    for (let i = 0; i < next.count; i += SLICE) {
      kit.fillStarArrays(next, all, i, Math.min(next.count, i + SLICE));
      await new Promise((resolve) => { win.setTimeout(resolve, 0); });
      if (destroyed) return;
    }
    if (names) all.setNames(names);
    data = all; arrays = next; set = SET_ALL; if (time.source) applyMotion(); setHosts();
    fades.late = { value: 0, to: 1 };
    scene.setStars(data.positions, arrays, nearCount);
    if (shows.uncertainty) updateUncertainty();
    updateCounts(); refreshSky(); noteFigures(); timing.allStarsMs = Math.round(win.performance.now()); change();
  }
  async function loadSky() {
    const blob = await request('sky', plan.sky, 'blob');
    const bitmap = await win.createImageBitmap(blob, { imageOrientation: 'flipY', colorSpaceConversion: 'none' });
    if (destroyed) { bitmap.close(); return; }
    scene.setSky(bitmap); bitmap.close();
    skyReady = true; fades.sky.to = shows.sky ? 1 : 0; timing.skyMs = Math.round(win.performance.now()); change();
  }
  const button = $('cosmosLoadAll');
  const loadAllSafely = async () => {
    button.disabled = true; button.textContent = `Loading ${formatCount(total)} stars…`;
    try { await loadAll(); button.hidden = true; } catch (error) {
      if (destroyed) return;
      button.hidden = false; button.disabled = false; button.textContent = `Load all stars (${formatCount(total)})`;
      status(`Only the stars within 25 pc are shown: the full set could not be loaded (${error.message}).`);
    }
  };
  button.textContent = `Load all stars (${formatCount(total)})`;
  button.hidden = Boolean(plan.then);
  button.addEventListener('click', () => { status(''); loadAllSafely(); }, { signal });
  async function loadRest() {
    await Promise.race([firstFrame, new Promise((resolve) => { win.setTimeout(resolve, 1500); })]); // a hidden tab draws nothing: go on all the same
    if (destroyed) return;
    const sky = loadSky().catch((error) => {
      if (destroyed) return;
      $('cosmosShowSky').checked = false; $('cosmosShowSky').disabled = true; $('cosmosSkyMap').checked = false; $('cosmosSkyMap').disabled = true;
      status(`The Gaia map of the sky could not be loaded (${error.message}).`);
    });
    const named = loadNames().catch((error) => {
      if (destroyed) return;
      namesFailed = true; if (chosen) choose(chosen.i);
      $('cosmosSearch').disabled = true; $('cosmosSearchOpen').disabled = true; showPlanets(false); tabs.planets.disabled = true;
      status(`The names and the planets could not be loaded (${error.message}).`);
    });
    if (plan.then) await loadAllSafely();
    await Promise.all([sky, named]);
    if (!destroyed) gridsOfSet(); // ready before the first press
  }

  Object.defineProperties(api, Object.getOwnPropertyDescriptors({ get chosen() { return chosen; }, get travel() { return travel; }, get near() { return near; }, get hosts() { return hosts; }, get ids() { return ids; }, get camera() { return camera; }, get blurAllowed() { return blurAllowed; }, get sky() { return sky; }, get time() { return time; }, get figures() { return figs; } }));
  Object.assign(api, { control, diagram, flight, show, choose, flyTo, showPlanets, starUnder, openSky, exitSky, skySelect, searchBox, openTime, showTimeDetails: (on) => showDetails(Boolean(on)), setYears, playTime: play, placeOf, showFigures, showPartialFigures: showPartial, blur: (on) => { blurAllowed = Boolean(on); }, firstFrame, loaded: loadRest(), redraw: change, setContinuous(value) { continuous = Boolean(value); change(); } }); // setContinuous: to measure
  return api;
}
