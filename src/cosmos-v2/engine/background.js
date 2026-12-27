// COS-V2-11: the background of the sky (the Milky Way) from the light Gaia DR4 measured, with the light of the stars drawn one by one
// taken away, so that the light of the whole sky seen from the Sun stays the same whichever tiers are on. Pure (no DOM, no three.js).
// NOT DEPLOYED (the engine of Living Cosmos v2).
//
// Two parts, both in flux (light.js), seen from the Sun (format /2, COS-V2-12b: the compressed light of COS-V2-11 is gone):
//   - the faint light (sources with G >= BRIGHT_G or without G): per HEALPix cell (nested, the level of the map) the summed flux that
//     the archive computed (tools/cosmos-flux-map.mjs), spread evenly over the cell;
//   - the bright stars (G < BRIGHT_G, about 22,000 in DR4; the stars Gaia lacks): one point each, at infinity (lod.js).
// COS-V2-13 (format /3): per cell also the sum of the squares of the fluxes, so that the light left after the subtraction says how many
// stars it comes from; where they are few it is spread over its neighbours, for the display (smooth.js; the total is kept).
// The stars of the tiers that are on are taken away: the faint ones from their cell (per tier, the sums of the level set built by
// tools/cosmos-v2/build-background.mjs, cell from the source_id), the bright ones star by star.
import { G_ZERO, lumaOf } from './light.js';
import { NOISE, createSmoother, sigmaDeg, starsBehind, varianceFor } from './smooth.js';

export const BACKGROUND_FORMAT = 'luminomorphism.cosmos-v2-background/3';
export const BRIGHT_G = 7.06;

// ---- HEALPix, nested (Gorski et al. 2005; healpix_base ang2pix_nest_z_phi). The cell of a Gaia source is source_id >> (35 + 2 (12 - L)).
const spread = (v) => { let x = v & 0xffff; x = (x | (x << 8)) & 0x00ff00ff; x = (x | (x << 4)) & 0x0f0f0f0f; x = (x | (x << 2)) & 0x33333333; x = (x | (x << 1)) & 0x55555555; return x >>> 0; };
/** The nested cell of (z = cos theta, phi) at nside (a power of 2 up to 2^13). */
export function ang2pixNest(nside, z, phi) {
  const za = Math.abs(z); let tt = (phi / (Math.PI / 2)) % 4; if (tt < 0) tt += 4;
  let face; let ix; let iy;
  if (za <= 2 / 3) {
    const t1 = nside * (0.5 + tt); const t2 = nside * (z * 0.75);
    const jp = Math.floor(t1 - t2); const jm = Math.floor(t1 + t2);
    const ifp = Math.floor(jp / nside); const ifm = Math.floor(jm / nside);
    face = ifp === ifm ? (ifp | 4) : ifp < ifm ? ifp : ifm + 8;
    ix = jm & (nside - 1); iy = nside - (jp & (nside - 1)) - 1;
  } else {
    const ntt = Math.min(3, Math.floor(tt)); const tp = tt - ntt; const tmp = nside * Math.sqrt(3 * (1 - za));
    const jp = Math.min(nside - 1, Math.floor(tp * tmp)); const jm = Math.min(nside - 1, Math.floor((1 - tp) * tmp));
    if (z >= 0) { face = ntt; ix = nside - jm - 1; iy = nside - jp - 1; } else { face = ntt + 8; ix = jp; iy = jm; }
  }
  return face * nside * nside + spread(ix) + 2 * spread(iy);
}
/** The cell of a unit vector in ICRS. */
export const cellOfIcrs = (nside, x, y, z) => ang2pixNest(nside, Math.max(-1, Math.min(1, z)), Math.atan2(y, x));
/** The cell of (ra, dec) in degrees. */
export function cellOfRaDec(nside, raDeg, decDeg) {
  const r = (raDeg * Math.PI) / 180; const d = (decDeg * Math.PI) / 180;
  return cellOfIcrs(nside, Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d));
}
/** The cell at level L of a Gaia source_id (string or BigInt). */
export const cellOfSourceId = (id, level) => Number(BigInt(id) >> BigInt(35 + 2 * (12 - level)));
/** A galactic unit vector (the app's frame) -> ICRS, with the matrix ICRS -> galactic of the level index (its transpose). */
export const galacticToIcrs = (m, g) => [0, 1, 2].map((c) => m[0][c] * g[0] + m[1][c] * g[1] + m[2][c] * g[2]);
/** (ra, dec) degrees -> galactic unit vector. */
export function raDecToGalactic(m, raDeg, decDeg) {
  const r = (raDeg * Math.PI) / 180; const d = (decDeg * Math.PI) / 180; const v = [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)];
  return m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
}

// ---- The subtraction.
/**
 * The faint background for the tiers that are on. total: Float32Array/Float64Array per cell (light or flux); tiers: one array per
 * tier (what the stars of that tier drawn one by one give in the cell); on: booleans. A cell where the stars drawn give more than
 * the total (the 0.1 mag steps of M_G, a star whose cell differs) is set to 0 and counted (`negative`: the number of such cells,
 * `deficit`: the light they lack, `worst`: the largest lack of one cell, as a share of its total).
 * Returns { background (Float64Array), drawn, total, sum, negative, deficit, worst }.
 */
export function subtract(total, tiers, on, out = null) {
  const n = total.length; const bg = out ?? new Float64Array(n);
  let drawn = 0; let sum = 0; let all = 0; let negative = 0; let deficit = 0; let worst = 0;
  const lit = tiers.filter((_, i) => on[i]);
  for (let c = 0; c < n; c += 1) {
    let d = 0; for (const t of lit) d += t[c];
    const t = total[c]; const r = t - d; all += t; drawn += d;
    if (r < 0) { negative += 1; deficit -= r; const share = t > 0 ? -r / t : Infinity; if (share > worst) worst = share; bg[c] = 0; } else { bg[c] = r; sum += r; }
  }
  return { background: bg, drawn, total: all, sum, negative, deficit, worst };
}
/** Whether a bright star of tier `tier` (255: never drawn one by one, a star of the sky only) is in the background. */
export const brightInBackground = (tier, on) => tier === 255 || !on[tier];

// ---- The texture: an equirectangular map in galactic longitude and latitude (u = l / 2 pi, v = b / pi + 1 / 2), each texel the
// cell its centre falls in. The shader multiplies the light of the cell by the solid angle of a pixel over that of a cell.
/** The cell of every texel (Int32Array of w x h, row j at v = (j + 0.5) / h). m: ICRS -> galactic. */
export function texelCells(w, h, nside, m) {
  const out = new Int32Array(w * h);
  for (let j = 0; j < h; j += 1) {
    const b = Math.PI * ((j + 0.5) / h - 0.5); const cb = Math.cos(b); const sb = Math.sin(b);
    for (let i = 0; i < w; i += 1) {
      const l = (2 * Math.PI * (i + 0.5)) / w; const e = galacticToIcrs(m, [cb * Math.cos(l), cb * Math.sin(l), sb]);
      out[j * w + i] = cellOfIcrs(nside, e[0], e[1], e[2]);
    }
  }
  return out;
}
/** COS-V2-12: the solid angle (sr) of the texels of every cell. */
export function texelSolidAngles(w, h, cells, n) {
  const out = new Float64Array(n);
  for (let j = 0; j < h; j += 1) { const a = ((2 * Math.PI) / w) * (Math.sin(Math.PI * ((j + 1) / h - 0.5)) - Math.sin(Math.PI * (j / h - 0.5))); for (let i = 0; i < w; i += 1) out[cells[j * w + i]] += a; }
  return out;
}
/** The solid angle of one cell at nside (sr): HEALPix cells have equal areas. */
export const cellSolidAngle = (nside) => (4 * Math.PI) / (12 * nside * nside);

/** BP-RP of summed fluxes (null without both), with the zero points of the release. */
export function bpRpOfFluxes(fbp, frp, zp) {
  if (!(fbp > 0) || !(frp > 0)) return null;
  return -2.5 * Math.log10(fbp / frp) + zp.bp - zp.rp;
}
/** The magnitude of a flux (e-/s) with zero point zp. */
export const magOfFlux = (f, zp) => (f > 0 ? zp - 2.5 * Math.log10(f) : null);
export const fluxOfMag = (m, zp) => 10 ** (-0.4 * (m - zp));

/** The distance (pc) at which the bright stars of the background are drawn from the camera (the light of their G there). */
export const SKY_STAR_PC = 1000;
/** M_G to give a star of apparent G so that it has its light at SKY_STAR_PC (streaks.js: m = M_G + 5 log10(d / 10)). */
export const skyAbsG = (g) => g - 5 * Math.log10(SKY_STAR_PC / 10);

// ---- COS-V2-13: the sums of squares, on 16 bits each (their logarithm: a step of 0.06 %, far finer than the noise needs).
const SQ_LN_MAX = 40; const SQ_STEP = SQ_LN_MAX / 65534;
export const encodeSquares = (v) => (v > 1 ? Math.min(65535, 1 + Math.round(Math.log(v) / SQ_STEP)) : 0);
export const decodeSquares = (q) => (q === 0 ? 0 : Math.exp((q - 1) * SQ_STEP));
/** The stars behind the light left in a cell: flux f, its sum of squares as the total minus what the tiers on took (never under a thousandth of the total: the rounding). */
export const starsLeft = (f, total2, drawn2) => starsBehind(f, Math.max(total2 - drawn2, total2 * 1e-3));

// ---- The background of a session: the files of tools/cosmos-v2/build-background.mjs, recomputed when the tiers change.
/** A number as a half float (IEEE 754 binary16 bits, rounded; no infinities: the largest half instead). */
export const toHalf = (() => {
  const f = new Float32Array(1); const u = new Uint32Array(f.buffer);
  return (v) => {
    f[0] = v; const x = u[0]; const sign = (x >>> 16) & 0x8000; const e = ((x >>> 23) & 0xff) - 112; let m = x & 0x7fffff;
    if (e <= 0) { if (e < -10) return sign; m = (m | 0x800000) >>> (1 - e); return sign | ((m + 0x1000) >>> 13); }
    if (e >= 31) return sign | 0x7bff;
    return Math.min(sign | 0x7bff, (sign | (e << 10) | (m >>> 13)) + ((m >>> 12) & 1));
  };
})();

const lumaSum = (rgb) => { let s = 0; for (let c = 0; c < rgb[0].length; c += 1) s += lumaOf(rgb[0][c], rgb[1][c], rgb[2][c]); return s; };
/**
 * meta: background.json; faint, bright: ArrayBuffers of faint.bin and bright.bin; matrix: ICRS -> galactic of the level index;
 * colourOf(bpRp | null), colourOfBV(bV): linear sRGB (cosmos-colour.js, as the stars). Returns { recompute(on) -> stats, texture:
 * { data, w, h, cellSr }, stars: { dir, absG, colour, weight }, meta }. recompute fills the texture and the weights again.
 * COS-V2-12: the texture holds the FLUX of the cells (light.js units: 1 = a star of G 5.2) times their colour at
 * luminance 1, from the flux columns of the same file. A texel has the light of the cell of its centre: the map of the whole sky holds
 * the flux of its cells within 0.004 % (texelSolidAngles; docs/cosmos-v2-light.md).
 */
export function createBackground(meta, faint, bright, { matrix, colourOf, colourOfBV, texW = 2048, texH = 1024, smooth: smoothed = true }) {
  if (meta.format !== BACKGROUND_FORMAT) throw new Error(`background: format ${meta.format}, expected ${BACKGROUND_FORMAT}`);
  const n = meta.cells; const col = (i) => new Float32Array(faint, i * n * 4, n);
  const nt = meta.tiersPc.length; const F = col(0); const bpRp = col(1); const tierF = Array.from({ length: nt }, (_, t) => col(2 + t));
  const sq = (i) => new Uint16Array(faint, n * 4 * (2 + nt) + i * n * 2, n); const F2 = sq(0); const tierF2 = Array.from({ length: nt }, (_, t) => sq(1 + t));
  const squares = Float64Array.from({ length: 65536 }, (_, q) => decodeSquares(q));
  const smoother = smoothed ? createSmoother(meta.nside) : null; const spreadBy = new Float32Array(n); const rgbOf = [0, 1, 2].map(() => new Float64Array(n)); const rgbTo = smoothed ? [0, 1, 2].map(() => new Float64Array(n)) : rgbOf;
  const colour = new Float32Array(n * 3);
  for (let c = 0; c < n; c += 1) { const rgb = colourOf(Number.isFinite(bpRp[c]) ? bpRp[c] : null); colour[c * 3] = rgb[0]; colour[c * 3 + 1] = rgb[1]; colour[c * 3 + 2] = rgb[2]; }
  const cells = texelCells(texW, texH, meta.nside, matrix);
  const data = new Uint16Array(texW * texH * 4); const cellHalf = new Uint16Array(n * 4); const bg = new Float64Array(n);
  const toUnits = 10 ** (-0.4 * (meta.zeroPoints.g - G_ZERO)); // e-/s -> light.js units
  for (let c = 0; c < n; c += 1) { const y = lumaOf(colour[c * 3], colour[c * 3 + 1], colour[c * 3 + 2]); for (let k = 0; k < 3; k += 1) colour[c * 3 + k] /= y; }
  // the bright stars
  const N = meta.bright.count; const f = new Float32Array(bright, 0, N * 7); const u8 = new Uint8Array(bright, N * 28, N * 2);
  const dir = new Float32Array(N * 3); const absG = new Float32Array(N); const sc = new Uint8Array(N * 4); const weight = new Float32Array(N);
  const tier = new Uint8Array(N); const flux = new Float64Array(N); const source = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    dir.set(f.subarray(i * 7, i * 7 + 3), i * 3); absG[i] = skyAbsG(f[i * 7 + 3]); flux[i] = f[i * 7 + 6];
    const bv = f[i * 7 + 5]; const rgb = Number.isFinite(f[i * 7 + 4]) ? colourOf(f[i * 7 + 4]) : Number.isFinite(bv) ? colourOfBV(bv) : colourOf(null);
    for (let k = 0; k < 3; k += 1) sc[i * 4 + k] = Math.round(255 * Math.min(1, Math.max(0, rgb[k])));
    sc[i * 4 + 3] = 0; // a plain point: no certainty spread
    tier[i] = u8[i * 2]; source[i] = u8[i * 2 + 1];
  }
  function recompute(on) {
    const fl = subtract(F, tierF, on, bg);
    for (let c = 0; c < n; c += 1) bg[c] *= toUnits;
    for (let c = 0; c < n; c += 1) { const v = bg[c]; for (let k = 0; k < 3; k += 1) rgbOf[k][c] = v * colour[c * 3 + k]; }
    const lit = tierF2.filter((_, i) => on[i]); let cellsSpread = 0; let widest = 0;
    if (smoother) {
      for (let c = 0; c < n; c += 1) { let d = 0; for (const t of lit) d += squares[t[c]]; const v = varianceFor(starsLeft(bg[c] / toUnits, squares[F2[c]], d)); spreadBy[c] = v; if (v > 0) { cellsSpread += 1; if (v > widest) widest = v; } }
      smoother.smooth(rgbOf, spreadBy, rgbTo);
    }
    const before = lumaSum(rgbOf); const after = lumaSum(rgbTo); const smoothing = smoother ? { noise: NOISE, cellsSpread, cells: n, widestDeg: sigmaDeg(widest, meta.nside), fluxChange: after / before - 1 } : null;
    for (let c = 0; c < n; c += 1) { for (let k = 0; k < 3; k += 1) cellHalf[c * 4 + k] = toHalf(rgbTo[k][c]); cellHalf[c * 4 + 3] = 0x3c00; }
    for (let t = 0; t < cells.length; t += 1) { const c = cells[t] * 4; const o = t * 4; data[o] = cellHalf[c]; data[o + 1] = cellHalf[c + 1]; data[o + 2] = cellHalf[c + 2]; data[o + 3] = 0x3c00; }
    let bFluxBg = 0; let bFluxDrawn = 0; let starsBg = 0;
    for (let i = 0; i < N; i += 1) { const inBg = brightInBackground(tier[i], on); weight[i] = inBg ? 1 : 0; if (inBg) { bFluxBg += flux[i]; starsBg += 1; } else { bFluxDrawn += flux[i]; } }
    const total = fl.total + bFluxBg + bFluxDrawn;
    return {
      on: on.slice(),
      flux: { total, drawn: fl.drawn + bFluxDrawn, background: fl.sum + bFluxBg, error: (fl.drawn + bFluxDrawn + fl.sum + bFluxBg - total) / total },
      negative: { cells: fl.negative, deficitShare: fl.deficit / total },
      brightInBackground: starsBg, brightStars: N, smoothing,
    };
  }
  return { recompute, cellLight: rgbTo, texture: { data, w: texW, h: texH, cellSr: cellSolidAngle(meta.nside) }, stars: { dir, absG, colour: sc, weight }, meta, tier, source };
}
