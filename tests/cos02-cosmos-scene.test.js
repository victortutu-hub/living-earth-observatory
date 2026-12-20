// COS-02: Living Cosmos, the local page: not linked, what it loads and when, brightness, colour, rings, opening, camera.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { SKY_BEHIND_STARS, formatCount, loadPlan, ringTexts, startCosmos } from '../src/cosmos/cosmos-app.js';
import { LIMITS, cameraPosition, clampView, createCameraControl, finalView } from '../src/cosmos/cosmos-camera.js';
import { NEUTRAL, blackBodyXy, starColour } from '../src/cosmos/cosmos-colour.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { OPENING, createOpening, openingMode, openingState } from '../src/cosmos/cosmos-opening.js';
import { BRIGHTNESS, HALO, POINT_PX, RING_RADII_PC, STAR_VERTEX, apparentMagnitude, countWithinRings, createStarArrays, displayLight, fillStarArrays, pointSize, uncertaintySegments } from '../src/cosmos/cosmos-scene.js';
import { DEPLOY_PAGES, DEPLOY_ROOTS } from '../tools/build-deploy.mjs';
import { skyPixel } from '../tools/build-cosmos-sky.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const asset = (name) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', name));
const meta = JSON.parse(asset('cosmos-meta.json'));
const sky = JSON.parse(asset('gaia-edr3-sky.json'));
const near = createCosmosData(meta, asset('stars-25pc.bin'), null, 'stars-25pc');
const full = createCosmosData(meta, asset('stars-100pc.bin'), null);
const html = read('living-cosmos.html');

describe('COS-02: a local page', () => {
  it('is linked from nowhere and is not deployed', () => {
    const files = [...fs.readdirSync(ROOT).filter((f) => /\.html$|^sw\.js$|\.webmanifest$/.test(f) && f !== 'living-cosmos.html'),
      ...fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).map((f) => path.join('src', f)).filter((f) => /\.m?js$/.test(f)), 'tools/build-deploy.mjs'];
    expect(files).toContain('index.html'); expect(files).toContain('sw.js');
    expect(files.filter((f) => /living-cosmos\.html/.test(read(f)))).toEqual([]);
    expect(DEPLOY_PAGES).not.toContain('living-cosmos.html');
    expect(DEPLOY_ROOTS.some((r) => r === 'assets' || r.startsWith('assets/cosmos'))).toBe(false);
  });

  it('loads nothing from another origin: the font, the styles, the code, the Gaia map and the data are local', () => {
    for (const [tag] of html.matchAll(/<(?:script|link|img|iframe|source|video|audio)\b[^>]*>/g)) expect(tag).not.toMatch(/(?:src|href)="(?:https?:)?\/\//);
    const css = read('styles/cosmos.css') + read('styles/inter.css');
    expect(css).not.toMatch(/https?:\/\/|@import/);
    expect(css).toContain("'Inter'");
    for (const f of fs.readdirSync(path.join(ROOT, 'src/cosmos'))) expect(read(`src/cosmos/${f}`), f).not.toMatch(/https?:\/\//);
    expect(read('src/cosmos/cosmos-scene.js')).toContain('../../lib/three@');
    for (const f of fs.readdirSync(path.join(ROOT, 'src/cosmos'))) expect(read(`src/cosmos/${f}`), f).not.toMatch(/from '[^']*\/sun\//);
  });

  it('has the approved interface: one view active, three coming soon, three switches, no search yet', () => {
    expect(html).toContain('<h1>Living Cosmos</h1>'); expect(html).toContain('Return to Atlas');
    const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
    expect([...nav.matchAll(/<button[^>]*>/g)].map(([b]) => (b.includes('disabled') ? 'off' : b.includes('aria-current="true"') ? 'on' : '?'))).toEqual(['on', 'off', 'off', 'off']);
    expect(nav.match(/coming soon/g)).toHaveLength(3);
    const switches = [...html.matchAll(/<input id="(\w+)" type="checkbox"( checked)?/g)].map(([, id, on]) => [id, Boolean(on)]);
    expect(switches).toEqual([['cosmosShowRings', true], ['cosmosShowUncertainty', false], ['cosmosShowSky', true]]);
    expect(html).not.toMatch(/type="search"|placeholder=/);
    for (const text of ['OBSERVED', 'COMPUTED', 'STYLISATION', 'star sizes not to scale', `flux<sup>${BRIGHTNESS.exponent}</sup>`]) expect(html).toContain(text);
  });

  it('the Gaia map: credit, licence, adapted, same licence, in the footer and in NOTICE; the files are the recorded ones', () => {
    const notice = read('NOTICE.md').replace(/\s+/g, ' '); const page = html.replace(/\s+/g, ' ');
    for (const text of [page, notice]) {
      for (const part of [sky.source.page, 'ESA/Gaia/DPAC', 'A. Moitinho', sky.source.licensePage, 'CC BY-SA 3.0 IGO']) expect(text).toContain(part);
      expect(text).toMatch(/[Aa]dapted/); expect(text).toMatch(/reprojected/); expect(text).toMatch(/same licence/);
    }
    for (const [name, f] of Object.entries(sky.files)) { const b = asset(name); expect(b.length).toBe(f.bytes); expect(crypto.createHash('sha256').update(b).digest('hex')).toBe(f.sha256); }
  });

  it('the map and the shader have the same orientation: galactic, longitude growing to the left', () => {
    expect(skyPixel(0, 0, 4000, 2000)).toEqual({ x: 2000, y: 1000 });
    expect(skyPixel(90, 0, 4000, 2000).x).toBeCloseTo(1000, 6);
    expect(skyPixel(0, 60, 4000, 2000).y).toBeLessThan(1000);
    expect(read('src/cosmos/cosmos-scene.js')).toContain('vec2(0.5 - atan(d.y, d.x) / 6.28318530718, 0.5 + asin(');
    for (const c of sky.frameCheck) expect(c.offsetDeg).toBeLessThan(0.1);
  });
});

describe('COS-02: brightness from the place of the camera', () => {
  const seen = (star, from) => apparentMagnitude(star.absG, Math.hypot(star.x - from[0], star.y - from[1], star.z - from[2]));
  const proxima = near.starAt(0); const sirius = near.starAt(9);

  it('from the Sun Proxima and Sirius have their measured magnitude', () => {
    expect(seen(proxima, [0, 0, 0])).toBeCloseTo(9.022, 2);
    expect(seen(sirius, [0, 0, 0])).toBeCloseTo(-1.444, 2);
  });

  it('from another place the formula gives the hand-computed value', () => {
    expect(apparentMagnitude(13.4489, 10)).toBeCloseTo(13.4489, 10);
    // Half way to a star: the distance halves, 5 log10(2) = 1.505 mag brighter.
    for (const s of [proxima, sirius]) expect(seen(s, [s.x / 2, s.y / 2, s.z / 2]) - seen(s, [0, 0, 0])).toBeCloseTo(-1.50515, 4);
    // Sirius from Proxima: 2.87 pc between them, so a little fainter than from here.
    const d = Math.hypot(sirius.x - proxima.x, sirius.y - proxima.y, sirius.z - proxima.z);
    expect(seen(sirius, [proxima.x, proxima.y, proxima.z]) - seen(sirius, [0, 0, 0])).toBeCloseTo(5 * Math.log10(d / sirius.dist50), 4);
  });

  it('the compression is the declared one, in the shader too, and the size is limited', () => {
    expect(displayLight(BRIGHTNESS.zero)).toBe(1);
    expect(displayLight(0) / displayLight(10)).toBeCloseTo(10 ** (4 * BRIGHTNESS.exponent), 6);
    expect(STAR_VERTEX).toContain(`-0.4 * ${BRIGHTNESS.exponent} / LOG10`);
    expect(STAR_VERTEX).toContain(`m - ${BRIGHTNESS.zero.toFixed(1)}`);
    expect(pointSize(displayLight(30))).toBe(POINT_PX.min); expect(pointSize(displayLight(-30))).toBe(POINT_PX.max);
  });
});

describe('COS-02b: depth instead of a uniform field', () => {
  const lightFrom = (d, [x, y, z]) => { const out = new Float64Array(d.starCount()); for (let i = 0; i < out.length; i += 1) { const s = d.starAt(i); out[i] = s.absG === null ? BRIGHTNESS.unknown : displayLight(apparentMagnitude(s.absG, Math.hypot(s.x - x, s.y - y, s.z - z))); } return out; };

  it('the light on screen grows with the flux, and so does the point', () => {
    for (let m = 25; m > -5; m -= 0.25) { expect(displayLight(m - 0.25)).toBeGreaterThan(displayLight(m)); expect(pointSize(displayLight(m - 0.25))).toBeGreaterThanOrEqual(pointSize(displayLight(m))); }
    expect(html.match(/flux<sup>([\d.]+)<\/sup>/)[1]).toBe(String(BRIGHTNESS.exponent));
    expect(POINT_PX).toMatchObject({ min: 1, max: 54 });
  });

  it('from the Sun, Sirius and Alpha Centauri stay among the brightest', () => {
    const light = lightFrom(full, [0, 0, 0]); const rank = (i) => light.reduce((n, v) => n + (v > light[i] ? 1 : 0), 1);
    expect(rank(9)).toBe(1); expect(rank(1)).toBeLessThanOrEqual(5); expect(rank(2)).toBeLessThanOrEqual(25);
    for (const i of [9, 1, 2]) expect(light[i]).toBeGreaterThan(HALO.from);
  });

  it('a red dwarf at 50 pc is a plain point: no halo, no bloom', () => {
    for (const absG of [8, 10, 13.4489]) expect(displayLight(apparentMagnitude(absG, 50))).toBeLessThan(HALO.from / 4);
    expect(STAR_VERTEX).toContain(`smoothstep(${HALO.from}, ${HALO.full.toFixed(1)}, light)`);
  });

  it('in the final view 1 % of the stars lead and those beyond magnitude 10 are dust', () => {
    const light = lightFrom(full, cameraPosition(finalView(1.6, 100))).sort(); const at = (p) => light[Math.floor(p * light.length)];
    expect(at(0.99) / at(0.5)).toBeGreaterThan(100);
    expect(HALO.peak * displayLight(10)).toBeLessThan(0.1);
  });

  it('the Milky Way keeps its light in the opening and is 30 to 40 % darker after it', async () => {
    expect(1 - SKY_BEHIND_STARS).toBeGreaterThanOrEqual(0.3); expect(1 - SKY_BEHIND_STARS).toBeLessThanOrEqual(0.4);
    const { p, k, app } = await start({}); p.tick(); await app.loaded;
    for (let i = 0; i < 40; i += 1) p.tick();
    expect(app.opening.done).toBe(false); expect(k.skies.at(-1)).toBe(1);
    p.key('Escape'); for (let i = 0; i < 40; i += 1) p.tick();
    expect(k.skies.at(-1)).toBeCloseTo(SKY_BEHIND_STARS, 6); app.destroy();
    const still = await start({ reduced: true }); still.p.tick(); await still.app.loaded; for (let i = 0; i < 40; i += 1) still.p.tick();
    expect(still.k.skies.at(-1)).toBeCloseTo(SKY_BEHIND_STARS, 6); still.app.destroy();
  });
});

describe('COS-02: colour', () => {
  it('is the Planckian one: the CIE 1931 chromaticity of a black body (Wyszecki & Stiles values)', () => {
    for (const [t, x, y] of [[3000, 0.4369, 0.4041], [6500, 0.3135, 0.3237], [10000, 0.2807, 0.2884]]) {
      const c = blackBodyXy(t); expect(Math.abs(c.x - x), `${t} x`).toBeLessThan(0.006); expect(Math.abs(c.y - y), `${t} y`).toBeLessThan(0.006);
    }
  });

  it('goes one way with the temperature and is deterministic', () => {
    let last = -Infinity;
    for (let t = 2400; t <= 30000; t *= 1.02) { const [r, , b] = starColour(t); expect(b / r).toBeGreaterThan(last); last = b / r; expect(starColour(t)).toEqual(starColour(t)); }
  });

  it('a star without a colour is grey-white, also in the arrays of the scene', () => {
    for (const none of [null, undefined, NaN, 0]) expect(starColour(none)).toEqual([...NEUTRAL]);
    expect(Math.max(...NEUTRAL) / Math.min(...NEUTRAL)).toBeLessThan(1.15);
    const arrays = createStarArrays(near.starCount()); fillStarArrays(arrays, near, 0, arrays.count);
    let neutral = 0;
    for (let i = 0; i < arrays.count; i += 1) if (near.starAt(i).colorTeff === null) { neutral += 1; NEUTRAL.forEach((v, k) => expect(arrays.colour[3 * i + k]).toBeCloseTo(v, 6)); }
    expect(neutral).toBeGreaterThan(0);
  });
});

describe('COS-02: rings and uncertainty', () => {
  it('the stars within each ring are counted on the data', () => {
    const slow = RING_RADII_PC.map((r) => full.columns.dist50.reduce((n, d) => n + (d <= r ? 1 : 0), 0));
    expect(countWithinRings(full.columns.dist50, 100)).toEqual(slow);
    expect(slow).toEqual(RING_RADII_PC.map((r) => meta.counts.byRadiusPc[r]));
    expect(countWithinRings(near.columns.dist50, 25)).toEqual([slow[0], slow[1], null, null]);
    expect(ringTexts(RING_RADII_PC, [slow[0], slow[1], null, null], meta.counts.byRadiusPc)[2]).toBe(`50 pc · ${formatCount(slow[2])} stars (not loaded)`);
    for (const n of slow) for (const f of ['cosmos-app.js', 'cosmos-scene.js', 'cosmos-opening.js']) if (n > 1000) expect(read(`src/cosmos/${f}`)).not.toMatch(new RegExp(`${n}|${formatCount(n)}`));
  });

  it('a segment lies on the line Sun - star, from the 16 % to the 84 % distance', () => {
    const arrays = createStarArrays(near.starCount()); fillStarArrays(arrays, near, 0, arrays.count);
    const seg = uncertaintySegments(near.positions, arrays, 200);
    expect(seg).toHaveLength(1200);
    for (const i of [0, 1, 9, 150]) {
      const s = near.starAt(i); const a = [...seg.slice(6 * i, 6 * i + 3)]; const b = [...seg.slice(6 * i + 3, 6 * i + 6)];
      expect(Math.abs(Math.hypot(...a) / s.dist16 - 1)).toBeLessThan(1e-5); expect(Math.abs(Math.hypot(...b) / s.dist84 - 1)).toBeLessThan(1e-5);
      const cos = (a[0] * s.x + a[1] * s.y + a[2] * s.z) / (Math.hypot(...a) * s.dist50); expect(cos).toBeCloseTo(1, 6);
    }
  });
});

describe('COS-02: opening', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  const play = (mode, step = 20) => { const ended = []; const o = createOpening({ mode, onEnd: (r) => ended.push(r), setTimer: () => 1, clearTimer: () => {} }); o.begin(); let t = 0; while (!o.done && t < 60000) { o.frame(t); o.drawn(); t += step; } return { ms: t - step, ended, o }; };
  const final = finalView(1.6, 100);

  it('lasts ~10 s the first time in the session, ~2 s after, nothing with reduced motion', () => {
    const storage = store();
    const first = openingMode({ storage }); const second = openingMode({ storage });
    expect([first, second, openingMode({ storage: store(), reducedMotion: true })]).toEqual(['full', 'short', 'none']);
    expect(play(first).ms).toBe(10000); expect(play(second).ms).toBe(2000);
    expect(play('none')).toMatchObject({ ended: ['none'] });
    expect(openingMode({ storage: { getItem() { throw new Error('no'); } } })).toBe('full');
  });

  it('time, Skip and the guard end once, on the same final view', () => {
    const views = [];
    for (const how of ['time', 'skip', 'guard']) {
      const ended = []; let guard = null; const o = createOpening({ mode: 'full', onEnd: (r) => ended.push(r), setTimer: (fn, ms) => { guard = { fn, ms }; return 1; }, clearTimer: () => { guard = null; } });
      o.begin(); expect(guard.ms).toBe(1500);
      if (how === 'guard') guard.fn(); else { o.frame(0); o.drawn(); expect(guard).toBeNull(); if (how === 'skip') o.skip(); else for (let t = 0; t <= 11000; t += 50) o.frame(t); }
      o.skip(); expect(ended).toHaveLength(1); expect(o.progress).toBe(1);
      views.push(openingState(o.progress, final));
    }
    expect(views[1]).toEqual(views[0]); expect(views[2]).toEqual(views[0]);
    expect(views[0]).toMatchObject({ position: cameraPosition(final), settle: 1, sun: 1, rings: [1, 1, 1, 1], text: 0 });
  });

  it('starts in the Sun with a wide field, shows the parallax text, then the rings in turn, with no jump at the end', () => {
    const at = (s) => openingState(s / 10, final); const r = (s) => Math.hypot(...at(s).position);
    expect(r(0)).toBe(0); expect(at(0)).toMatchObject({ fovDeg: OPENING.wideFovDeg, sun: 0, rings: [0, 0, 0, 0], text: 0 });
    expect(at(4).text).toBe(1); expect(at(6.5).text).toBe(0);
    for (let s = 0.1; s <= 10; s += 0.1) expect(r(s)).toBeGreaterThanOrEqual(r(s - 0.1));
    const starts = [0, 1, 2, 3].map((i) => { let s = 0; while (at(s).rings[i] === 0) s += 0.05; return s; });
    for (let i = 1; i < 4; i += 1) expect(starts[i]).toBeGreaterThan(starts[i - 1] + 0.3);
    const a = at(9.999); const b = at(10);
    a.position.forEach((v, k) => expect(Math.abs(v - b.position[k])).toBeLessThan(0.01)); expect(a.rings).toEqual(b.rings);
  });
});

describe('COS-02: camera', () => {
  it('never leaves the neighbourhood and never enters the Sun', () => {
    const r = (v) => Math.hypot(...cameraPosition(v));
    expect(r(clampView({ target: [300, 0, 0], distance: 400, az: 1, el: 0.2 }))).toBeLessThanOrEqual(LIMITS.maxFromSun + 1e-9);
    expect(r(clampView({ target: [0, 0, 0], distance: 1e-9, az: 1, el: 0.2 }))).toBeGreaterThanOrEqual(LIMITS.minFromSun - 1e-9);
    expect(clampView({ target: [0, 0, 0], distance: 50, az: 0, el: 3 }).el).toBe(LIMITS.maxElevation);
    const control = createCameraControl(finalView(1.6, 100));
    for (let i = 0; i < 400; i += 1) { control.drag({ zoom: i < 200 ? -0.2 : 0.3, x: 0.2 * Math.sin(i), y: 0.1 }, 0.016); const d = Math.hypot(...control.position); expect(d).toBeGreaterThan(LIMITS.minFromSun - 1e-9); expect(d).toBeLessThan(LIMITS.maxFromSun + 1e-6); }
  });

  it('inertia fades: the whole push is applied, then it stops', () => {
    const control = createCameraControl({ target: [0, 0, 0], distance: 100, az: 0, el: 0 });
    control.push({ az: 0.3 }); let n = 0; while (control.update(1 / 60) && n < 1000) n += 1;
    expect(n).toBeLessThan(150); expect(control.view.az).toBeCloseTo(0.3, 2);
  });
});

// ---- The application, with a page and a scene that only take notes.
function page({ small = false, reduced = false, seen = false } = {}) {
  const els = new Map(); const frames = []; let clock = 0;
  const element = (id) => {
    const on = {}; const classes = new Set(id === 'body' ? ['is-starting'] : []);
    return { id, style: {}, textContent: '', hidden: id === 'cosmosSkip', checked: ['cosmosShowRings', 'cosmosShowSky'].includes(id), offsetWidth: 100, append() {}, replaceChildren() {},
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), contains: (c) => classes.has(c) },
      addEventListener: (type, fn) => { on[type] = fn; }, fire: (type, event = {}) => on[type]?.({ preventDefault() {}, ...event }) };
  };
  const body = element('body'); const listeners = element('window');
  const doc = { body, getElementById: (id) => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); }, createElement: element };
  const store = new Map(seen ? [['cosmos-opening-seen', '1']] : []);
  const win = { innerWidth: small ? 390 : 1440, innerHeight: small ? 844 : 900, devicePixelRatio: 1, performance: { now: () => clock },
    matchMedia: (q) => ({ matches: q.includes('reduced-motion') ? reduced : small }), addEventListener: listeners.addEventListener, setTimeout: (fn, ms) => setTimeout(fn, ms),
    requestAnimationFrame: (fn) => frames.push(fn), cancelAnimationFrame: () => { frames.length = 0; }, createImageBitmap: async () => ({ close() {} }) };
  const tick = (ms = 50) => { clock += ms; frames.splice(0).forEach((fn) => fn(clock)); };
  return { doc, win, body, tick, key: (key) => listeners.fire('keydown', { key }), $: doc.getElementById, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
}
function kit() {
  const cameras = []; const sets = []; const skies = []; let disposed = 0;
  const scene = { setStars: (p, a) => sets.push(a.count), setReveal() {}, setSegments() {}, setSky() {}, setSkyShown: (v) => skies.push(v), setRings() {}, setSun() {}, setCamera: (c) => cameras.push(c), resize() {}, render() {}, project: () => null, dispose() { disposed += 1; } };
  return { cameras, sets, skies, get disposed() { return disposed; }, loadScene: async () => ({ RING_RADII_PC, countWithinRings, createStarArrays, fillStarArrays, uncertaintySegments, createCosmosScene: () => scene }) };
}
function runtimeOf(fail = () => false) {
  const asked = [];
  return { asked, abortAll: vi.fn(), fetchResource: async ({ url }) => {
    const name = url.split('/').pop(); asked.push(name); expect(url.startsWith('file:')).toBe(true);
    if (fail(name)) throw new Error('HTTP 503');
    return { data: name.endsWith('.json') ? structuredClone(meta) : name.endsWith('.jpg') ? {} : asset(name) };
  } };
}
const start = async (options = {}) => { const p = page(options); const k = kit(); const runtime = runtimeOf(options.fail); const app = await startCosmos({ doc: p.doc, win: p.win, runtime, loadScene: k.loadScene, storage: p.storage }); return { p, k, runtime, app }; };

describe('COS-02: what is loaded, and when', () => {
  it('the plan: 25 pc first; the full set only on the desktop', () => {
    expect(loadPlan({ small: false })).toMatchObject({ first: 'stars-25pc', then: 'stars-100pc' });
    expect(loadPlan({ small: true })).toMatchObject({ first: 'stars-25pc', then: null });
  });

  it('desktop: 25 pc, a first picture, then the sky and all the stars', async () => {
    const { p, k, runtime, app } = await start({ seen: true });
    expect(runtime.asked.sort()).toEqual(['cosmos-meta.json', 'stars-25pc.bin']);
    p.tick(); await app.loaded;
    expect(runtime.asked.slice(2).sort()).toEqual(['gaia-edr3-sky-4000.jpg', 'stars-100pc.bin']);
    expect(k.sets).toEqual([near.starCount(), full.starCount()]);
    expect(p.$('cosmosCount').textContent).toBe(formatCount(full.starCount())); expect(p.$('cosmosLoadAll').hidden).toBe(true);
    expect(app.ringCounts).toEqual(RING_RADII_PC.map((r) => meta.counts.byRadiusPc[r]));
    app.destroy(); app.destroy(); expect(k.disposed).toBe(1);
  });

  it('phone: only 25 pc, and the full set on "Load all stars", with the real number', async () => {
    const { p, runtime, app } = await start({ small: true, seen: true });
    p.tick(); await app.loaded;
    expect(runtime.asked).not.toContain('stars-100pc.bin'); expect(runtime.asked).toContain('gaia-edr3-sky-2000.jpg');
    const button = p.$('cosmosLoadAll'); expect(button.hidden).toBe(false); expect(button.textContent).toBe(`Load all stars (${formatCount(meta.counts.total)})`);
    button.fire('click');
    await vi.waitFor(() => expect(p.$('cosmosCount').textContent).toBe(formatCount(meta.counts.total)), { timeout: 10000 });
    expect(runtime.asked.filter((n) => n === 'stars-100pc.bin')).toHaveLength(1);
    app.destroy();
  });

  it('a drag turns by the movement of the hand only; the inertia comes after it', async () => {
    const { p, app } = await start({ reduced: true }); const canvas = p.$('cosmosStage'); p.tick();
    const at = (x) => ({ pointerId: 1, button: 0, clientX: x, clientY: 0 }); const az = app.control.view.az;
    canvas.fire('pointerdown', at(0)); for (let x = 10; x <= 100; x += 10) { p.tick(16); canvas.fire('pointermove', at(x)); }
    expect(app.control.view.az).toBeCloseTo(az - 0.45, 6);
    canvas.fire('pointerup', at(100)); p.tick(16); p.tick(16); expect(app.control.view.az).toBeLessThan(az - 0.46);
    canvas.fire('pointerdown', at(0)); const held = app.control.view.az; p.tick(200); canvas.fire('pointerup', at(0)); p.tick(16); p.tick(16); expect(app.control.view.az).toBe(held);
    app.destroy();
  });

  it('a set or a map that fails is said, and the rest stays', async () => {
    const { p, app } = await start({ seen: true, fail: (n) => n === 'stars-100pc.bin' || n.endsWith('.jpg') });
    p.tick(); await app.loaded;
    expect(p.$('cosmosCount').textContent).toBe(formatCount(near.starCount())); expect(p.$('cosmosLoadAll').hidden).toBe(false);
    expect(p.$('cosmosStatus').textContent).toContain('could not be loaded'); expect(p.$('cosmosShowSky').disabled).toBe(true);
    app.destroy();
    const none = await start({ fail: (n) => n === 'stars-25pc.bin' });
    expect(none.p.$('cosmosStatus').textContent).toContain('could not be loaded'); expect(none.p.body.classList.contains('is-starting')).toBe(false);
  });

  it('destroyed while loading: nothing comes back to life', async () => {
    const { p, k, app } = await start({ seen: true });
    p.tick(); app.destroy(); await app.loaded;
    expect(k.sets).toEqual([near.starCount()]); const n = k.cameras.length; p.tick(); expect(k.cameras).toHaveLength(n);
  });

  it('Skip, Esc, the end and reduced motion give the same final picture, and the interface comes back', async () => {
    const last = [];
    for (const how of ['reduced', 'skip', 'esc', 'time']) {
      const { p, k, app } = await start({ reduced: how === 'reduced' });
      if (how !== 'reduced') { expect(p.body.classList.contains('is-opening')).toBe(true); expect(p.$('cosmosSkip').hidden).toBe(false); }
      p.tick(); p.tick();
      if (how === 'skip') p.$('cosmosSkip').fire('click');
      if (how === 'esc') p.key('Escape');
      if (how === 'time') for (let i = 0; i < 210; i += 1) p.tick();
      p.tick();
      expect(app.opening.done).toBe(true); expect(p.body.classList.contains('is-opening')).toBe(false); expect(p.$('cosmosSkip').hidden).toBe(true);
      last.push(k.cameras.at(-1));
      if (how === 'reduced') expect(k.cameras.every((c) => JSON.stringify(c) === JSON.stringify(last[0]))).toBe(true);
      app.destroy();
    }
    for (const c of last) expect(c).toEqual(last[0]);
  });
});
