// COS-V2-12b: how far the camera stands to have the whole sphere of a tier in the view. Pure (no DOM, no three.js). NOT DEPLOYED.
// A sphere of radius R seen from the distance d has its edge at the angle asin(R / d); on the screen (in perspective, the Sun in the
// middle) that is a circle of radius tan(asin(R / d)) = R / sqrt(d^2 - R^2), to fit in SHARE of the smaller half of the screen.

/** The share of the half height (or half width, the smaller) the sphere fills: its edge stays inside the screen, with a margin. */
export const SHARE = 0.85;
export const FLIGHT_MS = 1400;
export function wholeDistance(pc, { fovDeg, aspect }, share = SHARE) {
  const half = Math.tan((fovDeg * Math.PI) / 360) * Math.min(1, aspect) * share; return pc * Math.sqrt(1 + 1 / (half * half));
}
/** Whether the edge of the sphere is on the screen all around (without the margin of SHARE). */
export const wholeInView = (dist, pc, lens) => dist >= wholeDistance(pc, lens, 1);
/** The radius of the largest tier that is on, null when none is. */
export const largestOn = (on, tiers) => { const lit = tiers.filter((_, i) => on[i]); return lit.length ? Math.max(...lit) : null; };
/** The distance on the way, t from 0 to 1: even steps in ln(distance), slow at both ends. */
export function distanceAt(from, to, t) {
  const x = Math.min(1, Math.max(0, t)); if (x === 1) return to;
  return from * (to / from) ** (x * x * x * (x * (6 * x - 15) + 10));
}
