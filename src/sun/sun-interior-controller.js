// INS-02: "Inside the Sun", the controller: entering (the explosion), the exploded view, leaving (back onto the disc),
// Skip, Esc, the session (full explosion once per session, then the short one) and the watchdog.
// Imported dynamically by sun-app.js at the click on "Inside the Sun" (INS-07: on by default); it loads the scene
// (three.js) and the interior data then, never when the page loads.
//
// The page underneath is never redrawn or changed by the interior: the scene is an overlay, transparent at t = 0, so
// the way back ends exactly on the view the page had (same scale, centre and P, 0 px), and the panel (instrument, C2,
// regions) is left as it was.
//
// Reused from the flight (src/gateway/sun-flight-path.js, imported as exported, not changed): the watchdog's verdict
// and limits (FLIGHT_WATCHDOG: first frame 1.5 s, stall 2 s, a hidden tab is not a failure) and the compact HUD width.
// INS-04: that module carries three.js, so it is imported with the scene (loadFlight), never on the 2D path; the 2D
// diagram uses INTERIOR_COMPACT_MAX_WIDTH, equal to the flight's HUD_COMPACT_MAX_WIDTH (a test holds them equal).
//
// INS-03: the observed shells wear the page's own images (sun-interior-observed.js: the same Helioviewer client, its
// cache first, then the proxy). They load after the scene is open and never hold it: a picture that does not come
// leaves its shell plain, "not loaded". Each observed label says how its image is laid on, the instrument, the
// observation time and its age; the HUD says the observations are not simultaneous.
//
// INS-02b: a colour legend under the HUD (drawn with the scene's legendColours, the same function as the shells) and
// the r0 / r1 marks (R☉) on the solid faces of the cut.
//
// INS-04: a detail panel on a click on a shell (sun-interior-panel.js, facts from sun-interior-facts.js: every sentence
// computed, with its computation and source); Esc closes the panel first, then the scene. "Exploded" / "To scale" in the
// bar (the scene's setScaleMix, animated over INTERIOR_SCALE_MS; the labels then in columns with leader lines, names
// only on a phone). The far side of 5-8 carries its "far side · not observed" note. The scene time comes from sun-app.js
// (sceneTime(), its getSceneTime); the page is read only without it. Without WebGL, or with prefers-reduced-motion, a
// static 2D diagram opens instead (sun-interior-diagram.js): three.js is never loaded then.
//
// INS-05: "Temperature" / "Rotation" in the bar: Rotation colours the cut faces by Ω on its own scale (legend in nHz,
// "not resolved" grey, sun-interior-rotation.js) and turns a few meridians at the measured rate of their latitude, the
// speed-up declared in the HUD; the panel adds Ω at the equator and at 60° and the periods. Colours only: the geometry,
// the layout and the way back are those of the temperature view.
//
// INS-06: textures driven by the JSON on shells 1-4 (the registry, sun-interior-textures.js; the panel shows the sentence
// of each) and a directed first entry (sun-interior-direction.js). Phones, touch screens and modest devices (wantsBloom
// false): the cells are still, no depth of field, no bloom. Reduced motion: the 2D diagram, unchanged.
//
// Requests: src/sun/data/sun-interior.json through the shared request runtime (no persistent cache: a versioned static
// asset of this repository); three.js and the scene module by dynamic import (module assets).
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { NON_PERSISTENT_CACHE } from '../core/sky/sky-assets.js';
import { createSunInteriorModel } from './sun-interior-model.js?v=ins07';
import { createHelioviewerClient, sunProxyBase } from './helioviewer-client.js';
import { createObservedLoader, observedLine, pageScene, shellInstrument } from './sun-interior-observed.js?v=ins07';
import { FAR_SIDE_NOTE, OBSERVED_MODE_LABEL } from './sun-interior-projection.js?v=ins07';
import { createInteriorFacts, pickShell } from './sun-interior-facts.js?v=ins07';
import { createInteriorPanel } from './sun-interior-panel.js?v=ins07';
import { createTextureRegistry } from './sun-interior-textures.js?v=ins07';
import {
  NOT_RESOLVED_HEX, NOT_RESOLVED_TEXT, hmiTag, meridianPlan, meridianSpeedup, rotationLegendColours, rotationLegendText, rotationPosition, rotationScale,
} from './sun-interior-rotation.js?v=ins07';

/** ms: the explosion the first time in the session, then the short one; the way back (Skip ends it at once). */
export const INTERIOR_TIMING = Object.freeze({ fullMs: 4000, shortMs: 1500, exitMs: 2000 });
export const INTERIOR_SESSION_KEY = 'lumi:sun-interior:full-seen';
export const INTERIOR_LOAD_TIMEOUT_MS = 15_000;
export const INTERIOR_HUD_TEXT = 'spacing not to scale · colours: temperature scale (stylisation)';
export const INTERIOR_OBSERVED_NOTE = 'observations not simultaneous';
/** INS-04: the HUD's first row in the to-scale view, and the time the change of view takes. */
export const INTERIOR_HUD_TO_SCALE = 'to scale · radii from Model S and instrument headers · colours: temperature scale (stylisation)';
export const INTERIOR_SCALE_MS = 1000;
/** On a phone, one line: the colour scale is named by the legend under it. */
export const INTERIOR_HUD_TO_SCALE_SHORT = 'to scale · radii from Model S and instrument headers';
/** INS-04: the phone width of the 2D diagram (= HUD_COMPACT_MAX_WIDTH of sun-flight-path.js, which loads three.js). */
export const INTERIOR_COMPACT_MAX_WIDTH = 560;
/** INS-04: the HUD of the 2D diagram. */
export const INTERIOR_DIAGRAM_HUD = '2D diagram · to scale · colours: temperature scale (stylisation)';
export const INTERIOR_DIAGRAM_NOTE = 'no images in the 2D view';

/** INS-04: the static 2D diagram instead of the 3D scene: no WebGL, or the user asks for reduced motion. */
export function wantsDiagram({ webgl = true, win = globalThis.window } = {}) {
  if (!webgl) return 'no WebGL';
  try { if (win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return 'reduced motion'; } catch (_) { /* no media queries */ }
  return null;
}

/** The page's images for the observed shells: its Helioviewer client kind, through the proxy only, its cache first. */
export function defaultObserve({ doc, win, compact, signal, sceneTime = null }) {
  const client = createHelioviewerClient({ base: sunProxyBase(win.location) });
  const scene = (sceneTime && sceneTime()) || pageScene(doc); // INS-04: the page's own time (getSceneTime) when given
  const loader = createObservedLoader({ client, scene, compact, signal, makeCanvas: (n) => Object.assign(doc.createElement('canvas'), { width: n, height: n }) });
  return { scene, loader, done: () => client.storeInBackground(), dispose: () => client.dispose() };
}

export const INTERIOR_DATA_URL = new URL('./data/sun-interior.json?v=ins07', import.meta.url).href;

/**
 * Which explosion plays: 'full' the first time in the session (and marks it), 'short' after. ?interiorMode=full|short
 * forces one (development evidence). A storage that refuses: 'full', unmarked.
 */
export function interiorSessionMode(storage = globalThis.sessionStorage, search = '') {
  const forced = new URLSearchParams(search).get('interiorMode');
  if (forced === 'full' || forced === 'short') return forced;
  let seen = null;
  try { seen = storage?.getItem(INTERIOR_SESSION_KEY) ?? null; } catch (_) { return 'full'; }
  if (seen) return 'short';
  try { storage?.setItem(INTERIOR_SESSION_KEY, '1'); } catch (_) { /* private mode: the full one, unmarked */ }
  return 'full';
}

/** Development evidence: ?interiorHold=0.5 stops the explosion at that progress (Back, Skip and Esc still work). */
export function interiorHold(search = '') {
  const raw = new URLSearchParams(search).get('interiorHold');
  if (raw === null || raw === '') return null;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v < 1 ? v : null;
}

/**
 * The timeline, pure: phases 'enter' (the explosion, t 0 -> 1), 'open' (t = 1), 'exit' (t back to 0 over exitMs x t),
 * 'closed' (t = 0: the page's view, untouched). Every way out (Back, Esc, Skip) ends on the same 'closed' at t = 0.
 */
export function createInteriorTimeline({ mode = 'full', startedAt = 0, hold = null, timing = INTERIOR_TIMING } = {}) {
  const enterMs = mode === 'short' ? timing.shortMs : timing.fullMs;
  let phase = 'enter';
  let since = startedAt;
  let from = 0;
  let t = 0;
  const state = () => ({ phase, t, enterMs, mode });
  return {
    tick(now) {
      if (phase === 'enter') {
        t = Math.min(1, Math.max(0, (now - since) / enterMs));
        if (hold !== null) t = Math.min(t, hold);
        if (t >= 1) { t = 1; phase = 'open'; }
      } else if (phase === 'exit') {
        const span = timing.exitMs * from;
        t = span > 0 ? from * (1 - Math.min(1, Math.max(0, (now - since) / span))) : 0;
        if (t <= 0) { t = 0; phase = 'closed'; }
      }
      return state();
    },
    /** Skip: the explosion to its end; the way back to its end (the disc). */
    skip() {
      if (phase === 'enter') { t = 1; phase = 'open'; } else if (phase === 'exit') { t = 0; phase = 'closed'; }
      return state();
    },
    /** Back to the disc: the reverse animation from where it is. */
    back(now) {
      if (phase === 'enter' || phase === 'open') { from = t; since = now; phase = t > 0 ? 'exit' : 'closed'; }
      return state();
    },
    /** Esc: back; pressed again during the way back, straight to the disc. */
    escape(now) { return phase === 'exit' ? this.skip() : this.back(now); },
    /** The exit share left (1 at the start of the way back, 0 on the disc): the user's rotation and zoom relax with it. */
    exitShare() { return phase === 'exit' && from > 0 ? t / from : phase === 'closed' ? 0 : 1; },
    get state() { return state(); },
  };
}

/** No bloom on a phone-sized or touch screen, or a modest device (memory or cores reported at 4 or fewer). */
export function wantsBloom(win = globalThis.window) {
  try {
    if (win.matchMedia?.('(pointer: coarse)').matches) return false;
    if ((win.innerWidth || 0) <= 760) return false;
    const nav = win.navigator || {};
    if (nav.deviceMemory && nav.deviceMemory <= 4) return false;
    if (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) return false;
    return true;
  } catch (_) { return false; }
}

let runtime = null;
/** The interior data through the shared request runtime (no persistent cache). */
export async function loadInteriorData({ signal = null } = {}) {
  runtime = runtime || createRequestRuntime({ cache: NON_PERSISTENT_CACHE });
  const result = await runtime.fetchResource({ key: 'sun-interior-data', url: INTERIOR_DATA_URL, responseType: 'json', ttl: 0, staleTtl: 0, timeout: 15_000, retries: 1, signal });
  return result.data;
}

const BOX = 'background:rgba(3,6,13,0.86);color:#e3eef6;border-radius:4px;';
const FONT = '500 11px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const TAG = {
  COMPUTED: 'color:#c4d4e2;border:1px dotted rgba(155,176,196,0.8);',
  OBSERVED: 'color:#67e8f9;border:1px solid rgba(103,232,249,0.4);',
  STYLISATION: 'color:#d8cdfd;border:1px dashed rgba(196,181,253,0.7);',
};
const tagCss = (kind) => `display:inline-block;margin-right:5px;padding:0 4px;font-size:9.5px;line-height:14px;letter-spacing:0.08em;text-transform:uppercase;${TAG[kind]}`;

/** The HUD rows ([[tag|null, text], ...] per row); returns the text spans, row by row. */
function fillHud(doc, hud, rows) {
  return rows.map((row) => {
    const line = doc.createElement('div');
    line.className = 'sun-interior-hud-row';
    const spans = row.map(([kind, text]) => {
      if (kind) {
        const tag = doc.createElement('span');
        tag.style.cssText = tagCss(kind);
        tag.textContent = kind;
        line.append(tag);
      }
      const span = doc.createElement('span');
      span.style.cssText = 'margin-right:8px;';
      span.textContent = text;
      line.append(span);
      span.tagNode = line.children[line.children.length - 2] || null; // INS-05: its tag, when it has one
      if (!kind) span.tagNode = null;
      return span;
    });
    hud.append(line);
    return spans;
  });
}

/** The colour legend (INS-02b): a bar painted by the colour module's legendColours, its ticks and its caption. */
function fillLegend(doc, legend, colours, width) {
  const bar2d = doc.createElement('canvas');
  bar2d.className = 'sun-interior-legend-bar';
  bar2d.width = width; bar2d.height = 8;
  bar2d.style.cssText = `display:block;width:${width}px;height:8px;border-radius:1px;`;
  const ctx = bar2d.getContext?.('2d') || null;
  if (ctx) colours.legendColours(width).forEach((c, i) => { ctx.fillStyle = `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`; ctx.fillRect(i, 0, 1, 8); });
  const ticks = doc.createElement('div');
  ticks.style.cssText = `position:relative;width:${width}px;height:13px;color:#c9d6e2;`;
  colours.LEGEND_TICKS.forEach(([tK, text]) => {
    const tick = doc.createElement('span');
    const x = Math.round(colours.scalePosition(tK) * width);
    tick.dataset.tK = String(tK);
    tick.style.cssText = `position:absolute;top:0;left:${x}px;transform:translateX(-50%);white-space:nowrap;border-left:1px solid rgba(227,238,246,0.7);padding-left:2px;height:12px;line-height:13px;`;
    tick.textContent = text;
    ticks.append(tick);
  });
  const caption = doc.createElement('div');
  caption.style.cssText = 'color:#b8c8d6;white-space:nowrap;';
  caption.textContent = colours.LEGEND_TEXT;
  legend.append(bar2d, ticks, caption);
}

/** An SVG element (a plain element where the document has no namespaces: the tests' fake DOM). */
const svgEl = (doc, tag) => (doc.createElementNS ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag));

/**
 * INS-04: where the labels go to scale. Desktop: two columns beside the 6 R view (west: 1-7, east: 8, 9), each label
 * with a leader line to a point inside its shell; phone: names only, in two columns under the view. Pure.
 * @param {Array<{id:number, x:number, y:number, r:number}>} boxes the shells on screen (to scale: one centre)
 * @param {Array<{id:number, rInner:number, rOuter:number}>} plan
 * @param {Map<number, {w:number, h:number}>} sizes label sizes (px)
 * @returns {Array<{ id: number, x: number, y: number, ax: number, ay: number }>} label top-left and its anchor
 */
export function scaleLabelPlan(boxes, plan, sizes, { width: W, height: H, compact = false, top = 0, bottom = 0 } = {}) {
  const sun = boxes.find((b) => b.id === 5) || boxes[0];
  const cx = sun.x; const cy = sun.y; const k = sun.r; // the photosphere is at 1 R: its radius on screen is px per R
  const R = Math.max(...plan.map((s) => s.rOuter)) * k;
  const deg = compact
    ? { 8: 200, 9: 215, 1: 235, 2: 250, 3: 262, 4: 275, 5: 290, 6: 305, 7: 330 }
    : { 7: 40, 1: 25, 2: 10, 3: -5, 4: -20, 5: -35, 6: -50, 9: 150, 8: 200 };
  const anchor = (s) => {
    const r = s.id === 9 ? (s.rInner + s.rOuter) / 2 : s.id >= 7 ? (s.rInner + s.rOuter) / 2 : s.rInner === s.rOuter ? s.rOuter : (s.rInner + s.rOuter) / 2;
    const a = ((deg[s.id] ?? 0) * Math.PI) / 180;
    return { ax: cx + Math.cos(a) * r * k, ay: cy - Math.sin(a) * r * k };
  };
  const out = [];
  const size = (id) => sizes.get(id) || { w: 120, h: 16 };
  if (compact) {
    const ids = plan.map((s) => s.id).sort((a, b) => (deg[a] ?? 0) - (deg[b] ?? 0));
    const rows = Math.ceil(ids.length / 2);
    const rowH = Math.max(...ids.map((id) => size(id).h)) + 4;
    const y0 = Math.min(cy + R + 10, H - bottom - rows * rowH);
    ids.forEach((id, i) => {
      const col = i < rows ? 0 : 1; const row = i < rows ? i : i - rows;
      const s = plan.find((p) => p.id === id);
      out.push({ id, x: col === 0 ? 10 : W / 2 + 4, y: y0 + row * rowH, ...anchor(s) });
    });
    return out;
  }
  const columns = [plan.filter((s) => s.id !== 8 && s.id !== 9), plan.filter((s) => s.id === 9 || s.id === 8)];
  columns.forEach((list, side) => {
    const sorted = list.slice().sort((a, b) => (deg[b.id] ?? 0) - (deg[a.id] ?? 0));
    if (side === 1) sorted.sort((a, b) => (deg[a.id] ?? 0) - (deg[b.id] ?? 0));
    const total = sorted.reduce((sum, s) => sum + size(s.id).h + 8, -8);
    let y = Math.max(top, Math.min(cy - total / 2, H - bottom - total));
    sorted.forEach((s) => {
      const { w, h } = size(s.id);
      const x = side === 0 ? Math.min(cx + R + 28, W - w - 8) : Math.max(8, cx - R - 28 - w);
      out.push({ id: s.id, x, y, ...anchor(s) });
      y += h + 8;
    });
  });
  return out;
}

/**
 * Open the interior over the page.
 * @param {{ disc: () => { cx: number, cy: number, r: number, pDeg: number }, note?: { textContent: string },
 *   search?: string, onClosed?: (reason: string) => void, doc?: Document, win?: Window,
 *   loadScene?: () => Promise<{ createSunInteriorScene: Function }>, loadData?: () => Promise<object>,
 *   storage?: Storage, now?: () => number, bloom?: boolean }} options
 * @returns {Promise<{ close: (how?: string) => void, dispose: () => void, root: HTMLElement, timeline: object }>}
 */
export async function openSunInterior({
  disc, note = null, search = '', onClosed = () => {}, doc = globalThis.document, win = globalThis.window,
  loadScene = () => import('./sun-interior-scene.js?v=ins07'), loadData = loadInteriorData,
  storage = globalThis.sessionStorage, now = () => win.performance.now(), bloom = null, observe = defaultObserve,
  webgl = true, sceneTime = null, loadDiagram = () => import('./sun-interior-diagram.js?v=ins07'), loadFlight = () => import('../gateway/sun-flight-path.js'),
} = {}) {
  const say = (text) => { if (note) note.textContent = text; };
  const why2d = wantsDiagram({ webgl, win });
  if (why2d) return openSunInteriorDiagram({ note, onClosed, doc, win, loadData, loadDiagram, reason: why2d });
  const controller = new AbortController();
  let loadTimer = 0;
  const loading = Promise.all([loadScene(), loadData({ signal: controller.signal }), loadFlight()]);
  const timeout = new Promise((_, reject) => { loadTimer = win.setTimeout(() => reject(new Error('the interior did not load in time')), INTERIOR_LOAD_TIMEOUT_MS); });
  let sceneModule; let data; let flight;
  try {
    [sceneModule, data, flight] = await Promise.race([loading, timeout]);
  } finally {
    win.clearTimeout(loadTimer);
  }
  const { FLIGHT_WATCHDOG, HUD_COMPACT_MAX_WIDTH, watchdogVerdict } = flight;
  const model = createSunInteriorModel(data);
  // INS-05: the rotation scale, the meridians and their speed-up (the outer radius of the convection zone).
  const czOuter = model.layers().find((l) => l.provenance === 'COMPUTED' && l.rOuter >= 1)?.rOuter ?? 1;
  const rotation = {
    scale: rotationScale(data, model), speedup: meridianSpeedup(model, czOuter), meridians: meridianPlan(data),
    minR: data.rotation.validity.minR, maxLatDeg: data.rotation.validity.maxLatDeg, tag: hmiTag(data),
  };

  // INS-06: bloom, the cells' motion and the depth of field go together: a capable desktop only.
  const cinematic = bloom ?? wantsBloom(win);
  const textures = createTextureRegistry(data, model, { animated: cinematic });

  const root = doc.createElement('div');
  root.className = 'sun-interior';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Inside the Sun: the layers of the Sun, computed inside and observed outside');
  root.style.cssText = 'position:fixed;inset:0;z-index:50;overflow:hidden;background:rgba(2,5,13,0);touch-action:none;';
  const labels = doc.createElement('div');
  labels.className = 'sun-interior-labels';
  labels.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;';
  const hud = doc.createElement('div');
  hud.className = 'sun-interior-hud';
  hud.style.cssText = `position:absolute;z-index:1;left:12px;top:12px;max-width:calc(100% - 24px);box-sizing:border-box;padding:4px 7px;${BOX}font:${FONT};pointer-events:none;`;
  const skip = doc.createElement('button');
  skip.type = 'button';
  skip.className = 'sun-interior-skip';
  skip.textContent = 'Skip ›';
  skip.setAttribute('aria-label', 'Skip the animation');
  const buttonCss = `cursor:pointer;padding:5px 10px;border:1px solid rgba(227,238,246,0.35);${BOX}font:${FONT};letter-spacing:0.08em;text-transform:uppercase;`;
  skip.style.cssText = buttonCss;
  const back = doc.createElement('button');
  back.type = 'button';
  back.className = 'sun-interior-back';
  back.textContent = 'Back to the disc';
  back.style.cssText = buttonCss;
  // The buttons, side by side at the bottom (clear of the HUD at the top).
  const bar = doc.createElement('div');
  bar.className = 'sun-interior-bar';
  bar.style.cssText = 'position:absolute;z-index:1;left:0;right:0;bottom:14px;display:flex;justify-content:center;gap:8px;pointer-events:none;';
  back.style.pointerEvents = 'auto';
  skip.style.pointerEvents = 'auto';
  bar.append(back, skip);
  // INS-02b: the colour legend, under the HUD: a bar drawn from the scene's own colour function (one source with the
  // shells), its ticks at their log positions, and what the colour means.
  const legend = doc.createElement('div');
  legend.className = 'sun-interior-legend';
  legend.style.cssText = `position:absolute;z-index:1;left:12px;top:52px;box-sizing:border-box;padding:4px 7px 3px;${BOX}font:500 9.5px/1.3 Inter,system-ui,sans-serif;pointer-events:none;`;
  // The r0 / r1 marks on the cut faces.
  const marks = doc.createElement('div');
  marks.className = 'sun-interior-marks';
  marks.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;';
  root.append(labels, marks, hud, legend, bar);

  const compact = (win.innerWidth || 1024) <= HUD_COMPACT_MAX_WIDTH;
  // Two rows; on a narrow screen the first one without its tag (its text says "stylisation") so that each fits a line.
  const rows = compact
    ? [[[null, INTERIOR_HUD_TEXT]], [['COMPUTED', '1–4 Model S'], ['OBSERVED', `5–9 · ${INTERIOR_OBSERVED_NOTE}`]]]
    : [[['STYLISATION', INTERIOR_HUD_TEXT]], [['COMPUTED', 'shells 1–4: Model S + helioseismology'], ['OBSERVED', `shells 5–9: SDO, SOHO images · ${INTERIOR_OBSERVED_NOTE}`]]];
  if (compact) hud.style.font = `500 10px/1.45 Inter,system-ui,sans-serif`;
  const hudSpans = fillHud(doc, hud, rows);
  const LEGEND_W = (win.innerWidth || 1024) <= HUD_COMPACT_MAX_WIDTH ? 150 : 190;
  fillLegend(doc, legend, sceneModule, LEGEND_W);
  // INS-05: the rotation legend (its own scale, in nHz), shown instead of the thermal one in "Rotation".
  const legendRot = doc.createElement('div');
  legendRot.className = 'sun-interior-legend-rotation';
  legendRot.style.cssText = legend.style.cssText;
  legendRot.style.display = 'none';
  fillLegend(doc, legendRot, {
    legendColours: (n) => rotationLegendColours(n, rotation.scale),
    LEGEND_TICKS: rotation.scale.ticks.map((o) => [o, String(Math.round(o))]),
    scalePosition: (o) => (rotationPosition(o, rotation.scale) + 1) / 2,
    LEGEND_TEXT: rotationLegendText(rotation.scale),
  }, LEGEND_W);
  const nr = doc.createElement('div');
  nr.style.cssText = 'color:#b8c8d6;white-space:nowrap;margin-top:2px;';
  const swatch = doc.createElement('span');
  swatch.style.cssText = `display:inline-block;width:10px;height:8px;margin-right:4px;vertical-align:middle;background:${NOT_RESOLVED_HEX};`;
  const nrText = doc.createElement('span');
  nrText.textContent = `${NOT_RESOLVED_TEXT} (r < ${rotation.minR} R☉, latitude > ${rotation.maxLatDeg}°) · nHz`;
  nr.append(swatch, nrText);
  legendRot.append(nr);
  root.append(legendRot);
  // INS-04: "Exploded" / "To scale", above the Back button.
  const views = doc.createElement('div');
  views.className = 'sun-interior-views';
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', 'Layout of the shells');
  views.style.cssText = 'display:flex;gap:0;pointer-events:auto;';
  const viewButtons = [['exploded', 'Exploded'], ['to-scale', 'To scale']].map(([key, text]) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `sun-interior-view-${key}`;
    b.dataset.view = key;
    b.textContent = text;
    b.style.cssText = buttonCss;
    b.style.pointerEvents = 'auto';
    views.append(b);
    return b;
  });
  bar.style.flexWrap = 'wrap';
  bar.append(views);
  // INS-05: "Temperature" / "Rotation".
  const modes = doc.createElement('div');
  modes.className = 'sun-interior-modes';
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Colour of the cut faces');
  modes.style.cssText = 'display:flex;gap:0;pointer-events:auto;';
  const modeButtons = [['temperature', 'Temperature'], ['rotation', 'Rotation']].map(([key, text]) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `sun-interior-mode-${key}`;
    b.dataset.mode = key;
    b.textContent = text;
    b.style.cssText = buttonCss;
    b.style.pointerEvents = 'auto';
    modes.append(b);
    return b;
  });
  bar.append(modes);
  // INS-04: the far-side notes and the to-scale leader lines, each in its own layer.
  const farNotes = doc.createElement('div');
  farNotes.className = 'sun-interior-far-notes';
  farNotes.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;';
  const leaders = svgEl(doc, 'svg');
  leaders.setAttribute('class', 'sun-interior-leaders');
  if (!doc.createElementNS) leaders.className = 'sun-interior-leaders'; // an SVG element's className is read-only
  leaders.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:0;pointer-events:none;overflow:visible;'; // under the labels
  // INS-05: the "not resolved" notes on the faces.
  const nrNotes = doc.createElement('div');
  nrNotes.className = 'sun-interior-nr-notes';
  nrNotes.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;';
  root.append(farNotes, leaders, nrNotes);
  doc.body.append(root);

  const mode = interiorSessionMode(storage, search);
  const startedAt = now();
  const timeline = createInteriorTimeline({ mode, startedAt, hold: interiorHold(search) });
  root.dataset.interiorMode = mode;
  root.dataset.phase = 'enter';

  let scene = null;
  let raf = 0;
  let watch = 0;
  let closed = false;
  let since = startedAt;
  let firstFrameAt = null;
  let lastFrameAt = null;
  let frames = 0;
  let fpsFrom = null;
  let reason = null;
  const listeners = [];
  const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); listeners.push([target, type, fn, options]); };

  function finish(how) {
    if (closed) return;
    closed = true;
    reason = how;
    win.cancelAnimationFrame(raf);
    win.clearInterval(watch);
    controller.abort();
    listeners.forEach(([target, type, fn, options]) => target.removeEventListener(type, fn, options));
    try { observed?.dispose(); } catch (_) { /* nothing left to release */ }
    panel?.hide();
    try { scene?.dispose(); } catch (_) { /* the context may already be lost */ }
    root.remove();
    if (how === 'watchdog') say('The interior view stopped responding; back on the disc.');
    else if (how === 'error') say('The interior view failed; back on the disc.');
    else say('');
    onClosed(how);
  }

  try {
    scene = sceneModule.createSunInteriorScene({ host: root, model, profileRadii: data.profile.points.map((p) => p[0]), disc: disc(), bloom: cinematic, rotation, textures });
  } catch (error) {
    win.console?.warn?.('[Living Sun] The interior scene could not start.', error);
    finish('error');
    return { close() {}, dispose() {}, root, timeline, get reason() { return reason; } };
  }
  root.dataset.bloom = String(scene.bloom);
  let directed = mode === 'full';
  scene.setDirected?.(directed);
  root.dataset.cells = cinematic ? 'moving' : 'still';
  // INS-04: the detail panel.
  const facts = createInteriorFacts(data, model);
  const panel = createInteriorPanel({ doc, host: root, compact, onClose: () => { delete root.dataset.panel; } });
  const observedResults = {};
  let colourMode = 'temperature';
  const factsOf = (id) => ({ ...facts.shell(id, { observed: observedResults[id] || null, observedText: observedNodes.get(id)?.textContent || '', instrument: shellInstrument(id), rotation: colourMode === 'rotation' }), textures: textures.ofShell(id, colourMode) });
  function showPanel(id) { panel.show(factsOf(id)); root.dataset.panel = String(id); }
  function hidePanel() { panel.hide(); delete root.dataset.panel; }
  // INS-04: the view, exploded (0) or to scale (1), animated from where it is.
  let scaleTarget = 0; let scaleFrom = 0; let scaleSince = 0; let scaleNow = 0;
  root.dataset.scale = 'exploded';
  /** The HUD's first row: the layout (exploded / to scale) and what the colours are (temperature / rotation). */
  function updateHud() {
    const span = hudSpans[0][0];
    const layout = scaleTarget ? (compact ? INTERIOR_HUD_TO_SCALE_SHORT : INTERIOR_HUD_TO_SCALE) : INTERIOR_HUD_TEXT;
    if (colourMode === 'rotation') {
      const where = scaleTarget ? 'to scale' : 'spacing not to scale';
      span.textContent = compact ? `COMPUTED · ${rotation.tag} · meridians ${rotation.speedup.text}` : `${rotation.tag} · meridians ${rotation.speedup.text} · ${where}`;
      if (span.tagNode) { span.tagNode.textContent = 'COMPUTED'; span.tagNode.style.cssText = tagCss('COMPUTED'); }
    } else {
      span.textContent = layout;
      if (span.tagNode) { span.tagNode.textContent = 'STYLISATION'; span.tagNode.style.cssText = tagCss('STYLISATION'); }
    }
  }
  // INS-05: the colour of the cut faces.
  let rotationSince = 0;
  function setMode(key) {
    const next = key === 'rotation' ? 'rotation' : 'temperature';
    modeButtons.forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.mode === next)); b.style.borderColor = b.dataset.mode === next ? 'rgba(103,232,249,0.85)' : 'rgba(227,238,246,0.35)'; });
    if (next === colourMode) return;
    colourMode = next;
    rotationSince = now();
    scene.setColourMode?.(next);
    root.dataset.colour = next;
    legend.style.display = next === 'rotation' ? 'none' : '';
    legendRot.style.display = next === 'rotation' ? '' : 'none';
    if (cellsNote) cellsNote.style.display = next === 'rotation' ? 'none' : '';
    updateHud();
    if (panel.open && panel.shell) showPanel(panel.shell);
  }
  function setView(key) {
    const target = key === 'to-scale' ? 1 : 0;
    viewButtons.forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.view === key)); b.style.borderColor = b.dataset.view === key ? 'rgba(103,232,249,0.85)' : 'rgba(227,238,246,0.35)'; });
    if (target === scaleTarget) return;
    scaleFrom = scaleNow; scaleTarget = target; scaleSince = now();
    root.dataset.scale = key;
    updateHud();
    fitMargins();
  }
  // INS-03: the observed images, after the scene is up; never awaited by it.
  const observedNodes = new Map();
  const observedState = {};
  let observed = null;
  function startObserved() {
    try { observed = observe({ doc, win, compact, signal: controller.signal, sceneTime }); } catch (_) { observed = null; }
    const ids = observed?.loader?.ids || [];
    ids.forEach((id) => { observedState[id] = 'loading'; });
    root.dataset.observed = JSON.stringify(observedState);
    const at = observed?.scene || { sceneMs: Date.now(), followNow: true };
    Promise.all(ids.map((id) => Promise.resolve(observed.loader.load(id)).catch(() => ({ id, status: 'not loaded' })).then((result) => {
      if (closed) return;
      let drawn = false;
      try { drawn = scene.setObserved?.(id, result) || false; } catch (_) { drawn = false; }
      const status = result.status === 'ready' && !drawn ? 'not loaded' : result.status;
      observedState[id] = status;
      observedResults[id] = { ...result, status };
      root.dataset.observed = JSON.stringify(observedState);
      const node = observedNodes.get(id);
      if (node) node.textContent = observedLine({ ...result, status }, { now: Date.now(), ...at });
      if (panel.shell === id) showPanel(id);
    }))).then(() => { if (!closed) observed?.done?.(); });
  }
  // Narrow screens: the row in the right half, the labels in the left one.
  // INS-04: to scale, room for the label columns beside the 6 R view (desktop), or for the name list under it (phone).
  function fitMargins() {
    legend.style.top = `${12 + (hud.offsetHeight || 40) + 6}px`;
    legendRot.style.top = legend.style.top;
    const top = 12 + (hud.offsetHeight || 40) + 6 + (legend.offsetHeight || 40) + 14;
    const bottom = (bar.offsetHeight || back.offsetHeight || 30) + 34;
    const widest = (ids) => Math.max(140, ...ids.map((id) => labelNodes?.[id - 1]?.offsetWidth || 0));
    scene.setMargins({
      top, bottom, left: compact ? Math.round((win.innerWidth || 390) * 0.5) : 24, right: compact ? 14 : 24,
      toScale: compact
        ? { top, bottom: bottom + 5 * 17 + 14, left: 14, right: 14 }
        : { top, bottom, left: 24 + widest([8, 9]) + 40, right: 24 + widest([1, 2, 3, 4, 5, 6, 7]) + 40 },
    });
  }
  let labelNodes = null;
  let cellsNote = null;
  fitMargins();

  labelNodes = scene.plan.map((s) => {
    const node = doc.createElement('div');
    node.className = 'sun-interior-label';
    node.dataset.shell = String(s.id);
    node.style.cssText = `position:absolute;left:0;top:0;${compact ? `white-space:normal;max-width:${Math.round((win.innerWidth || 390) * 0.5) - 26}px;` : 'white-space:nowrap;'}padding:2px 6px;${BOX}font:${compact ? (s.observed ? '500 9px/1.25' : '500 10px/1.35') : '500 11px/1.4'} Inter,system-ui,sans-serif;opacity:0;`;
    const title = doc.createElement('div');
    const tag = doc.createElement('span');
    tag.style.cssText = tagCss(s.label.tag);
    tag.textContent = s.label.tag;
    const name = doc.createElement('strong');
    name.style.fontWeight = '600';
    name.textContent = `${s.id} ${s.label.name}`;
    title.append(tag, name);
    const detail = doc.createElement('div');
    detail.style.cssText = 'color:#b8c8d6;';
    detail.textContent = `${s.label.radius} · ${s.label.temperature}`;
    // On a phone the observed labels keep what is new (how the image is laid on, its time); radius and temperature stay
    // on a wide screen.
    if (compact && s.observed) node.append(title); else node.append(title, detail);
    if (cinematic && s.id === textures.get('convection-cells').shell) { // INS-06: what moves is said where it moves
      cellsNote = doc.createElement('div');
      cellsNote.className = 'sun-interior-cells-note';
      cellsNote.style.cssText = 'color:#d8cdfd;';
      cellsNote.textContent = 'cells: motion stylised, not measured velocities';
      node.append(cellsNote);
    }
    if (s.observed) {
      // INS-03: how the image is laid on, then the instrument, its time and age (filled in when it arrives).
      const how = doc.createElement('div');
      how.className = 'sun-interior-how';
      how.style.cssText = 'color:#67e8f9;';
      how.textContent = s.observed === 'ring' ? OBSERVED_MODE_LABEL.ring : `${OBSERVED_MODE_LABEL[s.observed]} · ${FAR_SIDE_NOTE}`;
      const time = doc.createElement('div');
      time.className = 'sun-interior-time';
      time.style.cssText = 'color:#b8c8d6;';
      time.textContent = 'loading the image…';
      node.append(how, time);
      observedNodes.set(s.id, time);
    }
    labels.append(node);
    return node;
  });
  fitMargins();
  setView('exploded');
  setMode('temperature');
  root.dataset.colour = 'temperature';
  root.dataset.speedup = String(rotation.speedup.daysPerSecond);

  // INS-04: the far-side notes (desktop: on a phone the labels say it).
  const farNodes = new Map();
  [5, 6, 7, 8].forEach((id) => {
    const node = doc.createElement('span');
    node.className = 'sun-interior-far';
    node.dataset.shell = String(id);
    node.style.cssText = 'position:absolute;left:0;top:0;color:#8b9096;font:500 9px/11px Inter,system-ui,sans-serif;white-space:nowrap;opacity:0;';
    node.textContent = FAR_SIDE_NOTE;
    farNotes.append(node);
    farNodes.set(id, node);
  });
  function placeFarNotes(t) {
    const show = compact ? 0 : Math.min(1, Math.max(0, (t - 0.82) / 0.18)) * Math.max(0, 1 - 2 * scaleNow);
    const sides = new Map((scene.farSides?.() || []).map((f) => [f.id, f]));
    const boxes = new Map(scene.shellsOnScreen().map((b) => [b.id, b]));
    farNodes.forEach((node, id) => {
      const f = sides.get(id); const b = boxes.get(id);
      const visible = Boolean(f && b && b.visible && b.r >= 40 && f.width >= 2);
      node.style.opacity = String(visible ? show : 0);
      if (!visible) return;
      const w = node.offsetWidth || 0; const h = node.offsetHeight || 11;
      // on the crescent itself, written along the limb (never on the next shell's image)
      const cx = f.x - f.nx * (f.width / 2); const cy = f.y - f.ny * (f.width / 2);
      let deg = (Math.atan2(f.ny, f.nx) * 180) / Math.PI + 90;
      if (deg > 90) deg -= 180; else if (deg < -90) deg += 180;
      node.style.transform = `translate(${Math.round(cx - w / 2)}px, ${Math.round(cy - h / 2)}px) rotate(${deg.toFixed(1)}deg)`;
    });
  }

  // INS-05: "not resolved" written on the faces where the inversion gives no rotation.
  const nrNodes = new Map();
  function placeNotResolved(t) {
    const points = colourMode === 'rotation' ? (scene.notResolvedPoints?.() || []) : [];
    const show = Math.min(1, Math.max(0, (t - 0.82) / 0.18));
    const seen = new Set();
    points.forEach((pt) => {
      let node = nrNodes.get(pt.id);
      if (!node) {
        node = doc.createElement('span');
        node.className = 'sun-interior-nr';
        node.dataset.shell = String(pt.id);
        node.style.cssText = 'position:absolute;left:0;top:0;padding:0 3px;border-radius:2px;background:rgba(3,6,13,0.72);color:#d7dde3;font:500 9px/12px Inter,system-ui,sans-serif;white-space:nowrap;opacity:0;';
        node.textContent = NOT_RESOLVED_TEXT;
        nrNotes.append(node);
        nrNodes.set(pt.id, node);
      }
      seen.add(pt.id);
      const w = node.offsetWidth || 60; const h = node.offsetHeight || 12;
      node.style.opacity = String(show);
      node.style.transform = `translate(${Math.round(pt.x - w / 2)}px, ${Math.round(pt.y - h / 2)}px)`;
    });
    nrNodes.forEach((node, id) => { if (!seen.has(id)) node.style.opacity = '0'; });
  }

  startObserved();

  // Each label beside its shell, across the axis of the row (alternately on each side), kept inside the screen.
  let scaleLabelsOn = false;
  function placeLabelsToScale(boxes, show) {
    const W = win.innerWidth || 0; const H = win.innerHeight || 0;
    // A phone: the names only.
    labelNodes.forEach((node) => [...node.children].forEach((c, i) => { if (i > 0) c.style.display = compact ? 'none' : ''; }));
    if (compact) labelNodes.forEach((node) => { node.style.maxWidth = `${Math.round(W / 2) - 16}px`; });
    const sizes = new Map(labelNodes.map((node, i) => [scene.plan[i].id, { w: node.offsetWidth || 120, h: node.offsetHeight || 16 }]));
    const placed = scaleLabelPlan(boxes, scene.plan, sizes, { width: W, height: H, compact, top: 12 + (hud.offsetHeight || 40) + 6 + (legend.offsetHeight || 40) + 8, bottom: (bar.offsetHeight || 30) + 26 });
    const lines = [];
    placed.forEach((p) => {
      const i = scene.plan.findIndex((s) => s.id === p.id);
      const node = labelNodes[i];
      node.style.opacity = String(show);
      node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      const { w, h } = sizes.get(p.id);
      const ex = compact ? Math.min(Math.max(p.ax, p.x + 6), p.x + w - 6) : (p.x > p.ax ? p.x : p.x + w);
      const ey = compact ? p.y : p.y + h / 2;
      lines.push([ex, ey, p.ax, p.ay]);
    });
    leaders.replaceChildren?.();
    if (!leaders.replaceChildren) leaders.children.length = 0;
    lines.forEach(([x1, y1, x2, y2]) => {
      const line = svgEl(doc, 'line');
      [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2], ['stroke', 'rgba(227,238,246,0.55)'], ['stroke-width', '1']].forEach(([k, v]) => line.setAttribute(k, String(typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
      const dot = svgEl(doc, 'circle');
      [['cx', x2], ['cy', y2], ['r', '2'], ['fill', '#e3eef6']].forEach(([k, v]) => dot.setAttribute(k, String(typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
      leaders.append(line, dot);
    });
    leaders.style.opacity = String(show);
    scaleLabelsOn = true;
  }
  function placeLabels(t) {
    const show = Math.min(1, Math.max(0, (t - 0.82) / 0.18));
    const boxes = scene.shellsOnScreen();
    if (t >= 1) root.dataset.shells = JSON.stringify(boxes.map((b) => [b.id, Math.round(b.x), Math.round(b.y), Math.round(b.r)]));
    if (scaleNow >= 0.5) { placeLabelsToScale(boxes, show); return; }
    if (scaleLabelsOn) { // back to the exploded row: the labels whole again, no leader lines
      labelNodes.forEach((node) => [...node.children].forEach((c) => { c.style.display = ''; }));
      leaders.style.opacity = '0';
      scaleLabelsOn = false;
    }
    const W = win.innerWidth || 0; const H = win.innerHeight || 0;
    let above = Infinity; // compact: the top of the label below (the row climbs with the index)
    boxes.forEach((b, i) => {
      const node = labelNodes[i];
      // INS-03, compact: a label may use the whole room left of its own shell.
      if (compact) node.style.maxWidth = `${Math.max(120, Math.round(b.x - b.r - 16))}px`;
      const w = node.offsetWidth || 0; const h = node.offsetHeight || 0;
      let x; let y;
      if (compact) { // all on the left, level with their shell, pushed up clear of the label below
        x = b.x - b.r - 8 - w; y = Math.min(b.y - h / 2, above - h - 3);
        if (b.visible) above = y;
      } else {
        const side = i % 2 === 0 ? 1 : -1;
        const nx = -b.axis.y * side; const ny = -b.axis.x * side; // screen y down: the normal (-ay, ax) of the world axis
        x = b.x + nx * (b.r + 8) - (nx < -0.2 ? w : nx > 0.2 ? 0 : w / 2);
        y = b.y + ny * (b.r + 8) - (ny < -0.2 ? h : ny > 0.2 ? 0 : h / 2);
      }
      x = Math.min(Math.max(4, x), Math.max(4, W - w - 4));
      y = Math.min(Math.max(4, y), Math.max(4, H - h - 4));
      node.style.opacity = String(b.visible ? show : 0);
      node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    });
  }

  // r0 / r1 on each face of the cut (R☉), once the shell is large enough on screen to carry them.
  const markNodes = new Map();
  const markText = (r) => (r === 0 ? '0' : String(Number(r.toFixed(3))));
  function placeMarks(t) {
    const show = Math.min(1, Math.max(0, (t - 0.82) / 0.18));
    const boxes = new Map(scene.shellsOnScreen().map((b) => [b.id, b]));
    const seen = new Set();
    const placed = [];
    (scene.faceMarks?.() || []).forEach((m) => {
      const key = `${m.id}:${m.face}:${m.r}`;
      let node = markNodes.get(key);
      if (!node) {
        node = doc.createElement('span');
        node.className = 'sun-interior-mark';
        node.dataset.shell = String(m.id);
        node.style.cssText = 'position:absolute;left:0;top:0;padding:0 3px;border-radius:2px;background:rgba(3,6,13,0.72);color:#e3eef6;font:500 9px/12px Inter,system-ui,sans-serif;white-space:nowrap;opacity:0;';
        node.textContent = markText(m.r);
        marks.append(node);
        markNodes.set(key, node);
      }
      seen.add(key);
      const b = boxes.get(m.id) || { x: m.x, y: m.y, r: 0 };
      // r1 written outward from the shell's centre, r0 inward: the two marks of a face never sit on each other.
      const dx = m.x - b.x; const dy = m.y - b.y; const n = Math.hypot(dx, dy) || 1;
      const out = m.outer ? 1 : -1;
      const ux = (dx / n) * out; const uy = (dy / n) * out;
      const w = node.offsetWidth || 0; const h = node.offsetHeight || 12;
      const x = m.x + ux * 4 - (ux < -0.3 ? w : ux > 0.3 ? 0 : w / 2);
      const y = m.y + uy * 4 - (uy < -0.3 ? h : uy > 0.3 ? 0 : h / 2);
      // A mark that would cover one already placed this frame (a small shell) is left out.
      const box = [x, y, x + w, y + h];
      const clash = placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3]);
      const visible = b.r >= 24 && !clash;
      if (visible) placed.push(box);
      node.style.opacity = String(visible ? show : 0);
      node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    });
    markNodes.forEach((node, key) => { if (!seen.has(key)) node.style.opacity = '0'; });
  }

  function frame() {
    raf = 0;
    if (closed) return;
    const at = now();
    const state = timeline.tick(at);
    if (state.phase === 'closed') { finish(reason || 'back'); return; }
    root.dataset.phase = state.phase;
    root.dataset.progress = state.t.toFixed(3);
    scene.setProgress(state.t);
    // INS-04: the change of view, eased over INTERIOR_SCALE_MS.
    const u = Math.min(1, Math.max(0, (at - scaleSince) / INTERIOR_SCALE_MS));
    scaleNow = scaleFrom + (scaleTarget - scaleFrom) * (u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2);
    scene.setScaleMix?.(scaleNow);
    root.dataset.scaleMix = scaleNow.toFixed(3);
    if (colourMode === 'rotation') { const sec = (at - rotationSince) / 1000; scene.setRotationTime?.(sec); root.dataset.rotationSeconds = sec.toFixed(3); }
    if (directed && state.phase === 'open') { directed = false; scene.setDirected?.(false); } // the way back is the plain one
    if (cinematic) scene.setTextureTime?.((at - startedAt) / 1000);
    if (scene.dof) root.dataset.dof = JSON.stringify(scene.dof);
    if (state.phase === 'exit') scene.relax(timeline.exitShare());
    try { scene.render(); } catch (error) { win.console?.warn?.('[Living Sun] The interior scene failed.', error); finish('error'); return; }
    if (firstFrameAt === null) firstFrameAt = at;
    lastFrameAt = at;
    if (state.phase === 'open') {
      if (fpsFrom === null) { fpsFrom = at; frames = 0; } else frames += 1;
      if (at - fpsFrom >= 1000) { root.dataset.fps = (frames * 1000 / (at - fpsFrom)).toFixed(1); fpsFrom = at; frames = 0; }
    } else fpsFrom = null;
    root.style.background = `rgba(2,5,13,${Math.min(1, state.t / 0.22).toFixed(3)})`;
    skip.hidden = state.phase === 'open';
    placeLabels(state.t);
    placeMarks(state.t);
    placeFarNotes(state.t);
    placeNotResolved(state.t);
    raf = win.requestAnimationFrame(frame);
  }

  function goBack(how) {
    if (closed) return;
    reason = how;
    hidePanel();
    scene.setDisc(disc()); // the page's disc as it is now: the way back ends on it
    const state = timeline.back(now());
    if (state.phase === 'closed') finish(how);
  }
  function doSkip() {
    const state = timeline.skip();
    if (state.phase === 'closed') finish(reason || 'skip');
  }

  on(skip, 'click', doSkip);
  viewButtons.forEach((b) => on(b, 'click', () => setView(b.dataset.view)));
  modeButtons.forEach((b) => on(b, 'click', () => setMode(b.dataset.mode)));
  on(back, 'click', () => goBack('back'));
  on(win, 'keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (panel.open) { hidePanel(); return; } // INS-04: the first Esc closes the panel, the next one the scene
    if (timeline.state.phase === 'exit') doSkip();
    else goBack('escape');
  }, true);
  let drag = null;
  on(root, 'pointerdown', (event) => {
    if (event.target !== root && event.target !== scene.canvas) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY };
    root.setPointerCapture?.(event.pointerId);
  });
  on(root, 'pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId || timeline.state.phase !== 'open') return;
    scene.rotateBy((event.clientX - drag.x) * 0.004, (event.clientY - drag.y) * 0.004);
    drag.x = event.clientX; drag.y = event.clientY;
  });
  const endDrag = (event) => { if (drag && drag.id === event.pointerId) drag = null; };
  // INS-04: a click (no drag) on a shell opens its panel; on nothing, it closes the panel.
  on(root, 'pointerup', (event) => {
    const was = drag;
    endDrag(event);
    if (!was || was.id !== event.pointerId || timeline.state.phase !== 'open') return;
    if (Math.hypot(event.clientX - was.x0, event.clientY - was.y0) > 5) return;
    const id = pickShell(scene.shellsOnScreen(), event.clientX, event.clientY);
    if (id) showPanel(id); else if (panel.open) hidePanel();
  });
  on(root, 'pointercancel', endDrag);
  on(root, 'wheel', (event) => {
    event.preventDefault();
    if (timeline.state.phase === 'open') scene.zoomBy(Math.exp(-event.deltaY * 0.001));
  }, { passive: false });
  on(win, 'resize', () => { fitMargins(); scene.resize(win.innerWidth, win.innerHeight); });
  on(doc, 'visibilitychange', () => { if (doc.visibilityState === 'visible') since = now(); });

  // The watchdog (the flight's verdict): no first frame within 1.5 s, or no frame for 2 s with the tab visible.
  watch = win.setInterval(() => {
    if (closed) return;
    const verdict = watchdogVerdict({ now: now(), since, firstFrameAt, lastFrameAt, visible: doc.visibilityState !== 'hidden' });
    if (verdict) finish('watchdog');
  }, FLIGHT_WATCHDOG.checkMs);
  say('');
  back.focus?.();
  raf = win.requestAnimationFrame(frame);

  return {
    root,
    timeline,
    get reason() { return reason; },
    get scene() { return scene; },
    get panel() { return panel; },
    /** INS-04: 'exploded' or 'to-scale', as the buttons do. */
    setView(key) { setView(key); },
    /** INS-05: 'temperature' or 'rotation', as the buttons do. */
    setMode(key) { setMode(key); },
    get rotation() { return rotation; },
    /** Back to the disc (animated), as the button does. */
    close(how = 'back') { goBack(how); },
    /** At once, nothing animated (the page is leaving). */
    dispose() { finish('dispose'); },
  };
}

/**
 * INS-04: the static 2D diagram (no WebGL, or reduced motion). No three.js, no animation, no image request: the shells
 * to scale with a quarter cut, the thermal legend, the labels, and the same detail panel. Back, Esc (the panel first)
 * close it.
 */
async function openSunInteriorDiagram({ note, onClosed, doc, win, loadData, loadDiagram, reason: why }) {
  const say = (text) => { if (note) note.textContent = text; };
  const controller = new AbortController();
  let loadTimer = 0;
  const timeout = new Promise((_, reject) => { loadTimer = win.setTimeout(() => reject(new Error('the interior did not load in time')), INTERIOR_LOAD_TIMEOUT_MS); });
  let diagram; let data;
  try {
    [diagram, data] = await Promise.race([Promise.all([loadDiagram(), loadData({ signal: controller.signal })]), timeout]);
  } finally {
    win.clearTimeout(loadTimer);
  }
  const model = createSunInteriorModel(data);
  const facts = createInteriorFacts(data, model);
  const plan = model.layers().map((s) => ({ ...s, computed: s.provenance === 'COMPUTED' }));
  const compact = (win.innerWidth || 1024) <= INTERIOR_COMPACT_MAX_WIDTH;
  const W = win.innerWidth || 1024; const H = win.innerHeight || 768;

  const root = doc.createElement('div');
  root.className = 'sun-interior';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Inside the Sun: a 2D diagram of the layers, to scale');
  root.style.cssText = 'position:fixed;inset:0;z-index:50;overflow:hidden;background:rgb(2,5,13);';
  root.dataset.view = '2d';
  root.dataset.reason = why;
  root.dataset.phase = 'open';
  const hud = doc.createElement('div');
  hud.className = 'sun-interior-hud';
  hud.style.cssText = `position:absolute;z-index:1;left:12px;top:12px;max-width:calc(100% - 24px);box-sizing:border-box;padding:4px 7px;${BOX}font:${compact ? '500 10px/1.45 Inter,system-ui,sans-serif' : FONT};pointer-events:none;`;
  fillHud(doc, hud, compact
    ? [[[null, INTERIOR_DIAGRAM_HUD]], [['COMPUTED', '1–4 Model S'], ['OBSERVED', `5–9 · ${INTERIOR_DIAGRAM_NOTE} (${why})`]]]
    : [[['STYLISATION', INTERIOR_DIAGRAM_HUD]], [['COMPUTED', 'shells 1–4: Model S + helioseismology'], ['OBSERVED', `shells 5–9: SDO, SOHO · ${INTERIOR_DIAGRAM_NOTE} (${why})`]]]);
  const legend = doc.createElement('div');
  legend.className = 'sun-interior-legend';
  legend.style.cssText = `position:absolute;z-index:1;left:12px;top:56px;box-sizing:border-box;padding:4px 7px 3px;${BOX}font:500 9.5px/1.3 Inter,system-ui,sans-serif;pointer-events:none;`;
  fillLegend(doc, legend, diagram, compact ? 150 : 190);
  const back = doc.createElement('button');
  back.type = 'button';
  back.className = 'sun-interior-back';
  back.textContent = 'Back to the disc';
  back.style.cssText = `cursor:pointer;padding:5px 10px;border:1px solid rgba(227,238,246,0.35);${BOX}font:${FONT};letter-spacing:0.08em;text-transform:uppercase;`;
  const bar = doc.createElement('div');
  bar.className = 'sun-interior-bar';
  bar.style.cssText = 'position:absolute;z-index:1;left:0;right:0;bottom:14px;display:flex;justify-content:center;gap:8px;';
  bar.append(back);
  const labels = doc.createElement('div');
  labels.className = 'sun-interior-labels';
  labels.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;';
  doc.body.append(root);
  const layout = diagram.diagramLayout({ width: W, height: H }, { compact, top: compact ? 118 : 124, bottom: 60 });
  const tempAt = (r) => model.profileAt(Math.min(1, Math.max(0, r))).T;
  const drawn = diagram.drawDiagram({ doc, plan, tempAt, profileRadii: data.profile.points.map((p) => p[0]), layout, width: W, height: H });
  drawn.svg.style.cssText = 'position:absolute;left:0;top:0;';
  root.append(drawn.svg, labels, hud, legend, bar);
  root.dataset.circles = JSON.stringify(drawn.circles.map((c) => [c.id, c.view, Math.round(c.r * 100) / 100, Math.round(c.rIn * 100) / 100]));
  root.dataset.scale = JSON.stringify({ near: layout.near.k, far: layout.far.k });

  // Labels: a column (desktop) or a list (phone, names only), each with a leader line to its shell in the main view.
  const leaders = svgEl(doc, 'g');
  drawn.svg.append(leaders);
  const nearIds = plan.filter((s) => s.id !== 9);
  const placed = plan.map((s, i) => {
    const node = doc.createElement('div');
    node.className = 'sun-interior-label';
    node.dataset.shell = String(s.id);
    node.style.cssText = `position:absolute;left:0;top:0;padding:2px 6px;${BOX}font:${compact ? '500 10px/1.35' : '500 11px/1.4'} Inter,system-ui,sans-serif;white-space:nowrap;`;
    const tag = doc.createElement('span');
    tag.style.cssText = tagCss(s.provenance);
    tag.textContent = s.provenance;
    const name = doc.createElement('strong');
    name.style.fontWeight = '600';
    name.textContent = `${s.id} ${s.name}`;
    node.append(tag, name);
    labels.append(node);
    const anchor = s.id === 9 ? null : diagram.labelAnchor(s, layout.near, nearIds.indexOf(s), nearIds.length, compact);
    return { s, i, node, anchor, w: node.offsetWidth || 120, h: node.offsetHeight || 18 };
  });
  // Desktop: the column in the order of the anchors from the top, each label level with its anchor where there is room
  // (fewer crossing lines); a phone: two columns of names.
  let y = layout.labels.y;
  placed.filter((p) => p.anchor).sort((m, n) => m.anchor.y - n.anchor.y).forEach((p) => {
    if (compact) return;
    p.x = layout.labels.x; p.y = Math.max(y, p.anchor.y - p.h / 2); y = p.y + p.h + 6;
  });
  const overflow = compact ? 0 : Math.max(0, y - (H - 70));
  placed.forEach((p) => {
    if (p.s.id === 9) { p.x = layout.far.cx - p.w / 2; p.y = layout.far.cy - layout.far.k * 6 - p.h - 6; } else if (compact) {
      const col = p.i < 4 ? 0 : 1; const row = p.i < 4 ? p.i : p.i - 4;
      p.x = layout.labels.x + col * (layout.labels.width / 2); p.y = layout.labels.y + row * (p.h + 4);
    } else p.y -= overflow;
    p.node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    if (!p.anchor) return;
    const x1 = compact ? Math.min(Math.max(p.anchor.x, p.x + 6), p.x + p.w - 6) : p.x;
    const y1 = compact ? p.y : p.y + p.h / 2;
    const line = svgEl(doc, 'line');
    [['x1', x1], ['y1', y1], ['x2', p.anchor.x], ['y2', p.anchor.y], ['stroke', 'rgba(227,238,246,0.55)'], ['stroke-width', 1]]
      .forEach(([k, v]) => line.setAttribute(k, String(typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    const dot = svgEl(doc, 'circle');
    [['cx', p.anchor.x], ['cy', p.anchor.y], ['r', 2], ['fill', '#e3eef6']].forEach(([k, v]) => dot.setAttribute(k, String(typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    leaders.append(line, dot);
  });

  let closed = false;
  let reason = null;
  const listeners = [];
  const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); listeners.push([target, type, fn, options]); };
  const panel = createInteriorPanel({ doc, host: root, compact, onClose: () => { delete root.dataset.panel; } });
  const showPanel = (id) => { panel.show(facts.shell(id, { observedText: INTERIOR_DIAGRAM_NOTE, instrument: shellInstrument(id) })); root.dataset.panel = String(id); };
  const hidePanel = () => { panel.hide(); delete root.dataset.panel; };
  function finish(how) {
    if (closed) return;
    closed = true;
    reason = how;
    controller.abort();
    listeners.forEach(([target, type, fn, options]) => target.removeEventListener(type, fn, options));
    panel.hide();
    root.remove();
    say('');
    onClosed(how);
  }
  /** The shell under a point of the page (CSS px), in either view. */
  function pickAt(x, y) {
    const inFar = Math.hypot(x - layout.far.cx, y - layout.far.cy) <= layout.far.k * 6 + 3;
    const view = inFar ? layout.far : layout.near;
    return diagram.diagramPick(plan, x - view.cx, y - view.cy, view.k);
  }
  on(back, 'click', () => finish('back'));
  on(drawn.svg, 'click', (event) => {
    const id = pickAt(event.clientX, event.clientY);
    if (id) showPanel(id); else if (panel.open) hidePanel();
  });
  on(win, 'keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (panel.open) hidePanel(); else finish('escape');
  }, true);
  say('');
  back.focus?.();
  return {
    root, panel,
    get reason() { return reason; },
    /** As in the 3D view: Back (no animation here) and dispose. */
    close(how = 'back') { finish(how); },
    dispose() { finish('dispose'); },
    showPanel, pickAt,
  };
}
