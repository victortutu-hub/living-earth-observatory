// INS-06: the textures of the computed shells (each driven by a quantity of the JSON, registered with a tag and a sentence)
// and the directed first entry of "Inside the Sun".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import * as sceneExports from '../src/sun/sun-interior-scene.js';
import { createTextureOverlays } from '../src/sun/sun-interior-overlays.js';
import {
  CORE_LIGHT, LIGHT_FACTORS, TEXTURE_LIGHT, MODEL_S_ALPHA, MODEL_S_G, convectionLayers, coreBrightness, createTextureRegistry, pressureScaleHeight, streakSlide,
} from '../src/sun/sun-interior-textures.js';
import {
  DOF_BUDGET_MS, DOF_SAMPLES, ENTRY, directedAppear, directedPose, directedProgress, dofVerdict, entryBlur, ignition,
} from '../src/sun/sun-interior-direction.js';
import { INTERIOR_TIMING, createInteriorTimeline, interiorSessionMode, openSunInterior } from '../src/sun/sun-interior-controller.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const layers = model.layers();
const plan = sceneExports.shellPlan(layers);
const registry = createTextureRegistry(data, model, { animated: true });
const { drive } = registry;

/** The overlays on bare meshes: three.js objects, no WebGL. */
function overlaysOf(reg, daysPerSecond = 2.6) {
  const shells = plan.slice(0, 4).map((s, index) => {
    const body = new THREE.Group();
    const mesh = () => { const m = new THREE.Mesh(new THREE.BufferGeometry()); body.add(m); return m; };
    return { plan: s, index, outer: mesh(), faces: [mesh(), mesh()] };
  });
  return createTextureOverlays({ registry: reg, shells, keep: (x) => x, daysPerSecond });
}

describe('INS-06 the registry', () => {
  it('every texture has a driver (quantity and formula), a tag and a sentence, on a computed shell', () => {
    expect(registry.entries.map((e) => [e.id, e.shell])).toEqual([
      ['core-emissivity', 1], ['isodensity-core', 1], ['isodensity-radiative', 2], ['tachocline-shear', 3], ['convection-cells', 4],
    ]);
    for (const e of registry.entries) {
      for (const s of [e.driver.quantity, e.driver.formula, e.tag, e.sentence]) expect(s.trim().length).toBeGreaterThan(5);
      expect(e.tag).toMatch(/^(COMPUTED|SIMULATED)/);
      expect(layers.find((l) => l.id === e.shell).provenance).toBe('COMPUTED');
      expect(`${e.sentence}${e.driver.formula}`).not.toMatch(/NaN|undefined|null|Infinity/);
      expect(e.sentence).not.toMatch(/magma|filament/i);
    }
  });
  it('no texture outside the registry: every overlay drawn is registered, and an unregistered one is refused', () => {
    const { list } = overlaysOf(registry);
    const drawn = new Set(list.map((o) => o.id));
    drawn.add('core-emissivity'); // the brightness of the core's own vertex colours
    expect([...drawn].sort()).toEqual(registry.entries.map((e) => e.id).sort());
    list.forEach((o) => expect(o.mesh.userData.texture).toBe(o.id));
    expect(() => registry.get('granulation')).toThrow(/not in the registry/);
    const without = { ...registry, get: (id) => { if (id === 'convection-cells') throw new Error('not in the registry'); return registry.get(id); } };
    expect(() => overlaysOf(without)).toThrow(/not in the registry/);
    // the scene asks the registry for the core's light and has no other way to a texture on shells 1-4
    expect(text('src/sun/sun-interior-scene.js')).toMatch(/textures\.get\('core-emissivity'\)/);
  });
  it('the words of the sentences: equal density, enlarged cells, the stylised motion only where it moves', () => {
    expect(registry.get('isodensity-core').sentence).toBe('Lines of equal density, every factor of 2 (Model S).');
    const cells = registry.get('convection-cells');
    expect(cells.sentence).toContain('smallest cells enlarged to stay visible');
    expect(cells.sentence).toContain('not the output of a simulation');
    expect(cells.sentence).toContain('motion stylised, not measured velocities');
    expect(cells.sentence).toContain('bright centres and dark lanes follow the observed look of granulation; the pattern itself is procedural');
    expect(cells.tag).toBe('SIMULATED · motion: STYLISATION');
    const still = createTextureRegistry(data, model, { animated: false }).get('convection-cells');
    expect(still.sentence).not.toMatch(/motion/);
    expect(still.tag).toBe('SIMULATED');
  });
});

describe('INS-06 the core: dL/dV', () => {
  const core = layers[0];
  it('largest at the centre, falling monotonically to the edge of the core, nearly nothing there', () => {
    let prev = Infinity;
    for (let r = 0; r <= core.rOuter + 1e-12; r += core.rOuter / 400) {
      const e = drive.emissivity.at(r);
      expect(e).toBeLessThan(prev);
      prev = e;
    }
    expect(drive.emissivity.relative(0)).toBe(1);
    expect(drive.emissivity.relative(core.rOuter)).toBeLessThan(0.005);
  });
  it('its integral over the core is the luminosity of the JSON (within 1 %)', () => {
    const { R_cm: R, L_erg_s: L } = data.source.modelS.globals;
    const n = 4000; const h = core.rOuter / n;
    let sum = 0;
    for (let i = 0; i < n; i += 1) { const r = (i + 0.5) * h; sum += drive.emissivity.at(r) * 4 * Math.PI * r * r * h * R ** 3; }
    expect(Math.abs(sum / L / 0.99 - 1)).toBeLessThan(0.01); // the core's edge is where L(r) = 0.99 L☉
  });
  it('the brightness drawn is linear in it', () => {
    expect(coreBrightness(drive.emissivity, 0)).toBeCloseTo(1 + CORE_LIGHT.g, 12);
    for (const r of [0.05, 0.1, 0.2]) expect((coreBrightness(drive.emissivity, r) - 1) / CORE_LIGHT.g).toBeCloseTo(drive.emissivity.relative(r), 12);
  });
});

describe('INS-06b the textures modulate the thermal light', () => {
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = (r, factor = 1) => {
    const c = sceneExports.thermalColour(model.profileAt(r).T);
    const [R, G, B] = [c.r, c.g, c.b].map((v) => Math.min(1, linear(v) * factor));
    return 0.2126 * R + 0.7152 * G + 0.0722 * B;
  };
  /** Mean luminance of the half disc of a cut face between r0 and r1 (by area). */
  const faceMean = (r0, r1, factorAt = () => 1) => {
    let sum = 0; let area = 0;
    for (let i = 0; i < 400; i += 1) { const r = r0 + ((r1 - r0) * (i + 0.5)) / 400; sum += luminance(r, factorAt(r)) * r; area += r; }
    return sum / area;
  };
  it('the core is nowhere darker than its thermal colour (INS-02b) and the brightest of the computed shells', () => {
    const core = layers[0];
    const light = (r) => coreBrightness(drive.emissivity, r);
    for (let r = 0; r <= core.rOuter; r += 0.004) expect(light(r)).toBeGreaterThanOrEqual(1);
    const mean = faceMean(0, core.rOuter, light);
    expect(mean).toBeGreaterThan(faceMean(0, core.rOuter));
    // the others with their textures: at their brightest everywhere; the streaks at the mean shear of the grid
    const shear = drive.shear.rows.reduce((a, r) => a + r.strength, 0) / drive.shear.rows.length;
    expect(mean).toBeGreaterThan(faceMean(layers[1].rInner, layers[1].rOuter, () => LIGHT_FACTORS.line));
    expect(mean).toBeGreaterThan(faceMean(layers[2].rInner, layers[2].rOuter, () => 1 + TEXTURE_LIGHT.streak.lift * shear));
    expect(mean).toBeGreaterThan(faceMean(layers[3].rInner, layers[3].rOuter, () => LIGHT_FACTORS.cellCentre));
  });
  it('lines and streaks are brighter than what is under them; only the lanes are darker, by at most 35 %', () => {
    expect(TEXTURE_LIGHT.line).toEqual({ lift: 0.15, opacity: 0.3 });
    expect(LIGHT_FACTORS.line).toBeGreaterThan(1);
    expect(LIGHT_FACTORS.streak).toBeGreaterThan(1);
    expect(LIGHT_FACTORS.cellCentre).toBeGreaterThan(1);
    expect(LIGHT_FACTORS.cellLane).toBeGreaterThanOrEqual(0.65);
    expect(LIGHT_FACTORS.cellLane).toBeLessThanOrEqual(0.75);
    expect(Math.max(...Object.values(LIGHT_FACTORS))).toBeLessThanOrEqual(2); // what the blending can carry
  });
  it('no texture has a colour: one factor for the three channels, multiplied into the surface, its alpha kept', () => {
    for (const { material: m } of overlaysOf(registry).list) {
      expect([m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha]).toEqual([THREE.CustomBlending, THREE.DstColorFactor, THREE.SrcColorFactor, THREE.ZeroFactor, THREE.OneFactor]);
      expect(Object.values(m.uniforms).some((u) => u.value?.isColor)).toBe(false);
      expect(m.fragmentShader.match(/gl_FragColor/g)).toHaveLength(1);
      expect(m.fragmentShader).toMatch(/gl_FragColor = vec4\(vec3\(/);
    }
  });
});

describe('INS-06 lines of equal density', () => {
  it('ρ at each line is ρ_c / 2^k (relative tolerance 1e-6), none is missing down to the tachocline', () => {
    const centre = model.profileAt(0).rho;
    drive.rings.forEach((ring, i) => {
      expect(ring.k).toBe(i + 1);
      expect(Math.abs(model.profileAt(ring.r).rho / (centre / 2 ** ring.k) - 1)).toBeLessThan(1e-6);
    });
    expect(model.profileAt(layers[1].rOuter).rho).toBeGreaterThan(centre / 2 ** (drive.rings.length + 1));
    const drawn = overlaysOf(registry).list.filter((o) => /^isodensity/.test(o.id) && o.mesh).map((o) => [...o.material.uniforms.uRings.value].slice(0, o.material.uniforms.uCount.value));
    expect([...drawn[0], ...drawn[2]].map((r) => Number(r.toFixed(5)))).toEqual(drive.rings.map((x) => Number(x.r.toFixed(5))));
  });
});

describe('INS-06 the tachocline: streaks as strong as |∂Ω/∂r|', () => {
  it('the strength is proportional to |Ω(0.713) − Ω(0.693)| at the tested latitudes; none where not resolved', () => {
    const t = layers[2];
    const gradient = (lat) => Math.abs(model.rotationAt(t.rOuter, lat).omegaNhz - model.rotationAt(t.rInner, lat).omegaNhz) / (t.rOuter - t.rInner);
    const strength = (lat) => drive.shear.rows.find((r) => r.lat === lat).strength;
    const k = strength(0) / gradient(0);
    for (const lat of [15, 30, 45, 60, 75]) expect(strength(lat) / gradient(lat)).toBeCloseTo(k, 12);
    expect(Math.max(...drive.shear.rows.map((r) => r.strength))).toBe(1);
    for (const lat of [80, 85, 90]) expect(strength(lat)).toBe(0);
    const streaks = overlaysOf(registry).list.find((o) => o.id === 'tachocline-shear');
    drive.shear.rows.forEach((r, i) => expect(streaks.material.uniforms.uStrength.value[i]).toBeCloseTo(r.strength, 6));
  });
  it('in "Rotation" they slide by the difference of rotation, at the HUD\'s own speed-up', () => {
    const o = overlaysOf(registry, 2.6);
    o.setSlide(3);
    const { value } = o.list.find((x) => x.id === 'tachocline-shear').material.uniforms.uSlide;
    const row = drive.shear.rows[0];
    expect(value[0]).toBeCloseTo(2 * Math.PI * row.deltaNhz * 1e-9 * 3 * 2.6 * 86400, 6);
    expect(Math.sign(value[0])).toBe(1); // the equator: faster above
    expect(Math.sign(value[12])).toBe(-1); // 60°: slower above
    expect(streakSlide(row.deltaNhz, 6, 2.6)).toBeCloseTo(2 * streakSlide(row.deltaNhz, 3, 2.6), 12);
  });
});

describe('INS-06 the convection zone: cells of size α H_p', () => {
  it('H_p = P / (ρ g), g = G m / r², at three points of the JSON', () => {
    const { M_g: M, R_cm: R } = data.source.modelS.globals;
    for (const want of [0.75, 0.85, 0.95]) {
      const p = data.profile.points.reduce((a, b) => (Math.abs(b[0] - want) < Math.abs(a[0] - want) ? b : a));
      const g = (6.67232e-8 * p[5] * M) / (p[0] * R) ** 2;
      expect(pressureScaleHeight(data, model, p[0]) / (p[3] / (p[2] * g))).toBeCloseTo(1, 9);
      expect(drive.cellSizeAt(p[0])).toBeCloseTo((1.990493515 * p[3]) / (p[2] * g) / R, 9);
    }
    expect([MODEL_S_ALPHA, MODEL_S_G]).toEqual([1.990493515, 6.67232e-8]);
  });
  it('G and the JSON agree with hydrostatic equilibrium: dP/dr = −ρ g (within 2 %, mid convection zone)', () => {
    const R = data.source.modelS.globals.R_cm;
    const h = 0.01;
    const dlnP = (Math.log(model.profileAt(0.86).P) - Math.log(model.profileAt(0.84).P)) / (2 * h * R);
    expect(-1 / dlnP / pressureScaleHeight(data, model, 0.85)).toBeGreaterThan(0.98);
    expect(-1 / dlnP / pressureScaleHeight(data, model, 0.85)).toBeLessThan(1.02);
  });
  it('the layers fill the zone, larger in depth; below the smallest visible size they are enlarged to it', () => {
    const cz = layers[3];
    for (const min of [0.02, 0.05, 0.12]) {
      const cells = convectionLayers(drive.cellSizeAt, cz.rInner, cz.rOuter, min);
      expect(cells[0].r0).toBe(cz.rInner);
      expect(cells.at(-1).r1).toBe(cz.rOuter);
      cells.slice(1).forEach((c, i) => expect(c.r0).toBe(cells[i].r1));
      for (const c of cells.slice(0, -1)) {
        if (c.enlarged) expect(c.size).toBe(min);
        else expect(c.size / drive.cellSizeAt((c.r0 + c.r1) / 2)).toBeCloseTo(1, 3);
      }
      for (let i = 1; i < cells.length - 1; i += 1) expect(cells[i].size).toBeLessThanOrEqual(cells[i - 1].size);
      expect(cells.at(-1).enlarged).toBe(true);
    }
  });
});

describe('INS-06 the directed entry', () => {
  const n = plan.length;
  it('4 s the first time, 1.5 s after', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect([1, 2].map(() => createInteriorTimeline({ mode: interiorSessionMode(storage) }).state.enterMs)).toEqual([4000, 1500]);
    expect(INTERIOR_TIMING).toMatchObject({ fullMs: 4000, shortMs: 1500 });
  });
  it('the core lights up first, then the shells open from the inside out with equal delays', () => {
    const startOf = (i) => { for (let t = 0; t <= 1; t += 0.0005) if (directedProgress(t, i, n) > 1e-6) return t; return null; };
    const starts = plan.map((_, i) => startOf(i));
    for (let t = 0; t < starts[0]; t += 0.01) plan.forEach((_, i) => expect(directedProgress(t, i, n)).toBeLessThanOrEqual(1e-6));
    expect(ignition(starts[0])).toBeGreaterThan(0.99);
    const gaps = starts.slice(1).map((s, i) => s - starts[i]);
    gaps.forEach((g) => { expect(g).toBeGreaterThan(0); expect(Math.abs(g - gaps[0])).toBeLessThan(0.0011); });
  });
  it('it starts on the page\'s disc and ends on the plain view exactly, with no blur at either end', () => {
    const viewport = { width: 1920, height: 1080 };
    const disc = { cx: 734, cy: 611, r: 301.2, pDeg: -24 };
    const layout = sceneExports.explodeLayout(plan);
    const plain = (t) => sceneExports.cameraPose(t, disc, viewport, layout);
    expect(directedPose(0, plain)).toEqual(plain(0));
    expect(directedPose(1, plain)).toEqual(plain(1));
    expect(directedPose(0.2, plain).k).toBeGreaterThan(plain(0).k * 1.1); // the dolly in
    const at = sceneExports.toScreen(directedPose(0.15, plain), viewport, 0, 0); // about the disc's own centre
    expect(at.x).toBeCloseTo(disc.cx, 6); expect(at.y).toBeCloseTo(disc.cy, 6);
    const d = sceneExports.discShellIndex(plan);
    plan.forEach((_, i) => {
      expect(directedAppear(0, i, n, d, 0)).toBe(0);
      expect(directedAppear(1, i, n, d, 1)).toBe(1);
      expect([entryBlur(0, i, n), entryBlur(1, i, n)]).toEqual([0, 0]);
    });
    expect(Math.max(...plan.map((_, i) => entryBlur(0.6, i, n)))).toBeGreaterThan(0.3);
  });
  it('no shell leaves the frame while they open, on a desktop or a phone', () => {
    for (const [viewport, disc] of [[{ width: 1920, height: 1080 }, { cx: 747, cy: 650, r: 305 }], [{ width: 390, height: 844 }, { cx: 195, cy: 330, r: 150 }]]) {
      const layout = sceneExports.explodeLayout(plan, sceneExports.explodeAxis({ width: viewport.width - 48, height: viewport.height - 128 }));
      for (let t = ENTRY.openFrom; t <= 1; t += 0.01) {
        const pose = directedPose(t, (u) => sceneExports.cameraPose(u, disc, viewport, layout));
        plan.forEach((s, i) => {
          const u = directedProgress(t, i, n);
          if (u < 0.02) return;
          const at = sceneExports.toScreen(pose, viewport, layout.along[i] * u * layout.axis.x, layout.along[i] * u * layout.axis.y);
          const r = s.dOuter * pose.k;
          expect(Math.min(at.x - r, viewport.width - at.x - r, at.y - r, viewport.height - at.y - r)).toBeGreaterThanOrEqual(-1);
        });
      }
    }
  });
  it('the depth of field is kept only under 2 ms measured', () => {
    expect(DOF_BUDGET_MS).toBe(2);
    expect(dofVerdict(Array(DOF_SAMPLES - 1).fill(0.1))).toBeNull();
    expect(dofVerdict(Array(DOF_SAMPLES).fill(0.4))).toEqual({ ms: 0.4, keep: true });
    expect(dofVerdict(Array(DOF_SAMPLES).fill(2.5))).toEqual({ ms: 2.5, keep: false });
  });
});

// ---- the controller (fake DOM)
function el(tag) {
  const node = {
    tag, children: [], style: {}, dataset: {}, attrs: {}, listeners: {}, hidden: false, textContent: '', className: '', parent: null,
    append(...items) { items.forEach((c) => { c.parent = node; node.children.push(c); }); },
    remove() { node.removed = true; },
    setAttribute(k, v) { node.attrs[k] = v; },
    addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { node.listeners[type] = (node.listeners[type] || []).filter((f) => f !== fn); },
    fire(type, event = {}) { (node.listeners[type] || []).slice().forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, target: node, ...event })); },
    focus() {}, setPointerCapture() {}, getContext: () => null,
  };
  return node;
}
const all = (cls, node) => [...(node.className === cls ? [node] : []), ...node.children.flatMap((c) => all(cls, c))];
const words = (node) => [node.textContent, ...node.children.map(words)].join(' ');

async function open({ bloom, search = '' }) {
  let clock = 0; const frames = []; const calls = { directed: [], time: 0 };
  const win = Object.assign(el('window'), {
    innerWidth: 1920, innerHeight: 1080, requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; }, cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, console, matchMedia: () => ({ matches: false }),
  });
  const body = el('body');
  const doc = Object.assign(el('document'), { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
  let options = null;
  const scene = {
    plan, canvas: el('canvas'), bloom, dof: null, setProgress() {}, relax() {}, setMargins() {}, setDisc() {}, rotateBy() {}, zoomBy() {}, resize() {},
    setDirected(v) { calls.directed.push(v); }, setTextureTime() { calls.time += 1; },
    shellsOnScreen: () => plan.map((s, i) => ({ id: s.id, x: 100 + 200 * i, y: 500, r: 60, visible: true, axis: { x: 0.8, y: 0.6 } })), render: () => true, dispose() {},
  };
  const session = await openSunInterior({
    disc: () => ({ cx: 600, cy: 500, r: 300, pDeg: 0 }), search, doc, win, storage: { getItem: () => null, setItem() {} }, now: () => clock, bloom, observe: () => null,
    loadData: async () => data, loadScene: async () => ({ ...sceneExports, createSunInteriorScene: (o) => { options = o; return scene; } }),
  });
  const run = (ms) => { for (let t = 0; t < ms; t += 16) { clock += 16; frames.splice(0).forEach((cb) => cb(clock)); } };
  return { session, calls, run, options, root: body.children[0] };
}

describe('INS-06 in the controller', () => {
  it('the panel shows the sentence, the tag and the driver of every texture of the shell', async () => {
    const { run, root } = await open({ bloom: true });
    run(4200);
    for (const s of plan.slice(0, 5)) {
      const x = 100 + 200 * (s.id - 1);
      root.fire('pointerdown', { target: root, pointerId: s.id, clientX: x, clientY: 500 });
      root.fire('pointerup', { target: root, pointerId: s.id, clientX: x, clientY: 500 });
      const blocks = all('sun-interior-texture', root);
      const expected = registry.entries.filter((e) => e.shell === s.id);
      expect(blocks.map((b) => b.dataset.texture)).toEqual(expected.map((e) => e.id));
      expected.forEach((e, i) => [e.sentence, e.tag, e.driver.formula].forEach((t) => expect(words(blocks[i])).toContain(t)));
    }
  });
  it('desktop: directed first entry, moving cells, marked as stylised; the short entry is not directed', async () => {
    const a = await open({ bloom: true });
    expect(a.calls.directed).toEqual([true]);
    expect(a.options.textures.get('convection-cells').tag).toMatch(/STYLISATION/);
    a.run(4200);
    expect(a.calls.directed).toEqual([true, false]); // open: the way back is the plain one
    expect(a.calls.time).toBeGreaterThan(100);
    expect(all('sun-interior-cells-note', a.root).map((x) => x.textContent)).toEqual(['cells: motion stylised, not measured velocities']);
    const b = await open({ bloom: true, search: '?interiorMode=short' });
    expect(b.calls.directed).toEqual([false]);
  });
  it('phones and modest devices: still cells, no bloom, and nothing said about a motion', async () => {
    const { run, calls, root, options } = await open({ bloom: false });
    run(4200);
    expect(calls.time).toBe(0);
    expect(options.bloom).toBe(false); // the depth of field lives in the bloom pipeline: neither is made
    expect(root.dataset.cells).toBe('still');
    expect(all('sun-interior-cells-note', root)).toEqual([]);
  });
  it('the page without the flag: sun-app.js still loads nothing of it', () => {
    const app = text('src/sun/sun-app.js');
    expect(app).not.toMatch(/sun-interior-(textures|overlays|direction)/);
    expect(text('src/sun/sun-interior-textures.js')).not.toMatch(/three\.module|https?:\/\//);
    expect(text('src/sun/sun-interior-direction.js')).not.toMatch(/^import /m);
  });
});
