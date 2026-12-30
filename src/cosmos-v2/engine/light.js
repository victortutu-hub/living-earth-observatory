// COS-V2-12: the physical light of Living Cosmos v2. Pure (no DOM, no three.js). NOT DEPLOYED (the engine of Living Cosmos v2).
//
// Every star gives light in proportion to its flux, flux = 10^(-0.4 (G - G_ZERO)), G the apparent magnitude at the camera, with its
// dust (transmission 10^(-0.4 A_G)). Everything is added linearly in an HDR image; the image is turned into screen values once, at
// the end (exposure, tone curve, sRGB). The light until COS-V2-11 was flux^0.65, compressed per star and then added.
//
// Units: flux 1 = a star of G = 5.2 (the zero of cosmos-scene.js). A pixel holds the flux per CSS px^2 (the sum over the drawing
// buffer is flux x dpr^2). The colour of a star is scaled to luminance 1 (Rec. 709 weights), so the LUMINANCE of the image adds up to
// the G flux whatever the colours: that is what the checks measure. (Luminance stands for the G band: an approximation.)
import { BRIGHTNESS } from './v1-light.js';

export const G_ZERO = BRIGHTNESS.zero;
export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);
export const lumaOf = (r, g, b) => LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
export const fluxOfG = (g) => 10 ** (-0.4 * (g - G_ZERO));
/** The share of the light left by A_G mag of dust. */
export const transmission = (ag) => 10 ** (-0.4 * ag);
/** flux = fluxScale(M_G) / d^2, d in pc. */
export const fluxScale = (absG) => 10 ** (-0.4 * (absG - G_ZERO - 5));

/**
 * COS-V2-20: "As the eye sees it", for the sky from a place. A star brighter than magnitude `full` keeps the light worked out for it; a fainter one fades out softly and is gone at
 * `gone`. background: what is left of the light of the sky map and of the summed light of the cubes; ev: the exposure under the
 * automatic one, which alone would bring that glow back to where it was. full: the limit of the Bright Star Catalogue (Hoffleit & Warren 1991,
 * VizieR V/50), a star list of what the naked eye sees; a magnitude V, compared here with G.
 */
export const EYE = Object.freeze({ full: 6.5, gone: 7, background: 0.2, ev: -1.5 });
/** The share of its light a star of magnitude g keeps in that view (star-flux.js does the same). */
export const eyeKeep = (g) => { const t = Math.min(1, Math.max(0, (EYE.gone - g) / (EYE.gone - EYE.full))); return t * t * (3 - 2 * t); };

// ---- The profile of a star: the Moffat function (Moffat 1969, A&A 3, 455), as normalised in Trujillo et al. 2001 (MNRAS 328, 977,
// eq. 1): I(r) = (beta - 1) / (pi alpha^2) [1 + (r / alpha)^2]^-beta, FWHM = 2 alpha sqrt(2^(1/beta) - 1). beta = 2.5: the default of
// IRAF and the low end (the widest wings) of real images, 2.5 - 4 (same paper, 2.4 and 3.2). It is a telescope's profile through air.
// Approximations: the FWHM is a choice of the display (1.8 CSS px, not an angle); no diffraction spikes, the same in every colour; the
// profile is cut at a radius R where it falls below EDGE on the screen, lowered by its value there (no step) and scaled so the light
// inside R is exactly the flux. The glow around a bright star is this profile's wings, nothing else.
export const PSF = Object.freeze({ fwhm: 1.8, beta: 2.5, minRadius: 2, maxRadius: 256, edge: 3e-4 });
export const PSF_ALPHA = PSF.fwhm / (2 * Math.sqrt(2 ** (1 / PSF.beta) - 1));
export const PSF_PEAK = (PSF.beta - 1) / (Math.PI * PSF_ALPHA * PSF_ALPHA);
/** The share of the light of the lowered profile inside R, before the scaling; u = (R / alpha)^2. */
export const psfInside = (u) => 1 - (1 + u) ** (1 - PSF.beta) - (PSF.beta - 1) * u * (1 + u) ** -PSF.beta;
/** The radius (CSS px) at which a star is cut; spread: how much its certainty widens it (math.js certaintySpread). */
export function psfRadius(flux, exposure = 1, spread = 1) {
  const reach = PSF_ALPHA * spread * ((PSF_PEAK / (spread * spread)) * flux * exposure / PSF.edge) ** (1 / (2 * PSF.beta));
  return Math.min(PSF.maxRadius, Math.max(PSF.minRadius * spread, reach));
}
/** The light per CSS px^2 at r CSS px from a star of flux 1 cut at R. */
export function psfAt(r, R, spread = 1) {
  if (r >= R) return 0;
  const a = PSF_ALPHA * spread; const u = (R / a) ** 2;
  return ((PSF_PEAK / (spread * spread)) * ((1 + (r / a) ** 2) ** -PSF.beta - (1 + u) ** -PSF.beta)) / psfInside(u);
}

// ---- The summed light of a cube, in flux: one term A / d^2 (A = fluxScale(M_G)) instead of the three powers of lod-math.js.
const NV = 13; // W, Sx, Sy, Sz, Sxx, Syy, Szz, Sxy, Sxz, Syz, Sr, Sg, Sb (colours of luminance 1)
export const FLUX_PER_LEVEL = 8 * NV;
export const FLUX_LIGHT_FORMAT = 'luminomorphism.cosmos-flux-light/1';
/** The sums of a cube for each level (the stars from that level on), as lod-math.js summariseBlock: Float64Array(levels x FLUX_PER_LEVEL). */
export function summariseFlux({ position, colour, absG }, first, levels, center) {
  const count = levels[levels.length - 1]; const sums = new Float64Array(levels.length * FLUX_PER_LEVEL); const run = new Float64Array(FLUX_PER_LEVEL); let j = levels.length - 1;
  for (let i = count - 1; i >= 0; i -= 1) {
    const k = first + i;
    if (absG[k] < 90) { // a star without a magnitude has no light (COS-V2-07c)
      const x = position[k * 3] - center[0]; const y = position[k * 3 + 1] - center[1]; const z = position[k * 3 + 2] - center[2];
      const b = ((x >= 0 ? 1 : 0) | (y >= 0 ? 2 : 0) | (z >= 0 ? 4 : 0)) * NV; const w = fluxScale(absG[k]);
      const r = colour[k * 4]; const g = colour[k * 4 + 1]; const bl = colour[k * 4 + 2]; const c = w / lumaOf(r, g, bl);
      run[b] += w; run[b + 1] += w * x; run[b + 2] += w * y; run[b + 3] += w * z;
      run[b + 4] += w * x * x; run[b + 5] += w * y * y; run[b + 6] += w * z * z; run[b + 7] += w * x * y; run[b + 8] += w * x * z; run[b + 9] += w * y * z;
      run[b + 10] += c * r; run[b + 11] += c * g; run[b + 12] += c * bl;
    }
    while (j > 0 && i === levels[j - 1]) { j -= 1; sums.set(run, j * FLUX_PER_LEVEL); }
  }
  return sums;
}
/**
 * The flux at the camera of the stars of a cube from level j on, per octant (the arguments and `out` of lod-math.js diffuseAt). The
 * expansion around the octant's centre is of the same second order: W / R^2 (1 - tr(C) / R^2 + 4 r.C.r / R^4). absorb: tau is the
 * transmission in flux; the reddened colour is scaled back to luminance 1.
 */
export function diffuseFluxAt({ sums, center }, j, camera, dpr, out = new Float64Array(56), weight = 1, absorb = null) {
  const base = j * FLUX_PER_LEVEL; const k = dpr * dpr * weight;
  for (let o = 0; o < 8; o += 1) {
    const s = base + o * NV; const p = o * 7; const W = sums[s];
    if (!(W > 0)) { out[p] = 0; out[p + 1] = 0; out[p + 2] = 0; out[p + 3] = center[0]; out[p + 4] = center[1]; out[p + 5] = center[2]; out[p + 6] = 0; continue; }
    const mx = sums[s + 1] / W; const my = sums[s + 2] / W; const mz = sums[s + 3] / W;
    const cxx = sums[s + 4] / W - mx * mx; const cyy = sums[s + 5] / W - my * my; const czz = sums[s + 6] / W - mz * mz;
    const cxy = sums[s + 7] / W - mx * my; const cxz = sums[s + 8] / W - mx * mz; const cyz = sums[s + 9] / W - my * mz;
    const x = mx + center[0]; const y = my + center[1]; const z = mz + center[2]; const rx = x - camera[0]; const ry = y - camera[1]; const rz = z - camera[2];
    const R2 = rx * rx + ry * ry + rz * rz; const tr = Math.max(0, cxx + cyy + czz);
    const rCr = rx * rx * cxx + ry * ry * cyy + rz * rz * czz + 2 * (rx * ry * cxy + rx * rz * cxz + ry * rz * cyz);
    let light = (k * W * (1 - tr / R2 + (4 * rCr) / (R2 * R2))) / R2;
    let r = sums[s + 10] / W; let g = sums[s + 11] / W; let b = sums[s + 12] / W;
    if (absorb) { const a = absorb(x, y, z, r, g, b, o); light *= a.tau; r *= a.f[0]; g *= a.f[1]; b *= a.f[2]; const l = lumaOf(r, g, b); r /= l; g /= l; b /= l; }
    out[p] = light * r; out[p + 1] = light * g; out[p + 2] = light * b; out[p + 3] = x; out[p + 4] = y; out[p + 5] = z; out[p + 6] = Math.sqrt(tr / 3);
  }
  return out;
}
/** The sums of a leaf from flux-light.bin (tools/cosmos-v2/build-flux-light.mjs): NaN below `from` (protected stars, never summed), 0 for the last level. */
export function decodeFluxLight(buffer, { offset, from, stored }, levelCount, which) {
  const sums = new Float64Array(levelCount * FLUX_PER_LEVEL); sums.fill(Number.NaN, 0, from * FLUX_PER_LEVEL);
  const n = stored * FLUX_PER_LEVEL; const at = offset + (which === 'dustRemoved' ? n * 4 : 0);
  sums.set(new Float32Array(buffer, at, n), from * FLUX_PER_LEVEL); return sums;
}

// ---- From the HDR image to the screen, once.
/**
 * The exposure rule, adaptive: exposure = KEY x 2^EV / Lavg, Lavg = exp(mean(ln(DELTA + L))) the log-average luminance of the view
 * (Reinhard et al. 2002, SIGGRAPH, eq. 1 and 2), KEY = 0.045, the value they give for the darkest (low-key) scenes. EV: the slider.
 * When the view changes the exposure goes to its new value with the time constant ADAPT_S. Then the curve L / (1 + L) (their eq. 3),
 * applied to the largest channel, the other two scaled by the same factor: hue and saturation stay, no channel is cut.
 */
export const EXPOSURE = Object.freeze({ key: 0.045, delta: 1e-9, adaptS: 0.7, evMin: -4, evMax: 4, min: 1e-6, max: 1e7 });
export const exposureFor = (logMean, ev = 0) => Math.min(EXPOSURE.max, Math.max(EXPOSURE.min, (EXPOSURE.key * 2 ** ev) / Math.exp(logMean)));
/**
 * The scale of the stored numbers: the image holds light x storeScale, a power of 2 (exact) near 4 x the exposure at EV 0, taken out again
 * wherever the image is read. A half float keeps 11 bits down to 6e-5 and nothing under 6e-8: without it a lone star of G 20 lost half its
 * light. It changes no light: only where the numbers sit in the format. STORE_MAX: the most one star writes into a pixel (a half float
 * ends at 65,504): at a scale of 256 a star of G -2.3, brighter than any star seen from the Sun; near a star its core is cut there, white long before.
 */
export const STORE_MAX = 60000;
export const storeScale = (logMean) => 2 ** Math.min(14, Math.max(-20, Math.round(Math.log2(4 * exposureFor(logMean)))));
/** One step of the adaptation (seconds dt), in ln; arrives (within 0.5 %) instead of creeping. */
export function adapt(current, target, dt) {
  const d = Math.log(target / current); if (Math.abs(d) < 0.005) return target;
  return current * Math.exp(d * (1 - Math.exp(-dt / EXPOSURE.adaptS)));
}
/**
 * The cinematic look (COS-V2-12b), off by default: the same HDR image, on the light already exposed, in this order:
 *   1 glow        only from the pixels above `threshold` (in units of the light the curve turns into half white: L = 1): brightPart,
 *                 blurred with 3 gaussians (glowPx: their sigma in px on a screen 1080 px high, scaled with its height; glowWeights),
 *                 times `glow`, added. glowCap: the most a pixel gives, softly: without it the halo of
 *                 a star like Antares is nearly twice as wide;
 *   2 exposureEv  the light x 2^exposureEv;
 *   3 contrast    around the exposure key: L' = L (L / KEY)^contrast, L the luminance, all channels by the same factor (the hue stays);
 *   4 saturation  the distance of the colour from grey;
 * then the tone curve of the physical light.
 */
export const CINEMATIC = Object.freeze({ glow: 0.5, threshold: 3, glowCap: 100, glowPx: Object.freeze([6, 20, 56]), glowWeights: Object.freeze([0.5, 0.3, 0.2]), exposureEv: -0.7, contrast: 0.35, saturation: 1.2 });
export const NEUTRAL = Object.freeze({ ...CINEMATIC, glow: 0, exposureEv: 0, contrast: 0, saturation: 1 });
export const GLOW_REF_PX = 1080;
/** What a pixel of exposed light rgb gives to the glow. */
export function brightPart(rgb, look = CINEMATIC) {
  const m = Math.max(...rgb); const t = m - look.threshold; if (!(t > 0)) return [0, 0, 0];
  const e = t / (1 + t / look.glowCap); return rgb.map((v) => (v / m) * e);
}
/** The label shown while it is on, from the values in use; null when nothing is changed. */
export function cinematicLabel(v) {
  const f = (x) => String(Math.round(x * 100) / 100); const parts = [];
  if (v.contrast !== 0) parts.push(`contrast x${f(1 + v.contrast)}`);
  if (v.exposureEv !== 0) parts.push(`exposure ${v.exposureEv > 0 ? '+' : ''}${f(v.exposureEv)} EV`);
  if (v.glow > 0) parts.push('glow on the brightest stars');
  if (v.saturation !== 1) parts.push(`saturation x${f(v.saturation)}`);
  return parts.length ? `CINEMATIC: ${parts.join(', ')}` : null;
}
export const srgbEncode = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
export const srgbDecode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** The screen value (sRGB, 0..1) of an HDR pixel, as the final pass of hdr.js; glow: the blurred brightPart there (exposed light). */
export function toScreen(rgb, exposure, look = NEUTRAL, glow = [0, 0, 0]) {
  let c = rgb.map((v, i) => (v * exposure + look.glow * glow[i]) * 2 ** look.exposureEv);
  const y0 = lumaOf(...c); if (!(y0 > 0)) return [0, 0, 0];
  const k = (y0 / EXPOSURE.key) ** look.contrast; c = c.map((v) => v * k); const y = y0 * k;
  c = c.map((v) => Math.max(0, y + (v - y) * look.saturation)); const m = Math.max(...c);
  return c.map((v) => srgbEncode(v / (1 + m)));
}
/** The contrast of a finished image (sRGB values, 4 per pixel): its luminance at the 10th, 50th and 99th percentile, and p99 / p10. */
export function contrastOf(px) {
  const n = px.length / 4; const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) y[i] = lumaOf(srgbDecode(px[i * 4]), srgbDecode(px[i * 4 + 1]), srgbDecode(px[i * 4 + 2]));
  y.sort(); const at = (q) => y[Math.min(n - 1, Math.floor(q * n))]; const p10 = at(0.1); const p99 = at(0.99);
  return { p10, p50: at(0.5), p99, ratio: p99 / p10 };
}
