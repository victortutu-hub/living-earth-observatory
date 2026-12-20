// COS-02: the page of Living Cosmos: what is asked for and when, the interface, the loop.
// Local page: it is linked from nowhere and is not in the deploy archive, so it is not in the registry of observatories
// either; it starts here directly and not through the module host (COS-05 will register it).
//
// Order of the requests: the metadata and the 25 pc set, then (the first picture drawn) the Gaia map and, on the desktop,
// the 100 pc set. On a phone the full set is asked for only with "Load all stars". Everything is local.
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { createCosmosData } from './cosmos-data.js';
import { LEGEND, legendGradient, legendPosition } from './cosmos-colour.js';
import { FOV_DEG, cameraPosition, createCameraControl, direction, finalView } from './cosmos-camera.js';
import { PARALLAX_TEXT, createOpening, openingMode, openingState } from './cosmos-opening.js';

const BASE = new URL('../../assets/cosmos/', import.meta.url);
const NO_CACHE = Object.freeze({ // local files: the browser's own cache is enough (as src/core/sky/sky-assets.js)
  get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null,
});
const SET_NEAR = 'stars-25pc'; const SET_ALL = 'stars-100pc';
const SET_RADIUS = Object.freeze({ [SET_NEAR]: 25, [SET_ALL]: 100 });
const FADE_MS = 1200;
export const SKY_BEHIND_STARS = 0.65; // after the opening the Milky Way is 35 % darker than in its flat sky, so that the neighbours stand out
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
  const timing = { firstFrameMs: null, allStarsMs: null, skyMs: null }; // since the navigation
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

  $('cosmosLegendBar').style.background = legendGradient();
  $('cosmosLegendTicks').replaceChildren(...LEGEND.ticks.map((t) => {
    const el = doc.createElement('span'); el.textContent = `${formatCount(t)} K`; el.style.left = `${(100 * legendPosition(t)).toFixed(1)}%`; return el;
  }));

  // ---- The first set, then the scene.
  const showInterface = () => body.classList.remove('is-starting', 'is-opening');
  let meta; let data = null; let kit;
  try {
    let bytes;
    [meta, kit, bytes] = await Promise.all([
      request('meta', 'cosmos-meta.json', 'json'), loadScene(), request(plan.first, `${plan.first}.bin`, 'arrayBuffer'),
    ]);
    if (destroyed) return api;
    data = createCosmosData(meta, bytes, null, plan.first);
    scene = kit.createCosmosScene({ canvas, width: win.innerWidth, height: win.innerHeight, dpr: Math.min(win.devicePixelRatio || 1, 2), bloom: !small });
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
  const fades = { late: { value: 1, to: 1 }, sky: { value: 0, to: 0 }, rings: { value: shows.rings ? 1 : 0, to: shows.rings ? 1 : 0 }, calm: { value: 0, to: 0 } };
  const pointers = new Map(); // the fingers (or the mouse button) that are down
  let skyReady = false; let dirty = true; let last = null; let continuous = false;
  const narrow = () => win.innerWidth <= 760;
  const shiftY = () => win.innerHeight * (narrow() ? -0.09 : 0.055); // the Sun a little below the middle; on a phone above the panel

  // ---- Labels.
  const label = (className, text) => { const el = doc.createElement('div'); el.className = className; el.textContent = text; $('cosmosLabels').append(el); return el; };
  const widths = new Map(); // of the labels, measured when their text changes
  const sunLabel = label('cosmos-label cosmos-label-sun', 'Sun');
  const ringLabels = kit.RING_RADII_PC.map(() => label('cosmos-label cosmos-label-ring', ''));
  const place = (el, at, shown, dx, dy) => {
    const on = Boolean(at) && shown > 0.01 && at.x > -40 && at.x < win.innerWidth + 40 && at.y > 0 && at.y < win.innerHeight;
    el.style.visibility = on ? 'visible' : 'hidden';
    if (on) { el.style.opacity = shown.toFixed(3); el.style.transform = `translate(${Math.min(at.x + dx, win.innerWidth - (widths.get(el) ?? 0) - 8).toFixed(1)}px, ${(at.y + dy).toFixed(1)}px)`; }
  };
  const updateCounts = () => {
    const counts = kit.countWithinRings(data.columns.dist50, SET_RADIUS[set]);
    ringTexts(kit.RING_RADII_PC, counts, catalogue).forEach((text, i) => { ringLabels[i].textContent = text; widths.set(ringLabels[i], ringLabels[i].offsetWidth); });
    $('cosmosCount').textContent = formatCount(data.starCount());
    $('cosmosCountNote').textContent = `stars within ${SET_RADIUS[set]} pc · Gaia DR4`;
    api.ringCounts = counts;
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
    const u = opening.progress;
    const inOpening = u < 1;
    const state = openingState(u, home);
    const position = inOpening ? state.position : cameraPosition(control.view);
    const forward = inOpening ? state.forward : direction(control.view.az, control.view.el).map((v) => -v);
    scene.setCamera({ position, forward, fovDeg: inOpening ? state.fovDeg : FOV_DEG, shiftY: shiftY() * state.settle });
    const rings = state.rings.map((v) => v * fades.rings.value);
    scene.setRings(rings); scene.setSun(state.sun);
    scene.setReveal(fades.late.value); scene.setSkyShown(fades.sky.value * (1 + (SKY_BEHIND_STARS - 1) * fades.calm.value));
    scene.render();
    place(sunLabel, scene.project(0, 0, 0), state.sun * Math.min(1, state.settle * 1.5), 14, -24);
    ringLabels.forEach((el, i) => place(el, rings[i] > 0.01 ? ringAnchor(kit.RING_RADII_PC[i], position) : null, rings[i], 0, 6));
    $('cosmosCaption').style.opacity = state.text.toFixed(3);
  }
  let firstFrameDrawn; const firstFrame = new Promise((resolve) => { firstFrameDrawn = resolve; });
  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const dt = last === null ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    if (!opening.done) { opening.frame(now); dirty = true; } else if (!pointers.size && control.update(dt)) dirty = true; // inertia only once the hand lets go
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
  skip.addEventListener('click', () => opening.skip(), { signal });
  win.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !opening.done) { event.preventDefault(); opening.skip(); } }, { signal });
  change();

  // ---- The controls.
  let gestureAt = 0;
  const hand = (part) => { const now = win.performance.now(); control.drag(part, (now - gestureAt) / 1000); gestureAt = now; touched = true; change(); };
  canvas.addEventListener('pointerdown', (event) => {
    if (!opening.done) return;
    canvas.setPointerCapture?.(event.pointerId); control.halt(); gestureAt = win.performance.now();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pan: event.button === 2 || event.button === 1 || event.shiftKey || event.ctrlKey });
  }, { signal });
  canvas.addEventListener('pointermove', (event) => {
    const p = pointers.get(event.pointerId); if (!p) return;
    const perPx = (2 * Math.tan((FOV_DEG * Math.PI) / 360)) / win.innerHeight; // in the plane of the target, for a distance of 1
    const dx = event.clientX - p.x; const dy = event.clientY - p.y;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const before = Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)); const after = Math.max(10, Math.hypot(event.clientX - other.x, event.clientY - other.y));
      hand({ zoom: Math.log(before / after), x: -(dx / 2) * perPx, y: (dy / 2) * perPx });
    } else if (p.pan) hand({ x: -dx * perPx, y: dy * perPx });
    else hand({ az: -dx * 0.0045, el: dy * 0.0045 });
    p.x = event.clientX; p.y = event.clientY;
  }, { signal });
  const release = (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (win.performance.now() - gestureAt > 80) control.halt(); // held still, then let go
    change();
  };
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, release, { signal });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (!opening.done) return;
    const amount = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    control.push({ zoom: Math.max(-0.5, Math.min(0.5, amount * 0.0016)) }); touched = true; change();
  }, { signal, passive: false });
  const KEYS = { ArrowLeft: { az: -0.15 }, ArrowRight: { az: 0.15 }, ArrowUp: { el: 0.12 }, ArrowDown: { el: -0.12 }, '+': { zoom: -0.25 }, '=': { zoom: -0.25 }, '-': { zoom: 0.25 } };
  canvas.addEventListener('keydown', (event) => {
    if (!KEYS[event.key] || !opening.done) return;
    event.preventDefault(); control.push(KEYS[event.key]); touched = true; change();
  }, { signal });
  win.addEventListener('resize', () => {
    scene.resize(win.innerWidth, win.innerHeight);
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
  $('cosmosShowSky').addEventListener('change', (event) => { shows.sky = event.target.checked; fades.sky.to = shows.sky && skyReady ? 1 : 0; change(); }, { signal });
  if (shows.uncertainty) updateUncertainty();

  // ---- After the first picture: the sky, all the stars.
  async function loadAll() {
    const bytes = await request(SET_ALL, `${SET_ALL}.bin`, 'arrayBuffer');
    if (destroyed) return;
    const all = createCosmosData(meta, bytes, null, SET_ALL);
    const next = kit.createStarArrays(all.starCount());
    for (let i = 0; i < next.count; i += SLICE) {
      kit.fillStarArrays(next, all, i, Math.min(next.count, i + SLICE));
      await new Promise((resolve) => { win.setTimeout(resolve, 0); });
      if (destroyed) return;
    }
    data = all; arrays = next; set = SET_ALL;
    fades.late = { value: 0, to: 1 };
    scene.setStars(data.positions, arrays, nearCount);
    if (shows.uncertainty) updateUncertainty();
    updateCounts(); timing.allStarsMs = Math.round(win.performance.now()); change();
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
      $('cosmosShowSky').checked = false; $('cosmosShowSky').disabled = true;
      status(`The Gaia map of the sky could not be loaded (${error.message}).`);
    });
    if (plan.then) await loadAllSafely();
    await sky;
  }

  Object.assign(api, { control, firstFrame, loaded: loadRest(), redraw: change, setContinuous(value) { continuous = Boolean(value); change(); } }); // setContinuous: to measure
  return api;
}
