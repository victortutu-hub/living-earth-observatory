// COS-V2-10: Living Cosmos v2, the app skeleton (living-cosmos-v2.html; local only, not linked, not deployed). The layout of the approved
// mockup docs/design/cosmos-v2/Main.dc.html, with the real data and the decisions taken after it (README.md there): the sky of the
// probe (the stars soft after the certainty of their distance, the rings of a missing measurement, the dust of the camera line, on by
// default), the distance rings labelled with the year the light left (from today's date), the depth strip (100 / 200 / 300 pc, each on
// or off; only 100 pc at the start; 300 pc only on a wide screen), the legend, and the probe's panel of a chosen star.
// The engine is src/cosmos-v2/engine/ (shared with the lab probe); the places of the data are in config.js.
//
// Query: ?debug=1 (the technical lines on the screen)  ?backend=webgl2 (force the fallback)  ?dust=0 | ?dustpath=sun (as the legend says)
//        ?tiers=100,200,300 (the tiers on at the start)
// For the runner (tools/cosmos-v2/run-app.mjs): window.__cosmosV2 = { state, ready, setTiers(on), measure(frames), view(), pick(arg), setView(v),
// setSkyOn(on) }. COS-V2-11: the background of the sky (engine/background.js), recomputed when the tiers change; the app follows a
// change of the window's size (and a turn of a phone) without loading again.
import { BUDGET, DATA, NARROW_MAX_PX } from './config.js';
import { DEFAULT_ON, forScreen, stripCaption, tierButtons, toggleTier } from './tier-strip.js';
import { ringLabel, ringsFor, ringsOnScreen } from './rings.js';
import { NO_CACHE, coloursOf, dustPlan, frameTimes, getter, openLevels, orbitView } from '../engine/session.js';
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { createBackground } from '../engine/background.js';
import { legendTexts } from './legend.js';
import { createPicking } from '../engine/picking.js';
import { TIERS_PC } from '../engine/tiers.js';
import { projectPoint } from '../engine/select.js';

const q = new URLSearchParams(location.search);
const debug = q.get('debug') === '1';
const $ = (id) => document.getElementById(id);
const lines = [];
const state = { status: 'loading', backend: null, dustMode: null, tiers: null, drawn: null, firstFrameMs: null, error: null, notes: [] };
let resolveReady; const ready = new Promise((r) => { resolveReady = r; });
window.__cosmosV2 = { state, ready };
function say(text) {
  lines.push(text); if (!debug) return;
  let pre = $('cv2Debug'); if (!pre) { pre = document.createElement('pre'); pre.id = 'cv2Debug'; document.body.append(pre); }
  pre.textContent = lines.join('\n');
}
function status(text) { $('cv2Status').textContent = text ?? ''; $('cv2Status').hidden = !text; }

// ---- The camera: an orbit around the Sun. The start of the mockup: from above the galactic plane (the rings are ellipses 0.62 as
// high as wide, so 38 degrees up), on the side away from the galactic centre, the 100 pc ring filling 95 % of the width (or of the
// height, on a tall screen). A field of 30 degrees: the mockup is drawn nearly without perspective.
const FOV_DEG = 30; const EL0 = Math.asin(0.62); const AZ0 = Math.PI;
let width = innerWidth; let height = innerHeight; let narrow = width <= NARROW_MAX_PX;
const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
const orbit = { az: AZ0, el: EL0, dist: fitDistance(100, 0.95) };
/** The distance from the Sun at which the ring of radius pc fills `share` of the screen (its widest point, in perspective). */
function fitDistance(pc, share) {
  const tanV = Math.tan((FOV_DEG * Math.PI) / 360); const tanH = tanV * (width / height);
  const extent = (dist) => {
    const v = viewOf({ az: AZ0, el: EL0, dist }); const f = v.forward; let r = [f[1], -f[0], 0]; const n = Math.hypot(...r); r = r.map((x) => x / n);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; let m = 0;
    for (let s = 0; s < 360; s += 1) {
      const a = (s * Math.PI) / 180; const d = [pc * Math.cos(a) - v.position[0], pc * Math.sin(a) - v.position[1], -v.position[2]];
      const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; if (z <= 0) return Infinity;
      m = Math.max(m, Math.abs(d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / (z * tanH), Math.abs(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (z * tanV));
    }
    return m;
  };
  let lo = pc * 1.01; let hi = 5000;
  for (let k = 0; k < 60; k += 1) { const mid = (lo + hi) / 2; if (extent(mid) > share) lo = mid; else hi = mid; }
  return hi;
}
function viewOf(o = orbit) {
  const p = [o.dist * Math.cos(o.el) * Math.cos(o.az), o.dist * Math.cos(o.el) * Math.sin(o.az), o.dist * Math.sin(o.el)];
  const n = Math.hypot(...p); return { position: p, forward: p.map((v) => -v / n), fovDeg: FOV_DEG };
}

// ---- The tiers on.
const asked = (q.get('tiers') ?? '').split(',').map(Number).filter((v) => TIERS_PC.includes(v));
let tierOn = forScreen(asked.length ? TIERS_PC.map((pc) => asked.includes(pc)) : DEFAULT_ON.slice(), { narrow });

// ---- The overlay: the distance rings and the Sun (annotations, never light), and their labels.
const ringCanvas = $('cv2Rings'); const ratio = devicePixelRatio || 1;
function sizeRingCanvas() { ringCanvas.width = Math.round(width * ratio); ringCanvas.height = Math.round(height * ratio); ringCanvas.style.width = `${width}px`; ringCanvas.style.height = `${height}px`; }
sizeRingCanvas();
const today = new Date();
function drawOverlay(r) {
  const ctx = ringCanvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const vp = r.viewProjection(); const rings = ringsOnScreen(vp, width, height, ringsFor(tierOn));
  ctx.strokeStyle = 'rgba(238, 241, 255, 0.16)'; ctx.lineWidth = 1;
  const labels = [];
  for (const ring of rings) {
    ctx.beginPath(); let pen = false;
    for (const p of ring.points) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
    ctx.stroke();
    if (ring.label) {
      const l = ringLabel(ring.pc, today); const el = document.createElement('div'); el.className = 'cv2-ring-label';
      el.style.left = `${Math.round(ring.label.x + 6)}px`; el.style.top = `${Math.round(ring.label.y - 18)}px`;
      const b = document.createElement('b'); b.textContent = l.pc; el.append(b, ` · ${l.text}`); labels.push(el);
    }
  }
  const sun = projectPoint(vp, 0, 0, 0, width, height);
  if (sun) {
    ctx.fillStyle = 'rgba(255, 244, 224, 0.12)'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 14, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#fff4e0'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 5, 0, 2 * Math.PI); ctx.fill();
    const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = 'Sun'; el.style.left = `${Math.round(sun.x + 14)}px`; el.style.top = `${Math.round(sun.y + 8)}px`; labels.push(el);
  }
  $('cv2RingLabels').replaceChildren(...labels);
  state.rings = rings.map((x) => ({ pc: x.pc, year: ringLabel(x.pc, today).text, label: x.label }));
}

// ---- The legend (the words of the probe) and the strip.
let legendBackground = null; let legendStats = null;
function showLegend(dustMode) {
  const texts = legendTexts({ dustMode, debug, background: legendBackground, stats: legendStats });
  const svg = (body) => `<svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true">${body}</svg>`;
  const icons = {
    sharp: svg('<circle cx="14" cy="8" r="3" fill="#eef1ff"/>'),
    soft: svg('<defs><radialGradient id="cv2Soft"><stop offset="0" stop-color="#eef1ff" stop-opacity="0.75"/><stop offset="1" stop-color="#eef1ff" stop-opacity="0"/></radialGradient></defs><circle cx="14" cy="8" r="7.5" fill="url(#cv2Soft)"/>'),
    ring: svg('<circle cx="14" cy="8" r="5.5" fill="none" stroke="#eef1ff" stroke-width="1.2"/>'),
  };
  const rows = texts.rows.map((x) => [icons[x.kind], x.text]);
  const box = $('cv2LegendRows'); box.replaceChildren();
  for (const [icon, text] of rows) { const row = document.createElement('div'); row.className = 'cv2-legend-row'; row.innerHTML = icon; const t = document.createElement('span'); t.textContent = text; row.append(t); box.append(row); }
  for (const text of texts.notes) { const n = document.createElement('div'); n.className = 'cv2-legend-note'; n.textContent = text; box.append(n); }
  if (narrow) $('cv2Legend').open = false;
  state.legend = { rows: texts.rows.map((x) => x.text), notes: texts.notes.slice() };
}
let onTiers = null;
function showStrip(message = null) {
  const host = $('cv2Tiers'); host.replaceChildren();
  tierButtons(tierOn, { narrow }).forEach((b, i) => {
    const el = document.createElement('button'); el.className = 'cv2-tier'; el.type = 'button';
    el.setAttribute('aria-pressed', String(b.on)); el.dataset.tier = String(b.pc);
    el.append(b.label); if (b.note) { const s = document.createElement('small'); s.textContent = b.note; el.append(s); }
    if (!b.available) { el.setAttribute('aria-disabled', 'true'); el.title = b.reason; }
    el.addEventListener('click', () => {
      const t = toggleTier(tierOn, i, { narrow });
      if (t.refused) { showStrip(t.refused); return; }
      tierOn = t.on; showStrip(); onTiers?.();
    });
    host.append(el);
  });
  $('cv2Caption').textContent = message ?? stripCaption(tierOn);
}
function showSources(index) {
  const box = $('cv2Sources'); box.replaceChildren();
  const h = document.createElement('div'); h.className = 'cv2-caps'; h.textContent = 'Sources';
  const ul = document.createElement('ul');
  for (const s of [...(index.sources?.values ?? []), 'Edenhofer et al. 2024, 3D dust map (the dust of the camera line)', 'Gaia DR4: the light of all its stars, summed by the ESA Gaia Archive (the glow of the background)', 'Hipparcos (van Leeuwen 2007): the bright stars Gaia lacks, in the background']) { const li = document.createElement('li'); li.textContent = s; ul.append(li); }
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
    onNote: (text) => { state.rangeFallback = text; say(`WARNING: ${text}`); }, dust: q.get('dust') !== '0', dustPath: plan.dustPath, densityView: false, shells: true });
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

    bg = createBackground(meta, faint, bright, { matrix: index.matrixIcrsToGalactic, ...coloursOf(cosmosMeta) });
    legendBackground = meta;
  } catch (e) { const note = `the background could not be loaded: ${e.message}`; state.notes.push(note); say(`WARNING: ${note}`); state.background = { error: e.message }; }
  function applyBackground() {
    if (!bg) return;
    const t0 = performance.now(); const stats = bg.recompute(tierOn);
    r.setSkyMap(bg.texture.data, bg.texture.w, bg.texture.h, bg.texture.cellSr); r.setSkyStars(bg.stars);
    state.background = { ...stats, recomputeMs: performance.now() - t0 }; legendStats = stats; if (debug) showLegend(plan.dustMode);
  }
  applyBackground();
  say(`Living Cosmos v2 (COS-V2-11) · ${r.backend} · ${width}x${height} CSS px, DPR ${dpr} · budget ${BUDGET.toLocaleString('en-US')} · data: ${DATA.provenance}`);
  showLegend(plan.dustMode); showSources(index);
  r.setShells(tierOn); showStrip();

  let view = viewOf(); let dirty = true; let paused = false; let loading = null; let again = false; let showTimer = 0;
  const picking = createPicking({ r, stars: lv.stars, canvas, width, height, view, nonGaia: index.nonGaia, sourceIdOf: lv.sourceIdOf, state, show: lv.show, certainty: true,
    incomplete: index.nonGaiaChain?.incomplete ?? [], listen: false, layerId: 'cv2Annotations', boxId: 'cv2Selection',
    boxStyle: narrow
      ? { position: 'fixed', left: '20px', right: '20px', top: '76px', padding: '10px 14px', font: '13px/1.45 system-ui, sans-serif', color: '#eef1ff', background: 'rgba(11, 13, 26, 0.94)', border: '1px solid rgba(238, 241, 255, 0.14)', borderRadius: '12px', zIndex: 11, pointerEvents: 'none' }
      : { position: 'fixed', right: '40px', bottom: '34px', maxWidth: '460px', padding: '10px 14px', font: '13px/1.45 system-ui, sans-serif', color: '#eef1ff', background: 'rgba(11, 13, 26, 0.94)', border: '1px solid rgba(238, 241, 255, 0.14)', borderRadius: '12px', zIndex: 11, pointerEvents: 'none' } });
  const record = (c) => {
    state.drawn = { tiers: TIERS_PC.filter((_, i) => tierOn[i]), stars: Math.round(c.stars), instances: c.instances, blobs: c.blobs, missing: c.missing, lightMissing: c.lightMissing,
      overBudget: c.overBudget ?? false, cutBlocks: r.cutBlocks.length, nearHidden: r.nearHidden, requests: c.requests ?? null };
  };
  async function load() {
    if (loading) { again = true; return loading; }
    status('Loading the stars…');
    loading = (async () => {
      do { again = false; const c = await lv.show(view); record(c); dirty = true; } while (again);
      picking.drawRings(); status(null); loading = null;
    })();
    return loading;
  }
  const scheduleLoad = () => { clearTimeout(showTimer); showTimer = setTimeout(load, 180); };
  function moved() { view = viewOf(); r.setCamera(view); picking.setView(view); picking.layer.getContext('2d').clearRect(0, 0, picking.layer.width, picking.layer.height); dirty = true; scheduleLoad(); }
  onTiers = async () => { r.setShells(tierOn); applyBackground(); state.tiers = TIERS_PC.filter((_, i) => tierOn[i]); dirty = true; await load(); };

  // ---- COS-V2-11: a new size of the window (a phone turned too): the renderer, the overlay and the strip follow, nothing is loaded again
  // but what the new view draws. A screen that became narrow switches the 300 pc tier off (it is not offered there).
  let resizeTimer = 0;
  function resized() {
    const w = innerWidth; const h = innerHeight; if (w === width && h === height) return;
    width = w; height = h; const wasNarrow = narrow; narrow = w <= NARROW_MAX_PX;
    r.resize(w, h); sizeRingCanvas(); picking.resize(w, h);
    state.size = { width: w, height: h, dpr, narrow, resizes: (state.size?.resizes ?? 0) + 1 };
    if (narrow !== wasNarrow) {
      const next = forScreen(tierOn, { narrow });
      if (next.some((v, i) => v !== tierOn[i])) { tierOn = next; showStrip(); onTiers(); } else showStrip();
      showLegend(plan.dustMode);
    }
    dirty = true; scheduleLoad();
  }
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });
  screen.orientation?.addEventListener?.('change', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });

  // the first view, complete
  r.setCamera(view); const c0 = await lv.show(view); record(c0); await r.compile(); r.render(); await r.finish(); drawOverlay(r); picking.drawRings();
  state.firstFrameMs = performance.now(); status(null);
  say(`first complete frame at ${state.firstFrameMs.toFixed(0)} ms: ${state.drawn.stars.toLocaleString('en-US')} stars, ${state.drawn.blobs} light blobs, missing ${state.drawn.missing}`);

  function tick() {
    requestAnimationFrame(tick);
    if (paused) return;
    const settling = !r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0;
    if (!(dirty || settling || loading)) return;
    const c = r.update('lod', BUDGET); r.render(); drawOverlay(r); dirty = false;
    if (!loading) record(c);
  }
  requestAnimationFrame(tick);

  // ---- Moving: drag turns the view around the Sun, the wheel brings it nearer or farther; a click (no drag) chooses a star.
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return; drag.moved = true;
    orbit.az = drag.az - dx * 0.005; orbit.el = Math.max(-1.5, Math.min(1.5, drag.el + dy * 0.005)); moved();
  });
  canvas.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (d && !d.moved) picking.pickAt(e.clientX, e.clientY); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); orbit.dist = Math.max(2, Math.min(900, orbit.dist * Math.exp(e.deltaY * 0.001))); moved(); }, { passive: false });

  // ---- For the runner.
  Object.assign(window.__cosmosV2, {
    /** Sets the tiers on (booleans or pc), loads what the view draws; returns what is drawn. */
    async setTiers(on) {
      const want = Array.isArray(on) && typeof on[0] === 'number' ? TIERS_PC.map((pc) => on.includes(pc)) : on;
      tierOn = forScreen(want, { narrow }); showStrip(); await onTiers(); await load(); r.update('lod', BUDGET); r.render(); await r.finish(); drawOverlay(r);
      return state.drawn;
    },
    /** Waits until the dust passes and the absorption of the summed light are done for this place (for a capture). */
    async settle() { for (let k = 0; k < 600 && (!r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0); k += 1) { r.update('lod', BUDGET); r.render(); await r.finish(); } drawOverlay(r); picking.drawRings(); },
    /** Frame times with the camera still and on the probe's slow orbit (engine/session.js orbitView), the loop paused meanwhile. */
    async measure(frames = 90) {
      paused = true;
      try {
        const v0 = view; const still = await frameTimes(r, () => r.update('lod', BUDGET), frames);
        let step = 0; const moving = await frameTimes(r, () => { step += 1; r.setCamera(orbitView(v0, step)); r.update('lod', BUDGET); }, frames);
        r.setCamera(v0); r.update('lod', BUDGET); r.render(); await r.finish();
        return { still, moving, drawn: state.drawn, backend: r.backend, dustMode: plan.dustMode };
      } finally { paused = false; dirty = true; }
    },
    view: () => ({ ...view, orbit: { ...orbit } }),
    /** COS-V2-11: puts the camera at a view ({ position, forward, fovDeg }), loads what it draws (the comparison with v1). */
    async setView(v) { view = { position: v.position.slice(), forward: v.forward.slice(), fovDeg: v.fovDeg ?? FOV_DEG }; r.setCamera(view); picking.setView(view); await load(); r.update('lod', BUDGET); r.render(); await r.finish(); drawOverlay(r); return state.drawn; },
    /** COS-V2-11: the background on or off (the timing without it); returns the stats of the background. */
    setSkyOn(on) { r.setSkyOn(on); dirty = true; return state.background; },
    resized: () => { resized(); return state.size; },
    pick: (arg) => picking.select(arg),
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
