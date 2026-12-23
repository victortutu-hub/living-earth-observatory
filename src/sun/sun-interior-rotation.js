// INS-05: the internal rotation of the Sun in "Inside the Sun": its colour scale, the "not resolved" grey, and the
// meridians that turn at the measured rate of their latitude. Pure: no DOM, no three.js.
//
// The data: the mean of the HMI 72-day 2D RLS inversions in src/sun/data/sun-interior.json, read through the interior
// model (rotationAt: Ω(r, latitude) in nHz, null where the inversion does not resolve the rotation: below 0.5 R☉ and
// above 75° of latitude). COMPUTED, never mixed with the temperature scale.
//
// The colour scale is its own: diverging (green: slower, purple: faster, a light neutral grey at the centre), control
// points interpolated in OKLab, centred on the mean rotation of the resolved radiative interior and symmetric in nHz
// (the same step of Ω is the same step of colour on both sides). Neither of its hues is in the thermal scale. Where
// the rotation is not resolved: a darker neutral grey, labelled "not resolved".
import { along, cssColour, hexToOklab, hexToRgb } from './sun-interior-colour.js?v=ins07';

export const ROTATION_STOPS = Object.freeze([
  [-1, '#1b7837'], [-0.5, '#7fbf7b'], [0, '#e7e7e7'], [0.5, '#af8dc3'], [1, '#762a83'],
].map((p) => Object.freeze(p)));
export const NOT_RESOLVED_HEX = '#5f646b';
export const NOT_RESOLVED_TEXT = 'not resolved';
const STOPS_LAB = ROTATION_STOPS.map(([x, hex]) => [x, hexToOklab(hex)]);
const [NR_R, NR_G, NR_B] = hexToRgb(NOT_RESOLVED_HEX);
export const NOT_RESOLVED = Object.freeze({ r: NR_R, g: NR_G, b: NR_B, valid: false });

/**
 * The scale from the data: its centre is the mean Ω of the resolved grid points of the radiative interior (from the
 * lowest resolved radius to below the tachocline), its half span the largest |Ω − centre| on the whole resolved grid,
 * rounded up to 10 nHz.
 * @param {object} data sun-interior.json @param {ReturnType<typeof import('./sun-interior-model.js').createSunInteriorModel>} model
 */
export function rotationScale(data, model) {
  const rot = data.rotation;
  const tachoR = data.layers.tachocline.r;
  let sum = 0; let n = 0; let far = 0; let lo = Infinity; let hi = -Infinity;
  const inner = [];
  rot.grid.r.forEach((r) => rot.grid.latDeg.forEach((lat) => {
    const o = model.rotationAt(r, lat);
    if (!o.valid) return;
    lo = Math.min(lo, o.omegaNhz); hi = Math.max(hi, o.omegaNhz);
    if (r >= rot.validity.minR && r < tachoR) { sum += o.omegaNhz; n += 1; inner.push(o.omegaNhz); }
  }));
  const centreNhz = sum / n;
  rot.grid.r.forEach((r) => rot.grid.latDeg.forEach((lat) => { const o = model.rotationAt(r, lat); if (o.valid) far = Math.max(far, Math.abs(o.omegaNhz - centreNhz)); }));
  const halfSpanNhz = Math.ceil(far / 10) * 10;
  const ticks = [-100, -50, 0, 50, 100].map((d) => centreNhz + d).filter((t) => Math.abs(t - centreNhz) <= halfSpanNhz);
  return Object.freeze({ centreNhz, halfSpanNhz, minNhz: lo, maxNhz: hi, innerPoints: n, ticks: Object.freeze(ticks) });
}

/** Position of Ω on the scale, -1 (centre - half span) .. 1, clamped. */
export const rotationPosition = (omegaNhz, scale) => Math.min(1, Math.max(-1, (omegaNhz - scale.centreNhz) / scale.halfSpanNhz));

/** The colour of a rotation rate: sRGB { r, g, b } 0..1. */
export function rotationColour(omegaNhz, scale) {
  const [r, g, b] = along(STOPS_LAB, rotationPosition(omegaNhz, scale));
  return { r, g, b, valid: true };
}

/** The colour at (r, latitude) from the model's rotationAt: NOT_RESOLVED where the inversion does not resolve it. */
export function rotationColourAt(model, scale, r, latDeg) {
  const o = model.rotationAt(r, latDeg);
  return o.valid ? { ...rotationColour(o.omegaNhz, scale), omegaNhz: o.omegaNhz } : NOT_RESOLVED;
}

/** n colours across the legend bar, from rotationColour (one source with the faces). */
export function rotationLegendColours(n, scale) {
  return Array.from({ length: n }, (_, i) => {
    const omegaNhz = scale.centreNhz - scale.halfSpanNhz + (2 * scale.halfSpanNhz * i) / Math.max(1, n - 1);
    return { omegaNhz, ...rotationColour(omegaNhz, scale) };
  });
}
export const rotationLegendText = (scale) => `colour = Ω (nHz), centred on the radiative interior's mean ${scale.centreNhz.toFixed(1)} nHz`;

/** "HMI 2D RLS inversions, 2010–2026 (83 sets)": from the JSON's own record of the series. */
export function hmiTag(data) {
  const s = data.rotation.source;
  const y0 = String(s.firstStart).slice(0, 4);
  const y1 = String(s.lastEnd || s.lastStart).slice(0, 4);
  return `HMI 2D RLS inversions, ${y0}–${y1} (${s.sets} sets)`;
}

/** Rotation period (days) of Ω in nHz: 1 / (Ω · 10⁻⁹ Hz · 86 400 s). */
export const periodDaysOf = (omegaNhz) => 1 / (omegaNhz * 1e-9 * 86_400);

/**
 * The speed-up of the meridians: the equator at r turns once in `turnSeconds` of screen time, rounded to 0.1 day per
 * second; that rounded N is the one used (and displayed): "1 s = N days".
 */
export function meridianSpeedup(model, r, turnSeconds = 10) {
  const eq = model.rotationAt(r, 0);
  const equatorPeriodDays = periodDaysOf(eq.omegaNhz);
  const daysPerSecond = Math.round((equatorPeriodDays / turnSeconds) * 10) / 10;
  return Object.freeze({ daysPerSecond, equatorPeriodDays, r, text: `1 s = ${daysPerSecond.toFixed(1)} days` });
}

/** Longitude (rad) reached by a point of latitude lat on the sphere r after `seconds` of screen time at N days per second. */
export function meridianLongitude(model, r, latDeg, phi0, seconds, daysPerSecond) {
  const o = model.rotationAt(r, latDeg);
  if (!o.valid) return null;
  return phi0 + 2 * Math.PI * o.omegaNhz * 1e-9 * seconds * daysPerSecond * 86_400;
}

/** The meridians: their count, starting longitudes and the latitudes along each (the resolved band only). */
export function meridianPlan(data, { count = 12, stepDeg = 2.5 } = {}) {
  const max = data.rotation.validity.maxLatDeg;
  const lats = [];
  for (let lat = -max; lat <= max + 1e-9; lat += stepDeg) lats.push(Number(lat.toFixed(3)));
  return Object.freeze({ phi0: Object.freeze(Array.from({ length: count }, (_, i) => (2 * Math.PI * i) / count)), lats: Object.freeze(lats) });
}

export { cssColour };
