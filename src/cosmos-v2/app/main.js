// COS-V2-10: Living Cosmos v2, the app skeleton (living-cosmos-v2.html; local only, not linked, not deployed). The layout of the approved
// mockup docs/design/cosmos-v2/Main.dc.html, with the real data and the decisions taken after it (README.md there): the sky of the
// probe (the stars soft after the certainty of their distance, the rings of a missing measurement, the dust of the camera line, on by
// default), the distance rings labelled with the year the light left (from today's date), the depth strip (100 / 200 / 300 pc, each on
// or off; only 100 pc at the start; 300 pc only on a wide screen), the legend, and the probe's panel of a chosen star.
// The engine is src/cosmos-v2/engine/ (shared with the lab probe); the places of the data are in config.js.
//
// COS-V2-13: the app opens near the Sun, looking at the galactic centre (opening.js); a chosen star opens its panel (star-panel.js), a depth
// its sheet (tier-sheet.js); the first image is the light of the whole sky, the stars then come out of it.
//
// Query: ?star=<name | HIP n | Gaia DR4 number>, else ?view=<longitude>,<degrees above the plane>,<pc from the Sun>: opens there
//        ?debug=1 (the technical lines on the screen)  ?backend=webgl2 (force the fallback)  ?dust=0 | ?dustpath=sun (as the legend says)
//        ?tiers=100,200,300 (the tiers on at the start)
//        ?light=cinematic (the cinematic look on at the start)  ?stars=<n> (the most stars drawn one by one, fixed: no adapting)
//        ?times=1 (the GPU's own timers on, for the runner: they cost time)
//        ?smooth=0 (the background as measured, not smoothed: for the comparison)
//        ?grouped=0 (one drawing command per cube, as before COS-V2-14: for the comparison of light and time)
//        ?hdr=half|float (the numbers of the HDR image; half floats unless asked)
//        ?flight=<opening | star | lookback | back | tiers | cloud> plays that flight (COS-V2-14); with &t=<0..1>: exactly the picture of that moment,
//        every datum loaded, and nothing moves (&target=<name>: the star of star, lookback and back)  ?opening=0 (no opening flight)
// COS-V2-12: the light is physical (engine/light.js): flux added linearly, one exposure and one curve on the finished image.
// For the runner (tools/cosmos-v2/run-app.mjs): window.__cosmosV2 = { state, ready, setTiers(on), measure(frames), view(), pick(arg), setView(v),
// setSkyOn(on) }. COS-V2-11: the background of the sky (engine/background.js), recomputed when the tiers change; the app follows a
// change of the window's size (and a turn of a phone) without loading again.
import { BUDGET, BUDGET_MIN, DATA, NARROW_MAX_PX } from './config.js';
import { DEFAULT_ON, forScreen, stripCaption, tierButtons, toggleTier } from './tier-strip.js';
import { LY_PER_PC, inBand, placeLabels, ringLabel, ringsFor, ringsOnScreen } from './rings.js';
import { FLIGHT_MS, largestOn, outlineOf, wholeDistance, wholeInView } from './whole-sphere.js';
import { OPENING, askedView, cameraOf, ease, fovFor, orbitBetween, orbitOfStar, sameOrbit } from './opening.js';
import { createStarPanel } from './star-panel.js';
import { createStarSource } from './star-source.js';
import { createTierSheet } from './tier-sheet.js';
import { CINEMATIC, NEUTRAL, cinematicLabel, contrastOf, fluxScale } from '../engine/light.js';
import { createStarBudget } from '../engine/star-budget.js';
import { NO_CACHE, coloursOf, dustPlan, frameTimes, getter, openLevels, orbitView } from '../engine/session.js';
import { STAGED, backFlight, cloudFlight, filmExposure, filmMoments, lookBackFlight, openingFlight, orbitFromPose, speedAt, speedWords, starFlight, tiersFlight } from './flights.js';
import { createFlightPlayer } from './flight-player.js';
import { createSearchBox } from './search.js';
import { openingMode } from '../../cosmos/cosmos-opening.js';
import { suddenStars } from '../engine/glide.js';
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { createBackground } from '../engine/background.js';
import { SHORT, legendTexts } from './legend.js';
import { createPicking } from '../engine/picking.js';
import { TIERS_PC, tierOfDistance } from '../engine/tiers.js';
import { projectPoint } from '../engine/select.js';

const q = new URLSearchParams(location.search);
const debug = q.get('debug') === '1';
const $ = (id) => document.getElementById(id);
const fixedStars = Number(q.get('stars')) || null; let budget = fixedStars ?? BUDGET;
const lines = [];
const state = { status: 'loading', backend: null, dustMode: null, tiers: null, drawn: null, firstFrameMs: null, opening: [], error: null, notes: [] };
let resolveReady; const ready = new Promise((r) => { resolveReady = r; });
window.__cosmosV2 = { state, ready };
function say(text) {
  lines.push(text); if (!debug) return;
  let pre = $('cv2Debug'); if (!pre) { pre = document.createElement('pre'); pre.id = 'cv2Debug'; document.body.append(pre); }
  pre.textContent = lines.join('\n');
}
function status(text) { $('cv2Status').textContent = text ?? ''; $('cv2Status').hidden = !text; }

// ---- The camera: an orbit around the Sun (or around a star, for a link to it). COS-V2-13: it opens at opening.js OPENING; the whole sphere of
// the largest tier is seen from above the plane, as in the mockup (the rings are ellipses 0.62 as high as wide, so 38 degrees up).
const EL0 = Math.asin(0.62); const DIST_MAX = 2500; const DIST_MIN = 2; const DIST_MIN_STAR = 0.03; // pc; nearer to a star that was flown to (v1's nearest arrival)
let width = innerWidth; let height = innerHeight; const isNarrow = () => width <= NARROW_MAX_PX; let narrow = isNarrow();
const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
const lens = () => ({ fovDeg: fovFor(width / height), aspect: width / height });
const link = askedView(q); const orbit = { ...link.orbit };
const viewOf = (o = orbit) => ({ ...cameraOf(o), fovDeg: lens().fovDeg });

// ---- The tiers on.
const asked = (q.get('tiers') ?? '').split(',').map(Number).filter((v) => TIERS_PC.includes(v));
let tierOn = forScreen(asked.length ? TIERS_PC.map((pc) => asked.includes(pc)) : DEFAULT_ON.slice(), { narrow });
const wholeOrbit = (from = orbit) => ({ ...from, at: OPENING.at, dist: wholeDistance(largestOn(tierOn, TIERS_PC) ?? TIERS_PC[0], lens()) });
/** Where the camera is: 'opening', 'whole' (the sphere of the largest tier), 'free' (the visitor or a link put it there). */
let place = link.kind === 'opening' ? 'opening' : 'free';
if (place === 'opening' && (largestOn(tierOn, TIERS_PC) ?? 0) > TIERS_PC[0]) { Object.assign(orbit, { ...wholeOrbit(), el: EL0 }); place = 'whole'; } // a link with deeper tiers on

// ---- The overlay: the distance rings and the Sun (annotations, never light), and their labels.
const ringCanvas = $('cv2Rings'); const ratio = devicePixelRatio || 1;
function sizeRingCanvas() { ringCanvas.width = Math.round(width * ratio); ringCanvas.height = Math.round(height * ratio); ringCanvas.style.width = `${width}px`; ringCanvas.style.height = `${height}px`; }
sizeRingCanvas();
const today = new Date(); let placed = []; let boxes = []; let boxesAt = -1e9; let currentView = null;
/** What a label must not cover: the controls and the texts of the page (measured again at most 4 times a second). */
function obstacles() {
  const now = performance.now(); if (now - boxesAt < 250) return boxes; boxesAt = now;
  boxes = [...document.querySelectorAll('#cv2Head > *, #cv2Top > *, #cv2Flight, #cv2Cloud, #cv2Light, #cv2Look, #cv2Sources, #cv2Legend, #cv2Depth > *, #cv2Sheet')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0).map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
  return boxes;
}
/** COS-V2-14: what a flight shows of the overlay: null (no flight: everything), or { rings(pc) -> 0..1 | null, labels }; sunDisc: 1 the mark of the Sun is a dot, 0 a ring around the light the Sun itself gives. */
let overlayOf = null; let sunDisc = 1; let sunWords = null;
function drawOverlay(r) {
  const ctx = ringCanvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const vp = r.viewProjection(); const share = overlayOf?.rings ?? (() => 1); const rings = ringsOnScreen(vp, width, height, ringsFor(tierOn).filter((pc) => share(pc) > 0.004));
  ctx.lineWidth = 1;
  const labels = []; const words = (pc) => ringLabel(pc, today);
  for (const ring of rings) {
    ctx.strokeStyle = `rgba(238, 241, 255, ${0.16 * share(ring.pc)})`; ctx.beginPath(); let pen = false;
    for (const p of ring.points) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
    ctx.stroke();
  }
  // COS-V2-13: the outline of the sphere of the largest tier on: a thin line, an annotation as the rings are
  const edge = largestOn(tierOn, TIERS_PC); const outline = edge === null || !currentView ? [] : outlineOf(currentView.position, edge);
  if (outline.length) { ctx.strokeStyle = `rgba(238, 241, 255, ${0.34 * share(edge)})`; ctx.beginPath(); let pen = false; for (const p of outline) { const s = projectPoint(vp, ...p, width, height); if (!s) { pen = false; continue; } if (pen) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); pen = true; } ctx.stroke(); }
  state.outline = outline.length ? edge : null;
  const sun = projectPoint(vp, 0, 0, 0, width, height);
  // COS-V2-12: the labels apart from each other, from the controls and from the band of the Milky Way; a line to the ring when away from it
  ctx.font = '12px Inter, system-ui, sans-serif'; const size = (ring) => { const l = words(ring.pc); return { w: Math.ceil(ctx.measureText(`${l.pc} · ${l.text}`).width * 1.04) + 16, h: 20 }; };
  placed = overlayOf && !overlayOf.labels ? [] : placeLabels({ rings, size, obstacles: [...obstacles(), ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 60, h: 42 }] : [])], width, height, before: placed, band: currentView && state.background?.flux ? (x, y) => inBand(x, y, currentView, width, height) : undefined });
  for (const p of placed) {
    if (!p) continue; const l = words(p.pc); const el = document.createElement('div'); el.className = 'cv2-ring-label';
    el.style.left = `${p.box.x}px`; el.style.top = `${p.box.y}px`; el.style.width = `${p.box.w}px`; el.style.opacity = share(p.pc).toFixed(3);
    const b = document.createElement('b'); b.textContent = l.pc; el.append(b, ` · ${l.text}`); labels.push(el);
    if (p.line) { ctx.strokeStyle = `rgba(238, 241, 255, ${0.5 * share(p.pc)})`; ctx.beginPath(); ctx.moveTo(p.anchor.x, p.anchor.y); ctx.lineTo(Math.min(p.box.x + p.box.w, Math.max(p.box.x, p.anchor.x)), p.box.y > p.anchor.y ? p.box.y : p.box.y + p.box.h); ctx.stroke(); }
  }
  if (sun && sun.x > -14 && sun.x < width + 14) {
    if (sunDisc > 0) { ctx.fillStyle = `rgba(255, 244, 224, ${0.12 * sunDisc})`; ctx.beginPath(); ctx.arc(sun.x, sun.y, 14, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = `rgba(255, 244, 224, ${sunDisc})`; ctx.beginPath(); ctx.arc(sun.x, sun.y, 5, 0, 2 * Math.PI); ctx.fill(); }
    if (sunDisc < 1) { ctx.strokeStyle = `rgba(255, 244, 224, ${0.7 * (1 - sunDisc)})`; ctx.beginPath(); ctx.arc(sun.x, sun.y, 14, 0, 2 * Math.PI); ctx.stroke(); }
    const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = sunWords ?? 'Sun'; el.style.left = `${Math.max(4, Math.round(sun.x + 14))}px`; el.style.top = `${Math.round(sun.y + 8)}px`; labels.push(el);
  }
  const c = state.chosenStar; const chosen = c ? projectPoint(vp, ...c.position, width, height) : null; // the chosen star, marked and named
  if (chosen) { ctx.strokeStyle = 'rgba(238, 241, 255, 0.6)'; ctx.beginPath(); ctx.arc(chosen.x, chosen.y, 16, 0, 2 * Math.PI); ctx.stroke(); const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = c.name; el.style.left = `${Math.round(chosen.x + 20)}px`; el.style.top = `${Math.round(chosen.y - 10)}px`; labels.push(el); }
  $('cv2RingLabels').replaceChildren(...labels);
  state.rings = rings.map((x, i) => ({ pc: x.pc, year: words(x.pc).text, share: share(x.pc), label: placed[i] ? { x: placed[i].box.x, y: placed[i].box.y, w: placed[i].box.w, h: placed[i].box.h } : null }));
}

// ---- The legend (the words of the probe) and the strip.
let postState = null; let legendBackground = null; let legendStats = null;
function showLegend(dustMode) {
  const texts = legendTexts({ dustMode, debug, background: legendBackground, stats: legendStats, post: postState?.() ?? null });
  const svg = (body) => `<svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true">${body}</svg>`;
  const icons = {
    sharp: svg('<circle cx="14" cy="8" r="3" fill="#eef1ff"/>'),
    soft: svg('<defs><radialGradient id="cv2Soft"><stop offset="0" stop-color="#eef1ff" stop-opacity="0.75"/><stop offset="1" stop-color="#eef1ff" stop-opacity="0"/></radialGradient></defs><circle cx="14" cy="8" r="7.5" fill="url(#cv2Soft)"/>'),
    ring: svg('<circle cx="14" cy="8" r="5.5" fill="none" stroke="#eef1ff" stroke-width="1.2"/>'),
  };
  const key = $('cv2LegendKey'); key.replaceChildren(...texts.rows.map((x) => { const e = document.createElement('span'); e.className = 'cv2-key'; e.innerHTML = icons[x.kind].replaceAll('cv2Soft', 'cv2SoftKey'); e.append(SHORT[x.kind]); return e; }));
  const rows = texts.rows.map((x) => [icons[x.kind], x.text]);
  const box = $('cv2LegendRows'); box.replaceChildren();
  for (const [icon, text] of rows) { const row = document.createElement('div'); row.className = 'cv2-legend-row'; row.innerHTML = icon; const t = document.createElement('span'); t.textContent = text; row.append(t); box.append(row); }
  for (const text of texts.notes) { const n = document.createElement('div'); n.className = 'cv2-legend-note'; n.textContent = text; box.append(n); }
  state.legend = { rows: texts.rows.map((x) => x.text), notes: texts.notes.slice() };
}
$('cv2More').addEventListener('click', () => { const open = $('cv2LegendRows').hidden; $('cv2LegendRows').hidden = !open; $('cv2More').textContent = open ? 'Less' : 'More'; $('cv2More').setAttribute('aria-expanded', String(open)); boxesAt = -1e9; });
let onTiers = null; let sheet = null;
function switchTier(i) { const t = toggleTier(tierOn, i, { narrow }); if (t.refused) { showStrip(t.refused); return; } tierOn = t.on; showStrip(); onTiers?.(t.on[i]); }
function showStrip(message = null) {
  const host = $('cv2Tiers'); host.replaceChildren();
  tierButtons(tierOn, { narrow }).forEach((b, i) => {
    const el = document.createElement('button'); el.className = 'cv2-tier'; el.type = 'button';
    el.setAttribute('aria-pressed', String(b.on)); el.dataset.tier = String(b.pc);
    el.append(b.label); if (b.note) { const s = document.createElement('small'); s.textContent = b.note; el.append(s); }
    if (!b.available) { el.setAttribute('aria-disabled', 'true'); el.title = b.reason; }
    el.addEventListener('click', () => { switchTier(i); $('cv2Tiers').children[i].focus(); });
    host.append(el);
  });
  $('cv2Caption').textContent = message ?? stripCaption(tierOn); sheet?.refresh();
}
function showSources(index) {
  const box = $('cv2Sources'); box.replaceChildren();
  const h = document.createElement('div'); h.className = 'cv2-caps'; h.textContent = 'Sources';
  const ul = document.createElement('ul');
  for (const s of [...(index.sources?.values ?? []), 'Edenhofer et al. 2024, 3D dust map (the dust of the camera line)', 'Gaia DR4: the light of all its stars, summed by the ESA Gaia Archive (the glow of the background), smoothed for the display where few stars make it, its total kept', 'Hipparcos (van Leeuwen 2007): the bright stars Gaia lacks, in the background']) { const li = document.createElement('li'); li.textContent = s; ul.append(li); }
  const p = document.createElement('div'); p.textContent = `Data: ${DATA.provenance}.`;
  box.append(h, ul, p);
  const btn = $('cv2SourcesButton');
  btn.addEventListener('click', () => { box.hidden = !box.hidden; btn.setAttribute('aria-expanded', String(!box.hidden)); });
}

// ---- Start: WebGPU, else WebGL2 (as the probe: the dust of the Sun line there, said in the legend).
async function open(backend, canvas) {
  const plan = dustPlan(backend, { dust: q.get('dust') !== '0', dustPath: q.get('dustpath') === 'sun' ? 'sun' : 'camera', densityView: false });
  if (plan.note) { say(`NOTE: ${plan.note}`); state.notes.push(plan.note); }
  const lv = await openLevels({ urls: DATA, keyPrefix: 'cosmos-v2', canvas, backend, dpr, width, height, debug: false, certainty: true, budget: BUDGET, state, say,
    onNote: (text) => { state.rangeFallback = text; say(`WARNING: ${text}`); }, dust: q.get('dust') !== '0', dustPath: plan.dustPath, densityView: false, shells: true, light: 'physical', hdr: q.get('hdr') ?? 'auto', timestamps: q.get('times') === '1', grouped: q.get('grouped') !== '0' });
  return { lv, plan };
}
async function start() {
  let canvas = $('cv2Stage');
  const want = q.get('backend') === 'webgl2' || !navigator.gpu ? 'webgl2' : 'webgpu';
  let opened;
  try { opened = await open(want, canvas); } catch (e) {
    if (want !== 'webgpu') throw e;
    say(`WebGPU failed (${e.message}): WebGL2`); state.notes.push(`WebGPU failed: ${e.message}`);
    const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); canvas = fresh; opened = await open('webgl2', canvas);
  }
  const { lv, plan } = opened; const { r, index } = lv; r.setSunStar(lv.sun);
  Object.assign(state, { backend: r.backend, dustMode: plan.dustMode, tiers: TIERS_PC.filter((_, i) => tierOn[i]) });
  // COS-V2-11: the background (its files: config.js DATA.background); without them the app draws the stars alone and says so.
  let bg = null;
  try {
    const get = getter(createRequestRuntime({ cache: NO_CACHE }), 'cosmos-v2');
    const meta = await get('background-meta', new URL('background.json', DATA.background), 'json');
    const [faint, bright, cosmosMeta] = await Promise.all([get('background-faint', new URL(meta.faint.file, DATA.background), 'arrayBuffer'), get('background-bright', new URL(meta.bright.file, DATA.background), 'arrayBuffer'), get('meta-bg', new URL('cosmos-meta.json', DATA.assets), 'json')]);

    bg = createBackground(meta, faint, bright, { matrix: index.matrixIcrsToGalactic, ...coloursOf(cosmosMeta), smooth: q.get('smooth') !== '0' });
    legendBackground = meta;
  } catch (e) { const note = `the background could not be loaded: ${e.message}`; state.notes.push(note); say(`WARNING: ${note}`); state.background = { error: e.message }; }
  function applyBackground(on = tierOn) {
    if (!bg) return;
    const t0 = performance.now(); const stats = bg.recompute(on);
    r.setSkyMap(bg.texture.data, bg.texture.w, bg.texture.h, bg.texture.cellSr); r.setSkyStars(bg.stars);
    state.background = { ...stats, recomputeMs: performance.now() - t0 }; legendStats = stats; if (debug) showLegend(plan.dustMode);
  }
  postState = () => r.post?.state ?? null;
  say(`Living Cosmos v2 (COS-V2-12b) · ${r.backend} · ${width}x${height} CSS px, DPR ${dpr} · budget ${BUDGET.toLocaleString('en-US')} · data: ${DATA.provenance}`);
  showLegend(plan.dustMode); showSources(index);
  r.setShells(tierOn); showStrip();

  let view = viewOf(); currentView = view; let dirty = true; let paused = false; let loading = null; let again = false; let showTimer = 0; let timing = false; let held = false; let newView = false;
  let flight = null; let userMoved = link.kind !== 'opening'; let gliding = false; let sunIsStar = false; const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stars = createStarBudget({ max: BUDGET, min: BUDGET_MIN }); state.stars = stars.state;
  const picking = createPicking({ r, stars: lv.stars, canvas, width, height, view, nonGaia: index.nonGaia, sourceIdOf: lv.sourceIdOf, state, show: lv.show, certainty: true,
    incomplete: index.nonGaiaChain?.incomplete ?? [], listen: false, layerId: 'cv2Annotations', boxId: 'cv2Selection',
    showBox: false, onChoice: (c) => chosen(c) });
  const record = (c) => {
    state.drawn = { tiers: TIERS_PC.filter((_, i) => tierOn[i]), stars: Math.round(c.stars), instances: c.instances, blobs: c.blobs, missing: c.missing, lightMissing: c.lightMissing,
      overBudget: c.overBudget ?? false, cutBlocks: r.cutBlocks.length, nearHidden: r.nearHidden, requests: c.requests ?? null };
  };
  async function load(quiet = false) {
    if (!quiet) newView = true; // a new view: its number of stars is found again (a quiet load only brings more stars of the same one)
    if (loading) { again = true; return loading; }
    if (!quiet) status('Loading the stars…');
    loading = (async () => {
      do { again = false; const at = view; await lv.aheadAll(flight ? [flight.view, at] : [at], budget); dirty = true; } while (again); // COS-V2-14: the frames draw what came, softly (glide.js)
      if (!player.active) picking.drawRings(); status(null); loading = null; if (newView) { newView = false; stars.reset(); }
    })();
    return loading;
  }
  const scheduleLoad = () => { clearTimeout(showTimer); showTimer = setTimeout(() => { showTimer = 0; load(); }, 180); };
  function clearMarks() { picking.layer.getContext('2d').clearRect(0, 0, picking.layer.width, picking.layer.height); }
  function moved() { view = viewOf(); currentView = view; r.setCamera(view); if (sunIsStar) sunWords = sunSaid(); picking.setView(view); clearMarks(); dirty = true; scheduleLoad(); }
  /** turnedOn: the visitor switched a tier on (then the camera goes back to see its whole sphere, or the button offers it). */
  onTiers = async (turnedOn = false) => {
    r.setShells(tierOn); applyBackground(); state.tiers = TIERS_PC.filter((_, i) => tierOn[i]); dirty = true;
    if (turnedOn && !userMoved) toWhole();
    showWhole(); await load();
  };

  // ---- COS-V2-12: the exposure and the cinematic look (off at the start), both on the finished image.
  let cinematic = false;
  function setCinematic(on) {
    cinematic = on; $('cv2Cinematic').setAttribute('aria-pressed', String(on));
    const used = r.post.setLook(on ? CINEMATIC : NEUTRAL); const text = cinematicLabel(used);
    $('cv2Look').textContent = text ?? ''; $('cv2Look').hidden = !text; state.light = { mode: on ? 'cinematic' : 'physical', look: used, label: text }; dirty = true; return state.light;
  }
  const slider = $('cv2Exposure'); const showEv = () => { const v = Number(slider.value); $('cv2ExposureValue').textContent = v === 0 ? 'auto' : `auto ${v > 0 ? '+' : '−'}${Math.abs(v)}`; };
  slider.addEventListener('input', () => { r.post.setEv(Number(slider.value)); showEv(); dirty = true; }); showEv();
  $('cv2Cinematic').addEventListener('click', () => { setCinematic(!cinematic); });
  setCinematic(q.get('light') === 'cinematic');

  // ---- COS-V2-13: the panel of a chosen star and the sheet of a depth.
  const get = getter(createRequestRuntime({ cache: NO_CACHE }), 'cosmos-v2-panel');
  const source = createStarSource({ get, urls: DATA, levelsBuiltAt: index.builtAt, nonGaiaAt: picking.nonGaiaAt, incompleteOf: picking.incompleteOf });
  const panel = createStarPanel({ onClose: () => { dirty = true; }, fly: { offered: () => flyOffer(state.panel?.k), go: () => { const { k, name } = state.panel; panel.close(); flyToStar(k, name); } } }); let choice = 0;
  async function chosen(c) {
    choice += 1; const mine = choice; state.chosenStar = null; if (!c) { panel.close(); dirty = true; return; } panel.open(); state.panel = null;
    try {
      const model = await source.model(c.k, c.facts, c.sourceId); if (mine !== choice) return; state.panel = { k: c.k, name: model.name.text }; state.chosenStar = { k: c.k, name: model.name.text, position: c.facts.position };
      dirty = true; if (panel.box.open) panel.show(model);
    } catch (e) { if (mine === choice) { state.panel = { error: e.message }; panel.fail(`Its values could not be read: ${e.message}. Choose the star again to try once more.`); } }
  }
  get('tier-facts', new URL('../data/tier-facts.json', import.meta.url), 'json').then((facts) => {
    sheet = createTierSheet({ facts, tiers: () => tierButtons(tierOn, { narrow }), toggle: switchTier, onToggle: (on) => { $('cv2About').setAttribute('aria-expanded', String(on)); boxesAt = -1e9; dirty = true; } }); $('cv2About').hidden = false;
    $('cv2About').addEventListener('click', () => { if (sheet.openAt === null) sheet.open(Math.max(0, tierOn.lastIndexOf(true))); else sheet.close(); });
  }).catch((e) => { state.notes.push(`the sheets of the depths could not be loaded: ${e.message}`); say(`WARNING: tier facts: ${e.message}`); });

  // ---- COS-V2-12b: the whole sphere of the largest tier in the view (whole-sphere.js). Switching a tier on moves the camera back there,
  // smoothly (at once with prefers-reduced-motion), unless the visitor has moved it: then a button offers it.
  // COS-V2-13: the button is there from the start; "Back to the Sun" goes back to the very view of the opening.
  const showWhole = () => { const pc = largestOn(tierOn, TIERS_PC); const at = flight ? flight.to : orbit; const out = pc !== null && at.at.every((v) => v === 0) && wholeInView(at.dist * 1.000001, pc, lens()); $('cv2Whole').hidden = pc === null || out; $('cv2Back').hidden = sameOrbit(at, OPENING); $('cv2LookBack').hidden = place !== 'star'; };
  function flyTo(to, where) {
    place = where; player.stop({ atOnce: true }); sunIsStar = false; sunDisc = 1; sunWords = null; cloudBox(false); if (reducedMotion()) { flight = null; Object.assign(orbit, to); moved(); } else flight = { from: { ...orbit }, to, t0: performance.now(), view: viewOf(to) };
    showWhole(); dirty = true;
  }
  function toWhole() { if (largestOn(tierOn, TIERS_PC) === null) return; flyTo({ ...wholeOrbit(), ...(userMoved ? {} : { el: EL0 }) }, 'whole'); }
  function visitorMoves() { userMoved = true; if (place !== 'star' && place !== 'lookback') place = 'free'; flight = null; showWhole(); }
  const press = (id, then) => $(id).addEventListener('click', () => { const other = $(id === 'cv2Whole' ? 'cv2Back' : 'cv2Whole'); then(); if ($(id).hidden && !other.hidden) other.focus(); load(); });
  press('cv2Whole', toWhole); press('cv2Back', () => { fly(backFlight({ from: viewOf(), fovDeg: lens().fovDeg })); }); press('cv2LookBack', () => { fly(lookBackFlight({ from: viewOf(), fovDeg: lens().fovDeg })); });

  // ---- COS-V2-14: the flights (flights.js: where the camera is at each moment; flight-player.js: the clock and the interruption).
  let speedAtMs = -1e9; const motion = { recording: false, frames: [] }; const held2d = $('cv2Held');
  /** The picture as it is now, held over the page: what changes under it then comes in by a dissolve. */
  function hold() {
    r.update('lod', budget, { gliding: true }); r.render(); held2d.width = canvas.width; held2d.height = canvas.height; const ctx = held2d.getContext('2d'); ctx.drawImage(canvas, 0, 0); ctx.drawImage(ringCanvas, 0, 0, held2d.width, held2d.height);
    held2d.style.transition = 'none'; held2d.style.opacity = '1'; held2d.hidden = false;
  }
  async function dissolve() {
    record(r.update('lod', budget)); r.render(); await r.post.settle(); r.render(); drawOverlay(r); held2d.getBoundingClientRect(); held2d.style.transition = 'opacity 0.5s linear'; held2d.style.opacity = '0'; clearTimeout(dissolve.timer); dissolve.timer = setTimeout(() => { held2d.hidden = true; }, 520);
  }
  function putCamera(v) { view = v; currentView = v; r.setCamera(v); picking.setView(v); dirty = true; }
  function useTiers(pcs) { const next = forScreen(TIERS_PC.map((pc) => pcs.includes(pc)), { narrow }); if (next.every((v, i) => v === tierOn[i])) return; tierOn = next; showStrip(); r.setShells(tierOn); applyBackground(); state.tiers = TIERS_PC.filter((_, i) => tierOn[i]); }
  $('cv2FlightStaged').textContent = STAGED;
  /** The short panel of the cloud, from the numbers measured on the dust grid (data/dark-cloud.json). */
  function fillCloud(c) {
    const h = document.createElement('h2'); h.textContent = 'A dark cloud in Ophiuchus'; const line = (text, tag = 'p') => { const e = document.createElement(tag); e.textContent = text; return e; };
    $('cv2Cloud').replaceChildren(h, line(`${Math.round(c.cloud.distancePc)} pc from the Sun: ${Math.round(c.cloud.distancePc * LY_PER_PC)} light-years.`), line(`On the way of ${Math.round(c.lengthPc)} pc its dust dims a star behind it by ${c.aG.way.toFixed(1)} magnitudes (A_G): it looks ${Math.round(10 ** (0.4 * c.aG.way))} times fainter, and redder.`), line(`Source: ${c.source}, ${c.grid.voxelPc.toFixed(1)} pc grid. The glow of the far Milky Way is as seen from the Sun: the cloud does not dim it here.`, 'small'));
  }
  const cloudBox = (on) => { $('cv2Cloud').hidden = !on; boxesAt = -1e9; };
  const overlayFor = (f, u) => { overlayOf = { rings: f.rings ? f.rings(u) : null, labels: Boolean(f.rings) }; sunDisc = f.name === 'opening' ? ease((u - 0.7) / 0.3) : 0; sunWords = null; };
  const sunSaid = () => (r.sunMagnitude === null ? null : `Sun · G ${r.sunMagnitude.toFixed(1)} from here`);
  const speedSaid = (pcPerS, f) => { $('cv2FlightSpeed').textContent = f.name === 'lookback' ? 'turning, not moving' : speedWords(pcPerS); };
  /** How the page is left when the flight f ended at its end (its orbit), or was interrupted at a pose. */
  function landed(f, orbitNow, where) {
    Object.assign(orbit, orbitNow, { at: orbitNow.at.slice() }); place = where; userMoved = where !== 'opening' && where !== 'whole'; sunIsStar = where === 'star' || where === 'lookback'; overlayOf = null; sunDisc = sunIsStar ? 0 : 1; sunWords = sunIsStar ? sunSaid() : null;
    cloudBox(where === 'cloud'); state.flight = { name: f.name, landed: where }; moved(); if (sunIsStar) sunWords = sunSaid(); showWhole();
  }
  const player = createFlightPlayer({
    reduced: reducedMotion,
    begin(f) { flight = null; clearTimeout(showTimer); showTimer = 0; clearMarks(); state.flight = { name: f.name }; document.body.classList.add('cv2-flying'); $('cv2FlightTitle').textContent = f.title; $('cv2FlightStop').textContent = f.finishes ? 'Skip' : 'Stop'; $('cv2FlightSpeed').textContent = 'getting the stars of the way…'; $('cv2Flight').hidden = false; journeys(false); cloudBox(false); boxesAt = -1e9; },
    async cut(f, pose) { hold(); if (f.tiers) useTiers(f.tiers); putCamera(pose); overlayFor(f, player.active?.u ?? 0); cloudBox(f.name === 'cloud'); },
    ahead: (poses) => lv.aheadAll(poses, budget), reveal: dissolve,
    place(pose, u, f, pcPerS) {
      putCamera(pose); overlayFor(f, u); if (f.name === 'lookback') sunWords = sunSaid(); const now = performance.now(); if (now - speedAtMs > 160 || u >= 1) { speedAtMs = now; speedSaid(pcPerS, f); }
    },
    arrive(f) { landed(f, f.end, { star: 'star', lookback: 'lookback', opening: 'opening', back: 'opening', tiers: 'whole', cloud: 'cloud' }[f.name]); },
    release(f, pose) { const reach = f.name === 'cloud' ? 40 : Math.max(DIST_MIN_STAR, Math.hypot(...pose.position.map((v, i) => v - f.target[i]))); landed(f, orbitFromPose(pose, reach), f.name === 'cloud' ? 'cloud' : 'free'); },
    end() { document.body.classList.remove('cv2-flying'); $('cv2Flight').hidden = true; boxesAt = -1e9; if (document.activeElement === document.body) canvas.focus({ preventScroll: true }); load(); },
  });
  const fly = (f) => player.start(f).catch((e) => { state.notes.push(`the flight ${f.name} failed: ${e.message}`); say(`WARNING: flight: ${e.stack}`); held2d.hidden = true; document.body.classList.remove('cv2-flying'); $('cv2Flight').hidden = true; });
  $('cv2FlightStop').addEventListener('click', () => player.stop());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && player.active && !panel.box.open) player.stop(); });
  document.addEventListener('pointerdown', (e) => { if (player.active?.flight.finishes && e.target.id !== 'cv2FlightStop') player.stop(); }, { capture: true });
  const placeOfStar = (k) => [0, 1, 2].map((i) => lv.stars.position[k * 3 + i]); const absGOf = (k) => (lv.stars.absG[k] > 90 ? null : lv.stars.absG[k]);
  /** Whether the panel offers the flight to star k: not to the Sun's side of nothing, nor where this screen does not show the stars. */
  function flyOffer(k) {
    if (k === undefined || k === null) return null; const p = placeOfStar(k); if (place === 'star' && orbit.at.every((v, i) => Math.abs(v - p[i]) < 1e-9)) return null; const i = tierOfDistance(Math.hypot(...p));
    return forScreen(TIERS_PC.map((_, n) => n === i), { narrow })[i] ? { on: true, note: null } : { on: false, note: `It is beyond ${TIERS_PC[1]} pc: those stars are shown on a wide screen only.` };
  }
  /** The flight to star k: its neighbours (all of its cube, and those near the Sun) decide the side it is seen from, as in v1. */
  async function starFlightOf(k, name, from) {
    const [first, end] = await lv.loadCubeOf(k); const at = placeOfStar(k); const near = lv.stars.blocks.find((b) => b.kind === 'near'); const list = [];
    for (const [a, b] of [[first, end], ...(near && near.first !== first ? [[near.first, near.first + near.count]] : [])]) for (let n = a; n < b; n += 1) { const g = absGOf(n); if (n === k || g === null) continue; const p = placeOfStar(n); list.push({ at: p, d: Math.hypot(...p.map((v, i) => v - at[i])), weight: 0.3 + Math.min(1, 10 ** (-0.1 * (g - 8))) }); }
    list.sort((a, b) => a.d - b.d); const w = width / height; const free = narrow ? { left: -0.8 * w, right: 0.6 * w, bottom: -0.3, top: 0.45 } : { left: -0.6 * w, right: 0.4 * w, bottom: -0.6, top: 0.6 };
    const f = { star: { k, name, position: at }, ...starFlight({ from, star: { at, absG: absGOf(k), name }, neighbours: list.slice(0, 40), free, fovDeg: lens().fovDeg }) }; const i = tierOfDistance(Math.hypot(...at));
    return tierOn[i] ? f : { ...f, cut: true, tiers: TIERS_PC.filter((_, n) => tierOn[n] || n === i) }; // its depth is off: its stars come in by a dissolve
  }
  async function flyToStar(k, name) { status('Getting its neighbours…'); try { const f = await starFlightOf(k, name, viewOf()); status(null); return await fly(f); } catch (e) { status(`The flight could not start: ${e.message}`); return null; } }
  const tiersDepths = () => (narrow ? TIERS_PC.slice(0, 2) : TIERS_PC.slice()); const cloudWhy = () => (plan.dustMode === 'camera' ? null : 'needs WebGPU: without it the dust is drawn as seen from the Sun, whatever the place of the camera');
  let cloudPath = null;
  async function flightNamed(name, target = 'Sirius') {
    const fovDeg = lens().fovDeg; if (name === 'opening') return openingFlight({ fovDeg });
    if (name === 'tiers') { const depths = tiersDepths(); const whole = depths.map((pc) => wholeDistance(pc, lens())); return tiersFlight({ whole, depths, end: { az: Math.PI, el: EL0, dist: whole[whole.length - 1], at: [0, 0, 0] }, fovDeg, narrow }); }
    if (name === 'cloud') { const why = cloudWhy(); if (why) throw new Error(`the flight through the cloud ${why}`); cloudPath ??= await get('dark-cloud', new URL('../data/dark-cloud.json', import.meta.url), 'json'); fillCloud(cloudPath); return cloudFlight({ path: cloudPath, tiers: tiersDepths(), fovDeg }); }
    const k = await source.find(target); if (k === null) throw new Error(`no star called ${target}`); await lv.loadStar(k); const there = await starFlightOf(k, target, viewOf(OPENING)); if (name === 'star') return there;
    const from = { ...there.pose(1) }; if (name === 'lookback') return lookBackFlight({ from, fovDeg }); if (name === 'back') return backFlight({ from, fovDeg }); throw new Error(`no flight called ${name}`);
  }
  const journeys = (on) => { $('cv2JourneyList').hidden = !on; $('cv2Journeys').setAttribute('aria-expanded', String(on)); boxesAt = -1e9; };
  function offerJourneys() { $('cv2GoTiers').textContent = `From the Sun to ${tiersDepths().at(-1)} pc`; const why = cloudWhy(); $('cv2GoCloud').disabled = Boolean(why); $('cv2GoCloudWhy').textContent = why ? `“Through a dark cloud” ${why}.` : ''; $('cv2GoCloudWhy').hidden = !why; }
  offerJourneys(); $('cv2Journeys').addEventListener('click', () => journeys($('cv2JourneyList').hidden)); $('cv2JourneyList').addEventListener('keydown', (e) => { if (e.key === 'Escape') { journeys(false); $('cv2Journeys').focus(); } });
  for (const [id, name] of [['cv2GoTiers', 'tiers'], ['cv2GoCloud', 'cloud']]) $(id).addEventListener('click', async () => { journeys(false); try { await fly(await flightNamed(name)); } catch (e) { status(`The flight could not start: ${e.message}`); } });

  // ---- COS-V2-14: the search. A pick opens the panel; the camera moves only by its button.
  const search = createSearchBox({ root: $('cv2Search'), find: (text) => source.search(text), onToggle: () => { boxesAt = -1e9; }, pick: async (x) => { player.stop(); status('Loading the star…'); try { await lv.loadStar(x.k); status(null); await picking.choose(x.k); } catch (e) { status(`The star could not be loaded: ${e.message}`); } } });

  /**
   * COS-V2-14: the picture of the moment u of a flight, always the same: the levels at once, the dust from the exact place of the camera, every
   * datum loaded, the exposure as the eye of the app would have it there (its adaptation played over the seconds before). The loop stays stopped.
   */
  const firstTiers = tierOn.slice(); // the tiers of the link: a filmed frame does not depend on what was seen before
  async function film(f, u) {
    paused = true; player.stop({ atOnce: true }); clearTimeout(showTimer); showTimer = 0; status(null); held2d.hidden = true; useTiers(f.tiers ?? TIERS_PC.filter((_, i) => firstTiers[i])); clearMarks(); if (f.star) state.chosenStar = { ...f.star }; else state.chosenStar = null;
    const n = fixedStars ?? BUDGET; const moments = filmMoments(f, u).map((t) => ({ t, pose: f.pose(t) })); await lv.aheadAll(moments.map((m) => m.pose), n); const goals = []; let before = null;
    const still = async (pose) => { putCamera(pose); r.renewDust(); for (let k = 0; k < 900; k += 1) { record(r.update('lod', n)); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } r.post.restart(); for (let k = 0; k < 4; k += 1) { r.render(); await r.post.settle(); } };
    for (const m of moments) { if (m.t !== before) { await still(m.pose); before = m.t; } goals.push(r.post.exposureOf(r.post.logMean)); }
    r.post.hold(filmExposure(goals)); r.render(); await r.finish(); overlayFor(f, u); if (f.name === 'lookback' || (f.name === 'star' && u >= 1)) sunWords = sunSaid(); placed = []; boxesAt = -1e9; document.body.classList.add('cv2-flying', 'cv2-film'); $('cv2Flight').hidden = false; $('cv2FlightTitle').textContent = f.title; $('cv2FlightStop').hidden = true; cloudBox(f.name === 'cloud'); speedSaid(u <= 0 || u >= 1 ? 0 : speedAt(f, u), f); drawOverlay(r);
    return { flight: f.name, u, ms: f.ms, exposure: r.post.state.exposure, drawn: state.drawn, sun: r.sunMagnitude, rings: state.rings.map((x) => [x.pc, x.share, Boolean(x.label)]) };
  }

  // ---- COS-V2-11: a new size of the window (a phone turned too): the renderer, the overlay and the strip follow, nothing is loaded again
  // but what the new view draws. A screen that became narrow switches the 300 pc tier off (it is not offered there).
  let resizeTimer = 0;
  function resized() {
    const w = innerWidth; const h = innerHeight; if (w === width && h === height) return; player.stop({ atOnce: true });
    width = w; height = h; const wasNarrow = narrow; narrow = isNarrow();
    r.resize(w, h); sizeRingCanvas(); picking.resize(w, h);
    state.size = { width: w, height: h, dpr, narrow, resizes: (state.size?.resizes ?? 0) + 1 };
    if (narrow !== wasNarrow) {
      const next = forScreen(tierOn, { narrow });
      if (next.some((v, i) => v !== tierOn[i])) { tierOn = next; showStrip(); onTiers(); } else showStrip();
      showLegend(plan.dustMode); offerJourneys();
    }
    if (place === 'whole' && !flight) Object.assign(orbit, wholeOrbit()); if (!flight) moved(); // the field of the view follows the shape of the screen
    showWhole(); dirty = true; scheduleLoad();
  }
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });
  screen.orientation?.addEventListener?.('change', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });

  // COS-V2-13: the first image: the light of the whole sky, no star taken out of it, so that the page is not black while the stars load and the
  // exposure is already the one of the finished image; then the first view, complete.
  const shown = (what) => { state.opening.push({ what, ms: performance.now(), exposure: r.post.state.exposure }); };
  // COS-V2-14: the first opening of the session starts beside the Sun (a flight to the view of the opening); its first picture is loaded first.
  const askedFlight = q.get('flight'); const opens = link.kind === 'opening' && link.bad === null && place === 'opening' && !askedFlight && q.get('opening') !== '0' && openingMode({ storage: safeStorage(), reducedMotion: reducedMotion() }) === 'full' ? openingFlight({ fovDeg: lens().fovDeg }) : null;
  if (opens) { putCamera(opens.pose(0)); overlayFor(opens, 0); }
  r.setCamera(view);
  if (bg) { applyBackground(TIERS_PC.map(() => false)); r.setStarsOn(false); await r.compile(); r.render(); await r.post.settle(); r.render(); await r.finish(); drawOverlay(r); shown('the light of the sky'); r.setStarsOn(true); }
  showWhole(); const c0 = await lv.show(view, budget); record(c0); // drawn at once: the first picture applyBackground(); await r.compile(); r.render(); await r.post.settle(); r.render(); await r.finish(); drawOverlay(r); if (!opens) picking.drawRings();
  state.firstFrameMs = performance.now(); shown('complete'); status(null);
  say(`first complete frame at ${state.firstFrameMs.toFixed(0)} ms: ${state.drawn.stars.toLocaleString('en-US')} stars, ${state.drawn.blobs} light blobs, missing ${state.drawn.missing}`);

  let lastTick = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (paused || timing) return; const since = now - lastTick; lastTick = now;
    const flying = player.frame(now);
    if (flight) { const t = (now - flight.t0) / FLIGHT_MS; Object.assign(orbit, orbitBetween(flight.from, flight.to, ease(t))); if (t >= 1) flight = null; moved(); showWhole(); }
    const settling = !r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0;
    const adapting = r.post.step(now);
    // COS-V2-12b: a frame with nothing under way is timed (star-budget.js); a still view is drawn on only until its number of stars is found
    const quiet = !(dirty || settling || loading || flight || showTimer || flying || gliding); const time = quiet && !fixedStars && !held && !stars.settled;
    if (!(dirty || settling || loading || adapting || time || gliding)) return;
    const t0 = performance.now(); const c = r.update('lod', budget, { gliding: true }); gliding = c.gliding ?? false; r.render(); if (dirty || settling || loading || gliding) r.post.meter(); drawOverlay(r); dirty = false;
    if (!loading) record(c); if (motion.recording && player.flying) motion.frames.push({ ms: since, u: player.active.u, exposure: r.post.state.exposure, missing: c.missing, late: player.active.late, sudden: appeared(), stars: Math.round(c.stars) });
    if (motion.gated && player.flying) { timing = true; const row = motion.frames.at(-1); r.frameDone().then(() => { row.work = performance.now() - t0; }).finally(() => { timing = false; }); } // measured one frame at a time: until the GPU has finished it
    if (time) { timing = true; r.frameDone().then(() => { const next = stars.sample(performance.now() - t0, !c.overBudget); if (next !== null) { const more = next > budget; budget = next; dirty = true; if (more) load(true); } state.stars = stars.state; }).finally(() => { timing = false; }); }
  }
  /** The stars on the screen that came or went at once since the frame before (glide.js SUDDEN); 0 is the rule. */
  function appeared() { const parts = r.drawnParts; const was = motion.parts; motion.parts = parts; if (!was) return 0; const vp = r.viewProjection(); const s = lv.stars.position; return suddenStars(was, parts, (k) => { const p = projectPoint(vp, s[k * 3], s[k * 3 + 1], s[k * 3 + 2], width, height); return Boolean(p) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height; }); }
  requestAnimationFrame(tick);
  if (opens) fly({ ...opens, cut: false }); // its first picture is already there

  // ---- Moving: drag turns the view around the Sun, the wheel brings it nearer or farther; a click (no drag) chooses a star.
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (player.active) { if (player.active.flight.finishes) return; player.stop({ atOnce: true }); } drag = { x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return; drag.moved = true; visitorMoves();
    orbit.az = drag.az - dx * 0.005; orbit.el = Math.max(-1.5, Math.min(1.5, drag.el + dy * 0.005)); moved();
  });
  canvas.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (d && !d.moved) picking.pickAt(e.clientX, e.clientY); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (player.active) { const { finishes } = player.active.flight; player.stop({ atOnce: true }); if (finishes) return; } orbit.dist = Math.max(orbit.at.every((v) => v === 0) ? DIST_MIN : DIST_MIN_STAR, Math.min(DIST_MAX, orbit.dist * Math.exp(e.deltaY * 0.001))); visitorMoves(); moved(); }, { passive: false });

  // ---- COS-V2-13: a link to a star (?star=) or to a view (?view=).
  /** Turns the camera to star k, loads it and chooses it (its panel opens). */
  async function goToStar(k) {
    const to = orbitOfStar(await source.placeOf(k, index.matrixIcrsToGalactic)); place = 'free'; flight = null; Object.assign(orbit, to); moved(); showWhole();
    await load(); await lv.loadStar(k); return picking.choose(k);
  }
  if (link.bad !== null) state.notes.push(`the view asked by the link is not one: ${link.bad}`);
  if (link.kind === 'star') { const k = await source.find(link.star).catch((e) => { state.notes.push(`the star of the link could not be looked for: ${e.message}`); return null; }); if (k === null) { state.notes.push(`no star called ${link.star} in the data`); $('cv2Caption').textContent = `No star called “${link.star}” is in the data of this page.`; } else await goToStar(k); }
  state.link = link.kind;
  if (askedFlight) { try { const f = await flightNamed(askedFlight, q.get('target') ?? undefined); const t = q.get('t'); if (t === null) fly(f); else state.filmed = await film(f, Math.min(1, Math.max(0, Number(t) || 0))); } catch (e) { state.notes.push(`the flight of the link: ${e.message}`); $('cv2Caption').textContent = `The flight could not be shown: ${e.message}.`; } }

  // ---- For the runner.
  Object.assign(window.__cosmosV2, {
    /** Sets the tiers on (booleans or pc), loads what the view draws; returns what is drawn. */
    async setTiers(on) {
      const want = Array.isArray(on) && typeof on[0] === 'number' ? TIERS_PC.map((pc) => on.includes(pc)) : on;
      tierOn = forScreen(want, { narrow }); showStrip(); await onTiers(); await load(); record(r.update('lod', budget)); r.render(); await r.finish(); drawOverlay(r);
      return state.drawn;
    },
    /** Waits until the dust passes and the absorption of the summed light are done for this place (for a capture). */
    async settle() { for (let k = 0; k < 600 && (!r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0); k += 1) { r.update('lod', budget); r.render(); await r.finish(); } r.render(); await r.post.settle(); r.render(); await r.finish(); boxesAt = -1e9; drawOverlay(r); picking.drawRings(); return r.post.state; },
    /** Frame times with the camera still and on the probe's slow orbit (engine/session.js orbitView), the loop paused meanwhile. */
    async measure(frames = 90) {
      paused = true;
      try {
        const v0 = view; const still = await frameTimes(r, () => r.update('lod', budget), frames);
        let step = 0; const moving = await frameTimes(r, () => { step += 1; r.setCamera(orbitView(v0, step)); r.update('lod', budget); r.post.step(performance.now()); r.post.meter(); }, frames);
        r.setCamera(v0); r.update('lod', budget); r.render(); await r.finish();
        return { still, moving, drawn: state.drawn, backend: r.backend, dustMode: plan.dustMode };
      } finally { paused = false; dirty = true; }
    },
    view: () => ({ ...view, orbit: { ...orbit } }),
    /** COS-V2-11: puts the camera at a view ({ position, forward, fovDeg }), loads what it draws (the comparison with v1). */
    async setView(v) { userMoved = true; flight = null; view = { position: v.position.slice(), forward: v.forward.slice(), fovDeg: v.fovDeg ?? lens().fovDeg }; currentView = view; r.setCamera(view); picking.setView(view); await load(); record(r.update('lod', budget)); r.render(); await r.finish(); drawOverlay(r); return state.drawn; },
    /** COS-V2-11: the background on or off (the timing without it); returns the stats of the background. */
    setSkyOn(on) { r.setSkyOn(on); dirty = true; return state.background; },
    resized: () => { resized(); return state.size; },
    /** The cubes drawn now: one draw each. */
    starDraws: () => r.info.starDraws,
    // ---- COS-V2-12b
    /** Waits until the camera has arrived, everything is loaded and the number of stars is found. */
    async calm() { for (let k = 0; k < 1200 && (flight || player.active || gliding || showTimer || loading || (!stars.settled && !fixedStars)); k += 1) await new Promise((res) => { setTimeout(res, 50); }); return { stars: stars.state, budget, drawn: state.drawn, dist: orbit.dist, place, wholeOffered: !$('cv2Whole').hidden, backOffered: !$('cv2Back').hidden, flying: Boolean(flight || player.active) }; },
    /** The luminance of the finished image at its percentiles (light.js contrastOf). */
    async contrast() { paused = true; try { r.update('lod', budget); r.render(); return contrastOf(await r.post.screen()); } finally { paused = false; dirty = true; } },
    /** What one step of the number of stars changes on the screen: the mean change of a channel and the largest (of 255), the share of pixels above 8 of 255. */
    async stepChange(from, to) {
      paused = true;
      try {
        const shot = async (n) => { r.update('lod', n); r.render(); return r.post.screen(); }; const a = await shot(from); const b = await shot(to); let sum = 0; let top = 0; let seen = 0;
        for (let i = 0; i < a.length; i += 4) { const d = 255 * Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); sum += d; if (d > top) top = d; if (d > 8) seen += 1; }
        return { from, to, mean: sum / (a.length / 4), max: top, above8: seen / (a.length / 4) };
      } finally { paused = false; dirty = true; }
    },
    /** The frame times (camera still) with one part left out at a time: 'all' | 'stars' | 'sky' | 'present' | 'dust' (the part left out). */
    async measureWithout(part, frames = 60) {
      paused = true; const set = { stars: (v) => r.setStarsOn(v), sky: (v) => r.setSkyOn(v), present: (v) => r.setPresentOn(v), dust: (v) => r.setDustOn(v), all: () => {} }[part];
      try { set(false); return await frameTimes(r, () => r.update('lod', budget), frames); } finally { set(true); r.update('lod', budget); paused = false; dirty = true; }
    },
    /** The stars drawn that went into the summed light although nearer than pc to the Sun (must be 0). */
    summedNearerThan: (pc) => { r.update('lod', budget); return r.summedNearerThan(lv.stars, pc); },
    // ---- COS-V2-12, the checks on the HDR image (before the exposure and the curve) and the look
    setCinematic, setEv: (v) => { const got = r.post.setEv(v); $('cv2Exposure').value = String(got); $('cv2Exposure').dispatchEvent(new Event('input')); return got; },
    light: () => ({ ...state.light, post: r.post.state }),
    /** The flux of the image as loaded and chosen now; parts: 'all' | 'stars' | 'background'. */
    async hdrLight(parts = 'all') { paused = true; try { const sky = r.skyOn; r.setStarsOn(parts !== 'background'); r.setSkyOn(sky && parts !== 'stars'); r.update('lod', budget); const v = await r.hdrLight(); r.setStarsOn(true); r.setSkyOn(sky); return v; } finally { paused = false; dirty = true; } },
    /** The flux the star data give for the stars drawn one by one with their centre in the view (their dust: the Sun's line, so from the Sun). */
    dataFlux() {
      const vp = r.viewProjection(); const s = lv.stars; let flux = 0; let stars = 0;
      for (const part of r.drawnRanges()) for (let k = part.first; k < part.first + part.count; k += 1) {
        if (s.absG[k] > 90) continue; const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; const p = projectPoint(vp, x, y, z, width, height); if (!p || p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue;
        flux += fluxScale(s.absG[k]) / ((x - view.position[0]) ** 2 + (y - view.position[1]) ** 2 + (z - view.position[2]) ** 2); stars += 1;
      }
      return { flux, stars };
    },
    /** The most stars drawn one by one (null: the app's; 'all': every star of the view, no summed light). */
    async setBudget(n) { held = n !== null; budget = n === null ? BUDGET : n === 'all' ? 1e9 : n; await load(); const c = r.update('lod', budget); record(c); return { stars: c.stars, blobs: c.blobs, missing: c.missing }; },
    /** Single stars, drawn alone, over a range of magnitudes: up to `count` stars near the middle of the view. */
    async measureStars(mags) {
      paused = true;
      try {
        const vp = r.viewProjection(); const out = []; const s = lv.stars; const best = mags.map(() => null);
        for (const part of r.drawnRanges()) for (let k = part.first; k < part.first + part.count; k += 1) {
          if (s.absG[k] > 90) continue; const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; const g = s.absG[k] + 5 * Math.log10(Math.hypot(x - view.position[0], y - view.position[1], z - view.position[2])) - 5;
          for (let i = 0; i < mags.length; i += 1) { const d = Math.abs(g - mags[i]); if (d > 0.5 || (best[i] && best[i].d <= d)) continue; const p = projectPoint(vp, x, y, z, width, height); if (p && Math.abs(p.x - width / 2) < width * 0.35 && Math.abs(p.y - height / 2) < height * 0.35) best[i] = { k, d }; }
        }
        for (const b of best) if (b) out.push(await r.measureStar(b.k)); return out;
      } finally { paused = false; dirty = true; }
    },
    pick: (arg) => picking.select(arg),
    // ---- COS-V2-14
    /** The picture of the moment t (0..1) of a flight, as ?flight=&t= (see film). */
    film: async (name, t, target) => film(await flightNamed(name, target), t),
    /** The filmed picture with the other look, nothing else changed. */
    async relook(on) { setCinematic(on); r.render(); await r.finish(); drawOverlay(r); return state.light.mode; },
    /** The light of the stars in the picture with the dust and without it (the same stars, the camera where it is): what the dust lets through, and the colours (red over blue). */
    async throughDust() {
      const was = paused; paused = true; const sky = r.skyOn; r.setSkyOn(false); const n = fixedStars ?? BUDGET; const one = async (on) => { r.setDustOn(on); for (let k = 0; k < 900; k += 1) { r.update('lod', n); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } return r.hdrLight(); };
      const off = await one(false); const on = await one(true); r.setSkyOn(sky); r.update('lod', n); r.render(); paused = was; return { share: on.flux / off.flux, redOverBlue: on.rgb[0] / on.rgb[2], redOverBlueWithout: off.rgb[0] / off.rgb[2], };
    },
    /** Plays a flight and answers when it is over: every frame's time (ms), exposure, stars that came or went at once, stars asked for and not there yet; stopAt: interrupts it at that u. */
    async flight(name, { target, stopAt = null, atOnce = false, gated = false } = {}) {
      const f = await flightNamed(name, target); if (name !== 'opening' && !f.tiers) { const p = name === 'star' ? viewOf(OPENING) : f.pose(0); Object.assign(orbit, name === 'star' ? OPENING : orbitFromPose(p, 1)); moved(); clearTimeout(showTimer); showTimer = 0; await load(); await new Promise((res) => { setTimeout(res, 1500); }); }
      Object.assign(motion, { recording: true, gated, frames: [], parts: null }); const t0 = performance.now(); const how = await fly(f); while (player.active) { if (stopAt !== null && player.active.u >= stopAt) player.stop({ atOnce }); await new Promise((res) => { setTimeout(res, 5); }); } motion.recording = false; motion.gated = false; const end = viewOf(); const last = f.pose(1);
      return { name: f.name, ms: f.ms, how, tookMs: performance.now() - t0, frames: motion.frames, atEnd: end.position.every((v, i) => v === last.position[i]) && end.forward.every((v, i) => v === last.forward[i]), place, orbit: { ...orbit }, sun: r.sunMagnitude };
    },
    flyTo: async (text) => { const k = await source.find(text); await lv.loadStar(k); return flyToStar(k, text); }, search: { type: (text) => search.type(text), choose: (i) => search.choose(i), close: () => search.close() },
    drawnShare: (k) => { const p = r.drawnParts.find((x) => k >= x.first && k < x.first + x.count); return !p ? 0 : k - p.first < p.kFull ? 1 : p.fade; },
    // ---- COS-V2-13
    /** Goes to a star by its name, HIP or Gaia number and opens its panel; answers when the panel is filled. */
    async star(text) { const k = await source.find(text); if (k === null) throw new Error(`no star ${text}`); await goToStar(k); for (let i = 0; i < 400 && !state.panel; i += 1) await new Promise((res) => { setTimeout(res, 50); }); return { k, ...state.panel }; },
    panel: () => (panel.model ? { name: panel.model.name, bands: panel.model.bands.map(({ spectrum, ...b }) => ({ ...b, measured: Boolean(spectrum) })), raw: panel.model.raw, sources: panel.model.sources } : null), closePanel: () => panel.close(), showRaw: (on) => panel.showRaw(on),
    sheet: (i) => { if (i === null) sheet.close(); else sheet.open(i); return sheet.openAt; }, opening: () => ({ steps: state.opening, orbit: { ...orbit }, place, link: state.link, fovDeg: lens().fovDeg }),
    network: () => { const list = performance.getEntriesByType('resource').filter((e) => /\/tmp\/cos-v2-06\//.test(e.name)); return { requests: list.length, bodyBytes: list.reduce((s, e) => s + e.encodedBodySize, 0) }; },
  });
  state.status = 'ready'; resolveReady(state);
}

/** The storage of the session, or null where the browser refuses it. */
function safeStorage() { try { return sessionStorage; } catch (_) { return null; } }
performance.setResourceTimingBufferSize?.(100_000);
start().catch((e) => {
  state.status = 'error'; state.error = String(e?.stack ?? e); console.error(e); say(`ERROR: ${e?.message ?? e}`); status(null);
  const box = document.createElement('div'); box.id = 'cv2Error'; box.textContent = `The sky could not be drawn: ${e?.message ?? e}`; document.body.append(box);
  resolveReady(state);
});
