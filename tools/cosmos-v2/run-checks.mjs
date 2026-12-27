// COS-V2-15: checks of Living Cosmos v2 in Edge: a hundred flights, some interrupted; the number of stars while the camera moves; the messages when
// something is missing; the marks; WebGL2; the figures of the panels before and after. Local only, explicitly invoked.
// Usage: node tools/cosmos-v2/run-checks.mjs --part <flights|moving|errors|marks|webgl2|panels> [--port 8775] [--devtools 9494] [--from 0 --count 25] [--reps 5]
// Its own server (launch-server.mjs) and its own Edge; stops only those. Writes tmp/cos-v2-15/checks/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLaunchServer } from './launch-server.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; }; if (!process.argv.includes('--devtools')) process.argv.push('--devtools', '9494');
const { openEdge } = await import('./run-app.mjs'); const PORT = Number(arg('port', 8775)); const PART = arg('part', ''); const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const OUT = path.join(ROOT, 'tmp/cos-v2-15/checks'); fs.mkdirSync(OUT, { recursive: true }); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`; const before = [['/src/', path.join(ROOT, 'tmp/cos-v2-15/before')], ['/living-cosmos-v2.html', path.join(ROOT, 'tmp/cos-v2-15/before')]];
const server = await createLaunchServer({ root: ROOT, port: PORT }); const b = await openEdge(path.join(os.tmpdir(), `cos-v2-15-edge-${arg('devtools')}`)); const app = (x) => b.evaluate(json(`window.__cosmosV2.${x}`)); const page = (x) => b.evaluate(json(x));
let host = '127.0.0.1'; // empty: a name never used before, so nothing is in the cache
async function open(params = {}, { empty = false } = {}) {
  b.consoleLines.length = 0; server.log.length = 0; if (empty) host = `c${Date.now().toString(36)}.localhost`; await b.goto(`http://${host}:${PORT}/living-cosmos-v2.html?${new URLSearchParams({ opening: '0', ...params })}`); let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await page('window.__cosmosV2 ? window.__cosmosV2.ready : null'); if (!s) await sleep(100); } if (!s) throw new Error('no answer'); return s;
}
const shot = (name) => b.capture(path.join(OUT, `${name}.png`)); const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))]; const save = (name, v) => fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(v, null, 1));
const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Escape: 27 }[k] }); };
const drag = async (dx) => { const m = (type, x) => b.send('Input.dispatchMouseEvent', { type, x, y: 500, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); await m('mousePressed', 900); for (let i = 1; i <= 5; i += 1) await m('mouseMoved', 900 + (dx * i) / 5); await m('mouseReleased', 900 + dx); };
const message = () => page("(() => { const n = document.getElementById('cv2Note'); return { note: n && !n.hidden ? n.textContent.trim() : null, large: document.getElementById('cv2Error')?.textContent ?? null }; })()");
/** A sequence of chance with a fixed seed (mulberry32). */
const chance = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const PARTS = {
  /** Flights --from … (+ --count) of the hundred of seed 20261227: star, back, lookback, tiers in turn; half are interrupted, at a moment of chance (also while waiting); every tenth at its own speed, the others four times faster. */
  async flights() {
    const r = chance(20261227); const names = ['star', 'back', 'lookback', 'tiers']; const stars = ['Sirius', 'Proxima Centauri', 'Vega', 'Aldebaran', 'Arcturus', 'HIP 87937']; const plan = Array.from({ length: 100 }, (_, i) => { const speed = i % 10 === 9 ? 1 : 0.25; return { i, name: names[i % 4], target: stars[Math.floor(r() * stars.length)], speed, stopAfter: r() < 0.5 ? Math.round(r() * r() * 12000 * speed) : null, by: r() < 0.5 ? 'stop' : 'drag' }; });
    const from = Number(arg('from', 0)); const rows = []; await b.size(1280, 720); await open(); await app('calm()');
    for (const f of plan.slice(from, from + Number(arg('count', 25)))) { let got; try { got = await app(`oneFlight(${JSON.stringify(f.name)}, ${JSON.stringify(f)})`); } catch (e) { got = { how: `threw: ${e.message}`, open: await page('Boolean(document.body.classList.contains("cv2-flying"))') }; } const v0 = await app('view()'); await drag(60); const v1 = await app('view()'); got.dragWorks = v0.orbit.az !== v1.orbit.az; rows.push({ ...f, ...got }); }
    const stuck = rows.filter((x) => x.how === 'stuck' || x.open || x.flying || !x.dragWorks); const count = {}; for (const x of rows) count[x.how] = (count[x.how] ?? 0) + 1; save(`flights-${from}`, rows); console.log(`${rows.length} flights from ${from}: stuck ${stuck.length}; ${JSON.stringify(count)}; interrupted while waiting ${rows.filter((x) => x.interruptedWhileWaiting).length}; notes ${JSON.stringify((await message()))}; console ${JSON.stringify([...new Set(b.consoleLines)])}`); for (const x of stuck) console.log(JSON.stringify(x));
  },
  /** 300 pc, the camera turning about the Sun: --reps runs, each a new page. */
  async moving() {
    const rows = []; await b.size(1920, 1080);
    for (let i = 0; i < Number(arg('reps', 5)); i += 1) {
      await open({ tiers: '100,200,300' }); await b.evaluate("document.getElementById('cv2Whole').click()"); await app('calm()'); await app('settle()'); const t = await app('turn(6000)'); const mv = t.rows.filter((x) => x.moving && x.ms); const ms = mv.map((x) => x.ms); const later = mv.slice(Math.floor(mv.length / 3)); const n = Math.round(q(later.map((x) => x.n), 0.5));
      await app('settle()'); const full = await app(`lightWith(${t.budget})`); const less = await app(`lightWith(${n})`); const rest = t.rows.filter((x) => !x.moving);
      const row = { frames: mv.length, median: q(ms, 0.5), p95: q(ms, 0.95), p95Later: q(later.map((x) => x.ms), 0.95), starsStill: t.budget, starsMoving: n, drawnMoving: less.stars, drawnStill: full.stars, lightPercent: 100 * (less.flux / full.flux - 1), sudden: t.rows.reduce((s, x) => s + x.sudden, 0), restFrames: rest.length, restStars: rest.at(-1)?.stars ?? null, share: t.moving.share }; row.when = t.rows.map((x, k) => [k, x.moving, x.n, x.stars, x.sudden]).filter((x) => x[4] > 0); row.series = t.rows.filter((x, k) => k % 12 === 0).map((x) => [Math.round(x.t - t.rows[0].t), x.n, x.stars, +(x.ms ?? 0).toFixed(1)]); rows.push(row); console.log(JSON.stringify(row));
    }
    save('moving', rows);
  },
  /** What the page says when something is missing. */
  async errors() {
    await b.size(1600, 900); const out = {}; const put = (k, v) => { out[k] = v; console.log(k, JSON.stringify(v)); };
    server.noRange = true; await open({ star: 'Sirius' }, { empty: true }); await sleep(500); const m = await message(); await shot('no-range-star'); const again = server.log.filter((x) => x.range); put('noRange', { ...m, status: await page('window.__cosmosV2.state.status'), stars: await page('window.__cosmosV2.state.drawn?.stars'), rangesAsked: again.map((x) => x.path), whole: server.log.filter((x) => x.bytes > 1e6).map((x) => [x.path.split('/').pop(), x.bytes]) });
    await key('Escape'); put('afterEsc', await message()); const v0 = await app('view()'); await drag(80); put('usable', (await app('view()')).orbit.az !== v0.orbit.az); await b.evaluate("document.querySelector('#cv2Go100, .cv2-tier')?.blur?.()"); server.noRange = false;
    server.fail = /stars-100-|pack-0/; await open({}, { empty: true }); await sleep(300); put('starsFail', await message()); await shot('stars-missing'); await b.evaluate("document.querySelector('#cv2Note button')?.click()"); put('afterButton', await message()); server.fail = null;
    await open({}); await app('calm()'); server.fail = /pack-0/; put('flightFails', { how: await app("oneFlight('star', { target: 'Vega' })").catch((e) => e.message), ...(await message()) }); server.fail = null;
    server.fail = /tmp\/cos-v2-15\/data/; await open({}, { empty: true }); await sleep(300); put('nothing', await message()); await shot('no-sky'); server.fail = null;
    save('errors', out);
  },
  /** The Sun's mark, the chosen star's and the ring, with the legend, on both screens. */
  async marks() {
    for (const [name, w, h, o] of [['desktop', 1920, 1080, {}], ['phone', 390, 844, { mobile: true, scale: 2 }]]) { await b.size(w, h, o); await open(); await app('calm()'); await app('settle()'); await shot(`mark-sun-${name}`); await app("star('Sirius')"); await app('settle()'); await sleep(400); await shot(`mark-star-panel-${name}`); await app('closePanel()'); await sleep(200); await app('settle()'); await shot(`mark-star-${name}`); await b.evaluate("document.getElementById('cv2More').click()"); await sleep(400); await shot(`legend-${name}`); }
  },
  /** WebGL2: never the dust grid. */
  async webgl2() { await b.size(1920, 1080); const s = await open({ backend: 'webgl2' }, { empty: true }); await app('calm()'); await app('settle()'); await shot('webgl2'); console.log(JSON.stringify({ backend: s.backend, steps: s.opening, dust: server.log.filter((x) => /dust/.test(x.path)).map((x) => x.path), bytes: server.log.reduce((a, x) => a + x.bytes, 0), light: (await app('hdrLight()')).flux, ...(await message()), console: b.consoleLines })); },
  /** The panels, before and after: every value the same. */
  async panels() {
    const got = {}; for (const v of ['before', 'now']) { server.overlay = v === 'before' ? before : []; await open({}, { empty: true }); await app('calm()'); got[v] = {}; for (const name of ['Sirius', 'Proxima Centauri', 'Vega', 'Aldebaran', 'Arcturus', 'Fomalhaut', 'HIP 87937', 'HIP 104214', 'HIP 21421', 'HIP 8102']) { try { await app(`star(${JSON.stringify(name)})`); got[v][name] = await app('panel()'); } catch (e) { got[v][name] = e.message.split('\n')[0]; } } }
    save('panels', got); for (const n of Object.keys(got.now)) console.log(n, JSON.stringify(got.before[n]) === JSON.stringify(got.now[n]) ? 'the same' : 'DIFFERENT', JSON.stringify(got.now[n]).length);
  },
};
try { if (!PARTS[PART]) throw new Error(`--part ${PART}?`); await PARTS[PART](); } finally { b.close(); server.close(); server.closeAllConnections?.(); }
