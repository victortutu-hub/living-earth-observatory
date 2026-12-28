// COS-V2-08b: the interstellar dust of the probe stars (Edenhofer et al. 2024 3D dust map, computed by tools/cosmos_dust, COS-V2-08a/b).
// Pure (no DOM, no Node API): the tiles tool and the lab probe use the same code. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// What a star of the tiles holds is what Gaia observed: its M_G and BP-RP already carry the dust between the Sun and the star. So the
// sky drawn as today IS the sky with the dust (seen from near the Sun: exactly what was observed). Two more bytes per star let the
// probe take the dust away (?dust=0): the intrinsic M_G0 = M_G - A_G and the intrinsic colour (BP-RP)0, from the same Gaia EDR3
// extinction law the data tool used (tools/cosmos_dust/gaia_law.py, ported below; the tests compare both). From a viewpoint away from
// the Sun the dust drawn is still that of the Sun-star line (the map gives no other): an approximation, said on the screen.
//
// The two bytes:
// - A_G on a square-root scale: A_G = AG_MAX (q / 254)^2, q = 0 .. 254 (255: no A_G: the star has no M_G). Finer where most stars are
//   (q = 1: 0.00006 mag; at 1 mag the step is 0.016 mag).
// - the flags: bit 0 colour unknown (no BP-RP: A_G for the typical colour of its M_G), bit 1 outside the range of the Gaia law
//   ((BP-RP)0 > 2.5: the law extrapolated along its tangent; < -0.06: held at its edge), bit 2 extinction doubtful (taking the dust away
//   puts the star outside the colours stars of its M_G have near the Sun), bit 3 nearer than 68.81 pc (the start of the map: its inner
//   layer spread evenly from the Sun); bits 4-7 an upper bound of the extra uncertainty of A_G beyond the map's own (the difference
//   between the two extensions of the law, and the range of plausible colours of a star without BP-RP): Y = EXTRA_MAX (c / 15)^2,
//   rounded up (so "up to Y" holds), c = 15 when it is EXTRA_MAX or more.
import { BYTE, decodeLinear, encodeLinear } from './tiles.js';

export const DUST_BYTES = 2;
export const AG_MAX = 4;
export const EXTRA_MAX = 1;
export const DUST_FLAG = Object.freeze({ colourUnknown: 1, outsideLaw: 2, doubtful: 4, nearerThanMap: 8 });
export const MAP_START_PC = 68.81187438964844;
export const DUST_SOURCE = 'Edenhofer et al. 2024 3D map';

export const encodeAg = (ag) => (ag === null || ag === undefined || !Number.isFinite(ag) ? 255 : Math.min(254, Math.max(0, Math.round(254 * Math.sqrt(Math.max(0, ag) / AG_MAX)))));
export const decodeAg = (q) => (q === 255 ? null : AG_MAX * (q / 254) ** 2);
/** The largest error of the A_G byte for a value up to `ag`: half a step there. */
export const agStepAt = (ag) => { const q = 254 * Math.sqrt(ag / AG_MAX); return (AG_MAX * ((Math.min(254, q + 1) / 254) ** 2 - (q / 254) ** 2)) / 2; };
export const encodeExtra = (y) => (!(y > 0) ? 0 : Math.min(15, Math.ceil(15 * Math.sqrt(y / EXTRA_MAX) - 1e-9)));
export const decodeExtra = (c) => EXTRA_MAX * (c / 15) ** 2;
export function encodeDustFlags({ colourUnknown = false, outsideLaw = false, doubtful = false, nearerThanMap = false, extra = 0 } = {}) {
  return (colourUnknown ? 1 : 0) | (outsideLaw ? 2 : 0) | (doubtful ? 4 : 0) | (nearerThanMap ? 8 : 0) | (encodeExtra(extra) << 4);
}
export function decodeDustFlags(b) {
  const c = b >> 4;
  return { colourUnknown: (b & 1) !== 0, outsideLaw: (b & 2) !== 0, doubtful: (b & 4) !== 0, nearerThanMap: (b & 8) !== 0, extraCode: c, extra: decodeExtra(c), extraCapped: c === 15 };
}

// ---- The Gaia EDR3 extinction law (gaia_law.py: the coefficients of Fitz19_EDR3_*.csv, rows BPRP), with the tangent above 2.5.
export const LAW = Object.freeze({
  xMin: -0.06, xMax: 2.5, hrdTopAbsG: 5,
  MainSequence: Object.freeze({
    kG: [0.995969721536602, -0.159726460302015, 0.0122380738156057, 0.00090726555099859, -0.0377160263914123, 0.00151347495244888, -2.52364537395142e-05, 0.0114522658102451, -0.000936914989014318, -0.000260296774134201],
    kBP: [1.15363197483424, -0.0814012991657388, -0.036013023976704, 0.0192143585568966, -0.022397548243016, 0.000840562680547171, -1.31018008013549e-05, 0.00660124080271006, -0.000882247501989453, -0.000111215755291684],
    kRP: [0.66320787941067, -0.0179847164933981, 0.000493769449961458, -0.00267994405695751, -0.00651422146709376, 3.30179903473159e-05, 1.57894227641527e-06, -7.9800898337247e-05, 0.000255679812110045, 1.10476584967393e-05],
  }),
  HRDTop: Object.freeze({
    kG: [0.996727636184546, -0.161532912039159, 0.0121894634053956, 0.00108655443373807, -0.0378418720324357, 0.00150218619071414, -2.43558666819941e-05, 0.0119452762544019, -0.000900410348061063, -0.000285148019567325],
    kBP: [1.15477509956089, -0.0860151175561996, -0.0302071198654238, 0.0140420820336445, -0.0223968266786066, 0.000823544766886717, -1.20366204386921e-05, 0.00699684361199003, -0.000499920649896623, -0.000148686538559682],
    kRP: [0.662595389120923, -0.0167121614962357, -0.00144198404916194, -0.00133749382473256, -0.00655783097133718, 3.36125225635362e-05, 1.61356747065676e-06, 2.20748538619438e-05, 0.000178453487002225, 1.0336186431516e-05],
  }),
});
const kPoly = (c, x, a) => c[0] + c[1] * x + c[2] * x * x + c[3] * x * x * x + c[4] * a + c[5] * a * a + c[6] * a * a * a + c[7] * a * x + c[8] * a * x * x + c[9] * x * a * a;
const kSlope = (c, x, a) => c[1] + 2 * c[2] * x + 3 * c[3] * x * x + c[7] * a + 2 * c[8] * a * x + c[9] * a * a;
/** k = A_band / A0 at intrinsic colour x and A0 a: the polynomial inside [xMin, xMax], its edge below, its tangent above. */
export function kExt(c, x, a) {
  const xc = Math.min(LAW.xMax, Math.max(LAW.xMin, x));
  return kPoly(c, xc, a) + (x > LAW.xMax ? kSlope(c, LAW.xMax, a) * (x - LAW.xMax) : 0);
}
const fitOf = (absG) => (absG !== null && absG < LAW.hrdTopAbsG ? LAW.HRDTop : LAW.MainSequence);
/**
 * The intrinsic colour for an observed BP-RP and A0 (the root gaia_law.ag_from_a0 finds by bisection). COS-V2-17b: by false position kept in the same bracket
 * (Illinois), halved when it does not close in: some 7 steps instead of 40, for the thousands of stars that arrive during a flight.
 */
export function intrinsicAtA0(obs, a0, absG) {
  const f = fitOf(absG); const lhs = (x) => x + a0 * (kExt(f.kBP, x, a0) - kExt(f.kRP, x, a0));
  let lo = obs - 2 * a0 - 1; let hi = obs + 1; let fl = lhs(lo) - obs; let fh = lhs(hi) - obs; let side = 0; let last = Infinity;
  for (let i = 0; i < 200 && hi - lo > 1e-11; i += 1) {
    let x = fl < 0 && fh > 0 && i % 8 !== 7 ? (lo * fh - hi * fl) / (fh - fl) : (lo + hi) / 2; if (!(x > lo && x < hi)) x = (lo + hi) / 2;
    const v = lhs(x) - obs; if (v === 0 || Math.abs(x - last) < 1e-13) return x; last = x;
    if (v < 0) { lo = x; fl = v; if (side < 0) fh /= 2; side = -1; } else { hi = x; fh = v; if (side > 0) fl /= 2; side = 1; }
  }
  return (lo + hi) / 2;
}
/** A_G for an observed BP-RP and A0 (gaia_law.ag_from_a0, red='tangent'). */
export function agOf(obs, a0, absG) { const x = intrinsicAtA0(obs, a0, absG); return kExt(fitOf(absG).kG, x, a0) * a0; }
/**
 * The intrinsic colour and A0 of a star from what the probe holds: its observed BP-RP, its A_G and its observed M_G (the fit). A0 is
 * found so that A_G = kG(x0, A0) A0 (fixed point: kG changes slowly with A0), x0 for that A0.
 */
export function intrinsicOf(obs, ag, absG) {
  if (!(ag > 0)) return { x0: obs, a0: 0 };
  const f = fitOf(absG); let a0 = ag / kExt(f.kG, obs, ag); let x0 = obs;
  for (let i = 0; i < 60; i += 1) { x0 = intrinsicAtA0(obs, a0, absG); const next = ag / kExt(f.kG, x0, a0); if (Math.abs(next - a0) < 1e-12) { a0 = next; break; } a0 = next; }
  return { x0: intrinsicAtA0(obs, a0, absG), a0 };
}

/**
 * The intrinsic colour byte for (colour byte, A_G byte, fit), computed when first asked and kept (at most 2 x 255 x 255 values). The
 * colour byte 255 (no BP-RP) stays 255: a star without colour keeps the neutral colour, with or without dust.
 */
export function createIntrinsicColours() {
  const table = new Int16Array(2 * 256 * 256).fill(-1);
  return (colourByte, agByte, absG) => {
    if (colourByte === BYTE.missing || agByte === 255 || agByte === 0) return colourByte;
    const top = absG !== null && absG < LAW.hrdTopAbsG ? 1 : 0; const key = (top * 256 + colourByte) * 256 + agByte;
    if (table[key] < 0) table[key] = encodeLinear(intrinsicOf(decodeLinear(colourByte, BYTE.bpRp), decodeAg(agByte), top ? 0 : 10).x0, BYTE.bpRp);
    return table[key];
  };
}

/**
 * COS-V2-09: the intrinsic colour (BP-RP0, a number) for (colour byte, A_G byte, fit), computed when first asked and kept, as
 * createIntrinsicColours but not rounded to a byte (the shader reddens it again for the camera's line). null: no BP-RP or no A_G.
 */
export function createIntrinsicX0() {
  const table = new Float32Array(2 * 256 * 256).fill(Number.NaN);
  return (colourByte, agByte, absG) => {
    if (colourByte === BYTE.missing || agByte === 255) return null;
    const obs = decodeLinear(colourByte, BYTE.bpRp); if (agByte === 0) return obs;
    const top = absG !== null && absG < LAW.hrdTopAbsG ? 1 : 0; const key = (top * 256 + colourByte) * 256 + agByte;
    if (Number.isNaN(table[key])) table[key] = intrinsicOf(obs, decodeAg(agByte), top ? 0 : 10).x0;
    return table[key];
  };
}

/**
 * ?dust=0 for star k of the probe arrays (tiles.js starArrays, already filled by putStar from the same record): the dust taken
 * away. absG -> absG - A_G; the colour -> that of the intrinsic colour byte (t: starTables; intrinsic: createIntrinsicColours()).
 * A star without M_G or without A_G is left as it is.
 */
export function removeDust(out, k, t, intrinsic, colourByte, absGByte, agByte) {
  const ag = decodeAg(agByte); if (ag === null || absGByte === BYTE.missing) return;
  out.absG[k] -= ag;
  const cb = intrinsic(colourByte, agByte, decodeLinear(absGByte, BYTE.absG));
  if (cb !== colourByte) { const c = t.colourByte[cb]; out.colour[k * 4] = c[0]; out.colour[k * 4 + 1] = c[1]; out.colour[k * 4 + 2] = c[2]; }
}

const mag = (v) => (v < 0.005 ? v.toFixed(3) : v.toFixed(2));
/**
 * The panel's lines for the dust of a star: dust { ag (mag or null), flags (decodeDustFlags), red (the intrinsic colour above the
 * law's range: true / false / null) }. In words, from the data of the star only.
 */
export function dustLines(dust) {
  if (!dust) return [];
  if (dust.ag === null) return ['Interstellar dust: not computed (the star has no brightness in the data)'];
  const f = dust.flags; const upTo = `${f.extraCapped ? 'at least' : 'up to'} ${mag(f.extra)} mag`;
  const lines = [];
  if (f.outsideLaw && dust.red !== false && !f.colourUnknown) lines.push(`Interstellar dust: A_G = ${mag(dust.ag)} mag; the Gaia extinction law is extrapolated for a star this red (uncertain by ${upTo})`);
  else lines.push(`Interstellar dust: A_G = ${mag(dust.ag)} mag (${DUST_SOURCE})`);
  if (f.colourUnknown) lines.push(`No Gaia colour: the dust is computed for a typical colour of a star this bright (uncertain by ${upTo})`);
  else if (f.outsideLaw && dust.red === false) lines.push('Bluer than the range of the Gaia extinction law: the law is held at its edge');
  if (f.doubtful) lines.push('Extinction doubtful: without this much dust the star would have a colour no star of its brightness has near the Sun (the map may put too much dust in front of it)');
  if (f.nearerThanMap) lines.push('Nearer than 68.8 pc, where the map gives only a total: that dust is spread evenly from the Sun (most of it is probably not there)');
  return lines;
}
