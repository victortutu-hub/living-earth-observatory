// COS-V2-16: the constellations in depth. Pure (no DOM, no three.js, no request): what a figure is, where its stars are, and where the camera is on its way
// from the Sun to the side of it. The lines are a human convention (Marc van der Sluys, ConstellationLines, CC BY 4.0, matched by us to Gaia and Hipparcos:
// docs/cosmos-v2-constellations.md); the distances are measured. NOT DEPLOYED. Directions and places: galactic axes, pc, the Sun at 0.
//
// The rule of the side (the same for all 88, nothing set by hand). a: the direction from the Sun to the middle of the figure. Across a, the figure has a
// long and a short axis (the principal axes of the directions of its stars). The camera leaves along the SHORT one, toward celestial east, and goes round
// the figure by 90 degrees: the depth is then seen at full length and the long axis stays across it, so the stars hide each other least. At the
// end the depth lies along the longer side of the screen. In the picture at the end: the Sun and every star up to FAR.median times the median distance
// of the figure, or FAR.nearest times its nearest star if that is more; the farther ones are left outside it, and the page says which. On the way the camera
// keeps the stars of the picture in the middle and at the size they go to.
import { formatDistance } from '../../cosmos/cosmos-star.js';
import { properName, shownName } from './names.js';
import { distanceOf } from '../engine/star-raw.js';
import { lyWords } from './rings.js';

export const CONSTELLATIONS_FORMAT = 'luminomorphism.cosmos-v2-constellations/2';
export const PROPOSED = Object.freeze(['Ori', 'UMa', 'Cas', 'Cyg', 'Sco', 'Cru']);
export const CONVENTION = 'The lines are a human convention. The distances are measured.';
export const FAR = Object.freeze({ median: 3, nearest: 25 }); export const POOR = 0.2; export const MOST_LABELS = 8;
export const FOV_RANGE = Object.freeze([14, 140]);
/** COS-V2-16b: while a constellation is open the light of everything else (stars, background) is divided by this; the same for all 88, chosen from the measured contrast (docs/cosmos-v2-constellations.md). */
export const DIM_FACTOR = 10;
/** The factor in words, from the value applied: "8", or "3.4" on the way. */
export const factorWords = (keep) => { const f = 1 / keep; return Math.abs(f - Math.round(f)) < 0.005 ? String(Math.round(f)) : f.toFixed(1); };
/** The stars of a figure whose parallaxes in Gaia DR4 and in Hipparcos differ by more than 3 times their errors (match-constellations.mjs). */
export const disagreeing = (f) => f.stars.filter((s) => s.star.other);
/** The distance of a parallax and its 68 % interval. open: the parallax minus its error is not above 0: there is no far end, and 1000 / parallax says nothing. */
/** COS-V2-18: pr: [bias, alpha, beta, L], what the statistical distance of a star from Gaia needs (star-raw.js); such a distance always has a far end. */
export const rawOf = ({ plx, e, pr }) => ({ parallax: plx, parallaxError: e, prior: pr ? { bias: pr[0], alpha: pr[1], beta: pr[2], L: pr[3] } : null });
export function intervalOf(star) { const { plx, e } = star; if (star.pr) { const { dist16, dist50, dist84 } = distanceOf(rawOf(star)); return { dist50, dist16, dist84, open: false }; } const open = !(e < plx); return { dist50: 1000 / plx, dist16: 1000 / (plx + e), dist84: open ? null : 1000 / (plx - e), open }; }

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); }; const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k); const mix = (a, b, t) => a + (b - a) * t; const RAD = Math.PI / 180;

// ---- What a figure is.
export const writtenName = (s) => (s.iau ? properName(s.name) : shownName(s.name));
export const pcWords = (d) => `${d < 100 ? d.toFixed(1) : Math.round(d).toLocaleString('en-US')} pc`;
/** COS-V2-23: "26.2 light-years (8.0 pc)", or "at least 222 light-years (68 pc)" for an interval without a far end; short (a small screen): "26 ly". */
export const distanceWords = (s, { short = false } = {}) => { const d = s.interval.open ? s.interval.dist16 : s.interval.dist50; return `${s.interval.open ? 'at least ' : ''}${lyWords(d, { short })}${short ? '' : ` (${pcWords(d)})`}`; };
/**
 * The figure of constellation c of the data: { abbr, name, english, edges: [[a, b]] (places in stars), stars: [{ i, star, name, dir, at (where it is drawn:
 * its distance, or the near end of an interval that is open), interval }], nearest, farthest (of those with a closed interval), outside (farther than the picture) }.
 * m: ICRS -> galactic.
 */
export function figureOf(data, c, m) {
  const ids = [...new Set(c.lines.flat())]; const place = new Map(ids.map((i, n) => [i, n])); const seen = new Set(); const edges = [];
  for (const l of c.lines) for (let n = 1; n < l.length; n += 1) { const e = [place.get(l[n - 1]), place.get(l[n])]; const key = `${Math.min(...e)}-${Math.max(...e)}`; if (e[0] !== e[1] && !seen.has(key)) { seen.add(key); edges.push(e); } }
  const stars = ids.map((i) => {
    const star = data.stars[i]; const a = star.ra * RAD; const d = star.dec * RAD; const v = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; const dir = m.map((r) => dot(r, v)); const interval = intervalOf(star);
    const far = interval.open ? interval.dist16 : interval.dist50; return { i, star, name: writtenName(star), dir, distPc: far, at: dir.map((x) => x * far), interval };
  });
  const closed = stars.filter((s) => !s.interval.open).sort((x, y) => x.distPc - y.distPc); const all = stars.map((s) => s.distPc).sort((x, y) => x - y); const reach = Math.max(FAR.median * all[Math.floor((all.length - 1) / 2)], FAR.nearest * all[0]);
  return { abbr: c.abbr, name: c.name, english: c.english, edges, stars, nearest: closed[0], farthest: closed.at(-1), reach, outside: stars.filter((s) => s.distPc > reach), moves: c.moves ?? null };
}
const listed = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** "8.036 pc (8.031–8.040 pc)", and whole parsecs from 100 on. */
const known = (i) => { if (i.dist50 < 100) { const w = formatDistance(i); return { value: w.value, interval: w.interval }; } const n = (d) => Math.round(d).toLocaleString('en-US'); return { value: `${n(i.dist50)} pc`, interval: `${n(i.dist16)}–${n(i.dist84)} pc` }; };
/** The sentences beside a figure: [{ text, tone }]. */
export function figureWords(f, data) {
  const one = (s) => { const w = known(s.interval); return `${s.name}, ${lyWords(s.interval.dist50)} (${w.value}${w.interval ? `; ${w.interval}` : ''})`; }; const out = [{ text: CONVENTION, tone: 'lead' }, { text: `Nearest: ${one(f.nearest)}.` }, { text: `Farthest: ${one(f.farthest)}.` }];
  const two = disagreeing(f); if (two.length) out.push({ text: `At ${two.length} of the ${f.stars.length} stars Gaia and Hipparcos disagree, marked // from the side (${listed(two.map((s) => s.name))}): the real uncertainty is larger than the interval drawn.`, main: true });
  for (const s of f.stars) if (s.interval.open) out.push({ text: `${s.name}: distance poorly known, ${distanceWords(s)}. Its parallax is smaller than its error.` }); else if (s.star.e / s.star.plx > POOR) out.push({ text: `${s.name}: distance poorly known, ${lyWords(s.interval.dist16).split(' ')[0]}–${lyWords(s.interval.dist84)} (${known(s.interval).interval}).` });
  if (f.outside.length) out.push({ text: `From the side, ${listed(f.outside.map((s) => s.name))} ${f.outside.length > 1 ? 'are' : 'is'} farther than the picture reaches.`, tone: 'note' });
  if (f.moves) {
    const named = (l) => l.map((i) => writtenName(data.stars[i])); out.push({ text: `${listed(named(f.moves.together))} move together through space: their velocities agree with the core of the Ursa Major group (${f.moves.source}). The others only look near them, ${listed(named(f.moves.apart).filter((n) => ['Dubhe', 'Alkaid'].includes(n)))} too.` });
    if (f.moves.unknown.length) out.push({ text: `For ${listed(named(f.moves.unknown))} the sources used here do not say.`, tone: 'note' });
  }
  return out;
}

// ---- Cameras: { position, forward, up, fovDeg }; up missing: galactic north.
const NORTH_UP = Object.freeze([0, 0, 1]);
/** The axes of a camera: right, up, forward. */
export function axesOf({ forward, up = NORTH_UP }) { const f = unit(forward); let r = cross(f, up); if (Math.hypot(...r) < 1e-9) r = cross(f, [0, 1, 0]); r = unit(r); return { r, u: cross(r, f), f }; }
function quatOf({ r, u, f }) { // the rotation with columns r, u, -f
  const m = [r[0], u[0], -f[0], r[1], u[1], -f[1], r[2], u[2], -f[2]]; const t = m[0] + m[4] + m[8]; let q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; } else { const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; } return q;
}
const turnBy = ([x, y, z, w], v) => { const t = cross([x, y, z], v).map((c) => 2 * c); return add(add(v, t, w), cross([x, y, z], t)); };
/** Between two camera axes, the shortest way round. */
export function axesBetween(a, b, t) {
  const p = quatOf(a); let q = quatOf(b); let c = p.reduce((s, v, i) => s + v * q[i], 0); if (c < 0) { q = q.map((v) => -v); c = -c; }
  const w = Math.acos(Math.min(1, c)); const k = w < 1e-6 ? [1 - t, t] : [Math.sin((1 - t) * w) / Math.sin(w), Math.sin(t * w) / Math.sin(w)]; const raw = p.map((v, i) => v * k[0] + q[i] * k[1]); const n = Math.hypot(...raw); const s = raw.map((v) => v / n);
  return { r: turnBy(s, [1, 0, 0]), u: turnBy(s, [0, 1, 0]), f: turnBy(s, [0, 0, -1]) };
}
const tanOf = (fovDeg) => Math.tan((fovDeg * Math.PI) / 360); const fovBetween = (a, b, t) => (a === b ? a : (360 / Math.PI) * Math.atan(Math.exp(mix(Math.log(tanOf(a)), Math.log(tanOf(b)), t))));
/** Between two cameras: straight in space, turning the shortest way; the ends exactly. */
export function poseBetween(a, b, t) {
  if (t <= 0) return a; if (t >= 1) return b; const x = axesBetween(axesOf(a), axesOf(b), t); return { position: a.position.map((v, i) => mix(v, b.position[i], t)), forward: x.f, up: x.u, fovDeg: fovBetween(a.fovDeg, b.fovDeg, t) };
}
/** The orbit (opening.js) that is exactly this camera, around the point `reach` pc in front of it, in axes of its own: level on its screen. */
export function tiltedOrbit(pose, reach) { const { r, u, f } = axesOf(pose); return { az: 0, el: 0, dist: reach, at: add(pose.position, f, reach), axes: [f.map((v) => -v), r, u], fovDeg: pose.fovDeg, pose }; }
/** A flight that starts from a camera with another up or another field of view: both come to those of the flight on the way. */
export function levelled(flight, from) {
  const roll = (() => { const a = axesOf(from); const l = axesOf({ forward: from.forward }); return Math.atan2(dot(a.u, l.r), dot(a.u, l.u)); })(); const soft = (u) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
  if (Math.abs(roll) < 1e-9 && from.fovDeg === flight.pose(0).fovDeg) return flight; return { ...flight, pose: (u) => { const p = flight.pose(u); if (u >= 1) return p; const w = soft(u); const l = axesOf({ forward: p.forward }); const a = roll * (1 - w); return { ...p, up: add(l.u.map((v) => v * Math.cos(a)), l.r, Math.sin(a)), fovDeg: fovBetween(from.fovDeg, p.fovDeg, w) }; } };
}

/** The part of the screen without controls as { left, right, bottom, top } in half heights from its middle; box: in px from the top left. */
export const freeArea = ({ x0, x1, y0, y1 }, w, h) => ({ left: (2 * x0 - w) / h, right: (2 * x1 - w) / h, bottom: (h - 2 * y1) / h, top: (h - 2 * y0) / h });
const bounds = (pts) => { const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
/** The whole figure as it is seen from the Sun, celestial north up (so east is on the left, as on the sky), in the free part of the screen. */
export function earthPose(f, { north, free }) {
  let fwd = unit(f.stars.reduce((s, x) => add(s, x.dir), [0, 0, 0])); const top = axesOf({ forward: fwd, up: north }).u; /* north at the middle of the figure */ let t = 1; const [lo, hi] = FOV_RANGE.map(tanOf);
  for (let k = 0; k < 60; k += 1) {
    const x = axesOf({ forward: fwd, up: top }); const b = bounds(f.stars.map((s) => { const z = Math.max(0.05, dot(s.dir, x.f)); return [dot(s.dir, x.r) / z, dot(s.dir, x.u) / z]; })); t = Math.min(hi, Math.max(lo, (b.x1 - b.x0) / (free.right - free.left), (b.y1 - b.y0) / (free.top - free.bottom)));
    fwd = unit(add(add(x.f, x.r, 0.7 * ((b.x0 + b.x1) / 2 - (t * (free.left + free.right)) / 2)), x.u, 0.7 * ((b.y0 + b.y1) / 2 - (t * (free.bottom + free.top)) / 2)));
  }
  return { position: [0, 0, 0], forward: fwd, up: axesOf({ forward: fwd, up: top }).u, fovDeg: (360 / Math.PI) * Math.atan(t) };
}
/** The way out, by the rule above: { a (to the middle), s (where the camera leaves), l (the long axis) }. */
export function sideOf(f, north) {
  const a = unit(f.stars.reduce((s, x) => add(s, x.dir), [0, 0, 0])); const east = unit(cross(north, a)); const up = cross(a, east); const pts = f.stars.map((s) => [dot(s.dir, east), dot(s.dir, up)]); const n = pts.length; const m = [0, 1].map((i) => pts.reduce((s, p) => s + p[i], 0) / n);
  let xx = 0; let yy = 0; let xy = 0; for (const p of pts) { const x = p[0] - m[0]; const y = p[1] - m[1]; xx += x * x; yy += y * y; xy += x * y; } const w = 0.5 * Math.atan2(2 * xy, xx - yy); // the angle of the long axis from east
  let s = add(east.map((v) => v * -Math.sin(w)), up, Math.cos(w)); const toEast = dot(s, east); if (toEast < -1e-9 || (Math.abs(toEast) <= 1e-9 && dot(s, up) < 0)) s = s.map((v) => -v); return { a, s, l: cross(a, s) };
}
const turnAxes = (k, w) => { const h = w / 2; const q = [...k.map((v) => v * Math.sin(h)), Math.cos(h)]; return (x) => ({ r: turnBy(q, x.r), u: turnBy(q, x.u), f: turnBy(q, x.f) }); };
/**
 * The way from the Sun to the side: { at(u) -> camera (u 0: earth exactly; 1: side exactly), earth, side, way }. north: the celestial pole; free: freeArea();
 * wide: the screen is wider than high; fovDeg: at the side.
 */
export function depthPath(f, { north, free, wide, fovDeg }) {
  const earth = earthPose(f, { north, free }); const way = sideOf(f, north); const { a, s, l } = way; const k = cross(a.map((v) => -v), s); const swing = turnAxes(k, Math.PI / 2); const from = axesOf(earth); const last = swing(from); const fwd = s.map((v) => -v);
  const across = wide ? l : a; const up = dot(across, last.u) >= 0 ? across : across.map((v) => -v); const side = axesOf({ forward: fwd, up }); const inside = f.stars.filter((x) => !f.outside.includes(x)).map((x) => x.at); const shown = [[0, 0, 0], ...inside]; const far = Math.max(...inside.map((p) => Math.hypot(...p)));
  const t = tanOf(fovDeg); let cam = add(a.map((v) => (v * far) / 2), s, 2 * far);
  for (let n = 0; n < 200; n += 1) {
    const b = bounds(shown.map((p) => { const d = add(p, cam, -1); const z = Math.max(1e-3 * far, dot(d, side.f)); return [dot(d, side.r) / z, dot(d, side.u) / z]; })); const R = dot(cam, s); const k1 = Math.max((b.x1 - b.x0) / (free.right - free.left), (b.y1 - b.y0) / (free.top - free.bottom)) / t;
    cam = add(add(cam, side.r, 0.6 * R * ((b.x0 + b.x1) / 2 - (t * (free.left + free.right)) / 2)), side.u, 0.6 * R * ((b.y0 + b.y1) / 2 - (t * (free.bottom + free.top)) / 2)); cam = add(cam, s, R * (k1 ** 0.5 - 1));
  }
  const end = { position: cam, forward: side.f, up: side.u, fovDeg }; const h = Math.max(0.1 * far, dot(cam, a)); const pivot = a.map((v) => v * h); const R = dot(cam, s); const rest = add(add(cam, pivot, -1), s, -R); const back = turnAxes(k, -Math.PI / 2)(side);
  /** How the stars of the picture lie in a view: the place of their mean direction (tangents) and their size (the spread of the directions). */
  const lie = (position, x, dirs = inside) => { const d = dirs.map((p, i) => { const v = add(p, position, -1); const n = Math.hypot(...v); return n > 1e-9 ? v.map((c) => c / n) : f.stars.filter((q) => !f.outside.includes(q))[i].dir; }); const m = unit(d.reduce((q, v) => add(q, v), [0, 0, 0])); const z = Math.max(0.2, dot(m, x.f)); return { m, at: [dot(m, x.r) / z, dot(m, x.u) / z], size: Math.sqrt(d.reduce((q, v) => q + 2 * (1 - dot(v, m)), 0) / d.length) + 1e-3 }; };
  const L0 = lie(earth.position, from); const L1 = lie(end.position, side); const zoom = [Math.log(tanOf(earth.fovDeg) / L0.size), Math.log(t / L1.size)];
  return { earth, side: end, way, at(u) {
    if (u <= 0) return earth; if (u >= 1) return end; const w = (Math.PI / 2) * u; const r = h * (R / h) ** u; let x = turnAxes(k, w)(axesBetween(from, back, u)); const position = add(add(add(pivot, a, -r * Math.cos(w)), s, r * Math.sin(w)), rest, u * u);
    let now = lie(position, x); const want = [0, 1].map((i) => mix(L0.at[i], L1.at[i], u)); for (let n = 0; n < 12; n += 1) { x = axesOf({ forward: add(add(x.f, x.r, now.at[0] - want[0]), x.u, now.at[1] - want[1]), up: x.u }); now = lie(position, x); }
    return { position, forward: x.f, up: x.u, fovDeg: (360 / Math.PI) * Math.atan(Math.min(tanOf(FOV_RANGE[1]), Math.exp(mix(zoom[0], zoom[1], u)) * now.size)) };
  } };
}

// ---- On the screen.
/** The part of a segment in front of the camera, projected (CSS px): [x0, y0, x1, y1], or null. vp: column-major view-projection. */
export function segmentOnScreen(vp, a, b, width, height, near = 1e-5) {
  const c = [a, b].map((p) => [0, 1, 3].map((i) => vp[i] * p[0] + vp[4 + i] * p[1] + vp[8 + i] * p[2] + vp[12 + i])); if (c[0][2] <= near && c[1][2] <= near) return null;
  for (const [i, j] of [[0, 1], [1, 0]]) if (c[i][2] < near) { const t = (near - c[i][2]) / (c[j][2] - c[i][2]); c[i] = c[i].map((v, n) => v + (c[j][n] - v) * t); }
  return c.flatMap(([x, y, w]) => [(x / w * 0.5 + 0.5) * width, (0.5 - y / w * 0.5) * height]);
}
const inBox = (x, y, b, m = 0) => x > b.x - m && x < b.x + b.w + m && y > b.y - m && y < b.y + b.h + m;
/**
 * COS-V2-16b: where a line of the figure ends when its star is outside the picture: the last place on the way from (x0, y0), inside the screen, before the
 * edge or a control: { x, y, dx, dy (the way it goes on) }, or null when no place on it is free. (It may start under one: under the mark of the Sun.)
 */
export function exitOf([x0, y0, x1, y1], { width, height, obstacles = [], edge = 14 }) {
  const n = Math.hypot(x1 - x0, y1 - y0); if (!(n > 1)) return null; const dx = (x1 - x0) / n; const dy = (y1 - y0) / n; const free = (x, y) => x >= edge && x <= width - edge && y >= edge && y <= height - edge && !obstacles.some((b) => inBox(x, y, b, 8));
  const most = Math.min(n, Math.hypot(width, height)); /* a star beside the camera is billions of px away */ let last = null; for (let t = 0; t < most; t += 2) { if (free(x0 + dx * t, y0 + dy * t)) last = t; else if (last !== null) break; } return last === null ? null : { x: x0 + dx * last, y: y0 + dy * last, dx, dy };
}
export const onScreen = (p, width, height) => Boolean(p) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
/** The middle of the part of a segment that is on the screen, or null: from there a line leaves on both sides. */
export function middleOnScreen([x0, y0, x1, y1], width, height) {
  let a = 0; let b = 1; for (const [p, q] of [[x0 - x1, x0], [x1 - x0, width - x0], [y0 - y1, y0], [y1 - y0, height - y0]]) { if (p === 0) { if (q < 0) return null; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p); }
  return a < b ? { x: mix(x0, x1, (a + b) / 2), y: mix(y0, y1, (a + b) / 2) } : null;
}
const overlap = (a, b, gap = 3) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/** The order in which the stars get their names: the nearest, the farthest, then the brightest. */
export const labelOrder = (f) => [...new Set([f.nearest, f.farthest, ...f.stars.slice().sort((x, y) => (x.star.g ?? 99) - (y.star.g ?? 99))])].slice(0, MOST_LABELS);
/**
 * Places for at most MOST_LABELS names: beside their star, never over each other, another star of the figure, a control or the edge. items: [{ key, x, y, w, h }]
 * in the order of labelOrder; points: the stars of the figure on the screen; before: Map key -> the side it had (kept while it is free). Returns [{ key, side, box }].
 */
export function placeNames({ items, points, obstacles = [], width, height, before = new Map() }) {
  const taken = obstacles.slice(); const out = []; const D = 11;
  for (const p of items.slice(0, MOST_LABELS)) {
    const sides = [[p.x + D, p.y - p.h / 2], [p.x - D - p.w, p.y - p.h / 2], [p.x - p.w / 2, p.y - D - p.h], [p.x - p.w / 2, p.y + D], [p.x + D * 0.7, p.y - D - p.h], [p.x + D * 0.7, p.y + D], [p.x - D * 0.7 - p.w, p.y - D - p.h], [p.x - D * 0.7 - p.w, p.y + D]].map(([x, y], side) => ({ side, box: { x: Math.round(x), y: Math.round(y), w: p.w, h: p.h } }));
    if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue; const old = before.get(p.key); if (old !== undefined) sides.unshift(sides.splice(old, 1)[0]);
    const good = sides.find(({ box: b }) => b.x >= 4 && b.y >= 4 && b.x + b.w <= width - 4 && b.y + b.h <= height - 4 && !taken.some((t) => overlap(b, t)) && !points.some((q) => (q.x !== p.x || q.y !== p.y) && q.x > b.x - 4 && q.x < b.x + b.w + 4 && q.y > b.y - 4 && q.y < b.y + b.h + 4));
    if (good) { out.push({ key: p.key, ...good }); taken.push(good.box); }
  }
  return out;
}
/** The stars whose light is now a point of the background (its weight is 1): they are taken out of it and drawn at their place. weight: per point. [{ s (star of the figure), p }]. */
export const movedPoints = (f, weight) => f.stars.flatMap((s) => (s.star.p ?? []).filter((p) => weight[p] === 1).map((p) => ({ s, p })));
/** M_G of a point of the background (stored as G - 5 log10(100)) for a star at distPc: from the Sun, the same G. */
export const absGAt = (stored, distPc) => stored + 10 - 5 * Math.log10(distPc / 10);
/** The names of the figures for a search, as entries of cosmos-names.js. */
export const nameEntry = (star, i = -1) => ({ i, name: star.name, aliases: star.also, nameSource: star.iau ? 'IAU Catalog of Star Names' : 'Bright Star Catalogue (Hoffleit & Warren 1991)', hip: star.hip, gaiaDr4: star.gaia, bV: star.bV, vMag: star.v, planets: [] });
