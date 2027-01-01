// COS-CLIP-02: the cinematic teaser of Living Cosmos, without interface, in 16:9 and 9:16 (explicitly invoked tooling; local).
//
// The method of COS-CLIP-01 (make-clip.mjs): the page is not changed; a virtual clock owns its time; every frame the clock
// steps 1/60 s twice, then the page is captured; one H.264 encode at the end. What differs: one continuous camera move,
// staged here (STYLISATION, as the page's own flights are), for each format its own framing, the same times in both.
//
// What comes from the page: every star at its measured place, its colour and its brightness from the camera's place (the
// page's shader), the Milky Way (the Gaia map), the Sun as a star from Proxima Centauri in its own colour, the light cap of
// the sky from a star (COS-06), the focus blur in flight. What this script does on top, and only here:
//   * it takes the camera of the scene (scene.setCamera) and gives its own pose, and the focus of the flight;
//   * the rings are not drawn; the Milky Way follows the page's own levels (1 in the flat sky of the opening, 0.65 after it,
//     half of that in the sky from a star), eased instead of switched;
//   * at Proxima Centauri what the page switches at once when it enters a sky (the star the camera stands in, the light cap,
//     the Sun as a star) is eased: the star fades as the camera goes into it, the cap comes down slowly, and the Sun takes its
//     colour while it is behind the camera (checked: off screen at that moment, or the run stops);
//   * the whole interface is hidden; the only texts are the few words of the clip, and the name "Sun" next to the Sun.
//
//   node tools/cosmos-clip/make-teaser.mjs --format 16x9|9x16              all the frames, then one H.264 encode
//   node tools/cosmos-clip/make-teaser.mjs --format 9x16 --keys 2,9,18     only these seconds (to look at), no encode
//   node tools/cosmos-clip/make-teaser.mjs --format 16x9 --plan            the path: distances, the Sun on screen, the nearest stars
//   node tools/cosmos-clip/make-teaser.mjs --format 16x9 --encode-only     the encode of frames already made
// Output: exports/clips/living-cosmos-teaser-<format>.mp4 (not versioned); never overwritten.
import fs from 'node:fs'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { serve, openEdge } from './make-clip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2); const flag = (name) => argv.includes(`--${name}`);
const option = (name, fallback) => { const k = argv.indexOf(`--${name}`); return k >= 0 && argv[k + 1] ? argv[k + 1] : fallback; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const FPS = 30; const SUBSTEPS = 2;
const PORT = Number(option('port', 8797));

// ---- The two formats: the same times, each its own framing and type size. Safe zones of the vertical one (Reels): no text in
// the first 250 px from the top nor in the last 420 px from the bottom.
const FORMATS = {
  '16x9': { w: 1920, h: 1080, safe: null,
    fovA: 56, fovB: 50, fovEnd: 42, el0: 9, el1: 30, azSwing: 26, pan: 0.22, r0: 0.03, r1: 10, passAxis: 'sideways', passDeg: 34, endDrift: 2.5, sunY: 0.2 },
  '9x16': { w: 1080, h: 1920, safe: { top: 250, bottom: 420 },
    fovA: 74, fovB: 68, fovEnd: 56, el0: 12, el1: 36, azSwing: 14, pan: 0.10, r0: 0.03, r1: 10, passAxis: 'vertical', passDeg: 34, endDrift: 1.5, sunY: 0.27 },
};
const FORMAT = option('format', '16x9'); const F = FORMATS[FORMAT];
if (!F) throw new Error(`--format 16x9 or 9x16, not ${FORMAT}`);
const OUT = path.resolve(ROOT, option('out', 'exports/clips')); const NAME = `living-cosmos-teaser-${FORMAT}`;
const FRAMES = path.join(OUT, `${NAME}-frames`); const KEYS_DIR = path.join(OUT, `${NAME}-keys`); const CLIP = path.join(OUT, `${NAME}.mp4`);
const keys = option('keys', null)?.split(',').map(Number) ?? null;

// ---- The sequence (seconds), the same in both formats: for the music.
export const DURATION = 45;
export const TIMES = Object.freeze({
  rise: [5.0, 14.0], // the camera leaves the Sun and rises (it pans slowly from 0 s)
  flight: [14.0, 30.0], // to Proxima Centauri, eased in and out
  into: [28.5, 32.5], // the last 0.1 pc, into the star, over the end of the flight; the star fades meanwhile
  hostFade: [29.4, 31.8],
  cap: [29.5, 32.5], // the light cap of the sky from a star comes down
  sunStar: 29.0, // the Sun takes its colour as a star (behind the camera)
  turn: [29.6, 37.6], // the camera turns to the Sun
  skyCalm: [5.0, 14.0], skyStar: [29.5, 35.5],
});
const TEXTS = {
  title: { in: [1.0, 2.6], out: [4.6, 5.8], text: 'Living Cosmos' },
  line1: { in: [6.8, 7.8], out: [12.4, 13.4], text: '304,176 real stars.<br class="tz-break"> Each where it was measured.' },
  count: { in: [14.6, 15.4], out: [29.0, 29.8] },
  sun: { in: [36.0, 37.0], out: [40.0, 40.8] },
  line2: { in: [35.0, 36.0], out: [39.0, 39.8], text: 'From here, our Sun is just another star.' },
  dim: { in: [40.0, 41.2], to: 0.55 },
  card: { h1: [40.3, 41.3], soon: [40.9, 41.9], small: [41.5, 42.5] },
};
const CARD_HTML = `<h1>Living Cosmos</h1><p class="soon">Coming soon · luminomorphism.ro</p>
  <p class="small first"><span>No AI-generated imagery</span> · <span>every star from real measurements</span></p>
  <p class="small"><span>Data: ESA/Gaia/DPAC</span> · <span>Hipparcos: ESA</span> · <span>Milky Way: ESA/Gaia/DPAC, A. Moitinho</span> · <span>NASA Exoplanet Archive</span></p>`;

// ---- Pure: vectors, eases, the camera.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoother = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
const ease = (u) => u * u * (3 - 2 * u);
const add = (a, b) => a.map((v, k) => v + b[k]); const sub = (a, b) => a.map((v, k) => v - b[k]); const mul = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const len = (a) => Math.sqrt(dot(a, a)); const unit = (a) => mul(a, 1 / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dirOf = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
const rad = (deg) => (deg * Math.PI) / 180;
const rotate = (v, axis, angle) => { const k = unit(axis); const c = Math.cos(angle); const s = Math.sin(angle); return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))); };
function slerp(a, b, t) {
  const w = Math.acos(Math.min(1, Math.max(-1, dot(a, b)))); if (w < 1e-6) return [...b];
  return unit(add(mul(a, Math.sin((1 - t) * w) / Math.sin(w)), mul(b, Math.sin(t * w) / Math.sin(w))));
}
const Z = [0, 0, 1];

/** The fixed points of the path, from the place of Proxima Centauri (pc) and how near the page stops at it. */
export function pathOf(P, arrive, f = F) {
  const d = unit(P); const azP = Math.atan2(d[1], d[0]);
  const C1 = mul(dirOf(azP + Math.PI + rad(f.azSwing), rad(f.el1)), f.r1);
  const s0 = unit(sub(C1, P));
  const axis = f.passAxis === 'sideways' ? Z : cross(s0, Z); // 16:9: the path bends sideways, the Sun passes beside; 9:16: it bends in the vertical plane, the Sun passes below
  const s1 = rotate(s0, axis, rad(f.passDeg));
  const side = unit(cross(Z, d)); // to the left of the way to Proxima
  return { P, d, azP, C1, s0, s1, side, L0: len(sub(C1, P)), arrive };
}

/** From looking along `a` to looking at the Sun from Proxima Centauri, the Sun at the height sunY of the picture at the end. */
function turnForward(a, t, g, f) {
  const b = unit(mul(g.P, -1)); const lift = Math.atan((0.5 - f.sunY) * 2 * Math.tan(rad(f.fovEnd) / 2));
  const az0 = Math.atan2(a[1], a[0]); const el0 = Math.asin(a[2]); let dAz = Math.atan2(b[1], b[0]) - az0; const el1 = Math.asin(b[2]) - lift;
  while (dAz > Math.PI) dAz -= 2 * Math.PI; while (dAz < -Math.PI) dAz += 2 * Math.PI;
  const q = smoother(TIMES.turn[0], TIMES.turn[1], t); const drift = rad(f.endDrift) * smoother(TIMES.turn[1] - 2, DURATION + 6, t);
  return dirOf(az0 + dAz * q + drift, el0 + (el1 - el0) * q);
}

/** The camera and what the scene shows at t (seconds): pure. */
export function cameraAt(t, g, f = F) {
  const T = TIMES; let position; let forward; let fov; let focus = [1, 0]; let left = null;
  if (t < T.flight[0]) {
    const s = smoother(T.rise[0], T.rise[1], t);
    const r = f.r0 * (f.r1 / f.r0) ** s;
    position = mul(dirOf(g.azP + Math.PI + rad(f.azSwing) * s, rad(f.el0 + (f.el1 - f.el0) * s)), r);
    const pan = f.pan * (1 - smoother(-6, T.flight[0], t)); // already turning at 0 s, still at 14 s
    forward = unit(sub(add(g.P, mul(g.side, pan)), position));
    fov = f.fovA + (f.fovB - f.fovA) * s;
    left = len(sub(g.P, position));
  } else if (t < T.flight[1]) {
    const u = (t - T.flight[0]) / (T.flight[1] - T.flight[0]); const e = smoother(0, 1, u);
    left = g.L0 * (g.arrive / g.L0) ** e * (1 - smoother(T.into[0], T.into[1], t)); const side = slerp(g.s0, g.s1, e);
    position = add(g.P, mul(side, left)); forward = t < T.turn[0] ? mul(side, -1) : turnForward(mul(side, -1), t, g, f); fov = f.fovB;
    focus = [left, 2.5 * Math.sin(Math.PI * u) ** 0.5]; // as the page (FOCUS_BLUR_PX), in focus at the star
  } else {
    left = g.arrive * (1 - smoother(T.into[0], T.into[1], t));
    position = add(g.P, mul(g.s1, left));
    forward = turnForward(mul(g.s1, -1), t, g, f);
    fov = f.fovB + (f.fovEnd - f.fovB) * smoother(T.turn[0] + 3, DURATION + 3, t);
  }
  const sky = 1 + (0.65 - 1) * smoother(T.skyCalm[0], T.skyCalm[1], t) + (0.325 - 0.65) * smoother(T.skyStar[0], T.skyStar[1], t);
  const k = smoother(T.cap[0], T.cap[1], t);
  return {
    position, forward, fov, focus, sky, left,
    host: smoother(T.hostFade[0], T.hostFade[1], t),
    cap: t < T.cap[0] ? null : Math.exp(Math.log(3000) + (Math.log(g.cap) - Math.log(3000)) * k),
    sunStar: t >= T.sunStar,
  };
}

/** Where a point is on screen (CSS px) for a pose, as three.js with the scene's up (z): or null behind. */
export function screenOf(point, cam, w, h) {
  const f = cam.forward; const right = unit(cross(f, Z)); const up = cross(right, f); const v = sub(point, cam.position);
  const depth = dot(v, f); if (depth <= 0) return null; const k = Math.tan(rad(cam.fov) / 2);
  return { x: ((dot(v, right) / (depth * k * (w / h)) + 1) / 2) * w, y: ((1 - dot(v, up) / (depth * k)) / 2) * h };
}

/** What the layer on top shows at t: pure. */
export function overlayAt(t) {
  const shown = (x) => ease(clamp01((t - x.in[0]) / (x.in[1] - x.in[0]))) * (1 - ease(clamp01((t - x.out[0]) / (x.out[1] - x.out[0]))));
  const up = ([a, b]) => ease(clamp01((t - a) / (b - a)));
  return {
    title: shown(TEXTS.title), line1: shown(TEXTS.line1), count: shown(TEXTS.count), sun: shown(TEXTS.sun), line2: shown(TEXTS.line2),
    dim: TEXTS.dim.to * up(TEXTS.dim.in), h1: up(TEXTS.card.h1), soon: up(TEXTS.card.soon), small: up(TEXTS.card.small),
  };
}

// ---- In the browser before the page: the clock (as make-clip.mjs).
const CLOCK = `(() => {
  let now = 0; let id = 0; const queue = new Map(); const started = new WeakMap();
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  window.requestAnimationFrame = (cb) => { id += 1; queue.set(id, cb); return id; };
  window.cancelAnimationFrame = (n) => { queue.delete(n); };
  const animations = () => { for (const a of document.getAnimations()) { if (!started.has(a)) { started.set(a, now); a.pause(); } a.currentTime = now - started.get(a); } };
  window.__clipClock = {
    get now() { return now; }, get pending() { return queue.size; },
    tick(ms) { now += ms; const run = [...queue.values()]; queue.clear(); for (const cb of run) cb(now); animations(); },
  };
})();`;
const big = F.h > F.w;
const LAYER_CSS = `
body > *:not(#cosmosStage):not(#tz), body > *:not(#cosmosStage):not(#tz) * { visibility: hidden !important; transition: none !important; } /* the labels set their own visibility; a transition (.cosmos-ui, 0.6 s) would outlast !important */
#tz { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #eef1ff; }
#tz p, #tz h1 { margin: 0; }
#tzDim { position: absolute; inset: 0; background: #05060e; opacity: 0; }
.tz-glow { text-shadow: 0 0 30px #05060e, 0 0 12px #05060e, 0 0 4px #05060e; }
#tzTitle { position: absolute; left: 0; right: 0; top: ${big ? 760 : 400}px; text-align: center; font-size: ${big ? 124 : 104}px; font-weight: 200; letter-spacing: 0.06em; opacity: 0; }
.tz-line { position: absolute; left: ${big ? 90 : 0}px; right: ${big ? 90 : 0}px; text-align: center; font-size: ${big ? 52 : 38}px; font-weight: 300; line-height: 1.32; letter-spacing: 0.01em; opacity: 0; }
#tzLine1 { top: ${big ? 420 : 870}px; } #tzLine2 { top: ${big ? 1180 : 806}px; } /* where the Sun is not at that moment */
#tzCount { position: absolute; left: 0; right: 0; top: ${big ? 330 : 930}px; text-align: center; font-size: ${big ? 30 : 21}px; font-weight: 300; letter-spacing: 0.06em; color: #c9cde8; opacity: 0; }
#tzCount b { font-weight: 400; color: #eef1ff; font-variant-numeric: tabular-nums; }
#tzSun { position: absolute; left: 0; top: 0; font-size: ${big ? 32 : 22}px; font-weight: 400; letter-spacing: 0.06em; opacity: 0; white-space: nowrap; }
#tzCard { position: absolute; left: ${big ? 70 : 0}px; right: ${big ? 70 : 0}px; top: ${big ? 760 : 330}px; text-align: center; }
#tzCard h1 { font-size: ${big ? 124 : 104}px; font-weight: 200; letter-spacing: 0.06em; opacity: 0; }
#tzCard .soon { margin-top: ${big ? 30 : 22}px; font-size: ${big ? 40 : 32}px; font-weight: 300; letter-spacing: 0.07em; color: #67e8f9; opacity: 0; }
#tzCard .small { margin-top: ${big ? 16 : 10}px; font-size: ${big ? 27 : 18}px; font-weight: 300; line-height: 1.45; letter-spacing: 0.02em; color: #a9afd0; opacity: 0; }
#tzCard .small.first { margin-top: ${big ? 120 : 70}px; color: #d4d8f0; }
#tzCard .small span { white-space: nowrap; }
.tz-break { display: ${big ? 'inline' : 'none'}; }`;
const LAYER = `(() => {
  const style = document.createElement('style'); style.textContent = ${JSON.stringify(LAYER_CSS)}; document.head.append(style);
  const layer = document.createElement('div'); layer.id = 'tz'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div id="tzDim"></div><h1 id="tzTitle" class="tz-glow">' + ${JSON.stringify(TEXTS.title.text)} + '</h1>'
    + '<p id="tzLine1" class="tz-line tz-glow">' + ${JSON.stringify(TEXTS.line1.text)} + '</p><p id="tzLine2" class="tz-line tz-glow">' + ${JSON.stringify(TEXTS.line2.text)} + '</p>'
    + '<p id="tzCount" class="tz-glow"></p><p id="tzSun" class="tz-glow">Sun</p><div id="tzCard" class="tz-glow">' + ${JSON.stringify(CARD_HTML)} + '</div>';
  document.body.append(layer);
  const $ = (id) => document.getElementById(id); const A = window.LUMINOMORPHISM_COSMOS; const sc = A.scene; const T = window.__teaser;
  const own = { setCamera: sc.setCamera, setFocus: sc.setFocus, setRings: sc.setRings, setSkyShown: sc.setSkyShown };
  let pose = null; let sunStar = false;
  sc.setCamera = (c) => own.setCamera(pose ? { position: pose.position, forward: pose.forward, fovDeg: pose.fov, shiftY: 0 } : c);
  sc.setFocus = (d, b) => own.setFocus(...(pose ? pose.focus : [d, b]));
  sc.setRings = (r) => own.setRings(r.map(() => 0));
  sc.setSkyShown = (v) => own.setSkyShown(pose ? pose.sky : v);
  const small = [...document.querySelectorAll('#tzCard .small')];
  const texts = ['tzTitle', 'tzLine1', 'tzLine2', 'tzCount', 'tzSun', 'tzCard'];
  window.__teaserStep = (poses, ms, o) => {
    const notes = {};
    for (const p of poses) {
      if (p.sunStar !== sunStar) { const at = sc.project(0, 0, 0); notes.sunSwitch = at; sc.setSunAsStar(p.sunStar ? T.sunColour : null); sunStar = p.sunStar; }
      pose = p; sc.setHostStar(p.host > 0 ? T.proxima : -1, p.host); sc.setLightCap(p.cap);
      A.redraw(); window.__clipClock.tick(ms);
    }
    const last = poses[poses.length - 1];
    if (last) $('tzCount').innerHTML = '<b>' + T.ly(last.left) + '</b> light-years to Proxima Centauri';
    $('tzTitle').style.opacity = o.title.toFixed(4); $('tzLine1').style.opacity = o.line1.toFixed(4); $('tzLine2').style.opacity = o.line2.toFixed(4);
    $('tzCount').style.opacity = o.count.toFixed(4); $('tzDim').style.opacity = o.dim.toFixed(4);
    $('tzCard').firstElementChild.style.opacity = o.h1.toFixed(4); $('tzCard').children[1].style.opacity = o.soon.toFixed(4); small.forEach((el) => { el.style.opacity = o.small.toFixed(4); });
    const sun = sc.project(0, 0, 0); const label = $('tzSun');
    if (sun) label.style.transform = 'translate(' + (sun.x + ${big ? 22 : 15}).toFixed(1) + 'px, ' + (sun.y - ${big ? 52 : 36}).toFixed(1) + 'px)';
    label.style.opacity = (sun ? o.sun : 0).toFixed(4);
    const boxes = {};
    for (const id of texts) { const el = $(id); const shown = id === 'tzCard' ? Math.max(o.h1, o.soon, o.small) : Number(el.style.opacity); if (shown > 0.001) { const r = el.getBoundingClientRect(); boxes[id] = [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; } }
    return { sun, boxes, notes };
  };
  return 1;
})()`;

// ---- The page, ready: the full set, the map, the names; the opening ended at once; the constants of the path.
const A = 'window.LUMINOMORPHISM_COSMOS';
async function openPage(b) {
  await b.send('Runtime.enable'); await b.send('Network.enable'); await b.send('Page.enable');
  await b.send('Emulation.setDeviceMetricsOverride', { width: F.w, height: F.h, deviceScaleFactor: 1, mobile: false });
  await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await b.send('Page.bringToFront');
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
  await b.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/living-cosmos-v1.html` });
  const from = Date.now(); while (!(await b.ev(`Boolean(${A} && window.__clipClock.pending)`).catch(() => false))) { if (Date.now() - from > 60000) throw new Error('the page did not start'); await sleep(10); }
  await b.ev('(window.__clipClock.tick(0), 1)');
  await b.ev(`${A}.loaded.then(() => 1)`);
  await b.ev(`(${A}.opening.skip(), 1)`);
  for (let k = 0; k < 180; k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)'); // 3 s: the stars of 100 pc and the map faded in
  return b.ev(`(async () => {
    const app = ${A}; const meta = await (await fetch('/assets/cosmos/cosmos-meta.json')).json();
    const [data, colour, scene, travel, sky, star] = await Promise.all(['cosmos-data', 'cosmos-colour', 'cosmos-scene', 'cosmos-travel', 'cosmos-sky-view', 'cosmos-star'].map((m) => import('/src/cosmos/' + m + '.js')));
    const proxima = 0; app.choose(proxima); const p = app.chosen.star; const title = app.chosen.facts.title;
    app.choose(1); const alpha = { title: app.chosen.facts.title, source: app.chosen.star.source }; app.choose(2); const beta = { title: app.chosen.facts.title, source: app.chosen.star.source }; app.choose(null);
    window.__teaser = { proxima, sunColour: colour.starColour(data.relationTeff(meta.temperature.relation.points, meta.sun.bpRp)), ly: star.formatLightYears };
    return { P: [p.x, p.y, p.z], absG: p.absG, title, source: p.source, arrive: travel.arrivalDistance(p.absG), cap: scene.displayLight(sky.SKY_VIEW.capMag), alpha, beta,
      stars: document.getElementById('cosmosCount').textContent, webgl2: document.getElementById('cosmosStage').getContext('webgl2') !== null,
      inter: document.fonts.check('40px Inter'), sunMag: sky.sunMagnitudeFrom([p.x, p.y, p.z], meta.sun.absG) };
  })()`);
}

async function withPage(run) {
  const profile = path.join(OUT, 'work', `edge-${Date.now()}`); fs.mkdirSync(profile, { recursive: true });
  const { server, served } = await serve(); const b = await openEdge(profile, { width: F.w, height: F.h }); const report = { format: FORMAT, keys };
  try {
    report.page = await openPage(b);
    if (report.page.title !== 'Proxima Centauri') throw new Error(`star 0 is ${report.page.title}`);
    await run(b, report);
  } finally {
    report.errors = b.log.errors; report.console = b.log.console; report.external = b.log.external; report.requests = served.length;
    b.close(); server.close();
    for (let i = 0; i < 20; i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); } }
  }
  return report;
}

/** --plan: the path, second by second; the nearest star to the camera (from the loaded set). */
async function plan() {
  const report = await withPage(async (b, r) => {
    const g = pathOf(r.page.P, r.page.arrive); r.path = { C1: g.C1, L0: g.L0, arrive: g.arrive };
    const times = Array.from({ length: DURATION * 2 + 1 }, (_, k) => k / 2);
    const cams = times.map((t) => cameraAt(t, { ...g, cap: r.page.cap }));
    const nearest = await b.ev(`(async () => {
      const meta = await (await fetch('/assets/cosmos/cosmos-meta.json')).json(); const { createCosmosData } = await import('/src/cosmos/cosmos-data.js');
      const d = createCosmosData(meta, await (await fetch('/assets/cosmos/stars-100pc.bin')).arrayBuffer(), null, 'stars-100pc'); const p = d.positions; const n = d.starCount();
      return ${JSON.stringify(cams.map((c) => c.position))}.map(([x, y, z]) => { let best = 1e9; let at = -1; for (let i = 1; i < n; i += 1) { const dx = p[i * 3] - x; const dy = p[i * 3 + 1] - y; const dz = p[i * 3 + 2] - z; const q = dx * dx + dy * dy + dz * dz; if (q < best) { best = q; at = i; } } return [at, Math.sqrt(best)]; });
    })()`);
    r.rows = times.map((t, k) => { const c = cams[k]; const s = screenOf([0, 0, 0], c, F.w, F.h); const p = screenOf(r.page.P, c, F.w, F.h);
      return [t, +len(c.position).toFixed(3), c.left === null ? null : +c.left.toFixed(3), s && [Math.round(s.x), Math.round(s.y)], p && [Math.round(p.x), Math.round(p.y)], nearest[k][0], +nearest[k][1].toFixed(3), +c.fov.toFixed(1)]; });
  });
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `${NAME}.plan.json`), `${JSON.stringify(report, null, 1)}\n`);
  console.log(`plan: ${path.relative(ROOT, path.join(OUT, `${NAME}.plan.json`))}; rows: t, |camera| pc, to Proxima pc, Sun xy, Proxima xy, nearest star, its distance pc, fov`);
  for (const row of report.rows) console.log(JSON.stringify(row));
  console.log(JSON.stringify({ errors: report.errors, console: report.console, external: report.external }));
}

async function render() {
  if (!keys && fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const dir = keys ? KEYS_DIR : FRAMES;
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${path.relative(ROOT, dir)} is not empty: it is not overwritten (move it away first)`);
  fs.mkdirSync(dir, { recursive: true });
  const report = await withPage(async (b, r) => {
    const g = { ...pathOf(r.page.P, r.page.arrive), cap: r.page.cap }; r.frames = 0; r.safe = []; r.sunLabel = [];
    await b.ev(LAYER); await b.ev('document.fonts.ready.then(() => 1)');
    const total = DURATION * FPS; const started = Date.now();
    for (let f = 0; f < total; f += 1) {
      const t = f / FPS;
      const poses = Array.from({ length: SUBSTEPS }, (_, k) => cameraAt(t + (k + 1) / (FPS * SUBSTEPS), g));
      const o = overlayAt(t);
      const back = await b.ev(`window.__teaserStep(${JSON.stringify(poses)}, ${1000 / (FPS * SUBSTEPS)}, ${JSON.stringify(o)})`);
      if (back.notes.sunSwitch !== undefined) {
        const s = back.notes.sunSwitch; r.sunSwitch = { t, at: s };
        if (s && s.x > -120 && s.x < F.w + 120 && s.y > -120 && s.y < F.h + 120) throw new Error(`the Sun is on screen (${Math.round(s.x)}, ${Math.round(s.y)}) when it takes its colour at ${t} s`);
      }
      if (F.safe) for (const [id, box] of Object.entries(back.boxes)) if (box[1] < F.safe.top || box[3] > F.h - F.safe.bottom) r.safe.push({ t, id, box });
      if (o.sun > 0.001 && back.sun) r.sunLabel.push([+t.toFixed(2), Math.round(back.sun.x), Math.round(back.sun.y)]);
      const wanted = keys ? keys.some((s) => Math.round(s * FPS) === f) : true;
      if (wanted) {
        const shot = await b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: !keys });
        fs.writeFileSync(keys ? path.join(dir, `t-${t.toFixed(2).padStart(5, '0')}.png`) : path.join(dir, `${String(f).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64'));
        r.frames += 1;
      }
      if (f % 150 === 0) console.log(`frame ${f}/${total} t=${t.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s elapsed`);
    }
    r.sunLabel = r.sunLabel.filter((_, k, all) => k === 0 || k === all.length - 1 || k % 15 === 0);
  });
  fs.writeFileSync(path.join(OUT, `${NAME}${keys ? '-keys' : ''}.report.json`), `${JSON.stringify(report, null, 1)}\n`);
  console.log(JSON.stringify({ frames: report.frames, page: report.page, sunSwitch: report.sunSwitch, safe: report.safe.length, errors: report.errors, console: report.console, external: report.external }));
  if (report.safe.length) throw new Error(`${report.safe.length} frames with text outside the safe zone; see the report`);
}

function encode() {
  if (fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const count = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.png')).length;
  if (count !== DURATION * FPS) throw new Error(`${count} frames in ${path.relative(ROOT, FRAMES)}, ${DURATION * FPS} expected`);
  const result = spawnSync('ffmpeg', ['-hide_banner', '-y', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.png'),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', '-an', CLIP], { encoding: 'utf8' });
  fs.writeFileSync(path.join(OUT, `${NAME}.ffmpeg.log`), `${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (result.status !== 0) throw new Error(`ffmpeg failed (${result.status}); see ${path.relative(ROOT, path.join(OUT, `${NAME}.ffmpeg.log`))}`);
  console.log(`encoded ${path.relative(ROOT, CLIP)} (${fs.statSync(CLIP).size} bytes)`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    if (flag('plan')) await plan();
    else {
      if (!flag('encode-only')) await render();
      if (!keys && !flag('no-encode')) encode();
    }
  } catch (error) { console.error(error.stack ?? error); process.exitCode = 1; }
}
