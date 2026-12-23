// INS-02: "Inside the Sun". INS-07: on by default (no flag); before the click the page asks for nothing of it, and the
// disc is that of production (browser check, disc only, delta <= 2). A button under the instruments loads three.js, the scene and the data only at the click. The shells come
// from the model (order and radii), the explosion lasts ~4 s the first time in the session and ~1.5 s after, and every
// way out (Back, Esc, Skip) ends on the page's own view (0 px).
// INS-02b: the colours from a thermal scale on log10 T (STYLISATION) with a legend drawn from the same function, and the
// computed shells as solid layers r0..r1 whose cut leaves two opaque faces coloured by the profile.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import * as sceneExports from '../src/sun/sun-interior-scene.js';
import {
  CUT_FACES, INTERIOR_COLOUR, cutFaceOutline, LEGEND_TEXT, LEGEND_TICKS, cutFaceGrid, cutFaceRings, legendColours, scalePosition, thermalColour, cameraPose, discShellIndex, displayRadius, explodeAxis, explodeLayout, shellPlan, toScreen,
} from '../src/sun/sun-interior-scene.js';
import {
  INTERIOR_HUD_TEXT, INTERIOR_SESSION_KEY, INTERIOR_TIMING, createInteriorTimeline, interiorHold, interiorSessionMode, openSunInterior,
} from '../src/sun/sun-interior-controller.js';
import { FLIGHT_WATCHDOG } from '../src/gateway/sun-flight-path.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const app = text('src/sun/sun-app.js');
const sceneSrc = text('src/sun/sun-interior-scene.js');
const controllerSrc = text('src/sun/sun-interior-controller.js');
const block = app.slice(app.indexOf('  let interior = null;'), app.indexOf('  let engineTimer = 0;'));

// ---- A tiny DOM, enough for the controller and the sun-app block.
function el(tag) {
  const node = {
    tag, children: [], style: {}, dataset: {}, attrs: {}, listeners: {}, hidden: false, textContent: '', className: '', parent: null,
    append(...items) { items.forEach((c) => { c.parent = node; node.children.push(c); }); },
    after(...items) { node.afterNodes = (node.afterNodes || []).concat(items); },
    remove() { node.removed = true; if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node); },
    setAttribute(k, v) { node.attrs[k] = v; },
    addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { node.listeners[type] = (node.listeners[type] || []).filter((f) => f !== fn); },
    fire(type, event = {}) { (node.listeners[type] || []).slice().forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, target: node, ...event })); },
    focus() {}, setPointerCapture() {}, closest() { return node; },
    getContext: () => null,
  };
  return node;
}
function fakeWorld() {
  let clock = 0;
  const frames = [];
  const intervals = [];
  const body = el('body');
  const win = el('window');
  Object.assign(win, {
    innerWidth: 1920, innerHeight: 1080,
    performance: { now: () => clock },
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
    cancelAnimationFrame: () => {},
    setTimeout: () => 1, clearTimeout: () => {},
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: (id) => { intervals[id - 1] = null; },
    console,
  });
  const doc = el('document');
  Object.assign(doc, { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
  return {
    win, doc, body,
    advance(ms) { clock += ms; },
    runFrames(ms, step = 16) { for (let t = 0; t < ms; t += step) { clock += step; const due = frames.splice(0); due.forEach((cb) => cb(clock)); } },
    tickWatchdog() { intervals.forEach((fn) => fn?.()); },
    get pending() { return frames.length; },
  };
}
function fakeScene() {
  const calls = { render: 0, disposed: 0, discs: [] };
  return {
    calls,
    module: {
      ...sceneExports,
      createSunInteriorScene: ({ disc }) => {
        calls.discs.push(disc);
        return {
          plan: shellPlan(model.layers()), canvas: el('canvas'), bloom: false,
          setProgress(t) { calls.t = t; }, relax() {}, setMargins() {}, setDisc(d) { calls.discs.push(d); }, rotateBy() {}, zoomBy() {}, resize() {},
          shellsOnScreen: () => model.layers().map((s) => ({ id: s.id, x: 0, y: 0, r: 10, visible: true, axis: { x: 0.8, y: 0.6 } })),
          faceMarks: () => [{ id: 1, face: 1, r: 0, outer: false, x: 5, y: 5 }, { id: 4, face: 1, r: 1, outer: true, x: 9, y: 9 }], // INS-03: one per edge (tickPlan)
          render() { calls.render += 1; return true; }, dispose() { calls.disposed += 1; },
        };
      },
    },
  };
}
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const DISC = { cx: 690, cy: 600, r: 300, pDeg: -24.3 };

async function open(world, extra = {}) {
  const scene = fakeScene();
  const closed = [];
  const note = { textContent: '' };
  const session = await openSunInterior({
    disc: () => DISC, note, search: '', doc: world.doc, win: world.win, storage: memoryStorage(), now: () => world.win.performance.now(),
    loadScene: async () => scene.module, loadData: async () => data, onClosed: (how) => closed.push(how), bloom: false, observe: () => null, ...extra,
  });
  const root = world.body.children[0];
  const find = (cls, node = root) => (node.className === cls ? node : node.children.map((c) => find(cls, c)).find(Boolean) || null);
  return { session, scene, closed, note, root, find };
}

afterEach(() => vi.restoreAllMocks());

describe('INS-07 the interior on by default; nothing of it is loaded before the click', () => {
  it('living-sun.html and styles/sun.css carry nothing of the interior', () => {
    expect(text('living-sun.html')).not.toMatch(/interior/i);
    expect(text('styles/sun.css')).not.toMatch(/interior/i);
  });

  it('the sun-app block always creates the button under the instrument list (no flag)', () => {
    const run = (search) => {
      const doc = { createElement: (tag) => el(tag) };
      const fieldset = el('fieldset');
      const instrumentList = { closest: () => fieldset };
      const make = new Function('params', 'document', 'instrumentList', 'lapse', 'selectedFrame', 'lastTransform', 'imageryTransform', 'canvas', 'view', 'layoutOptions', 'pForImage', 'rotateP', 'HV_NOMINAL_RADIUS_ARCSEC', 'signal', 'disposed', 'search', 'console',
        `${block}; return { interior };`);
      make(new URLSearchParams(search), doc, instrumentList, null, () => null, null, () => ({}), {}, {}, () => ({}), () => 0, true, 959.63, undefined, false, search, console);
      return fieldset.afterNodes || [];
    };
    expect(block).not.toMatch(/params\.get\('interior'\)/);
    for (const search of ['', '?interior=0', '?interior=1']) expect(run(search).map((n) => n.id)).toEqual(['sunInteriorEnter', 'sunInteriorNote']);
    const nodes = run('');
    expect(nodes.map((n) => n.id)).toEqual(['sunInteriorEnter', 'sunInteriorNote']);
    expect(nodes[0].textContent).toBe('Inside the Sun');
    // INS-04: without WebGL (the fake canvas has none) the button stays enabled: it opens the 2D diagram
    expect(nodes[0].disabled).not.toBe(true);
    expect(nodes[1].textContent).toBe('No WebGL here: a 2D diagram opens instead.');
  });

  it('sun-app.js adds under 40 lines, reads the view and never changes it', () => {
    const lines = block.split('\n').length - 1 + (app.match(/interior\?\.dispose\(\)/g) || []).length;
    expect(lines).toBeLessThan(40);
    expect(block).not.toMatch(/\bview\s*=|view\.(zoom|centre)\s*=|atFit\s*=|coronaOn\s*=|instrument\s*=|showRegions\s*=|showGrid\s*=|rotateP\s*=/);
    expect(block).not.toMatch(/render\(|update\(|tweenView|fitView/);
  });

  it('at page load nothing of three.js or of the interior is in the static module graph', () => {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = text(path.relative(ROOT, file));
      for (const m of src.matchAll(/^\s*import\s[^;]*?from\s*'([^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1].split('?')[0]));
      for (const m of src.matchAll(/^\s*export\s[^;]*?from\s*'([^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1].split('?')[0]));
    };
    walk(path.join(ROOT, 'src/sun/living-sun-module.js'));
    const names = [...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
    expect(names).toContain('src/sun/sun-app.js');
    expect(names.filter((n) => /three|sun-interior|sun-flight/.test(n))).toEqual([]);
    expect(app).toMatch(/await import\('\.\/sun-interior-controller\.js\?v=ins07'\)/);
    expect(app.match(/import\(/g)).toHaveLength(1);
  });
});

describe('INS-02 shells from the model', () => {
  const plan = shellPlan(model.layers());
  it('order and radii are the model\'s, no radius written by hand in the scene', () => {
    expect(plan.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    model.layers().forEach((s, i) => {
      expect(plan[i].rInner).toBe(s.rInner);
      expect(plan[i].rOuter).toBe(s.rOuter);
      expect(plan[i].provenance).toBe(s.provenance);
    });
    expect(plan[0].rOuter).toBe(data.layers.core.r);
    expect(plan[3].rInner).toBe(data.layers.convectionZoneBase.r);
    expect(sceneSrc).not.toMatch(/\b(0\.713|0\.693|0\.2555\d*|1\.003|2\.3)\b|\b1\.3\b(?!\d)/);
  });

  it('display radii: true inside, compressed and increasing outside', () => {
    expect(displayRadius(0.5)).toBe(0.5);
    expect(displayRadius(1)).toBe(1);
    expect(displayRadius(6)).toBeGreaterThan(displayRadius(2.3));
    expect(displayRadius(6)).toBeLessThan(1.5);
  });

  it('the explosion: inner shells left-down, outer right-up, the photosphere on the disc', () => {
    const layout = explodeLayout(plan);
    const d = discShellIndex(plan);
    expect(plan[d].id).toBe(5);
    expect(layout.along[d]).toBe(0);
    for (let i = 1; i < plan.length; i += 1) expect(layout.along[i]).toBeGreaterThan(layout.along[i - 1]);
    expect(layout.along[0]).toBeLessThan(0);
    expect(layout.along.at(-1)).toBeGreaterThan(0);
  });

  it('the axis is oblique, right-up: flatter on a wide screen, steeper on a phone, the order kept', () => {
    const wide = explodeAxis({ width: 1872, height: 950 });
    const tall = explodeAxis({ width: 181, height: 1600 });
    for (const a of [wide, tall]) {
      expect(a.x).toBeGreaterThan(0);
      expect(a.y).toBeGreaterThan(0);
      expect(Math.hypot(a.x, a.y)).toBeCloseTo(1, 12);
      const layout = explodeLayout(plan, a);
      expect(layout.axis).toBe(a);
      expect(layout.along[0]).toBeLessThan(0);
      expect(layout.along.at(-1)).toBeGreaterThan(0);
    }
    expect(Math.atan2(wide.y, wide.x)).toBeLessThan(Math.atan2(tall.y, tall.x));
    expect(Math.atan2(tall.y, tall.x)).toBeLessThanOrEqual((80 * Math.PI) / 180 + 1e-12);
  });

  it('labels: name, radius from the JSON, temperature, tag', () => {
    expect(plan[0].label.radius).toBe(`0–${Number(data.layers.core.r.toFixed(3))} R☉`);
    expect(plan[0].label.temperature).toBe('15.7 MK');
    expect(plan[4].label.temperature).toBe('5 772 K');
    expect(plan[5].label.temperature).toBe('~50 000 K');
    expect(plan[8].label.temperature).toBe('white light');
    expect(plan.map((s) => s.label.tag)).toEqual(['COMPUTED', 'COMPUTED', 'COMPUTED', 'COMPUTED', 'OBSERVED', 'OBSERVED', 'OBSERVED', 'OBSERVED', 'OBSERVED']);
    expect(controllerSrc).toMatch(/OBSERVED_MODE_LABEL/); // INS-03: the real images replaced the note "observed image · INS-03"
    expect(INTERIOR_HUD_TEXT).toBe('spacing not to scale · colours: temperature scale (stylisation)');
  });

  it('computed shells carry no texture (INS-03: only the observed picture, tests/ins03-sun-interior-observed.test.js)', () => {
    const computed = sceneSrc.slice(sceneSrc.indexOf('    if (s.computed) {'), sceneSrc.indexOf('// Observed: no cut.'));
    expect(computed).not.toMatch(/Texture|\bmap\s*:|\.map\s*=/);
    expect(sceneSrc).not.toMatch(/TextureLoader/);
  });
});

// CIELAB (D65) from sRGB 0..1, written here independently of the scene's OKLab code.
function cielab({ r, g, b }) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [r, g, b].map(lin);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const fn = (t) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const L = 116 * fn(Y) - 16; const a = 500 * (fn(X) - fn(Y)); const bb = 200 * (fn(Y) - fn(Z));
  return { L, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}
const hex = (h) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });

describe('INS-02b colour scale (STYLISATION, thermal, log10 T)', () => {
  const lo = Math.log10(INTERIOR_COLOUR.tMinK); const hi = Math.log10(INTERIOR_COLOUR.tMaxK);
  const temps = Array.from({ length: 200 }, (_, i) => 10 ** (lo + (i / 199) * (hi - lo)));
  it('is marked STYLISATION, spans 3 000 K .. 1.6e7 K, the blackbody colour is gone', () => {
    expect(INTERIOR_COLOUR.provenance).toBe('STYLISATION');
    expect(thermalColour(1e6).provenance).toBe('STYLISATION');
    expect([INTERIOR_COLOUR.tMinK, INTERIOR_COLOUR.tMaxK]).toEqual([3000, 1.6e7]);
    expect(INTERIOR_COLOUR.stops[0][0]).toBe(3000);
    expect(INTERIOR_COLOUR.stops.at(-1)[0]).toBe(1.6e7);
    expect(sceneSrc).not.toMatch(/function blackbody|blackbodyColour|colourBrightness/);
    expect(Object.keys(sceneExports).filter((k) => /blackbody/i.test(k))).toEqual([]);
    expect(sceneSrc).toMatch(/srgbToOklab|oklab/i);
  });
  it('CIELAB L* rises strictly on 200 points, never below 25', () => {
    const L = temps.map((t) => cielab(thermalColour(t)).L);
    for (let i = 1; i < L.length; i += 1) expect(L[i]).toBeGreaterThan(L[i - 1]);
    expect(Math.min(...L)).toBeGreaterThanOrEqual(25);
  });
  it('5 772 K is clearly orange; 15.7 MK nearly white', () => {
    // Orange range, CIELAB hue: pure red #ff0000 is at h ~40°, #ff8000 (orange) ~60°, #ffa500 ("orange", amber) ~73°,
    // yellow #ffff00 ~103°. Orange is taken as h 45°..75° (clear of red below and of amber/yellow above), and
    // "clearly" as saturated (C* >= 50) and mid-light (L* 50..75): not a brown, not a pale cream.
    expect(cielab(hex('#ff0000')).h).toBeLessThan(45);
    expect(cielab(hex('#ff8000')).h).toBeGreaterThan(45);
    expect(cielab(hex('#ff8000')).h).toBeLessThan(75);
    expect(cielab(hex('#ffff00')).h).toBeGreaterThan(75);
    const sun = cielab(thermalColour(5772));
    expect(sun.h).toBeGreaterThanOrEqual(45);
    expect(sun.h).toBeLessThanOrEqual(75);
    expect(sun.C).toBeGreaterThanOrEqual(50);
    expect(sun.L).toBeGreaterThanOrEqual(50);
    expect(sun.L).toBeLessThanOrEqual(75);
    expect(cielab(thermalColour(1.57e7)).L).toBeGreaterThanOrEqual(90);
  });
  it('is deterministic', () => {
    expect(thermalColour(2.2e6)).toEqual(thermalColour(2.2e6));
    expect(JSON.stringify(temps.map(thermalColour))).toBe(JSON.stringify(temps.map(thermalColour)));
  });
});

describe('INS-02b legend: the same colour function as the shells', () => {
  it('legendColours are thermalColour at log-spaced temperatures, ticks at their log positions', () => {
    const cols = legendColours(64);
    expect(cols[0].tK).toBeCloseTo(INTERIOR_COLOUR.tMinK, 6);
    expect(cols.at(-1).tK).toBeCloseTo(INTERIOR_COLOUR.tMaxK, 0);
    cols.forEach((c) => {
      const t = thermalColour(c.tK);
      expect([c.r, c.g, c.b]).toEqual([t.r, t.g, t.b]);
    });
    expect(LEGEND_TICKS.map(([, label]) => label)).toEqual(['5 kK', '50 kK', '1 MK', '10 MK']);
    expect(LEGEND_TICKS.map(([t]) => t)).toEqual([5e3, 5e4, 1e6, 1e7]);
    for (let i = 1; i < LEGEND_TICKS.length; i += 1) expect(scalePosition(LEGEND_TICKS[i][0])).toBeGreaterThan(scalePosition(LEGEND_TICKS[i - 1][0]));
    expect(LEGEND_TEXT).toBe('colour = temperature (log scale) · stylisation');
  });
  it('the controller paints the bar with the scene module\'s legendColours, column by column', async () => {
    const world = fakeWorld();
    const painted = [];
    const createElement = world.doc.createElement;
    world.doc.createElement = (tag) => {
      const node = createElement(tag);
      if (tag === 'canvas') {
        const ctx = { fillStyle: '', fillRect(x) { painted.push([x, ctx.fillStyle]); } };
        node.getContext = () => ctx;
      }
      return node;
    };
    const { find } = await open(world);
    const legend = find('sun-interior-legend');
    const bar = legend.children[0];
    expect(bar.className).toBe('sun-interior-legend-bar');
    const expected = legendColours(bar.width).map((c, i) => [i, `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`]);
    expect(painted.slice(0, bar.width)).toEqual(expected); // INS-05: the rotation legend (its own bar) is painted after it
    const ticks = legend.children[1].children;
    expect(ticks.map((t) => t.textContent)).toEqual(['5 kK', '50 kK', '1 MK', '10 MK']);
    ticks.forEach((t, i) => expect(t.style.cssText).toMatch(`left:${Math.round(scalePosition(LEGEND_TICKS[i][0]) * bar.width)}px`));
    expect(legend.children[2].textContent).toBe(LEGEND_TEXT);
    expect(controllerSrc).not.toMatch(/function thermalColour|#e8731c/); // no second colour function in the controller
  });
  it('on 390 x 844 the legend is narrow and the shells start below it, in the right half', async () => {
    const world = fakeWorld();
    Object.assign(world.win, { innerWidth: 390, innerHeight: 844 });
    let margins = null;
    const { find } = await open(world, { loadScene: async () => {
      const s = fakeScene().module;
      return { ...s, createSunInteriorScene: (o) => ({ ...s.createSunInteriorScene(o), setMargins(m) { margins = m; } }) };
    } });
    const bar = find('sun-interior-legend').children[0];
    expect(bar.width).toBeLessThanOrEqual(160);
    expect(margins.left).toBe(195);
    expect(margins.top).toBeGreaterThan(12 + 40 + 6 + 40); // HUD + legend
  });
});

describe('INS-02b solid cut faces', () => {
  const plan = shellPlan(model.layers());
  const profileRadii = data.profile.points.map((p) => p[0]);
  const tempAt = (r) => model.profileAt(Math.min(1, Math.max(0, r))).T;
  const computed = plan.filter((s) => s.computed);
  it('shells 1–4 are the computed ones', () => expect(computed.map((s) => s.id)).toEqual([1, 2, 3, 4]));
  for (const s of computed) {
    it(`shell ${s.id}: rings from r0 to r1, >= 64 steps, denser where T changes fast`, () => {
      const rings = cutFaceRings(s.rInner, s.rOuter, profileRadii, tempAt);
      expect(rings[0]).toBe(s.rInner);
      expect(rings.at(-1)).toBeCloseTo(s.rOuter, 12);
      expect(rings.length).toBeGreaterThanOrEqual(65);
      for (let i = 1; i < rings.length; i += 1) expect(rings[i]).toBeGreaterThan(rings[i - 1]);
      // No step lets log10 T jump by more than the refinement limit (or the step is already 1/256 of a uniform one).
      for (let i = 1; i < rings.length; i += 1) {
        const dT = Math.abs(Math.log10(tempAt(rings[i])) - Math.log10(tempAt(rings[i - 1])));
        expect(dT <= 0.02 + 1e-12 || rings[i] - rings[i - 1] <= (s.rOuter - s.rInner) / 64 / 256 + 1e-15).toBe(true);
      }
    });
    it(`shell ${s.id}: both faces are filled half annuli r0..r1 (pole to pole), not a hollow rim`, () => {
      const rings = cutFaceRings(s.rInner, s.rOuter, profileRadii, tempAt);
      for (const phi of CUT_FACES) {
        const g = cutFaceGrid(rings, phi);
        const n = g.positions.length / 3;
        expect(n).toBe(rings.length * (g.M + 1));
        expect(g.index.length).toBe((rings.length - 1) * g.M * 6); // every band between two rings is filled
        const radii = []; const ys = [];
        for (let k = 0; k < n; k += 1) {
          const [x, y, z] = g.positions.slice(3 * k, 3 * k + 3);
          radii.push(Math.hypot(x, y, z)); ys.push(y);
          // in the meridian plane of phi
          expect(Math.abs(x * Math.sin(phi) + z * Math.cos(phi))).toBeLessThan(1e-12);
        }
        expect(Math.min(...radii)).toBeCloseTo(s.rInner, 12);
        expect(Math.max(...radii)).toBeCloseTo(s.rOuter, 12);
        expect(Math.max(...ys)).toBeCloseTo(s.rOuter, 12);
        expect(Math.min(...ys)).toBeCloseTo(-s.rOuter, 12);
        // its outline: the r1 arc (and the r0 arc when r0 > 0) and the two edges along the axis
        const segs = cutFaceOutline(g).length / 6;
        expect(segs).toBe((s.rInner > 0 ? 2 : 1) * g.M + 2 * (rings.length - 1));
      }
    });
  }
  it('the scene gives each computed shell its faces and an opaque inner wall at T(r0)', () => {
    expect(sceneSrc).toMatch(/cutFaceRings\(s\.rInner, s\.rOuter, profileRadii, tempAt\)/);
    expect(sceneSrc).toMatch(/colourAt\(s\.rInner\)/);
    expect(sceneSrc).toMatch(/vertexColors: true/);
  });
  it('the controller shows the r0 / r1 marks of scene.faceMarks, each once', async () => {
    const world = fakeWorld();
    const { find } = await open(world);
    world.runFrames(4100);
    const marks = find('sun-interior-marks').children;
    expect(marks.map((m) => m.textContent)).toEqual(['0', '1']);
    expect(marks.every((m) => m.className === 'sun-interior-mark')).toBe(true);
    // the labels, marks, HUD, legend and buttons above the scene's canvas
    for (const cls of ['sun-interior-labels', 'sun-interior-marks', 'sun-interior-hud', 'sun-interior-legend', 'sun-interior-bar']) expect(find(cls).style.cssText).toMatch(/z-index:1;/);
  });
});

describe('INS-02 timing and session', () => {
  it('first entry ~4 s, the second ~1.5 s in the same session', () => {
    const storage = memoryStorage();
    const first = interiorSessionMode(storage, '');
    const second = interiorSessionMode(storage, '');
    expect([first, second]).toEqual(['full', 'short']);
    expect(storage.getItem(INTERIOR_SESSION_KEY)).toBe('1');
    const a = createInteriorTimeline({ mode: first, startedAt: 0 });
    expect(a.tick(3990).phase).toBe('enter');
    expect(a.tick(4000)).toMatchObject({ phase: 'open', t: 1 });
    const b = createInteriorTimeline({ mode: second, startedAt: 0 });
    expect(b.tick(1490).phase).toBe('enter');
    expect(b.tick(1500)).toMatchObject({ phase: 'open', t: 1 });
    expect(INTERIOR_TIMING).toMatchObject({ fullMs: 4000, shortMs: 1500, exitMs: 2000 });
    expect(interiorSessionMode(storage, '?interiorMode=full')).toBe('full');
    expect(interiorSessionMode({ getItem() { throw new Error('denied'); } }, '')).toBe('full');
    expect(interiorHold('?interiorHold=0.5')).toBe(0.5);
    expect(interiorHold('')).toBeNull();
  });

  it('the way back lasts ~2 s and Esc / Skip / Back end on the same state', () => {
    const ends = [];
    for (const how of ['back', 'escape', 'skip-in-exit', 'escape-twice']) {
      const tl = createInteriorTimeline({ mode: 'short', startedAt: 0 });
      tl.tick(1500);
      if (how === 'back') tl.back(2000);
      else tl.escape(2000);
      if (how === 'skip-in-exit') tl.skip();
      if (how === 'escape-twice') tl.escape(2100);
      if (how === 'back' || how === 'escape') { expect(tl.tick(3990).phase).toBe('exit'); tl.tick(4000); }
      ends.push(tl.state);
    }
    ends.forEach((s) => expect(s).toMatchObject({ phase: 'closed', t: 0 }));
  });
});

describe('INS-02 exact return onto the page\'s view', () => {
  const plan = shellPlan(model.layers());
  const layout = explodeLayout(plan);
  const viewport = { width: 1920, height: 1080 };
  const cases = {
    fit: { cx: 734, cy: 611, r: 301.2, pDeg: -24.31 },
    zoomedByHand: { cx: 1210.4, cy: -310.7, r: 1843.9, pDeg: 12.5 },
    coronaC2: { cx: 734, cy: 611, r: 84.3, pDeg: -24.31 },
  };
  for (const [name, disc] of Object.entries(cases)) {
    it(`t = 0 puts the photosphere exactly on the disc (${name}): scale, centre, P`, () => {
      const pose = cameraPose(0, disc, viewport, layout);
      const at = toScreen(pose, viewport, 0, 0);
      expect(Math.abs(at.x - disc.cx)).toBeLessThan(1e-9);
      expect(Math.abs(at.y - disc.cy)).toBeLessThan(1e-9);
      expect(plan[discShellIndex(plan)].dOuter * pose.k).toBe(disc.r);
      // A whole cycle (enter, open, back) ends at t = 0, i.e. on that same pose.
      const tl = createInteriorTimeline({ mode: 'full', startedAt: 0 });
      tl.tick(4000); tl.back(5000);
      const end = tl.tick(5000 + INTERIOR_TIMING.exitMs);
      expect(end).toMatchObject({ phase: 'closed', t: 0 });
      expect(cameraPose(end.t, disc, viewport, layout)).toEqual(pose);
    });
  }
  it('the roll of the shells is the page\'s P (the disc as drawn)', () => {
    expect(sceneSrc).toMatch(/setFromAxisAngle\(new THREE\.Vector3\(0, 0, 1\), \(\(disc\.pDeg \|\| 0\) \* Math\.PI\) \/ 180\)/);
    expect(block).toMatch(/pDeg: rotateP \? pForImage\(\) \?\? 0 : 0/);
  });
});

describe('INS-02 controller (fake DOM)', () => {
  it('Back, Esc and Skip all close it on the disc, with everything removed', async () => {
    for (const how of ['back', 'escape', 'skip']) {
      const world = fakeWorld();
      const { session, scene, closed, root, find } = await open(world);
      world.runFrames(1600); // first time: 4 s; run part of it
      if (how === 'back') find('sun-interior-back').fire('click');
      if (how === 'escape') world.win.fire('keydown', { key: 'Escape' });
      if (how === 'skip') { find('sun-interior-back').fire('click'); find('sun-interior-skip').fire('click'); }
      world.runFrames(2500);
      expect(closed).toEqual([how === 'skip' ? 'back' : how]);
      expect(root.removed).toBe(true);
      expect(scene.calls.disposed).toBe(1);
      expect(session.timeline.state).toMatchObject({ phase: 'closed', t: 0 });
      expect(world.win.listeners.keydown).toEqual([]);
      expect(session.reason).toBe(closed[0]);
      expect(world.pending).toBe(0);
    }
  });

  it('watchdog: no first frame within 1.5 s -> back on the disc, no console error', async () => {
    const errors = vi.spyOn(console, 'error');
    const world = fakeWorld();
    const { closed, root, note, scene } = await open(world);
    world.advance(FLIGHT_WATCHDOG.firstFrameMs - 100);
    world.tickWatchdog();
    expect(closed).toEqual([]);
    world.advance(200);
    world.tickWatchdog();
    expect(closed).toEqual(['watchdog']);
    expect(root.removed).toBe(true);
    expect(scene.calls.disposed).toBe(1);
    expect(note.textContent).toMatch(/back on the disc/);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a hidden tab is not a failure', async () => {
    const world = fakeWorld();
    const { closed } = await open(world);
    world.doc.visibilityState = 'hidden';
    world.advance(5000);
    world.tickWatchdog();
    expect(closed).toEqual([]);
    world.doc.visibilityState = 'visible';
    world.doc.fire('visibilitychange');
    world.runFrames(100);
    world.tickWatchdog();
    expect(closed).toEqual([]);
  });

  it('the HUD says the spacing and the colour scale, in at most 2 rows', async () => {
    const world = fakeWorld();
    const { find } = await open(world);
    const hud = find('sun-interior-hud');
    expect(hud.children.length).toBeLessThanOrEqual(2);
    expect(hud.children[0].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_HUD_TEXT);
  });
});
