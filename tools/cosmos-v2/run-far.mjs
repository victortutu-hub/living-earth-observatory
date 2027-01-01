// COS-V2-25: the checks of "How far" in Edge on this desktop: what each choice brings, what it says, what it costs (local only, explicitly invoked). Its own server, as the public one answers
// (launch-server.mjs, --port, default 8791), and its own Edge (--devtools, default 9511; its profile in the temporary folder of the system); it stops only those. Numbers in tmp/cos-v2-25/run/far-<part>[-<tag>]-<size>.json, captures in tmp/cos-v2-25/captures/.
//   menu    the open menu at the start, and after 978 light-years was chosen            roads   every road from one depth to another: what is on, what is missing, the light, the bytes said and the bytes sent
//   fails   files refused on purpose: what the page says then, and that it is whole after the next choice            frames   the stars drawn and the time of a frame at each depth (--tiers 100,200,300)
//   --phone978: a small screen is offered 978 light-years too (only in what this server sends: src/ is not changed), to measure what it would cost
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLaunchServer } from './launch-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }; const TMP = path.join(ROOT, 'tmp', 'cos-v2-25'); const PORT = Number(arg('port', 8791)); const PART = arg('part', 'menu'); const SIZE = arg('size', '1920x1080'); const TAG = arg('tag', ''); const BACKEND = arg('backend', '');
const [W, H] = SIZE.split('x').map(Number); const PHONE = Math.min(W, H) < 500; const name = (n) => [n, TAG, BACKEND, SIZE].filter(Boolean).join('-'); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }); const PAGE = arg('page', 'living-cosmos-v2.html');
const FAR = "({ button: document.getElementById('cv2FarNow').textContent, label: document.getElementById('cv2FarButton').getAttribute('aria-label'), caption: document.getElementById('cv2Caption').textContent, rows: [...document.querySelectorAll('.cv2-tier')].map((e) => [e.querySelector('.cv2-words').textContent, e.getAttribute('aria-pressed')]), notes: [...document.querySelectorAll('#cv2Note p')].map((e) => e.textContent) })";

const PARTS = {
  async menu(k, out) {
    await k.open(); await k.menu(); out.start = await k.far(); await k.shot('menu-start'); if (out.start.rows[2][0].includes('desktop only')) return; await k.choose(300); await k.calm(); await k.menu(); out.chosen = await k.far(); out.drawn = await k.app('state.drawn'); await k.shot('menu-978');
  },
  async roads(k, out) {
    const deepest = PHONE && !process.argv.includes('--phone978') ? 200 : 300; const ROADS = { '326-978': [300], '326-652-978': [200, 300], '978-326': [300, 100], '978-652': [300, 200], changed: [300, 200, 300], 'changed-back': [300, 100] }; out.roads = {};
    for (const [road, steps] of Object.entries(ROADS).filter(([, s]) => Math.max(...s) <= deepest).filter(([r]) => arg('only', r).split(',').includes(r))) {
      await k.open(); const rows = []; const quick = road.startsWith('changed');
      for (const [i, pc] of steps.entries()) {
        await k.menu(); await sleep(300); const said = (await k.far()).rows[pc / 100 - 1][0]; const exact = (await k.app('depthCosts()'))[pc / 100 - 1] / 1e6; const at = k.sent(); const from = k.server.log.length; await k.choose(pc); if (quick && i < steps.length - 1) { await sleep(350); rows.push({ pc, left: 'in the middle of its download' }); continue; } await k.calm(); rows.push({ pc, said, exactMB: exact, asked: process.argv.includes('--list') ? k.server.log.slice(from).map((x) => [x.path.split('/').pop(), x.range, x.bytes]) : undefined, sentMB: (k.sent() - at) / 1e6, ...(await k.far()), drawn: await k.app('state.drawn'), background: await k.app('state.background?.sky ?? null'), light: await k.light() });
      }
      out.roads[road] = rows;
    }
    if (arg('only', 'scene') !== 'scene') return; await k.open(); await k.b.evaluate("document.getElementById('cv2Watch').click()"); await sleep(700); const said = await k.page("document.querySelector('#cv2GoTiers .cv2-journey-cost')?.textContent ?? null"); const at = k.sent(); await k.b.evaluate("document.getElementById('cv2GoTiers').click()"); await k.until("document.body.classList.contains('cv2-flying')", 'the flight'); const title = await k.page("document.getElementById('cv2FlightTitle').textContent"); await k.until("!document.body.classList.contains('cv2-flying')", 'its end', 60000); await k.calm(); out.roads.scene = { title, said, sentMB: (k.sent() - at) / 1e6, ...(await k.far()), drawn: await k.app('state.drawn'), light: await k.light() }; await k.shot('scene-end');
  },
  async fails(k, out) {
    const maps = { 'the map of 978': /sky-100-200-300\.|sky-100-200-300-/, 'the sums': /flux-light\./, 'every pack': /pack-\d+\./ }; out.cases = {};
    for (const [what, fail] of Object.entries(maps).filter(([n]) => arg('only', n) === n)) { await k.open(); k.server.fail = fail; await k.choose(300); await k.calm(); await sleep(500); const broken = await k.far(); await k.shot(`fail-${what.replaceAll(' ', '-')}`); k.server.fail = null; await k.b.evaluate("document.querySelector('#cv2Note button')?.click()"); await k.choose(300); await k.calm(); out.cases[what] = { broken, after: await k.far(), drawn: await k.app('state.drawn') }; }
    // one layer alone: the cubes that lie only between 652 and 978 light-years, or only between 326 and 652
    for (const [what, tier] of [['only 652 to 978', 2], ['only 326 to 652', 1]].filter(([n]) => [n, 'layers'].includes(arg('only', n)))) { await k.open(); k.server.refuse = await k.app(`rangesOf(${tier})`); if (!k.server.refuse.length) throw new Error(`nothing to refuse: ${what}`); await k.choose(300); await k.calm(); await sleep(500); const broken = await k.far(); await k.shot(`fail-${what.replaceAll(' ', '-')}`); k.server.refuse = null; await k.b.evaluate("document.querySelector('#cv2Note button')?.click()"); await k.choose(300); await k.calm(); out.cases[what] = { broken, after: await k.far(), drawn: await k.app('state.drawn') }; }
  },
  async frames(k, out) {
    for (const tiers of arg('tiers', '100,200,300').split(',').map((_, i, l) => l.slice(0, i + 1))) { await k.open({ tiers: tiers.join(','), times: '1' }); await k.app('settle()'); await k.calm(); const key = tiers.at(-1); const m = await k.app('measure(90)'); out[key] = { state: await k.app('calm()'), still: m.still, moving: m.moving, drawn: m.drawn, backend: m.backend, far: (await k.far()).button, mb: k.sent() / 1e6 }; await k.app('settle()'); await sleep(300); await k.shot(`sky-${key}`); out[key].turned = await k.app('turn(4000)').then(({ rows, moving, budget }) => { const on = rows.filter((r) => r.moving && r.ms).map((r) => r.ms).sort((a, c) => a - c); return { frames: on.length, median: on[on.length >> 1], p95: on[Math.floor(on.length * 0.95)], stars: rows.filter((r) => r.moving).at(-1)?.stars, sudden: rows.reduce((s, r) => s + r.sudden, 0), moving, budget }; }); }
  },
};
for (const d of ['run', 'captures']) fs.mkdirSync(path.join(TMP, d), { recursive: true }); const overlay = [];
if (process.argv.includes('--phone978')) { const dir = path.join(TMP, 'phone978'); const f = 'src/cosmos-v2/app/tier-strip.js'; const was = fs.readFileSync(path.join(ROOT, f), 'utf8'); const now = was.replace(/export const DESKTOP_ONLY = Object\.freeze\(\{.*\}\);/, 'export const DESKTOP_ONLY = Object.freeze({});'); if (now === was) throw new Error('tier-strip.js: DESKTOP_ONLY is not where it was'); fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), now); overlay.push([`/${f}`, dir]); }
const server = await createLaunchServer({ root: path.resolve(ROOT, arg('root', '.')), port: PORT, overlay }); const b = await openEdge(path.join(os.tmpdir(), `cos-v2-25-edge-${arg('devtools', '9511')}`), ['--disable-background-networking', '--disable-sync', '--disable-features=msEdgeIdentityFeatures,OptimizationHints,Translate,CalculateNativeWinOcclusion']); let host = '';
const page = (x) => b.evaluate(`Promise.resolve(${x}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`);
const k = {
  b, server, page, app: (x) => page(`window.__cosmosV2.${x}`), far: () => page(FAR), sent: () => server.log.reduce((s, x) => s + (x.status < 400 && /\.bin$|files\.json$/.test(x.path) ? x.bytes : 0), 0), shot: async (n) => fs.writeFileSync(path.join(TMP, 'captures', `${name(n)}.png`), Buffer.from((await b.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
  async until(x, what, ms = 150000) { for (let t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await b.evaluate(x).catch(() => false)) return; throw new Error(`it did not come: ${what}`); },
  /** A page that was never here: an empty cache, by a name of this computer not used before. */
  async open(params = {}) { server.fail = null; server.refuse = null; server.log.length = 0; host = `http://f${Date.now().toString(36)}.localhost:${PORT}`; await b.goto(`${host}/${PAGE}?${new URLSearchParams({ opening: '0', ...(BACKEND ? { backend: BACKEND } : {}), ...params })}`); await k.until("window.__cosmosV2?.state.status === 'ready' || window.__cosmosV2?.state.status === 'error'", 'the page'); await k.calm(); await b.evaluate("document.querySelector('#cv2First .cv2-x')?.click()"); },
  calm: async () => { await sleep(150); await k.app('calm()'); await sleep(250); await k.app('calm()'); }, async menu() { await b.evaluate("document.getElementById('cv2FarMenu').hidden && document.getElementById('cv2FarButton').click()"); await sleep(500); }, async choose(pc) { await k.menu(); await b.evaluate(`document.querySelector('.cv2-tier[data-tier="${pc}"]').click()`); await sleep(50); await b.evaluate("document.getElementById('cv2FarMenu').hidden || document.getElementById('cv2FarButton').click()"); },
  /** The light of the sky seen from the Sun towards the middle of the Milky Way: the same whatever is on. */
  async light() { const v = await k.app('view()'); await k.app('setView({ position: [0.01, 0, 0], forward: [1, 0, 0], fovDeg: 90 })'); await k.calm(); await k.app('settle()'); const l = await k.app("hdrLight('all')"); await k.app(`setView(${JSON.stringify({ position: v.position, forward: v.forward, fovDeg: v.fovDeg })})`); return l.flux; },
};
const out = { part: PART, size: SIZE, at: new Date().toISOString(), phone978: process.argv.includes('--phone978') }; let failed = null;
try { await b.size(W, H, PHONE ? { mobile: true, scale: 2 } : {}); await PARTS[PART](k, out); } catch (e) { failed = e; out.failed = String(e.stack); await k.shot(`failed-${PART}`).catch(() => {}); }
out.console = b.consoleLines.slice(); out.bad = server.log.filter((x) => x.status >= 400).length; b.close(); server.closeAllConnections?.(); server.close(); fs.writeFileSync(path.join(TMP, 'run', `${name(`far-${PART}`)}${arg('only') ? `-${arg('only')}` : ''}.json`), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); process.exit(failed ? 1 : 0);
