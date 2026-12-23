// INS-05: the internal rotation (HMI inversions) in "Inside the Sun": its own colour scale, "not resolved" grey, the
// meridians at the measured rate of their latitude with the declared speed-up, the periods, and a switch that changes
// colours only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import { createInteriorFacts, periodDays } from '../src/sun/sun-interior-facts.js';
import {
  NOT_RESOLVED, NOT_RESOLVED_HEX, ROTATION_STOPS, hmiTag, meridianLongitude, meridianPlan, meridianSpeedup, periodDaysOf, rotationColour,
  rotationColourAt, rotationLegendColours, rotationScale,
} from '../src/sun/sun-interior-rotation.js';
import { INTERIOR_COLOUR, thermalColour } from '../src/sun/sun-interior-colour.js';
import * as sceneExports from '../src/sun/sun-interior-scene.js';
import { openSunInterior } from '../src/sun/sun-interior-controller.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const scale = rotationScale(data, model);
const plan = sceneExports.shellPlan(model.layers());

// CIELAB (D65) from sRGB 0..1, independent of the OKLab code.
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

describe('INS-05 rotation colours: from rotationAt, on their own scale', () => {
  it('the centre is the mean Ω of the resolved radiative interior; the span is symmetric and covers every resolved value', () => {
    let sum = 0; let n = 0;
    data.rotation.grid.r.forEach((r) => data.rotation.grid.latDeg.forEach((lat) => {
      const o = model.rotationAt(r, lat);
      if (o.valid && r >= data.rotation.validity.minR && r < data.layers.tachocline.r) { sum += o.omegaNhz; n += 1; }
    }));
    expect(scale.centreNhz).toBeCloseTo(sum / n, 9);
    expect(scale.centreNhz - scale.halfSpanNhz).toBeLessThanOrEqual(scale.minNhz);
    expect(scale.centreNhz + scale.halfSpanNhz).toBeGreaterThanOrEqual(scale.maxNhz);
    expect(scale.halfSpanNhz % 10).toBe(0);
  });
  it('every face colour is rotationColour(rotationAt(r, lat)); not resolved (r < 0.5, latitude > 75°, the whole core) is grey', () => {
    const minR = data.rotation.validity.minR; const maxLat = data.rotation.validity.maxLatDeg;
    for (let r = 0; r <= 1; r += 0.0125) {
      for (let lat = -90; lat <= 90; lat += 3.75) {
        const c = sceneExports.rotationFaceColour(model, scale, r, lat);
        const o = model.rotationAt(r, lat);
        if (r < minR || Math.abs(lat) > maxLat) expect(o.valid).toBe(false);
        if (o.valid) expect([c.r, c.g, c.b]).toEqual(['r', 'g', 'b'].map((k) => rotationColour(o.omegaNhz, scale)[k]));
        else expect(c).toBe(NOT_RESOLVED);
      }
    }
    const core = plan.find((s) => s.id === 1);
    for (let r = 0; r <= core.rOuter; r += 0.01) for (const lat of [0, 30, 60]) expect(rotationColourAt(model, scale, r, lat)).toBe(NOT_RESOLVED);
    expect(NOT_RESOLVED_HEX).toBe('#5f646b');
  });
  it('diverging and perceptual: lightness rises to a near-neutral centre from both ends, alike on both sides', () => {
    const at = (x) => cielab(rotationColour(scale.centreNhz + x * scale.halfSpanNhz, scale));
    const mid = at(0);
    expect(mid.C).toBeLessThan(3); // a neutral grey at the centre
    for (let i = 1; i <= 20; i += 1) {
      const x = i / 20;
      expect(at(x).L).toBeLessThan(at(x - 0.05).L + 1e-9);
      expect(at(-x).L).toBeLessThan(at(-x + 0.05).L + 1e-9);
      expect(Math.abs(at(x).L - at(-x).L)).toBeLessThan(15); // the ColorBrewer PRGn ends differ by ~12 L*
    }
    expect(ROTATION_STOPS.map(([x]) => x)).toEqual([-1, -0.5, 0, 0.5, 1]);
  });
  it('never mixed with the temperature scale: its hues (green, purple) are none of the thermal ones', () => {
    const thermal = INTERIOR_COLOUR.stops.map(([t]) => cielab(thermalColour(t))).filter((c) => c.C > 10).map((c) => c.h);
    const lo = Math.min(...thermal); const hi = Math.max(...thermal);
    rotationLegendColours(41, scale).filter((c) => cielab(c).C > 10).forEach((c) => {
      const h = cielab(c).h;
      expect(h < lo - 10 || h > hi + 10).toBe(true);
    });
    expect(text('src/sun/sun-interior-rotation.js')).not.toMatch(/thermalColour/);
  });
});

describe('INS-05 meridians: Ω of their latitude, the declared speed-up', () => {
  const r = 1;
  const speed = meridianSpeedup(model, r);
  it('the speed-up is computed from the equator\'s period and is the one written: "1 s = N days"', () => {
    const P = 1 / (model.rotationAt(r, 0).omegaNhz * 1e-9 * 86400);
    expect(speed.equatorPeriodDays).toBeCloseTo(P, 12);
    expect(speed.daysPerSecond).toBe(Math.round((P / 10) * 10) / 10);
    expect(speed.text).toBe(`1 s = ${speed.daysPerSecond.toFixed(1)} days`);
    // the scene moves them with that same factor
    expect(text('src/sun/sun-interior-scene.js')).toMatch(/const N = rotation\.speedup\.daysPerSecond;/);
  });
  it('a point turns at 2π Ω(lat) per second of the Sun, times N days per screen second; the equator leads the poles', () => {
    const t = 2;
    const rates = [];
    for (const lat of [0, 15, 30, 45, 60, 75]) {
      const phi = meridianLongitude(model, r, lat, 0, t, speed.daysPerSecond);
      const omega = model.rotationAt(r, lat).omegaNhz;
      expect(phi / t).toBeCloseTo(2 * Math.PI * omega * 1e-9 * speed.daysPerSecond * 86400, 9);
      rates.push(phi / t);
    }
    for (let i = 1; i < rates.length; i += 1) expect(rates[i]).toBeLessThan(rates[i - 1]);
    // the shear between the equator and 60° grows with time: the meridians deform
    const shear = (sec) => meridianLongitude(model, r, 0, 0, sec, speed.daysPerSecond) - meridianLongitude(model, r, 60, 0, sec, speed.daysPerSecond);
    expect(shear(2)).toBeCloseTo(2 * shear(1), 9);
    expect((shear(2) * 180) / Math.PI).toBeGreaterThan(5); // visible in two seconds
    expect(meridianLongitude(model, r, 80, 0, 1, speed.daysPerSecond)).toBeNull(); // not drawn where not resolved
    const m = meridianPlan(data);
    expect(Math.max(...m.lats)).toBe(data.rotation.validity.maxLatDeg);
    expect(m.phi0.length).toBeGreaterThanOrEqual(6);
  });
});

describe('INS-05 periods and the panel', () => {
  it('the period in days is 1 / (Ω · 10⁻⁹ · 86 400)', () => {
    for (const o of [325.1, 433.5, 468.4]) {
      expect(periodDaysOf(o)).toBeCloseTo(1 / (o * 1e-9 * 86400), 12);
      expect(periodDays(o)).toBe(periodDaysOf(o));
    }
  });
  it('in "Rotation" the panel gives Ω at the equator and at 60° and the periods (computed); the core: not resolved', () => {
    const facts = createInteriorFacts(data, model);
    const cz = Object.fromEntries(facts.shell(4, { rotation: true }).rows.map(([k, v]) => [k, v]));
    const s = plan.find((x) => x.id === 4);
    const r = (s.rInner + s.rOuter) / 2;
    const eq = model.rotationAt(r, 0).omegaNhz; const p60 = model.rotationAt(r, 60).omegaNhz;
    expect(cz['Ω at the equator']).toContain(`${eq.toFixed(1)} nHz · sidereal period ${(1 / (eq * 1e-9 * 86400)).toFixed(1)} days`);
    expect(cz['Ω at 60°']).toContain(`${p60.toFixed(1)} nHz · sidereal period ${(1 / (p60 * 1e-9 * 86400)).toFixed(1)} days`);
    expect(cz['Rotation source'].url).toBe(data.rotation.source.doc);
    expect(Object.fromEntries(facts.shell(1, { rotation: true }).rows).Rotation).toMatch(/^not resolved/);
    const rz = Object.fromEntries(facts.shell(2, { rotation: true }).rows);
    expect(rz['Ω at the equator']).toMatch(/middle of the resolved part/);
    expect(facts.shell(4).rows.some(([k]) => /^Ω/.test(k))).toBe(false); // only in "Rotation"
  });
  it('the tag is the JSON\'s record of the series', () => {
    const sets = data.rotation.source.setList; // INS-07: from the JSON's own list of sets
    expect(hmiTag(data)).toBe(`HMI 2D RLS inversions, ${sets[0].tStart.slice(0, 4)}–${sets.at(-1).tStart.slice(0, 4)} (${sets.length} sets)`);
  });
});

// ---- the controller (fake DOM)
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
const find = (cls, node) => (node.className === cls ? node : node.children.map((c) => find(cls, c)).find(Boolean) || null);

describe('INS-05 the switch changes colours only', () => {
  it('Temperature ↔ Rotation: setColourMode only; the layout, the margins, the discs and the way back are untouched', async () => {
    let clock = 0;
    const frames = [];
    const body = el('body'); const win = el('window'); const doc = el('document');
    Object.assign(win, {
      innerWidth: 1920, innerHeight: 1080, performance: { now: () => clock }, requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
      cancelAnimationFrame: () => {}, setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {}, console, matchMedia: () => ({ matches: false }),
    });
    Object.assign(doc, { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
    const run = (ms) => { for (let t = 0; t < ms; t += 16) { clock += 16; frames.splice(0).forEach((cb) => cb(clock)); } };
    const calls = { modes: [], margins: [], mix: [], discs: [], times: [], progress: [] };
    let options = null;
    const fake = {
      ...sceneExports,
      createSunInteriorScene: (o) => {
        options = o;
        return {
          plan, canvas: el('canvas'), bloom: false, setProgress(t) { calls.progress.push(t); }, relax() {}, setMargins(m) { calls.margins.push(JSON.stringify(m)); },
          setDisc(d) { calls.discs.push(d); }, rotateBy() {}, zoomBy() {}, resize() {}, setScaleMix(s) { calls.mix.push(s); },
          setColourMode(m) { calls.modes.push(m); }, setRotationTime(s) { calls.times.push(s); }, notResolvedPoints: () => [{ id: 1, x: 10, y: 10 }],
          shellsOnScreen: () => plan.map((s, i) => ({ id: s.id, x: 100 + 200 * i, y: 500, r: 60, visible: true, axis: { x: 0.8, y: 0.6 } })),
          faceMarks: () => [], farSides: () => [], render: () => true, dispose() {},
        };
      },
    };
    const closed = [];
    const session = await openSunInterior({
      disc: () => ({ cx: 600, cy: 500, r: 300, pDeg: 0 }), search: '', doc, win, storage: { getItem: () => null, setItem() {} }, now: () => clock,
      loadScene: async () => fake, loadData: async () => data, bloom: false, observe: () => null, onClosed: (h) => closed.push(h),
    });
    expect(options.rotation.scale.centreNhz).toBeCloseTo(scale.centreNhz, 12);
    expect(options.rotation.speedup.daysPerSecond).toBe(meridianSpeedup(model, 1).daysPerSecond);
    run(4200);
    const root = body.children[0];
    const marginsBefore = calls.margins.slice();
    const mixBefore = calls.mix.at(-1);
    find('sun-interior-mode-rotation', root).fire('click');
    run(2000);
    expect(calls.modes).toEqual(['rotation']);
    expect(root.dataset.colour).toBe('rotation');
    const hud = find('sun-interior-hud', root).children[0].children.map((c) => c.textContent).join(' ');
    expect(hud).toContain('COMPUTED');
    expect(hud).toContain(hmiTag(data));
    expect(hud).toContain(`1 s = ${options.rotation.speedup.daysPerSecond.toFixed(1)} days`);
    expect(find('sun-interior-legend-rotation', root).style.display).toBe('');
    expect(find('sun-interior-legend', root).style.display).toBe('none');
    expect(calls.times.at(-1)).toBeGreaterThan(1.9); // the meridians' clock runs
    expect(find('sun-interior-nr', root).textContent).toBe('not resolved');
    find('sun-interior-mode-temperature', root).fire('click');
    run(500);
    expect(calls.modes).toEqual(['rotation', 'temperature']);
    expect(find('sun-interior-hud', root).children[0].children.map((c) => c.textContent).join(' ')).toContain('spacing not to scale');
    expect(calls.margins).toEqual(marginsBefore); // no relayout
    expect(calls.mix.at(-1)).toBe(mixBefore);
    expect(calls.discs.length).toBe(0);
    // the way back is the same
    find('sun-interior-mode-rotation', root).fire('click');
    session.close('back');
    run(2500);
    expect(closed).toEqual(['back']);
    expect(session.timeline.state).toMatchObject({ phase: 'closed', t: 0 });
  });
});
