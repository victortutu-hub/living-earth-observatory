// COS-CLIP-01: the preview clip of Living Cosmos, frame by frame (explicitly invoked tooling; local, nothing is uploaded).
//
// The page is not changed and has no clip mode: its time comes only from requestAnimationFrame(now), performance.now() and
// its CSS transitions, so this script owns all three in the browser (a virtual clock injected before the page loads; the
// CSS animations paused and set to the same clock). Every frame of the clip: the clock steps 1/60 s twice (the page runs
// as at 60 Hz, so it keeps its focus blur in flight), then the whole page (canvas and interface) is captured. Nothing is
// recorded in real time. The camera moves only through the page's own API and controls (clicks, typing, Enter).
//
// Added on top of the page by this script, and only here: the title, the one-line subtitles, the closing card, the fades
// through the page's ground colour (#05060e), and the Skip button hidden (it stays in the page). Fonts and colours: the
// platform's (Inter, #05060e, #eef1ff, cyan #67e8f9).
//
//   node tools/cosmos-clip/make-clip.mjs                  all the frames, then one H.264 encode
//   node tools/cosmos-clip/make-clip.mjs --keys 2,9,18    only the frames at these seconds (to look at), no encode
//   node tools/cosmos-clip/make-clip.mjs --no-encode      all the frames, no encode
//   node tools/cosmos-clip/make-clip.mjs --encode-only    the encode of frames already made
// Output: exports/clips/ (not versioned). The finished clip is never overwritten: a second run stops before it starts.
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2); const flag = (name) => argv.includes(`--${name}`);
const option = (name, fallback) => { const k = argv.indexOf(`--${name}`); return k >= 0 && argv[k + 1] ? argv[k + 1] : fallback; };
// COS-CLIP-03: --format 9x16, the same sequence at 1080x1920 (a window of 540x960 CSS px at DPR 2: the page's phone layout).
const FORMAT = option('format', '16x9'); const VERTICAL = FORMAT === '9x16';
if (!['16x9', '9x16'].includes(FORMAT)) throw new Error(`--format 16x9 or 9x16, not ${FORMAT}`);
const FPS = 30; const SUBSTEPS = 2; const W = VERTICAL ? 540 : 1920; const H = VERTICAL ? 960 : 1080; const DPR = VERTICAL ? 2 : 1;
const OUT = path.resolve(ROOT, option('out', 'exports/clips')); const NAME = option('name', VERTICAL ? 'living-cosmos-preview-9x16' : 'living-cosmos-preview');
const FRAMES = path.join(OUT, `${NAME}-frames`); const KEYS_DIR = path.join(OUT, `${NAME}-keys`); const CLIP = path.join(OUT, `${NAME}.mp4`);
const PORT = Number(option('port', 8797)); const EDGE_PORT = Number(option('edge-port', 9483));
const EDGE = option('edge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe');
const keys = option('keys', null)?.split(',').map(Number) ?? null;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---- The sequence (seconds of the clip).
const DURATION = 80;
const OPENING_PREROLL_S = 1.3; // the stars of 100 pc and the Milky Way fade in before frame 0; the camera of the opening stands still until 1.8 s
const STAR_WITHOUT_NAME = 369; // Gaia DR4, no name in cosmos-names.json, 10.2 pc, BP−RP 0.86, M_G 4.86 (close to the Sun's 0.815 / 4.665)
const SUBTITLES = [
  [8.6, 12.8, 'Real stars at their measured places: as the camera leaves the Sun, near stars shift against far ones.'],
  [13.9, 21.8, 'Distance rings at 10, 25, 50 and 100 parsecs, with the stars counted inside each.'],
  [22.3, 26.8, 'Distance uncertainty: each line spans a star’s 16–84 % distance range.'],
  [27.3, 30.9, 'Find a star by name: its panel shows what was measured and what was computed.'],
  [31.3, 39.6, 'The flight to Proxima Centauri, counting down the light-years left.'],
  [40.4, 46.7, 'Stars with known planets, as reported by the NASA Exoplanet Archive.'],
  [47.3, 55.8, 'The same stars by colour and true brightness: the Hertzsprung–Russell diagram.', 'top'], // the diagram fills the lower half
  [56.4, 62.6, 'A Sun-like star 33 light-years away with no name in the data: it is known by its Gaia DR4 number.'],
  [63.5, 70.4, 'The sky from Proxima Centauri: from there the Sun would be a magnitude 0.2 star.'],
];
const TITLE = { in: [0.25, 1.0], out: [3.3, 4.0] };
const CARD = { in: [70.5, 71.2], text: [71.0, 71.7], out: [79.5, 80.0] };
const DIPS = [40.0, 63.0]; // the picture dips to the ground colour (0.25 s out, 0.25 s in) where the page state jumps
// 9:16: at 63.3 s the page enters the sky from Proxima at once (the Sun as a star, the light cap, the bottom sheet "This sky"
// instead of the star's): the dip of 63 s stays dark until 63.35 s, after that switch, and comes back by 63.6 s.
const DIP_HOLD = VERTICAL ? { 63: 0.35 } : {};
const CLOCK_RUNS = (t) => t >= 4 && t < CARD.in[1];
const END = VERTICAL ? CARD.in[0] : DURATION; // 9:16 stops at 70.5 s, on the sky from Proxima, before the closing card
const ROTATIONS = [{ from: 13.5, to: 27.0, deg: 42 }, { from: 40.3, to: 46.9, deg: 16 }, { from: 55.9, to: 62.9, deg: 14 }]; // around the Sun, slow, eased
const SKY_ZOOM = { from: 66.0, to: 70.6, fovFrom: 60, fovTo: 47 }; // a slow narrowing of the field at Proxima, towards the Sun

const CARD_HTML = `
  <h1>Living Cosmos — preview</h1>
  <p class="by">Made by Mihai Victor · luminomorphism.ro</p>
  <div class="body">
    <p>304,176 stars within 100 parsecs, placed where ESA’s Gaia (DR4) measured them;
    the 88 stars that DR4 lacks, most of them bright, from Hipparcos and other published parallaxes.</p>
    <p>Colours from each star’s measured colour index (Gaia BP−RP; B−V for the Hipparcos stars),
    converted to temperature with Mamajek’s mean dwarf sequence; grey-white where it gives none.</p>
    <p>Brightness computed from the camera’s position, compressed for display.</p>
    <p>Exoplanets from the NASA Exoplanet Archive.</p>
    <p>Real-time WebGL2 rendering with three.js; Milky Way from the Gaia EDR3 sky map.</p>
  </div>
  <p class="credits">Data: ESA/Gaia/DPAC (CC BY-NC 3.0 IGO) · Hipparcos: ESA (CC BY-NC 3.0 IGO) · Milky Way: ESA/Gaia/DPAC, A. Moitinho (CC BY-SA 3.0 IGO) · NASA Exoplanet Archive</p>`;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ramp = (t, [a, b]) => clamp01((t - a) / (b - a));
const ease = (u) => u * u * (3 - 2 * u);
const easeInOut = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(u));

/** What the layer on top shows at t: pure. */
export function overlayAt(t) {
  const title = ease(ramp(t, TITLE.in)) * (1 - ease(ramp(t, TITLE.out)));
  let dip = 0; for (const d of DIPS) dip = Math.max(dip, 1 - clamp01((t < d ? d - t : Math.max(0, t - d - (DIP_HOLD[d] ?? 0))) / 0.25));
  const fade = Math.max(dip, ease(ramp(t, CARD.in)));
  const card = ease(ramp(t, CARD.text)) * (1 - ease(ramp(t, CARD.out)));
  const line = SUBTITLES.find(([a, b]) => t >= a && t < b);
  const sub = line ? Math.min(clamp01((t - line[0]) / 0.5), clamp01((line[1] - t) / 0.5)) : 0;
  return { title, fade, card, sub, text: line ? line[2] : '', top: Boolean(line?.[3]) };
}

// ---- In the browser before the page: the clock.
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
// 9:16: the page asks matchMedia('(max-width: 760px), (pointer: coarse)') once, to choose the set of stars; at 540 CSS px it
// would take the phone's 25 pc set (no bloom). Here, and only for that question, the answer is "no": the full 100 pc set,
// as on a desktop; the layout stays the phone's (CSS media queries are not touched).
const SMALL_QUERY = '(max-width: 760px), (pointer: coarse)';
const DESKTOP_SET = `(() => {
  const real = window.matchMedia.bind(window); const no = (media) => ({ matches: false, media, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
  window.matchMedia = (q) => (q === ${JSON.stringify(SMALL_QUERY)} ? no(q) : real(q));
})();`;
const LAYER_CSS = `
#cosmosSkip { visibility: hidden !important; }
#clipLayer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #eef1ff; }
#clipFade { position: absolute; inset: 0; background: #05060e; opacity: 0; }
#clipTitle { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; opacity: 0; text-shadow: 0 0 28px #05060e, 0 0 8px #05060e; }
#clipTitle h1 { margin: 0; font-size: 84px; font-weight: 200; letter-spacing: 0.05em; }
#clipTitle .sub { margin: 18px 0 0; font-size: 26px; font-weight: 300; letter-spacing: 0.08em; color: #c9cde8; }
#clipTitle .tag { margin: 34px 0 0; font-size: 13px; font-weight: 400; letter-spacing: 0.45em; text-transform: uppercase; color: #67e8f9; }
#clipSub { position: absolute; left: 0; right: 0; bottom: 23vh; text-align: center; opacity: 0; }
#clipSub.is-top { top: 42px; bottom: auto; }
#clipSub span { display: inline-block; padding: 7px 16px; background: rgba(5, 6, 14, 0.62); font-size: 19px; font-weight: 300; letter-spacing: 0.02em; line-height: 1.4; color: #eef1ff; }
#clipCard { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 calc(50vw - 560px); opacity: 0; }
#clipCard h1 { margin: 0; font-size: 46px; font-weight: 300; letter-spacing: 0.03em; }
#clipCard .by { margin: 14px 0 0; font-size: 17px; letter-spacing: 0.06em; color: #67e8f9; }
#clipCard .body { margin: 46px 0 0; padding-left: 22px; border-left: 1px solid rgba(103, 232, 249, 0.45); }
#clipCard .body p { margin: 0 0 12px; font-size: 19px; font-weight: 300; line-height: 1.55; color: #eef1ff; }
#clipCard .credits { margin: 40px 0 0; font-size: 13.5px; line-height: 1.6; letter-spacing: 0.01em; color: #8a90b4; }`;
// 9:16 (CSS px, x2 on the video): larger type; the subtitles under the page's tab bar (y 290 px of 1920, in the safe zone of
// Reels and above every bottom sheet); the one of the diagram in its empty upper right corner.
const VERTICAL_CSS = `
#clipTitle h1 { font-size: 54px; } #clipTitle .sub { margin-top: 14px; font-size: 20px; } #clipTitle .tag { margin-top: 26px; font-size: 12px; }
#clipSub { top: 145px; bottom: auto; left: 14px; right: 14px; }
#clipSub span { padding: 6px 12px; font-size: 21px; line-height: 1.36; }
#clipSub.is-top { top: 156px; left: 272px; right: 14px; text-align: left; }
#clipSub.is-top span { font-size: 18px; }`;
// 9:16: the lines of the distance uncertainty, which the page shows and hides at once, come in and go out in 0.3 s.
const VERTICAL_SMOOTH = `(() => {
  const app = window.LUMINOMORPHISM_COSMOS; const sc = app.scene; const own = { setSegments: sc.setSegments, setSegmentsShown: sc.setSegmentsShown };
  const seg = { cur: 0, to: 0, drop: false, shown: 0 };
  sc.setSegments = (positions) => { if (positions) { own.setSegments(positions); seg.cur = 0; seg.to = 1; seg.drop = false; } else { seg.to = 0; seg.drop = true; } };
  sc.setSegmentsShown = (v) => { seg.shown = v; own.setSegmentsShown(v * seg.cur); };
  const tick = window.__clipClock.tick;
  window.__clipClock.tick = (ms) => {
    if (seg.cur !== seg.to) { seg.cur = seg.to > seg.cur ? Math.min(seg.to, seg.cur + ms / 300) : Math.max(seg.to, seg.cur - ms / 300); app.redraw(); }
    else if (seg.drop && seg.cur === 0) { own.setSegments(null); seg.drop = false; }
    tick(ms);
  };
  return 1;
})()`;
const LAYER = (css, card, measure = false) => `(() => {
  const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style);
  const layer = document.createElement('div'); layer.id = 'clipLayer'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div id="clipFade"></div><div id="clipTitle"><h1>Living Cosmos</h1><p class="sub">The Sun among its neighbours</p><p class="tag">preview</p></div><div id="clipSub"><span></span></div><div id="clipCard">' + ${JSON.stringify(card)} + '</div>';
  document.body.append(layer);
  const $ = (id) => document.getElementById(id); const text = $('clipSub').firstElementChild;
  window.__clipStep = (ticks, ms, o, cams) => {
    for (let k = 0; k < ticks; k += 1) { const c = cams[k]; const app = window.LUMINOMORPHISM_COSMOS;
      if (c?.az !== undefined) { app.control.set({ az: c.az }); app.redraw(); }
      if (c?.fovDeg !== undefined && app.sky && !app.sky.entry) { app.sky.look.set({ fovDeg: c.fovDeg }); app.redraw(); }
      window.__clipClock.tick(ms); }
    $('clipTitle').style.opacity = o.title.toFixed(4); $('clipFade').style.opacity = o.fade.toFixed(4); $('clipCard').style.opacity = o.card.toFixed(4);
    if (text.textContent !== o.text) text.textContent = o.text; $('clipSub').style.opacity = o.sub.toFixed(4); $('clipSub').classList.toggle('is-top', o.top);
    if (!${measure}) return null;
    const boxes = []; const box = (name, el) => { const r = el.getBoundingClientRect(); boxes.push([name, Math.round(r.top), Math.round(r.bottom)]); };
    if (o.title > 0.001) for (const el of $('clipTitle').children) box('title', el);
    if (o.sub > 0.001) box('subtitle', text);
    return boxes;
  };
  return 1;
})()`;

// ---- The browser and the files.
export function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.bin': 'application/octet-stream' };
  const served = [];
  const server = http.createServer((req, res) => {
    const file = path.resolve(ROOT, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
    served.push(req.url);
    if (req.method !== 'GET' || !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, body) => { if (error) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body); });
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', () => resolve({ server, served })); });
}

export async function openEdge(profile, size = { width: W, height: H }) {
  const edge = spawn(EDGE, [`--remote-debugging-port=${EDGE_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-extensions',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio',
    `--window-size=${size.width},${size.height}`, '--window-position=0,0', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 150 && !up; i += 1) { try { up = (await fetch(`http://127.0.0.1:${EDGE_PORT}/json/version`)).ok; } catch { await sleep(200); } }
  if (!up) { spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); throw new Error(`Edge did not open its debugging port ${EDGE_PORT}`); }
  const target = await (await fetch(`http://127.0.0.1:${EDGE_PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const waiting = new Map(); const log = { errors: [], console: [], external: [] };
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) { const p = waiting.get(m.id); waiting.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') log.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.console.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    if (m.method === 'Network.requestWillBeSent') { const u = m.params.request.url; if (/^https?:/.test(u) && new URL(u).hostname !== '127.0.0.1') log.external.push(u); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { id += 1; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const close = () => { try { ws.close(); } catch { /* closed already */ } spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); };
  return { send, ev, close, log };
}

// ---- What the hand does, at its second. Each step may wait (real time) for what the page loads; the clock waits with it.
const A = 'window.LUMINOMORPHISM_COSMOS';
function actions(b) {
  const until = async (expression, ms = 60000) => { const from = Date.now(); while (!(await b.ev(expression))) { if (Date.now() - from > ms) throw new Error(`waited too long for ${expression}`); await sleep(40); } };
  const click = (id) => b.ev(`(document.getElementById(${JSON.stringify(id)}).click(), 1)`);
  const key = async (k, code, vk) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }); };
  const list = [
    [22.3, () => click('cosmosShowUncertainty')],
    [26.4, () => click('cosmosShowUncertainty')],
    [27.3, () => click('cosmosSearchOpen')],
    ...[...'Proxima'].map((ch, k) => [27.8 + 0.17 * k, () => b.send('Input.insertText', { text: ch })]),
    [29.5, () => key('Enter', 'Enter', 13)],
    [31.1, () => click('cosmosStarFly')],
    [40.0, async () => { // in the dip: back at the Sun (as Skip does), the star let go, the search field emptied
      await b.ev(`(${A}.flyTo(null), ${A}.travel?.clock.skip(), ${A}.choose(null), (() => { const s = document.getElementById('cosmosSearch'); s.value = ''; s.dispatchEvent(new Event('input')); })(), 1)`);
    }],
    [40.25, () => click('cosmosViewPlanets')],
    [47.2, () => click('cosmosViewHr')],
    [52.6, async () => { await click('cosmosHrBack'); await b.ev('(document.activeElement?.blur(), 1)'); }], // the page focuses the 3D tab; with a mouse no ring would show
    [56.3, async () => { await b.ev(`(${A}.choose(${STAR_WITHOUT_NAME}), 1)`); await until(`${A}.ids && /^Gaia DR4 \\d/.test(document.getElementById('cosmosStarName').textContent)`); }], // its panel stays: no flight
    [63.0, async () => { await b.ev(`(${A}.flyTo(0), ${A}.travel?.clock.skip(), 1)`); }], // in the dip: at Proxima Centauri, as Skip does
    [63.3, () => click('cosmosViewSky')],
  ];
  return list.map(([t, run]) => ({ frame: Math.round(t * FPS), run }));
}
/** Where the hand turns the camera at t (seconds), or nothing. */
function cameraAt(t, base) {
  for (const r of ROTATIONS) if (t >= r.from && t <= r.to + 0.05) return base[r.from] === undefined ? null : { az: base[r.from] + (r.deg * Math.PI / 180) * easeInOut((t - r.from) / (r.to - r.from)) };
  if (t >= SKY_ZOOM.from && t <= SKY_ZOOM.to) return { fovDeg: SKY_ZOOM.fovFrom + (SKY_ZOOM.fovTo - SKY_ZOOM.fovFrom) * easeInOut((t - SKY_ZOOM.from) / (SKY_ZOOM.to - SKY_ZOOM.from)) };
  return null;
}

async function render() {
  if (!keys && fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const dir = keys ? KEYS_DIR : FRAMES;
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${path.relative(ROOT, dir)} is not empty: it is not overwritten (move it away first)`);
  fs.mkdirSync(dir, { recursive: true });
  const profile = path.join(OUT, 'work', `edge-${Date.now()}`); fs.mkdirSync(profile, { recursive: true });
  const { server, served } = await serve(); const b = await openEdge(profile); const report = { keys, frames: 0 };
  try {
    await b.send('Runtime.enable'); await b.send('Network.enable'); await b.send('Page.enable');
    await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
    await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await b.send('Page.bringToFront');
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
    if (VERTICAL) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP_SET });
    await b.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/living-cosmos-v1.html` });
    const from = Date.now(); while (!(await b.ev(`Boolean(${A} && window.__clipClock.pending)`).catch(() => false))) { if (Date.now() - from > 60000) throw new Error('the page did not start'); await sleep(10); }
    await b.ev('(window.__clipClock.tick(0), 1)'); // the first picture at once: the guard of the opening (1.5 s, real time) is called off
    await b.ev(`${A}.loaded.then(() => 1)`);
    report.page = await b.ev(`({ scene: ${A}.scene.info, opening: ${A}.opening.mode, stars: document.getElementById('cosmosCount').textContent, webgl2: document.getElementById('cosmosStage').getContext('webgl2') !== null })`);
    if (report.page.opening !== 'full') throw new Error(`the opening is ${report.page.opening}, not full`);
    if (report.page.stars !== '304,176') throw new Error(`${report.page.stars} stars, not the full set of 304,176`);
    for (let k = 0; k < OPENING_PREROLL_S * 60; k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)');
    await b.ev(LAYER(VERTICAL ? LAYER_CSS + VERTICAL_CSS : LAYER_CSS, CARD_HTML, VERTICAL));
    if (VERTICAL) await b.ev(VERTICAL_SMOOTH);
    report.safe = [];
    await b.ev(`document.fonts.ready.then(() => 1)`);
    const todo = actions(b); const base = {}; const total = Math.round(END * FPS); const started = Date.now();
    for (let f = 0; f < total; f += 1) {
      const t = f / FPS;
      for (const a of todo.filter((x) => x.frame === f)) await a.run();
      for (const r of ROTATIONS) if (base[r.from] === undefined && t + 1 / FPS >= r.from) base[r.from] = await b.ev(`${A}.control.view.az`); // before the first substep that turns
      const runs = CLOCK_RUNS(t);
      const cams = runs ? Array.from({ length: SUBSTEPS }, (_, k) => cameraAt(t + (k + 1) / (FPS * SUBSTEPS), base)) : [];
      const boxes = await b.ev(`window.__clipStep(${runs ? SUBSTEPS : 0}, ${1000 / (FPS * SUBSTEPS)}, ${JSON.stringify(overlayAt(t))}, ${JSON.stringify(cams)})`);
      if (VERTICAL) for (const [what, top, bottom] of boxes) if (top * DPR < 250 || bottom * DPR > H * DPR - 420) report.safe.push({ t: +t.toFixed(2), what, top: top * DPR, bottom: bottom * DPR }); // the safe zone of Reels
      const wanted = keys ? keys.some((s) => Math.round(s * FPS) === f) : true;
      if (wanted) {
        const shot = await b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: !keys });
        fs.writeFileSync(keys ? path.join(dir, `t-${t.toFixed(2).padStart(5, '0')}.png`) : path.join(dir, `${String(f).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64'));
        report.frames += 1;
      }
      if (f % 150 === 0) console.log(`frame ${f}/${total} t=${t.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s elapsed`);
    }
    report.end = await b.ev(`({ sky: ${A}.sky && { host: document.getElementById('cosmosSkyHost').textContent, sentence: document.getElementById('cosmosSkySentence').textContent }, chosen: ${A}.chosen?.facts.title })`);
  } finally {
    report.errors = b.log.errors; report.console = b.log.console; report.external = b.log.external; report.requests = served;
    b.close(); server.close();
    for (let i = 0; i < 20; i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); } } // the profile of this run only
    fs.writeFileSync(path.join(OUT, `${NAME}${keys ? '-keys' : ''}.report.json`), `${JSON.stringify(report, null, 1)}\n`);
  }
  console.log(JSON.stringify({ frames: report.frames, page: report.page, end: report.end, safe: report.safe?.length, errors: report.errors, console: report.console, external: report.external }));
  if (report.safe?.length) throw new Error(`${report.safe.length} frames with text outside the safe zone; see the report`);
}

function encode() {
  if (fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const count = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.png')).length;
  if (count !== Math.round(END * FPS)) throw new Error(`${count} frames in ${path.relative(ROOT, FRAMES)}, ${Math.round(END * FPS)} expected`);
  const result = spawnSync('ffmpeg', ['-hide_banner', '-y', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.png'),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', '-an', CLIP], { encoding: 'utf8' });
  fs.writeFileSync(path.join(OUT, `${NAME}.ffmpeg.log`), `${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (result.status !== 0) throw new Error(`ffmpeg failed (${result.status}); see ${path.relative(ROOT, path.join(OUT, `${NAME}.ffmpeg.log`))}`);
  console.log(`encoded ${path.relative(ROOT, CLIP)} (${fs.statSync(CLIP).size} bytes)`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    if (!flag('encode-only')) await render();
    if (!keys && !flag('no-encode')) encode();
  } catch (error) { console.error(error.stack ?? error); process.exitCode = 1; }
}
