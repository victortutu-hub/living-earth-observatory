// COS-V2-12: the HDR image of the sky and its one conversion for the screen (light.js: the exposure rule, the curve, the cinematic look).
// NOT DEPLOYED (the engine of Living Cosmos v2).
//   target    linear light, added; half floats or 32 bits (chooseType)
//   meter     the log-average luminance of the image, on the GPU into METER_W x METER_H numbers, read back without waiting
//   glow      only for the cinematic look: the bright part of the image (light.js brightPart) at 3 small sizes, each blurred in x and y
//   present   exposure, look, curve, sRGB: onto the canvas
// COS-V2-16b, only while a constellation is open:
//   focus     the light of its stars alone, the same numbers; the finished image is then target x keep + focus x (1 - keep): those stars at their own light,
//             everything else at keep of its light. The meter reads the target, before that: the exposure does not follow the dimming.
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { EXPOSURE, GLOW_REF_PX, LUMA, NEUTRAL, adapt, exposureFor, storeScale } from './light.js';

const { Fn, float, vec2, vec3, vec4, uniform, uv, texture, max, min, mix, log, pow, dot, select, Loop, int, exp } = THREE.TSL;
export const METER_W = 48; export const METER_H = 27; const METER_TAPS = 8; const METER_EVERY_MS = 120; const READ_TRIES = 6; // 48 x 27 x 64 = 82,944 places of the image
// The rows of the 3 small images of the glow: the pixels are read 4 x 4 at a time, so the first is never under a quarter of the screen.
export const glowRows = (h) => { const a = Math.max(Math.min(540, h), Math.ceil(h / 4)); const b = Math.max(1, Math.round(a / 4)); return [a, b, Math.max(1, Math.round(b / 2))]; };
const GLOW_TAPS = 12; // texels each way: 3 sigma or more of every gaussian (sigma 2.5 to 4 texels)

/** Half floats ('auto', 'half'), with light.js storeScale; 'float': 32 bits, twice the GPU time with every tier on, to check the half floats. */
export function chooseType(renderer, want) {
  if (want !== 'float') return THREE.HalfFloatType;
  const webgpu = renderer.backend.isWebGPUBackend;
  const can = webgpu ? renderer.backend.device.features.has('float32-blendable') : Boolean(renderer.backend.gl.getExtension('EXT_color_buffer_float') && renderer.backend.gl.getExtension('EXT_float_blend'));
  if (!can) throw new Error('this GPU cannot add 32-bit floats');
  return THREE.FloatType;
}

export function createHdrPipeline({ renderer, width, height, type: want = 'auto' }) {
  const type = chooseType(renderer, want); let w = width; let h = height;
  const rt = (a, b, t) => { const x = new THREE.RenderTarget(a, b, { type: t, format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); return x; };
  const target = rt(w, h, type); const meterT = rt(METER_W, METER_H, THREE.FloatType);
  const glowSize = () => glowRows(h).map((r) => [Math.max(1, Math.round((w * r) / h)), r]);
  const glow = glowSize().map(([a, b]) => { const [x, y] = [rt(a, b, THREE.HalfFloatType), rt(a, b, THREE.HalfFloatType)]; for (const t of [x, y]) { t.texture.minFilter = THREE.LinearFilter; t.texture.magFilter = THREE.LinearFilter; } return { a: x, b: y, uSize: uniform(new THREE.Vector2(a, b)), uSigma: uniform(3) }; });
  const uExposure = uniform(1); const uStore = uniform(256); let nextStore = 256; const uGlow = uniform(0); const uSat = uniform(1); const uContrast = uniform(0); const uGain = uniform(1);
  const uThreshold = uniform(NEUTRAL.threshold); const uCap = uniform(NEUTRAL.glowCap); const uWeights = uniform(new THREE.Vector3(...NEUTRAL.glowWeights));
  const luma = vec3(...LUMA);
  const quad = (node) => { const m = new THREE.NodeMaterial(); m.depthTest = false; m.depthWrite = false; m.fragmentNode = Fn(node)(); return new THREE.QuadMesh(m); };
  const at = (tex, p) => texture(tex, p).level(0);

  const meterQ = quad(() => {
    const cell = vec2(1 / METER_W, 1 / METER_H); const from = uv().sub(cell.mul(0.5)); const acc = float(0).toVar();
    Loop({ start: int(0), end: int(METER_TAPS), type: 'int', condition: '<', name: 'my' }, ({ my }) => { Loop({ start: int(0), end: int(METER_TAPS), type: 'int', condition: '<', name: 'mx' }, ({ mx }) => {
      acc.addAssign(log(dot(at(target.texture, from.add(cell.mul(vec2(float(mx).add(0.5), float(my).add(0.5)).div(METER_TAPS)))).xyz, luma).div(uStore).add(EXPOSURE.delta)));
    }); });
    return vec4(acc.div(METER_TAPS * METER_TAPS), 0, 0, 1);
  });
  // 4 x 4 places of the larger image per texel; first: from the HDR image, only its bright part (light.js brightPart)
  const down = (tex, uSize, first, seen = (p) => at(tex, p).xyz) => quad(() => {
    const acc = vec3(0).toVar(); const o = uv().sub(vec2(0.5).div(uSize));
    for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) {
      const c = seen(o.add(vec2((x + 0.5) / 4, (y + 0.5) / 4).div(uSize)));
      if (!first) { acc.addAssign(c); continue; }
      const l = c.mul(uExposure.div(uStore)).toVar(); const m = max(max(l.x, l.y), max(l.z, 1e-20)); const t = max(m.sub(uThreshold), 0);
      acc.addAssign(l.div(m).mul(t.div(t.div(uCap).add(1))));
    }
    return vec4(acc.div(16), 1);
  });
  const blur = (tex, { uSize, uSigma }, dx, dy) => quad(() => {
    const acc = vec3(0).toVar(); const sum = float(0).toVar();
    Loop({ start: int(-GLOW_TAPS), end: int(GLOW_TAPS), type: 'int', condition: '<=', name: 'bi' }, ({ bi }) => {
      const t = float(bi).div(uSigma); const k = exp(t.mul(t).mul(-0.5)); acc.addAssign(at(tex, uv().add(vec2(dx, dy).mul(float(bi)).div(uSize))).xyz.mul(k)); sum.addAssign(k);
    });
    return vec4(acc.div(sum), 1);
  });
  const downQ = glow.map((g, i) => down(i ? glow[i - 1].a.texture : target.texture, g.uSize, i === 0));
  const blurX = glow.map((g) => blur(g.a.texture, g, 1, 0)); const blurY = glow.map((g) => blur(g.b.texture, g, 0, 1));
  // light.js toScreen, step by step
  const presentOf = (seen) => quad(() => {
    const spread = vec3(0).toVar(); glow.forEach((g, i) => spread.addAssign(at(g.a.texture, uv()).xyz.mul([uWeights.x, uWeights.y, uWeights.z][i])));
    const c = seen(uv()).min(vec3(1e9)).mul(uExposure.div(uStore)).add(spread.mul(uGlow)).mul(uGain);
    const y0 = max(dot(c, luma), 1e-20); const k = pow(y0.div(EXPOSURE.key), uContrast);
    const s = max(mix(vec3(y0.mul(k)), c.mul(k), uSat), vec3(0)); const v = s.div(max(max(s.x, s.y), s.z).add(1));
    return vec4(select(v.lessThanEqual(vec3(0.0031308)), v.mul(12.92), pow(max(v, vec3(1e-8)), vec3(1 / 2.4)).mul(1.055).sub(0.055)), 1);
  });
  const presentQ = presentOf((p) => at(target.texture, p).xyz);
  // COS-V2-16b: with keep 1 the passes above are used as they are, so closing a constellation gives back exactly the image without it
  const uKeep = uniform(1); let focus = null; const dimmed = () => focus !== null && uKeep.value < 1;
  async function prepareFocus() {
    if (focus) return; const t = rt(w, h, type); const seen = (p) => at(target.texture, p).xyz.min(vec3(1e9)).mul(uKeep).add(at(t.texture, p).xyz.min(vec3(1e9)).mul(uKeep.oneMinus()));
    const f = { target: t, present: presentOf(seen), down: down(null, glow[0].uSize, true, seen), light: quad(() => vec4(seen(uv()), 1)) };
    for (const [q, to] of [[f.present, null], [f.down, glow[0].a]]) { renderer.setRenderTarget(to); const done = renderer.compileAsync(q, q.camera); renderer.setRenderTarget(null); await done; }
    if (t.width !== w || t.height !== h) t.setSize(w, h); focus = f;
  }
  const pass = (q, to) => { renderer.setRenderTarget(to); q.render(renderer); };
  const fromHalf = THREE.DataUtils.fromHalfFloat;
  async function readTarget(t, a, b, scale = 1) { const px = await renderer.readRenderTargetPixelsAsync(t, 0, 0, a, b); return px instanceof Uint16Array ? Float32Array.from(px, (v) => fromHalf(v) / scale) : scale === 1 ? px : px.map((v) => v / scale); }

  /**
   * COS-V2-16b: the numbers of the meter on WebGL2. A reading there holds the page until the GPU has done all it was given by then, also what came after
   * the measure (6 to 80 ms, at every frame of a flight). So it is read only when nothing was drawn since (drawings), as soon as the GPU is done; after
   * READ_TRIES frames all the same. One buffer, kept (three makes a new one each time and leaves it).
   */
  const gl = renderer.backend.isWebGPUBackend ? null : renderer.backend.gl; let pack = null; let drawings = 0;
  async function gpuDone() {
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    try { for (;;) { const now = gl.clientWaitSync(s, 0, 0); if (now === gl.WAIT_FAILED) throw new Error('the GPU did not answer'); if (now !== gl.TIMEOUT_EXPIRED) return; await new Promise((r) => { pack.turn.port1.onmessage = () => r(); pack.turn.port2.postMessage(0); }); } } finally { gl.deleteSync(s); }
  }
  async function readMeter() {
    if (!gl) return readTarget(meterT, METER_W, METER_H);
    pack ??= (() => { const buffer = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, METER_W * METER_H * 16, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); return { buffer, fb: gl.createFramebuffer(), turn: new MessageChannel(), busy: null }; })();
    while (pack.busy) await pack.busy; let free; pack.busy = new Promise((r) => { free = r; });
    try {
      const { state } = renderer.backend; state.bindFramebuffer(gl.READ_FRAMEBUFFER, pack.fb); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, renderer.backend.get(meterT.texture).textureGPU, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer); gl.readPixels(0, 0, METER_W, METER_H, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      for (let n = 0; n < READ_TRIES; n += 1) { const at = drawings; await gpuDone(); if (drawings === at) break; }
      const px = new Float32Array(METER_W * METER_H * 4); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); return px;
    } finally { pack.busy = null; free(); }
  }

  const setSigmas = () => glow.forEach((g, i) => { g.uSigma.value = (look.glowPx[i] / GLOW_REF_PX) * glowRows(h)[i]; });
  let screenT = null; let look = { ...NEUTRAL }; let ev = 0; let bias = 0; let logMean = null; let pending = false; let last = 0; let settled = false; let token = 0; let measuredAt = -1e9;
  const goal = () => exposureFor(logMean, ev + bias);
  const meanOf = (px) => { let s = 0; const n = METER_W * METER_H; for (let i = 0; i < n; i += 1) s += px[i * 4]; return s / n; };
  setSigmas();
  return {
    target, uExposure, uStore, type: type === THREE.FloatType ? 'float32' : 'half-float',
    /** Before the image is drawn: the scale its numbers get (the same until the next drawing: what reads it divides by it). */
    begin() { uStore.value = nextStore; drawings += 1; },
    /** The light of the image (the stored scale taken out). */
    read: () => readTarget(target, w, h, uStore.value),
    /** The canvas, from the target as it is. */
    present() {
      const f = dimmed() ? focus : null; if (look.glow > 0) { glow.forEach((g, i) => pass(f && i === 0 ? f.down : downQ[i], g.a)); glow.forEach((g, i) => { pass(blurX[i], g.b); pass(blurY[i], g.a); }); }
      renderer.setRenderTarget(null); (f?.present ?? presentQ).render(renderer);
    },
    /** COS-V2-16b: prepareFocus(): the second image, made (and compiled without holding the page) before it is first used; keep: 1 / the factor of the dimming. */
    prepareFocus, get focus() { return dimmed() ? focus.target : null; }, setKeep(v) { uKeep.value = focus ? Math.min(1, Math.max(0, v)) : 1; return uKeep.value; }, get keep() { return uKeep.value; },
    /** For the checks: the light of the whole image, of the stars in focus alone, and as composed for the screen (4 numbers a pixel). */
    async lights() { const s = uStore.value; const all = await readTarget(target, w, h, s); if (!dimmed()) return { all, focus: null, seen: all, keep: 1 }; const own = await readTarget(focus.target, w, h, s); screenT ??= rt(w, h, THREE.FloatType); pass(focus.light, screenT); renderer.setRenderTarget(null); return { all, focus: own, seen: await readTarget(screenT, w, h, s), keep: uKeep.value }; },
    /** COS-V2-12b, for the checks: the finished image as present() last made it, unrounded (sRGB values, 4 per pixel). */
    async screen() { screenT ??= rt(w, h, THREE.FloatType); pass(dimmed() ? focus.present : presentQ, screenT); renderer.setRenderTarget(null); return readTarget(screenT, w, h); },
    /** Measures the view just drawn (the answer comes some frames later, one at a time); step() moves the exposure towards it. */
    meter() {
      if (pending || (gl && performance.now() - measuredAt < METER_EVERY_MS)) return; pending = true; measuredAt = performance.now(); const mine = token;
      pass(meterQ, meterT); renderer.setRenderTarget(null);
      readMeter().then((px) => { if (mine === token) { logMean = meanOf(px); nextStore = storeScale(logMean); settled = false; } }).finally(() => { pending = false; });
    },
    /** One frame of the adaptation; returns true while the exposure is still moving (or a measure is on its way). */
    step(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      if (logMean === null || settled) return pending;
      uExposure.value = adapt(uExposure.value, goal(), dt); settled = uExposure.value === goal(); return !settled || pending;
    },
    /** Measures the view just drawn and goes to its exposure at once (the first frame, the captures). */
    async settle() { token += 1; pass(meterQ, meterT); renderer.setRenderTarget(null); logMean = meanOf(await readMeter()); nextStore = storeScale(logMean); uExposure.value = goal(); settled = true; },
    /** COS-V2-14: the exposure for a log-average luminance, and the image at a given exposure (a filmed frame: flights.js filmExposure). */
    exposureOf: (mean) => exposureFor(mean, ev + bias), get logMean() { return logMean; },
    /** Back to one fixed exposure and scale: how far a star is drawn follows them, so a filmed frame must not start from the frame before it. */
    restart() { token += 1; uExposure.value = 1; nextStore = 256; logMean = null; settled = true; },
    hold(exposure) { token += 1; uExposure.value = exposure; settled = true; },
    setEv(v) { ev = Math.min(EXPOSURE.evMax, Math.max(EXPOSURE.evMin, v)); settled = false; return ev; },
    /** COS-V2-20: EV of the view itself (light.js EYE), beside those of the visitor's slider. */
    setBias(v) { if (v !== bias) { bias = v; settled = false; } },
    get state() { return { type: type === THREE.FloatType ? 'float32' : 'half-float', exposure: uExposure.value, storeScale: uStore.value, ev, logAverage: logMean === null ? null : Math.exp(logMean), look: { ...look } }; },
    /** The look (light.js CINEMATIC or NEUTRAL); returns the values in use. */
    setLook(v) { look = { ...v }; uGlow.value = v.glow; uSat.value = v.saturation; uContrast.value = v.contrast; uGain.value = 2 ** v.exposureEv; uThreshold.value = v.threshold; uCap.value = v.glowCap; uWeights.value.set(...v.glowWeights); setSigmas(); return { ...look }; },
    resize(a, b) { w = a; h = b; target.setSize(w, h); glowSize().forEach(([x, y], i) => { const g = glow[i]; g.a.setSize(x, y); g.b.setSize(x, y); g.uSize.value.set(x, y); }); setSigmas(); focus?.target.setSize(w, h); if (screenT) { screenT.dispose(); screenT = null; } },
  };
}
