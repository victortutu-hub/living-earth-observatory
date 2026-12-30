// COS-V2-10: runs the v2 app skeleton (living-cosmos-v2.html) in Edge on this desktop, for the captures next to the approved mockup and
// the frame times. Local only, explicitly invoked.
//
// Usage: node tools/cosmos-v2/run-app.mjs [--port 8774] [--no-times] [--no-captures] [--reps 1]
// Starts its own static server (tools/dev-server.mjs, ranges answered 206) on --port and its own Edge (a separate profile in tmp/, a
// real window, DevTools on 9493), and stops only those. Writes tmp/cos-v2-10/: mockup-main.html (the mockup rendered), the captures
// (*.png), results.json.
//   captures: the mockup at 1440x900; the app at 1920x1080 with 100 pc, 100+200, 100+200+300 (WebGPU), each next to the mockup;
//             the app with a chosen star; the app at 390x844 (a phone: 300 pc not offered).
//   times:    per backend (WebGPU, WebGL2) and tier combination, from a cold page: the frame times with the camera still and on the
//             probe's slow orbit (median / p95; engine/session.js frameTimes), what is drawn, the bytes of the tiers.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { renderMockup } from './render-mockup.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'cos-v2-10');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8774)); const DEBUG_PORT = Number(arg('devtools', 9493)); const REPS = Number(arg('reps', 1));
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COMBOS = [['100', [100]], ['100-200', [100, 200]], ['100-200-300', [100, 200, 300]]];

/** COS-V2-11: exported (tools/cosmos-v2/run-background.mjs); profile: the folder of its own Edge profile. */
export async function openEdge(profile = path.join(OUT, 'profile-edge'), more = []) { // more: COS-V2-21, arguments of its own
  const start = () => spawn(EDGE, [`--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-component-update', '--window-size=1960,1240',
    ...(process.argv.includes('--vsync') ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']), /* COS-V2-17b: --vsync: as a visitor has it */ '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...more, 'about:blank'], { stdio: 'ignore' });
  let proc = start(); let target = null; // an Edge of the run before, still closing on this profile, takes the new one with it: started again
  for (let k = 0; k < 60 && !target; k += 1) { await sleep(500); if (proc.exitCode !== null) { proc = start(); continue; } try { target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch (_) { /* not up yet */ } }
  if (!target) { proc.kill(); throw new Error('edge: no DevTools page'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const waiting = new Map(); const consoleLines = []; const frames = []; const listeners = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); return; }
    for (const [name, f] of listeners) if (name === msg.method) f(msg.params); // COS-V2-15: the network events (run-loading.mjs)
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) consoleLines.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    if (msg.method === 'Page.screencastFrame') { frames.push({ at: msg.params.metadata.timestamp, data: msg.params.data }); ws.send(JSON.stringify({ id: 0, method: 'Page.screencastFrameAck', params: { sessionId: msg.params.sessionId } })); } // COS-V2-13: Page.startScreencast
    if (msg.method === 'Runtime.exceptionThrown') consoleLines.push(`exception: ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { id += 1; waiting.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result))); ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 900000 });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const version = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()).Browser;
  return {
    version, send, evaluate, consoleLines, frames, on: (name, f) => { listeners.push([name, f]); },
    async size(width, height, { mobile = false, scale = 1 } = {}) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile }); await send('Emulation.setTouchEmulationEnabled', { enabled: mobile }); },
    async goto(url) { await send('Page.navigate', { url }); await sleep(500); for (let k = 0; k < 240; k += 1) { if (await evaluate('document.readyState') === 'complete') return; await sleep(250); } },
    async capture(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(data, 'base64')); return path.relative(ROOT, file).split(path.sep).join('/'); },
    close() { try { ws.close(); } catch (_) { /* gone */ } proc.kill(); },
  };
}

const appUrl = (params) => `http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams(params)}`;
const waitReady = `window.__cosmosV2 ? window.__cosmosV2.ready.then((s) => JSON.parse(JSON.stringify(s))) : null`;
async function openApp(b, params) {
  b.consoleLines.length = 0; await b.goto(appUrl(params));
  let s = null; for (let k = 0; k < 600 && !s; k += 1) { s = await b.evaluate(waitReady); if (!s) await sleep(500); }
  if (!s) throw new Error(`the app did not start (${JSON.stringify(params)})`);
  if (s.status === 'error') throw new Error(`the app failed: ${s.error}`);
  return s;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const results = { task: 'COS-V2-10', at: new Date().toISOString(), port: PORT, captures: {}, sideBySide: {}, times: {}, errors: [] };
  // the mockup, rendered
  fs.writeFileSync(path.join(OUT, 'mockup-main.html'), renderMockup(fs.readFileSync(path.join(ROOT, 'docs/design/cosmos-v2/Main.dc.html'), 'utf8')));
  fs.writeFileSync(path.join(OUT, 'mockup-mobile.html'), renderMockup(fs.readFileSync(path.join(ROOT, 'docs/design/cosmos-v2/Mobile.dc.html'), 'utf8')));
  const server = await createDevServer({ root: ROOT, port: PORT });
  const b = await openEdge(); results.browser = b.version;
  try {
    if (!process.argv.includes('--no-captures')) {
      await b.size(1440, 900); await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-10/mockup-main.html`); await sleep(800);
      results.captures.mockup = await b.capture(path.join(OUT, 'mockup-main-1440x900.png'));
      await b.size(390, 844); await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-10/mockup-mobile.html`); await sleep(800);
      results.captures.mockupMobile = await b.capture(path.join(OUT, 'mockup-mobile-390x844.png'));
      await b.size(1920, 1080);
      for (const [name, tiers] of COMBOS) {
        const s = await openApp(b, { tiers: tiers.join(',') }); await b.evaluate('window.__cosmosV2.settle()'); await sleep(600);
        const file = await b.capture(path.join(OUT, `app-1920x1080-${name}.png`));
        results.captures[`app-${name}`] = { file, backend: s.backend, dustMode: s.dustMode, drawn: s.drawn, rings: s.rings, view: await b.evaluate('window.__cosmosV2.view()'), console: b.consoleLines.slice() };
        console.log(`capture ${name}: ${s.backend}, ${JSON.stringify(s.drawn)}`);
      }
      // a chosen star (the probe's panel), 100 pc
      await openApp(b, { tiers: '100' }); await b.evaluate('window.__cosmosV2.settle()');
      const sel = await b.evaluate("window.__cosmosV2.pick('auto').then((s) => JSON.parse(JSON.stringify(s)))"); await sleep(600);
      results.captures['app-selected'] = { file: await b.capture(path.join(OUT, 'app-1920x1080-100-selected.png')), selection: sel ? { k: sel.k, lines: sel.lines } : null };
      // side by side: the app (1920x1080) next to the mockup (1440x900), in one picture
      await b.size(3400, 1100);
      for (const [name] of COMBOS) {
        const page = `<!DOCTYPE html><html><body style="margin:0;background:#222;display:flex;gap:20px;align-items:flex-start;font:14px system-ui;color:#ddd">`
          + `<figure style="margin:0"><img src="/tmp/cos-v2-10/app-1920x1080-${name}.png" width="1920" height="1080"></figure>`
          + `<figure style="margin:0"><img src="/tmp/cos-v2-10/mockup-main-1440x900.png" width="1440" height="900"><figcaption style="padding:8px">left: the app (1920x1080, tiers ${name.replace(/-/g, ' + ')} pc); right: Main.dc.html (1440x900, rendered)</figcaption></figure></body></html>`;
        fs.writeFileSync(path.join(OUT, `side-${name}.html`), page);
        await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-10/side-${name}.html`); await sleep(800);
        results.sideBySide[name] = await b.capture(path.join(OUT, `side-by-side-${name}.png`));
      }
      // the phone
      await b.size(390, 844, { mobile: true, scale: 2 });
      const s = await openApp(b, {}); await b.evaluate('window.__cosmosV2.settle()'); await sleep(600);
      const strip = await b.evaluate("[...document.querySelectorAll('.cv2-tier')].map((e) => ({ text: e.textContent, pressed: e.getAttribute('aria-pressed'), disabled: e.getAttribute('aria-disabled'), title: e.title }))");
      results.captures['app-390x844'] = { file: await b.capture(path.join(OUT, 'app-390x844.png')), backend: s.backend, drawn: s.drawn, strip, console: b.consoleLines.slice() };
      await b.evaluate("document.querySelector('.cv2-tier[data-tier=\"300\"]').click()"); await sleep(300);
      results.captures['app-390x844-300-refused'] = { file: await b.capture(path.join(OUT, 'app-390x844-300-refused.png')), caption: await b.evaluate("document.getElementById('cv2Caption').textContent") };
    }
    if (!process.argv.includes('--no-times')) {
      await b.size(1920, 1080);
      for (const backend of ['webgpu', 'webgl2']) {
        results.times[backend] = {};
        for (const [name, tiers] of COMBOS) {
          const rows = [];
          for (let rep = 0; rep < REPS; rep += 1) {
            const s = await openApp(b, { tiers: tiers.join(','), ...(backend === 'webgl2' ? { backend } : {}) });
            await b.evaluate('window.__cosmosV2.settle()');
            const m = await b.evaluate('window.__cosmosV2.measure(90).then((m) => JSON.parse(JSON.stringify(m)))');
            const net = await b.evaluate('window.__cosmosV2.network()');
            rows.push({ firstFrameMs: s.firstFrameMs, network: net, ...m, console: b.consoleLines.slice() });
            const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '-');
            console.log(`${backend} ${name}: still ${f(m.still.wall)} ms, moving ${f(m.moving.wall)} ms (GPU still ${f(m.still.gpu)}); drawn ${m.drawn.stars} stars, ${m.drawn.blobs} blobs, cut cubes ${m.drawn.cutBlocks}; ${net.requests} requests, ${(net.bodyBytes / 1e6).toFixed(1)} MB; first frame ${s.firstFrameMs.toFixed(0)} ms`);
          }
          results.times[backend][name] = rows;
        }
      }
    }
  } catch (e) { results.errors.push(String(e.stack ?? e)); console.error(e); }
  finally { b.close(); await server.close?.(); fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1)); }
  if (results.errors.length) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
