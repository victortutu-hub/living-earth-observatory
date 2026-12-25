// COS-V2-02: runs the WebGPU probe (lab/cosmos-webgpu-probe.html) in Edge and Chrome on this desktop, and measures the page
// living-cosmos.html of today at 100 pc by the same rule (render + wait for the GPU). Local only, explicitly invoked.
//
// Usage: node tools/cosmos-probe/run-probe.mjs [--browsers edge,chrome] [--no-captures] [--port 8798]
// Writes tmp/cos-v2-02/results.json and the captures tmp/cos-v2-02/*.png. Starts its own static server and its own browser
// processes (separate profiles in tmp/), and stops only those. Each browser runs in a real window (a GPU, not a software one),
// with the page at 1920x1080 CSS px, DPR 1.
// COS-V2-03: --lod runs the level-of-detail probe (?lod=1, data of tools/cosmos-tiles-build.mjs in tmp/cos-v2-03) in Edge only:
// light and frame times in three views, WebGPU and WebGL2, and the captures; writes tmp/cos-v2-03/results.json and *.png.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const LOD = process.argv.includes('--lod');
const OUT = path.join(ROOT, 'tmp', LOD ? 'cos-v2-03' : 'cos-v2-02');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8798));
const BROWSERS = {
  edge: { exe: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', debug: 9491 },
  chrome: { exe: 'C:/Program Files/Google/Chrome/Application/chrome.exe', debug: 9492 },
};
const WANT = arg('browsers', LOD ? 'edge' : 'edge,chrome').split(',');
const SIZE = { width: 1920, height: 1080 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.bin': 'application/octet-stream', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel || 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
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

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const results = { task: LOD ? 'COS-V2-03' : 'COS-V2-02', at: new Date().toISOString(), size: SIZE, browsers: {} };
  try {
    for (const name of WANT) {
      const b = await openBrowser(name);
      const entry = { version: b.version, probe: {}, page: null, errors: [] };
      results.browsers[name] = entry;
      console.log(`${name}: ${b.version}`);
      try {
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
        await b.goto(`http://127.0.0.1:${PORT}/living-cosmos.html`);
        await b.waitFor('Boolean(window.LUMINOMORPHISM_COSMOS?.scene)', 120000);
        const page = await b.evaluate(PAGE_MEASURE);
        entry.page = { ...stats(page.times), info: page.info, size: page.size };
        console.log(`  living-cosmos.html (today, WebGL, full frame) ${page.info.points} points: ${entry.page.median.toFixed(2)} / ${entry.page.p95.toFixed(2)} ms`);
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

main().catch((e) => { console.error(e); process.exitCode = 1; });
