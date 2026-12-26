// COS-V2-02: the stars as streaks of uncertainty, three.js WebGPURenderer + TSL (the same renderer forced to WebGL2 for the
// comparison). NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10): not linked from any page.
//
// Each star is one instanced quad, stretched on screen between its two ends on the line of sight: the distances of the 68 %
// interval of its parallax, 1000 / (parallax + error) .. 1000 / (parallax - error) (dist16 .. dist84 of cosmos-data.js).
// The colour and the light are those of src/cosmos/cosmos-scene.js, built from its exported constants (BRIGHTNESS, DISC_LIGHT,
// POINT_PX, HALO) by the same steps as STAR_VERTEX / STAR_FRAGMENT: magnitude for the distance from the camera (to the
// middle of the interval, dist50) -> light -> the disc capped at magnitude 0 -> size, core, peak. Not drawn here: the halo
// term, the glare, the bloom and the final tone mapping of the page (the task asks for the stars only). The total light of a
// star is kept: its peak is scaled by streakPeakScale (math.js), the light spread evenly along the streak.
// COS-V2-03: the material is exported (streakMaterial) for the level-of-detail probe, with a weight (the fade between summed
// light and stars) and a debug tint; the peak scale counts the light the soft edge keeps (ETA), so a streak of any length gives
// exactly the light of the point with its edge.
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { BRIGHTNESS, DISC_LIGHT, HALO, POINT_PX } from '../../cosmos/cosmos-scene.js';
import { ETA, RHO } from './lod-math.js';
import { certaintySpread } from './math.js';

const { Fn, float, vec2, vec3, vec4, uniform, select, positionGeometry, modelViewMatrix, cameraProjectionMatrix, varying, instancedBufferAttribute,
  exp, exp2, log2, sqrt, min, max, clamp, mix, smoothstep, length, dot, PI } = THREE.TSL;

const LOG10 = 0.30102999566; // log10(2), as in STAR_VERTEX
const NEAR_W = 1e-4; // an end behind this (clip w) is moved onto it along the streak

/**
 * The streak material. Nodes: position (vec3, the dist50 place), range (vec2, dist16 / dist50 and dist84 / dist50), colour (vec4,
 * linear sRGB), absG (float), viewport (uniform vec2, px), dpr (uniform float); weight (float node, 1 by default): the share of
 * the star's light drawn; debugTint (vec3 node or null): when given, the colour of the star is replaced by it (same light).
 */
export function streakMaterial({ position: aPos, range: aRange, colour: aColour, absG: aAbsG, viewport: uViewport, dpr: uDpr, weight = null, debugTint = null, certainty = false, dust = null }) {
  if (certainty) return certaintyMaterial({ aPos, aRange, aColour, aAbsG, uViewport, uDpr, weight, debugTint, dust });
  // COS-V2-09: dust ({ nodes(aColour) -> { ag, rgb } }, lod.js over dust-gpu.js createDustCompute): the A_G kept for the
  // star (COS-V2-09b: computed by the camera pass, not here) added to the magnitude, the colour reddened.
  const vAlong = varying(float(0), 'vAlong'); const vAcross = varying(float(0), 'vAcross'); const vLength = varying(float(0), 'vLength');
  const vCore = varying(float(1), 'vCore'); const vBase = varying(float(1), 'vBase'); const vTint = varying(vec3(0), 'vTint');
  const m = new THREE.NodeMaterial();
  m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.vertexNode = Fn(() => {
    const dd = dust ? dust.nodes(aColour) : null; // COS-V2-09b: read, never integrated here
    const starRgb = dd ? dd.rgb : aColour.xyz; const dustAg = dd ? dd.ag : float(0);
    const eyeMid = modelViewMatrix.mul(vec4(aPos, 1));
    // STAR_VERTEX: m = absG + 5 log10(d / 10); light = 10^(-0.4 exponent (m - zero)); unknown magnitude: a fixed light.
    const mag = aAbsG.add(float(5 * LOG10).mul(log2(max(length(eyeMid.xyz), 1e-6).div(10)))).add(dustAg);
    const lightRaw = select(aAbsG.greaterThan(90), float(BRIGHTNESS.unknown), exp2(float((-0.4 * BRIGHTNESS.exponent) / LOG10).mul(mag.sub(BRIGHTNESS.zero))));
    const light = min(lightRaw, DISC_LIGHT); // the disc stops at magnitude 0
    const size = clamp(sqrt(light).mul(POINT_PX.scale), POINT_PX.min, POINT_PX.max);
    const core = uDpr.mul(min(sqrt(light).add(0.6), 6));
    const radius = max(size.mul(0.5).mul(uDpr), core.mul(RHO));
    const peak = min(light.mul(HALO.peak), 5);
    // The two ends, in clip space; one behind the camera is moved onto the near limit along the streak.
    const a0 = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(aPos.mul(aRange.x), 1)));
    const b0 = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(aPos.mul(aRange.y), 1)));
    const hidden = a0.w.lessThan(NEAR_W).and(b0.w.lessThan(NEAR_W));
    const ta = clamp(float(NEAR_W).sub(a0.w).div(b0.w.sub(a0.w)), 0, 1); const tb = clamp(float(NEAR_W).sub(b0.w).div(a0.w.sub(b0.w)), 0, 1);
    const a = select(a0.w.lessThan(NEAR_W), mix(a0, b0, ta), a0); const b = select(b0.w.lessThan(NEAR_W), mix(b0, a0, tb), b0);
    const sa = a.xy.div(a.w).mul(0.5).add(0.5).mul(uViewport); const sb = b.xy.div(b.w).mul(0.5).add(0.5).mul(uViewport);
    const d = sb.sub(sa); const len = length(d);
    const dir = select(len.greaterThan(1e-3), d.div(max(len, 1e-3)), vec2(1, 0)); const perp = vec2(dir.y.negate(), dir.x);
    const corner = positionGeometry.xy;
    const p = mix(sa, sb, corner.x.mul(0.5).add(0.5)).add(dir.mul(corner.x.mul(radius))).add(perp.mul(corner.y.mul(radius)));
    vAlong.assign(dot(p.sub(sa), dir)); vAcross.assign(dot(p.sub(sa), perp)); vLength.assign(len);
    vCore.assign(core); vBase.assign(radius);
    // streakPeakScale with ETA: pi c^2 ETA.disc / (pi c^2 ETA.disc + sqrt(pi) c L ETA.line), the light of the point kept.
    const disc = PI.mul(core).mul(core).mul(ETA.disc);
    const tint = debugTint ? debugTint.mul(dot(starRgb, vec3(0.2126, 0.7152, 0.0722))) : starRgb;
    const shown = select(hidden, float(0), float(1)).mul(weight ?? float(1));
    vTint.assign(tint.mul(peak).mul(disc.div(disc.add(sqrt(PI).mul(core).mul(len).mul(ETA.line)))).mul(shown));
    const ndc = p.div(uViewport).mul(2).sub(1);
    return select(hidden.or(shown.lessThanEqual(0)), vec4(2, 2, 2, 1), vec4(ndc, 0, 1));
  })();
  m.fragmentNode = Fn(() => {
    const dx = max(float(0), max(vAlong.negate(), vAlong.sub(vLength)));
    const dist = length(vec2(dx, vAcross)); const rb = dist.div(vBase);
    // STAR_FRAGMENT, its core term: exp(-(r / core)^2) x smoothstep(0, 0.3, 1 - rb); nothing beyond the disc.
    const k = exp(dist.div(vCore).mul(dist.div(vCore)).negate()).mul(smoothstep(0, 0.3, float(1).sub(rb))).mul(select(rb.greaterThan(1), float(0), float(1)));
    return vec4(vTint.mul(k), 1);
  })();
  return m;
}

/**
 * COS-V2-07 (?certainty=1, the default of the level-of-detail probe): every star a round point at its dist50 place, never
 * stretched (no streak, so no "warp" when the camera is away from the Sun), widened after its certainty by certaintySpread
 * (math.js: sharp below 5 % relative distance error, as soft as it gets from 20 %): core and edge x g, peak / g^2 on the
 * three channels alike, so the light and the colour of the point are kept.
 * COS-V2-07b/c: a star whose uncertainty is unknown (colour.w = 0) is a plain point (no spread); a star whose magnitude is
 * unknown (absG > 90) is not drawn at all — no fixed stand-in light, for any star (COS-V2-07c, ?certainty=0 keeps it); the ring
 * of either is an annotation drawn over the image by the probe page, never light (math.js certaintyStyle).
 */
const asNode = (x) => (typeof x === 'number' ? float(x) : x);
const NODE_OPS = Object.freeze({ sub: (a, b) => asNode(a).sub(b), div: (a, b) => asNode(a).div(b), mul: (a, b) => asNode(a).mul(b), add: (a, b) => asNode(a).add(b), clamp: (a, lo, hi) => clamp(asNode(a), lo, hi) });
function certaintyMaterial({ aPos, aRange, aColour, aAbsG, uViewport, uDpr, weight, debugTint, dust = null }) {
  const vX = varying(float(0), 'vCertX'); const vY = varying(float(0), 'vCertY');
  const vCore = varying(float(1), 'vCore'); const vBase = varying(float(1), 'vBase'); const vTint = varying(vec3(0), 'vTint');
  const m = new THREE.NodeMaterial();
  m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.vertexNode = Fn(() => {
    const dd = dust ? dust.nodes(aColour) : null; // COS-V2-09b: read, never integrated here
    const starRgb = dd ? dd.rgb : aColour.xyz; const dustAg = dd ? dd.ag : float(0);
    const eye = modelViewMatrix.mul(vec4(aPos, 1));
    // The light, size, core and peak of STAR_VERTEX, as streakMaterial.
    const mag = aAbsG.add(float(5 * LOG10).mul(log2(max(length(eye.xyz), 1e-6).div(10)))).add(dustAg);
    const lightRaw = select(aAbsG.greaterThan(90), float(BRIGHTNESS.unknown), exp2(float((-0.4 * BRIGHTNESS.exponent) / LOG10).mul(mag.sub(BRIGHTNESS.zero))));
    const light = min(lightRaw, DISC_LIGHT);
    const size = clamp(sqrt(light).mul(POINT_PX.scale), POINT_PX.min, POINT_PX.max);
    const core = uDpr.mul(min(sqrt(light).add(0.6), 6));
    const radius = max(size.mul(0.5).mul(uDpr), core.mul(RHO));
    const peak = min(light.mul(HALO.peak), 5);
    // The certainty: e = sigma_d / d from the range (dist16 / dist50 = 1 / (1 + e)); unknown (colour.w = 0): no spread.
    const known = aColour.w.greaterThan(0.5);
    const g = select(known, certaintySpread(float(1).div(max(aRange.x, 1e-6)).sub(1), NODE_OPS), float(1));
    const invented = aAbsG.greaterThan(90); // magnitude unknown: no light at all (no fixed stand-in), whatever its uncertainty
    const coreG = core.mul(g); const radiusG = radius.mul(g);
    const clip = cameraProjectionMatrix.mul(eye); const hidden = clip.w.lessThan(NEAR_W).or(invented);
    const s = clip.xy.div(clip.w).mul(0.5).add(0.5).mul(uViewport);
    const offset = positionGeometry.xy.mul(radiusG); const p = s.add(offset);
    vX.assign(offset.x); vY.assign(offset.y); vCore.assign(coreG); vBase.assign(radiusG);
    const tint = debugTint ? debugTint.mul(dot(starRgb, vec3(0.2126, 0.7152, 0.0722))) : starRgb;
    const shown = select(hidden, float(0), float(1)).mul(weight ?? float(1));
    vTint.assign(tint.mul(peak.div(g.mul(g))).mul(shown));
    const ndc = p.div(uViewport).mul(2).sub(1);
    return select(hidden.or(shown.lessThanEqual(0)), vec4(2, 2, 2, 1), vec4(ndc, 0, 1));
  })();
  m.fragmentNode = Fn(() => {
    // STAR_FRAGMENT, its core term, widened: exp(-(r / gc)^2) x smoothstep(0, 0.3, 1 - r / gR); nothing beyond the edge.
    const r = sqrt(vX.mul(vX).add(vY.mul(vY))); const rb = r.div(vBase);
    const k = exp(r.div(vCore).mul(r.div(vCore)).negate()).mul(smoothstep(0, 0.3, float(1).sub(rb))).mul(select(rb.greaterThan(1), float(0), float(1)));
    return vec4(vTint.mul(k), 1);
  })();
  return m;
}

/**
 * @param {{ canvas: HTMLCanvasElement, backend: 'webgpu'|'webgl2', dpr: number, width: number, height: number }} options
 * Resolves once the renderer is ready; rejects when the backend is not available.
 */
export async function createStreakRenderer({ canvas, backend, dpr, width, height }) {
  if (backend === 'webgpu' && !navigator.gpu) throw new Error('WebGPU is not available in this browser');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL: backend === 'webgl2', trackTimestamp: true, powerPreference: 'high-performance' });
  await renderer.init();
  const actual = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  if (actual !== backend) { renderer.dispose(); throw new Error(`asked for ${backend}, the renderer gave ${actual}`); }
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);

  const camera = new THREE.PerspectiveCamera(45, width / height, 1e-5, 4000);
  camera.up.set(0, 0, 1);
  const scene = new THREE.Scene();
  const uViewport = uniform(new THREE.Vector2(Math.round(width * dpr), Math.round(height * dpr)));
  const uDpr = uniform(dpr);

  // One quad: x along the streak (-1 near end .. 1 far end), y across it.
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  let mesh = null; let material = null; let geometry = null;

  function buildMaterial(attrs) {
    return streakMaterial({ position: instancedBufferAttribute(attrs.position), range: instancedBufferAttribute(attrs.range), colour: instancedBufferAttribute(attrs.colour), absG: instancedBufferAttribute(attrs.absG), viewport: uViewport, dpr: uDpr });
  }

  function setStars(data) {
    if (mesh) { scene.remove(mesh); geometry.dispose(); material.dispose(); }
    geometry = quad.clone();
    const attrs = {
      position: new THREE.InstancedBufferAttribute(data.position, 3), range: new THREE.InstancedBufferAttribute(data.range, 2),
      colour: new THREE.InstancedBufferAttribute(data.colour, 4, true), absG: new THREE.InstancedBufferAttribute(data.absG, 1),
    };
    for (const [k, v] of Object.entries(attrs)) geometry.setAttribute(`i_${k}`, v);
    geometry.instanceCount = data.count;
    material = buildMaterial(attrs);
    mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false;
    scene.add(mesh);
  }

  return {
    backend: actual,
    setStars,
    setCamera({ position, forward, fovDeg = 45 }) {
      camera.fov = fovDeg; camera.aspect = width / height; camera.position.fromArray(position);
      camera.lookAt(position[0] + forward[0], position[1] + forward[1], position[2] + forward[2]); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    },
    /** One frame to the canvas. */
    render() { renderer.render(scene, camera); },
    /** Waits until the GPU has done the work submitted so far (only to measure). */
    async finish() {
      if (actual === 'webgpu') { await renderer.backend.device.queue.onSubmittedWorkDone(); return; }
      const gl = renderer.backend.gl; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // the canvas is bound after render()
    },
    /** GPU time of the frames since the last call (ms), when the backend gives timestamps; null otherwise. */
    async gpuMs() { try { const ms = await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER); return Number.isFinite(ms) && ms > 0 ? ms : null; } catch (_) { return null; } },
    /** Builds the pipeline before the first measured frame. */
    async compile() { await renderer.compileAsync(scene, camera); },
    get info() {
      let adapter = null;
      if (actual === 'webgpu') { const a = renderer.backend.device.adapterInfo; adapter = a ? `${a.vendor} ${a.architecture} ${a.description}`.trim() : null; }
      else { const gl = renderer.backend.gl; const ext = gl.getExtension('WEBGL_debug_renderer_info'); adapter = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); }
      return { backend: actual, drawingBuffer: [Math.round(width * dpr), Math.round(height * dpr)], dpr, adapter,
        timestamps: actual === 'webgpu' ? renderer.backend.device.features.has('timestamp-query') : Boolean(renderer.backend.gl.getExtension('EXT_disjoint_timer_query_webgl2')), instances: geometry?.instanceCount ?? 0 };
    },
    dispose() { if (mesh) { geometry.dispose(); material.dispose(); } quad.dispose(); renderer.dispose(); },
  };
}
