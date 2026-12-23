// INS-04: the detail panel (every sentence computed, with its computation and a source from the JSON), "To scale", the
// 2D diagram (no WebGL / reduced motion: three.js never loaded), Esc (panel first, then the scene), the scene time from
// sun-app.js, the far side and the off-limb fade.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import { createInteriorFacts, formatKelvin, periodDays, pickShell, profileColumn } from '../src/sun/sun-interior-facts.js';
import { DIAGRAM_SIDE, diagramLayout, diagramPick, drawDiagram } from '../src/sun/sun-interior-diagram.js';
import * as colourModule from '../src/sun/sun-interior-colour.js';
import { OBSERVED_MODE_LABEL } from '../src/sun/sun-interior-projection.js';
import { pageScene } from '../src/sun/sun-interior-observed.js';
import { closestImageDate } from '../src/sun/helioviewer-client.js';
import * as sceneExports from '../src/sun/sun-interior-scene.js';
import { HUD_COMPACT_MAX_WIDTH } from '../src/gateway/sun-flight-path.js';
import {
  INTERIOR_COMPACT_MAX_WIDTH, INTERIOR_DIAGRAM_HUD, INTERIOR_HUD_TEXT, INTERIOR_HUD_TO_SCALE, INTERIOR_SCALE_MS, openSunInterior, scaleLabelPlan, wantsDiagram,
} from '../src/sun/sun-interior-controller.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const facts = createInteriorFacts(data, model);
const layers = model.layers();
const points = data.profile.points;
const plan = sceneExports.shellPlan(layers);

// ---- a tiny DOM (as in the INS-02 / 03 tests)
function el(tag) {
  const node = {
    tag, children: [], style: {}, dataset: {}, attrs: {}, listeners: {}, hidden: false, textContent: '', className: '', parent: null,
    append(...items) { items.forEach((c) => { c.parent = node; node.children.push(c); }); },
    remove() { node.removed = true; if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node); },
    setAttribute(k, v) { node.attrs[k] = v; },
    addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { node.listeners[type] = (node.listeners[type] || []).filter((f) => f !== fn); },
    fire(type, event = {}) { (node.listeners[type] || []).slice().forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, target: node, ...event })); },
    focus() {}, setPointerCapture() {}, getContext: () => null,
  };
  return node;
}
function world({ width = 1920, height = 1080, reduced = false } = {}) {
  let clock = 0;
  const frames = [];
  const body = el('body');
  const win = el('window');
  Object.assign(win, {
    innerWidth: width, innerHeight: height, performance: { now: () => clock },
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; }, cancelAnimationFrame: () => {},
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {}, console,
    matchMedia: (q) => ({ matches: reduced && /prefers-reduced-motion: reduce/.test(q) }),
  });
  const doc = el('document');
  Object.assign(doc, { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
  return { win, doc, body, runFrames(ms) { for (let t = 0; t < ms; t += 16) { clock += 16; frames.splice(0).forEach((cb) => cb(clock)); } }, get pending() { return frames.length; } };
}
const find = (cls, node) => (node.className === cls ? node : node.children.map((c) => find(cls, c)).find(Boolean) || null);
const all = (cls, node) => [...(node.className === cls ? [node] : []), ...node.children.flatMap((c) => all(cls, c))];
function fakeScene(calls = { mix: [] }) {
  return {
    ...sceneExports,
    createSunInteriorScene: () => ({
      plan, canvas: el('canvas'), bloom: false, setProgress() {}, relax() {}, setMargins(m) { calls.margins = m; }, setDisc() {}, rotateBy() {}, zoomBy() {}, resize() {},
      setScaleMix(s) { calls.mix.push(s); },
      shellsOnScreen: () => plan.map((s, i) => ({ id: s.id, x: 100 + 200 * i, y: 500, r: 60, visible: true, axis: { x: 0.8, y: 0.6 } })),
      faceMarks: () => [], farSides: () => [], render: () => true, dispose() { calls.disposed = (calls.disposed || 0) + 1; },
    }),
  };
}
const OPEN = { disc: () => ({ cx: 600, cy: 500, r: 300, pDeg: 0 }), search: '', storage: { getItem: () => null, setItem() {} }, loadData: async () => data, bloom: false, observe: () => null };

describe('INS-04 panel: every sentence is computed from the JSON and shows its computation and source', () => {
  const sources = new Set([data.source.modelS.page, data.rotation.source.doc]);
  const all9 = layers.map((s) => facts.shell(s.id));
  it('each shell has at least one sentence; each is COMPUTED, with a computation and a source link from the JSON', () => {
    all9.forEach((f) => {
      expect(f.sentences.length).toBeGreaterThan(0);
      f.sentences.forEach((s) => {
        expect(s.kind).toBe('computed');
        expect(s.computation.length).toBeGreaterThan(10);
        expect(sources.has(s.source.url)).toBe(true);
        expect(s.source.ref).toMatch(s.source.url === data.rotation.source.doc ? data.rotation.source.citation : data.source.modelS.citation.slice(0, 30));
      });
    });
    // nothing the JSON cannot give: no photon escape time (the JSON has no published value for it)
    expect(JSON.stringify(data)).not.toMatch(/photon|escape|random walk/i);
    expect(JSON.stringify(all9)).not.toMatch(/photon|escape|random walk/i);
  });
  it('core: the share of the luminosity from L(r), half of it within r(L = 0.5), mass and volume', () => {
    const core = layers[0];
    const L = (r) => profileColumn(points, 4, r);
    const [lum, mass] = facts.shell(1).sentences;
    expect(lum.text).toContain(`${((L(core.rOuter) / L(1)) * 100).toFixed(1)} %`);
    let half = 0; for (let i = 1; i < points.length; i += 1) if (points[i - 1][4] < 0.5 && points[i][4] >= 0.5) half = points[i - 1][0] + ((0.5 - points[i - 1][4]) / (points[i][4] - points[i - 1][4])) * (points[i][0] - points[i - 1][0]);
    expect(lum.text).toContain(`r = ${Number(half.toFixed(3))} R☉`);
    expect(lum.computation).toContain('L(r)');
    expect(mass.text).toContain(`${((profileColumn(points, 5, core.rOuter) / profileColumn(points, 5, 1)) * 100).toFixed(1)} %`);
    expect(mass.text).toContain(`${(core.rOuter ** 3 * 100).toFixed(2)} %`);
  });
  it('convection zone: T from X to T(1), Y % of the drop in the outermost Z R☉ (recomputed here)', () => {
    const cz = layers[3];
    const T = (r) => model.profileAt(r).T;
    const drop = T(cz.rInner) - T(1);
    let z = 0.05; while ((T(1 - z) - T(1)) / drop < 0.5) z = Math.round((z + 0.05) * 100) / 100;
    const y = (T(1 - z) - T(1)) / drop;
    const [fall, mass] = facts.shell(4).sentences;
    expect(fall.text).toBe(`Temperature drops from ${formatKelvin(T(cz.rInner))} at r = ${cz.rInner} to ${formatKelvin(T(1))} at r = 1; ${(y * 100).toFixed(0)} % of that drop occurs in the outermost ${z} R☉ (r = ${Number((1 - z).toFixed(3))} to 1).`);
    expect(fall.text).toBe('Temperature drops from 2.19 MK at r = 0.713 to 5 777 K at r = 1; 62 % of that drop occurs in the outermost 0.2 R☉ (r = 0.8 to 1).'); // INS-07: the text checked
    expect(fall.computation).toContain(`T(${Number((1 - z).toFixed(3))})`);
    expect(mass.text).toContain(`${((1 - cz.rInner ** 3) * 100).toFixed(1)} %`);
  });
  it('tachocline: the shear Ω(0°) − Ω(60°) from rotationAt at the lowest resolved radius, both edges and its maximum', () => {
    const t = layers[2];
    const shear = (r) => (model.rotationAt(r, 0).omegaNhz - model.rotationAt(r, 60).omegaNhz).toFixed(1);
    const [s] = facts.shell(3).sentences;
    expect(s.text).toContain(`${shear(data.rotation.validity.minR)} nHz at r = ${data.rotation.validity.minR}`);
    expect(s.text).toContain(`${shear(t.rInner)} nHz at r = ${t.rInner}`);
    expect(s.text).toContain(`${shear(t.rOuter)} nHz at r = ${t.rOuter}`);
    expect(s.source.url).toBe(data.rotation.source.doc);
  });
  it('rows: ρ and P at both edges and mid-layer for 1–4 (profileAt), Model S as source; 5–9 the image facts', () => {
    for (const s of layers.slice(0, 4)) {
      const f = facts.shell(s.id);
      const rows = f.rows.filter(([k]) => /^r = /.test(k));
      expect(rows.map(([k]) => k)).toEqual([`r = ${Number(s.rInner.toFixed(3))} (inner edge)`, `r = ${Number(((s.rInner + s.rOuter) / 2).toFixed(3))} (mid-layer)`, `r = ${Number(s.rOuter.toFixed(3))} (outer edge)`]);
      expect(f.rows.find(([k]) => k === 'Source')[1].url).toBe(data.source.modelS.page);
    }
    const f5 = facts.shell(5, { observed: { status: 'ready', wavelength: 6173 }, observedText: 'HMI Continuum · 13:35:37 UTC · observed at the scene time', instrument: { instrument: 'SDO/HMI', label: 'HMI Continuum' } });
    expect(Object.fromEntries(f5.rows)).toMatchObject({ Instrument: 'SDO/HMI · HMI Continuum', Wavelength: '6173 Å (image header)', Image: 'HMI Continuum · 13:35:37 UTC · observed at the scene time' });
    expect(Object.fromEntries(f5.rows)['Shown as']).toContain(OBSERVED_MODE_LABEL.sphere);
    expect(Object.fromEntries(facts.shell(9).rows)['Shown as']).toBe(OBSERVED_MODE_LABEL.ring);
  });
  it('the period of a rotation rate: 1 / (Ω · 86 400 s)', () => {
    expect(periodDays(433.5)).toBeCloseTo(1 / (433.5e-9 * 86400), 12);
    expect(periodDays(433.5)).toBeCloseTo(26.70, 2);
  });
});

describe('INS-04 picking and Esc', () => {
  it('pickShell: the smallest shell holding the point; to scale, the annulus', () => {
    const boxes = [{ id: 1, x: 0, y: 0, r: 10, visible: true }, { id: 4, x: 0, y: 0, r: 40, rIn: 28, visible: true }, { id: 9, x: 0, y: 0, r: 240, rIn: 92, visible: true }];
    expect(pickShell(boxes, 5, 0)).toBe(1);
    expect(pickShell(boxes, 30, 0)).toBe(4);
    expect(pickShell(boxes, 60, 0)).toBe(null);
    expect(pickShell(boxes, 100, 0)).toBe(9);
  });
  it('3D: a click opens the panel of the shell; the first Esc closes the panel, the second the scene', async () => {
    const w = world();
    const s = await openSunInterior({ ...OPEN, doc: w.doc, win: w.win, now: () => w.win.performance.now(), loadScene: async () => fakeScene() });
    w.runFrames(4200);
    const root = w.body.children[0];
    root.fire('pointerdown', { target: root, pointerId: 1, clientX: 700, clientY: 510 });
    root.fire('pointerup', { target: root, pointerId: 1, clientX: 701, clientY: 510 });
    expect(root.dataset.panel).toBe('4'); // the 4th box (x = 700)
    const panel = find('sun-interior-panel', root);
    expect(panel.hidden).toBe(false);
    expect(all('sun-interior-fact', panel).length).toBe(2);
    w.win.fire('keydown', { key: 'Escape' });
    expect(panel.hidden).toBe(true);
    expect(s.timeline.state.phase).toBe('open');
    w.win.fire('keydown', { key: 'Escape' });
    expect(s.timeline.state.phase).toBe('exit');
    // a click on nothing closes an open panel
    const w2 = world();
    await openSunInterior({ ...OPEN, doc: w2.doc, win: w2.win, now: () => w2.win.performance.now(), loadScene: async () => fakeScene() });
    w2.runFrames(4200);
    const r2 = w2.body.children[0];
    r2.fire('pointerdown', { target: r2, pointerId: 1, clientX: 100, clientY: 500 });
    r2.fire('pointerup', { target: r2, pointerId: 1, clientX: 100, clientY: 500 });
    expect(r2.dataset.panel).toBe('1');
    r2.fire('pointerdown', { target: r2, pointerId: 2, clientX: 100, clientY: 900 });
    r2.fire('pointerup', { target: r2, pointerId: 2, clientX: 100, clientY: 900 });
    expect(r2.dataset.panel).toBeUndefined();
    // a drag is not a click
    r2.fire('pointerdown', { target: r2, pointerId: 3, clientX: 100, clientY: 500 });
    r2.fire('pointerup', { target: r2, pointerId: 3, clientX: 140, clientY: 500 });
    expect(r2.dataset.panel).toBeUndefined();
  });
});

describe('INS-04 "To scale"', () => {
  it('the toggle animates setScaleMix to 1 over ~1 s and changes the HUD text; Exploded brings it back', async () => {
    const w = world();
    const calls = { mix: [] };
    const s = await openSunInterior({ ...OPEN, doc: w.doc, win: w.win, now: () => w.win.performance.now(), loadScene: async () => fakeScene(calls) });
    w.runFrames(4200);
    const root = w.body.children[0];
    const hud = find('sun-interior-hud', root);
    expect(hud.children[0].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_HUD_TEXT);
    find('sun-interior-view-to-scale', root).fire('click');
    expect(root.dataset.scale).toBe('to-scale');
    expect(hud.children[0].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_HUD_TO_SCALE);
    expect(INTERIOR_HUD_TO_SCALE).toMatch(/^to scale · radii from Model S and instrument headers/);
    expect(INTERIOR_HUD_TEXT).toMatch(/^spacing not to scale/);
    w.runFrames(INTERIOR_SCALE_MS / 2);
    const mid = calls.mix.at(-1);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    w.runFrames(INTERIOR_SCALE_MS / 2 + 50);
    expect(calls.mix.at(-1)).toBe(1);
    expect(calls.margins.toScale.left).toBeGreaterThan(100); // room for the label columns
    s.setView('exploded');
    w.runFrames(INTERIOR_SCALE_MS + 50);
    expect(calls.mix.at(-1)).toBe(0);
  });
  it('the to-scale camera box is the outermost true radius; the blended pose ends on each pose', () => {
    const box = sceneExports.scaleLayout(plan);
    const R = Math.max(...layers.map((s) => s.rOuter));
    expect(box.max).toEqual({ x: R, y: R });
    const a = { x: 1, y: 2, k: 100 }; const b = { x: -3, y: 0, k: 25 };
    expect(sceneExports.blendPose(a, b, 0)).toBe(a);
    expect(sceneExports.blendPose(a, b, 1)).toBe(b);
    expect(sceneExports.blendPose(a, b, 0.5).k).toBeCloseTo(50, 9);
  });
  it('to-scale label plan: columns (desktop) and the name list (phone) never overlap; anchors inside their shell', () => {
    const k = 70;
    const boxes = plan.map((s) => ({ id: s.id, x: 900, y: 560, r: s.rOuter * k }));
    for (const [opts, sizes] of [[{ width: 1920, height: 1080, top: 130, bottom: 60 }, 300], [{ width: 390, height: 844, compact: true, top: 130, bottom: 60 }, 150]]) {
      const kk = opts.compact ? 28 : k;
      const b = boxes.map((x) => ({ ...x, x: opts.width / 2, r: plan.find((s) => s.id === x.id).rOuter * kk }));
      const placed = scaleLabelPlan(b, plan, new Map(plan.map((s) => [s.id, { w: sizes, h: opts.compact ? 16 : 34 }])), opts);
      expect(placed.map((p) => p.id).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          const p = placed[i]; const q = placed[j]; const h = opts.compact ? 16 : 34; const w = opts.compact ? opts.width / 2 - 14 : sizes;
          const overlap = p.x < q.x + w && q.x < p.x + w && p.y < q.y + h && q.y < p.y + h;
          expect(overlap).toBe(false);
        }
        const s = plan.find((x) => x.id === placed[i].id);
        const d = Math.hypot(placed[i].ax - opts.width / 2, placed[i].ay - 560) / kk;
        expect(d).toBeGreaterThanOrEqual(s.rInner - 1e-9);
        expect(d).toBeLessThanOrEqual(s.rOuter + 1e-9);
      }
    }
  });
});

describe('INS-04 2D diagram (no WebGL, reduced motion): no three.js', () => {
  it('drawn radii are proportional to the model radii in each view (tolerance 0.5 %)', () => {
    const doc = { createElement: (tag) => el(tag) };
    const layout = diagramLayout({ width: 1920, height: 1080 });
    const { circles } = drawDiagram({ doc, plan, tempAt: (r) => model.profileAt(Math.min(1, r)).T, profileRadii: points.map((p) => p[0]), layout, width: 1920, height: 1080 });
    expect(circles.map((c) => c.id).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const c of circles) {
      const s = layers.find((x) => x.id === c.id);
      const k = c.view === 'near' ? layout.near.k : layout.far.k;
      expect(Math.abs(c.r / (s.rOuter * k) - 1)).toBeLessThan(0.005);
      expect(Math.abs(c.rIn - s.rInner * k)).toBeLessThan(0.005 * s.rOuter * k + 1e-9);
    }
    // the far view shows the whole 6 R and the near one the Sun to 1.35 R, both inside the screen
    expect(layout.far.cx + 6 * layout.far.k).toBeLessThanOrEqual(1920);
    expect(layout.near.cy + 1.35 * layout.near.k).toBeLessThanOrEqual(1080);
    expect(diagramPick(layers, 0.5 * layout.near.k, 0, layout.near.k)).toBe(model.layerAt(0.5));
    expect(diagramPick(layers, 1.15 * layout.near.k * DIAGRAM_SIDE[7], 0, layout.near.k)).toBe(7);
    expect(diagramPick(layers, 1.15 * layout.near.k * DIAGRAM_SIDE[8], 0, layout.near.k)).toBe(8);
  });
  it('the same thermal colours as the 3D scene (one module)', () => {
    expect(sceneExports.thermalColour).toBe(colourModule.thermalColour);
    expect(sceneExports.legendColours).toBe(colourModule.legendColours);
  });
  for (const [label, opts] of [['without WebGL', { webgl: false }], ['with reduced motion', { reduced: true }]]) {
    it(`opens ${label}; the scene module (three.js) is never asked for; the panel and Esc work`, async () => {
      const w = world({ reduced: Boolean(opts.reduced) });
      let sceneAsked = 0;
      const closed = [];
      const s = await openSunInterior({
        ...OPEN, doc: w.doc, win: w.win, now: () => 0, webgl: opts.webgl ?? true, onClosed: (how) => closed.push(how),
        loadScene: async () => { sceneAsked += 1; return fakeScene(); }, loadDiagram: () => import('../src/sun/sun-interior-diagram.js'),
      });
      expect(sceneAsked).toBe(0);
      const root = w.body.children[0];
      expect(root.dataset.view).toBe('2d');
      expect(root.dataset.reason).toBe(opts.reduced ? 'reduced motion' : 'no WebGL');
      expect(find('sun-interior-hud', root).children[0].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_DIAGRAM_HUD);
      expect(all('sun-interior-label', root).length).toBe(9);
      expect(find('sun-interior-legend', root).children[2].textContent).toBe(colourModule.LEGEND_TEXT);
      expect(w.pending).toBe(0); // no animation
      const near = JSON.parse(root.dataset.scale).near;
      const layout = diagramLayout({ width: 1920, height: 1080 }, { top: 124, bottom: 60 });
      s.showPanel(s.pickAt(layout.near.cx + 0.85 * near, layout.near.cy));
      expect(root.dataset.panel).toBe('4');
      w.win.fire('keydown', { key: 'Escape' });
      expect(root.dataset.panel).toBeUndefined();
      expect(closed).toEqual([]);
      w.win.fire('keydown', { key: 'Escape' });
      expect(closed).toEqual(['escape']);
      expect(root.removed).toBe(true);
      expect(w.win.listeners.keydown).toEqual([]);
    });
  }
  it('wantsDiagram: no WebGL, or prefers-reduced-motion; else the 3D scene', () => {
    expect(wantsDiagram({ webgl: false, win: {} })).toBe('no WebGL');
    expect(wantsDiagram({ webgl: true, win: { matchMedia: () => ({ matches: true }) } })).toBe('reduced motion');
    expect(wantsDiagram({ webgl: true, win: { matchMedia: () => ({ matches: false }) } })).toBe(null);
  });
  it('the diagram\'s static module graph holds no three.js and no scene module', () => {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = text(path.relative(ROOT, file));
      for (const m of src.matchAll(/^\s*(?:import|export)\s[^;]*?from\s*'([^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1].split('?')[0]));
    };
    walk(path.join(ROOT, 'src/sun/sun-interior-controller.js')); // the 2D path goes through the controller
    walk(path.join(ROOT, 'src/sun/sun-interior-diagram.js'));
    walk(path.join(ROOT, 'src/sun/sun-interior-panel.js'));
    walk(path.join(ROOT, 'src/sun/sun-interior-facts.js'));
    const names = [...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
    expect(names.filter((n) => /three|sun-interior-scene|sun-flight-path/.test(n))).toEqual([]);
    expect(INTERIOR_COMPACT_MAX_WIDTH).toBe(HUD_COMPACT_MAX_WIDTH); // the same phone width as the flight's HUD
    // the controller reaches the scene only through its dynamic loadScene
    expect(text('src/sun/sun-interior-controller.js')).not.toMatch(/^import[^;]*(three|sun-interior-scene)/m);
  });
});

describe('INS-04 scene time from sun-app.js; the page without the flag unchanged', () => {
  const app = text('src/sun/sun-app.js');
  it('sun-app passes getSceneTime (its own sceneTime and followNow) and webgl; the button is no longer disabled for lack of WebGL', () => {
    expect(app).toMatch(/const getSceneTime = \(\) => \(\{ sceneMs: sceneTime\.getTime\(\), followNow \}\);/);
    expect(app).toMatch(/openSunInterior\(\{ disc: interiorDisc, note: interiorNote, search, webgl: Boolean\(probe\), sceneTime: getSceneTime,/);
    expect(app).not.toMatch(/a 2D version is planned/);
  });
  it('getSceneTime gives the same image date as the page\'s time field did (INS-03 pageScene)', () => {
    const sceneTime = new Date('2026-12-11T13:36:41Z');
    const fromApp = { sceneMs: sceneTime.getTime(), followNow: false };
    const doc = { getElementById: (id) => (id === 'sunTime' ? { value: '2026-12-11 13:36 UTC' } : { getAttribute: () => 'false' }) };
    const fromDom = pageScene(doc);
    expect(closestImageDate(new Date(fromApp.sceneMs), { followNow: false })).toBe(closestImageDate(new Date(fromDom.sceneMs), { followNow: false }));
    expect(fromApp.followNow).toBe(fromDom.followNow);
  });
  it('the observed loader receives the scene time of sun-app', async () => {
    const w = world();
    const seen = [];
    const getSceneTime = () => ({ sceneMs: 1, followNow: false });
    await openSunInterior({ ...OPEN, doc: w.doc, win: w.win, now: () => 0, loadScene: async () => fakeScene(), sceneTime: getSceneTime, observe: (o) => { seen.push(o.sceneTime); return null; } });
    expect(seen).toEqual([getSceneTime]);
  });
});

describe('INS-04 far side and off-limb fade', () => {
  const sceneSrc = text('src/sun/sun-interior-scene.js');
  it('the far side is a very dark neutral grey; the controller writes "far side · not observed" on it', () => {
    expect(sceneExports.FAR_SIDE_GREY).toBeLessThanOrEqual(0.12);
    expect(sceneSrc).toMatch(/setRGB\(FAR_SIDE_GREY, FAR_SIDE_GREY, FAR_SIDE_GREY/);
    expect(text('src/sun/sun-interior-controller.js')).toMatch(/farSides/);
  });
  it('the off-limb ring of 171 / 193 fades out over its last band (smoothstep), C2 keeps its own edge', () => {
    expect(sceneExports.OFF_LIMB_FEATHER).toBeGreaterThan(0);
    expect(sceneSrc).toMatch(/1\.0 - smoothstep\(uOuter - uFeather, uOuter, d\)/);
    expect(sceneSrc).toMatch(/uFeather: \{ value: ring \? 0 : OFF_LIMB_FEATHER \}/);
  });
});
