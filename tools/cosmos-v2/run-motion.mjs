// COS-V2-14: runs Living Cosmos v2 in Edge on this desktop for the captures and the measures of the motion: the grouped drawing of the cubes,
// the flights, the search (local only, explicitly invoked). Its own static server (--port, default 8776) and its own Edge (--devtools, default
// 9493, a profile in tmp/cos-v2-14/; two runs at once need other numbers); it stops only those. The captures go to tmp/cos-v2-14/, the numbers to tmp/cos-v2-14/run/<name>.json.
// Usage: node tools/cosmos-v2/run-motion.mjs --part times --backend webgpu --grouped 1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-14'); const RUN = path.join(OUT, 'run');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8776)); const PART = arg('part', ''); const BACKEND = arg('backend', 'webgpu'); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;
const base = () => ({ opening: '0', ...(BACKEND === 'webgl2' ? { backend: 'webgl2' } : {}), ...(arg('grouped', null) === '0' ? { grouped: '0' } : {}) });
const url = (params) => `http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams({ ...base(), ...params })}`;
async function openApp(b, params = {}) {
  b.consoleLines.length = 0; await b.goto(url(params)); let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(200); }
  if (!s || s.status === 'error') throw new Error(`the app failed: ${s?.error ?? `no answer ${await b.evaluate("JSON.stringify([document.readyState, window.__cosmosV2?.state, document.getElementById('cv2Status')?.textContent, performance.now()])")}`} ${b.consoleLines.join(' | ')}`); return s;
}
const app = (b, expr) => b.evaluate(json(`window.__cosmosV2.${expr}`)); const page = (b, expr) => b.evaluate(json(expr));
const short = (s) => (s ? `${s.median.toFixed(1)}/${s.p95.toFixed(1)}` : '-');
/** The frames one at a time: from the start of a frame until the GPU has finished it (--gated). */
function work(frames) { const w = frames.map((x) => x.work).filter((v) => v !== undefined).sort((x, y) => x - y); return w.length ? { workMedian: +w[w.length >> 1].toFixed(1), workP95: +w[Math.floor(w.length * 0.95)].toFixed(1), workLongest: +w.at(-1).toFixed(1) } : {}; }
/** The turns of the exposure (stops) larger than a tenth of a stop, in order: one rise and one fall is a passage, many are pulses. */
function swings(ev, least = 0.1) { const out = []; let low = ev[0]; let high = ev[0]; let way = 0; for (const v of ev) { if (v > high) high = v; if (v < low) low = v; if (way >= 0 && high - v > least) { if (way > 0) out.push(+high.toFixed(2)); way = -1; low = v; high = v; } else if (way <= 0 && v - low > least) { if (way < 0) out.push(+low.toFixed(2)); way = 1; low = v; high = v; } } return out; }
const PARTS = {
  /** The time per frame of the whole sphere of each depth, camera still and moving, as the app chooses its stars; --stars n: a fixed number. */
  async times(b, out) {
    await b.size(1920, 1080); out.rows = {}; const stars = arg('stars', null);
    for (const tiers of ['100', '100,200', '100,200,300']) {
      await openApp(b, { times: '1', ...(stars ? { stars } : {}) }); await app(b, `setTiers([${tiers}])`); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); await app(b, 'settle()');
      const m = await app(b, 'measure(120)'); const light = await app(b, 'hdrLight()'); const draws = await app(b, 'starDraws()'); out.rows[tiers] = { ...m, light, draws };
      console.log(tiers, `draws ${draws} stars ${m.drawn.stars} instances ${m.drawn.instances} flux ${light.flux}`); for (const k of ['still', 'moving']) console.log(`  ${k}: wall ${short(m[k].wall)} choice ${short(m[k].cpuChoice)} encode ${short(m[k].cpuRender)} gpu ${short(m[k].gpu)} compute ${short(m[k].gpuCompute)}`);
    }
  },
  /** Where the processor's time goes while the camera moves, every depth on (the self time of every function). */
  async profile(b, out) {
    await b.size(1920, 1080); await openApp(b, { stars: '1500000', tiers: '100,200,300' }); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); await app(b, 'settle()');
    await b.send('Profiler.enable'); await b.send('Profiler.setSamplingInterval', { interval: 200 }); await b.send('Profiler.start'); const m = await app(b, 'measure(150)'); const { profile } = await b.send('Profiler.stop');
    const self = new Map(); const name = new Map(profile.nodes.map((n) => [n.id, `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`])); profile.samples.forEach((id, i) => self.set(name.get(id), (self.get(name.get(id)) ?? 0) + profile.timeDeltas[i] / 1000));
    out.self = [...self].sort((a, c) => c[1] - a[1]).slice(0, 30); out.moving = m.moving; for (const [n, ms] of out.self) console.log(ms.toFixed(0).padStart(6), n); console.log(short(m.moving.wall), short(m.moving.cpuChoice));
  },
  /** What is written to the GPU per frame while the camera moves (sizes of writeBuffer). */
  async writes(b, out) {
    await b.size(1920, 1080); await openApp(b, { stars: '1500000', tiers: '100,200,300' }); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); await app(b, 'settle()');
    await b.evaluate("(() => { const w = GPUQueue.prototype.writeBuffer; window.__w = {}; GPUQueue.prototype.writeBuffer = function (buf, o, d, ...r) { const n = r.length > 1 ? r[1] * (d.BYTES_PER_ELEMENT ?? 1) : (d.byteLength ?? 0); const t = performance.now(); const x = w.call(this, buf, o, d, ...r); const e = (window.__w[`${buf.label}/${buf.size}`] ??= [0, 0, 0]); e[0] += 1; e[1] += n; e[2] += performance.now() - t; return x; }; })()");
    await app(b, 'measure(100)'); out.writes = await page(b, 'window.__w'); for (const [k, v] of Object.entries(out.writes).sort((a, c) => c[1][2] - a[1][2]).slice(0, 14)) console.log(k, v[0], `${(v[1] / 1e6).toFixed(1)} MB`, `${v[2].toFixed(0)} ms`);
  },
  /** The light and the picture of the same views, one command per cube and all cubes in one: must be the same. */
  async samelight(b, out) {
    await b.size(1920, 1080); out.views = {}; const views = { opening: null, whole: 'whole', near: { position: [30, -20, 15], forward: [0.6, 0.7, -0.2] } };
    for (const grouped of ['0', '1']) { // a fixed number of stars: the same choice both times
      await openApp(b, { grouped, tiers: '100,200,300', stars: '900000' });
      for (const [name, v] of Object.entries(views)) {
        if (v === 'whole') { await b.evaluate("document.getElementById('cv2Whole').click()"); } else if (v) await app(b, `setView(${JSON.stringify(v)})`); else await app(b, `setView({ position: [150, 0, 20], forward: [-1, 0, -0.1] })`);
        await app(b, 'calm()'); await app(b, 'settle()'); const l = await app(b, 'hdrLight()'); const stars = await app(b, 'hdrLight("stars")'); const d = await app(b, 'starDraws()'); (out.views[name] ??= {})[grouped] = { flux: l.flux, stars: stars.flux, max: l.max, bad: l.bad, draws: d };
      }
      out[`singles${grouped}`] = await app(b, 'measureStars([4, 7, 10, 13])');
    }
    for (const [n, v] of Object.entries(out.views)) { v.changePercent = 100 * (v[1].flux / v[0].flux - 1); v.starsChangePercent = 100 * (v[1].stars / v[0].stars - 1); console.log(n, JSON.stringify(v)); }
    console.log(JSON.stringify(out.singles0), JSON.stringify(out.singles1));
  },
  /** A first look: every flight played, its end, its times; --only name. */
  async flights(b, out) {
    await b.size(1920, 1080); await openApp(b, {}); await app(b, 'calm()'); out.flights = {};
    for (const [name, opt] of [['opening', {}], ['star', { target: arg('target', 'Sirius') }], ['lookback', {}], ['back', {}], ['tiers', {}], ...(BACKEND === 'webgpu' ? [['cloud', {}]] : [])]) {
      if (!arg('only', name).split(',').includes(name)) continue;
      const f = await Promise.race([app(b, `flight(${JSON.stringify(name)}, ${JSON.stringify({ ...opt, gated: process.argv.includes('--gated') })})`), sleep(45000).then(() => { throw new Error(`the flight ${name} did not end; console: ${[...new Set(b.consoleLines)].slice(0, 4).join(' | ')}`); })]); await app(b, 'calm()'); const ms = f.frames.slice(1).map((x) => x.ms).sort((x, y) => x - y); const q = (p) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))];
      const ev = f.frames.map((x) => Math.log2(x.exposure)); const pulses = swings(ev);
      const sum = { how: f.how, ms: f.ms, tookMs: Math.round(f.tookMs), frames: ms.length, median: q(0.5), p95: q(0.95), longest: ms.at(-1), ...work(f.frames), sudden: f.frames.reduce((s, x) => s + x.sudden, 0), missingMost: Math.max(...f.frames.map((x) => x.missing)), swings: pulses, evFrom: +ev[0].toFixed(2), evTo: +ev.at(-1).toFixed(2), evLargestStep: +Math.max(...ev.slice(1).map((v, i) => Math.abs(v - ev[i]))).toFixed(3), atEnd: f.atEnd, place: f.place, sun: f.sun };
      out.flights[name] = { ...sum, series: f.frames.map((x) => [+x.u.toFixed(4), +x.ms.toFixed(1), +x.exposure.toPrecision(4), x.sudden, x.missing]) }; console.log(name, JSON.stringify(sum));
    }
    out.notes = await page(b, 'window.__cosmosV2.state.notes'); console.log(JSON.stringify(out.notes));
  },
  /** Pictures of the flights at given moments, each with both looks: --only names --at moments. */
  async look(b, out, shot) {
    await b.size(1920, 1080); await openApp(b); out.films = {};
    for (const name of arg('only', 'opening,star,back,lookback,tiers,cloud').split(',')) for (const [i, t] of arg('at', '0,0.2,0.4,0.6,0.8,1').split(',').map(Number).entries()) {
      const f = await app(b, `film(${JSON.stringify(name)}, ${t}, ${JSON.stringify(arg('target', 'Sirius'))})`); await sleep(120); await shot(`flight-${name}-physical-${i + 1}`); await app(b, 'relook(true)'); await sleep(120); await shot(`flight-${name}-cinematic-${i + 1}`); await app(b, 'relook(false)');
      if (name === 'cloud') f.dust = await app(b, 'throughDust()'); out.films[`${name}-${i + 1}`] = f; console.log(name, i + 1, f.exposure.toFixed(2), JSON.stringify(f.rings.filter((x) => x[1] > 0)), JSON.stringify(f.dust ?? ''));
    }
  },
  /** The page as a visitor uses it on a desktop: search, panel, "Fly to", interruptions, reduced motion, the opening of a new session. */
  async ui(b, out, shot) {
    const key = async (k, code = k) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowDown: 40 }[k] }); }; const mouse = (type, x, y, more = {}) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
    const put = (name, v) => { out[name] = v; console.log(name, JSON.stringify(v)); }; const click = (id) => b.evaluate(`document.getElementById('${id}').click()`); const flying = () => page(b, "document.body.classList.contains('cv2-flying')"); const until = async (expr, ms = 15000) => { for (let t = 0; t < ms; t += 50) { if (await b.evaluate(expr)) return true; await sleep(50); } return false; };
    await b.size(1920, 1080); await openApp(b, {}); await app(b, 'calm()'); const v0 = await app(b, 'view()');
    await b.evaluate("document.getElementById('cv2SearchText').focus()"); await b.send('Input.insertText', { text: 'alde' }); await until("!document.getElementById('cv2SearchList').hidden"); await sleep(200); await shot('search-desktop'); put('found', await page(b, "[...document.querySelectorAll('#cv2SearchList li')].map((e) => e.textContent)"));
    for (const [name, text] of [['synonym', 'alf CMa'], ['hip', 'HIP 91262'], ['gaiaUnnamed', '3446203418109575808'], ['none', 'zzzz']]) put(name, await app(b, `search.type(${JSON.stringify(text)})`));
    await app(b, "search.type('Vega')"); await key('Enter'); await until("document.querySelector('#cv2Prism[open] .cv2-fly')"); await sleep(600); const v1 = await app(b, 'view()'); put('pickKeepsCamera', JSON.stringify(v0.position) === JSON.stringify(v1.position)); await shot('panel-vega-calspec');
    await app(b, "closePanel()"); await app(b, "star('Proxima Centauri')"); await sleep(600); await shot('panel-proxima'); put('flyText', await page(b, "document.querySelector('.cv2-fly')?.textContent ?? null")); await b.evaluate("document.querySelector('.cv2-fly').click()"); await until("window.__cosmosV2.state.flight?.landed === 'star'"); await app(b, 'calm()'); await sleep(300); await shot('arrived-proxima'); put('arrived', { orbit: (await app(b, 'view()')).orbit, share: await app(b, `drawnShare(${(await page(b, 'window.__cosmosV2.state.chosenStar.k'))})`), lookBack: await page(b, "!document.getElementById('cv2LookBack').hidden"), hidden: !(await flying()) });
    await click('cv2LookBack'); await until("window.__cosmosV2.state.flight?.landed === 'lookback'"); await app(b, 'calm()'); await sleep(200); await shot('look-back-from-proxima'); await click('cv2Back'); await sleep(1500); await shot('back-on-the-way'); await key('Escape'); const t0 = Date.now(); await until("window.__cosmosV2.state.flight?.landed === 'free'"); put('escStopsIn', Date.now() - t0); await click('cv2Back'); await until("window.__cosmosV2.state.flight?.landed === 'opening'"); await app(b, 'calm()'); put('backAtOpening', JSON.stringify((await app(b, 'view()')).position) === JSON.stringify(v0.position));
    await click('cv2Journeys'); await sleep(200); await shot('journeys-menu'); await click('cv2GoTiers'); await until("window.__cosmosV2.state.flight?.name === 'tiers' && document.getElementById('cv2FlightSpeed').textContent.includes('light')"); await sleep(3000); const before = await app(b, 'view()'); await mouse('mousePressed', 900, 500); await mouse('mouseMoved', 940, 510); await mouse('mouseMoved', 960, 515); await sleep(60); const after = await app(b, 'view()'); await mouse('mouseReleased', 960, 515); put('dragTakesOver', { flying: await flying(), jumpPc: Math.hypot(...after.position.map((v, i) => v - before.position[i])), r: Math.hypot(...before.position) }); await app(b, 'calm()');
    put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
  /** The opening of a new session, its skip, and reduced motion. */
  async opening(b, out, shot) {
    const put = (name, v) => { out[name] = v; console.log(name, JSON.stringify(v)); }; const at = () => page(b, "(() => { const s = window.__cosmosV2.state; return { flight: s.flight, first: s.firstFrameMs, now: performance.now(), flying: document.body.classList.contains('cv2-flying') }; })()"); const settled = async () => { for (let k = 0; k < 300; k += 1) { if ((await at()).flight?.landed) return; await sleep(30); } };
    await b.size(1920, 1080); const same = async () => { const v = await app(b, 'view()'); const o = await app(b, 'opening()'); return { position: v.position, place: o.place }; };
    await openApp(b, { opening: '1' }); const a = await at(); await settled(); put('first', { startedAtReady: a.flying, endedAfterReadyMs: Math.round((await at()).now - a.now), ...(await same()) });
    await openApp(b, { opening: '1' }); put('secondLoadOfTheSession', { ...(await at()), ...(await same()) });
    await b.evaluate('sessionStorage.clear()'); await openApp(b, { opening: '1' }); await sleep(1500); await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); const t = Date.now(); await settled(); put('skipped', { endedInMs: Date.now() - t, ...(await same()) });
    await b.evaluate('sessionStorage.clear()'); await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await openApp(b, { opening: '1' }); put('reduced', { ...(await at()), ...(await same()) }); const f = await app(b, "flight('star', { target: 'Sirius' })"); put('reducedFlight', { how: f.how, tookMs: Math.round(f.tookMs), framesFlown: f.frames.length, atEnd: f.atEnd, place: f.place }); put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
  /** A phone held upright. */
  async phone(b, out, shot) {
    const put = (name, v) => { out[name] = v; console.log(name, JSON.stringify(v)); }; const until = async (expr) => { for (let t = 0; t < 300; t += 1) { if (await b.evaluate(expr)) return; await sleep(50); } }; await b.size(390, 844, { mobile: true, scale: 2 });
    await openApp(b, {}); await app(b, 'calm()'); await sleep(200); await shot('phone-opening'); await b.evaluate("document.getElementById('cv2SearchOpen').click()"); await app(b, "search.type('sir')"); await sleep(200); await shot('phone-search'); await app(b, 'search.choose(0)'); await until("document.querySelector('#cv2Prism[open] .cv2-fly')"); await sleep(500); await shot('phone-panel'); await b.evaluate("document.querySelector('.cv2-fly').click()"); await sleep(2300); await shot('phone-flying'); await until("window.__cosmosV2.state.flight?.landed"); await app(b, 'calm()'); await sleep(300); await shot('phone-arrived');
    await b.evaluate("document.getElementById('cv2Journeys').click()"); await sleep(200); await shot('phone-journeys'); put('tiersText', await page(b, "document.getElementById('cv2GoTiers').textContent")); const f = await app(b, "film('tiers', 1)"); await sleep(150); await shot('phone-tiers-end'); put('tiersEnd', { tiers: f.drawn.tiers, ms: f.ms, rings: f.rings }); await app(b, "film('cloud', 0.6)"); await sleep(150); await shot('phone-cloud'); put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
  /** A filmed frame is always the same: filmed again after other frames, the light and the picture compared. */
  async film(b, out) {
    await b.size(1920, 1080); await openApp(b, {}); const one = async (name, t) => { const f = await app(b, `film('${name}', ${t})`); const l = await app(b, 'hdrLight()'); const st = await app(b, "hdrLight('stars')"); await app(b, `film('${name}', ${t})`); await app(b, 'relook(false)'); await sleep(100); const { data } = await b.send('Page.captureScreenshot', { format: 'png' }); return { exposure: f.exposure, flux: l.flux, stars: st.flux, n: f.drawn.stars, blobs: f.drawn.blobs, data }; }; out.rows = [];
    for (const [name, t] of [['tiers', 0], ['star', 0.6], ['cloud', 0.5], ['tiers', 0], ['cloud', 0.5], ['star', 0.6], ['tiers', 0]]) { const r = await one(name, t); const old = out.rows.find((x) => x.name === name); const row = { name, t, ...r, sameImage: old ? old.data === r.data : null }; out.rows.push(row); const { data, ...say } = row; console.log(JSON.stringify(say)); }
    for (const r of out.rows) delete r.data;
  },
};
fs.mkdirSync(RUN, { recursive: true }); if (!PARTS[PART]) throw new Error(`no part ${PART}`);
const out = { task: 'COS-V2-14', part: PART, args: process.argv.slice(2), at: new Date().toISOString(), errors: [] }; const server = await createDevServer({ root: ROOT, port: PORT }); const b = await openEdge(path.join(OUT, `profile-edge-${arg('devtools', '9493')}`)); out.browser = b.version;
try { await PARTS[PART](b, out, (n) => b.capture(path.join(OUT, `${n}.png`))); } catch (e) { out.errors.push(String(e.stack ?? e)); console.error(e); process.exitCode = 1; }
out.console = [...new Set(b.consoleLines)].slice(0, 20); if (out.console.length) console.log('console:', out.console.join('\n').slice(0, 3000));
b.close(); await server.close?.(); fs.writeFileSync(path.join(RUN, `${arg('name', PART)}.json`), JSON.stringify(out, null, 1));
process.exit(process.exitCode ?? 0); // an Edge slow to close must not hold the run
