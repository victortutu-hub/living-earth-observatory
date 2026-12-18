// INS-02: "Inside the Sun", the controller: entering (the explosion), the exploded view, leaving (back onto the disc),
// Skip, Esc, the session (full explosion once per session, then the short one) and the watchdog.
// Imported dynamically by sun-app.js at the click on "Inside the Sun" (?interior=1 only); it loads the scene
// (three.js) and the interior data then, never when the page loads.
//
// The page underneath is never redrawn or changed by the interior: the scene is an overlay, transparent at t = 0, so
// the way back ends exactly on the view the page had (same scale, centre and P, 0 px), and the panel (instrument, C2,
// regions) is left as it was.
//
// Reused from the flight (src/gateway/sun-flight-path.js, imported as exported, not changed): the watchdog's verdict
// and limits (FLIGHT_WATCHDOG: first frame 1.5 s, stall 2 s, a hidden tab is not a failure) and the compact HUD width.
//
// INS-03: the observed shells wear the page's own images (sun-interior-observed.js: the same Helioviewer client, its
// cache first, then the proxy). They load after the scene is open and never hold it: a picture that does not come
// leaves its shell plain, "not loaded". Each observed label says how its image is laid on, the instrument, the
// observation time and its age; the HUD says the observations are not simultaneous.
//
// INS-02b: a colour legend under the HUD (drawn with the scene's legendColours, the same function as the shells) and
// the r0 / r1 marks (R☉) on the solid faces of the cut.
//
// Requests: src/sun/data/sun-interior.json through the shared request runtime (no persistent cache: a versioned static
// asset of this repository); three.js and the scene module by dynamic import (module assets).
import { FLIGHT_WATCHDOG, HUD_COMPACT_MAX_WIDTH, watchdogVerdict } from '../gateway/sun-flight-path.js';
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { NON_PERSISTENT_CACHE } from '../core/sky/sky-assets.js';
import { createSunInteriorModel } from './sun-interior-model.js';
import { createHelioviewerClient, sunProxyBase } from './helioviewer-client.js';
import { createObservedLoader, observedLine, pageScene } from './sun-interior-observed.js';
import { FAR_SIDE_NOTE, OBSERVED_MODE_LABEL } from './sun-interior-projection.js';

/** ms: the explosion the first time in the session, then the short one; the way back (Skip ends it at once). */
export const INTERIOR_TIMING = Object.freeze({ fullMs: 4000, shortMs: 1500, exitMs: 2000 });
export const INTERIOR_SESSION_KEY = 'lumi:sun-interior:full-seen';
export const INTERIOR_LOAD_TIMEOUT_MS = 15_000;
export const INTERIOR_HUD_TEXT = 'spacing not to scale · colours: temperature scale (stylisation)';
export const INTERIOR_OBSERVED_NOTE = 'observations not simultaneous';

/** The page's images for the observed shells: its Helioviewer client kind, through the proxy only, its cache first. */
export function defaultObserve({ doc, win, compact, signal }) {
  const client = createHelioviewerClient({ base: sunProxyBase(win.location) });
  const scene = pageScene(doc);
  const loader = createObservedLoader({ client, scene, compact, signal, makeCanvas: (n) => Object.assign(doc.createElement('canvas'), { width: n, height: n }) });
  return { scene, loader, done: () => client.storeInBackground(), dispose: () => client.dispose() };
}

export const INTERIOR_DATA_URL = new URL('./data/sun-interior.json', import.meta.url).href;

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
  loadScene = () => import('./sun-interior-scene.js'), loadData = loadInteriorData,
  storage = globalThis.sessionStorage, now = () => win.performance.now(), bloom = null, observe = defaultObserve,
} = {}) {
  const say = (text) => { if (note) note.textContent = text; };
  const controller = new AbortController();
  let loadTimer = 0;
  const loading = Promise.all([loadScene(), loadData({ signal: controller.signal })]);
  const timeout = new Promise((_, reject) => { loadTimer = win.setTimeout(() => reject(new Error('the interior did not load in time')), INTERIOR_LOAD_TIMEOUT_MS); });
  let sceneModule; let data;
  try {
    [sceneModule, data] = await Promise.race([loading, timeout]);
  } finally {
    win.clearTimeout(loadTimer);
  }
  const model = createSunInteriorModel(data);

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
  rows.forEach((row) => {
    const line = doc.createElement('div');
    line.className = 'sun-interior-hud-row';
    row.forEach(([kind, text]) => {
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
    });
    hud.append(line);
  });
  const LEGEND_W = (win.innerWidth || 1024) <= HUD_COMPACT_MAX_WIDTH ? 150 : 190;
  const bar2d = doc.createElement('canvas');
  bar2d.className = 'sun-interior-legend-bar';
  bar2d.width = LEGEND_W; bar2d.height = 8;
  bar2d.style.cssText = `display:block;width:${LEGEND_W}px;height:8px;border-radius:1px;`;
  const ctx = bar2d.getContext?.('2d') || null;
  if (ctx) sceneModule.legendColours(LEGEND_W).forEach((c, i) => { ctx.fillStyle = `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`; ctx.fillRect(i, 0, 1, 8); });
  const ticks = doc.createElement('div');
  ticks.style.cssText = `position:relative;width:${LEGEND_W}px;height:13px;color:#c9d6e2;`;
  sceneModule.LEGEND_TICKS.forEach(([tK, text]) => {
    const tick = doc.createElement('span');
    const x = Math.round(sceneModule.scalePosition(tK) * LEGEND_W);
    tick.dataset.tK = String(tK);
    tick.style.cssText = `position:absolute;top:0;left:${x}px;transform:translateX(-50%);white-space:nowrap;border-left:1px solid rgba(227,238,246,0.7);padding-left:2px;height:12px;line-height:13px;`;
    tick.textContent = text;
    ticks.append(tick);
  });
  const caption = doc.createElement('div');
  caption.style.cssText = 'color:#b8c8d6;white-space:nowrap;';
  caption.textContent = sceneModule.LEGEND_TEXT;
  legend.append(bar2d, ticks, caption);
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
    try { scene?.dispose(); } catch (_) { /* the context may already be lost */ }
    root.remove();
    if (how === 'watchdog') say('The interior view stopped responding; back on the disc.');
    else if (how === 'error') say('The interior view failed; back on the disc.');
    else say('');
    onClosed(how);
  }

  try {
    scene = sceneModule.createSunInteriorScene({ host: root, model, profileRadii: data.profile.points.map((p) => p[0]), disc: disc(), bloom: bloom ?? wantsBloom(win) });
  } catch (error) {
    win.console?.warn?.('[Living Sun] The interior scene could not start.', error);
    finish('error');
    return { close() {}, dispose() {}, root, timeline, get reason() { return reason; } };
  }
  root.dataset.bloom = String(scene.bloom);
  // INS-03: the observed images, after the scene is up; never awaited by it.
  const observedNodes = new Map();
  const observedState = {};
  let observed = null;
  function startObserved() {
    try { observed = observe({ doc, win, compact, signal: controller.signal }); } catch (_) { observed = null; }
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
      root.dataset.observed = JSON.stringify(observedState);
      const node = observedNodes.get(id);
      if (node) node.textContent = observedLine({ ...result, status }, { now: Date.now(), ...at });
    }))).then(() => { if (!closed) observed?.done?.(); });
  }
  // Narrow screens: the row in the right half, the labels in the left one.
  const fitMargins = () => {
    legend.style.top = `${12 + (hud.offsetHeight || 40) + 6}px`;
    scene.setMargins({
      top: 12 + (hud.offsetHeight || 40) + 6 + (legend.offsetHeight || 40) + 14, bottom: (bar.offsetHeight || back.offsetHeight || 30) + 34,
      left: compact ? Math.round((win.innerWidth || 390) * 0.5) : 24, right: compact ? 14 : 24,
    });
  };
  fitMargins();

  const labelNodes = scene.plan.map((s) => {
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

  startObserved();

  // Each label beside its shell, across the axis of the row (alternately on each side), kept inside the screen.
  function placeLabels(t) {
    const show = Math.min(1, Math.max(0, (t - 0.82) / 0.18));
    const boxes = scene.shellsOnScreen();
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
    // Evidence (as the flight's data-*): the shells on screen, CSS px [id, x, y, r].
    if (t >= 1) root.dataset.shells = JSON.stringify(boxes.map((b) => [b.id, Math.round(b.x), Math.round(b.y), Math.round(b.r)]));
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
    raf = win.requestAnimationFrame(frame);
  }

  function goBack(how) {
    if (closed) return;
    reason = how;
    scene.setDisc(disc()); // the page's disc as it is now: the way back ends on it
    const state = timeline.back(now());
    if (state.phase === 'closed') finish(how);
  }
  function doSkip() {
    const state = timeline.skip();
    if (state.phase === 'closed') finish(reason || 'skip');
  }

  on(skip, 'click', doSkip);
  on(back, 'click', () => goBack('back'));
  on(win, 'keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (timeline.state.phase === 'exit') doSkip();
    else goBack('escape');
  }, true);
  let drag = null;
  on(root, 'pointerdown', (event) => {
    if (event.target !== root && event.target !== scene.canvas) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    root.setPointerCapture?.(event.pointerId);
  });
  on(root, 'pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId || timeline.state.phase !== 'open') return;
    scene.rotateBy((event.clientX - drag.x) * 0.004, (event.clientY - drag.y) * 0.004);
    drag.x = event.clientX; drag.y = event.clientY;
  });
  const endDrag = (event) => { if (drag && drag.id === event.pointerId) drag = null; };
  on(root, 'pointerup', endDrag);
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
    /** Back to the disc (animated), as the button does. */
    close(how = 'back') { goBack(how); },
    /** At once, nothing animated (the page is leaving). */
    dispose() { finish('dispose'); },
  };
}
