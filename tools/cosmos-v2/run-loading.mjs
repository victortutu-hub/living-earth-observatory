// COS-V2-15: what Living Cosmos v2 reads and when, measured from the network of a real browser (Edge), not estimated; the times of the start on
// a slowed network; the second visit; the film of the start; the same image before and after. Local only, explicitly invoked.
//
// Usage: node tools/cosmos-v2/run-loading.mjs --version <before | fixed | v15 | v16 | v16b | v17 | now> --part <inventory,times,second,film,steps,image> [--reps 5]
//        [--screen desktop,phone] [--net 50,20] [--port 8773] [--devtools 9491]
// before: the version of COS-V2-14 as committed (tmp/cos-v2-15/before); fixed: the same with the subtraction of the drawn stars at the start put back. v15: COS-V2-15 as committed (tmp/cos-v2-16/v15); v16: COS-V2-16 (tmp/cos-v2-16b/v16); v16b: COS-V2-16b (tmp/cos-v2-17/v16b); v17: COS-V2-17, copied to a folder of its own as the others are (tmp/cos-v2-17/v17).
// Its own server (launch-server.mjs: the headers of the launch) and its own Edge; stops only those. Writes tmp/cos-v2-15/<version>/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLaunchServer } from './launch-server.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const PORT = Number(arg('port', 8773)); if (!process.argv.includes('--devtools')) process.argv.push('--devtools', '9491');
const { openEdge } = await import('./run-app.mjs');
const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const VERSION = arg('version', 'now'); const PARTS = arg('part', 'inventory').split(','); const REPS = Number(arg('reps', 5));
const OUT = path.join(ROOT, 'tmp/cos-v2-15', `run-${VERSION}`); fs.mkdirSync(OUT, { recursive: true });
const OVERLAY = { before: 'tmp/cos-v2-15/before', fixed: 'tmp/cos-v2-15/before-fixed', v15: 'tmp/cos-v2-16/v15', v16: 'tmp/cos-v2-16b/v16', v16b: 'tmp/cos-v2-17/v16b', v17: 'tmp/cos-v2-17/v17', now: null }[VERSION]; if (OVERLAY === undefined) throw new Error(`--version ${VERSION}`);
const NETS = { free: null, 50: { mbps: 50, ms: 40 }, 20: { mbps: 20, ms: 60 }, 4: { mbps: 4, ms: 100 } }; const SCREENS = { desktop: [1920, 1080, {}], phone: [390, 844, { mobile: true, scale: 2 }] };
const screens = arg('screen', 'desktop,phone').split(','); const nets = arg('net', '50,20').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
const server = await createLaunchServer({ root: ROOT, port: PORT, overlay: OVERLAY ? [['/src/', path.join(ROOT, OVERLAY)], ['/living-cosmos-v2.html', path.join(ROOT, OVERLAY)]] : [] });
const b = await openEdge(path.join(os.tmpdir(), `cos-v2-15-edge-${arg('devtools')}`)) /* on the disk of the system, as a visitor's cache is: on a hard disk the cache itself held starts up for seconds */; // An empty cache: a name of this computer never used before (<name>.localhost), so nothing of it can be in the cache; DevTools' own clearing of the cache hung now and then.
let base = ''; let visits = 0; const fresh = () => { visits += 1; base = `http://v${Date.now().toString(36)}${visits}.localhost:${PORT}`; }; fresh();

// ---- The network, as the browser saw it.
let net = new Map(); await b.send('Network.enable', { maxTotalBufferSize: 1e6, maxResourceBufferSize: 1e5 });
b.on('Network.requestWillBeSent', (p) => { if (p.request.url.startsWith(base)) net.set(p.requestId, { url: p.request.url.slice(base.length), range: p.request.headers.Range ?? p.request.headers.range ?? null, start: p.timestamp, status: null, bytes: 0, cached: false, end: null, failed: null }); });
b.on('Network.requestServedFromCache', (p) => { const r = net.get(p.requestId); if (r) r.cached = true; });
b.on('Network.responseReceived', (p) => { const r = net.get(p.requestId); if (r) { r.status = p.response.status; r.cached ||= p.response.fromDiskCache; } });
b.on('Network.loadingFinished', (p) => { const r = net.get(p.requestId); if (r) { r.bytes = p.encodedDataLength; r.end = p.timestamp; } });
b.on('Network.loadingFailed', (p) => { const r = net.get(p.requestId); if (r) { r.failed = p.errorText; r.end = p.timestamp; } });
const throttle = (n) => b.send('Network.emulateNetworkConditions', n ? { offline: false, latency: n.ms, downloadThroughput: (n.mbps * 1e6) / 8, uploadThroughput: (n.mbps * 1e6) / 8 } : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const total = (list) => list.reduce((s, r) => s + r.bytes, 0);
/** Waits until the browser answers at once (a new name, a browser just started): three small requests in a row under 60 ms. The page is timed from its own request. */
async function answers() { for (let k = 0, good = 0; k < 100 && good < 3; k += 1) { const t = Date.now(); await b.evaluate(`fetch('${base}/tmp/cos-v2-15/blank.html?' + Math.random(), { cache: 'no-store' }).then((r) => r.text()).then(() => 1)`); good = Date.now() - t < 60 ? good + 1 : 0; await sleep(80); } }
/** Opens the page (empty: nothing in the cache nor in the session); answers when its view is complete and at rest. */
async function visit(params = {}, { empty = true, screen = 'desktop', rate = null, before = null, rest = true } = {}) {
  const [w, h, o] = SCREENS[screen]; await b.size(w, h, o); if (empty) fresh(); await throttle(null); await b.goto(`${base}/tmp/cos-v2-15/blank.html`); await b.evaluate('sessionStorage.clear()');
  await answers(); await throttle(rate); net = new Map(); b.consoleLines.length = 0; before?.(); await b.send('Page.navigate', { url: `${base}/living-cosmos-v2.html?${new URLSearchParams(params)}` });
  let s = null; for (let k = 0; k < 600 && !s; k += 1) { await sleep(100); try { s = await b.evaluate('window.__cosmosV2 && location.pathname.endsWith("v2.html") ? window.__cosmosV2.ready.then((s) => ({ status: s.status, error: s.error, backend: s.backend, notes: s.notes, opening: s.opening, firstFrameMs: s.firstFrameMs, origin: performance.timeOrigin })) : null'); } catch (e) { if (!/context|navigat/i.test(e.message)) throw e; } }
  if (!s) throw new Error('the app did not start'); if (s.status === 'error') throw new Error(s.error); if (rest) s.calm = await b.evaluate('window.__cosmosV2.calm()'); await sleep(300);
  s.opening = await b.evaluate('window.__cosmosV2.state.opening'); s.files = await b.evaluate('window.__cosmosV2.files ? JSON.parse(JSON.stringify(window.__cosmosV2.files())) : null'); s.console = b.consoleLines.slice(); return { s, list: [...net.values()] };
}
/** The time origin of the page in the clock of the network events: the start of the request of the page. */
const table = (list, first) => { const t0 = list[0].start; return list.map((r) => ({ file: decodeURIComponent(r.url.split('?')[0]).replace(/^\//, ''), range: r.range, status: r.status, bytes: r.bytes, startMs: Math.round((r.start - t0) * 1000), endMs: r.end ? Math.round((r.end - t0) * 1000) : null, beforeFirst: r.end !== null && (r.end - t0) * 1000 <= first, cached: r.cached, failed: r.failed })); };
/** The table grouped by file. */
function grouped(rows) { const m = new Map(); for (const r of rows) { const e = m.get(r.file) ?? { file: r.file, requests: 0, bytes: 0, beforeFirst: 0, startMs: r.startMs, endMs: 0 }; e.requests += 1; e.bytes += r.bytes; if (r.beforeFirst) e.beforeFirst += r.bytes; e.startMs = Math.min(e.startMs, r.startMs); e.endMs = Math.max(e.endMs, r.endMs ?? 0); m.set(r.file, e); } return [...m.values()].sort((x, y) => y.bytes - x.bytes); }
const mb = (v) => (v / 1e6).toFixed(2); const save = (name, v) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(v, null, 1));
const summary = ({ s, list }) => { const first = s.opening[0]?.ms ?? s.firstFrameMs; const rows = table(list, first); return { steps: s.opening.map((x) => ({ what: x.what, ms: Math.round(x.ms) })), firstMs: Math.round(first), completeMs: Math.round(s.opening.find((x) => x.what === 'complete')?.ms ?? s.firstFrameMs), firstBytes: rows.filter((r) => r.beforeFirst).reduce((a, r) => a + r.bytes, 0), bytes: total(list), requests: list.length, lastMs: Math.max(...rows.map((r) => r.endMs ?? 0)), notes: s.notes, console: s.console, openingFlight: s.files?.openingFlight, mbps: s.files?.mbps }; };
fs.writeFileSync(path.join(ROOT, 'tmp/cos-v2-15/blank.html'), '<!doctype html><title>blank</title>');

try {
  if (PARTS.includes('inventory')) for (const screen of screens) {
    const v = await visit({}, { screen }); const sum = summary(v); const rows = table(v.list, sum.firstMs); const files = grouped(rows); save(`inventory-${screen}.json`, { version: VERSION, screen, backend: v.s.backend, ...sum, unpack: v.s.files, files, rows }); if (v.s.files) console.log(`unpacking: ${JSON.stringify(v.s.files.times)}`);
    console.log(`\n${VERSION} ${screen} (${v.s.backend}): ${mb(sum.bytes)} MB in ${sum.requests} requests; the first image after ${mb(sum.firstBytes)} MB; steps ${JSON.stringify(sum.steps)}`); for (const f of files.filter((x) => x.bytes > 15000)) console.log(`  ${mb(f.bytes).padStart(7)} MB ${String(f.requests).padStart(4)}x  ${String(f.startMs).padStart(5)}-${String(f.endMs).padStart(5)} ms  before the first image ${mb(f.beforeFirst)} MB  ${f.file}`); console.log(`  the others: ${files.filter((x) => x.bytes <= 15000).length} files, ${mb(total(files.filter((x) => x.bytes <= 15000)))} MB`);
  }
  if (PARTS.includes('times')) for (const screen of screens) for (const n of nets) {
    const runs = []; for (let i = 0; i < REPS; i += 1) { const v = await visit({}, { screen, rate: NETS[n] }); const r = summary(v); r.rows = table(v.list, r.firstMs); runs.push(r); console.log(`${VERSION} ${screen} ${n} Mbps run ${i + 1}: first ${r.firstMs} ms (${mb(r.firstBytes)} MB), complete ${r.completeMs} ms, all read by ${r.lastMs} ms, ${mb(r.bytes)} MB, ${JSON.stringify(r.steps)}${r.notes.length ? ` NOTES ${JSON.stringify(r.notes)}` : ''}${r.console.length ? ` CONSOLE ${JSON.stringify(r.console)}` : ''}`); }
    save(`times-${screen}-${n}.json`, runs); console.log(`${VERSION} ${screen} ${n} Mbps: median first ${median(runs.map((r) => r.firstMs))} ms, complete ${median(runs.map((r) => r.completeMs))} ms`);
  }
  if (PARTS.includes('second')) for (const screen of screens) {
    const runs = []; for (let i = 0; i < REPS; i += 1) { await visit({}, { screen }); await sleep(1500); const v = await visit({}, { empty: false, screen, rate: NETS[50], before: () => { server.log.length = 0; } }); const r = summary(v); const rows = table(v.list, r.firstMs); r.sent = server.log.reduce((a, x) => a + x.bytes, 0); r.sentFiles = server.log.filter((x) => x.bytes > 0).map((x) => [x.path.split('/').pop(), x.range, x.bytes]); r.notChanged = server.log.filter((x) => x.status === 304).length; /* what the server sent: DevTools counts the parts of ranges that came from the cache as if they had come over the network */ r.ranges = { asked: rows.filter((x) => x.range).length, network: rows.filter((x) => x.range && x.bytes > 0).length }; r.files = grouped(rows).filter((f) => f.bytes > 0); runs.push(r); console.log(`${VERSION} ${screen} second visit ${i + 1}: the server sent ${(r.sent / 1e3).toFixed(1)} kB (${r.notChanged} answers “not changed”), first ${r.firstMs} ms, complete ${r.completeMs} ms`); }
    save(`second-${screen}.json`, runs); console.log(`  sent again: ${runs.at(-1).sentFiles.sort((x, y) => y[2] - x[2]).slice(0, 8).map((f) => f.join(' ')).join('; ')}`);
  }
  if (PARTS.includes('film')) for (const screen of screens) for (const n of nets) {
    b.frames.length = 0; let at = 0; await b.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1280, maxHeight: 844, everyNthFrame: 1 });
    const v = await visit({}, { screen, rate: NETS[n], before: () => { at = Date.now() / 1000; } }); await b.send('Page.stopScreencast'); const origin = v.s.origin / 1000; const made = [];
    for (const t of [0.5, 1, 2, 3, 5, 8]) { const f = b.frames.filter((x) => x.at <= origin + t).at(-1); if (!f) continue; const name = `start-${screen}-${n}-${t}s.jpg`; fs.writeFileSync(path.join(OUT, name), Buffer.from(f.data, 'base64')); made.push([t, +(f.at - origin).toFixed(3), name]); }
    save(`film-${screen}-${n}.json`, { made, frames: b.frames.length, summary: summary(v) }); console.log(`${VERSION} film ${screen} ${n}: ${b.frames.length} frames; ${JSON.stringify(made)}`);
  }
  if (PARTS.includes('stalls')) { let worst = 0; const until = Date.now() + 1000 * Number(arg('for', 75)); let k = 0; const slow = []; const all = []; while (Date.now() < until) { // starts one after the other: which request stands still
    k += 1; server.log.length = 0; const v = await visit(VERSION === 'now' ? { opening: '0' } : {}, { screen: screens[0], rate: NETS[nets[0]] }); const r = summary(v); all.push([r.firstMs, r.completeMs]); if (r.completeMs > 9000) { const rows = table(v.list, r.firstMs); slow.push({ ...r, rows }); worst = Math.max(worst, r.completeMs); console.log(`SLOW ${k}: ${JSON.stringify(r.steps)}`); for (const x of rows.filter((y) => y.endMs - y.startMs > 1500)) console.log(`   ${x.startMs}-${x.endMs} ${x.bytes} ${x.status} ${x.file.slice(-50)} ${x.range ?? ''}`); } }
    save('stalls.json', slow); console.log(`${k} starts, ${slow.length} slower than 9 s; ${JSON.stringify(all)}`); }
  if (PARTS.includes('steps')) for (const screen of screens) { // the start with the camera still: every picture kept, for the light and the colour from one step to the next (tmp/cos-v2-15/steps.py)
    const dir = path.join(OUT, `steps-${screen}`); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); b.frames.length = 0; await b.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1280, maxHeight: 844, everyNthFrame: 1 });
    const v = await visit({ opening: '0' }, { screen, rate: NETS[50] }); await sleep(500); await b.send('Page.stopScreencast'); const origin = v.s.origin / 1000; for (const f of b.frames.filter((x) => x.at >= origin)) fs.writeFileSync(path.join(dir, `${String(Math.round((f.at - origin) * 1000)).padStart(6, '0')}.jpg`), Buffer.from(f.data, 'base64')); console.log(`${VERSION} steps ${screen}: ${JSON.stringify(summary(v).steps)}`);
  }
  if (PARTS.includes('image')) {
    // the finished view, always the same: no opening flight, the number of stars fixed, everything settled; the light of the HDR image, then the picture
    const { s } = await visit({ opening: '0', stars: '1500000' }); await b.evaluate('window.__cosmosV2.settle()'); await sleep(1500); await b.evaluate('window.__cosmosV2.settle()');
    const light = await b.evaluate('(async () => { const a = window.__cosmosV2; const all = await a.hdrLight(); const stars = await a.hdrLight("stars"); const background = await a.hdrLight("background"); await a.settle(); return { all, stars, background, exposure: a.light().post, sky: a.state.background, drawn: a.state.drawn, legend: a.state.legend }; })()');
    await b.evaluate("document.head.append(Object.assign(document.createElement('style'), { textContent: 'body > *:not(#cv2Stage) { visibility: hidden !important }' }))"); await sleep(500);
    await b.capture(path.join(OUT, 'image.png')); save('image.json', { backend: s.backend, light }); console.log(`${VERSION} image: flux all ${light.all.flux}, stars ${light.stars.flux}, background ${light.background.flux}; the tiers taken out of the background: ${JSON.stringify(light.sky?.on)}; exposure ${light.exposure.exposure}; drawn ${JSON.stringify(light.drawn)}`);
  }
} finally { await throttle(null).catch(() => {}); b.close(); server.close(); server.closeAllConnections?.(); }
