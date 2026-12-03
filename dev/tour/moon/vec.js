// LOT 67: small double-precision vectors (plain arrays) and quaternions [x, y, z, w] of the Moon scene.
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, s = 1) => a.map((x, i) => x + s * b[i]);
export const scale = (a, s) => a.map((x) => x * s);
export const length = (a) => Math.hypot(...a);
export const unit = (a) => scale(a, 1 / length(a));
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (t) => Math.min(1, Math.max(0, t));
export const smoother = (t) => { const x = clamp01(t); return x * x * x * (x * (x * 6 - 15) + 10); };
export const DEG = Math.PI / 180;

/** The camera basis (columns right, up, back) as a quaternion, for a view direction and an up hint. */
export function lookQuaternion(forward, upHint) {
  const z = scale(unit(forward), -1); const x = unit(cross(upHint, z)); const y = cross(z, x);
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; // row major
  const tr = m[0] + m[4] + m[8];
  if (tr > 0) { const s = 2 * Math.sqrt(tr + 1); return [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); return [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); return [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); return [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s];
}
export function slerp(a, b0, t) {
  let c = a[0] * b0[0] + a[1] * b0[1] + a[2] * b0[2] + a[3] * b0[3]; const b = c < 0 ? scale(b0, -1) : b0; c = Math.abs(c);
  if (c > 0.99999) { const q = a.map((x, i) => lerp(x, b[i], t)); return scale(q, 1 / length(q)); }
  const th = Math.acos(c); const s = Math.sin(th);
  return a.map((x, i) => (x * Math.sin((1 - t) * th) + b[i] * Math.sin(t * th)) / s);
}
/** q applied to v. */
export function rotate(q, v) {
  const u = [q[0], q[1], q[2]]; const t = scale(cross(u, v), 2);
  return add(add(v, t, q[3]), cross(u, t));
}
export const conjugate = (q) => [-q[0], -q[1], -q[2], q[3]];
/** The rotation that applies b first, then a. */
export const multiply = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
