// COS-V2-17: draws the stars on their way from the sky to the diagram (diagram.js holds the numbers and the words). NOT DEPLOYED; read when the diagram is first opened.
// Two sets by one material (star-flux.js, so a star in the sky has exactly the light it has there): every star within 100 pc, and a few more (the Sun, the chosen star,
// those of the constellation). Each one goes from its place in space before the camera to its place on the diagram, its light in even steps of magnitude from
// that of the sky to the one all have there (COS-V2-17b: that of the sky as drawn: with the dust of the camera's line, and none for a star the sky does not draw). The density of the farther depths is a picture made of the same equal light: a box of n stars gives the light of n stars.
import { AT_EYE_PC, FLIGHT, LARGEST, MAP, onTheWay, wayLook, wayOf } from './diagram.js';
import { fluxStarMaterial } from './star-flux.js';
import { G_ZERO, PSF, lumaOf } from './light.js';

export const EXTRA_MOST = 128;
/** stage: lod.js stage. stars: { count, position (pc), place (x, y, x0, y0), colour (bytes), low (dist16 / dist50), sky (its M_G in the sky, its number or -1 without a dust line, 1 when the sky draws it) }; map: Uint16Array (4 numbers a box); colourAt(x) -> linear rgb; turns: of who asks (turns.js), the work is done in its slices. */
export async function createDiagramStars({ stage, stars, map, colourAt, turns }) {
  const { THREE, scene, focusScene, camera, renderer, post, uViewport, uDpr, quad } = stage; const { Fn, float, vec2, vec3, vec4, uniform, attribute, select, mix, exp2, log2, max, min, clamp, abs, dot, length, uint, texture, positionGeometry, varying, instanceIndex } = THREE.TSL;
  const uT = uniform(0); const uRemoved = uniform(0); const uSkyRemoved = uniform(0); const uFrame = uniform(new THREE.Vector4(-1, 6, -3, 20)); const uRect = uniform(new THREE.Vector4(-1, 1, 2, 2)); const uProj = uniform(new THREE.Vector2(1, 1)); const uEqual = uniform(1); const uHand = uniform(0); const uEdge = uniform(0); const uTier0 = uniform(1); const uOnly = uniform(-1);
  const smooth = (v) => v.mul(v).mul(v).mul(v.mul(v.mul(6).sub(15)).add(10)); const at = attribute('w_at', 'vec4'); const xy = mix(at.xy, at.zw, uRemoved); const absG = mix(at.y, at.w, uSkyRemoved);
  const to = vec2(uRect.x.add(xy.x.sub(uFrame.x).div(uFrame.y.sub(uFrame.x)).mul(uRect.z)), uRect.y.sub(xy.y.sub(uFrame.z).div(uFrame.w.sub(uFrame.z)).mul(uRect.w)));
  const isIn = xy.x.greaterThanEqual(uFrame.x).and(xy.x.lessThanEqual(uFrame.y)).and(xy.y.greaterThanEqual(uFrame.z)).and(xy.y.lessThanEqual(uFrame.w));
  const sky = attribute('w_sky', 'vec3'); const LOG2_10 = Math.log2(10); const { starAg = null } = stage;
  /** From its flux without the dust of the camera's line: x, the light the star has in the picture of the sky (0: it is not in it); y, the light it would have if the picture went on past its edges and behind the camera (0: the sky does not draw it, or it is at the eye). */
  const skyFlux = (eye, flux) => {
    const ag = starAg ? select(sky.y.greaterThanEqual(0), starAg(uint(max(sky.y, 0))), float(0)) : float(0); const w = eye.z.negate(); const edge = vec2(1).add(vec2(2 * PSF.maxRadius).mul(uDpr).div(uViewport)); // the light of a star reaches so far beyond its centre
    const drawn = sky.z.greaterThan(0.5).and(length(eye.xyz).greaterThanEqual(AT_EYE_PC)); const light = flux.mul(exp2(sky.x.add(ag).sub(absG).mul(-0.4 * LOG2_10))).toVar(); const seen = drawn.and(w.greaterThan(1e-4)).and(abs(eye.x.mul(uProj.x)).lessThanEqual(w.mul(edge.x))).and(abs(eye.y.mul(uProj.y)).lessThanEqual(w.mul(edge.y)));
    return vec2(select(seen, light, float(0)), select(drawn, light, float(0)));
  };
  const way = ({ eye, flux }) => { // diagram.js wayOf, onTheWay, lightOnWay
    const mag = log2(max(flux, 1e-30)).mul(-2.5 / Math.log2(10)).add(G_ZERO); const delay = clamp(mag.sub(FLIGHT.firstMag).div(FLIGHT.lastMag - FLIGHT.firstMag), 0, 1); const v = clamp(uT.mul(1 + FLIGHT.spread).sub(delay.mul(FLIGHT.spread)), 0, 1);
    const e = select(uT.greaterThanEqual(1), float(1), smooth(v)).toVar(); const d = max(abs(eye.z), select(length(eye.xyz).lessThan(AT_EYE_PC), float(1), float(1e-3))); const lit = skyFlux(eye, flux).toVar(); const from = select(lit.x.greaterThan(0), lit.x, min(lit.y, uEqual)).toVar(); const z = mix(eye.z, d.negate(), e); const p = mix(eye.xy, to.mul(d).div(uProj), e);
    return { clip: vec4(p.mul(uProj), 0, z.negate()), flux: select(from.greaterThan(0), exp2(mix(log2(max(from, 1e-30)), log2(uEqual), e)), uEqual.mul(e)), sky: lit.x, e, spread: (g) => mix(g, float(1), e) };
  };
  const material = (weight) => { const low = attribute('w_low', 'vec2'); return fluxStarMaterial({ position: attribute('w_pos', 'vec3'), range: vec2(low.x, 1), colour: vec4(attribute('w_colour', 'vec4').xyz, low.y), absG, viewport: uViewport, dpr: uDpr, weight: uHand.mul(weight).mul(select(isIn, float(1), float(1).sub(uEdge))), exposure: post.uExposure, store: post.uStore, way }); };
  const geometry = (arrays, count) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quad.position); g.setIndex(quad.index); for (const [name, a] of Object.entries(arrays)) g.setAttribute(name, a); g.instanceCount = count; return g; };
  const buffers = (n, src = {}) => ({ w_pos: new THREE.InstancedBufferAttribute(src.position ?? new Float32Array(3 * n), 3), w_at: new THREE.InstancedBufferAttribute(src.place ?? new Float32Array(4 * n), 4), w_colour: new THREE.InstancedBufferAttribute(src.colour ?? new Uint8Array(4 * n), 4, true), w_low: new THREE.InstancedBufferAttribute(src.low ?? new Float32Array(2 * n), 2), w_sky: new THREE.InstancedBufferAttribute(src.sky ?? new Float32Array(3 * n), 3) });
  const meshOf = (g, m, host) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.visible = false; host.add(x); return x; };
  const all = meshOf(geometry(buffers(stars.count, stars), stars.count), material(uTier0.mul(select(uOnly.lessThan(0).or(float(instanceIndex).equal(uOnly)), float(1), float(0)))), scene);
  const fewMaterial = material(float(1)); const [few, lit] = [buffers(EXTRA_MOST), buffers(EXTRA_MOST)]; const own = meshOf(geometry(few, 0), fewMaterial, scene); const focus = meshOf(geometry(lit, 0), fewMaterial, focusScene); // focus: those of a constellation, again, where the rest is dimmed (hdr.js)
  const fill = (to, list) => { list.forEach((s, i) => { to.w_pos.array.set(s.position, 3 * i); to.w_at.array.set(s.place, 4 * i); to.w_colour.array.set([...s.colour.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)))), 255], 4 * i); to.w_low.array.set([s.low, s.known ? 1 : 0], 2 * i); to.w_sky.array.set(s.sky, 3 * i); }); for (const a of Object.values(to)) a.needsUpdate = true; return list.length; };

  // ---- The density of the depths beyond 100 pc.
  const half = new Uint16Array(map.length); { const kept = new Uint16Array(65536); for (let i = 0; i < map.length; i += 1) { if ((i & 65535) === 0 && turns.over) await turns.pause(); const v = map[i]; if (v !== 0) half[i] = kept[v] || (kept[v] = THREE.DataUtils.toHalfFloat(v)); } }
  const tex = new THREE.DataTexture(half, MAP.w, MAP.h, THREE.RGBAFormat, THREE.HalfFloatType); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  const LUT = 512; const lut = new Float32Array(4 * LUT); for (let i = 0; i < LUT; i += 1) { const c = colourAt(LARGEST.x[0] + ((i + 0.5) / LUT) * (LARGEST.x[1] - LARGEST.x[0])); const l = lumaOf(...c); lut.set([...c.map((v) => v / l), 1], 4 * i); } const lutTex = new THREE.DataTexture(Uint16Array.from(lut, (v) => THREE.DataUtils.toHalfFloat(v)), LUT, 1, THREE.RGBAFormat, THREE.HalfFloatType); lutTex.magFilter = THREE.LinearFilter; lutTex.minFilter = THREE.LinearFilter; lutTex.colorSpace = THREE.NoColorSpace; lutTex.needsUpdate = true;
  const uMap = uniform(new THREE.Vector2(0, 0)); const uMapLight = uniform(0); const vUv = varying(vec2(0), 'vMapUv'); const m = new THREE.NodeMaterial(); m.transparent = true; m.depthTest = false; m.depthWrite = false; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.vertexNode = Fn(() => { const q = positionGeometry.xy.mul(0.5).add(0.5); vUv.assign(vec2(mix(uFrame.x, uFrame.y, q.x).sub(LARGEST.x[0]).div(LARGEST.x[1] - LARGEST.x[0]), mix(uFrame.w, uFrame.z, q.y).sub(LARGEST.y[0]).div(LARGEST.y[1] - LARGEST.y[0]))); return vec4(uRect.x.add(q.x.mul(uRect.z)), uRect.y.sub(q.y.oneMinus().mul(uRect.w)), 0, 1); })();
  m.fragmentNode = Fn(() => { const n = texture(tex, vUv); const c = texture(lutTex, vec2(vUv.x, 0.5)).xyz; return vec4(c.mul(mix(dot(n.xy, uMap), dot(n.zw, uMap), uRemoved)).mul(uMapLight).mul(post.uStore), 1); })();
  const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', quad.position); g0.setIndex(quad.index); const picture = meshOf(g0, m, scene); picture.renderOrder = -1;

  let look = { t: 0, on: [true, false, false], mapWeight: 0 }; let extra = [];
  const seen = () => { const go = look.t > 0; all.visible = go && look.on[0]; own.visible = go && own.geometry.instanceCount > 0; focus.visible = go && focus.geometry.instanceCount > 0; picture.visible = go && look.mapWeight > 0 && (look.on[1] || look.on[2]); };
  const mix1 = (a, b, k) => a + (b - a) * k;
  /** COS-V2-17b, for the checks: a picture of numbers, one pixel a star: its light now, its light in the picture of the sky, how far it has come. By the functions the stars are drawn with. */
  let meter = null; const METER = 1024;
  function makeMeter() {
    const vOut = varying(vec4(0), 'vMeter'); const m = new THREE.NodeMaterial(); m.depthTest = false; m.depthWrite = false; m.transparent = false; m.side = THREE.DoubleSide; m.blending = THREE.NoBlending; const uRows = uniform(1);
    m.vertexNode = Fn(() => { const eye = THREE.TSL.modelViewMatrix.mul(vec4(attribute('w_pos', 'vec3'), 1)); const flux = exp2(absG.sub(G_ZERO + 5).mul(-0.4 * LOG2_10)).div(max(dot(eye.xyz, eye.xyz), 1e-12)); const w = way({ eye, flux }); vOut.assign(vec4(w.flux, w.sky, w.e, 2)); const i = float(instanceIndex); const row = THREE.TSL.floor(i.div(METER)); const col = i.sub(row.mul(METER)); const p = vec2(col, row).add(positionGeometry.xy.mul(0.5).add(0.5)).div(vec2(METER, uRows)); return vec4(p.x.mul(2).sub(1), float(1).sub(p.y.mul(2)), 0, 1); })();
    m.fragmentNode = vOut; return { m, uRows };
  }
  async function measure(mesh) {
    meter ??= makeMeter(); const n = mesh.geometry.instanceCount; if (!n) return { n, data: new Float32Array(0) }; const rows = Math.ceil(n / METER); const target = new THREE.RenderTarget(METER, rows, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); meter.uRows.value = rows; const host = new THREE.Scene(); const x = new THREE.Mesh(mesh.geometry, meter.m); x.frustumCulled = false; host.add(x);
    try { renderer.setRenderTarget(target); renderer.render(host, camera); renderer.setRenderTarget(null); const read = await renderer.readRenderTargetPixelsAsync(target, 0, 0, METER, rows); if (renderer.backend.isWebGPUBackend) return { n, rows, data: read }; const data = new Float32Array(read.length); for (let y = 0; y < rows; y += 1) data.set(read.subarray(4 * METER * y, 4 * METER * (y + 1)), 4 * METER * (rows - 1 - y)); return { n, rows, data }; /* WebGL2 reads from the lowest row up */ } finally { renderer.setRenderTarget(null); target.dispose(); }
  }

  return {
    /** The stars of the 100 pc set and the single ones, measured (see makeMeter): { n, rows, data: 4 numbers a star, by rows of 1,024 }. */
    measure: async () => ({ all: await measure(all), few: await measure(own) }),
    /** The M_G the sky draws the stars of the 100 pc set with: of(i). */
    setSky(of) { const a = all.geometry.getAttribute('w_sky'); let changed = false; for (let i = 0; i < stars.count; i += 1) { const v = Math.fround(of(i)); if (a.array[3 * i] !== v) { a.array[3 * i] = v; changed = true; } } if (changed) a.needsUpdate = true; return changed; },
    /** Everything compiled before the first flight, without holding the page: one after the other, each in a slice of its own. */
    async prepare(turns) { for (const [x, host] of [[all, scene], [own, scene], [focus, focusScene], [picture, scene]]) { await turns.pause(true); const was = x.visible; let done; renderer.setRenderTarget(post.target); x.visible = true; try { done = renderer.compileAsync(x, camera, host); } finally { renderer.setRenderTarget(null); } try { await done; } finally { x.visible = was; } } },
    /** t: 0 the sky, 1 the diagram; frame; ndc: the diagram's rectangle ([left, top, width, height] of -1..1); equal: the flux every star has there; pxPerBox: CSS px^2 of a box of the map. */
    set({ t, frame, ndc, removed, skyRemoved = 0, equal, on, pxPerBox }) {
      const w = wayLook(t); look = { t, on, removed, frame, ndc, mapWeight: w.map, equal }; uT.value = t; uHand.value = w.hand; uEdge.value = w.axes; uRemoved.value = removed; uSkyRemoved.value = skyRemoved; uFrame.value.set(...frame.x, ...frame.y); uRect.value.set(...ndc); uEqual.value = equal; uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      uTier0.value = on[0] ? 1 : 0; uMap.value.set(on[1] ? 1 : 0, on[2] ? 1 : 0); uMapLight.value = (w.map * equal) / pxPerBox; seen();
    },
    /** The few: [{ position, place: [x, y, x0, y0], colour (0..1), low, known, sky: [M_G in the sky, number or -1, 1 drawn there], figure: one of a constellation, alone: false when it is one of the 100 pc set too }]. */
    setExtra(list) {
      if (list.length > EXTRA_MOST) throw new Error(`more than ${EXTRA_MOST} single stars`); extra = list; own.geometry.instanceCount = fill(few, list.filter((s) => s.alone)); focus.geometry.instanceCount = fill(lit, list.filter((s) => s.figure)); seen();
    },
    /** Where a star at `position` going to `place` is now (CSS px), as the shader has it; null behind the camera. shown: how much of its mark: with one that the picture of the sky does not have (drawn: false, or outside it) as its light comes. */
    at(position, place, { width, height, skyRemoved = 0, drawn = true }) {
      const v = new THREE.Vector3(...position).applyMatrix4(camera.matrixWorldInverse); const d = Math.hypot(v.x, v.y, v.z); const g = mix1(place[1], place[3], skyRemoved) + 5 * Math.log10(Math.max(d, 1e-6)) - 5; const { frame: f, ndc, removed } = look; const x = mix1(place[0], place[2], removed); const y = mix1(place[1], place[3], removed);
      const to2 = { x: ndc[0] + ((x - f.x[0]) / (f.x[1] - f.x[0])) * ndc[2], y: ndc[1] - ((y - f.y[0]) / (f.y[1] - f.y[0])) * ndc[3] }; const e = camera.projectionMatrix.elements; const go = wayOf(look.t, g); const p = onTheWay([v.x, v.y, v.z], to2, go, e[0], e[5]); const inSky = drawn && v.z < 0 && Math.abs(v.x * e[0]) <= -v.z && Math.abs(v.y * e[5]) <= -v.z; return p && { shown: inSky ? 1 : go, x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
    },
    /** For the checks: only star n of the 100 pc set (null: all of them). */
    only(n) { uOnly.value = n ?? -1; own.visible = n === null && look.t > 0 && own.geometry.instanceCount > 0; },
    get extra() { return extra; }, get look() { return look; },
  };
}
