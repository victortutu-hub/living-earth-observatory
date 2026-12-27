// COS-V2-13: the light of one star spread by wavelength: the mean BP/RP spectrum Gaia measured (tools/cosmos-v2/calibrate-spectra.py), the
// curve of a black body beside it, and the colour of every wavelength on the screen. Pure (no DOM, no request). NOT DEPLOYED.
//
// The colours: the CIE 1931 2-degree colour matching functions in the analytic fit of Wyman, Sloan & Shirley 2013 (JCGT 2, 2), the same as
// src/cosmos/cosmos-colour.js (whose module belongs to v1 and does not give them out; the tests compare both), XYZ -> linear sRGB (D65,
// IEC 61966-2-1). No screen can show the colour of a single wavelength: the part outside its range is cut at 0. All the wavelengths share one
// scale, so the ends of the visible light are dark, as they are to the eye. Outside 380 to 780 nm there is no colour: null, drawn neutral.
export const SPECTRA_FORMAT = 'luminomorphism.cosmos-v2-spectra/1';
export const VISIBLE_NM = Object.freeze([380, 780]);
export const COLOUR_SOURCE = 'CIE 1931 2-degree colour matching functions (fit of Wyman, Sloan & Shirley 2013)';

const lobe = (x, mu, s1, s2) => Math.exp(-0.5 * ((x - mu) * (x < mu ? s1 : s2)) ** 2);
/** The colour matching functions at a wavelength (nm): [x, y, z]. */
export const matching = (l) => [
  0.362 * lobe(l, 442, 0.0624, 0.0374) + 1.056 * lobe(l, 599.8, 0.0264, 0.0323) - 0.065 * lobe(l, 501.1, 0.049, 0.0382),
  0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322),
  1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725),
];
export const toLinear = ([X, Y, Z]) => [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
const raw = (l) => toLinear(matching(l)).map((v) => Math.max(0, v));
let top = null;
const gamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
/** The colour of a wavelength on the screen ([r, g, b] 0..255), null outside the visible light. */
export function wavelengthColour(nm) {
  if (nm < VISIBLE_NM[0] || nm > VISIBLE_NM[1]) return null;
  if (top === null) { top = 0; for (let l = VISIBLE_NM[0]; l <= VISIBLE_NM[1]; l += 1) top = Math.max(top, ...raw(l)); }
  return raw(nm).map((v) => Math.round(255 * gamma(v / top)));
}
export const regionOf = (nm) => (nm < VISIBLE_NM[0] ? 'ultraviolet' : nm > VISIBLE_NM[1] ? 'near-infrared' : 'visible');

const C2 = 1.438776877e7; // the second radiation constant, nm K
/** Planck's law per nm, up to a constant. */
export const planck = (nm, tK) => 1 / ((nm / 560) ** 5 * Math.expm1(C2 / (nm * tK)));
/** The wavelengths of the grid of the spectra (nm: { from, step, count }). */
export const gridOf = (nm) => Array.from({ length: nm.count }, (_, i) => nm.from + i * nm.step);
/** One record of spectra.bin: { flux, error } (Float32Array, W m^-2 nm^-1). */
export function readSpectrum(buffer, count) {
  if (buffer.byteLength !== count * 8) throw new Error(`spectrum: ${buffer.byteLength} bytes, ${count * 8} expected`);
  const v = new DataView(buffer); const at = (k) => Float32Array.from({ length: count }, (_, i) => v.getFloat32((k * count + i) * 4, true));
  return { flux: at(0), error: at(1) };
}
/**
 * The curve of a black body at tK over the wavelengths, scaled to hold as much light as the measured spectrum over the same wavelengths
 * (flux; only where it is measured); without a measured spectrum its highest point is 1.
 */
export function blackBodyCurve(wavelengths, tK, flux = null) {
  const curve = wavelengths.map((l) => planck(l, tK)); let scale;
  if (flux) { let a = 0; let b = 0; curve.forEach((v, i) => { if (Number.isFinite(flux[i])) { a += flux[i]; b += v; } }); scale = a / b; } else scale = 1 / Math.max(...curve);
  return curve.map((v) => v * scale);
}
/** Where the measured spectrum is highest (nm), and its flux there. */
export function peakOf(wavelengths, flux) { let k = -1; for (let i = 0; i < flux.length; i += 1) if (Number.isFinite(flux[i]) && (k < 0 || flux[i] > flux[k])) k = i; return k < 0 ? null : { nm: wavelengths[k], flux: flux[k] }; }
