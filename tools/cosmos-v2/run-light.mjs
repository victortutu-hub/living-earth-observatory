// COS-V2-12, 12b: runs Living Cosmos v2 in the physical light in Edge on this desktop (local only, explicitly invoked). Its own static server
// (--port, default 8776) and its own Edge (DevTools 9493, a profile in tmp/cos-v2-12b/); it stops only those. Each part writes its own
// tmp/cos-v2-12b/run/<part>.json, so the parts can be run one by one:
//   smoke     one view, the console, a capture
//   stars     (a) single stars drawn alone: the ratio of their light against the ratio of their flux
//   tiers     (b, c) the whole sky from the Sun (6 square views of 90 degrees), every combination of tiers: background / stars, the total
//   lod       (d) level of detail on and off, the same views
//   captures  3 views, physical and cinematic: the contrast of the finished image (p99 / p10), the saturated pixels
//   whole     the tiers switched on one by one: the camera goes back to see the whole sphere; the button; prefers-reduced-motion
//   steps     what one step of the number of stars changes on the screen
//   floor     how few stars drawn one by one keep the light
//   ui        the labels on a desktop, a phone and a turned phone
//   times     3 combinations of tiers, physical and cinematic, the number of stars fixed and adaptive [--parts: where the time goes]
// Usage: node tools/cosmos-v2/run-light.mjs --part stars [--hdr half|float] [--backend webgl2] [--name file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-12b', 'run');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8776)); const PART = arg('part', 'smoke'); const EXTRA = { ...(arg('hdr') ? { hdr: arg('hdr') } : {}), ...(arg('backend') ? { backend: arg('backend') } : {}), ...(process.argv.includes('--timers') ? { times: '1' } : {}) };
const NAME = arg('name', [PART, arg('hdr'), arg('backend')].filter(Boolean).join('-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;
const COMBOS = [['100', [100]], ['100-200', [100, 200]], ['100-200-300', [100, 200, 300]]];
// the cameras of Living Cosmos v1 at its start and turned towards the galactic centre (both 158 pc from the Sun), as captured in COS-V2-12
const SUN100 = {position: [-143.65712432193686, -52.286917193464305, 39.53660765855645], forward: [0.9097611934945973, 0.33112599472252835, -0.25038000405444144], fovDeg: 45}; const CENTRE = {position: [-157.87483013931922, 0.0000010316690718065132, 3.157915716473658], forward: [0.9998000069139027, -6.53342109198015e-9, -0.01999865432873428], fovDeg: 45};
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const HIDE_V2 = '#cv2Head,#cv2Top,#cv2Light,#cv2Look,#cv2Sources,#cv2Legend,#cv2Depth,#cv2Rings,#cv2RingLabels,#cv2Annotations,#cv2Status{visibility:hidden!important}';

async function openApp(b, params) {
  b.consoleLines.length = 0; await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams({ ...params, ...EXTRA })}`);
  let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(200); }
  if (!s || s.status === 'error') throw new Error(`the app failed: ${s?.error ?? 'no answer'} ${b.consoleLines.join(' | ')}`);
  return s;
}
const hide = (b, on) => b.evaluate(`(() => { document.getElementById('runHide')?.remove(); if (${on}) document.head.append(Object.assign(document.createElement('style'), { id: 'runHide', textContent: ${JSON.stringify(HIDE_V2)} })); return new Promise((r) => setTimeout(r, 150)); })()`);
const app = (b, expr) => b.evaluate(json(`window.__cosmosV2.${expr}`));
/** The share of pixels with a channel at 254 or more, and with all three there (a PNG of this run, read in the page). */
const saturated = (b, file) => b.evaluate(json(`(async () => { const i = new Image(); i.src = '/${file}?' + Date.now(); await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, i.width, i.height).data; let any = 0, all = 0, sum = 0; for (let k = 0; k < d.length; k += 4) { const m = Math.max(d[k], d[k+1], d[k+2]), n = Math.min(d[k], d[k+1], d[k+2]); if (m >= 254) any++; if (n >= 254) all++; sum += m; } const n = d.length / 4; return { anyChannel: 100 * any / n, white: 100 * all / n, meanMax: sum / n }; })()`));
const PARTS = {
  async smoke(b, out, cap) {
    await b.size(1920, 1080); const s = await openApp(b, { tiers: arg('tiers', '100'), ...(arg('light') ? { light: arg('light') } : {}) }); out.state = { backend: s.backend, light: s.light, notes: s.notes, drawn: s.drawn };
    if (arg('view') === 'centre') await app(b, 'setView({ position: [-0.5, 0, 0], forward: [1, 0, 0], fovDeg: 45 })');
    out.post = await app(b, 'settle()'); await sleep(300); out.file = await cap('view'); console.log(JSON.stringify(out.state), JSON.stringify(out.post));
  },
  async stars(b, out) { // settled first: the scale of the stored numbers is that of this view
    await b.size(1024, 1024); await openApp(b, { tiers: '100,200,300' }); await app(b, 'setBudget("all")'); await app(b, 'setView({ position: [0, 0, 0], forward: [1, 0, 0], fovDeg: 60 })'); await app(b, 'settle()');
    out.stars = await app(b, `measureStars(${JSON.stringify([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])})`); const r = out.stars.map((x) => x.measured / x.expected);
    out.type = (await app(b, 'light()')).post.type; out.worstRatio = Math.max(...r) / Math.min(...r) - 1;
    for (const x of out.stars) console.log(`G ${x.g.toFixed(2)} flux ${x.expected.toExponential(3)} measured/expected ${(x.measured / x.expected).toFixed(5)} (${x.pixels} px)`); console.log(`${out.type}: worst ratio between two stars ${(100 * out.worstRatio).toFixed(3)} %`);
  },
  async tiers(b, out) {
    await b.size(1024, 1024); await openApp(b, { tiers: '100' }); out.combos = [];
    for (let m = 0; m < 8; m += 1) {
      if (arg('combos') && !arg('combos').split(',').includes(String(m))) continue;
      const on = [100, 200, 300].filter((_, i) => m & (1 << i)); await app(b, `setTiers(${JSON.stringify(on)})`); const flux = (await b.evaluate(json('window.__cosmosV2.state.background'))).flux; let stars = 0; let sky = 0; let all = 0; let bad = 0; let data = 0; let blobs = 0;
      for (const f of FACES) { await app(b, `setView({ position: [0, 0, 0], forward: ${JSON.stringify(f)}, fovDeg: 90 })`); await app(b, 'settle()'); const d = await app(b, 'dataFlux()'); data += d.flux; blobs += (await b.evaluate(json('window.__cosmosV2.state.drawn'))).blobs; const s = await app(b, 'hdrLight("stars")'); const g = await app(b, 'hdrLight("background")'); const t = await app(b, 'hdrLight()'); stars += s.flux; sky += g.flux; all += t.flux; bad += t.bad; out.type = t.type; }
      const row = { on, blobs, starData: blobs ? null : data, stars, sky, all, bad, ratioError: on.length ? (sky / stars) / (flux.background / flux.drawn) - 1 : null, dataRatio: flux.background / flux.drawn }; out.combos.push(row);
      console.log(`[${on.join('+') || 'none'}] total ${all.toFixed(1)} stars ${stars.toFixed(1)} background ${sky.toFixed(1)}; background/stars against the data ${row.ratioError === null ? '-' : `${(100 * row.ratioError).toFixed(3)} %`}; total against none ${(100 * (all / out.combos[0].all - 1)).toFixed(3)} %; not finite ${bad}${blobs || !on.length ? '' : `; stars against the sum of their own magnitudes ${(100 * (stars / data - 1)).toFixed(3)} %`}`);
    }
  },
  async lod(b, out) {
    await b.size(1920, 1080); await openApp(b, { tiers: '100,200,300' }); out.views = [];
    const views = { start: null, sun: { position: [0, 0, 0], forward: [1, 0, 0], fovDeg: 45 }, out150: { position: [-150, 0, 40], forward: [1, 0, -0.2], fovDeg: 45 }, outside: { position: [-420, -120, 160], forward: [420, 120, -160], fovDeg: 60 } };
    for (const [name, v] of Object.entries(views)) {
      if (arg('views') && !arg('views').split(',').includes(name)) continue;
      if (v) { const n = Math.hypot(...v.forward); v.forward = v.forward.map((x) => x / n); await app(b, `setView(${JSON.stringify(v)})`); }
      const row = { name }; for (const [key, budget] of [['on', 'null'], ['few', '300000'], ['off', '"all"']]) { const c = await app(b, `setBudget(${budget})`); await app(b, 'settle()'); row[key] = { ...c, ...(await app(b, 'hdrLight("stars")')) }; }
      out.views.push(row); console.log(`${name}: ${['on', 'few'].map((k) => `${k} (${Math.round(row[k].stars)} stars, ${row[k].blobs} blobs) ${(100 * (row[k].flux / row.off.flux - 1)).toFixed(3)} %`).join('; ')}; off ${row.off.stars} stars, missing ${row.off.missing}`);
    }
  },
  async captures(b, out, cap) { // the 3 views of COS-V2-12, both looks; the contrast of the finished image without the texts of the page
    await b.size(1920, 1080); out.shots = {};
    for (const [key, tiers, v] of [['sun100', '100', SUN100], ['centre', '100', CENTRE], ['start', '100,200,300', null]]) {
      await openApp(b, { tiers }); if (v) await app(b, `setView(${JSON.stringify(v)})`); await app(b, 'calm()');
      for (const on of [false, true]) {
        const name = `${key}-${on ? 'cinematic' : 'physical'}`; await app(b, `setCinematic(${on})`); await app(b, 'settle()'); await sleep(300); const contrast = await app(b, 'contrast()'); await sleep(200);
        const ui = await cap(`${name}-ui`); await hide(b, true); const file = await cap(name); await hide(b, false); out.shots[name] = { file, ui, contrast, light: await app(b, 'light()'), saturated: await saturated(b, file) };
        console.log(`${name}: p10 ${contrast.p10.toExponential(3)} p50 ${contrast.p50.toExponential(3)} p99 ${contrast.p99.toExponential(3)}, p99/p10 ${contrast.ratio.toFixed(1)}; a channel at 254+ ${out.shots[name].saturated.anyChannel.toFixed(3)} %`);
      }
    }
  },
  async whole(b, out, cap) { // the buttons clicked one after another: the camera goes back until the sphere of the largest tier fits
    await b.size(1920, 1080); await openApp(b, {}); out.steps = {}; const state = async () => ({ ...(await app(b, 'calm()')), orbit: (await app(b, 'view()')).orbit });
    const click = (sel) => b.evaluate(`document.querySelector('${sel}').click()`);
    for (const name of ['100', '100-200', '100-200-300']) {
      if (name !== '100') { await click(`.cv2-tier[data-tier="${name.split('-').pop()}"]`); await sleep(500); out.steps[`${name}-midway`] = await b.evaluate(json('window.__cosmosV2.view().orbit.dist')); }
      out.steps[name] = await state(); console.log(name, JSON.stringify(out.steps[name]));
      for (const on of [false, true]) { const k = `${name}-${on ? 'cinematic' : 'physical'}`; await app(b, `setCinematic(${on})`); await app(b, 'settle()'); await sleep(300); await cap(`${k}-ui`); await hide(b, true); await cap(k); await hide(b, false); }
      await app(b, 'setCinematic(false)');
    }
    // the visitor turns the wheel, then switches a tier on: the camera stays, the button offers the view; the button takes it there
    await openApp(b, {}); await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 960, y: 500, deltaX: 0, deltaY: -300 }); await sleep(400); out.moved = { before: await state() };
    await click('.cv2-tier[data-tier="200"]'); await sleep(300); out.moved.after = await state(); await cap('button'); await click('#cv2Whole'); await sleep(200); out.moved.clicked = await state(); console.log('moved', JSON.stringify(out.moved));
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await openApp(b, {}); const d0 = (await app(b, 'view()')).orbit.dist;
    out.reduced = await b.evaluate(json("(() => { document.querySelector('.cv2-tier[data-tier=\"200\"]').click(); return window.__cosmosV2.view().orbit.dist; })()")); out.reducedFrom = d0; await b.send('Emulation.setEmulatedMedia', { features: [] }); console.log('reduced motion', d0, '->', out.reduced, 'at once');
  },
  async floor(b, out) { // how few stars one by one keep the light within 0.2 %, and none within 25 pc summed
    await b.size(1920, 1080); await openApp(b, { tiers: '100,200,300', stars: '1500000' }); out.views = [];
    for (const [name, v] of [['whole', null], ['sun', { position: [0, 0, 0], forward: [1, 0, 0], fovDeg: 45 }], ['out150', { position: [-150, 0, 40], forward: [0.98, 0, -0.199], fovDeg: 45 }]]) {
      if (arg('views') && !arg('views').split(',').includes(name)) continue;
      if (v) await app(b, `setView(${JSON.stringify(v)})`); const all = { ...(await app(b, 'setBudget("all")')), ...(await app(b, 'settle()') && await app(b, 'hdrLight("stars")')) };
      for (const n of [1500000, 1000000, 600000, 300000, 200000, 100000]) { const c = await app(b, `setBudget(${n})`); await app(b, 'settle()'); const l = await app(b, 'hdrLight("stars")'); const near = await app(b, 'summedNearerThan(25)'); const row = { name, budget: n, stars: c.stars, blobs: c.blobs, error: l.flux / all.flux - 1, near: near.found, protectedSummed: near.protectedSummed }; out.views.push(row); console.log(`${name} ${n}: ${Math.round(c.stars)} stars, light ${(100 * row.error).toFixed(3)} %, summed within 25 pc ${near.found}`); }
    }
  },
  async ui(b, out, cap) {
    out.sizes = {};
    for (const [name, w, h, mobile, light] of [['desktop', 1920, 1080, false, 'physical'], ['phone', 390, 844, true, 'cinematic'], ['phone-turned', 844, 390, true, 'cinematic']]) {
      await b.size(w, h, { mobile, scale: mobile ? 2 : 1 }); await openApp(b, { tiers: '100,200,300', light });
      for (const [view, v] of [['start', null], ['band', { position: [-60, 0, 6], forward: [0.995, 0, -0.0998], fovDeg: 45 }]]) {
        if (v) await app(b, `setView(${JSON.stringify(v)})`); await app(b, 'settle()'); await sleep(300);
        const info = await b.evaluate(json("({ labels: [...document.querySelectorAll('.cv2-ring-label')].map((e) => { const b = e.getBoundingClientRect(); return [e.textContent, Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), e.scrollWidth <= e.clientWidth]; }), label: document.getElementById('cv2Look').hidden ? null : document.getElementById('cv2Look').textContent, boxes: Object.fromEntries(['cv2SourcesButton','cv2Cinematic','cv2Light','cv2Look','cv2Title','cv2Legend','cv2Caption'].map((i) => [i, document.getElementById(i)]).concat([...document.querySelectorAll('.cv2-tier')].map((e) => [e.textContent, e])).map(([i, e]) => { const b = e.getBoundingClientRect(); return [i, [b.x, b.y, b.width, b.height].map(Math.round)]; })) })"));
        out.sizes[`${name}-${view}`] = { view: v, size: [w, h], ...info, file: await cap(`${name}-${view}`) }; const boxes = [...info.labels.map((l) => l.slice(0, 5)), ...Object.entries(info.boxes).filter(([, x]) => x[2]).map(([n, x]) => [n, ...x])]; const hits = [];
        boxes.forEach((l, i) => boxes.forEach((o, j) => { if (j > i && l[1] < o[1] + o[3] && o[1] < l[1] + l[3] && l[2] < o[2] + o[4] && o[2] < l[2] + l[4]) hits.push([l[0], o[0]]); })); out.sizes[`${name}-${view}`].overlaps = hits;
        console.log(name, view, JSON.stringify(info.labels), 'overlaps', JSON.stringify(hits));
      }
    }
  },
  async steps(b, out) { // what the eye gets at each step of the adaptation, from the most stars to the fewest, in the view of every tier
    await b.size(1920, 1080); await openApp(b, { tiers: '100,200,300', stars: '1500000' }); await app(b, 'settle()'); out.steps = [];
    for (let n = 1500000; n > 300000;) { const to = Math.max(300000, Math.round(n * 0.9)); const x = await app(b, `stepChange(${n}, ${to})`); out.steps.push(x); console.log(`${n} -> ${to}: mean ${x.mean.toFixed(3)}, largest ${x.max.toFixed(1)}, pixels above 8/255 ${(100 * x.above8).toFixed(3)} %`); n = to; }
    const all = await app(b, 'stepChange(1500000, 300000)'); out.all = all; console.log('from the most to the fewest at once', JSON.stringify(all));
  },
  async times(b, out) { // the number of stars found by the app, the times with it and with the fixed number of COS-V2-12, where the time goes
    await b.size(1920, 1080); out.rows = []; const f = (x) => (x && x.median != null ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '-');
    for (const [name, tiers] of COMBOS) for (const light of arg('lights', 'physical,cinematic').split(',')) for (const stars of arg('stars', 'fixed,adaptive').split(',')) {
      const s = await openApp(b, { tiers: tiers.join(','), ...(light === 'physical' ? {} : { light }), ...(stars === 'fixed' ? { stars: '1500000' } : {}) }); if (stars !== 'fixed') await app(b, 'calm()'); await app(b, 'settle()');
      out.draws ??= {}; out.draws[name] = await b.evaluate(json('window.__cosmosV2.starDraws()')); const found = await b.evaluate(json('window.__cosmosV2.state.stars')); const m = await app(b, 'measure(120)'); const row = { tiers: name, light, stars, backend: s.backend, drawn: m.drawn, found, still: m.still, moving: m.moving }; out.rows.push(row);
      console.log(`${s.backend} ${name} ${light} ${stars} (${m.drawn.stars} stars): still ${f(m.still.wall)} (choice ${f(m.still.cpuChoice)}, encoding ${f(m.still.cpuRender)}, GPU ${f(m.still.gpu)}), moving ${f(m.moving.wall)}`);
      if (process.argv.includes('--parts')) { row.without = {}; for (const p of ['all', 'stars', 'sky', 'present', 'dust']) { const x = await app(b, `measureWithout('${p}', 60)`); row.without[p] = x; console.log(`   without ${p}: ${f(x.wall)} (encoding ${f(x.cpuRender)}, GPU ${f(x.gpu)})`); } }
    }
  },
};
fs.mkdirSync(OUT, { recursive: true }); if (!PARTS[PART]) throw new Error(`no part ${PART}`);
const out = { task: 'COS-V2-12b', part: PART, at: new Date().toISOString(), errors: [] }; const server = await createDevServer({ root: ROOT, port: PORT });
const b = await openEdge(path.join(ROOT, 'tmp', 'cos-v2-12b', 'profile-edge')); out.browser = b.version;
try { await PARTS[PART](b, out, (n) => b.capture(path.join(OUT, `${NAME}-${n}.png`))); } catch (e) { out.errors.push(String(e.stack ?? e)); console.error(e); process.exitCode = 1; }
out.console = [...new Set(b.consoleLines)].slice(0, 20); if (out.console.length) console.log('console:', out.console.join('\n').slice(0, 3000));
b.close(); await server.close?.(); fs.writeFileSync(path.join(OUT, `${NAME}.json`), JSON.stringify(out, null, 1));
