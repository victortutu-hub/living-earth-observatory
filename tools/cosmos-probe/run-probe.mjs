// COS-V2-02: runs the WebGPU probe (lab/cosmos-webgpu-probe.html) in Edge and Chrome on this desktop, and measures the page
// living-cosmos-v1.html of today at 100 pc by the same rule (render + wait for the GPU). Local only, explicitly invoked.
//
// Usage: node tools/cosmos-probe/run-probe.mjs [--browsers edge,chrome] [--no-captures] [--port 8798]
// Writes tmp/cos-v2-02/results.json and the captures tmp/cos-v2-02/*.png. Starts its own static server and its own browser
// processes (separate profiles in tmp/), and stops only those. Each browser runs in a real window (a GPU, not a software one),
// with the page at 1920x1080 CSS px, DPR 1.
// COS-V2-03: --lod runs the level-of-detail probe (?lod=1, data of tools/cosmos-tiles-build.mjs in tmp/cos-v2-03) in Edge only:
// light and frame times in three views, WebGPU and WebGL2, and the captures; writes tmp/cos-v2-03/results.json and *.png.
// COS-V2-06: --levels measures the level format (tmp/cos-v2-06, ?format=levels: one HTTP range per cube in view) against format
// /2 (the whole file), in Edge, WebGPU: per view from a cold start (no-store), the bytes and requests of the tiles (in the page,
// and as the server counted them), the time to the first complete frame, the frame times, the digest of the stars drawn; then
// the same with the server answering every Range with 200 and the whole file (the fallback of the probe), and captures. Its own
// server answers Range (one range: 206 and Content-Range; otherwise 200), on --port (8767 by default), stopped at the end.
// Writes tmp/cos-v2-06/results.json and *.png.
// COS-V2-07: --certainty measures the stars soft after their certainty (?certainty=1) against today's streaks (?certainty=0) on
// the level format, in Edge, WebGPU: per view and mode the frame times and the light of the frame (from a cold start), then the
// captures of the 3 views in both modes and of one chosen star with its streak (a click in empty space and on the star tested
// too). Its server is tools/dev-server.mjs (Range: 206) on --port (8768 by default), stopped at the end. Writes tmp/cos-v2-07/.
// COS-V2-07b: --certainty-b the same measurements, then the captures of the corrections (the near view with theta Sco, the view
// from 150 pc, the brightest soft coloured star, the rings of mu Ori B and gam02 Leo seen closely); writes tmp/cos-v2-07b/.
// COS-V2-07c: --certainty-c only captures: each star with a ring (a measurement missing) seen closely, chosen by a real click on
// it (it may have no magnitude), with its panel; writes tmp/cos-v2-07c/.
// COS-V2-08b: --dust the level format /4 with the interstellar dust: per view (near, out150, outside) and ?dust=1 / ?dust=0 the frame
// times and the light of the frame (cold start), then the captures with and without the dust: towards Ophiuchus and the Pipe nebula
// and towards Taurus from near the Sun (?aim=), from outside the sphere of 300 pc; and the panel of chosen stars (the dustiest bright
// one, an extrapolated red one, one without colour, a doubtful one). Its server: tools/dev-server.mjs on --port (8769 by default),
// stopped at the end. Writes tmp/cos-v2-08b/. (Since COS-V2-09 the camera line is the default with dust: --dust asks ?dustpath=sun.)
// COS-V2-09: --volume [--reps 3] [--no-captures | --captures-only] the dust as a volume: per standard view the frame times of the camera
// line, ?dust=0, ?dustview=density and ?dustpath=sun, the conservation of the light (camera line), then the captures (outside towards
// the galactic centre and towards Taurus, from 150 pc through rho Ophiuchi, near), each with dust, without and with the density haze.
// Its server on --port (8770 by default). Writes tmp/cos-v2-09/.
// COS-V2-09b: --volume-b [--reps 3] [--no-captures | --captures-only] the camera line with the differential correction, computed only when
// the camera moves: per standard view the frame times with the camera still and on a slow scripted orbit (?moving=1), with the dust and
// without it (?dust=0), the density view (still) and its check (no haze outside the sphere of the stars), the conservation, the camera
// pass from the Sun read back (08b exactly); then the captures outside-towards-galactic-centre (dust, density) and near (dust). Its server
// on --port (8771 by default). Writes tmp/cos-v2-09b/.
// COS-V2-09c: --volume-c, the same measurement with the method chosen by the camera's place and the absorption of the summed light
// spread over frames, plus the WebGL2 fallback (?backend=webgl2 with the dust: the Sun line, no error) and its capture. Its server on
// --port (8773 by default; 8772 is taken on this machine). Writes tmp/cos-v2-09c/; the captures are compared with those of tmp/cos-v2-09b.
// COS-V2-10: --out <folder under the repository> writes there instead (the same measurement after the engine moved to src/cosmos-v2/engine/).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const VOLUME_C = process.argv.includes('--volume-c'); // COS-V2-09c
const VOLUME_B = process.argv.includes('--volume-b') || VOLUME_C; // COS-V2-09b
const VOLUME = process.argv.includes('--volume') || VOLUME_B; // COS-V2-09
const DUST = process.argv.includes('--dust') || VOLUME;
const CERTAINTY_D = process.argv.includes('--certainty-d'); // COS-V2-07d: the captures of --certainty-c, in tmp/cos-v2-07d
const CERTAINTY_C = process.argv.includes('--certainty-c') || CERTAINTY_D;
const CERTAINTY_B = process.argv.includes('--certainty-b');
const CERTAINTY = process.argv.includes('--certainty') || CERTAINTY_B || CERTAINTY_C;
const LEVELS = process.argv.includes('--levels') || CERTAINTY || DUST;
const LOD = process.argv.includes('--lod') || LEVELS;
const outArg = (() => { const i = process.argv.indexOf('--out'); return i > 0 ? process.argv[i + 1] : null; })(); // COS-V2-10: another folder (the check after the engine moved)
const OUT = outArg ? path.resolve(ROOT, outArg) : path.join(ROOT, 'tmp', VOLUME_C ? 'cos-v2-09c' : VOLUME_B ? 'cos-v2-09b' : VOLUME ? 'cos-v2-09' : DUST ? 'cos-v2-08b' : CERTAINTY_D ? 'cos-v2-07d' : CERTAINTY_C ? 'cos-v2-07c' : CERTAINTY_B ? 'cos-v2-07b' : CERTAINTY ? 'cos-v2-07' : LEVELS ? 'cos-v2-06' : LOD ? 'cos-v2-03' : 'cos-v2-02');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', VOLUME_C ? 8773 : VOLUME_B ? 8771 : VOLUME ? 8770 : DUST ? 8769 : CERTAINTY ? 8768 : LEVELS ? 8767 : 8798));
const BROWSERS = {
  edge: { exe: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', debug: 9491 },
  chrome: { exe: 'C:/Program Files/Google/Chrome/Application/chrome.exe', debug: 9492 },
};
const WANT = arg('browsers', LOD ? 'edge' : 'edge,chrome').split(',');
const SIZE = { width: 1920, height: 1080 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The static server of the probe: tools/dev-server.mjs (one byte range answered 206; server.noRange: 200 and the whole file). */
const serve = () => createDevServer({ root: ROOT, port: PORT });
/** What the server sent for the tiles since entry `from` of its log: requests, bytes of bodies, statuses. */
function served(server, from) {
  const list = server.log.slice(from).filter((e) => /^tmp\/cos-v2-0[36]\//.test(e.path));
  const status = {}; for (const e of list) status[e.status] = (status[e.status] ?? 0) + 1;
  return { requests: list.length, bytes: list.reduce((s, e) => s + e.bytes, 0), status };
}

/** A browser of our own, with a page target driven through the DevTools protocol. */
async function openBrowser(name) {
  const { exe, debug } = BROWSERS[name];
  const profile = path.join(OUT, `profile-${name}`);
  const proc = spawn(exe, [`--remote-debugging-port=${debug}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', `--window-size=${SIZE.width + 40},${SIZE.height + 160}`,
    '--disable-gpu-vsync', '--disable-frame-rate-limit', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let k = 0; k < 60 && !target; k += 1) { await sleep(500); try { target = (await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find((t) => t.type === 'page'); } catch (_) { /* not up yet */ } }
  if (!target) throw new Error(`${name}: no DevTools page`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const waiting = new Map(); const events = [];
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } else if (msg.method) events.push(msg); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { id += 1; waiting.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result))); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: SIZE.width, height: SIZE.height, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression, timeout = 600000) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout });
    if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  const version = (await (await fetch(`http://127.0.0.1:${debug}/json/version`)).json()).Browser;
  return {
    name, version, send, evaluate, events,
    async goto(url) { await send('Page.navigate', { url }); await sleep(500); for (let k = 0; k < 120; k += 1) { if (await evaluate('document.readyState') === 'complete') return; await sleep(250); } },
    async waitFor(expression, ms = 900000) { const t0 = Date.now(); for (;;) { const v = await evaluate(expression); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`${name}: timed out waiting for ${expression}`); await sleep(1000); } },
    async capture(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file; },
    close() { try { ws.close(); } catch (_) { /* gone */ } proc.kill(); },
  };
}

const probeUrl = (params) => `http://127.0.0.1:${PORT}/lab/cosmos-webgpu-probe.html?${new URLSearchParams(params)}`;

/** The page of today: the full frame (stars, sky map, bloom, final pass) at its home view of 100 pc, render + wait, 90 frames. */
const PAGE_MEASURE = `(async () => {
  const api = window.LUMINOMORPHISM_COSMOS; await api.loaded; api.opening?.skip?.();
  await new Promise((r) => setTimeout(r, 3000));
  const s = api.scene; const times = [];
  for (let k = 0; k < 15; k += 1) { s.render(); s.finish(); }
  for (let k = 0; k < 90; k += 1) { const t0 = performance.now(); s.render(); s.finish(); times.push(performance.now() - t0); }
  return { times, info: s.info, size: [innerWidth, innerHeight, devicePixelRatio] };
})()`;

function stats(xs) {
  const s = [...xs].sort((a, b) => a - b); const at = (q) => { const p = q * (s.length - 1); const i = Math.floor(p); return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (p - i); };
  return { n: s.length, median: at(0.5), p95: at(0.95), mean: s.reduce((a, b) => a + b, 0) / s.length };
}

/** COS-V2-03: the level-of-detail probe, in one browser. */
async function runLod(b, entry) {
  const budget = arg('budget', '1500000');
  for (const backend of process.argv.includes('--captures-only') ? [] : ['webgpu', 'webgl2']) {
    b.events.length = 0;
    await b.goto(probeUrl({ backend, lod: '1', auto: '1', budget }));
    const done = await b.waitFor("['done','error'].includes(window.__probe?.status) && window.__probe.status", 1800000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    entry.probe[backend] = probe;
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 400));
    if (thrown.length) entry.errors.push(...thrown.map((x) => `${backend}: ${x}`));
    if (done === 'error') { entry.errors.push(`${backend}: ${probe.error}`); console.log(`  ${backend}: ERROR ${probe.error}`); continue; }
    console.log(`  ${backend}: ${JSON.stringify(probe.info)}`);
    for (const [name, v] of Object.entries(probe.views)) {
      for (const row of v.lightByBudget ?? []) console.log(`  ${backend} ${name.padEnd(8)} budget ${String(row.budget).padStart(8)}: light ${row.diffPercent.toFixed(3)} % (summed ${row.summedShareOfLodPercent.toFixed(1)} % of frame); near25 ${row.near25.found}/${row.near25.summedStars}; not from Gaia summed ${row.near25.protectedSummed}; ${Math.round(row.choice.stars)} stars, ${row.choice.instances} instances, ${row.choice.blobs} blobs${row.choice.overBudget ? ' OVER BUDGET' : ''}`);
      console.log(`  ${backend} ${name.padEnd(8)} light ${v.light.diffPercent.toFixed(2)} % (${v.light.target}); near25 ${v.near25.found}/${v.near25.summedStars}; chosen ${Math.round(v.choice.stars)} stars, ${v.choice.instances} instances, ${v.choice.blobs} blobs${v.choice.overBudget ? ' OVER BUDGET' : ''}`);
      for (const m of ['lod', 'all']) console.log(`    ${m === 'lod' ? 'LOD on ' : 'LOD off'} frame ${v[m].wall.median.toFixed(2)} / ${v[m].wall.p95.toFixed(2)} ms  choice ${v[m].cpuChoice.median.toFixed(2)} ms  GPU ${v[m].gpu ? `${v[m].gpu.median.toFixed(2)} / ${v[m].gpu.p95.toFixed(2)}` : '–'} ms`);
    }
  }
  for (const backend of process.argv.includes('--captures-only') ? [] : ['webgpu']) { // the approach to the Sun: light at every step
    await b.goto(probeUrl({ backend, lod: '1', path: '1', budget }));
    const done = await b.waitFor("['done','error'].includes(window.__probe?.status) && window.__probe.status", 1800000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    entry.path = { [backend]: probe.path ?? probe.error };
    if (done === 'error') { console.log(`  path ${backend}: ERROR ${probe.error}`); continue; }
    const steps = probe.path.slice(1);
    const worst = (key) => steps.reduce((m, r) => (Math.abs(r[key]) > Math.abs(m[key]) ? r : m), steps[0]);
    const ratios = probe.path.map((r) => r.ratio); const mis = probe.path.reduce((m, r) => (r.misplacedPercent > m.misplacedPercent ? r : m), probe.path[0]);
    console.log(`  path ${backend}: ${probe.path.length} steps 700 -> 2.4 pc; LOD/all ${Math.min(...ratios).toFixed(5)} .. ${Math.max(...ratios).toFixed(5)}; largest step of LOD/all ${worst('ratioStepPercent').ratioStepPercent.toFixed(3)} % at ${worst('ratioStepPercent').distancePc.toFixed(1)} pc; largest step of the light itself: all ${worst('allStepPercent').allStepPercent.toFixed(2)} %, LOD ${worst('lodStepPercent').lodStepPercent.toFixed(2)} %; misplaced (32 px squares) max ${mis.misplacedPercent.toFixed(2)} % at ${mis.distancePc.toFixed(1)} pc`);
  }
  if (process.argv.includes('--no-captures')) return;
  for (const [fileName, params] of [['lod-near-sun', { view: 'near' }], ['lod-150pc-outward', { view: 'out150' }], ['lod-outside-300pc', { view: 'outside' }],
    ['lod-debug-outside-300pc', { view: 'outside', debug: '1' }], ['lod-debug-150pc-outward-budget-150k', { view: 'out150', debug: '1', budget: '150000' }],
    ['lod-debug-near-sun-budget-500k', { view: 'near', debug: '1', budget: '500000' }], ['all-outside-300pc', { view: 'outside', lod: '0' }]]) {
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', panel: '0', budget, ...params }));
    await b.waitFor("['drawn','error'].includes(window.__probe?.status)", 900000);
    await sleep(500);
    await b.capture(path.join(OUT, `${fileName}.png`));
    const st = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    entry.captures = { ...(entry.captures ?? {}), [fileName]: st.drawn ?? st.error };
    console.log(`  capture ${fileName}.png: ${st.status} ${JSON.stringify(st.drawn ?? st.error)}`);
  }
}

/** COS-V2-06: the level format against format /2, per view from a cold start; then the fallback without Range; then captures. */
async function runLevels(b, entry, server) {
  const reps = Number(arg('reps', 2)); const budget = arg('budget', '1500000');
  entry.runs = []; entry.errors = entry.errors ?? [];
  const one = async (params, label) => {
    b.events.length = 0; const from = server.log.length;
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', budget, ...params }));
    const done = await b.waitFor("['done','drawn','error'].includes(window.__probe?.status) && window.__probe.status", 900000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type))).map((e) => (e.method === 'Runtime.exceptionThrown' ? `exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}` : `${e.params.type}: ${e.params.args.map((x) => x.value ?? x.description).join(' ')}`).slice(0, 500));
    const row = { label, params, status: done, measure: probe.measure ?? null, drawn: probe.drawn ?? null, error: probe.error ?? null, rangeFallback: probe.rangeFallback ?? null, server: served(server, from), console: thrown };
    entry.runs.push(row);
    const m = row.measure; const f = (s) => (s ? `${s.median.toFixed(2)} / ${s.p95.toFixed(2)}` : '–');
    if (done === 'error') console.log(`  ${label}: ERROR ${probe.error}`);
    else if (m) console.log(`  ${label}: first frame ${m.firstFrameMs.toFixed(0)} ms; page ${m.network.requests} req ${m.network.transferBytes} B wire / ${m.network.bodyBytes} B body; server ${row.server.requests} req ${row.server.bytes} B ${JSON.stringify(row.server.status)}; loader ${m.loader ? `${m.loader.mode} ${m.loader.requests}` : '–'}; frame ${f(m.frames?.wall)} ms, GPU ${f(m.frames?.gpu)} ms; drawn ${Math.round(m.drawn.stars)} (missing ${m.drawn.missing}, light missing ${m.drawn.lightMissing}); digest ${m.digest.digest}${row.rangeFallback ? `; FALLBACK: ${row.rangeFallback}` : ''}`);
    else console.log(`  ${label}: ${done} ${JSON.stringify(row.drawn)}`);
    for (const c of thrown) console.log(`    console ${c}`);
    return row;
  };
  for (let rep = 1; rep <= reps; rep += 1) for (const view of ['near', 'out150', 'outside']) for (const format of ['planes', 'levels']) await one({ measure: '1', view, format }, `rep ${rep} ${format.padEnd(6)} ${view}`);
  // The fallback: the same server, every Range answered 200 with the whole file.
  server.noRange = true;
  try {
    for (const view of ['near', 'outside']) await one({ measure: '1', view, format: 'levels' }, `NO RANGE levels ${view}`);
    await one({ view: 'near', format: 'levels', panel: '0' }, 'NO RANGE capture'); await sleep(500); await b.capture(path.join(OUT, 'levels-no-range-near.png'));
  } finally { server.noRange = false; }
  if (process.argv.includes('--no-captures')) return;
  for (const [file, params] of [['levels-near-sun', { view: 'near' }], ['levels-150pc-outward', { view: 'out150' }], ['levels-outside-300pc', { view: 'outside' }], ['planes-near-sun', { view: 'near', format: 'planes', measure: '0' }]]) {
    const row = await one({ format: 'levels', panel: '0', ...params }, `capture ${file}`);
    await sleep(500); await b.capture(path.join(OUT, `${file}.png`)); row.capture = `${file}.png`;
  }
}

/** COS-V2-07: ?certainty=1 against ?certainty=0 on the level format: frame times and light per view, captures, a chosen star. */
async function runCertainty(b, entry, server) {
  const reps = Number(arg('reps', 2)); const budget = arg('budget', '1500000');
  entry.runs = []; entry.errors = entry.errors ?? [];
  const one = async (params, label) => {
    b.events.length = 0; const from = server.log.length;
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', format: 'levels', budget, ...params }));
    const done = await b.waitFor("['done','drawn','error'].includes(window.__probe?.status) && window.__probe.status", 900000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type))).map((e) => (e.method === 'Runtime.exceptionThrown' ? `exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}` : `${e.params.type}: ${e.params.args.map((x) => x.value ?? x.description).join(' ')}`).slice(0, 500));
    const row = { label, params, status: done, measure: probe.measure ?? null, drawn: probe.drawn ?? null, error: probe.error ?? null, rangeFallback: probe.rangeFallback ?? null, server: served(server, from), console: thrown };
    entry.runs.push(row);
    const m = row.measure; const f = (s) => (s ? `${s.median.toFixed(2)} / ${s.p95.toFixed(2)}` : '–');
    if (done === 'error') { console.log(`  ${label}: ERROR ${probe.error}`); entry.errors.push(`${label}: ${probe.error}`); }
    else if (m?.light) console.log(`  ${label}: light ${m.light.total.toFixed(3)} (${m.light.target}); frame ${f(m.frames?.wall)} ms, GPU ${f(m.frames?.gpu)} ms; drawn ${Math.round(m.drawn.stars)} (missing ${m.drawn.missing}, light missing ${m.drawn.lightMissing}); loader ${m.loader?.mode}${row.rangeFallback ? `; FALLBACK: ${row.rangeFallback}` : ''}`);
    else console.log(`  ${label}: ${done} ${JSON.stringify(row.drawn)}`);
    for (const c of thrown) console.log(`    console ${c}`);
    return row;
  };
  const VIEWS = [['near', 'near-sun'], ['out150', '150pc-outward'], ['outside', 'outside-300pc']];
  if (CERTAINTY_C) { entry.captures = {}; await capturesC(b, entry, one); return; }
  if (!process.argv.includes('--captures-only')) {
    for (let rep = 1; rep <= reps; rep += 1) for (const [view] of VIEWS) for (const certainty of ['1', '0']) await one({ measure: '1', view, certainty }, `rep ${rep} certainty=${certainty} ${view}`);
    entry.light = {};
    for (const [view] of VIEWS) {
      const at = (c) => entry.runs.filter((r) => r.params.view === view && r.params.certainty === c && r.measure).map((r) => r.measure.light.total);
      const l1 = at('1'); const l0 = at('0');
      const summed = (c) => entry.runs.find((r) => r.params.view === view && r.params.certainty === c && r.measure)?.measure.drawn.summedLight ?? null;
      const s1 = summed('1'); const s0 = summed('0');
      if (l1.length && l0.length) entry.light[view] = { certainty1: l1, certainty0: l0, deviationPercent: (100 * (l1[0] - l0[0])) / l0[0], repeatSpreadPercent: [l1, l0].map((xs) => (100 * (Math.max(...xs) - Math.min(...xs))) / Math.min(...xs)), summedLightCpu: { certainty1: s1, certainty0: s0, identical: JSON.stringify(s1) === JSON.stringify(s0) } };
      console.log(`  light ${view}: certainty=1 vs 0: ${entry.light[view] ? `${entry.light[view].deviationPercent.toFixed(4)} %; summed light of the unresolved stars identical: ${entry.light[view].summedLightCpu.identical}` : '–'}`);
    }
  }
  if (process.argv.includes('--no-captures')) return;
  entry.captures = {};
  if (CERTAINTY_B) { await capturesB(b, entry, one); return; }
  for (const [view, file] of VIEWS) for (const certainty of ['1', '0']) {
    const name = `certainty-${certainty}-${file}`;
    const row = await one({ view, certainty, panel: '0' }, `capture ${name}`); await sleep(500);
    await b.capture(path.join(OUT, `${name}.png`)); entry.captures[name] = row.drawn ?? row.error;
  }
  // One chosen star with its streak (the longest on the screen of the bright stars), then a click in empty space and on it.
  for (const [view, file] of [['near', 'near-sun'], ['out150', '150pc-outward']]) {
    const name = `selected-star-${file}`;
    await one({ view, certainty: '1', panel: '0' }, `capture ${name}`);
    const sel = await b.evaluate("window.__probeSelect('auto').then((s) => JSON.parse(JSON.stringify(s)))"); await sleep(800);
    const after = await b.evaluate('JSON.parse(JSON.stringify(window.__probe.selection ?? null))');
    await b.capture(path.join(OUT, `${name}.png`));
    const click = async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await sleep(800); return b.evaluate('JSON.parse(JSON.stringify(window.__probe.selection ?? null))');
    };
    const empty = await b.evaluate(`(() => { const r = window.__probeEmptySpot?.(); return r ?? null; })()`);
    const emptyClick = empty ? await click(empty.x, empty.y) : 'no empty spot found';
    const starClick = after?.screen ? await click(Math.round(after.screen.x), Math.round(after.screen.y)) : null;
    entry.captures[name] = { selection: sel, sourceId: after?.sourceId ?? null, emptySpot: empty, afterEmptyClick: emptyClick, afterStarClick: starClick ? { k: starClick.k, lines: starClick.lines, streakPx: starClick.streakPx } : null };
    console.log(`  ${name}: ${JSON.stringify(after?.lines)} streak ${after?.streakPx?.toFixed(1)} px; empty click at ${JSON.stringify(empty)} -> ${JSON.stringify(emptyClick)}; click on the star -> k ${starClick?.k} (chosen ${after?.k})`);
    // The two stars whose uncertainty is unknown, chosen by index when drawn in this view: their box (a ring, no streak).
    for (const key of ['* mu. Ori B', '* gam02 Leo']) {
      const k = await b.evaluate(`window.__probeKeyOf(${JSON.stringify(key)})`);
      if (k === null) { console.log(`  ${view}: ${key} not drawn in this view`); continue; }
      const s = await b.evaluate(`window.__probeSelect({ k: ${k} }).then((s) => JSON.parse(JSON.stringify(s)))`);
      entry.captures[`unknown ${key} (${view})`] = s; console.log(`  ${view}: ${key}: k ${k}: ${JSON.stringify(s?.lines)} streak ${JSON.stringify(s?.streak)} at ${JSON.stringify(s?.screen)}`);
      // its ring, closely: the camera turned towards it (3 degrees), the rest of the view as drawn there
      const at = await b.evaluate(`window.__probeLookAt(${k}, 3).then((p) => JSON.parse(JSON.stringify(p)))`);
      const ring = `unknown-ring-${key.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`; await sleep(500); await b.capture(path.join(OUT, `${ring}.png`));
      Object.assign(entry.captures[`unknown ${key} (${view})`], { capture: `${ring}.png`, lookAt: { fovDeg: 3, screen: at } });
      console.log(`    ${ring}.png: the star at ${JSON.stringify(at)}`);
    }
  }
}

/** COS-V2-07b: the captures of the corrections (certainty=1). */
async function capturesB(b, entry, one) {
  const shot = async (name) => { await sleep(600); await b.capture(path.join(OUT, `${name}.png`)); return `${name}.png`; };
  const state = () => b.evaluate('JSON.parse(JSON.stringify({ rings: window.__probe.rings ?? null, selection: window.__probe.selection ?? null }))');
  for (const [view, name] of [['near', 'near-sun-certainty-1'], ['out150', '150pc-outward-certainty-1'], ['outside', 'outside-300pc-certainty-1']]) {
    const row = await one({ view, certainty: '1', panel: '0' }, `capture ${name}`);
    const capture = await shot(name); const st = await state();
    const diffuse = view === 'near' ? await b.evaluate('JSON.parse(JSON.stringify(window.__probeFindDiffuse()))') : null;
    entry.captures[name] = { capture, drawn: row.drawn ?? row.error, rings: st.rings, diffuse };
    console.log(`  ${capture}: rings ${JSON.stringify(st.rings)}${diffuse ? `; brightest soft coloured star ${JSON.stringify(diffuse)}` : ''}`);
  }
  // The rings, closely: the camera of the near view turned towards each star (3 degrees).
  for (const key of ['* mu. Ori B', '* gam02 Leo']) {
    await one({ view: 'near', certainty: '1', panel: '0' }, `capture ring ${key}`);
    const k = await b.evaluate(`window.__probeKeyOf(${JSON.stringify(key)})`);
    if (k === null) { console.log(`  ${key}: not drawn in the near view`); entry.captures[`ring ${key}`] = null; continue; }
    const at = await b.evaluate(`window.__probeLookAt(${k}, 3).then((p) => JSON.parse(JSON.stringify(p)))`);
    const name = `ring-${key.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`; const capture = await shot(name); const st = await state();
    entry.captures[`ring ${key}`] = { k, capture, screen: at, rings: st.rings };
    console.log(`  ${capture}: star at ${JSON.stringify(at)}; rings ${JSON.stringify(st.rings)}`);
  }
}

/** COS-V2-07c: every star with a ring, closely, chosen by a real click, with its panel (certainty=1). */
async function capturesC(b, entry, one) {
  const click = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(900); return b.evaluate('JSON.parse(JSON.stringify(window.__probe.selection ?? null))');
  };
  for (const key of ['* omi Cet', '* mu. Ori B', '* gam02 Leo']) {
    let k = null; let view = null;
    for (const v of ['near', 'outside', 'out150']) { await one({ view: v, certainty: '1', panel: '0' }, `find ${key} (${v})`); k = await b.evaluate(`window.__probeKeyOf(${JSON.stringify(key)})`); if (k !== null) { view = v; break; } }
    if (k === null) { console.log(`  ${key}: not drawn in any view`); entry.captures[key] = null; continue; }
    const at = await b.evaluate(`window.__probeLookAt(${k}, 3).then((p) => JSON.parse(JSON.stringify(p)))`);
    const rings = await b.evaluate('JSON.parse(JSON.stringify(window.__probe.rings ?? null))');
    const sel = at ? await click(Math.round(at.x), Math.round(at.y)) : null;
    const name = `ring-${key.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`; await sleep(400); await b.capture(path.join(OUT, `${name}.png`));
    entry.captures[key] = { view, k, screen: at, rings, clicked: sel ? { k: sel.k, lines: sel.lines, streakPx: sel.streakPx } : null, capture: `${name}.png` };
    console.log(`  ${name}.png (from the ${view} view): star at ${JSON.stringify(at)}; click chose k ${sel?.k} (star ${k}); panel ${JSON.stringify(sel?.lines)}; rings ${JSON.stringify(rings?.map((r) => [r.key, r.missing]))}`);
  }
}

/** COS-V2-08b: ?dust=1 against ?dust=0 on the level format /4: frame times and light per view, captures, panels. */
async function runDust(b, entry, server) {
  const reps = Number(arg('reps', 1)); const budget = arg('budget', '1500000');
  entry.runs = []; entry.errors = entry.errors ?? []; entry.captures = {};
  const one = async (params, label) => {
    b.events.length = 0; const from = server.log.length;
    // dustpath=sun: COS-V2-09 made the camera line the default; this run measures what COS-V2-08b drew
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', format: 'levels', budget, dustpath: 'sun', ...params }));
    const done = await b.waitFor("['done','drawn','error'].includes(window.__probe?.status) && window.__probe.status", 900000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type))).map((e) => (e.method === 'Runtime.exceptionThrown' ? `exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}` : `${e.params.type}: ${e.params.args.map((x) => x.value ?? x.description).join(' ')}`).slice(0, 500));
    const row = { label, params, status: done, measure: probe.measure ?? null, drawn: probe.drawn ?? null, error: probe.error ?? null, rangeFallback: probe.rangeFallback ?? null, server: served(server, from), console: thrown };
    entry.runs.push(row);
    const m = row.measure; const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '–');
    if (done === 'error') { console.log(`  ${label}: ERROR ${probe.error}`); entry.errors.push(`${label}: ${probe.error}`); }
    else if (m?.light) console.log(`  ${label}: light ${m.light.total.toFixed(3)} (${m.light.target}); frame ${f(m.frames?.wall)} ms (choice ${f(m.frames?.cpuChoice)}), GPU ${f(m.frames?.gpu)} ms; drawn ${Math.round(m.drawn.stars)} (missing ${m.drawn.missing}, light missing ${m.drawn.lightMissing}); loader ${m.loader?.mode}${row.rangeFallback ? `; FALLBACK: ${row.rangeFallback}` : ''}`);
    else console.log(`  ${label}: ${done} ${JSON.stringify(row.drawn)}`);
    for (const c of thrown) console.log(`    console ${c}`);
    return row;
  };
  if (!process.argv.includes('--captures-only')) {
    for (let rep = 1; rep <= reps; rep += 1) for (const view of ['near', 'out150', 'outside']) for (const dust of ['1', '0']) await one({ measure: '1', view, dust }, `rep ${rep} dust=${dust} ${view}`);
    entry.light = {};
    for (const view of ['near', 'out150', 'outside']) {
      const at = (d) => entry.runs.find((r) => r.params.view === view && r.params.dust === d && r.measure)?.measure.light.total ?? null;
      const l1 = at('1'); const l0 = at('0');
      entry.light[view] = { dust1: l1, dust0: l0, dustTakesPercent: l1 && l0 ? (100 * (l0 - l1)) / l0 : null };
      console.log(`  light ${view}: with dust ${l1?.toFixed(3)}, without ${l0?.toFixed(3)}: the dust takes ${entry.light[view].dustTakesPercent?.toFixed(2)} % of the light of the frame`);
    }
  }
  if (VOLUME_C) {
    // COS-V2-09c: the WebGL2 fallback — the dust of the camera line asked for, on WebGL2: drawn with the Sun line (08b), no error
    entry.webgl2 = {};
    for (const [name, p] of [['near', { view: 'near' }], ['outside', { view: 'outside' }], ['density-asked', { view: 'near', dustview: 'density' }]]) {
      const row = await one({ backend: 'webgl2', ...p }, `webgl2 ${name}`);
      entry.webgl2[name] = { status: row.status, dustMode: row.drawn?.dustMode ?? null, densityView: row.drawn?.densityView ?? null, note: row.dustNote, error: row.error, console: row.console };
      console.log(`  webgl2 ${name}: ${row.status}, dust mode ${row.drawn?.dustMode}, density ${row.drawn?.densityView}; note: ${row.dustNote}${row.error ? `; ERROR ${row.error}` : ''}`);
    }
  }
  if (process.argv.includes('--no-captures')) return;
  const SHOTS = [['ophiuchus-pipe-near-sun', { aim: '358,10', fov: '50' }], ['taurus-near-sun', { aim: '172,-15', fov: '40' }], ['outside-300pc', { view: 'outside' }]];
  for (const [file, params] of SHOTS) for (const dust of ['1', '0']) {
    const name = `${file}-dust-${dust}`;
    const row = await one({ ...params, dust, panel: '0' }, `capture ${name}`); await sleep(500);
    await b.capture(path.join(OUT, `${name}.png`)); entry.captures[name] = row.drawn ?? row.error;
  }
  // The panel of chosen stars (dust=1), each found among the stars drawn towards Ophiuchus / the Pipe, then Taurus, then outside.
  const PANELS = [['panel-dustiest-bright-star', { minAg: 0.5 }], ['panel-extrapolated-red-star', { minAg: 0.05, flag: 'outsideLaw', redOnly: true }], ['panel-colour-unknown', { minAg: 0.02, flag: 'colourUnknown' }], ['panel-doubtful', { minAg: 0.1, flag: 'doubtful' }]];
  for (const [name, opts] of PANELS) {
    let found = null;
    for (const [, params] of SHOTS) {
      await one({ ...params, dust: '1', panel: '0' }, `find ${name}`);
      found = await b.evaluate(`JSON.parse(JSON.stringify(window.__probeFindDust(${JSON.stringify(opts)})))`);
      if (found) break;
    }
    if (!found) { console.log(`  ${name}: no such star drawn`); entry.captures[name] = null; continue; }
    const sel = await b.evaluate(`window.__probeSelect({ k: ${found.k} }).then((s) => JSON.parse(JSON.stringify(s)))`); await sleep(800);
    await b.capture(path.join(OUT, `${name}.png`));
    entry.captures[name] = { found, lines: sel?.lines ?? null, capture: `${name}.png` };
    console.log(`  ${name}.png: k ${found.k}, A_G ${found.ag.toFixed(3)}, mag ${found.mag.toFixed(2)}: ${JSON.stringify(sel?.lines)}`);
  }
}

/**
 * COS-V2-09: the dust as a volume. Per standard view (near, out150, outside) and per drawing — the camera line (the default), ?dust=0,
 * ?dustview=density, ?dustpath=sun — the frame times (cold start, --reps times) and, for the camera line, the conservation (the light of
 * the frame with and without the dust, GPU and CPU). Then the captures: from outside the sphere towards the galactic centre and towards
 * Taurus, from 150 pc through rho Ophiuchi, the near view; each with the dust, without it and with the density haze.
 */
async function runVolume(b, entry, server) {
  const reps = Number(arg('reps', 3)); const budget = arg('budget', '1500000');
  entry.runs = []; entry.errors = entry.errors ?? []; entry.captures = {};
  const DRAWINGS = { camera: {}, off: { dust: '0' }, density: { dustview: 'density' }, sun: { dustpath: 'sun' } };
  const one = async (params, label) => {
    b.events.length = 0; const from = server.log.length;
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', format: 'levels', budget, ...params }));
    const done = await b.waitFor("['done','drawn','error'].includes(window.__probe?.status) && window.__probe.status", 900000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type))).map((e) => (e.method === 'Runtime.exceptionThrown' ? `exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}` : `${e.params.type}: ${e.params.args.map((x) => x.value ?? x.description).join(' ')}`).slice(0, 500));
    const row = { label, params, status: done, measure: probe.measure ?? null, drawn: probe.drawn ?? null, dustGrid: probe.dustGrid ?? null, dustNote: probe.dustNote ?? null, error: probe.error ?? null, rangeFallback: probe.rangeFallback ?? null, server: served(server, from), console: thrown };
    entry.runs.push(row);
    const m = row.measure;
    if (m?.dustAbsorb) console.log(`    summed light while moving: lines redone at most ${m.dustAbsorb.perFrame} a frame; stale octants max ${m.dustAbsorb.staleMax}, frames with stale ${m.dustAbsorb.framesStale}; weight ${m.dustAbsorb.weight}`); const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '–');
    if (done === 'error') { console.log(`  ${label}: ERROR ${probe.error}`); entry.errors.push(`${label}: ${probe.error}`); }
    else if (m?.light) {
      console.log(`  ${label}: light ${m.light.total.toFixed(3)}; frame ${f(m.frames?.wall)} ms (choice ${f(m.frames?.cpuChoice)}), GPU ${f(m.frames?.gpu)} ms; drawn ${Math.round(m.drawn.stars)} (missing ${m.drawn.missing}, light missing ${m.drawn.lightMissing})`);
      const c = m.conservation; if (c) console.log(`    conservation: GPU ${c.gpuWith.toFixed(2)} / ${c.gpuWithout.toFixed(2)} = ${c.gpuTransmission.toFixed(4)}; CPU ${c.cpuWith.total.toFixed(2)} / ${c.cpuWithout.total.toFixed(2)} = ${c.cpuTransmission.toFixed(4)}; difference ${c.transmissionDiffPercent.toFixed(2)} %; GPU/CPU light ${c.gpuOverCpuWith.toFixed(3)} (with) ${c.gpuOverCpuWithout.toFixed(3)} (without)`);
    } else console.log(`  ${label}: ${done} ${JSON.stringify(row.drawn)}`);
    for (const c of thrown) console.log(`    console ${c}`);
    return row;
  };
  if (!process.argv.includes('--captures-only')) {
    for (let rep = 1; rep <= reps; rep += 1) for (const view of ['near', 'out150', 'outside']) for (const [name, p] of Object.entries(DRAWINGS)) await one({ measure: '1', view, ...p }, `rep ${rep} ${name} ${view}`);
    entry.times = {};
    for (const view of ['near', 'out150', 'outside']) {
      entry.times[view] = {};
      for (const name of Object.keys(DRAWINGS)) {
        const rows = entry.runs.filter((r) => r.params.view === view && r.label.includes(` ${name} `) && r.measure?.frames);
        const med = (sel) => { const v = rows.map(sel).filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
        entry.times[view][name] = { frameMedian: med((r) => r.measure.frames.wall.median), frameP95: med((r) => r.measure.frames.wall.p95), gpuMedian: med((r) => r.measure.frames.gpu?.median), gpuP95: med((r) => r.measure.frames.gpu?.p95), reps: rows.length };
      }
      const t = entry.times[view]; const pct = (a, b) => (a && b ? (100 * (a - b)) / b : null);
      t.dustCostPercent = pct(t.camera.frameMedian, t.off.frameMedian); t.densityCostPercent = pct(t.density.frameMedian, t.camera.frameMedian);
      console.log(`  times ${view}: camera ${t.camera.frameMedian?.toFixed(2)} / ${t.camera.frameP95?.toFixed(2)} ms, off ${t.off.frameMedian?.toFixed(2)} / ${t.off.frameP95?.toFixed(2)}, density ${t.density.frameMedian?.toFixed(2)} / ${t.density.frameP95?.toFixed(2)}, sun ${t.sun.frameMedian?.toFixed(2)} / ${t.sun.frameP95?.toFixed(2)}; the dust costs ${t.dustCostPercent?.toFixed(1)} % of the frame`);
    }
  }
  if (VOLUME_C) {
    // COS-V2-09c: the WebGL2 fallback — the dust of the camera line asked for, on WebGL2: drawn with the Sun line (08b), no error
    entry.webgl2 = {};
    for (const [name, p] of [['near', { view: 'near' }], ['outside', { view: 'outside' }], ['density-asked', { view: 'near', dustview: 'density' }]]) {
      const row = await one({ backend: 'webgl2', ...p }, `webgl2 ${name}`);
      entry.webgl2[name] = { status: row.status, dustMode: row.drawn?.dustMode ?? null, densityView: row.drawn?.densityView ?? null, note: row.dustNote, error: row.error, console: row.console };
      console.log(`  webgl2 ${name}: ${row.status}, dust mode ${row.drawn?.dustMode}, density ${row.drawn?.densityView}; note: ${row.dustNote}${row.error ? `; ERROR ${row.error}` : ''}`);
    }
  }
  if (process.argv.includes('--no-captures')) return;
  const SHOTS = [['outside-towards-galactic-centre', { view: 'outsideGC' }], ['outside-towards-taurus', { view: 'outsideTaurus' }], ['rho-ophiuchi-from-150pc', { view: 'oph150' }], ['near', { view: 'near' }]];
  for (const [file, params] of SHOTS) for (const [name, p] of [['dust', {}], ['no-dust', { dust: '0' }], ['density', { dustview: 'density' }]]) {
    const shot = `${file}-${name}`;
    const row = await one({ ...params, ...p, panel: '0' }, `capture ${shot}`); await sleep(500);
    await b.capture(path.join(OUT, `${shot}.png`)); entry.captures[shot] = row.drawn ?? row.error;
  }
}

/**
 * COS-V2-09b: per standard view (near, out150, outside): the camera line still and moving (?moving=1: a slow orbit of 5 pc, one turn in
 * 240 frames), ?dust=0 still and moving, the density view still (with its check); --reps times from a cold start. Then the captures.
 */
async function runVolumeB(b, entry, server) {
  const reps = Number(arg('reps', 3)); const budget = arg('budget', '1500000');
  entry.runs = []; entry.errors = entry.errors ?? []; entry.captures = {};
  const DRAWINGS = { camera: { moving: '1' }, off: { dust: '0', moving: '1' }, density: { dustview: 'density' } };
  const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '–');
  const one = async (params, label) => {
    b.events.length = 0; const from = server.log.length;
    await b.goto(probeUrl({ backend: 'webgpu', lod: '1', format: 'levels', budget, ...params }));
    const done = await b.waitFor("['done','drawn','error'].includes(window.__probe?.status) && window.__probe.status", 900000);
    const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
    const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type))).map((e) => (e.method === 'Runtime.exceptionThrown' ? `exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}` : `${e.params.type}: ${e.params.args.map((x) => x.value ?? x.description).join(' ')}`).slice(0, 500));
    const row = { label, params, status: done, measure: probe.measure ?? null, drawn: probe.drawn ?? null, dustGrid: probe.dustGrid ?? null, dustNote: probe.dustNote ?? null, error: probe.error ?? null, rangeFallback: probe.rangeFallback ?? null, server: served(server, from), console: thrown };
    entry.runs.push(row);
    const m = row.measure;
    if (m?.dustAbsorb) console.log(`    summed light while moving: lines redone at most ${m.dustAbsorb.perFrame} a frame; stale octants max ${m.dustAbsorb.staleMax}, frames with stale ${m.dustAbsorb.framesStale}; weight ${m.dustAbsorb.weight}`);
    if (done === 'error') { console.log(`  ${label}: ERROR ${probe.error}`); entry.errors.push(`${label}: ${probe.error}`); }
    else if (m?.light) {
      console.log(`  ${label}: still ${f(m.frames?.wall)} ms (CPU ${f(m.frames?.cpuChoice)}, render JS ${f(m.frames?.cpuRender)}, GPU ${f(m.frames?.gpu)}, compute ${f(m.frames?.gpuCompute)}, passes ${m.frames?.cameraPasses})${m.moving ? `; moving ${f(m.moving.wall)} ms (CPU ${f(m.moving.cpuChoice)}, render JS ${f(m.moving.cpuRender)}, GPU ${f(m.moving.gpu)}, compute ${f(m.moving.gpuCompute)}, passes ${m.moving.cameraPasses})` : ''}; drawn ${Math.round(m.drawn.stars)} (missing ${m.drawn.missing}, light missing ${m.drawn.lightMissing})`);
      const c = m.conservation; if (c) console.log(`    conservation: GPU ${c.gpuTransmission.toFixed(4)}, CPU ${c.cpuTransmission.toFixed(4)}, difference ${c.transmissionDiffPercent.toFixed(3)} %; GPU/CPU light ${c.gpuOverCpuWith.toFixed(4)} (with) ${c.gpuOverCpuWithout.toFixed(4)} (without); octants clipped ${c.blobsClipped}`);
      if (m.sunExact) console.log(`    camera at the Sun: ${m.sunExact.stars} stars, A_G not 08b ${m.sunExact.agNotZero} (worst ${m.sunExact.worstAg}), colour not 08b ${m.sunExact.colourNotEqual}`);
      if (m.densityOutside) console.log(`    density: ${m.densityOutside.outside} squares past the sphere, ${m.densityOutside.outsideLit} lit (${m.densityOutside.hazeOutside}); haze inside ${m.densityOutside.hazeInside.toFixed(1)}`);
    } else console.log(`  ${label}: ${done} ${JSON.stringify(row.drawn)}`);
    for (const c of thrown) console.log(`    console ${c}`);
    return row;
  };
  const VIEWS = ['near', 'out150', 'outside'];
  if (!process.argv.includes('--captures-only')) {
    for (let rep = 1; rep <= reps; rep += 1) for (const view of VIEWS) for (const [name, p] of Object.entries(DRAWINGS)) await one({ measure: '1', view, ...p }, `rep ${rep} ${name} ${view}`);
    entry.times = {};
    for (const view of VIEWS) {
      const rows = (name) => entry.runs.filter((r) => r.params.view === view && r.label.includes(` ${name} `) && r.measure?.frames);
      const med = (name, sel) => { const v = rows(name).map(sel).filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
      const block = (name, key) => ({ frameMedian: med(name, (r) => r.measure[key]?.wall.median), frameP95: med(name, (r) => r.measure[key]?.wall.p95), cpuMedian: med(name, (r) => r.measure[key]?.cpuChoice.median), cpuP95: med(name, (r) => r.measure[key]?.cpuChoice.p95),
        renderJsMedian: med(name, (r) => r.measure[key]?.cpuRender?.median), renderJsP95: med(name, (r) => r.measure[key]?.cpuRender?.p95),
        gpuMedian: med(name, (r) => r.measure[key]?.gpu?.median), gpuP95: med(name, (r) => r.measure[key]?.gpu?.p95), computeMedian: med(name, (r) => r.measure[key]?.gpuCompute?.median), computeP95: med(name, (r) => r.measure[key]?.gpuCompute?.p95),
        cameraPasses: med(name, (r) => r.measure[key]?.cameraPasses), reps: rows(name).length });
      const t = { still: block('camera', 'frames'), moving: block('camera', 'moving'), off: block('off', 'frames'), offMoving: block('off', 'moving'), density: block('density', 'frames') };
      const pct = (a, z) => (a && z ? (100 * (a - z)) / z : null);
      t.stillCostPercent = pct(t.still.frameMedian, t.off.frameMedian); t.movingCostPercent = pct(t.moving.frameMedian, t.offMoving.frameMedian);
      entry.times[view] = t;
      console.log(`  times ${view}: still ${t.still.frameMedian?.toFixed(2)} / ${t.still.frameP95?.toFixed(2)} ms (+${t.stillCostPercent?.toFixed(1)} % vs no dust ${t.off.frameMedian?.toFixed(2)} / ${t.off.frameP95?.toFixed(2)}); moving ${t.moving.frameMedian?.toFixed(2)} / ${t.moving.frameP95?.toFixed(2)} ms (+${t.movingCostPercent?.toFixed(1)} % vs no dust moving ${t.offMoving.frameMedian?.toFixed(2)} / ${t.offMoving.frameP95?.toFixed(2)}); density ${t.density.frameMedian?.toFixed(2)} / ${t.density.frameP95?.toFixed(2)}`);
      for (const k of ['still', 'off', 'moving', 'offMoving']) console.log(`    ${k}: CPU choice ${t[k].cpuMedian?.toFixed(2)} / ${t[k].cpuP95?.toFixed(2)}, render JS ${t[k].renderJsMedian?.toFixed(2)} / ${t[k].renderJsP95?.toFixed(2)}, GPU ${t[k].gpuMedian?.toFixed(2)} / ${t[k].gpuP95?.toFixed(2)}, compute ${t[k].computeMedian?.toFixed(2)} / ${t[k].computeP95?.toFixed(2)} ms`);
    }
  }
  if (VOLUME_C) {
    // COS-V2-09c: the WebGL2 fallback — the dust of the camera line asked for, on WebGL2: drawn with the Sun line (08b), no error
    entry.webgl2 = {};
    for (const [name, p] of [['near', { view: 'near' }], ['outside', { view: 'outside' }], ['density-asked', { view: 'near', dustview: 'density' }]]) {
      const row = await one({ backend: 'webgl2', ...p }, `webgl2 ${name}`);
      entry.webgl2[name] = { status: row.status, dustMode: row.drawn?.dustMode ?? null, densityView: row.drawn?.densityView ?? null, note: row.dustNote, error: row.error, console: row.console };
      console.log(`  webgl2 ${name}: ${row.status}, dust mode ${row.drawn?.dustMode}, density ${row.drawn?.densityView}; note: ${row.dustNote}${row.error ? `; ERROR ${row.error}` : ''}`);
    }
  }
  if (process.argv.includes('--no-captures')) return;
  const SHOTS = [['outside-towards-galactic-centre-dust', { view: 'outsideGC' }], ['outside-towards-galactic-centre-density', { view: 'outsideGC', dustview: 'density' }], ['near-dust', { view: 'near' }],
    // the same drawings with the camera line of COS-V2-09 not available any more: ?dustpath=sun (08b) beside them, to see the correction
    ['outside-towards-galactic-centre-sunpath', { view: 'outsideGC', dustpath: 'sun' }], ['near-sunpath', { view: 'near', dustpath: 'sun' }],
    ...(VOLUME_C ? [['near-webgl2', { view: 'near', backend: 'webgl2' }], ['outside-towards-galactic-centre-webgl2', { view: 'outsideGC', backend: 'webgl2' }]] : [])];
  for (const [shot, params] of SHOTS) {
    const row = await one({ ...params, panel: '0' }, `capture ${shot}`); await sleep(500);
    await b.capture(path.join(OUT, `${shot}.png`)); entry.captures[shot] = row.drawn ?? row.error;
  }
  // the captures of the lot before (COS-V2-09 for 09b, COS-V2-09b for 09c) against these, pixel by pixel (decoded by the browser)
  // COS-V2-10 (--out): the same lot's captures before the engine moved (tmp/cos-v2-09c) against those after it
  entry.imageDiff = {}; const prev = outArg && VOLUME_C ? 'cos-v2-09c' : VOLUME_C ? 'cos-v2-09b' : 'cos-v2-09'; const cur = path.relative(path.join(ROOT, 'tmp'), OUT).split(path.sep).join('/');
  const pairs = [['outside-towards-galactic-centre-dust', 'outside-towards-galactic-centre-dust'], ['outside-towards-galactic-centre-density', 'outside-towards-galactic-centre-density'], ['near-dust', 'near-dust'],
    // the WebGL2 fallback against the Sun line drawn on WebGPU (?dustpath=sun): the same drawing
    ...(VOLUME_C ? [['near-sunpath', 'near-webgl2'], ['outside-towards-galactic-centre-sunpath', 'outside-towards-galactic-centre-webgl2']] : [])];
  for (const [a0, z0] of pairs) {
    const shot = a0 === z0 ? a0 : `${a0} -> ${z0}`;
    const before = a0 === z0 ? `/tmp/${prev}/${a0}.png` : `/tmp/${cur}/${a0}.png`; const after = `/tmp/${cur}/${z0}.png`;
    if (!fs.existsSync(path.join(ROOT, before))) { entry.imageDiff[shot] = null; continue; }
    const d = await b.evaluate(`(async () => {
      const load = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('cannot load ' + u)); i.src = u + '?t=' + Date.now(); });
      const [a, z] = await Promise.all([load(${JSON.stringify(before)}), load(${JSON.stringify(after)})]);
      const px = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
      if (a.width !== z.width || a.height !== z.height) return { error: 'sizes differ' };
      const p = px(a); const q = px(z);
      // the whole picture, and (COS-V2-09c) the sky above the legend box (the legend's text may change between lots)
      const diff = (rows) => { let sum = 0; let over8 = 0; let over32 = 0; let la = 0; let lz = 0; const n = a.width * rows;
        for (let i = 0; i < a.width * rows * 4; i += 4) { let m = 0; for (let k = 0; k < 3; k += 1) { const dd = Math.abs(p[i + k] - q[i + k]); sum += dd; m = Math.max(m, dd); la += p[i + k]; lz += q[i + k]; } if (m > 8) over8 += 1; if (m > 32) over32 += 1; }
        return { meanAbs: sum / (3 * n), over8Percent: 100 * over8 / n, over32Percent: 100 * over32 / n, brightnessRatio: lz / la }; };
      const sky = a.height - 150;
      return { width: a.width, height: a.height, ...diff(a.height), aboveLegend: { rows: sky, ...diff(sky) } };
    })()`);
    entry.imageDiff[shot] = d;
    console.log(`  image ${shot}: ${before} -> ${after} mean |d| ${d.meanAbs?.toFixed(3)} (0-255), pixels changed > 8: ${d.over8Percent?.toFixed(3)} %, > 32: ${d.over32Percent?.toFixed(3)} %, brightness after / before ${d.brightnessRatio?.toFixed(4)}${d.aboveLegend ? `; above the legend: mean |d| ${d.aboveLegend.meanAbs.toFixed(3)}, > 8: ${d.aboveLegend.over8Percent.toFixed(3)} %, > 32: ${d.aboveLegend.over32Percent.toFixed(3)} %, brightness ${d.aboveLegend.brightnessRatio.toFixed(4)}` : ''}${d.error ? ` ${d.error}` : ''}`);
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const results = { task: VOLUME_C ? 'COS-V2-09c' : VOLUME_B ? 'COS-V2-09b' : VOLUME ? 'COS-V2-09' : DUST ? 'COS-V2-08b' : CERTAINTY_D ? 'COS-V2-07d' : CERTAINTY_C ? 'COS-V2-07c' : CERTAINTY_B ? 'COS-V2-07b' : CERTAINTY ? 'COS-V2-07' : LEVELS ? 'COS-V2-06' : LOD ? 'COS-V2-03' : 'COS-V2-02', at: new Date().toISOString(), size: SIZE, port: PORT, browsers: {} };
  try {
    for (const name of WANT) {
      const b = await openBrowser(name);
      const entry = { version: b.version, probe: {}, page: null, errors: [] };
      results.browsers[name] = entry;
      console.log(`${name}: ${b.version}`);
      try {
        if (VOLUME_B) { await runVolumeB(b, entry, server); b.close(); await sleep(1500); continue; }
        if (VOLUME) { await runVolume(b, entry, server); b.close(); await sleep(1500); continue; }
        if (DUST) { await runDust(b, entry, server); b.close(); await sleep(1500); continue; }
        if (CERTAINTY) { await runCertainty(b, entry, server); b.close(); await sleep(1500); continue; }
        if (LEVELS) { await runLevels(b, entry, server); b.close(); await sleep(1500); continue; }
        if (LOD) { await runLod(b, entry); b.close(); await sleep(1500); continue; }
        if (process.argv.includes('--smoke')) { // one view per backend, the console errors shown: to debug the page
          for (const backend of ['webgpu', 'webgl2']) {
            b.events.length = 0;
            await b.goto(probeUrl({ backend, view: 'overview' }));
            await b.waitFor("['drawn','error'].includes(window.__probe?.status)", 120000);
            const st = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
            const logs = b.events.filter((e) => e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type)).map((e) => `${e.params.type}: ${e.params.args.map((a) => a.value ?? a.description).join(' ')}`);
            const thrown = b.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
            console.log(`  smoke ${backend}: ${st.status} ${JSON.stringify(st.info)} ${st.error ?? ''}`);
            for (const l of [...logs, ...thrown]) console.log(`    ${l.slice(0, 600)}`);
            await b.capture(path.join(OUT, `smoke-${name}-${backend}.png`));
          }
          b.close(); continue;
        }
        for (const backend of ['webgpu', 'webgl2']) {
          await b.goto(probeUrl({ backend, auto: '1' }));
          const done = await b.waitFor("['done','error'].includes(window.__probe?.status) && window.__probe.status");
          const probe = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
          entry.probe[backend] = probe;
          if (done === 'error') { entry.errors.push(`${backend}: ${probe.error}`); console.log(`  ${backend}: ERROR ${probe.error}`); continue; }
          for (const r of probe.results) console.log(`  ${backend} ${String(r.count).padStart(9)}${r.stress ? ' stress' : ' real  '}  frame ${r.wall.median.toFixed(2)} / ${r.wall.p95.toFixed(2)} ms  GPU ${r.gpu ? `${r.gpu.median.toFixed(2)} / ${r.gpu.p95.toFixed(2)}` : '–'} ms`);
          if (name === WANT[0] && backend === 'webgpu') await b.capture(path.join(OUT, `${name}-webgpu-measured-view.png`));
        }
        await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v1.html`);
        await b.waitFor('Boolean(window.LUMINOMORPHISM_COSMOS?.scene)', 120000);
        const page = await b.evaluate(PAGE_MEASURE);
        entry.page = { ...stats(page.times), info: page.info, size: page.size };
        console.log(`  living-cosmos-v1.html (today, WebGL, full frame) ${page.info.points} points: ${entry.page.median.toFixed(2)} / ${entry.page.p95.toFixed(2)} ms`);
        if (name === WANT[0] && !process.argv.includes('--no-captures')) {
          for (const [file, params] of [['sky-100pc-near-sun', { view: 'near' }], ['sky-100pc-from-100pc', { view: 'edge' }], ['sky-100pc-overview', { view: 'overview' }], ['stress-5M-overview', { view: 'overview', count: '5000000' }]]) {
            await b.goto(probeUrl({ backend: 'webgpu', panel: '0', ...params }));
            await b.waitFor("['drawn','error'].includes(window.__probe?.status)");
            await sleep(500);
            await b.capture(path.join(OUT, `${file}.png`));
            const st = await b.evaluate('JSON.parse(JSON.stringify(window.__probe))');
            console.log(`  capture ${file}.png: ${st.status} ${JSON.stringify(st.drawn ?? st.error)}`);
          }
        }
      } catch (err) { entry.errors.push(String(err.message)); console.log(`  ${name}: ${err.message}`); }
      b.close(); await sleep(1500);
    }
  } finally { server.close(); }
  fs.writeFileSync(path.join(OUT, 'results.json'), `${JSON.stringify(results, null, 1)}\n`);
  console.log(`written ${path.relative(ROOT, path.join(OUT, 'results.json'))}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exitCode = 1; });
