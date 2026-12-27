// COS-V2-11: the background of the sky (the Milky Way) from the light Gaia DR4 measured, with the light of the stars drawn one by one
// taken away, so that the light of the whole sky seen from the Sun stays the same whichever tiers are on. Pure (no DOM, no three.js).
// NOT DEPLOYED (the engine of Living Cosmos v2).
//
// Two parts, both in the light of the stars (cosmos-scene.js BRIGHTNESS, lod-math.js screenLightOf), seen from the Sun:
//   - the faint light (sources with G >= BRIGHT_G or without G): per HEALPix cell (nested, the level of the map) the summed flux and
//     the summed light l, l^1.5, l^2 that the archive computed (tools/cosmos-flux-map.mjs). A faint star's light on screen is
//     UNIT (0.36 l + 1.2 l^1.5 + l^2) (lod-math.js faintScreenLight at dpr 1), so the cell's light is that sum: the light those stars
//     would give drawn one by one, spread evenly over the cell;
//   - the bright stars (G < BRIGHT_G, about 22,000 in DR4; the stars Gaia lacks): one point each, at infinity (lod.js).
// The stars of the tiers that are on are taken away: the faint ones from their cell (per tier, the sums of the level set built by
// tools/cosmos-v2/build-background.mjs, cell from the source_id), the bright ones star by star.
import { HALO } from '../../cosmos/cosmos-scene.js';
import { ETA, screenLightOf } from './lod-math.js';
import { G_ZERO, lumaOf } from './light.js';

export const BACKGROUND_FORMAT = 'luminomorphism.cosmos-v2-background/1';
export const BRIGHT_G = 7.06;
/** The light of a star of apparent magnitude G, as the app draws it (l = 10^(-0.26 (G - 5.2))). */
export const lightOfG = (g) => 10 ** (-0.4 * 0.65 * (g - 5.2));
/** The light on screen (summed over its pixels, dpr 1) per unit of faint-term weight. */
export const UNIT = HALO.peak * Math.PI * ETA.disc;
/** The light on screen of faint stars from their sums (l, l^1.5, l^2): lod-math.js faintScreenLight summed. */
export const faintLight = (l1, l15, l2) => UNIT * (0.36 * l1 + 1.2 * l15 + l2);
/** The light on screen of one star of apparent G (any G), dpr 1: what the point material draws. */
export const screenLightOfG = (g) => screenLightOf(lightOfG(g), 1);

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

/**
 * meta: background.json; faint, bright: ArrayBuffers of faint.bin and bright.bin; matrix: ICRS -> galactic of the level index;
 * colourOf(bpRp | null), colourOfBV(bV): linear sRGB (cosmos-colour.js, as the stars). Returns { recompute(on) -> stats, texture:
 * { data, w, h, cellSr }, stars: { dir, absG, colour, weight }, meta }. recompute fills the texture and the weights again.
 * COS-V2-12, light 'physical': the texture holds the FLUX of the cells (light.js units: 1 = a star of G 5.2) times their colour at
 * luminance 1, from the flux columns of the same file. A texel has the light of the cell of its centre: the map of the whole sky holds
 * the flux of its cells within 0.004 % (texelSolidAngles; docs/cosmos-v2-light.md). 'legacy': the compressed light of COS-V2-11.
 */
export function createBackground(meta, faint, bright, { matrix, colourOf, colourOfBV, texW = 2048, texH = 1024, light: lightMode = 'legacy' }) {
  const physical = lightMode === 'physical';
  if (meta.format !== BACKGROUND_FORMAT) throw new Error(`background: format ${meta.format}, expected ${BACKGROUND_FORMAT}`);
  const n = meta.cells; const col = (i) => new Float32Array(faint, i * n * 4, n);
  const nt = meta.tiersPc.length; const L = col(0); const F = col(1); const bpRp = col(2);
  const tierL = Array.from({ length: nt }, (_, t) => col(3 + t)); const tierF = Array.from({ length: nt }, (_, t) => col(3 + nt + t));
  const colour = new Float32Array(n * 3);
  for (let c = 0; c < n; c += 1) { const rgb = colourOf(Number.isFinite(bpRp[c]) ? bpRp[c] : null); colour[c * 3] = rgb[0]; colour[c * 3 + 1] = rgb[1]; colour[c * 3 + 2] = rgb[2]; }
  const cells = texelCells(texW, texH, meta.nside, matrix);
  const data = new Uint16Array(texW * texH * 4); const cellHalf = new Uint16Array(n * 4); const bg = new Float64Array(n);
  const toUnits = physical ? 10 ** (-0.4 * (meta.zeroPoints.g - G_ZERO)) : 1; // e-/s -> light.js units
  if (physical) for (let c = 0; c < n; c += 1) { const y = lumaOf(colour[c * 3], colour[c * 3 + 1], colour[c * 3 + 2]); for (let k = 0; k < 3; k += 1) colour[c * 3 + k] /= y; }
  // the bright stars
  const N = meta.bright.count; const f = new Float32Array(bright, 0, N * 8); const u8 = new Uint8Array(bright, N * 32, N * 2);
  const dir = new Float32Array(N * 3); const absG = new Float32Array(N); const sc = new Uint8Array(N * 4); const weight = new Float32Array(N);
  const tier = new Uint8Array(N); const flux = new Float64Array(N); const light = new Float64Array(N); const source = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    dir.set(f.subarray(i * 8, i * 8 + 3), i * 3); absG[i] = skyAbsG(f[i * 8 + 3]); flux[i] = f[i * 8 + 6]; light[i] = f[i * 8 + 7];
    const bv = f[i * 8 + 5]; const rgb = Number.isFinite(f[i * 8 + 4]) ? colourOf(f[i * 8 + 4]) : Number.isFinite(bv) ? colourOfBV(bv) : colourOf(null);
    for (let k = 0; k < 3; k += 1) sc[i * 4 + k] = Math.round(255 * Math.min(1, Math.max(0, rgb[k])));
    sc[i * 4 + 3] = 0; // a plain point: no certainty spread
    tier[i] = u8[i * 2]; source[i] = u8[i * 2 + 1];
  }
  const scratch = physical ? new Float64Array(n) : null;
  function recompute(on) {
    const l = physical ? subtract(L, tierL, on, scratch) : subtract(L, tierL, on, bg); const fl = physical ? subtract(F, tierF, on, bg) : subtract(F, tierF, on);
    if (physical) for (let c = 0; c < n; c += 1) bg[c] *= toUnits;
    for (let c = 0; c < n; c += 1) { const v = bg[c]; for (let k = 0; k < 3; k += 1) cellHalf[c * 4 + k] = toHalf(v * colour[c * 3 + k]); cellHalf[c * 4 + 3] = 0x3c00; }
    for (let t = 0; t < cells.length; t += 1) { const c = cells[t] * 4; const o = t * 4; data[o] = cellHalf[c]; data[o + 1] = cellHalf[c + 1]; data[o + 2] = cellHalf[c + 2]; data[o + 3] = 0x3c00; }
    let bFluxBg = 0; let bFluxDrawn = 0; let bLightBg = 0; let bLightDrawn = 0; let starsBg = 0;
    for (let i = 0; i < N; i += 1) { const inBg = brightInBackground(tier[i], on); weight[i] = inBg ? 1 : 0; if (inBg) { bFluxBg += flux[i]; bLightBg += light[i]; starsBg += 1; } else { bFluxDrawn += flux[i]; bLightDrawn += light[i]; } }
    const total = fl.total + bFluxBg + bFluxDrawn; const totalLight = l.total + bLightBg + bLightDrawn;
    return {
      on: on.slice(),
      flux: { total, drawn: fl.drawn + bFluxDrawn, background: fl.sum + bFluxBg, error: (fl.drawn + bFluxDrawn + fl.sum + bFluxBg - total) / total },
      light: { total: totalLight, drawn: l.drawn + bLightDrawn, background: l.sum + bLightBg },
      negative: { cells: fl.negative, deficitShare: fl.deficit / total, lightCells: l.negative, lightDeficitShare: l.deficit / totalLight },
      brightInBackground: starsBg, brightStars: N,
    };
  }
  return { recompute, texture: { data, w: texW, h: texH, cellSr: cellSolidAngle(meta.nside) }, stars: { dir, absG, colour: sc, weight }, meta, tier, source };
}
