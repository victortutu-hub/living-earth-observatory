// COS-V2-12: the HDR image of the sky and its one conversion for the screen (light.js: the exposure rule, the curve, the cinematic look).
// NOT DEPLOYED (the engine of Living Cosmos v2).
//   target    linear light, added; half floats or 32 bits (chooseType)
//   meter     the log-average luminance of the image, on the GPU into METER_W x METER_H numbers, read back without waiting
//   bloom     only for the cinematic look: the image at a quarter of the size, blurred in x and y
//   present   exposure, look, curve, sRGB: onto the canvas
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { EXPOSURE, LUMA, NEUTRAL, STORE_MAX, adapt, exposureFor, storeScale } from './light.js';

const { Fn, float, vec2, vec3, vec4, uniform, uv, texture, max, min, mix, log, pow, dot, select, Loop, int, exp } = THREE.TSL;
export const METER_W = 48; export const METER_H = 27; const METER_TAPS = 8; // 48 x 27 x 64 = 82,944 places of the image
const BLOOM_DOWN = 4; const BLOOM_TAPS = 18; // 18 pixels of the small image each way

/** Half floats ('auto', 'half'), with light.js storeScale; 'float': 32 bits, twice the GPU time with every tier on, to check the half floats. */
export function chooseType(renderer, want) {
  if (want !== 'float') return THREE.HalfFloatType;
  const webgpu = renderer.backend.isWebGPUBackend;
  const can = webgpu ? renderer.backend.device.features.has('float32-blendable') : Boolean(renderer.backend.gl.getExtension('EXT_color_buffer_float') && renderer.backend.gl.getExtension('EXT_float_blend'));
  if (!can) throw new Error('this GPU cannot add 32-bit floats');
  return THREE.FloatType;
}

export function createHdrPipeline({ renderer, width, height, dpr, type: want = 'auto' }) {
  const type = chooseType(renderer, want); let w = width; let h = height;
  const rt = (a, b, t) => { const x = new THREE.RenderTarget(a, b, { type: t, format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); return x; };
  const target = rt(w, h, type); const meterT = rt(METER_W, METER_H, THREE.FloatType);
  const small = () => [Math.max(1, Math.ceil(w / BLOOM_DOWN)), Math.max(1, Math.ceil(h / BLOOM_DOWN))];
  const bloomA = rt(...small(), THREE.HalfFloatType); const bloomB = rt(...small(), THREE.HalfFloatType);
  for (const b of [bloomA, bloomB]) { b.texture.minFilter = THREE.LinearFilter; b.texture.magFilter = THREE.LinearFilter; }
  const uExposure = uniform(1); const uStore = uniform(256); let nextStore = 256; const uGlow = uniform(0); const uSat = uniform(1); const uPower = uniform(1); const uSigma = uniform(6);
  const uSmall = uniform(new THREE.Vector2(...small()));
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
  const downQ = quad(() => {
    const acc = vec3(0).toVar(); const o = uv().sub(vec2(0.5).div(uSmall));
    for (let y = 0; y < BLOOM_DOWN; y += 1) for (let x = 0; x < BLOOM_DOWN; x += 1) acc.addAssign(at(target.texture, o.add(vec2((x + 0.5) / BLOOM_DOWN, (y + 0.5) / BLOOM_DOWN).div(uSmall))).xyz);
    return vec4(min(acc.div(BLOOM_DOWN * BLOOM_DOWN), vec3(STORE_MAX)), 1);
  });
  const blur = (tex, dx, dy) => quad(() => {
    const acc = vec3(0).toVar(); const sum = float(0).toVar();
    Loop({ start: int(-BLOOM_TAPS), end: int(BLOOM_TAPS), type: 'int', condition: '<=', name: 'bi' }, ({ bi }) => {
      const t = float(bi).div(uSigma); const k = exp(t.mul(t).mul(-0.5)); acc.addAssign(at(tex, uv().add(vec2(dx, dy).mul(float(bi)).div(uSmall))).xyz.mul(k)); sum.addAssign(k);
    });
    return vec4(acc.div(sum), 1);
  });
  const blurX = blur(bloomA.texture, 1, 0); const blurY = blur(bloomB.texture, 0, 1);
  // light.js toScreen, step by step
  const presentQ = quad(() => {
    const c = at(target.texture, uv()).xyz.add(at(bloomA.texture, uv()).xyz.mul(uGlow)).min(vec3(1e9)).mul(uExposure.div(uStore));
    const s = max(mix(vec3(dot(c, luma)), c, uSat), vec3(0)); const m = max(max(s.x, s.y), max(s.z, 1e-20));
    const n = pow(m.div(EXPOSURE.key), uPower).mul(EXPOSURE.key); const v = s.div(m).mul(n.div(n.add(1)));
    return vec4(select(v.lessThanEqual(vec3(0.0031308)), v.mul(12.92), pow(max(v, vec3(1e-8)), vec3(1 / 2.4)).mul(1.055).sub(0.055)), 1);
  });
  const pass = (q, to) => { renderer.setRenderTarget(to); q.render(renderer); };
  const fromHalf = THREE.DataUtils.fromHalfFloat;
  async function readTarget(t, a, b, scale = 1) { const px = await renderer.readRenderTargetPixelsAsync(t, 0, 0, a, b); return px instanceof Uint16Array ? Float32Array.from(px, (v) => fromHalf(v) / scale) : scale === 1 ? px : px.map((v) => v / scale); }

  let look = { ...NEUTRAL }; let ev = 0; let logMean = null; let pending = false; let last = 0; let settled = false; let token = 0;
  const goal = () => exposureFor(logMean, ev);
  const meanOf = (px) => { let s = 0; const n = METER_W * METER_H; for (let i = 0; i < n; i += 1) s += px[i * 4]; return s / n; };
  return {
    target, uExposure, uStore, type: type === THREE.FloatType ? 'float32' : 'half-float',
    /** Before the image is drawn: the scale its numbers get (the same until the next drawing: what reads it divides by it). */
    begin() { uStore.value = nextStore; },
    /** The light of the image (the stored scale taken out). */
    read: () => readTarget(target, w, h, uStore.value),
    /** The canvas, from the target as it is. */
    present() {
      if (look.glow > 0) { pass(downQ, bloomA); pass(blurX, bloomB); pass(blurY, bloomA); }
      renderer.setRenderTarget(null); presentQ.render(renderer);
    },
    /** Measures the view just drawn (the answer comes some frames later, one at a time); step() moves the exposure towards it. */
    meter() {
      if (pending) return; pending = true; const mine = token;
      pass(meterQ, meterT); renderer.setRenderTarget(null);
      readTarget(meterT, METER_W, METER_H).then((px) => { if (mine === token) { logMean = meanOf(px); nextStore = storeScale(logMean); settled = false; } }).finally(() => { pending = false; });
    },
    /** One frame of the adaptation; returns true while the exposure is still moving (or a measure is on its way). */
    step(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      if (logMean === null || settled) return pending;
      uExposure.value = adapt(uExposure.value, goal(), dt); settled = uExposure.value === goal(); return !settled || pending;
    },
    /** Measures the view just drawn and goes to its exposure at once (the first frame, the captures). */
    async settle() { token += 1; pass(meterQ, meterT); renderer.setRenderTarget(null); logMean = meanOf(await readTarget(meterT, METER_W, METER_H)); nextStore = storeScale(logMean); uExposure.value = goal(); settled = true; },
    setEv(v) { ev = Math.min(EXPOSURE.evMax, Math.max(EXPOSURE.evMin, v)); settled = false; return ev; },
    get state() { return { type: type === THREE.FloatType ? 'float32' : 'half-float', exposure: uExposure.value, storeScale: uStore.value, ev, logAverage: logMean === null ? null : Math.exp(logMean), look: { ...look } }; },
    setLook(v) { look = { ...v }; uGlow.value = v.glow; uSat.value = v.saturation; uPower.value = v.compress; uSigma.value = (v.glowPx * dpr) / BLOOM_DOWN / 1.5; },
    resize(a, b) { w = a; h = b; target.setSize(w, h); const [x, y] = small(); bloomA.setSize(x, y); bloomB.setSize(x, y); uSmall.value.set(x, y); },
  };
}
