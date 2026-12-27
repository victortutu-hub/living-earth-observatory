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

/** COS-V2-13: the outline of a sphere of radius pc around the Sun: the circle where its edge is seen from eye. Points (pc), empty when the eye is inside it. */
export function outlineOf(eye, pc, segments = 180) {
  const d = Math.hypot(...eye); if (d <= pc * 1.0001) return []; const n = eye.map((v) => v / d); const near = pc * (pc / d); const r = pc * Math.sqrt(1 - (pc / d) ** 2);
  const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; const u0 = cross(a, n); const l = Math.hypot(...u0); const u = u0.map((v) => v / l); const w = cross(n, u);
  return Array.from({ length: segments + 1 }, (_, i) => { const t = (2 * Math.PI * i) / segments; return n.map((v, k) => v * near + r * (Math.cos(t) * u[k] + Math.sin(t) * w[k])); });
}
