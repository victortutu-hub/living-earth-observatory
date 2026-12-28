// COS-V2-16: runs Living Cosmos v2 in Edge on this desktop for the captures and the measures of the constellations (local only, explicitly invoked). Its own
// static server (--port, default 8779) and its own Edge (--devtools, default 9497, a profile in tmp/cos-v2-16/); it stops only those. The captures go to
// tmp/cos-v2-16/captures/ (or tmp/<--out>/), the numbers to tmp/cos-v2-16/run/<name>.json. Usage: node tools/cosmos-v2/run-constellations.mjs --part look --only Ori
//   look    the way from the Earth to the side in five filmed pictures (--only Ori,UMa  --light cinematic)
//   light   the light seen from the Sun with the stars of the figure in the background, at their place, and half way
//   flight  the times of the frames of the flight to the side (--only  --backend webgl2)
//   ui      the page as a visitor uses it: the list, the flights, Stop, Esc, the slider, a drag, a click, the search, closing
//   dim     COS-V2-16b: the dimming: the factor said and applied, the light of the figure and the exposure with and without it, the picture after closing
//   other   COS-V2-16b: the stars where Gaia and Hipparcos disagree and the other published distances, in the panel
//   panels  the explanations and the panel of a star that is not among those of the page
//   links   ?constellation= with and without &t=, ?star=; leaving a constellation by another flight
//   phone   the same on a phone held upright; reduced  with prefers-reduced-motion
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'cos-v2-16'); const RUN = path.join(OUT, 'run'); const SHOTS = path.join(OUT, 'captures');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8779)); const PART = arg('part', ''); const BACKEND = arg('backend', 'webgpu'); const ONLY = arg('only', 'Ori,UMa,Cas,Cyg,Sco,Cru').split(','); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;
async function openApp(b, params = {}) {
  b.consoleLines.length = 0; await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams({ opening: '0', ...(BACKEND === 'webgl2' ? { backend: 'webgl2' } : {}), ...params })}`); let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(200); }
  if (!s || s.status === 'error') throw new Error(`the app failed: ${s?.error ?? 'no answer'} ${b.consoleLines.join(' | ')}`); return s;
}
const app = (b, expr) => b.evaluate(json(`window.__cosmosV2.${expr}`)); const page = (b, expr) => b.evaluate(json(expr)); const figure = (b) => page(b, 'window.__cosmosV2.state.figure');
const until = async (b, expr, ms = 20000) => { for (let t = 0; t < ms; t += 50) { if (await b.evaluate(expr)) return true; await sleep(50); } return false; };
const key = async (b, k) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[k] }); };
const mouse = (b, type, x, y) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
const button = (b, text, root = '#cv2FigureBar') => b.evaluate(`[...document.querySelectorAll('${root} button')].find((e) => e.textContent.startsWith(${JSON.stringify(text)})).click()`);
const landed = (b) => until(b, "window.__cosmosV2.state.flight?.landed && !document.body.classList.contains('cv2-flying')");
const PARTS = {
  async look(b, out, shot) {
    await b.size(1920, 1080); await openApp(b, arg('light', null) ? { light: arg('light') } : {}); out.frames = {}; const look = arg('light', 'physical');
    for (const a of ONLY) for (const t of [0, 0.25, 0.5, 0.75, 1]) { await app(b, `film('figure', ${t}, '${a}')`); await sleep(120); await shot(`${a}-${look}-${t * 100}`); const f = await figure(b); out.frames[`${a}-${t}`] = f; console.log(a, t, JSON.stringify(f)); }
  },
  async light(b, out) {
    await b.size(1920, 1080); await openApp(b, { stars: '900000' }); out.rows = [];
    for (const a of ONLY) {
      const pose = await page(b, `window.__cosmosV2.figures().then((m) => m.open('${a}', { still: true })).then((c) => c.path.earth)`); await app(b, `setView(${JSON.stringify(pose)})`); await app(b, 'calm()'); await app(b, 'settle()'); const moved = await figure(b); const row = { a, moved: moved.moved };
      for (const share of [1, 0.5, 0]) { await app(b, `setFigureShare(${share})`); row[`share${share}`] = (await app(b, 'hdrLight()')).flux; }
      await page(b, "window.__cosmosV2.figures().then((m) => { m.close({ camera: false }); })"); await app(b, 'calm()'); await app(b, 'settle()'); row.closed = (await app(b, 'hdrLight()')).flux; row.mesh = await app(b, 'figureStars()');
      for (const k of ['share1', 'share0.5', 'share0']) row[`${k}Percent`] = +(100 * (row[k] / row.closed - 1)).toFixed(5); out.rows.push(row); console.log(JSON.stringify(row));
    }
  },
  async dim(b, out, shot) {
    await b.size(1920, 1080); await openApp(b, { stars: '900000' }); out.rows = [];
    // numbers worked out in the page: the arrays stay there. own: the stars of the figure alone; the rest: the image without them
    await b.evaluate(`window.__dim = { keep: {}, async take(name) { this.keep[name] = await window.__cosmosV2.lights(); return { keep: this.keep[name].keep, exposure: this.keep[name].exposure }; },
      compare() { const { on, off } = this.keep; const n = on.all.length; let same = 0; let worst = 0; let extra = 0; let own = 0; let left = 0; let rest = 0; let restSeen = 0; for (let i = 0; i < n; i += 1) { if (i % 4 === 3) continue; const a = on.all[i]; const f = on.focus[i]; const s = on.seen[i]; if (a !== off.all[i]) same += 1; const want = a * on.keep + f * (1 - on.keep); if (want > 1e-6) worst = Math.max(worst, Math.abs(s / want - 1)); if (f > 1e-3) extra = Math.max(extra, f / a - 1); own += f; left += s - on.keep * (a - f); rest += a - f; restSeen += s - f; }
        return { imageChangedByDimming: same, composedWorst: worst, figureMoreThanInImage: extra, figureLight: left / own - 1, restDivided: rest / restSeen, peaks: this.peaks(on.focus) }; },
      peaks(a) { const W = 1920; const H = a.length / 4 / W; let n = 0; const v = (x, y) => a[4 * (y * W + x) + 1]; for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const c = v(x, y); if (c > 0 && c >= v(x - 1, y) && c > v(x + 1, y) && c >= v(x, y - 1) && c > v(x, y + 1)) n += 1; } return n; },
      equal(a, b) { const x = this.keep[a].all; const y = this.keep[b].all; let n = 0; let most = 0; for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) { n += 1; most = Math.max(most, Math.abs(x[i] / y[i] - 1)); } return { numbersThatDiffer: n, most, exposure: this.keep[a].exposure === this.keep[b].exposure, keep: [this.keep[a].keep, this.keep[b].keep] }; } }; 1`);
    for (const a of ONLY) for (const t of [0, 1]) {
      const set = (on) => b.evaluate(`window.__cosmosV2.figures().then((m) => m.dim(${on}))`); const said = () => page(b, "document.querySelector('.cv2-figure-dim span').textContent"); await set(true); const f = await app(b, `film('figure', ${t}, '${a}')`); const on = await page(b, "window.__dim.take('on')"); const words = await said();
      await set(false); await until(b, "window.__cosmosV2.state.figure?.dim.factor === 1"); await app(b, `film('figure', ${t}, '${a}')`); const off = await page(b, "window.__dim.take('off')"); const row = { a, t, words, applied: 1 / on.keep, ...await page(b, 'window.__dim.compare()'), exposure: [on.exposure, off.exposure, f.exposure], wordsOff: await said(), keepOff: off.keep }; await sleep(100); if (a === ONLY[0]) await shot(`${a}-dim-off-${t * 100}`); await set(true); out.rows.push(row); console.log(JSON.stringify(row));
    }
    // closing: the same view, before any constellation was open and after one was closed
    await openApp(b, { stars: '900000' }); const view = async () => { await app(b, "film('opening', 1)"); await sleep(200); }; // a filmed picture: the exposure starts from the same place each time
    const picture = async () => (await b.send('Page.captureScreenshot', { format: 'png' })).data; await b.evaluate("document.getElementById('cv2Flight').style.visibility = 'hidden'"); /* it names the last flight */ await view(); const p0 = await picture(); await b.evaluate("window.__was = null; window.__cosmosV2.lights().then((v) => { window.__was = v; })"); await until(b, 'window.__was !== null');
    await page(b, "window.__cosmosV2.figures().then((m) => m.open('Ori', { still: true })).then(() => 1)"); await sleep(300); const during = await page(b, "window.__cosmosV2.lights().then((v) => v.keep)"); await page(b, "window.__cosmosV2.figures().then((m) => { m.close({ camera: false }); return 1; })"); await until(b, "document.getElementById('cv2Figure').hidden"); await view(); const p1 = await picture(); for (const [n, p] of [['before', p0], ['after', p1]]) fs.writeFileSync(path.join(SHOTS, `closed-${n}.png`), Buffer.from(p, 'base64'));
    out.closed = await page(b, "window.__cosmosV2.lights().then((v) => { const w = window.__was; let n = 0; let most = 0; for (let i = 0; i < v.all.length; i += 1) if (v.all[i] !== w.all[i]) { n += 1; most = Math.max(most, Math.abs(v.all[i] - w.all[i]) / Math.max(w.all[i], 1e-9)); } return { numbersThatDiffer: n, of: v.all.length, most, keep: v.keep, exposure: [w.exposure, v.exposure] }; })"); out.closed.during = during; out.closed.pictureTheSame = p1 === p0; console.log(JSON.stringify(out.closed));
  },
  async other(b, out, shot) {
    await b.size(1920, 1080); await openApp(b, {}); const band = () => page(b, "document.querySelector('[data-band=distance]').innerText"); const how = () => b.evaluate("document.querySelector('[data-band=distance] .cv2-how').click()");
    for (const s of ['Betelgeuse', 'Saiph', 'Mintaka', 'Polaris', 'Deneb', 'Rigel']) { await app(b, `figureStar('${s}')`); await sleep(600); await shot(`panel-${s}`); await how(); await sleep(150); out[s] = await band(); if (['Saiph', 'Mintaka'].includes(s)) await shot(`panel-${s}-how`); await app(b, 'closePanel()'); }
    // the same star reached by the search, on a page where no constellation was opened; and stars that must not say it
    for (const s of ['Phecda', 'Sirius', 'Vega', 'Proxima Centauri']) { await openApp(b, {}); await app(b, `star('${s}')`); await sleep(600); if (s === 'Phecda') await shot('panel-Phecda-search'); await how(); await sleep(100); out[`search ${s}`] = await band(); }
    console.log(JSON.stringify(out, null, 1));
  },
  async flight(b, out) {
    await b.size(1920, 1080); await openApp(b, {}); await app(b, 'calm()'); out.flights = {};
    for (const a of ONLY) { const f = await app(b, `flight('figure', { target: '${a}', gated: ${process.argv.includes('--gated')} })`); const ms = f.frames.map((x) => x.ms).slice(1).sort((x, y) => x - y); const q = (p) => +ms[Math.min(ms.length - 1, Math.floor(ms.length * p))].toFixed(2); const work = f.frames.map((x) => x.work).filter((x) => x !== undefined).sort((x, y) => x - y);
      const row = { how: f.how, ms: f.ms, tookMs: Math.round(f.tookMs), frames: ms.length, median: q(0.5), p95: q(0.95), longest: ms.at(-1), ...(work.length ? { workMedian: work[work.length >> 1], workP95: work[Math.floor(work.length * 0.95)] } : {}), sudden: f.frames.reduce((s, x) => s + x.sudden, 0), missing: Math.max(...f.frames.map((x) => x.missing)), stars: f.frames.at(-1).stars, atEnd: f.atEnd, place: f.place }; out.flights[a] = row; console.log(a, JSON.stringify(row)); await app(b, 'calm()'); }
  },
  async ui(b, out, shot) {
    const put = (n, v) => { out[n] = v; console.log(n, JSON.stringify(v)); }; await b.size(1920, 1080); await openApp(b, {}); await app(b, 'calm()'); await shot('ui-start'); put('dataBefore', await page(b, "performance.getEntriesByType('resource').filter((e) => /constellation|cos-v2-16/.test(e.name)).length"));
    await b.evaluate("document.getElementById('cv2Constellations').click()"); await until(b, "document.querySelector('#cv2FigureList:not([hidden])')"); await sleep(300); await shot('ui-list'); put('list', await page(b, "({ all: document.querySelectorAll('#cv2FigureList li').length, first: [...document.querySelectorAll('.cv2-figure-first button')].map((e) => e.textContent) })"));
    put('dataLoaded', await page(b, "performance.getEntriesByType('resource').filter((e) => /constellation|cos-v2-16/.test(e.name)).map((e) => [e.name.split('/').pop(), e.encodedBodySize])"));
    await b.send('Input.insertText', { text: 'swan' }); await sleep(100); put('listSearch', await page(b, "[...document.querySelectorAll('#cv2FigureList li')].map((e) => e.textContent)")); await key(b, 'Escape'); put('escClosesList', await page(b, "document.getElementById('cv2FigureList').hidden"));
    await b.evaluate("document.getElementById('cv2Constellations').click()"); await sleep(200); await button(b, 'Orion', '#cv2FigureList'); await sleep(1500); await shot('ui-coming'); await landed(b); await app(b, 'calm()'); await sleep(300); await shot('ui-orion-earth'); put('earth', await figure(b)); const e0 = await app(b, 'view()');
    await button(b, 'See it in depth'); const t0 = Date.now(); await sleep(3500); await shot('ui-orion-flying'); await landed(b); put('depthMs', Date.now() - t0); await app(b, 'calm()'); await sleep(300); await shot('ui-orion-side'); put('side', await figure(b));
    await b.evaluate("(() => { const s = document.querySelector('#cv2FigureBar input'); s.value = '400'; s.dispatchEvent(new Event('input')); })()"); await sleep(200); put('slider', await figure(b)); await shot('ui-orion-slider'); await b.evaluate("(() => { const s = document.querySelector('#cv2FigureBar input'); s.value = '0'; s.dispatchEvent(new Event('input')); })()"); await sleep(200); const e1 = await app(b, 'view()'); put('sliderBackExact', JSON.stringify([e0.position, e0.forward, e0.up]) === JSON.stringify([e1.position, e1.forward, e1.up]));
    await mouse(b, 'mousePressed', 1300, 850); await mouse(b, 'mouseMoved', 1330, 850); await mouse(b, 'mouseMoved', 1380, 860); await mouse(b, 'mouseReleased', 1380, 860); await sleep(200); put('dragged', await figure(b)); await shot('ui-orion-dragged'); await b.evaluate("(() => { const s = document.querySelector('#cv2FigureBar input'); s.value = '500'; s.dispatchEvent(new Event('input')); })()"); await sleep(1100); put('sliderCatches', await figure(b));
    await button(b, 'See it in depth'); await sleep(1500); await key(b, 'Escape'); await landed(b); put('escStops', { figure: await figure(b), flight: await page(b, 'window.__cosmosV2.state.flight') });
    await button(b, 'Constellations'); await sleep(200); await button(b, 'Crux', '#cv2FigureList'); await sleep(300); await landed(b); await app(b, 'calm()'); await shot('ui-crux-earth'); put('crux', await figure(b));
    const p = await page(b, "window.__cosmosV2.figures().then((m) => { const f = m.on; const s = f.stars.find((x) => x.name === 'Imai'); return s.at; })"); put('imaiAt', p); const box = (await figure(b)).names.find((n) => n.name === 'Imai'); put('labels', (await figure(b)).names.map((n) => n.name)); put('imaiLabel', box);
    await key(b, 'Escape'); await sleep(400); put('escCloses', { on: await figure(b), flight: await page(b, 'window.__cosmosV2.state.flight') }); await landed(b); await app(b, 'calm()'); await sleep(300); await shot('ui-closed'); const v = await app(b, 'view()'); const o = await app(b, 'opening()'); put('closedAt', { position: v.position, up: v.up ?? null, fov: v.fovDeg, place: o.place, mesh: await app(b, 'figureStars()') });
    for (const text of ['Betelgeuse', 'Rigel', 'Deneb', 'Antares', 'Polaris', 'HIP 27989']) put(`search ${text}`, (await app(b, `search.type('${text}')`)).map((x) => [x.title, x.matched, x.k, x.star]));
    await app(b, "search.type('Betelgeuse')"); await sleep(200); await shot('search-betelgeuse'); await app(b, 'search.choose(0)'); await until(b, "document.querySelector('#cv2Prism[open] .cv2-fly')"); await sleep(500); await shot('panel-betelgeuse'); put('fly', await page(b, "document.querySelector('.cv2-fly').textContent")); await b.evaluate("document.querySelector('.cv2-fly').click()"); await sleep(400); await landed(b); await app(b, 'calm()'); await sleep(200); await shot('ui-orion-from-panel'); put('fromPanel', (await figure(b))?.abbr);
    put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
  async panels(b, out, shot) {
    await b.size(1920, 1080); await openApp(b, {}); const open = async (n) => { const list = await page(b, `(() => { const all = [...document.querySelectorAll('.cv2-how')]; all.forEach((e, i) => { if (${JSON.stringify(n)}.includes(i)) e.click(); }); return all.length; })()`); await sleep(200); return list; };
    const texts = () => page(b, "[...document.querySelectorAll('.cv2-band')].map((e) => e.innerText)"); await app(b, "star('Sirius')"); await sleep(500); await open([0, 1]); await shot('how-sirius-temperature-distance'); await app(b, "star('Proxima Centauri')"); await sleep(500); const n = await open([0, 1, 2, 3, 4, 5, 6]); out.proxima = { buttons: n, texts: await texts() }; await b.evaluate("document.querySelector('[data-band=motion]').scrollIntoView()"); await sleep(300); await shot('how-proxima-encounter');
    await app(b, "star('Vega')"); await sleep(500); await open([2, 3, 4, 5]); await b.evaluate("document.querySelector('[data-band=dust]').scrollIntoView()"); await sleep(300); await shot('how-vega-dust-speed'); out.vega = await texts();
    for (const s of ['Betelgeuse', 'bet Phe', 'Polaris', 'Alnilam', 'Mizar']) { await app(b, `figureStar('${s}')`); await sleep(700); out[s] = await texts(); await shot(`panel-${s.replace(' ', '-')}`); await app(b, 'closePanel()'); }
    console.log(JSON.stringify(out, null, 1));
  },
  async phone(b, out, shot) {
    const put = (n, v) => { out[n] = v; console.log(n, JSON.stringify(v)); }; await b.size(390, 844, { mobile: true, scale: 2 }); await openApp(b, {}); await app(b, 'calm()'); await shot('phone-start'); await b.evaluate("document.getElementById('cv2Constellations').click()"); await until(b, "document.querySelector('#cv2FigureList:not([hidden])')"); await sleep(300); await shot('phone-list');
    await button(b, 'Orion', '#cv2FigureList'); await sleep(300); await landed(b); await app(b, 'calm()'); await sleep(300); await shot('phone-orion-earth'); put('earth', await figure(b)); await button(b, 'See it in depth'); await sleep(300); await landed(b); await app(b, 'calm()'); await sleep(300); await shot('phone-orion-side'); put('side', await figure(b)); await b.evaluate("window.__cosmosV2.setCinematic(true)"); await sleep(800); await shot('phone-orion-side-cinematic'); await b.evaluate("window.__cosmosV2.setCinematic(false)");
    await button(b, 'Constellations'); await sleep(300); await button(b, 'Ursa Major', '#cv2FigureList'); await sleep(300); await landed(b); await app(b, 'calm()'); await sleep(300); await shot('phone-uma-earth'); await app(b, "figureStar('Betelgeuse')"); await sleep(700); await b.evaluate("document.querySelector('.cv2-how').click()"); await sleep(300); await shot('phone-panel-how'); await app(b, 'closePanel()');
    await b.size(844, 390, { mobile: true, scale: 2 }); await sleep(1500); await app(b, 'calm()'); await shot('phone-turned-uma'); put('turned', await figure(b)); put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
  /** The links: a filmed picture (twice the same), a constellation, a star that is not among those of the page; a flight away stopped half way; a wrong name. */
  async links(b, out, shot) {
    const put = (n, v) => { out[n] = v; console.log(n, JSON.stringify(v)); }; await b.size(1920, 1080); const pictures = []; for (let i = 0; i < 2; i += 1) { await openApp(b, { constellation: 'Ori', t: '0.5' }); await sleep(300); pictures.push((await b.send('Page.captureScreenshot', { format: 'png' })).data); } put('filmedTwiceTheSame', pictures[0] === pictures[1]); put('filmed', await page(b, 'window.__cosmosV2.state.filmed'));
    await openApp(b, { constellation: 'cas' }); await landed(b); await app(b, 'calm()'); put('opened', (await figure(b))?.abbr); await button(b, 'See it in depth'); await sleep(300); await landed(b); await b.evaluate("window.__cosmosV2.flyTo('Sirius')"); await until(b, "window.__cosmosV2.state.flight?.name === 'star' && document.getElementById('cv2FlightSpeed').textContent.includes('light')"); await sleep(900); const v0 = await app(b, 'view()'); await key(b, 'Escape'); await landed(b); const v1 = await app(b, 'view()'); put('stoppedOnTheWay', { figure: await figure(b), up0: v0.up, up: v1.up, fov0: v0.fovDeg, fov: v1.fovDeg, place: (await app(b, 'opening()')).place }); await shot('links-stopped'); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); const v2 = await app(b, 'view()'); put('wholeAfter', { up: v2.up ?? null, fov: v2.fovDeg, mesh: await app(b, 'figureStars()') });
    await openApp(b, { star: 'Betelgeuse' }); await sleep(800); put('star', await page(b, 'window.__cosmosV2.state.panel')); await app(b, 'closePanel()'); await sleep(300); await shot('links-star-betelgeuse'); await openApp(b, { constellation: 'Cru' }); await landed(b); await app(b, 'calm()'); await sleep(500); const at = (await figure(b)).names.find((n) => n.name === 'Imai').box; for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: at.x - 11, y: at.y + at.h / 2, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); await sleep(1200); put('clicked', { panel: await page(b, 'window.__cosmosV2.state.panel'), selected: await page(b, 'window.__cosmosV2.state.selected ?? null') }); await shot('links-clicked-imai');
    await openApp(b, { constellation: 'Xyz' }); await sleep(1200); put('wrong', await page(b, 'window.__cosmosV2.state.notes'));
  },
  async reduced(b, out, shot) {
    const put = (n, v) => { out[n] = v; console.log(n, JSON.stringify(v)); }; await b.size(1920, 1080); await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await openApp(b, {}); await app(b, 'calm()'); const f = await app(b, "flight('figure', { target: 'Ori' })"); put('jump', { how: f.how, tookMs: Math.round(f.tookMs), flown: f.frames.length, atEnd: f.atEnd }); await app(b, 'calm()'); await shot('reduced-side'); put('side', await figure(b)); await key(b, 'Escape'); await sleep(1500); put('closed', [await figure(b), (await app(b, 'opening()')).place]); put('notes', await page(b, 'window.__cosmosV2.state.notes'));
  },
};
fs.mkdirSync(RUN, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true }); if (!PARTS[PART]) throw new Error(`no part ${PART}`);
const out = { task: 'COS-V2-16', part: PART, args: process.argv.slice(2), at: new Date().toISOString(), errors: [] }; const server = await createDevServer({ root: ROOT, port: PORT }); const b = await openEdge(path.join(OUT, `profile-edge-${arg('devtools', '9497')}`)); out.browser = b.version;
try { await PARTS[PART](b, out, (n) => b.capture(path.join(SHOTS, `${BACKEND === 'webgl2' ? 'webgl2-' : ''}${n}.png`))); } catch (e) { out.errors.push(String(e.stack ?? e)); console.error(e); process.exitCode = 1; }
out.console = [...new Set(b.consoleLines)].slice(0, 20); if (out.console.length) console.log('console:', out.console.join('\n').slice(0, 3000));
b.close(); await server.close?.(); fs.writeFileSync(path.join(RUN, `${arg('name', PART)}.json`), JSON.stringify(out, null, 1));
process.exit(process.exitCode ?? 0); // an Edge slow to close must not hold the run
