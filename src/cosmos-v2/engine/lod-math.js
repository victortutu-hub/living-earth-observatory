// COS-V2-03: the pure part of the level-of-detail probe (no DOM, no three.js). NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// The stars a cube does not draw one by one are drawn as their summed light. That light must equal, on screen, the light the
// omitted stars would have given as streaks, from where the camera stands. A star of light l (cosmos-scene.js: l = 10^(-0.26
// (m - 5.2)), m = M_G + 5 log10(d / 10)) is a gaussian of core c = dpr (0.6 + sqrt l) and peak 1.5 l, cut by a soft edge at
// RHO x c (smoothstep(0, 0.3, 1 - r / (RHO c))). Its light on screen is 1.5 l pi c^2 ETA.disc, as long as l <= UNRESOLVED_LIGHT
// (beyond it the disc is larger than RHO x c and the edge moves). A streak of length L keeps that light exactly: its peak is
// scaled by pi c^2 ETA.disc / (pi c^2 ETA.disc + sqrt(pi) c L ETA.line) (math.js streakPeakScale).
//
// So, with l = A d^-1.3 (A = 10^(-0.26 (M_G - 10.2))), the light of a faint star is a sum of three powers of the distance:
//   1.5 pi ETA.disc dpr^2 (0.36 A d^-1.3 + 1.2 A^1.5 d^-1.95 + A^2 d^-2.6),
// and a star without M_G has the fixed light BRIGHTNESS.unknown. For each cube, each of its 8 octants and each level of the
// list of stars (sorted brightest first) the sums of the weights A^p over the stars from that level on are kept with their first
// and second moments of position and their colour; the light at the camera is then the sum over the octants of
// W R^-2Q (1 - Q tr(C) / R^2 + 2 Q (Q + 1) r.C.r / R^4) (Q = 0.65 p; the second-order expansion around the weighted centre).
import { BRIGHTNESS, DISC_LIGHT, HALO, POINT_PX } from './v1-light.js';

/** The soft edge of a star's disc, in cores (STAR_VERTEX: radius = max(size / 2, 2.2 core)). */
export const RHO = 2.2;
const CORE0 = 0.6; // core = dpr (0.6 + sqrt(light))
const smoothEdge = (x) => { const t = Math.min(1, Math.max(0, x / 0.3)); return t * t * (3 - 2 * t); };
/** The light of the disc and of the line of a streak kept inside the soft edge, against an uncut gaussian (numerical). */
export const ETA = Object.freeze((() => {
  const N = 20000; let disc = 0; let line = 0; const du = RHO / N;
  for (let k = 0; k < N; k += 1) { const u = (k + 0.5) * du; const e = Math.exp(-u * u) * smoothEdge(1 - u / RHO); disc += e * 2 * u * du; line += e * du; }
  return { disc, line: (2 * line) / Math.sqrt(Math.PI) };
})());
/** The brightest light for which the disc of a star is RHO x its core (the drawn size, POINT_PX, is smaller). */
export const UNRESOLVED_LIGHT = (() => { const s = (RHO * CORE0) / (0.5 * POINT_PX.scale - RHO); return s * s * 0.999; })();

/** The light of a faint star (light <= UNRESOLVED_LIGHT) summed over its pixels, at dpr. */
export const faintScreenLight = (light, dpr = 1) => HALO.peak * light * Math.PI * dpr * dpr * (CORE0 + Math.sqrt(light)) ** 2 * ETA.disc;
/**
 * COS-V2-09: the light of a star of any light summed over its pixels, as the point material draws it (light capped at DISC_LIGHT, size
 * from POINT_PX, core, the soft edge at the larger of size / 2 and RHO cores, peak capped at 5): the faint formula when the edge is at
 * RHO cores, else the integral of the disc (200 rings). The certainty spread does not change it (core and edge x g, peak / g^2).
 */
export function screenLightOf(light, dpr = 1) {
  const l = Math.min(light, DISC_LIGHT); const size = Math.min(POINT_PX.max, Math.max(POINT_PX.min, Math.sqrt(l) * POINT_PX.scale));
  const core = dpr * Math.min(Math.sqrt(l) + CORE0, 6); const radius = Math.max(size * 0.5 * dpr, core * RHO); const peak = Math.min(l * HALO.peak, 5);
  if (radius <= core * RHO * (1 + 1e-12)) return peak * Math.PI * core * core * ETA.disc;
  const N = 200; const dr = radius / N; let s = 0;
  for (let k = 0; k < N; k += 1) { const r = (k + 0.5) * dr; s += Math.exp(-(r / core) * (r / core)) * smoothEdge(1 - r / radius) * 2 * Math.PI * r * dr; }
  return peak * s;
}
/** COS-V2-09: the factor of the light of a star dimmed by A_G mag (light = 10^(-0.4 exponent m)). */
export const dimming = (ag) => 10 ** (-0.4 * BRIGHTNESS.exponent * ag);
/** A = 10^(-0.4 exponent (M_G - zero - 5)): light = A d^-(2 exponent). */
export const lightScale = (absG) => 10 ** (-0.4 * BRIGHTNESS.exponent * (absG - BRIGHTNESS.zero - 5));
const D_POWER = 2 * BRIGHTNESS.exponent; // light = A d^-1.3
export const starLightAt = (absG, d) => (absG >= 90 ? BRIGHTNESS.unknown : lightScale(absG) * d ** -D_POWER);

/** The terms of the light of a faint star: weight A^p, distance power 2 Q = p x 1.3, coefficient. The last: no M_G. */
export const TERMS = Object.freeze([
  Object.freeze({ p: 1, coef: CORE0 * CORE0 }), Object.freeze({ p: 1.5, coef: 2 * CORE0 }), Object.freeze({ p: 2, coef: 1 }),
  Object.freeze({ p: 0, coef: BRIGHTNESS.unknown * (CORE0 + Math.sqrt(BRIGHTNESS.unknown)) ** 2 }),
]);
const NT = TERMS.length; const NV = 13; // W, Sx, Sy, Sz, Sxx, Syy, Szz, Sxy, Sxz, Syz, Sr, Sg, Sb
/** The numbers summed per level of a cube (8 octants x TERMS x 13). COS-V2-05: exported for the hosting estimate. */
export const PER_LEVEL = 8 * NT * NV;
/** The light every unit of term weight gives at distance 1 pc, at dpr 1 (pixels). */
const UNIT = HALO.peak * Math.PI * ETA.disc;

/** The levels of a cube of n stars: 0, 16, 32, 64 ... (doubling) and n. */
export function levelsOf(n, first = 16) {
  const k = [0]; for (let v = first; v < n; v *= 2) k.push(v);
  if (n > 0) k.push(n);
  return Int32Array.from(k);
}

/**
 * The sums of a cube, for each level (the stars from that level to the end). stars: the arrays of readTiles (position, colour,
 * absG), the block's first star and count; center: the cube's centre (moments are kept relative to it).
 */
export function summariseBlock({ position, colour, absG }, first, count, center) {
  const levels = levelsOf(count); const sums = new Float64Array(levels.length * PER_LEVEL); const brightest = new Float64Array(levels.length);
  const run = new Float64Array(PER_LEVEL); let j = levels.length - 1;
  // The last level (n) holds nothing: its sums stay zero.
  brightest[j] = 0;
  for (let i = count - 1; i >= 0; i -= 1) {
    const k = first + i; const x = position[k * 3] - center[0]; const y = position[k * 3 + 1] - center[1]; const z = position[k * 3 + 2] - center[2];
    const o = (x >= 0 ? 1 : 0) | (y >= 0 ? 2 : 0) | (z >= 0 ? 4 : 0);
    const r = colour[k * 4] / 255; const g = colour[k * 4 + 1] / 255; const b = colour[k * 4 + 2] / 255;
    const m = absG[k]; const a = m >= 90 ? 0 : lightScale(m);
    for (let t = 0; t < NT; t += 1) {
      const w = TERMS[t].p === 0 ? (m >= 90 ? 1 : 0) : (a > 0 ? a ** TERMS[t].p : 0);
      if (w === 0) continue;
      const base = (o * NT + t) * NV;
      run[base] += w; run[base + 1] += w * x; run[base + 2] += w * y; run[base + 3] += w * z;
      run[base + 4] += w * x * x; run[base + 5] += w * y * y; run[base + 6] += w * z * z; run[base + 7] += w * x * y; run[base + 8] += w * x * z; run[base + 9] += w * y * z;
      run[base + 10] += w * r; run[base + 11] += w * g; run[base + 12] += w * b;
    }
    if (j > 0 && i === levels[j - 1]) { j -= 1; sums.set(run, j * PER_LEVEL); brightest[j] = m >= 90 ? 0 : a; }
  }
  return { levels, sums, brightest, center };
}

/**
 * The summed light at the camera of the stars of a cube from level j on, per octant: rgb light on screen (pixels x linear
 * colour, at dpr) and where to draw it (the light-weighted centre and spread, pc). out: Float64Array(8 x 7) [r, g, b, x, y, z, s].
 * COS-V2-09, absorb (null: none): (x, y, z, r, g, b, o) -> { tau, f: [fr, fg, fb] } for octant o, called once at its centre (the mean
 * place of its first term) with its mean colour: every star of the octant is taken as dimmed by the same A_G (light x tau, tau =
 * dimming(A_G)), so a term of weight A^p gives tau^p of its light (the star without M_G, p = 0, is not dimmed), and its colour is
 * reddened by the factors f. COS-V2-09b: tau may exceed 1 (the differential correction of the observed light: less dust on the camera's
 * line than on the Sun's); the caller clips the octant at its light with the dust taken away.
 */
export function diffuseAt(summary, j, camera, dpr, out = new Float64Array(56), weight = 1, absorb = null) {
  const { sums, center } = summary; const base0 = j * PER_LEVEL; const k = UNIT * dpr * dpr * weight;
  for (let o = 0; o < 8; o += 1) {
    let lr = 0; let lg = 0; let lb = 0; let cw = 0; let cx = 0; let cy = 0; let cz = 0; let cs = 0;
    let tau = 1; let fr = 1; let fg = 1; let fb = 1;
    if (absorb) {
      for (let t = 0; t < NT; t += 1) {
        const s = base0 + (o * NT + t) * NV; const W = sums[s]; if (!(W > 0)) continue;
        const a = absorb(sums[s + 1] / W + center[0], sums[s + 2] / W + center[1], sums[s + 3] / W + center[2], sums[s + 10] / W, sums[s + 11] / W, sums[s + 12] / W, o);
        tau = a.tau; [fr, fg, fb] = a.f; break;
      }
    }
    for (let t = 0; t < NT; t += 1) {
      const s = base0 + (o * NT + t) * NV; const W = sums[s]; if (!(W > 0)) continue;
      const mx = sums[s + 1] / W; const my = sums[s + 2] / W; const mz = sums[s + 3] / W;
      const cxx = sums[s + 4] / W - mx * mx; const cyy = sums[s + 5] / W - my * my; const czz = sums[s + 6] / W - mz * mz;
      const cxy = sums[s + 7] / W - mx * my; const cxz = sums[s + 8] / W - mx * mz; const cyz = sums[s + 9] / W - my * mz;
      let f = W;
      const Q = 0.5 * D_POWER * TERMS[t].p;
      if (Q > 0) {
        const rx = mx + center[0] - camera[0]; const ry = my + center[1] - camera[1]; const rz = mz + center[2] - camera[2];
        const R2 = rx * rx + ry * ry + rz * rz; const tr = cxx + cyy + czz;
        const rCr = rx * rx * cxx + ry * ry * cyy + rz * rz * czz + 2 * (rx * ry * cxy + rx * rz * cxz + ry * rz * cyz);
        f = W * R2 ** -Q * (1 - (Q * tr) / R2 + (2 * Q * (Q + 1) * rCr) / (R2 * R2));
      }
      const light = f * TERMS[t].coef * k * (absorb && TERMS[t].p > 0 ? tau ** TERMS[t].p : 1);
      lr += light * (sums[s + 10] / W) * fr; lg += light * (sums[s + 11] / W) * fg; lb += light * (sums[s + 12] / W) * fb;
      cw += light; cx += light * mx; cy += light * my; cz += light * mz; cs += light * Math.max(0, cxx + cyy + czz);
    }
    const p = o * 7; out[p] = lr; out[p + 1] = lg; out[p + 2] = lb;
    if (cw > 0) { out[p + 3] = cx / cw + center[0]; out[p + 4] = cy / cw + center[1]; out[p + 5] = cz / cw + center[2]; out[p + 6] = Math.sqrt(cs / cw / 3); }
    else { out[p + 3] = center[0]; out[p + 4] = center[1]; out[p + 5] = center[2]; out[p + 6] = 0; }
  }
  return out;
}

/** The same light, star by star (to check diffuseAt): rgb on screen of the stars [from, to) of a block, at dpr. */
export function exactLight({ position, colour, absG }, from, to, camera, dpr) {
  const out = [0, 0, 0];
  for (let k = from; k < to; k += 1) {
    const d = Math.hypot(position[k * 3] - camera[0], position[k * 3 + 1] - camera[1], position[k * 3 + 2] - camera[2]);
    const l = faintScreenLight(starLightAt(absG[k], d), dpr);
    for (let c = 0; c < 3; c += 1) out[c] += (l * colour[k * 4 + c]) / 255;
  }
  return out;
}

// ---- Choosing the cubes.
/** The camera's frame: forward, right, up (unit vectors; up of the scene is +z, as cosmos-camera.js; COS-V2-16: or the view's own `up`). */
export function cameraFrame({ position, forward, fovDeg, up = null }, aspect, heightPx) {
  const n = Math.hypot(...forward); const f = forward.map((v) => v / n);
  let r = up ? [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]] : [f[1], -f[0], 0]; const rn = Math.hypot(...r) || 1; r = r.map((v) => v / rn); // forward x (0, 0, 1)
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const tanV = Math.tan((fovDeg * Math.PI) / 360); const tanH = tanV * aspect;
  return { position, f, r, u, tanV, tanH, focalPx: heightPx / (2 * tanV) };
}
/** True when a sphere (centre, radius) is at least partly inside the view (the four sides and behind the camera). */
export function sphereInView(frame, c, radius) {
  const d = [c[0] - frame.position[0], c[1] - frame.position[1], c[2] - frame.position[2]];
  const z = d[0] * frame.f[0] + d[1] * frame.f[1] + d[2] * frame.f[2]; if (z < -radius) return false;
  const x = d[0] * frame.r[0] + d[1] * frame.r[1] + d[2] * frame.r[2]; const y = d[0] * frame.u[0] + d[1] * frame.u[1] + d[2] * frame.u[2];
  const side = (a, tan) => (Math.abs(a) - z * tan) / Math.sqrt(1 + tan * tan) <= radius;
  return side(x, frame.tanH) && side(y, frame.tanV);
}
/** The distance from a point to a cube (0 inside). */
export function boxDistance(p, c, h) {
  const dx = Math.max(0, Math.abs(p[0] - c[0]) - h); const dy = Math.max(0, Math.abs(p[1] - c[1]) - h); const dz = Math.max(0, Math.abs(p[2] - c[2]) - h);
  return Math.hypot(dx, dy, dz);
}

/** Level and fade for a wanted number of stars c in a cube: stars [0, K_j) whole, [K_j, K_j+1) at weight f. */
export function levelFor(levels, c) {
  const last = levels.length - 1;
  if (c >= levels[last]) return { j: last, f: 0 };
  let j = 0; while (j < last && levels[j + 1] <= c) j += 1;
  return { j, f: (c - levels[j]) / (levels[j + 1] - levels[j]) };
}

/**
 * Chooses, for every leaf, how many of its stars are drawn as stars: c = clamp(kappa P^2, K_min, n), P the cube's size on screen
 * (px; half side over the distance to the cube), kappa the largest value that keeps the stars drawn within the budget. K_min:
 * the first level whose stars are all faint (light <= UNRESOLVED_LIGHT even at the nearest point of the cube), so a summed light
 * never stands for a star the screen would show as a disc, and at least the leaf's `protected` stars (COS-V2-04: the stars not
 * from Gaia, first in the block). The near block (within 25 pc) is never summed: always all its stars.
 * leaves: [{ summary, half, count, protected?, hidden?, whole? }]; returns { kappa, stars, instances, mandatory, overBudget, choice: [{ j, f, visible }] }.
 * COS-V2-10 (the tiers, tiers.js): a leaf marked hidden is never chosen; a leaf marked whole is drawn with all its stars (never summed).
 */
export function chooseLevels(leaves, frame, { budget, nearCount = 0, lightLimit = UNRESOLVED_LIGHT }) {
  const n = leaves.length; const P2 = new Float64Array(n); const cMin = new Float64Array(n); const visible = new Uint8Array(n);
  let mandatory = nearCount;
  for (let i = 0; i < n; i += 1) {
    const { summary, half, count } = leaves[i];
    visible[i] = !leaves[i].hidden && sphereInView(frame, summary.center, half * Math.sqrt(3)) ? 1 : 0;
    if (!visible[i]) continue;
    if (leaves[i].whole) { P2[i] = 0; cMin[i] = count; mandatory += count; continue; }
    const d = boxDistance(frame.position, summary.center, half);
    if (d <= 0) { P2[i] = Infinity; cMin[i] = count; mandatory += count; continue; }
    P2[i] = ((half * frame.focalPx) / d) ** 2;
    const dPow = d ** -D_POWER; let j = 0;
    const keep = leaves[i].protected ?? 0;
    while (j < summary.levels.length - 1 && (summary.levels[j] < keep || summary.brightest[j] * dPow > lightLimit)) j += 1;
    cMin[i] = summary.levels[j]; mandatory += cMin[i];
  }
  // COS-V2-04: kappa 0 (over budget) times P^2 = Infinity (the camera inside the cube) is NaN, which made such a cube all summed light.
  const want = (i, kappa) => Math.min(leaves[i].count, Math.max(cMin[i], kappa > 0 ? kappa * P2[i] : 0));
  // COS-V2-14: the same sum over the visible leaves only, kept side by side (this search was the dearest part of a frame's choice)
  let m = 0; const vCount = new Float64Array(n); const vMin = new Float64Array(n); const vP2 = new Float64Array(n);
  for (let i = 0; i < n; i += 1) if (visible[i]) { vCount[m] = leaves[i].count; vMin[m] = cMin[i]; vP2[m] = P2[i]; m += 1; }
  const total = (kappa) => { let s = nearCount; for (let i = 0; i < m; i += 1) { const k = kappa * vP2[i]; const c = k > vMin[i] ? k : vMin[i]; s += c < vCount[i] ? c : vCount[i]; } return s; };
  let kappa = 0;
  if (mandatory < budget) {
    let lo = -30; let hi = 30; // log10 kappa
    for (let k = 0; k < 80; k += 1) { const mid = (lo + hi) / 2; if (mid === lo) break; if (total(10 ** mid) <= budget) lo = mid; else hi = mid; }
    kappa = 10 ** lo;
  }
  const choice = new Array(n); let stars = nearCount; let instances = nearCount;
  for (let i = 0; i < n; i += 1) {
    if (!visible[i]) { choice[i] = { j: 0, f: 0, visible: false, c: 0 }; continue; }
    const c = want(i, kappa);
    const { j, f } = levelFor(leaves[i].summary.levels, c);
    choice[i] = { j, f, visible: true, c }; stars += c;
    instances += f > 0 ? leaves[i].summary.levels[j + 1] : leaves[i].summary.levels[j];
  }
  return { kappa, stars, instances, mandatory, overBudget: mandatory > budget, choice };
}
/** COS-V2-20: the share of a list of distances, in order, that lie within R: 0 before the first, 1 from the last on, straight between two of them (it never jumps and never falls as R grows). */
export function shareReached(list, R) {
  const n = list.length; if (R <= list[0]) return 0; if (R >= list[n - 1]) return 1; let a = 0; let b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= R) a = m; else b = m; }
  return (a + (R - list[a]) / (list[b] - list[a])) / (n - 1);
}
