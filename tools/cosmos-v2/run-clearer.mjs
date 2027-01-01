// COS-V2-23: the measures of the clearer interface in Edge on this desktop (local only, explicitly invoked). Its own server (--port, default 8787) and its own Edge (--devtools, default 9497);
// it stops only those. Numbers in tmp/<--out, default cos-v2-23>/run/clearer-<part>-<size>.json, captures in .../captures/.
//   numbers   what the start reads (bytes), the picture of the stars without interface (its SHA-256), how much of the height the commands take
//   hits      30 presses near stars that have a name: how often the star that was meant opens (--way mouse | finger)
import fs from 'node:fs';
import path from 'node:path';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';
import { app, openApp, page, size, sleep, until } from './run-interface.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }; const ROOT = path.resolve(import.meta.dirname, '../..'); const OUT = path.join(ROOT, 'tmp', arg('out', 'cos-v2-23')); const PORT = Number(arg('port', 8787)); const SIZE = arg('size', '1920x1080'); const PART = arg('part', 'numbers'); const WAY = arg('way', SIZE.split('x').some((v) => Number(v) < 500) ? 'finger' : 'mouse'); const TRIES = 30;
/** The same 30 offsets every time: a small generator of its own (mulberry32). */
function chance(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PARTS = {
  async numbers(b, out, shot) {
    await b.send('Network.enable'); await b.send('Network.setCacheDisabled', { cacheDisabled: true }); let bytes = 0; let requests = 0; b.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; requests += 1; });
    await openApp(b, {}, { fresh: true }); await sleep(2500); out.start = { bytes, requests, mb: bytes / 1e6, data: await app(b, 'network()') }; await app(b, 'calm()'); await sleep(300);
    out.commands = await page(b, `(() => { const r = [...document.querySelectorAll('#cv2Head > .cv2-caps, #cv2Search, #cv2Top > *, #cv2Buttons')].map((e) => e.getBoundingClientRect()).filter((x) => x.height > 1).map((x) => [x.top, x.bottom]).sort((a, c) => a[0] - c[0]); let sum = 0; let end = 0; for (const [a, c] of r) { sum += Math.max(0, c - Math.max(a, end)); end = Math.max(end, c); } return { px: sum, percent: 100 * sum / innerHeight }; })()`);
    await openApp(b, { stars: 60000 }); await app(b, 'calm()'); await app(b, 'settle()'); out.stars = [];
    for (let k = 0; k < 2; k += 1) { const s = await b.evaluate("window.__cosmosV2.pixels().then(async (a) => { const q = Uint8Array.from(a, (v) => Math.round(255 * v)); const h = await crypto.subtle.digest('SHA-256', q); return JSON.stringify({ n: q.length, sha: [...new Uint8Array(h)].map((v) => v.toString(16).padStart(2, '0')).join('') }); })"); out.stars.push(JSON.parse(s)); }
  },
  /** A person aims at a star they know the name of, and misses by a little: a mouse by up to 6 px, a finger by up to 16 px. */
  async hits(b, out, shot) {
    await openApp(b); await app(b, 'calm()'); await b.evaluate("document.getElementById('cv2First').hidden = true"); const miss = WAY === 'finger' ? 16 : 6; out.miss = miss; const next = chance(23);
    const all = await page(b, `(async () => { const A = window.__cosmosV2; const rows = await A.names(); const { projectPoint } = await import('/src/cosmos-v2/engine/select.js'); const v = A.view(); const out = []; const top = innerHeight <= 500 ? 62 : 84; const t = Math.tan(v.fovDeg * Math.PI / 360); const f = v.forward; const n = Math.hypot(f[0], f[1]); const right = [f[1] / n, -f[0] / n, 0]; const up = [-f[2] * f[0] / n, -f[2] * f[1] / n, n]; const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
      for (const r of rows) { if (r.k === null) continue; if (A.drawnShare(r.k) < 1) continue; /* only what is on the screen */ const at = A.placeOf(r.k); if (Math.hypot(...at.p) < 0.5) continue; const d = at.p.map((x, i) => x - v.position[i]); const z = dot(d, f); if (z <= 0) continue; const x = (0.5 + dot(d, right) / (2 * z * t * innerWidth / innerHeight)) * innerWidth; const y = (0.5 - dot(d, up) / (2 * z * t)) * innerHeight; const mag = at.absG + 5 * Math.log10(Math.hypot(...d) / 10); if (x < 20 || x > innerWidth - 20 || y < top || y > innerHeight - 120 || !(mag < 8)) continue; out.push({ k: r.k, title: r.title, x, y, mag }); } return out.sort((a, c) => a.mag - c.mag); })()`);
    out.named = all.length; const list = Array.from({ length: TRIES }, (_, i) => all[Math.floor((i * all.length) / TRIES)]); out.tries = [];
    for (const s of list) {
      const [a, d] = [2 * Math.PI * next(), miss * Math.sqrt(next())]; const [x, y] = [s.x + d * Math.cos(a), s.y + d * Math.sin(a)];
      const under = await page(b, `(() => { const e = document.elementFromPoint(${x}, ${y}); return e?.id || e?.className || e?.tagName; })()`); if (WAY === 'finger') { await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(120); for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }); }
      await sleep(80); const opened = await until(b, "document.getElementById('cv2Prism')?.open && Boolean(window.__cosmosV2.state.panel)", 1200 + (await page(b, "Boolean(document.getElementById('cv2Prism')?.open)") ? 8000 : 0)); const got = opened ? await page(b, 'window.__cosmosV2.state.panel') : null; out.tries.push({ meant: s.title, mag: Number(s.mag.toFixed(2)), px: Number(d.toFixed(1)), got: got?.name ?? null, right: got?.k === s.k, under, x: Math.round(x), y: Math.round(y) }); await app(b, 'closePanel()'); await app(b, 'pick(null)'); await sleep(60);
    }
    out.right = out.tries.filter((t) => t.right).length; out.nothing = out.tries.filter((t) => t.got === null).length; out.other = TRIES - out.right - out.nothing;
  },
};
for (const d of ['run', 'captures']) fs.mkdirSync(path.join(OUT, d), { recursive: true }); const server = await createDevServer({ root: ROOT, port: PORT }); const b = await openEdge(path.join(OUT, `profile-${arg('devtools', '9497')}`), ['--disable-background-networking', '--disable-sync', '--disable-features=msEdgeIdentityFeatures,OptimizationHints,Translate,CalculateNativeWinOcclusion']);
const out = { part: PART, size: SIZE, way: WAY, at: new Date().toISOString() }; let failed = null; const shot = async (name) => fs.writeFileSync(path.join(OUT, 'captures', `${SIZE}-${name}.png`), Buffer.from((await b.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
try { await size(b); await PARTS[PART](b, out, shot); } catch (e) { failed = e; out.failed = String(e.stack); console.error(e); } finally { out.console = b.consoleLines.slice(); fs.writeFileSync(path.join(OUT, 'run', `clearer-${PART}-${SIZE}.json`), JSON.stringify(out, null, 1)); b.close(); await server.close?.(); }
console.log(JSON.stringify(out)); process.exit(failed ? 1 : 0);
