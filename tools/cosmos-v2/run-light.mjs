// COS-V2-12: runs Living Cosmos v2 in the physical light in Edge on this desktop (local only, explicitly invoked). Its own static server
// (--port, default 8776) and its own Edge (DevTools 9493, a profile in tmp/cos-v2-12/); it stops only those. Each part writes its own
// tmp/cos-v2-12/run/<part>.json, so the parts can be run one by one:
//   smoke     one view, the console, a capture
//   stars     (a) single stars drawn alone: the ratio of their light against the ratio of their flux
//   tiers     (b, c) the whole sky from the Sun (6 square views of 90 degrees), every combination of tiers: background / stars, the total
//   lod       (d) level of detail on and off, the same views
//   captures  3 views x 4 variants (v1, legacy, physical, cinematic), the saturated pixels (the page's texts hidden)
//   ui        the labels on a desktop, a phone and a turned phone
//   times     3 combinations of tiers, physical and cinematic (and legacy), WebGPU and WebGL2
// Usage: node tools/cosmos-v2/run-light.mjs --part stars [--hdr half|float] [--backend webgl2] [--name file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-12', 'run');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8776)); const PART = arg('part', 'smoke'); const EXTRA = { ...(arg('hdr') ? { hdr: arg('hdr') } : {}), ...(arg('backend') ? { backend: arg('backend') } : {}) };
const NAME = arg('name', [PART, arg('hdr'), arg('backend')].filter(Boolean).join('-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;
const COMBOS = [['100', [100]], ['100-200', [100, 200]], ['100-200-300', [100, 200, 300]]];
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const HIDE_V2 = '#cv2Head,#cv2Top,#cv2Light,#cv2Look,#cv2Sources,#cv2Legend,#cv2Depth,#cv2Rings,#cv2RingLabels,#cv2Annotations,#cv2Status{visibility:hidden!important}';

async function openApp(b, params) {
  b.consoleLines.length = 0; await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams({ ...params, ...EXTRA })}`);
  let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(200); }
  if (!s || s.status === 'error') throw new Error(`the app failed: ${s?.error ?? 'no answer'} ${b.consoleLines.join(' | ')}`);
  return s;
}
const app = (b, expr) => b.evaluate(json(`window.__cosmosV2.${expr}`));
/** The share of pixels with a channel at 254 or more, and with all three there (a PNG of this run, read in the page). */
const saturated = (b, file) => b.evaluate(json(`(async () => { const i = new Image(); i.src = '/${file}?' + Date.now(); await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, i.width, i.height).data; let any = 0, all = 0, sum = 0; for (let k = 0; k < d.length; k += 4) { const m = Math.max(d[k], d[k+1], d[k+2]), n = Math.min(d[k], d[k+1], d[k+2]); if (m >= 254) any++; if (n >= 254) all++; sum += m; } const n = d.length / 4; return { anyChannel: 100 * any / n, white: 100 * all / n, meanMax: sum / n }; })()`));
async function openV1(b) {
  await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await b.goto(`http://127.0.0.1:${PORT}/living-cosmos.html`); let done = false;
  for (let k = 0; k < 400 && !done; k += 1) { done = await b.evaluate('Boolean(window.LUMINOMORPHISM_COSMOS?.opening?.done && window.LUMINOMORPHISM_COSMOS?.camera)'); if (!done) await sleep(250); }
  if (!done) throw new Error('v1 did not finish its start'); await sleep(2500); return b.evaluate(json('window.LUMINOMORPHISM_COSMOS.camera'));
}
async function dragV1(b, dx, dy) {
  const ev = (type, x, y, more = {}) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...more });
  await ev('mousePressed', 960, 540, { clickCount: 1 }); for (let k = 1; k <= 20; k += 1) { await ev('mouseMoved', 960 + (dx * k) / 20, 540 + (dy * k) / 20, { buttons: 1 }); await sleep(16); }
  await sleep(300); await ev('mouseReleased', 960 + dx, 540 + dy, { clickCount: 1 }); await sleep(1500);
}
/** Everything on v1's page that is not its canvas, hidden (in the page of this run only). */
const HIDE_V1 = "for (const e of document.querySelectorAll('body *')) if (e.tagName !== 'CANVAS' && !e.querySelector('canvas')) e.style.visibility = 'hidden'";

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
  async captures(b, out, cap) {
    await b.size(1920, 1080); const views = { sun100: await openV1(b) }; out.views = views; out.shots = {};
    const shoot = async (name) => { const file = await cap(name); out.shots[name] = { file }; };
    await b.evaluate(HIDE_V1); await sleep(300); await shoot('sun100-v1'); await openV1(b); // again, with its page as it is, to turn it
    const f = views.sun100.forward; const az = Math.atan2(-f[1], -f[0]); const el = Math.asin(-f[2]); await dragV1(b, -Math.atan2(Math.sin(Math.PI - az), Math.cos(Math.PI - az)) / 0.0045, (0.02 - el) / 0.0045);
    views.centre = await b.evaluate(json('window.LUMINOMORPHISM_COSMOS.camera')); await b.evaluate(HIDE_V1); await sleep(300); await shoot('centre-v1');
    // the start view of v2, all tiers: v1 has no such place (300 pc): its nearest is its own start, said in the report
    await b.send('Emulation.setEmulatedMedia', { features: [] });
    for (const light of ['legacy', 'physical', 'cinematic']) for (const [key, tiers] of [['sun100', '100'], ['centre', '100'], ['start', '100,200,300']]) {
      await openApp(b, { tiers, ...(light === 'physical' ? {} : { light }) }); const v = views[key]; if (v) await app(b, `setView(${JSON.stringify({ position: v.position, forward: v.forward, fovDeg: v.fovDeg })})`); else views.start = await app(b, 'view()');
      const post = await app(b, 'settle()'); await sleep(400); await shoot(`${key}-${light}-ui`); await b.evaluate(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(HIDE_V2)} }))`); await sleep(200); await shoot(`${key}-${light}`); Object.assign(out.shots[`${key}-${light}`], { post, light: await app(b, 'light()') });
    }
    await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v2.html?light=legacy`);
    for (const [n, x] of Object.entries(out.shots)) if (!n.endsWith('-ui')) { x.saturated = await saturated(b, x.file); console.log(`${n}: a channel at 254+ ${x.saturated.anyChannel.toFixed(3)} %, white ${x.saturated.white.toFixed(3)} %, mean ${x.saturated.meanMax.toFixed(1)}`); }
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
  async times(b, out) {
    await b.size(1920, 1080); out.rows = [];
    for (const [name, tiers] of COMBOS) for (const light of arg('lights', 'physical,cinematic,legacy').split(',')) {
      const s = await openApp(b, { tiers: tiers.join(','), ...(light === 'physical' ? {} : { light }) }); await app(b, 'settle()'); const m = await app(b, 'measure(90)'); out.rows.push({ tiers: name, light, backend: s.backend, still: m.still, moving: m.moving, post: (await app(b, 'light()')).post });
      const f = (x) => (x ? `${x.median.toFixed(2)} / ${x.p95.toFixed(2)}` : '-'); console.log(`${s.backend} ${name} ${light}: still ${f(m.still.wall)}, moving ${f(m.moving.wall)}, GPU still ${f(m.still.gpu)}`);
    }
  },
};
fs.mkdirSync(OUT, { recursive: true }); if (!PARTS[PART]) throw new Error(`no part ${PART}`);
const out = { task: 'COS-V2-12', part: PART, at: new Date().toISOString(), errors: [] }; const server = await createDevServer({ root: ROOT, port: PORT });
const b = await openEdge(path.join(ROOT, 'tmp', 'cos-v2-12', 'profile-edge')); out.browser = b.version;
try { await PARTS[PART](b, out, (n) => b.capture(path.join(OUT, `${NAME}-${n}.png`))); } catch (e) { out.errors.push(String(e.stack ?? e)); console.error(e); process.exitCode = 1; }
out.console = [...new Set(b.consoleLines)].slice(0, 20); if (out.console.length) console.log('console:', out.console.join('\n').slice(0, 3000));
b.close(); await server.close?.(); fs.writeFileSync(path.join(OUT, `${NAME}.json`), JSON.stringify(out, null, 1));
