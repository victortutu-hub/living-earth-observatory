// COS-V2-13: runs Living Cosmos v2 in Edge on this desktop for the captures and the measures of the star panel, the tier sheets, the smoothed
// background and the opening (local only, explicitly invoked). Its own static server (--port, default 8776) and its own Edge (DevTools 9493,
// a profile in tmp/cos-v2-13/); it stops only those. The captures go to tmp/cos-v2-13/, the numbers to tmp/cos-v2-13/run/<part>.json:
//   opening     the opening on 1920x1080, 390x844, 844x390, physical and cinematic; what covers the bulge; whole sphere and back
//   first       how the screen fills at the opening: the light of the screen and the exposure every frame, from a cold page
//   panels      the panel for 5 stars; its raw data; Proxima beside the mockup
//   sheets      the sheets of the 3 tiers; 200 pc beside the mockup
//   background  the background before and after the smoothing, towards the centre and towards a poor field
//   phone       390x844: the panel and the sheet as drawers
//   keys        the keyboard alone: focus, Esc, prefers-reduced-motion
//   tiertimes   per tier: the time per frame and the bytes read (for tools/cosmos-v2/build-tier-facts.mjs)
//   paneltimes  the time per frame with the panel closed and open
//   links       ?star= and ?view= before the opening
// Usage: node tools/cosmos-v2/run-prism.mjs --part panels
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer } from '../dev-server.mjs';
import { openEdge } from './run-app.mjs';
import { renderMockup } from './render-mockup.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-13'); const RUN = path.join(OUT, 'run');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const PORT = Number(arg('port', 8776)); const PART = arg('part', ''); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }); const json = (expr) => `Promise.resolve(${expr}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`;
const STARS = [['proxima', 'Proxima Centauri'], ['spectrum-planets', arg('host', 'Wolf 1061')], ['sirius', 'Sirius'], ['mira', 'Mira'], ['zet-sge', 'zet Sge']];
const SCREENS = { desktop: [1920, 1080, false], phone: [390, 844, true], 'phone-turned': [844, 390, true] };
const url = (params) => `http://127.0.0.1:${PORT}/living-cosmos-v2.html?${new URLSearchParams(params)}`;
async function openApp(b, params = {}) {
  b.consoleLines.length = 0; await b.goto(url(params)); let s = null; for (let k = 0; k < 300 && !s; k += 1) { s = await b.evaluate(json('window.__cosmosV2 ? window.__cosmosV2.ready : null')); if (!s) await sleep(200); }
  if (!s || s.status === 'error') throw new Error(`the app failed: ${s?.error ?? 'no answer'} ${b.consoleLines.join(' | ')}`); return s;
}
const app = (b, expr) => b.evaluate(json(`window.__cosmosV2.${expr}`)); const page = (b, expr) => b.evaluate(json(expr));
const size = (b, name) => { const [w, h, mobile] = SCREENS[name]; return b.size(w, h, { mobile, scale: mobile ? 2 : 1 }); };
const key = async (b, k, code = k, mods = 0) => { const vk = { Tab: 9, Escape: 27, Enter: 13, ' ': 32 }[k]; for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(type === 'keyDown' && k === 'Enter' ? { text: '\r' } : {}) }); await sleep(80); };
/** The controls of the page and the box of the bulge on the screen: what overlaps. */
const COVER = `(() => { const v = window.__cosmosV2.view(); const f = v.forward; const up = [0, 0, 1]; const n = Math.hypot(f[0], f[1]); const right = [f[1] / n, -f[0] / n, 0]; const u = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]]; const t = Math.tan(v.fovDeg * Math.PI / 360); const w = innerWidth, h = innerHeight; const at = (l, b) => { const d = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)]; const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; const x = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z; const y = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / z; return [w / 2 + x / t * h / 2, h / 2 - y / t * h / 2]; };
  const r = Math.PI / 180; const c = [[-10, -7], [10, -7], [-10, 7], [10, 7]].map(([l, b]) => at(l * r, b * r)); const box = { x0: Math.min(...c.map((p) => p[0])), x1: Math.max(...c.map((p) => p[0])), y0: Math.min(...c.map((p) => p[1])), y1: Math.max(...c.map((p) => p[1])) };
  const over = [...document.querySelectorAll('#cv2Head > *, #cv2Top > *, #cv2Light, #cv2Look, #cv2Legend, #cv2Bar button, #cv2Caption, .cv2-ring-label')].map((e) => [e.id || e.textContent, e.getBoundingClientRect()]).filter(([, q]) => q.width && q.x < box.x1 && q.right > box.x0 && q.y < box.y1 && q.bottom > box.y0).map(([i]) => i);
  const sun = [...document.querySelectorAll('.cv2-sun-label')].map((e) => e.textContent); return { box: Object.fromEntries(Object.entries(box).map(([k, x]) => [k, Math.round(x)])), inside: box.x0 >= 0 && box.x1 <= w && box.y0 >= 0 && box.y1 <= h, over, sun, w, h, outOfPage: [...document.querySelectorAll('button')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.x < 0 || q.right > w || q.y < 0 || q.bottom > h); }).map((e) => e.textContent) }; })()`;
/** Two pictures of this run side by side, drawn by the browser itself. */
async function sideBySide(b, left, right, name) { const html = `<!doctype html><body style="margin:0;background:#222;display:flex;gap:8px"><img src="/${left}" style="height:900px"><img src="/${right}" style="height:900px">`; const f = path.join(RUN, `${name}.html`); fs.writeFileSync(f, html); await b.size(3000, 900); await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-13/run/${name}.html`); await sleep(500); const w = await b.evaluate("(async () => { await Promise.all([...document.images].map((i) => i.decode())); return Math.ceil([...document.images].reduce((s, i) => s + i.getBoundingClientRect().width, 8)); })()"); await b.size(w, 900); await sleep(200); return b.capture(path.join(OUT, `${name}.png`)); }
async function mockup(b, which, name, w = 1440, h = 900) { const f = path.join(RUN, `mockup-${name}.html`); fs.writeFileSync(f, renderMockup(fs.readFileSync(path.join(ROOT, `docs/design/cosmos-v2/${which}`), 'utf8'))); await b.size(w, h); await b.goto(`http://127.0.0.1:${PORT}/tmp/cos-v2-13/run/mockup-${name}.html`); await sleep(500); return b.capture(path.join(OUT, `mockup-${name}.png`)); }
const PARTS = {
  async opening(b, out, cap) {
    out.screens = {};
    for (const name of Object.keys(SCREENS)) for (const light of ['physical', 'cinematic']) {
      await size(b, name); const s = await openApp(b, light === 'cinematic' ? { light } : {}); await app(b, 'calm()'); await app(b, 'settle()'); await sleep(200);
      const row = { cover: await page(b, COVER), opening: await app(b, 'opening()'), notes: s.notes, file: await cap(`opening-${name}-${light}`) }; out.screens[`${name}-${light}`] = row; console.log(name, light, JSON.stringify(row.cover), 'fov', row.opening.fovDeg.toFixed(1));
    }
    await size(b, 'desktop'); await openApp(b, {}); await app(b, 'calm()'); const start = await app(b, 'view()'); await b.evaluate("document.getElementById('cv2Whole').click()"); await sleep(500); const mid = (await app(b, 'view()')).orbit; const whole = await app(b, 'calm()'); await app(b, 'settle()'); await cap('whole-sphere-outline'); const outline = await page(b, 'window.__cosmosV2.state.outline');
    await b.evaluate("document.getElementById('cv2Back').click()"); const back = await app(b, 'calm()'); const end = await app(b, 'view()'); out.trip = { start, mid, whole, outline, back, end, exact: JSON.stringify(start) === JSON.stringify(end) }; console.log('trip', JSON.stringify({ mid: mid.dist, whole: whole.dist, outline, wholeButtons: [whole.wholeOffered, whole.backOffered], backButtons: [back.wholeOffered, back.backOffered], exact: out.trip.exact }));
  },
  async first(b, out) { // the light of the screen at every frame, from the moment the page is asked for
    out.runs = []; for (const name of ['desktop', 'phone']) for (let i = 0; i < 2; i += 1) {
      await size(b, name); await b.goto('about:blank'); await b.send('Network.enable'); await b.send('Network.clearBrowserCache'); await b.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 480, maxHeight: 480, everyNthFrame: 1 }); const got = b.frames; got.length = 0;
      const s = await openApp(b, {}); const t = await page(b, '({ origin: performance.timeOrigin, now: performance.now(), dom: performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd, bytes: performance.getEntriesByType("resource").reduce((a, e) => a + e.encodedBodySize, 0) })'); await sleep(2500); await b.send('Page.stopScreencast');
      const frames = got.map((f) => ({ ms: f.at * 1000 - t.origin, data: f.data })).filter((f) => f.ms > -200); const lum = await b.evaluate(json(`(async () => { const l = ${JSON.stringify(frames.map((f) => f.data))}; const o = []; for (const d of l) { const i = new Image(); i.src = 'data:image/jpeg;base64,' + d; await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const x = c.getContext('2d'); x.drawImage(i, 0, 0); const w = Math.round(i.width / 2), h = Math.round(i.height / 3); const p = x.getImageData(Math.round(i.width / 4), h, w, h).data; let s = 0; for (let k = 0; k < p.length; k += 4) s += (p[k] + p[k + 1] + p[k + 2]) / 3; o.push(s / (p.length / 4)); } return o; })()`));
      const row = { screen: name, steps: s.opening, bytes: t.bytes, light: frames.map((f, k) => [Math.round(f.ms), Number(lum[k].toFixed(2))]) }; out.runs.push(row); console.log(name, JSON.stringify(row.steps.map((x) => [x.what, Math.round(x.ms), x.exposure])), `${(t.bytes / 1e6).toFixed(1)} MB`, JSON.stringify(row.light));
    }
  },
  async panels(b, out, cap) {
    out.stars = {}; await size(b, 'desktop'); await openApp(b, {});
    for (const [name, star] of STARS) { const got = await app(b, `star(${JSON.stringify(star)})`); await app(b, 'settle()'); await sleep(300); const model = await app(b, 'panel()'); out.stars[name] = { got, model, file: await cap(`panel-${name}`) }; console.log(`\n${name}: ${model?.name.text ?? JSON.stringify(got)}`); for (const x of model?.bands ?? []) console.log(`  [${x.certainty}] ${x.title} · ${x.heading}: ${x.lines.map((l) => `${l.strong ?? ''}${l.text}`).join(' | ')}`); if (name === 'proxima') { await app(b, 'showRaw(true)'); await sleep(200); out.raw = await cap('panel-proxima-raw'); } await app(b, 'closePanel()'); }
    await b.size(1440, 900); await app(b, 'resized()'); await app(b, 'star("Proxima Centauri")'); await app(b, 'settle()'); await sleep(300); await cap('panel-proxima-1440'); await mockup(b, 'Prism.dc.html', 'prism'); out.beside = await sideBySide(b, 'tmp/cos-v2-13/panel-proxima-1440.png', 'tmp/cos-v2-13/mockup-prism.png', 'panel-proxima-beside-mockup');
  },
  async sheets(b, out, cap) {
    await b.size(1440, 900); out.sheets = {}; await openApp(b, {}); for (const [i, pc] of [100, 200, 300].entries()) { if (i) { await b.evaluate(`document.querySelector('.cv2-tier[data-tier="${pc}"]').click()`); await app(b, 'calm()'); } await app(b, `sheet(${i})`); await app(b, 'settle()'); await sleep(300); out.sheets[pc] = { text: await page(b, "document.getElementById('cv2Sheet').innerText"), file: await cap(`sheet-${pc}`) }; console.log(pc, JSON.stringify(out.sheets[pc].text)); }
    out.pressed = await b.evaluate(json("(() => { document.getElementById('cv2DepthButton').click(); const t = document.querySelector('.cv2-tier[data-tier=\"300\"]'); const a = t.getAttribute('aria-pressed'); const r = t.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === t; t.click(); return { before: a, hit, after: document.querySelector('.cv2-tier[data-tier=\"300\"]').getAttribute('aria-pressed'), sheetOpen: !document.getElementById('cv2Sheet').hidden }; })()")); console.log('a tier switched with the sheet open', JSON.stringify(out.pressed));
    await mockup(b, 'Tier.dc.html', 'tier'); out.beside = await sideBySide(b, 'tmp/cos-v2-13/sheet-200.png', 'tmp/cos-v2-13/mockup-tier.png', 'sheet-200-beside-mockup');
  },
  async background(b, out, cap) {
    await size(b, 'desktop'); out.views = {}; const hide = "document.head.append(Object.assign(document.createElement('style'), { textContent: 'body > *:not(canvas):not(#none), #cv2Rings, #cv2Annotations { visibility: hidden !important }' }))"; const at = (l, bb) => { const r = Math.PI / 180; return [Math.cos(bb * r) * Math.cos(l * r), Math.cos(bb * r) * Math.sin(l * r), Math.sin(bb * r)]; };
    for (const [when, smooth] of [['before', '0'], ['after', '1']]) { await openApp(b, { smooth, tiers: '100,200,300' }); await b.evaluate(hide); for (const [name, f, fovDeg] of [['centre', at(0, 0), 40], ['poor-field', at(200, -60), 40], ['corner', at(110, -45), 40]]) { await app(b, `setView({ position: [0, 0, 0], forward: ${JSON.stringify(f)}, fovDeg: ${fovDeg} })`); await app(b, 'settle()'); await sleep(200); const g = await app(b, 'hdrLight("background")'); await app(b, 'settle()'); out.views[`${name}-${when}`] = { flux: g.flux, smoothing: await page(b, 'window.__cosmosV2.state.background.smoothing'), file: await cap(`background-${name}-${when}`) }; console.log(name, when, g.flux, JSON.stringify(out.views[`${name}-${when}`].smoothing)); } }
  },
  async phone(b, out, cap) {
    for (const name of ['phone', 'phone-turned']) { await size(b, name); await openApp(b, {}); await app(b, 'star("Proxima Centauri")'); await app(b, 'settle()'); await sleep(400); await cap(`${name}-panel`); await b.evaluate("document.querySelector('#cv2Prism .cv2-handle').click()"); await sleep(400); await cap(`${name}-panel-tall`); await app(b, 'closePanel()'); await b.evaluate("document.getElementById('cv2Back').click()"); await app(b, 'calm()'); await app(b, 'sheet(1)'); await sleep(400); await cap(`${name}-sheet-200`); await app(b, 'sheet(null)'); await b.evaluate("document.getElementById('cv2More').click()"); await sleep(200); await cap(`${name}-legend`); }
    await mockup(b, 'Mobile.dc.html', 'mobile', 390, 844); out.beside = await sideBySide(b, 'tmp/cos-v2-13/phone-panel.png', 'tmp/cos-v2-13/mockup-mobile.png', 'phone-panel-beside-mockup');
  },
  async keys(b, out) {
    await size(b, 'desktop'); await openApp(b, {}); const who = () => page(b, "(() => { const e = document.activeElement; const s = getComputedStyle(e); return [e.id || e.className || e.tagName, (e.textContent || '').slice(0, 30), s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0]; })()"); out.tab = []; for (let i = 0; i < 14; i += 1) { await key(b, 'Tab'); out.tab.push(await who()); } console.log('Tab:', JSON.stringify(out.tab));
    await app(b, 'star("Sirius")'); await sleep(300); out.panel = []; for (let i = 0; i < 6; i += 1) { await key(b, 'Tab'); out.panel.push(await who()); } out.stays = await page(b, "document.getElementById('cv2Prism').contains(document.activeElement) || document.activeElement === document.body"); await key(b, 'Escape'); out.closed = await page(b, "!document.getElementById('cv2Prism').open"); console.log('panel:', JSON.stringify(out.panel), 'focus stays', out.stays, 'Esc closes', out.closed);
    await b.evaluate("document.getElementById('cv2About').focus()"); await key(b, 'Enter'); await sleep(200); out.sheetOpen = await page(b, "!document.getElementById('cv2Sheet').hidden"); await key(b, 'Tab'); await key(b, 'Escape'); out.sheetClosed = await page(b, "document.getElementById('cv2Sheet').hidden"); out.focusBack = await who(); console.log('sheet', out.sheetOpen, out.sheetClosed, JSON.stringify(out.focusBack));
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await openApp(b, {}); out.reduced = await page(b, "(() => { document.getElementById('cv2Whole').click(); return window.__cosmosV2.view().orbit.dist; })()"); await b.send('Emulation.setEmulatedMedia', { features: [] }); console.log('reduced motion: at once at', out.reduced);
  },
  async tiertimes(b, out) {
    await size(b, 'desktop'); out.tiers = {}; out.where = 'a desktop computer (1920 × 1080)'; for (const [pc, tiers] of [[100, '100'], [200, '100,200'], [300, '100,200,300']]) { await openApp(b, {}); const before = pc === 100 ? 0 : (await app(b, 'network()')).bodyBytes; await app(b, `setTiers([${tiers}])`); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); const bytes = (await app(b, 'network()')).bodyBytes - before; const m = await app(b, 'measure(120)'); out.tiers[pc] = { openMegabytes: Number((bytes / 1e6).toPrecision(2)), frameMs: Number(m.moving.wall.median.toFixed(1)), stars: m.drawn.stars, still: m.still.wall, moving: m.moving.wall }; console.log(pc, JSON.stringify(out.tiers[pc])); }
  },
  async paneltimes(b, out) {
    await size(b, 'desktop'); out.rows = []; await openApp(b, { stars: '1500000' }); await app(b, 'star("Proxima Centauri")'); await app(b, 'closePanel()'); await app(b, 'setTiers([100,200,300])'); await b.evaluate("document.getElementById('cv2Whole').click()"); await app(b, 'calm()'); await app(b, 'settle()');
    for (let i = 0; i < 4; i += 1) for (const open of i % 2 ? [true, false] : [false, true]) { if (open) await page(b, "(() => { const p = document.getElementById('cv2Prism'); if (!p.open) p.showModal(); })()"); else await app(b, 'closePanel()'); await sleep(200); const m = await app(b, 'measure(120)'); out.rows.push({ open, still: m.still.wall, moving: m.moving.wall }); console.log(open ? 'panel open  ' : 'panel closed', m.still.wall.median.toFixed(2), m.moving.wall.median.toFixed(2)); }
    const med = (open, k) => { const a = out.rows.filter((r) => r.open === open).map((r) => r[k].median).sort((x, y) => x - y); return (a[1] + a[2]) / 2; }; out.change = Object.fromEntries(['still', 'moving'].map((k) => [k, { closed: med(false, k), open: med(true, k), percent: 100 * (med(true, k) / med(false, k) - 1) }])); console.log(JSON.stringify(out.change));
  },
  async links(b, out) {
    await size(b, 'desktop'); out.rows = {}; for (const [name, q] of [['none', {}], ['view', { view: '90,30,60' }], ['star', { star: 'Sirius' }], ['both', { star: 'HIP 10826', view: '90,30,60' }], ['wrong', { view: '1,2' }], ['unknown', { star: 'Nobody' }]]) { const s = await openApp(b, q); const o = await app(b, 'opening()'); out.rows[name] = { link: o.link, orbit: o.orbit, place: o.place, notes: s.notes, panel: (await app(b, 'panel()'))?.name.text ?? s.panel?.name ?? null }; console.log(name, JSON.stringify(out.rows[name])); }
  },
};
fs.mkdirSync(RUN, { recursive: true }); if (!PARTS[PART]) throw new Error(`no part ${PART}`);
const out = { task: 'COS-V2-13', part: PART, at: new Date().toISOString(), errors: [] }; const server = await createDevServer({ root: ROOT, port: PORT }); const b = await openEdge(path.join(OUT, 'profile-edge')); out.browser = b.version;
try { await PARTS[PART](b, out, (n) => b.capture(path.join(OUT, `${n}.png`))); } catch (e) { out.errors.push(String(e.stack ?? e)); console.error(e); process.exitCode = 1; }
out.console = [...new Set(b.consoleLines)].slice(0, 20); if (out.console.length) console.log('console:', out.console.join('\n').slice(0, 3000));
b.close(); await server.close?.(); fs.writeFileSync(path.join(RUN, `${PART}.json`), JSON.stringify(out, null, 1));
process.exit(process.exitCode ?? 0); // an Edge slow to close must not hold the run
