// INS-03: the observed shells of "Inside the Sun" wear the page's own images, laid on honestly: the disc on the
// hemisphere facing the Earth (inverse orthographic projection, the geometry of each image's own header), the corona
// beyond the limb and LASCO C2 as flat rings in the plane of the sky. Only the computed shells are cut; the marks of the
// cut are not doubled; the images come through the proxy only and a missing one never holds the scene.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import { COMPUTED_TILT, FACE_SHADE, MARK_FACE, cutEdgeSegments, shellPlan, tickPlan } from '../src/sun/sun-interior-scene.js';
import * as sceneExports from '../src/sun/sun-interior-scene.js';
import {
  FAR_SIDE_NOTE, OBSERVED_MODE_LABEL, OBSERVED_SHELLS, discToSphere, discUv, observedResolution, sphereToDisc, tilePictureGeometry,
} from '../src/sun/sun-interior-projection.js';
import { createObservedLoader, observedLine, pageScene, shellInstrument } from '../src/sun/sun-interior-observed.js';
import { INTERIOR_OBSERVED_NOTE, openSunInterior } from '../src/sun/sun-interior-controller.js';
import { createHelioviewerClient } from '../src/sun/helioviewer-client.js';
import { imageFrameFromHeader } from '../src/sun/sun-imagery-geometry.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const plan = shellPlan(model.layers());
const sceneSrc = text('src/sun/sun-interior-scene.js');
const observedSrc = text('src/sun/sun-interior-observed.js');
const BASE = 'http://127.0.0.1:8798';

describe('INS-03 inverse orthographic projection', () => {
  it('the disc centre is the sub-observer point (B0, L0); the west limb is 90 deg west of it', () => {
    const c = discToSphere(0, 0, { b0Deg: 7, l0Deg: 100 });
    expect(c.latDeg).toBeCloseTo(7, 10);
    expect(c.lonDeg).toBeCloseTo(100, 10);
    expect(c.z).toBeCloseTo(1, 12);
    const limb = discToSphere(1, 0, { b0Deg: 0, l0Deg: 100 });
    expect(limb.latDeg).toBeCloseTo(0, 10);
    expect(limb.lonDeg).toBeCloseTo(190, 10);
    expect(limb.z).toBeCloseTo(0, 6);
    const north = discToSphere(0, 1, { b0Deg: 0, l0Deg: 100 });
    expect(north.latDeg).toBeCloseTo(90, 6);
    expect(discToSphere(0.8, 0.7, {})).toBeNull(); // outside the disc: nothing on the sphere
  });

  it('a point at 45 deg on the disc with P = 30 deg goes where expected, and back', () => {
    const view = { b0Deg: 7, l0Deg: 100, pDeg: 30 };
    const u = Math.SQRT1_2 * 0.8; const v = Math.SQRT1_2 * 0.8; // 0.8 R from the centre, at 45 deg
    const p = discToSphere(u, v, view);
    // Independent of the formula: depth sqrt(1 - 0.8^2) = 0.6; the image turned back by P puts the point at 45 - 30 = 15 deg.
    expect(p.z).toBeCloseTo(0.6, 12);
    expect((Math.atan2(p.y, p.x) * 180) / Math.PI).toBeCloseTo(15, 10);
    expect(p.latDeg).toBeCloseTo(16.178663675737347, 9);
    expect(p.lonDeg).toBeCloseTo(153.57212730512381, 9);
    const back = sphereToDisc(p.latDeg, p.lonDeg, view);
    expect(back.visible).toBe(true);
    expect(back.u).toBeCloseTo(u, 12);
    expect(back.v).toBeCloseTo(v, 12);
    // A point of the far side projects behind the disc.
    expect(sphereToDisc(0, 100 + 180, view).visible).toBe(false);
  });

  it('disc points land on the pixels of the image given by its own header geometry', () => {
    const geo = { size: 1024, cx: 520, cy: 500, r: 400 };
    expect(discUv(0, 0, geo)).toEqual([520 / 1024, 1 - 500 / 1024]);
    expect(discUv(1, 0, geo)[0]).toBeCloseTo(920 / 1024, 12); // west limb: right
    expect(discUv(0, 1, geo)[1]).toBeCloseTo(1 - 100 / 1024, 12); // north: up
    // Tiles x, y in {-1, 0} around the reference pixel: the picture's middle is the reference pixel; a 512 px picture is
    // the middle of the same 4 tiles.
    const frame = { centre: { x: 12, y: -24 }, radius: 960 };
    expect(tilePictureGeometry(frame, 2.4, 1024)).toMatchObject({ cx: 512 + 5, cy: 512 - 10, r: 400, crop: 0 });
    expect(tilePictureGeometry(frame, 4.8, 512)).toMatchObject({ cx: 256 + 2.5, cy: 256 - 5, r: 200, crop: 256 });
    expect(observedResolution({ compact: false })).toEqual({ scale: 2.4, size: 1024 });
    expect(observedResolution({ compact: true })).toEqual({ scale: 4.8, size: 512 });
  });
});

describe('INS-03 what each observed shell is', () => {
  it('5 and 6 on the sphere, 7 and 8 on the sphere with an off-limb ring, 9 a flat ring only', () => {
    expect(plan.map((s) => [s.id, s.observed])).toEqual([[1, null], [2, null], [3, null], [4, null], [5, 'sphere'], [6, 'sphere'], [7, 'sphere+ring'], [8, 'sphere+ring'], [9, 'ring']]);
    expect([5, 6, 7, 8, 9].map((id) => shellInstrument(id).key)).toEqual(['hmiContinuum', 'aia304', 'aia171', 'aia193', 'lascoC2']);
    expect(OBSERVED_MODE_LABEL).toEqual({ sphere: 'Earth view, projected on the sphere', 'sphere+ring': 'on-disc projected, off-limb in the plane of the sky', ring: 'plane of the sky' });
    expect(FAR_SIDE_NOTE).toBe('far side · not observed');
    expect(Object.keys(OBSERVED_SHELLS).map(Number)).toEqual([5, 6, 7, 8, 9]);
  });
  it('shells 5-9 are not cut, 1-4 are', () => {
    expect(plan.map((s) => s.cut)).toEqual([true, true, true, true, false, false, false, false, false]);
    // The scene: the cut sphere only in the computed branch; observed spheres are two whole hemispheres; 9 has no sphere.
    const observedBranch = sceneSrc.slice(sceneSrc.indexOf('// Observed: no cut.'), sceneSrc.indexOf('return sh;\n  });'));
    expect(observedBranch).not.toMatch(/PHI_CUT/);
    expect(observedBranch).toMatch(/SphereGeometry\(sh\.sphereRadius, 64, 48, Math\.PI, Math\.PI\)/);
    expect(observedBranch).toMatch(/SphereGeometry\(sh\.sphereRadius, 64, 48, 0, Math\.PI\)/);
    expect(observedBranch).toMatch(/if \(s\.observed !== 'ring'\)/);
    expect(observedBranch).toMatch(/RingGeometry/);
  });
  it('shells 7 and 8 keep their image beyond the limb in its own scale; the row makes room for it', () => {
    expect(plan[6].dExtent).toBe(plan[6].rOuter);
    expect(plan[7].dExtent).toBe(plan[7].rOuter);
    expect(plan[4].dExtent).toBe(plan[4].dOuter);
    expect(plan[8].dExtent).toBe(plan[8].dOuter);
  });
  it('the only texture of the scene is the observed picture (setObserved); the computed shells have none', () => {
    expect(sceneSrc.match(/new THREE\.\w*Texture\b/g)).toEqual(['new THREE.CanvasTexture']);
    expect(sceneSrc).not.toMatch(/TextureLoader/);
    const setObserved = sceneSrc.slice(sceneSrc.indexOf('    setObserved(id, result) {'), sceneSrc.indexOf('    /** The photosphere shell on screen'));
    expect(setObserved).toMatch(/new THREE\.CanvasTexture/);
    expect(setObserved).toMatch(/if \(!sh\?\.plan\.observed/);
  });
});

// ---- a fake Helioviewer behind the real client: every URL recorded
function fakeHelioviewer({ headers, closest, failTiles = new Set(), failClosest = new Set() }) {
  const urls = [];
  const store = { get: async () => null, set: async () => {}, listPrefix: async () => [], remove: async () => {} };
  const fetchJson = async (key, url) => {
    urls.push(url);
    const q = new URL(url).searchParams;
    if (url.includes('/closest-image')) {
      const sourceId = Number(q.get('sourceId'));
      if (failClosest.has(sourceId)) throw new Error('HTTP 503');
      return { data: { data: closest[sourceId], proxyStatus: 'live' }, state: 'LIVE' };
    }
    if (url.includes('/image-header')) return { data: { data: headers[q.get('id')], proxyStatus: 'live' }, state: 'LIVE' };
    throw new Error(`unexpected ${url}`);
  };
  const fetchBlob = async (key, url) => {
    urls.push(url);
    if (failTiles.has(new URL(url).searchParams.get('id'))) throw new Error('HTTP 404');
    return { data: { tile: url }, state: 'LIVE' };
  };
  const client = createHelioviewerClient({ base: BASE, fetchJson, fetchBlob, cache: store });
  return { client, urls };
}
const sdoHeader = (crpix, rsun, date) => ({ keywords: { 'DATE-OBS': date, CDELT1: 0.6, CDELT2: 0.6, CRPIX1: crpix, CRPIX2: crpix, CRVAL1: 0, CRVAL2: 0, RSUN_OBS: rsun, DSUN_OBS: 1.47e11, CRLN_OBS: 120, CRLT_OBS: -1.2, CROTA2: 0 } });
const record = (id, observedAt) => ({ id: String(id), observedAt, scale: 0.6, refPixelX: 2048.5, refPixelY: 2048.5 });
const c2Header = { keywords: { DATE_OBS: '2026/12/11', TIME_OBS: '12:00:07.5', NAXIS1: 1024, NAXIS2: 1024, CDELT1: 11.9, CDELT2: 11.9, CRPIX1: 515, CRPIX2: 506, HV_ROCC_INNER: 2.15, HV_ROCC_OUTER: 6.2 } };
function fakeCanvas(size) {
  const drawn = [];
  return { width: size, height: size, drawn, getContext: () => ({ drawImage: (b, x, y) => drawn.push([b.tile, x, y]) }) };
}
const decode = async (blob) => ({ ...blob, close() {} });
const SCENE = { sceneMs: Date.parse('2026-12-11T13:36:00Z'), followNow: false };

describe('INS-03 loading the images', () => {
  const headers = { 18: sdoHeader(2050, 960, '2026-12-11T13:20:07.4'), 13: sdoHeader(2046, 962, '2026-12-11T13:35:53.1'), 10: sdoHeader(2049, 961, '2026-12-11T13:35:57.3'), 11: sdoHeader(2052, 963, '2026-12-11T13:36:04.8'), 4: c2Header };
  const closest = { 18: record(18, '2026-12-11T13:20:07Z'), 13: record(13, '2026-12-11T13:35:53Z'), 10: record(10, '2026-12-11T13:35:57Z'), 11: record(11, '2026-12-11T13:36:04Z'), 4: { id: '4', observedAt: '2026-12-11T12:00:07Z' } };

  it('shells 5-8 use the geometry of their own image header, not a common one', async () => {
    const { client } = fakeHelioviewer({ headers, closest });
    const loader = createObservedLoader({ client, scene: SCENE, compact: false, makeCanvas: fakeCanvas, decode });
    const results = await Promise.all([5, 6, 7, 8].map((id) => loader.load(id)));
    results.forEach((r) => expect(r.status).toBe('ready'));
    const sourceOf = { 5: 18, 6: 13, 7: 10, 8: 11 };
    for (const r of results) {
      const own = imageFrameFromHeader(closest[sourceOf[r.id]], headers[sourceOf[r.id]]);
      expect(r.frame).toEqual(own);
      expect(r.geo).toEqual(tilePictureGeometry(own, 2.4, 1024));
      expect(r.canvas.drawn).toHaveLength(4);
    }
    expect(new Set(results.map((r) => `${r.geo.cx},${r.geo.cy},${r.geo.r}`)).size).toBe(4);
    expect(results.map((r) => r.observedAt)).toEqual(['2026-12-11T13:20:07.400Z', '2026-12-11T13:35:53.100Z', '2026-12-11T13:35:57.300Z', '2026-12-11T13:36:04.800Z']);
  });

  it('every request goes to the proxy (closest-image, image-header, tiles), 1024 px on a desktop, 512 px on a phone', async () => {
    for (const compact of [false, true]) {
      const { client, urls } = fakeHelioviewer({ headers, closest });
      const loader = createObservedLoader({ client, scene: SCENE, compact, makeCanvas: fakeCanvas, decode });
      const results = await Promise.all(loader.ids.map((id) => loader.load(id)));
      expect(results.map((r) => r.status)).toEqual(['ready', 'ready', 'ready', 'ready', 'ready']);
      expect(urls.length).toBe(5 * 6);
      urls.forEach((u) => expect(u.startsWith(`${BASE}/helioviewer/`)).toBe(true));
      const tiles = urls.filter((u) => u.includes('/tile?'));
      expect(tiles.filter((u) => u.includes('scale=11.9'))).toHaveLength(4);
      expect(tiles.filter((u) => u.includes(`scale=${compact ? 4.8 : 2.4}`))).toHaveLength(16);
      expect(results[0].canvas.width).toBe(compact ? 512 : 1024);
      expect(results[4].canvas.width).toBe(1024);
    }
    expect(observedSrc).not.toMatch(/\bfetch\(|XMLHttpRequest|api\.helioviewer/);
  });

  it('the page\'s cached record is used first: no closest-image request when the page holds it', async () => {
    const { client, urls } = fakeHelioviewer({ headers, closest });
    const cachedClient = { ...client, cachedClosest: async (sourceId) => closest[sourceId] };
    const loader = createObservedLoader({ client: cachedClient, scene: SCENE, compact: false, makeCanvas: fakeCanvas, decode });
    await loader.load(7);
    expect(urls.filter((u) => u.includes('closest-image'))).toEqual([]);
  });

  it('a missing image leaves its shell "not loaded", the others go on', async () => {
    const { client } = fakeHelioviewer({ headers, closest, failClosest: new Set([13]), failTiles: new Set(['10']) });
    const loader = createObservedLoader({ client, scene: SCENE, compact: false, makeCanvas: fakeCanvas, decode });
    const results = await Promise.all(loader.ids.map((id) => loader.load(id)));
    expect(results.map((r) => r.status)).toEqual(['ready', 'not loaded', 'not loaded', 'ready', 'ready']);
    expect(observedLine(results[1], { ...SCENE, now: 0 })).toBe('AIA 304 Å · not loaded');
  });

  it('C2: drawn within 3 h of the scene time; farther, a plain ring with the date of the latest image, nothing more asked', async () => {
    const near = fakeHelioviewer({ headers, closest });
    const ok = await createObservedLoader({ client: near.client, scene: SCENE, compact: false, makeCanvas: fakeCanvas, decode }).load(9);
    expect(ok.status).toBe('ready');
    expect(ok.geo.size).toBe(1024);
    const far = fakeHelioviewer({ headers, closest: { ...closest, 4: { id: '4', observedAt: '2026-12-07T08:12:00Z' } } });
    const loader = createObservedLoader({ client: far.client, scene: SCENE, compact: false, makeCanvas: fakeCanvas, decode });
    const result = await loader.load(9);
    expect(result).toEqual({ id: 9, status: 'far', observedAt: '2026-12-07T08:12:00Z' });
    expect(far.urls.filter((u) => !u.includes('closest-image'))).toEqual([]);
    expect(observedLine(result, SCENE)).toBe('LASCO C2: none within 3 h of the scene time · latest at Helioviewer 2026-12-07 08:12 UTC');
  });

  it('each shell says its instrument, observation time and age, as the page\'s instrument list', () => {
    const line = observedLine({ id: 5, status: 'ready', observedAt: '2026-12-11T13:20:07.400Z' }, SCENE);
    expect(line).toBe('HMI Continuum · 13:20:07 UTC · observed 16 min before the scene time');
    expect(pageScene({ getElementById: (id) => (id === 'sunTime' ? { value: '2026-12-11 13:36 UTC' } : { getAttribute: () => 'false' }) })).toEqual({ sceneMs: SCENE.sceneMs, followNow: false });
    expect(pageScene({ getElementById: (id) => (id === 'sunTime' ? { value: '2026-12-11 13:36 UTC' } : { getAttribute: () => 'true' }) }, 42)).toEqual({ sceneMs: 42, followNow: true });
  });
});

describe('INS-03 the cut reads as a cut', () => {
  it('two faces shaded differently, the edge where they meet drawn, an oblique view', () => {
    expect(FACE_SHADE[0]).toBeCloseTo(0.88, 12);
    expect(FACE_SHADE[1]).toBe(1);
    expect(cutEdgeSegments(0.713, 1)).toEqual([0, 0.713, 0, 0, 1, 0, 0, -0.713, 0, 0, -1, 0]);
    expect(cutEdgeSegments(0, 0.25)).toEqual([0, -0.25, 0, 0, 0.25, 0]);
    // The gap's bisector (1, 0, 1)/sqrt 2 after the yaw: neither towards the viewer nor across.
    const a = COMPUTED_TILT.y;
    const bx = Math.SQRT1_2 * (Math.cos(a) + Math.sin(a)); const bz = Math.SQRT1_2 * (Math.cos(a) - Math.sin(a));
    const off = (Math.atan2(bx, bz) * 180) / Math.PI;
    expect(Math.abs(off)).toBeGreaterThan(10);
    expect(Math.abs(off)).toBeLessThan(35);
    expect(COMPUTED_TILT.x).toBeGreaterThan(0.3); // seen from above
    expect(MARK_FACE).toBe(1);
  });
  it('marks: one per edge, never twice on a shell; a shared radius once, on the outer shell', () => {
    const ticks = tickPlan(plan);
    const values = ticks.map((t) => t.r);
    expect(new Set(values).size).toBe(values.length);
    for (const id of [1, 2, 3, 4]) {
      const own = ticks.filter((t) => t.id === id);
      expect(new Set(own.map((t) => t.r)).size).toBe(own.length);
      expect(own.length).toBeLessThanOrEqual(2);
    }
    const byShell = Object.fromEntries([1, 2, 3, 4].map((id) => [id, ticks.filter((t) => t.id === id).map((t) => t.r)]));
    expect(byShell).toEqual({ 1: [0], 2: [plan[1].rInner], 3: [plan[2].rInner], 4: [plan[3].rInner, 1] });
    expect(ticks.find((t) => t.r === plan[3].rInner).id).toBe(4); // 0.713: tachocline and convection zone -> once, on 4
    expect(sceneExports.faceMarkPoint).toBeTypeOf('function');
  });
});

// ---- the controller with a fake DOM (as in tests/ins02-sun-interior-scene.test.js)
function el(tag) {
  const node = {
    tag, children: [], style: {}, dataset: {}, attrs: {}, listeners: {}, hidden: false, textContent: '', className: '', parent: null,
    append(...items) { items.forEach((c) => { c.parent = node; node.children.push(c); }); },
    remove() { node.removed = true; if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node); },
    setAttribute(k, v) { node.attrs[k] = v; },
    addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { node.listeners[type] = (node.listeners[type] || []).filter((f) => f !== fn); },
    focus() {}, setPointerCapture() {}, getContext: () => null,
  };
  return node;
}
function world() {
  let clock = 0;
  const frames = [];
  const body = el('body');
  const win = el('window');
  Object.assign(win, {
    innerWidth: 1920, innerHeight: 1080, performance: { now: () => clock },
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; }, cancelAnimationFrame: () => {},
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {}, console,
  });
  const doc = el('document');
  Object.assign(doc, { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
  return { win, doc, body, runFrames(ms) { for (let t = 0; t < ms; t += 16) { clock += 16; frames.splice(0).forEach((cb) => cb(clock)); } }, get pending() { return frames.length; } };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
async function openWith(w, observe) {
  const set = [];
  const scene = {
    ...sceneExports,
    createSunInteriorScene: () => ({
      plan, canvas: el('canvas'), bloom: false, setProgress() {}, relax() {}, setMargins() {}, setDisc() {}, rotateBy() {}, zoomBy() {}, resize() {},
      shellsOnScreen: () => plan.map((s) => ({ id: s.id, x: 0, y: 0, r: 30, visible: true, axis: { x: 0.8, y: 0.6 } })),
      faceMarks: () => [], setObserved: (id, result) => { set.push([id, result.status]); return result.status === 'ready'; },
      render: () => true, dispose() {},
    }),
  };
  const session = await openSunInterior({
    disc: () => ({ cx: 600, cy: 500, r: 300, pDeg: 0 }), search: '', doc: w.doc, win: w.win, storage: { getItem: () => null, setItem() {} },
    now: () => w.win.performance.now(), loadScene: async () => scene, loadData: async () => data, bloom: false, observe,
  });
  const root = w.body.children[0];
  const find = (cls, node = root) => (node.className === cls ? node : node.children.map((c) => find(cls, c)).find(Boolean) || null);
  const all = (cls, node = root) => [...(node.className === cls ? [node] : []), ...node.children.flatMap((c) => all(cls, c))];
  return { session, set, root, find, all };
}

describe('INS-03 controller', () => {
  it('the HUD says the observations are not simultaneous; each observed label says how its image is laid on', async () => {
    const w = world();
    const { find, all } = await openWith(w, () => null);
    expect(INTERIOR_OBSERVED_NOTE).toBe('observations not simultaneous');
    expect(find('sun-interior-hud').children[1].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_OBSERVED_NOTE);
    expect(all('sun-interior-how').map((n) => n.textContent)).toEqual([
      'Earth view, projected on the sphere · far side · not observed', 'Earth view, projected on the sphere · far side · not observed',
      'on-disc projected, off-limb in the plane of the sky · far side · not observed', 'on-disc projected, off-limb in the plane of the sky · far side · not observed',
      'plane of the sky',
    ]);
    expect(text('src/sun/sun-interior-controller.js')).not.toMatch(/observed image · INS-03/);
  });

  it('a picture that never comes does not hold the scene; the ones that come are laid on and their time written', async () => {
    const w = world();
    const never = new Promise(() => {});
    const loader = {
      ids: [5, 6, 7, 8, 9],
      load: (id) => (id === 6 ? never : id === 7 ? Promise.reject(new Error('boom'))
        : Promise.resolve(id === 9 ? { id, status: 'far', observedAt: '2026-12-07T08:12:00Z' } : { id, status: 'ready', observedAt: '2026-12-11T13:20:07.400Z', canvas: {}, geo: {} })),
    };
    const { set, root, all, session } = await openWith(w, () => ({ scene: SCENE, loader, done() {}, dispose() {} }));
    w.runFrames(500);
    await flush();
    w.runFrames(4500);
    expect(session.timeline.state.phase).toBe('open');
    expect(w.pending).toBe(1); // the scene goes on rendering
    expect(set).toEqual([[5, 'ready'], [7, 'not loaded'], [8, 'ready'], [9, 'far']]);
    expect(JSON.parse(root.dataset.observed)).toEqual({ 5: 'ready', 6: 'loading', 7: 'not loaded', 8: 'ready', 9: 'far' });
    const times = all('sun-interior-time').map((n) => n.textContent);
    expect(times[0]).toBe('HMI Continuum · 13:20:07 UTC · observed 16 min before the scene time');
    expect(times[1]).toBe('loading the image…');
    expect(times[2]).toBe('AIA 171 Å · not loaded');
    expect(times[4]).toMatch(/^LASCO C2: none within 3 h .* latest at Helioviewer 2026-12-07 08:12 UTC$/);
  });
});
