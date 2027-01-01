// COS-V2-11: runs Living Cosmos v2 with its background in Edge on this desktop (local only, explicitly invoked), and Living Cosmos v1
// (living-cosmos-v1.html, only captured, never changed) for the comparison. Its own static server (--port, default 8775) and its own Edge
// (DevTools 9494, a profile in tmp/cos-v2-11/); it stops only those. Writes tmp/cos-v2-11/run/ (captures, results.json).
//   conservation  every combination of tiers in the page: the flux of the stars drawn + the background against the total
//   legend        the words without and with ?debug=1
//   resize        1920x1080 -> 1280x800 -> a phone 390x844 -> turned 844x390, without loading the page again
//   captures      the app with and without the background (3 combinations of tiers); v1 and v2 from the same camera: v1's start
//                 (the 100 pc view) and v1 turned towards the galactic centre
//   times         WebGPU and WebGL2, 3 combinations, the background on (and off, for the cost)
// Usage: node tools/cosmos-v2/run-background.mjs [--port 8775] [--no-times] [--no-captures]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'cos-v2-11', 'run');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8775));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COMBOS = [['100', [100]], ['100-200', [100, 200]], ['100-200-300', [100, 200, 300]]];
const ALL_COMBOS = Array.from({ length: 8 }, (_, m) => [100, 200, 300].filter((_, i) => m & (1 << i)));
const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;

const appUrl = (params) => `http://127.0.0.1:${PORT}/living-cosmos.html?${new URLSearchParams(params)}`;
async function openApp(b, params) {
  b.consoleLines.length = 0; await b.goto(appUrl(params));
  let s = null; for (let k = 0; k < 600 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(500); }
  if (!s) throw new Error(`the app did not start (${JSON.stringify(params)})`);
  if (s.status === 'error') throw new Error(`the app failed: ${s.error}`);
  return s;
}
/** v1 at its start (no opening: reduced motion), its camera once the first frames are drawn. */
async function openV1(b) {
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    b.consoleLines.length = 0; await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v1.html`);
    let done = false; for (let k = 0; k < 480 && !done; k += 1) { done = await b.evaluate('Boolean(window.LUMINOMORPHISM_COSMOS?.opening?.done && window.LUMINOMORPHISM_COSMOS?.camera)'); if (!done) await sleep(250); }
    if (done) { await sleep(2500); return b.evaluate(json('window.LUMINOMORPHISM_COSMOS.camera')); }
  }
  throw new Error(`v1 did not finish its start in 2 x 120 s (console: ${b.consoleLines.join(' | ')})`);

}
/** A drag of the mouse on v1's canvas (dx, dy px), held still before the release (no inertia). */
async function dragV1(b, dx, dy) {
  const x0 = 960; const y0 = 540; const steps = 20;
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
  for (let k = 1; k <= steps; k += 1) { await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + (dx * k) / steps, y: y0 + (dy * k) / steps, button: 'left', buttons: 1 }); await sleep(16); }
  await sleep(300); await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + dx, y: y0 + dy, button: 'left', clickCount: 1 }); await sleep(1500);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const results = { task: 'COS-V2-11', at: new Date().toISOString(), port: PORT, conservation: [], legend: {}, resize: {}, captures: {}, compare: {}, times: {}, errors: [] };
  const server = await createDevServer({ root: ROOT, port: PORT });
  const b = await openEdge(path.join(ROOT, 'tmp', 'cos-v2-11', 'profile-edge')); results.browser = b.version;
  const cap = (name) => b.capture(path.join(OUT, `${name}.png`));
  try {
    await b.size(1920, 1080);
    // ---- conservation in the page, every combination
    const s0 = await openApp(b, { tiers: '100' }); results.start = { backend: s0.backend, background: s0.background, notes: s0.notes, console: b.consoleLines.slice() };
    for (const on of ALL_COMBOS) {
      await b.evaluate(json(`window.__cosmosV2.setTiers(${JSON.stringify(on)})`));
      const bg = await b.evaluate(json('window.__cosmosV2.state.background'));
      results.conservation.push({ on, flux: bg.flux, light: bg.light, negative: bg.negative, brightInBackground: bg.brightInBackground, recomputeMs: bg.recomputeMs });
      console.log(`[${on.join('+') || 'none'}] flux error ${(bg.flux.error * 100).toFixed(5)} %, drawn ${(100 * bg.flux.drawn / bg.flux.total).toFixed(3)} %, negative cells ${bg.negative.cells}, recompute ${bg.recomputeMs.toFixed(0)} ms`);
    }
    // ---- the legend
    results.legend.public = (await openApp(b, { tiers: '100' })).legend;
    results.legend.debug = (await openApp(b, { tiers: '100', debug: '1' })).legend;
    // ---- resize without loading again
    await openApp(b, { tiers: '100,200,300' }); await b.evaluate('window.__cosmosV2.settle()'); await b.evaluate('window.__cosmosV2Marker = 1');
    const sizes = [['desktop-1280x800', 1280, 800, false], ['phone-390x844', 390, 844, true], ['phone-turned-844x390', 844, 390, true], ['desktop-1920x1080', 1920, 1080, false]];
    for (const [name, w, h, mobile] of sizes) {
      await b.size(w, h, { mobile, scale: mobile ? 2 : 1 });
      if (mobile) await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
      await sleep(900); await b.evaluate('window.__cosmosV2.settle()'); await sleep(400);
      const info = await b.evaluate(json(`({ marker: window.__cosmosV2Marker ?? null, size: window.__cosmosV2.state.size, canvas: [document.getElementById('cv2Stage').width, document.getElementById('cv2Stage').height], inner: [innerWidth, innerHeight], dpr: devicePixelRatio, tiers: window.__cosmosV2.state.tiers, strip: [...document.querySelectorAll('.cv2-tier')].map((e) => ({ t: e.dataset.tier, on: e.getAttribute('aria-pressed'), off: e.getAttribute('aria-disabled') })), caption: document.getElementById('cv2Caption').textContent, rings: (window.__cosmosV2.state.rings ?? []).length, navigations: performance.getEntriesByType('navigation').length })`));
      results.resize[name] = { ...info, file: await cap(`resize-${name}`), console: b.consoleLines.slice() };
      console.log(`resize ${name}: canvas ${info.canvas.join('x')}, marker ${info.marker}, tiers ${info.tiers}`);
    }
    await b.send('Emulation.clearDeviceMetricsOverride'); await b.size(1920, 1080);
    if (!process.argv.includes('--no-captures')) {
      // ---- with and without the background
      for (const [name, tiers] of COMBOS) {
        const s = await openApp(b, { tiers: tiers.join(',') }); await b.evaluate('window.__cosmosV2.settle()'); await sleep(500);
        results.captures[`bg-${name}`] = { file: await cap(`app-bg-${name}`), backend: s.backend, drawn: s.drawn, background: s.background };
        await b.evaluate(json('window.__cosmosV2.setSkyOn(false)')); await b.evaluate('window.__cosmosV2.settle()'); await sleep(500);
        results.captures[`nobg-${name}`] = { file: await cap(`app-nobg-${name}`) };
      }
      // ---- v1 and v2 from the same camera
      const views = {};
      views.sun100 = await openV1(b); results.compare.sun100 = { v1: await cap('v1-start-100pc'), camera: views.sun100, console: b.consoleLines.slice() };
      // turn v1 towards the galactic centre: its camera stands at direction(az, el) and looks back at the target; az = 180 deg, el ~ 0
      const az0 = Math.atan2(-views.sun100.forward[1], -views.sun100.forward[0]); const el0 = Math.asin(-views.sun100.forward[2]);
      const dAz = Math.atan2(Math.sin(Math.PI - az0), Math.cos(Math.PI - az0)); // the shortest turn
      await dragV1(b, -dAz / 0.0045, (0.02 - el0) / 0.0045); // v1: az -= dx 0.0045, el += dy 0.0045
      views.centre = await b.evaluate(json('window.LUMINOMORPHISM_COSMOS.camera'));
      results.compare.centre = { v1: await cap('v1-towards-centre'), camera: views.centre };
      await b.send('Emulation.setEmulatedMedia', { features: [] });
      for (const key of ['sun100', 'centre']) {
        const v = views[key];
        for (const [name, tiers] of [['100', [100]], ['100-200-300', [100, 200, 300]]]) {
          await openApp(b, { tiers: tiers.join(',') });
          const drawn = await b.evaluate(json(`window.__cosmosV2.setView(${JSON.stringify({ position: v.position, forward: v.forward, fovDeg: v.fovDeg })})`));
          await b.evaluate('window.__cosmosV2.settle()'); await sleep(500);
          results.compare[key][`v2-${name}`] = { file: await cap(`v2-${key}-${name}`), drawn, view: await b.evaluate(json('window.__cosmosV2.view()')) };
        }
      }
      // side by side
      await b.size(3860, 1140);
      for (const key of ['sun100', 'centre']) {
        const page = `<!DOCTYPE html><html><body style="margin:0;background:#222;display:flex;gap:20px;font:14px system-ui;color:#ddd">`
          + `<figure style="margin:0"><img src="/tmp/cos-v2-11/run/${path.basename(results.compare[key].v1)}" width="1920" height="1080"><figcaption>v1 (living-cosmos-v1.html)</figcaption></figure>`
          + `<figure style="margin:0"><img src="/tmp/cos-v2-11/run/v2-${key}-100.png" width="1920" height="1080"><figcaption>v2 (living-cosmos.html), tier 100 pc, the same camera</figcaption></figure></body></html>`;
        fs.writeFileSync(path.join(OUT, `side-${key}.html`), page);
        await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-11/run/side-${key}.html`); await sleep(900);
        results.compare[key].side = await cap(`side-v1-v2-${key}`);
      }
      await b.size(1920, 1080);
    }
    if (!process.argv.includes('--no-times')) {
      for (const backend of ['webgpu', 'webgl2']) {
        results.times[backend] = {};
        for (const [name, tiers] of COMBOS) {
          const row = {};
          for (const sky of [true, false]) {
            const s = await openApp(b, { tiers: tiers.join(','), ...(backend === 'webgl2' ? { backend } : {}) });
            if (!sky) await b.evaluate(json('window.__cosmosV2.setSkyOn(false)'));
            await b.evaluate('window.__cosmosV2.settle()');
            const m = await b.evaluate(json('window.__cosmosV2.measure(90)'));
            row[sky ? 'withBackground' : 'without'] = { still: m.still, moving: m.moving, drawn: m.drawn, backend: s.backend, dustMode: m.dustMode, recomputeMs: s.background?.recomputeMs ?? null };
            const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '-');
            console.log(`${backend} ${name} ${sky ? 'with' : 'without'} background: still ${f(m.still.wall)} ms, moving ${f(m.moving.wall)} ms, GPU still ${f(m.still.gpu)}`);
          }
          results.times[backend][name] = row;
        }
      }
    }
  } catch (e) { results.errors.push(String(e.stack ?? e)); console.error(e); }
  finally { b.close(); await server.close?.(); fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1)); }
  if (results.errors.length) process.exitCode = 1;
}
main();
