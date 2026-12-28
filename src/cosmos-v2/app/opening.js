// COS-V2-13: where the app opens, and the links that open it elsewhere. Pure (no DOM, no three.js). NOT DEPLOYED.
// The opening (decided on 27 December 2026, before the mockup Main.dc.html): near the Sun, looking at the galactic centre: the camera of
// tmp/cos-v2-12b/run/captures-centre-physical.png. An orbit: az, el (radians) and dist (pc) around a place `at` (pc; the Sun unless a star is looked at).
export const OPENING_POSITION = Object.freeze([-157.87483013931922, 0.0000010316690718065132, 3.157915716473658]);
const norm = Math.hypot(...OPENING_POSITION);
export const OPENING = Object.freeze({ az: Math.PI, el: Math.asin(OPENING_POSITION[2] / norm), dist: norm, at: Object.freeze([0, 0, 0]) });
export const FOV_DEG = 45;
/** The bulge that the opening must show whole and uncovered: within this many degrees of the galactic centre, in longitude and latitude. */
export const BULGE_DEG = Object.freeze({ l: 10, b: 7 });
/** Half the width of the view must hold the bulge and some sky beside it (degrees). */
export const HALF_WIDTH_DEG = 14;
/** The field of view (vertical, degrees) for a shape of the screen: 45, wider on a phone held upright. */
export function fovFor(aspect) { return Math.max(FOV_DEG, (360 / Math.PI) * Math.atan(Math.tan((HALF_WIDTH_DEG * Math.PI) / 180) / aspect)); }
const DIST = Object.freeze([2, 2500]);
/**
 * What the address asks for: ?star=<name | HIP n | Gaia DR4 number> first, then ?view=<longitude the camera looks to, degrees>,<degrees
 * above the plane>,<distance from the Sun, pc>; nothing (or something that is not a view): the opening. { kind: 'star' | 'view' | 'opening', star, orbit, bad }.
 */
export function askedView(q) {
  const star = (q.get('star') ?? '').trim(); if (star) return { kind: 'star', star, orbit: { ...OPENING }, bad: null };
  const text = q.get('view'); if (text === null) return { kind: 'opening', star: null, orbit: { ...OPENING }, bad: null };
  const v = text.split(',').map((x) => (x.trim() === '' ? Number.NaN : Number(x))); const ok = v.length === 3 && v.every(Number.isFinite) && Math.abs(v[1]) <= 85 && v[2] >= DIST[0] && v[2] <= DIST[1];
  if (!ok) return { kind: 'opening', star: null, orbit: { ...OPENING }, bad: text };
  return { kind: 'view', star: null, orbit: { az: ((v[0] + 180) * Math.PI) / 180, el: (v[1] * Math.PI) / 180, dist: v[2], at: OPENING.at }, bad: null };
}
/**
 * The camera of an orbit: { position, forward }. COS-V2-16: an orbit may have axes of its own (constellations.js tiltedOrbit: back, right, up at az 0, el 0),
 * then its camera has an `up`; pose: exactly this camera, until the visitor turns it.
 */
export function cameraOf(o) {
  if (o.pose) return { position: o.pose.position.slice(), forward: o.pose.forward.slice(), up: o.pose.up.slice() };
  if (o.axes) { const c = cameraOf({ az: o.az, el: o.el, dist: o.dist, at: [0, 0, 0] }); const out = (v) => [0, 1, 2].map((i) => o.axes.reduce((s, a, n) => s + a[i] * v[n], 0)); return { position: out(c.position).map((v, i) => v + o.at[i]), forward: out(c.forward), up: o.axes[2].slice() }; }
  const p = [o.dist * Math.cos(o.el) * Math.cos(o.az), o.dist * Math.cos(o.el) * Math.sin(o.az), o.dist * Math.sin(o.el)]; const n = Math.hypot(...p);
  return { position: p.map((v, i) => v + o.at[i]), forward: p.map((v) => -v / n) };
}
export const sameOrbit = (a, b) => Math.abs(a.az - b.az) < 1e-9 && Math.abs(a.el - b.el) < 1e-9 && Math.abs(a.dist / b.dist - 1) < 1e-9 && a.at.every((v, i) => Math.abs(v - b.at[i]) < 1e-9);
/** The way from one orbit to another, u from 0 to 1 already eased (the distance in even steps of its logarithm; the shorter way round). */
export function orbitBetween(a, b, u) {
  if (u >= 1) return { ...b }; let turn = (b.az - a.az) % (2 * Math.PI); if (turn > Math.PI) turn -= 2 * Math.PI; if (turn < -Math.PI) turn += 2 * Math.PI;
  return { az: a.az + turn * u, el: a.el + (b.el - a.el) * u, dist: a.dist * (b.dist / a.dist) ** u, at: a.at.map((v, i) => v + (b.at[i] - v) * u) };
}
/** Slow at both ends (as whole-sphere.js distanceAt). */
export const ease = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (6 * x - 15) + 10); };
/** Where the camera looks at a star from: between the Sun and the star, a little to the side, near enough to see it apart. */
export function orbitOfStar(place) { const d = Math.hypot(...place); const toSun = place.map((v) => -v / d); return { az: Math.atan2(toSun[1], toSun[0]) + 0.35, el: Math.max(-1.2, Math.min(1.2, Math.asin(toSun[2]) + 0.12)), dist: Math.max(DIST[0], Math.min(12, d * 0.3)), at: place.slice() }; }
