// COS-02: the colour of a star, pure (no DOM, no three.js): temperature -> the chromaticity of a black body at that
// temperature -> linear sRGB. The temperature is the colorTeff of cosmos-data.js (read from the measured colour index); a
// star without one is drawn in a neutral grey-white, never in a guessed colour.
//
// Method: Planck's law weighted by the CIE 1931 2-degree colour matching functions, in the analytic fit of Wyman, Sloan &
// Shirley 2013 (JCGT 2, 2), summed from 380 to 780 nm every 5 nm; XYZ -> linear sRGB (D65, IEC 61966-2-1). Only the
// chromaticity is kept: the largest channel is 1, the brightness of the star comes from its magnitude.

const lobe = (x, mu, s1, s2) => Math.exp(-0.5 * ((x - mu) * (x < mu ? s1 : s2)) ** 2);
const xBar = (l) => 0.362 * lobe(l, 442, 0.0624, 0.0374) + 1.056 * lobe(l, 599.8, 0.0264, 0.0323) - 0.065 * lobe(l, 501.1, 0.049, 0.0382);
const yBar = (l) => 0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322);
const zBar = (l) => 1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725);
const C2 = 1.438776877e7; // second radiation constant, nm K

/** CIE 1931 x, y of a black body at tK. */
export function blackBodyXy(tK) {
  let X = 0; let Y = 0; let Z = 0;
  for (let l = 380; l <= 780; l += 5) {
    const radiance = 1 / ((l / 560) ** 5 * Math.expm1(C2 / (l * tK)));
    X += radiance * xBar(l); Y += radiance * yBar(l); Z += radiance * zBar(l);
  }
  const sum = X + Y + Z;
  return { x: X / sum, y: Y / sum };
}

/** Linear sRGB of a chromaticity, the largest channel 1, what lies outside the gamut clipped to 0. */
function xyToLinear({ x, y }) {
  const X = x / y; const Z = (1 - x - y) / y;
  const rgb = [3.2404542 * X - 1.5371385 - 0.4985314 * Z, -0.969266 * X + 1.8760108 + 0.041556 * Z, 0.0556434 * X - 0.2040259 + 1.0572252 * Z].map((v) => Math.max(0, v));
  const top = Math.max(...rgb);
  return rgb.map((v) => v / top);
}

export const COLOUR_RANGE_K = Object.freeze([2000, 40000]); // the table; the colours of the data lie between 2 420 and 23 551 K
const STEPS = 512;
const lo = Math.log(COLOUR_RANGE_K[0]); const span = Math.log(COLOUR_RANGE_K[1]) - lo;
let table = null;

/** The neutral grey-white (linear sRGB) of a star whose colour is not measured, or lies outside the relation. */
export const NEUTRAL = Object.freeze([0.62, 0.64, 0.68]);

/** Linear sRGB (0..1) of a star: its colorTeff in K, or null. */
export function starColour(colorTeff) {
  if (!Number.isFinite(colorTeff) || colorTeff <= 0) return [...NEUTRAL];
  table ||= Array.from({ length: STEPS + 1 }, (_, i) => xyToLinear(blackBodyXy(Math.exp(lo + (span * i) / STEPS))));
  const u = Math.min(1, Math.max(0, (Math.log(colorTeff) - lo) / span)) * STEPS;
  const i = Math.min(STEPS - 1, Math.floor(u)); const f = u - i;
  return table[i].map((v, k) => v + (table[i + 1][k] - v) * f);
}

const gamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const cssColour = (linear) => `rgb(${linear.map((v) => Math.round(255 * gamma(Math.min(1, v)))).join(', ')})`;

/**
 * COS-04: the colour of the points on the HR diagram: a continuous scale directly on the measured BP-RP, from one end of its
 * axis to the other (blue, white, orange, red). It is a scale to read the axis by, not a temperature and not a black body.
 */
const RAMP_CSS = [[-1, '7fa4ff'], [0, 'a9c1ff'], [0.5, 'dde6ff'], [1, 'fff0d6'], [2, 'ffcd98'], [3, 'ffab68'], [4, 'ff8748'], [5, 'f7643a'], [6, 'de4534']];
const linear = (hex) => [0, 2, 4].map((k) => { const c = parseInt(hex.slice(k, k + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const RAMP = Object.freeze({ from: -1, to: 6, step: 0.5 });
/** The scale every 0.5 mag, linear sRGB: the shader mixes between two of these, as bpRpColour does. */
export const RAMP_STOPS = Object.freeze(Array.from({ length: 15 }, (_, i) => {
  const v = RAMP.from + i * RAMP.step; let k = 1; while (RAMP_CSS[k][0] < v) k += 1;
  const [a, b] = [RAMP_CSS[k - 1], RAMP_CSS[k]]; const t = (v - a[0]) / (b[0] - a[0]); const q = linear(b[1]);
  return Object.freeze(linear(a[1]).map((c, n) => c + (q[n] - c) * t));
}));
export function bpRpColour(bpRp) {
  const u = Math.min(RAMP_STOPS.length - 1, Math.max(0, (bpRp - RAMP.from) / RAMP.step)); const i = Math.min(RAMP_STOPS.length - 2, Math.floor(u));
  return RAMP_STOPS[i].map((c, k) => c + (RAMP_STOPS[i + 1][k] - c) * (u - i));
}
export const rampGradient = () => `linear-gradient(90deg, ${RAMP_STOPS.map((c, i) => `${cssColour(c)} ${((100 * i) / (RAMP_STOPS.length - 1)).toFixed(1)}%`).join(', ')})`;

/** The legend: a logarithmic axis from 2 500 to 30 000 K, drawn with starColour (one source with the stars). */
export const LEGEND = Object.freeze({ from: 2500, to: 30000, ticks: Object.freeze([2500, 5000, 10000, 30000]) });
export const legendPosition = (tK) => Math.log(tK / LEGEND.from) / Math.log(LEGEND.to / LEGEND.from);
export function legendGradient(n = 16) {
  const stops = Array.from({ length: n + 1 }, (_, i) => `${cssColour(starColour(LEGEND.from * (LEGEND.to / LEGEND.from) ** (i / n)))} ${((100 * i) / n).toFixed(1)}%`);
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

// ---- COS-V2-17: which colour of a star is used, one rule for both versions of the page (measured on the Hipparcos stars of Gaia DR4 and on published temperatures).
/**
 * gBpRp: brighter than this the BP-RP of Gaia DR4 is off (its detectors saturate: up to +0.5 mag for a blue star of G 2; from G 4 on the stars scatter as the
 * fainter ones do). redBV: but for a star of this B-V or redder its BP-RP still gives the better temperature (within 4 to 10 %; B-V, which hardly changes any more, 10 to 25 %).
 * redBpRp: nor does a BP-RP this red need to be replaced: the error never passed +0.5 mag, so the star is red for certain, and the B-V of the reddest stars falls again (their molecules).
 * bpRp, bV: the ranges of the two tables of colours and temperatures (cosmos-meta.json).
 */
export const COLOUR_RULE = Object.freeze({ gBpRp: 4, redBV: 1.4, redBpRp: 2, bpRp: Object.freeze([-0.12, 5.1]), bV: Object.freeze([-0.33, 2.17]) });
const within = (v, [a, b]) => v !== null && v !== undefined && v >= a && v <= b;
/**
 * The colour a star is drawn with and its temperature is computed from, the same rule for every star: BP-RP where it can be trusted and the table has it; else the
 * B-V of Hipparcos; else what there is. { from: 'bpRp' | 'bV' | null, colour, why (null, 'bright': too bright for its BP-RP, 'range': no such BP-RP in the table), trusted }.
 */
export function colourChoice({ g = null, bpRp = null, bV = null }) {
  const red = (bV !== null && bV >= COLOUR_RULE.redBV) || (bpRp !== null && bpRp >= COLOUR_RULE.redBpRp); const bright = g !== null && g < COLOUR_RULE.gBpRp && !red; const inTable = within(bpRp, COLOUR_RULE.bpRp); const why = bpRp === null ? null : bright ? 'bright' : inTable ? null : 'range';
  if (inTable && !bright) return { from: 'bpRp', colour: bpRp, why, trusted: true };
  if (within(bV, COLOUR_RULE.bV)) return { from: 'bV', colour: bV, why, trusted: true };
  if (bpRp !== null) return { from: 'bpRp', colour: bpRp, why, trusted: false };
  return bV === null || bV === undefined ? { from: null, colour: null, why, trusted: false } : { from: 'bV', colour: bV, why, trusted: false };
}
/**
 * Where the temperature of a colour is not to be trusted: the tables are those of ordinary (dwarf) stars. The limits are those where one star in six is off by more
 * than 15 % from its published temperature (PASTEL). absG: M_G, without the dust where it is known. Returns null, 'luminous', 'hot', 'red' (B-V no longer
 * changes with the temperature) or 'distance' (no M_G: not known which kind of star it is).
 */
export const DOUBT = Object.freeze({ luminousAbsG: -2, hotAbsG: 0, hotColour: 0.8, redBV: 1.5 });
export function temperatureDoubt({ from, colour, absG }) {
  if (from === 'bV' && colour >= DOUBT.redBV) return 'red'; if (absG === null || absG === undefined) return 'distance';
  if (absG < DOUBT.luminousAbsG) return 'luminous'; return absG < DOUBT.hotAbsG && colour < DOUBT.hotColour ? 'hot' : null;
}
/** COS-V2-17b (v2 only): a colour beyond an end of its table [[colour, Teff, ...], ...] is drawn as the end itself; its temperature is not given. */
export const atTableEnd = (points, colour) => (colour === null || colour === undefined ? null : Math.min(points[points.length - 1][0], Math.max(points[0][0], colour)));
/** Beyond which end: 'redder', 'bluer', or null inside the table (or without a colour). */
export const beyondTable = (points, colour) => (colour === null || colour === undefined ? null : colour > points[points.length - 1][0] ? 'redder' : colour < points[0][0] ? 'bluer' : null);
