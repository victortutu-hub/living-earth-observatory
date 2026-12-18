// INS-04: the colour scales of "Inside the Sun", pure (no DOM, no three.js): shared by the three.js scene
// (sun-interior-scene.js re-exports the thermal scale as it did since INS-02b) and by the 2D diagram
// (sun-interior-diagram.js), which must not load three.js.
//
// The thermal scale (INS-02b, moved here unchanged): log10 T, dark red -> red -> orange -> yellow -> white, control points
// interpolated in OKLab (Ottosson 2020). A STYLISATION: colour = temperature (log scale), not an emission colour.

export const INTERIOR_COLOUR = Object.freeze({
  provenance: 'STYLISATION',
  note: 'thermal colour scale on log10 T, control points interpolated in OKLab; colour = temperature (log scale), not an emission colour',
  tMinK: 3000,
  tMaxK: 1.6e7,
  stops: Object.freeze([
    [3000, '#7f1d12'], [4300, '#b4261a'], [5772, '#e8731c'], [12000, '#f59a2a'],
    [60000, '#fbbf3a'], [400000, '#fdd96a'], [3e6, '#feeeb0'], [1.6e7, '#fffdf6'],
  ].map((p) => Object.freeze(p))),
});

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export function srgbToOklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToSrgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => toGamma(Math.min(1, Math.max(0, v))));
}
export const hexToOklab = (hex) => srgbToOklab(hexRgb(hex));
export const hexToRgb = hexRgb;
const STOPS_LAB = INTERIOR_COLOUR.stops.map(([t, hex]) => [Math.log10(t), srgbToOklab(hexRgb(hex))]);

/** Position of T on the scale, 0 (tMinK) .. 1 (tMaxK), log10, clamped: the legend's axis. */
export function scalePosition(tK) {
  const u = (Math.log10(Math.max(1, tK)) - Math.log10(INTERIOR_COLOUR.tMinK)) / (Math.log10(INTERIOR_COLOUR.tMaxK) - Math.log10(INTERIOR_COLOUR.tMinK));
  return Math.min(1, Math.max(0, u));
}

/** Interpolation in OKLab between control points [x, lab] (x ascending), clamped at both ends. INS-05: shared with the
 * rotation scale (sun-interior-rotation.js). @returns {number[]} sRGB 0..1 */
export function along(stops, x) {
  const v = Math.min(stops.at(-1)[0], Math.max(stops[0][0], x));
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i += 1;
  const [x0, p] = stops[i]; const [x1, q] = stops[i + 1];
  const u = (v - x0) / (x1 - x0);
  return oklabToSrgb(p.map((c, k) => c + (q[k] - c) * u));
}

/** The colour of a temperature (STYLISATION): sRGB { r, g, b } in 0..1. Pure and deterministic. */
export function thermalColour(tK) {
  const [r, g, b] = along(STOPS_LAB, Math.log10(Math.max(1, Number(tK) || 1)));
  return { r, g, b, provenance: INTERIOR_COLOUR.provenance };
}

/** The legend: its ticks (K) and n colours across the bar, from thermalColour (one source with the shells). */
export const LEGEND_TICKS = Object.freeze([[5e3, '5 kK'], [5e4, '50 kK'], [1e6, '1 MK'], [1e7, '10 MK']].map((p) => Object.freeze(p)));
export const LEGEND_TEXT = 'colour = temperature (log scale) · stylisation';
export function legendColours(n) {
  const lo = Math.log10(INTERIOR_COLOUR.tMinK); const hi = Math.log10(INTERIOR_COLOUR.tMaxK);
  return Array.from({ length: n }, (_, i) => { const tK = 10 ** (lo + ((hi - lo) * i) / Math.max(1, n - 1)); return { tK, ...thermalColour(tK) }; });
}

export const cssColour = (c) => `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
