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
//        ?hdr=half|float (the numbers of the HDR image; half floats unless asked)
// COS-V2-12: the light is physical (engine/light.js): flux added linearly, one exposure and one curve on the finished image.
// For the runner (tools/cosmos-v2/run-app.mjs): window.__cosmosV2 = { state, ready, setTiers(on), measure(frames), view(), pick(arg), setView(v),
// setSkyOn(on) }. COS-V2-11: the background of the sky (engine/background.js), recomputed when the tiers change; the app follows a
// change of the window's size (and a turn of a phone) without loading again.
import { BUDGET, BUDGET_MIN, DATA, NARROW_MAX_PX } from './config.js';
import { DEFAULT_ON, forScreen, stripCaption, tierButtons, toggleTier } from './tier-strip.js';
import { inBand, placeLabels, ringLabel, ringsFor, ringsOnScreen } from './rings.js';
import { FLIGHT_MS, largestOn, outlineOf, wholeDistance, wholeInView } from './whole-sphere.js';
import { OPENING, askedView, cameraOf, ease, fovFor, orbitBetween, orbitOfStar, sameOrbit } from './opening.js';
import { createStarPanel } from './star-panel.js';
import { createStarSource } from './star-source.js';
import { createTierSheet } from './tier-sheet.js';
import { CINEMATIC, NEUTRAL, cinematicLabel, contrastOf, fluxScale } from '../engine/light.js';
import { createStarBudget } from '../engine/star-budget.js';
import { NO_CACHE, coloursOf, dustPlan, frameTimes, getter, openLevels, orbitView } from '../engine/session.js';
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { createBackground } from '../engine/background.js';
import { SHORT, legendTexts } from './legend.js';
import { createPicking } from '../engine/picking.js';
import { TIERS_PC } from '../engine/tiers.js';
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
const EL0 = Math.asin(0.62); const DIST_MAX = 2500;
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
  boxes = [...document.querySelectorAll('#cv2Head > *, #cv2Top > *, #cv2Light, #cv2Look, #cv2Sources, #cv2Legend, #cv2Depth > *, #cv2Sheet')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0).map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
  return boxes;
}
function drawOverlay(r) {
  const ctx = ringCanvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const vp = r.viewProjection(); const rings = ringsOnScreen(vp, width, height, ringsFor(tierOn));
  ctx.strokeStyle = 'rgba(238, 241, 255, 0.16)'; ctx.lineWidth = 1;
  const labels = []; const words = (pc) => ringLabel(pc, today);
  for (const ring of rings) {
    ctx.beginPath(); let pen = false;
    for (const p of ring.points) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
    ctx.stroke();
  }
  // COS-V2-13: the outline of the sphere of the largest tier on: a thin line, an annotation as the rings are
  const edge = largestOn(tierOn, TIERS_PC); const outline = edge === null || !currentView ? [] : outlineOf(currentView.position, edge);
  if (outline.length) { ctx.strokeStyle = 'rgba(238, 241, 255, 0.34)'; ctx.beginPath(); let pen = false; for (const p of outline) { const s = projectPoint(vp, ...p, width, height); if (!s) { pen = false; continue; } if (pen) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); pen = true; } ctx.stroke(); }
  state.outline = outline.length ? edge : null;
  const sun = projectPoint(vp, 0, 0, 0, width, height);
  // COS-V2-12: the labels apart from each other, from the controls and from the band of the Milky Way; a line to the ring when away from it
  ctx.font = '12px Inter, system-ui, sans-serif'; const size = (ring) => { const l = words(ring.pc); return { w: Math.ceil(ctx.measureText(`${l.pc} · ${l.text}`).width * 1.04) + 16, h: 20 }; };
  placed = placeLabels({ rings, size, obstacles: [...obstacles(), ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 60, h: 42 }] : [])], width, height, before: placed, band: currentView && state.background?.flux ? (x, y) => inBand(x, y, currentView, width, height) : undefined });
  for (const p of placed) {
    if (!p) continue; const l = words(p.pc); const el = document.createElement('div'); el.className = 'cv2-ring-label';
    el.style.left = `${p.box.x}px`; el.style.top = `${p.box.y}px`; el.style.width = `${p.box.w}px`;
    const b = document.createElement('b'); b.textContent = l.pc; el.append(b, ` · ${l.text}`); labels.push(el);
    if (p.line) { ctx.strokeStyle = 'rgba(238, 241, 255, 0.5)'; ctx.beginPath(); ctx.moveTo(p.anchor.x, p.anchor.y); ctx.lineTo(Math.min(p.box.x + p.box.w, Math.max(p.box.x, p.anchor.x)), p.box.y > p.anchor.y ? p.box.y : p.box.y + p.box.h); ctx.stroke(); }
  }
  if (sun) {
    ctx.fillStyle = 'rgba(255, 244, 224, 0.12)'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 14, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff4e0'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 5, 0, 2 * Math.PI); ctx.fill();
    const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = 'Sun'; el.style.left = `${Math.round(sun.x + 14)}px`; el.style.top = `${Math.round(sun.y + 8)}px`; labels.push(el);
  }
  const c = state.chosenStar; const chosen = c ? projectPoint(vp, ...c.position, width, height) : null; // the chosen star, marked and named
  if (chosen) { ctx.strokeStyle = 'rgba(238, 241, 255, 0.6)'; ctx.beginPath(); ctx.arc(chosen.x, chosen.y, 16, 0, 2 * Math.PI); ctx.stroke(); const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = c.name; el.style.left = `${Math.round(chosen.x + 20)}px`; el.style.top = `${Math.round(chosen.y - 10)}px`; labels.push(el); }
  $('cv2RingLabels').replaceChildren(...labels);
  state.rings = rings.map((x, i) => ({ pc: x.pc, year: words(x.pc).text, label: placed[i] ? { x: placed[i].box.x, y: placed[i].box.y, w: placed[i].box.w, h: placed[i].box.h } : null }));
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
    onNote: (text) => { state.rangeFallback = text; say(`WARNING: ${text}`); }, dust: q.get('dust') !== '0', dustPath: plan.dustPath, densityView: false, shells: true, light: 'physical', hdr: q.get('hdr') ?? 'auto', timestamps: q.get('times') === '1' });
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
  const { lv, plan } = opened; const { r, index } = lv;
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
  let flight = null; let userMoved = link.kind !== 'opening';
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
      do { again = false; if (flight) await lv.ahead(flight.view, view, budget); const c = await lv.show(view, budget); record(c); dirty = true; } while (again);
      picking.drawRings(); status(null); loading = null; if (newView) { newView = false; stars.reset(); }
    })();
    return loading;
  }
  const scheduleLoad = () => { clearTimeout(showTimer); showTimer = setTimeout(() => { showTimer = 0; load(); }, 180); };
  function moved() { view = viewOf(); currentView = view; r.setCamera(view); picking.setView(view); picking.layer.getContext('2d').clearRect(0, 0, picking.layer.width, picking.layer.height); dirty = true; scheduleLoad(); }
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
  const panel = createStarPanel({ onClose: () => { dirty = true; } }); let choice = 0;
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
  const showWhole = () => { const pc = largestOn(tierOn, TIERS_PC); const at = flight ? flight.to : orbit; const out = pc !== null && at.at.every((v) => v === 0) && wholeInView(at.dist * 1.000001, pc, lens()); $('cv2Whole').hidden = pc === null || out; $('cv2Back').hidden = sameOrbit(at, OPENING); };
  function flyTo(to, where) {
    place = where; if (matchMedia('(prefers-reduced-motion: reduce)').matches) { flight = null; Object.assign(orbit, to); moved(); } else flight = { from: { ...orbit }, to, t0: performance.now(), view: viewOf(to) };
    showWhole(); dirty = true;
  }
  function toWhole() { if (largestOn(tierOn, TIERS_PC) === null) return; flyTo({ ...wholeOrbit(), ...(userMoved ? {} : { el: EL0 }) }, 'whole'); }
  function visitorMoves() { userMoved = true; place = 'free'; flight = null; showWhole(); }
  const press = (id, then) => $(id).addEventListener('click', () => { const other = $(id === 'cv2Whole' ? 'cv2Back' : 'cv2Whole'); then(); if ($(id).hidden && !other.hidden) other.focus(); load(); });
  press('cv2Whole', toWhole); press('cv2Back', () => { userMoved = false; flyTo({ ...OPENING }, 'opening'); });

  // ---- COS-V2-11: a new size of the window (a phone turned too): the renderer, the overlay and the strip follow, nothing is loaded again
  // but what the new view draws. A screen that became narrow switches the 300 pc tier off (it is not offered there).
  let resizeTimer = 0;
  function resized() {
    const w = innerWidth; const h = innerHeight; if (w === width && h === height) return;
    width = w; height = h; const wasNarrow = narrow; narrow = isNarrow();
    r.resize(w, h); sizeRingCanvas(); picking.resize(w, h);
    state.size = { width: w, height: h, dpr, narrow, resizes: (state.size?.resizes ?? 0) + 1 };
    if (narrow !== wasNarrow) {
      const next = forScreen(tierOn, { narrow });
      if (next.some((v, i) => v !== tierOn[i])) { tierOn = next; showStrip(); onTiers(); } else showStrip();
      showLegend(plan.dustMode);
    }
    if (place === 'whole' && !flight) Object.assign(orbit, wholeOrbit()); if (!flight) moved(); // the field of the view follows the shape of the screen
    showWhole(); dirty = true; scheduleLoad();
  }
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });
  screen.orientation?.addEventListener?.('change', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });

  // COS-V2-13: the first image: the light of the whole sky, no star taken out of it, so that the page is not black while the stars load and the
  // exposure is already the one of the finished image; then the first view, complete.
  const shown = (what) => { state.opening.push({ what, ms: performance.now(), exposure: r.post.state.exposure }); };
  r.setCamera(view);
  if (bg) { applyBackground(TIERS_PC.map(() => false)); r.setStarsOn(false); await r.compile(); r.render(); await r.post.settle(); r.render(); await r.finish(); drawOverlay(r); shown('the light of the sky'); r.setStarsOn(true); }
  showWhole(); const c0 = await lv.show(view, budget); record(c0); applyBackground(); await r.compile(); r.render(); await r.post.settle(); r.render(); await r.finish(); drawOverlay(r); picking.drawRings();
  state.firstFrameMs = performance.now(); shown('complete'); status(null);
  say(`first complete frame at ${state.firstFrameMs.toFixed(0)} ms: ${state.drawn.stars.toLocaleString('en-US')} stars, ${state.drawn.blobs} light blobs, missing ${state.drawn.missing}`);

  function tick(now) {
    requestAnimationFrame(tick);
    if (paused || timing) return;
    if (flight) { const t = (now - flight.t0) / FLIGHT_MS; Object.assign(orbit, orbitBetween(flight.from, flight.to, ease(t))); if (t >= 1) flight = null; moved(); showWhole(); }
    const settling = !r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0;
    const adapting = r.post.step(now);
    // COS-V2-12b: a frame with nothing under way is timed (star-budget.js); a still view is drawn on only until its number of stars is found
    const quiet = !(dirty || settling || loading || flight || showTimer); const time = quiet && !fixedStars && !held && !stars.settled;
    if (!(dirty || settling || loading || adapting || time)) return;
    const t0 = performance.now(); const c = r.update('lod', budget); r.render(); if (dirty || settling || loading) r.post.meter(); drawOverlay(r); dirty = false;
    if (!loading) record(c);
    if (time) { timing = true; r.frameDone().then(() => { const next = stars.sample(performance.now() - t0, !c.overBudget); if (next !== null) { const more = next > budget; budget = next; dirty = true; if (more) load(true); } state.stars = stars.state; }).finally(() => { timing = false; }); }
  }
  requestAnimationFrame(tick);

  // ---- Moving: drag turns the view around the Sun, the wheel brings it nearer or farther; a click (no drag) chooses a star.
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return; drag.moved = true; visitorMoves();
    orbit.az = drag.az - dx * 0.005; orbit.el = Math.max(-1.5, Math.min(1.5, drag.el + dy * 0.005)); moved();
  });
  canvas.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (d && !d.moved) picking.pickAt(e.clientX, e.clientY); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); orbit.dist = Math.max(2, Math.min(DIST_MAX, orbit.dist * Math.exp(e.deltaY * 0.001))); visitorMoves(); moved(); }, { passive: false });

  // ---- COS-V2-13: a link to a star (?star=) or to a view (?view=).
  /** Turns the camera to star k, loads it and chooses it (its panel opens). */
  async function goToStar(k, { fly = false } = {}) {
    const to = orbitOfStar(await source.placeOf(k, index.matrixIcrsToGalactic)); userMoved = true; if (fly) flyTo(to, 'free'); else { place = 'free'; flight = null; Object.assign(orbit, to); moved(); showWhole(); }
    await load(); await lv.loadStar(k); return picking.choose(k);
  }
  if (link.bad !== null) state.notes.push(`the view asked by the link is not one: ${link.bad}`);
  if (link.kind === 'star') { const k = await source.find(link.star).catch((e) => { state.notes.push(`the star of the link could not be looked for: ${e.message}`); return null; }); if (k === null) { state.notes.push(`no star called ${link.star} in the data`); $('cv2Caption').textContent = `No star called “${link.star}” is in the data of this page.`; } else await goToStar(k); }
  state.link = link.kind;

  // ---- For the runner.
  Object.assign(window.__cosmosV2, {
    /** Sets the tiers on (booleans or pc), loads what the view draws; returns what is drawn. */
    async setTiers(on) {
      const want = Array.isArray(on) && typeof on[0] === 'number' ? TIERS_PC.map((pc) => on.includes(pc)) : on;
      tierOn = forScreen(want, { narrow }); showStrip(); await onTiers(); await load(); r.update('lod', budget); r.render(); await r.finish(); drawOverlay(r);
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
    async setView(v) { userMoved = true; flight = null; view = { position: v.position.slice(), forward: v.forward.slice(), fovDeg: v.fovDeg ?? FOV_DEG }; currentView = view; r.setCamera(view); picking.setView(view); await load(); r.update('lod', budget); r.render(); await r.finish(); drawOverlay(r); return state.drawn; },
    /** COS-V2-11: the background on or off (the timing without it); returns the stats of the background. */
    setSkyOn(on) { r.setSkyOn(on); dirty = true; return state.background; },
    resized: () => { resized(); return state.size; },
    /** The cubes drawn now: one draw each. */
    starDraws: () => r.info.starDraws,
    // ---- COS-V2-12b
    /** Waits until the camera has arrived, everything is loaded and the number of stars is found. */
    async calm() { for (let k = 0; k < 1200 && (flight || showTimer || loading || (!stars.settled && !fixedStars)); k += 1) await new Promise((res) => { setTimeout(res, 50); }); return { stars: stars.state, budget, drawn: state.drawn, dist: orbit.dist, place, wholeOffered: !$('cv2Whole').hidden, backOffered: !$('cv2Back').hidden, flying: Boolean(flight) }; },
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
    // ---- COS-V2-13
    /** Goes to a star by its name, HIP or Gaia number and opens its panel; answers when the panel is filled. */
    async star(text) { const k = await source.find(text); if (k === null) throw new Error(`no star ${text}`); await goToStar(k); for (let i = 0; i < 400 && !state.panel; i += 1) await new Promise((res) => { setTimeout(res, 50); }); return { k, ...state.panel }; },
    panel: () => (panel.model ? { name: panel.model.name, bands: panel.model.bands.map(({ spectrum, ...b }) => ({ ...b, measured: Boolean(spectrum) })), raw: panel.model.raw, sources: panel.model.sources } : null), closePanel: () => panel.close(), showRaw: (on) => panel.showRaw(on),
    sheet: (i) => { if (i === null) sheet.close(); else sheet.open(i); return sheet.openAt; }, opening: () => ({ steps: state.opening, orbit: { ...orbit }, place, link: state.link, fovDeg: lens().fovDeg }),
    network: () => { const list = performance.getEntriesByType('resource').filter((e) => /\/tmp\/cos-v2-06\//.test(e.name)); return { requests: list.length, bodyBytes: list.reduce((s, e) => s + e.encodedBodySize, 0) }; },
  });
  state.status = 'ready'; resolveReady(state);
}

performance.setResourceTimingBufferSize?.(100_000);
start().catch((e) => {
  state.status = 'error'; state.error = String(e?.stack ?? e); console.error(e); say(`ERROR: ${e?.message ?? e}`); status(null);
  const box = document.createElement('div'); box.id = 'cv2Error'; box.textContent = `The sky could not be drawn: ${e?.message ?? e}`; document.body.append(box);
  resolveReady(state);
});
