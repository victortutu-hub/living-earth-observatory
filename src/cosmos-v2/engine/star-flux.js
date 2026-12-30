// COS-V2-12: the material of a star in the physical light (light.js): the flux of its magnitude at the camera, dimmed by its dust
// (10^(-0.4 A_G)), spread by the Moffat profile cut at psfRadius and scaled to hold exactly that flux. No cap, no halo, no minimum
// light. store: hdr.js, the scale of the stored numbers. The certainty widens the profile (math.js certaintySpread), its flux kept. NOT DEPLOYED (the engine of Living Cosmos v2).
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { EYE, G_ZERO, LUMA, PSF, PSF_ALPHA, PSF_PEAK, STORE_MAX } from './light.js';
import { certaintySpread } from './math.js';

if (PSF.beta !== 2.5) throw new Error('star-flux.js: the fragment is written for beta 2.5');
const { inverseSqrt, Fn, float, vec3, vec4, select, positionGeometry, modelViewMatrix, cameraProjectionMatrix, varying, exp2, log2, max, min, clamp, pow, length, dot, mix, smoothstep } = THREE.TSL;
const LOG2_10 = Math.log2(10); const NEAR_W = 1e-4;
const asNode = (x) => (typeof x === 'number' ? float(x) : x);
const OPS = Object.freeze({ sub: (a, b) => asNode(a).sub(b), div: (a, b) => asNode(a).div(b), mul: (a, b) => asNode(a).mul(b), add: (a, b) => asNode(a).add(b), clamp: (a, lo, hi) => clamp(asNode(a), lo, hi) });

export function fluxStarMaterial({ position, range, colour, absG, viewport, dpr, weight, exposure, store, dust = null, way = null, eye: uEye = null }) { // eye (COS-V2-20): a uniform, 0 every star with its light, 1 the faint ones faded out (light.js eyeKeep)
  // way (COS-V2-17): { eye, flux } -> { clip, flux, spread } where the star is on its way to the diagram (diagram-stars.js)
  const vP = varying(vec3(0), 'vFluxP'); // the place in the profile, r / alpha (x, y), and (R / alpha)^2
  const vTint = varying(vec3(0), 'vFluxTint'); const vEdge = varying(float(0), 'vFluxEdge');
  const m = new THREE.NodeMaterial(); m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.vertexNode = Fn(() => {
    const dd = dust ? dust.nodes(colour) : null; const rgb = dd ? dd.rgb : colour.xyz; const ag = dd ? dd.ag : float(0);
    const eye = modelViewMatrix.mul(vec4(position, 1));
    // flux = 10^(-0.4 (M_G + A_G - G_ZERO - 5)) / d^2
    const flux0 = exp2(absG.add(ag).sub(G_ZERO + 5).mul(-0.4 * LOG2_10)).div(max(dot(eye.xyz, eye.xyz), 1e-12)); const gone = way ? way({ eye, flux: flux0 }) : null; const clip = gone ? gone.clip : cameraProjectionMatrix.mul(eye); const flux = gone ? gone.flux : flux0;
    const kept = uEye ? weight.mul(mix(float(1), float(1).sub(smoothstep(EYE.full, EYE.gone, float(G_ZERO).sub(log2(max(flux, 1e-30)).mul(2.5 / LOG2_10)))), uEye)) : weight;
    const g0 = select(colour.w.greaterThan(0.5), certaintySpread(float(1).div(max(range.x, 1e-6)).sub(1), OPS), float(1)); const g = gone ? gone.spread(g0) : g0;
    const peak = flux.mul(PSF_PEAK).div(g.mul(g)); const alpha = g.mul(PSF_ALPHA);
    // light.js psfRadius, psfInside
    const R = clamp(alpha.mul(exp2(log2(max(peak.mul(exposure).div(PSF.edge), 1e-12)).div(2 * PSF.beta))), g.mul(PSF.minRadius), PSF.maxRadius);
    const u = R.div(alpha).mul(R.div(alpha)); const cut = pow(u.add(1), -PSF.beta);
    const inside = float(1).sub(cut.mul(u.add(1))).sub(u.mul(cut).mul(PSF.beta - 1));
    const hidden = clip.w.lessThan(NEAR_W).or(absG.greaterThan(90)).or(kept.lessThanEqual(0));
    // the quad is centred on the star itself: a half side of R covers every pixel centre inside R
    const at = positionGeometry.xy.mul(R);
    vP.assign(vec3(at.div(alpha), u)); vEdge.assign(cut);
    vTint.assign(rgb.div(max(dot(rgb, vec3(...LUMA)), 1e-6)).mul(peak.div(inside)).mul(kept).mul(store));
    const ndc = clip.xy.div(clip.w).add(at.mul(dpr).mul(2).div(viewport));
    return select(hidden, vec4(2, 2, 2, 1), vec4(ndc, 0, 1));
  })();
  m.fragmentNode = Fn(() => {
    const x = dot(vP.xy, vP.xy).add(1); // x^-2.5 without pow: PSF.beta is 2.5
    return vec4(min(vTint.mul(max(inverseSqrt(x).div(x.mul(x)).sub(vEdge), 0)), vec3(STORE_MAX)), 1);
  })();
  return m;
}
