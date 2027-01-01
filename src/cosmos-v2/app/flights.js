// COS-V2-14: the flights of Living Cosmos v2. Pure (no DOM, no three.js, no clock): a flight is { name, title, ms, tiers, cut, pose(u), end, rings(u) },
// and pose(u), u = 0..1, is the camera at that moment: the same u gives the same picture, so a flight can be filmed frame by frame. NOT DEPLOYED.
// The stars stay at their measured places; the path of the camera and its speed are staged (said on the screen: STAGED).
// The way to a star, its arrival (the star and its neighbours in the picture) and the first seconds near the Sun are those of v1
// (src/cosmos/cosmos-travel.js, cosmos-opening.js), imported, not copied.
//   cut   the flight starts at a place of its own: the picture before it dissolves into its first one
//   end   the orbit (opening.js) the visitor has in hand at the end; pose(1) is exactly its camera
import { arrivalView, travelMs, travelPose } from '../../cosmos/cosmos-travel.js';
import { OPENING as V1_OPENING, openingState } from '../../cosmos/cosmos-opening.js';
import { FOV_DEG as V1_FOV_DEG } from '../../cosmos/cosmos-camera.js';
import { adapt } from '../engine/light.js';
import { OPENING, cameraOf, ease } from './opening.js';
import { LY_PER_PC, lyOf } from './rings.js';

export const STAGED = 'Real stars, staged camera';
export const OPENING_MS = 6000; export const LOOK_BACK_MS = 2200; export const TIERS_MS = Object.freeze({ wide: 20000, narrow: 14000 }); export const CLOUD_MS = 16000;
/** The data of the way are asked for before the start; not there after WAIT_MS: the flight starts all the same, SLOWER times as long. */
export const WAIT_MS = 1500; export const SLOWER = 1.6;
const clamp01 = (v) => Math.min(1, Math.max(0, v)); const smooth = (a, b, v) => ease((v - a) / (b - a)); const mix = (a, b, t) => a + (b - a) * t;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };

/** Between two directions along the great circle; opposite ones go round by the side. */
export function turn(a, b, t) {
  if (t <= 0) return a.slice(); if (t >= 1) return b.slice(); const w = Math.acos(Math.min(1, Math.max(-1, dot(a, b)))); if (w < 1e-7) return b.slice();
  if (Math.PI - w < 1e-3) { const s = unit(Math.abs(a[2]) < 0.9 ? [a[1], -a[0], 0] : [0, a[2], -a[1]]); return a.map((v, i) => v * Math.cos(Math.PI * t) + s[i] * Math.sin(Math.PI * t)); }
  return unit(a.map((v, i) => (v * Math.sin((1 - t) * w) + b[i] * Math.sin(t * w)) / Math.sin(w)));
}
/** The orbit that is exactly this camera, turning around the point `reach` pc in front of it. */
export function orbitFromPose({ position, forward }, reach) {
  const f = unit(forward); return { az: Math.atan2(-f[1], -f[0]), el: Math.asin(Math.min(1, Math.max(-1, -f[2]))), dist: reach, at: position.map((v, i) => v + f[i] * reach) };
}
const viewOfOrbit = (o) => ({ target: o.at.slice(), distance: o.dist, az: o.az, el: o.el });
const orbitOfView = (v) => ({ at: v.target.slice(), dist: v.distance, az: v.az, el: v.el });
const finish = (f, end, fovDeg) => { const last = { ...cameraOf(end), fovDeg }; return { tiers: null, cut: false, finishes: false, rings: null, target: end.at, ...f, end, pose: (u) => (u >= 1 ? { ...last, position: last.position.slice(), forward: last.forward.slice() } : f.pose(Math.max(0, u))) }; };

/** The place where v1's arrival is worked out: its camera is kept within 185 pc of the Sun, and the stars here reach 300, so the star is put here and moved back after (only differences count). */
const DESK = Object.freeze([100, 0, 0]);
/**
 * To a star: v1's path and arrival. from: { position, forward }; star: { at, absG (null: unknown), name }; neighbours: [{ at, weight }] (the Sun
 * is added); free: the part of the picture without controls, in half heights; fovDeg: of this screen.
 */
export function starFlight({ from, star, neighbours = [], free, fovDeg }) {
  const move = (p) => p.map((v, i) => v - star.at[i] + DESK[i]); const k = Math.tan((fovDeg * Math.PI) / 360) / Math.tan((V1_FOV_DEG * Math.PI) / 360);
  const view = arrivalView({ star: DESK.slice(), absG: star.absG, from: move(from.position), neighbours: [{ at: [0, 0, 0], weight: 1.5 }, ...neighbours].map((n) => ({ at: move(n.at), weight: n.weight })), free: Object.fromEntries(Object.entries(free).map(([a, b]) => [a, b * k])) });
  const to = { ...view, target: star.at.slice() }; const way = Math.hypot(...from.position.map((v, i) => v - star.at[i]));
  return finish({ name: 'star', title: `To ${star.name}`, ms: travelMs(way), pose: (u) => { const p = travelPose(from, to, u); return { position: p.position, forward: p.forward, fovDeg }; } }, orbitOfView(to), fovDeg);
}
/** Back to a view around the Sun (the opening unless said), by the same path. */
export function backFlight({ from, to = OPENING, fovDeg }) {
  const view = viewOfOrbit(to); return finish({ name: 'back', title: 'Back to the Sun', ms: travelMs(Math.max(to.dist, Math.hypot(...from.position))), pose: (u) => { const p = travelPose(from, view, u); return { position: p.position, forward: p.forward, fovDeg }; } }, { ...to, at: [...to.at] }, fovDeg);
}
/** From where the camera is, it turns to the Sun; the camera itself does not move. */
export function lookBackFlight({ from, fovDeg }) {
  const p = from.position; const d = Math.hypot(...p); const toSun = p.map((v) => -v / d);
  return finish({ name: 'lookback', title: 'Looking back at the Sun', ms: LOOK_BACK_MS, pose: (u) => ({ position: p.slice(), forward: turn(unit(from.forward), toSun, ease(u)), fovDeg }) }, { at: [0, 0, 0], dist: d, az: Math.atan2(p[1], p[0]), el: Math.asin(p[2] / d) }, fovDeg);
}
const FROM = 0.25;
/** The first opening of the session: v1's path (from the Sun, the near stars sliding by), in OPENING_MS, to exactly the view of the opening. */
export function openingFlight({ fovDeg }) {
  const view = viewOfOrbit(OPENING); const wide = Math.max(V1_OPENING.wideFovDeg, fovDeg); const at = (u) => openingState(FROM + (1 - FROM) * u, view); // v1 rests by the Sun for its first quarter (its title is on the screen then): left out here
  return finish({ name: 'opening', title: 'Out of the Sun’s neighbourhood', ms: OPENING_MS, cut: true, finishes: true, rings: (u) => { const r = at(u).rings; return (pc) => ({ 10: r[0], 25: r[1], 50: r[2] })[pc] ?? r[3]; }, pose: (u) => { const s = at(u); return { position: s.position, forward: s.forward, fovDeg: mix(wide, fovDeg, s.settle) }; } }, { ...OPENING, at: [0, 0, 0] }, fovDeg);
}

/** A smooth way through the points (t, v), never past them (Fritsch & Carlson 1980), at rest at both ends, slower at the points between by `keep`. */
export function throughPoints(t, v, keep = 0.5) {
  const n = t.length; const s = t.slice(1).map((x, i) => (v[i + 1] - v[i]) / (x - t[i])); const m = t.map((_, i) => (i === 0 || i === n - 1 || s[i - 1] * s[i] <= 0 ? 0 : (keep * 2 * s[i - 1] * s[i]) / (s[i - 1] + s[i])));
  return (x) => { if (x <= t[0]) return v[0]; if (x >= t[n - 1]) return v[n - 1]; let i = 0; while (x > t[i + 1]) i += 1; const h = t[i + 1] - t[i]; const p = (x - t[i]) / h; const a = p * p * (3 - 2 * p); const b = p * (1 - p) * (1 - p); const c = -p * p * (1 - p); return v[i] * (1 - a) + v[i + 1] * a + h * (b * m[i] + c * m[i + 1]); };
}
/**
 * From the Sun to the edge of the data, in one movement: out of the Sun's neighbourhood, slower where the whole sphere of each depth comes into
 * the picture. whole: [distance (pc) from which each depth is whole on this screen]; depths: [100, 200, 300] or, on a phone, [100, 200].
 * A ring and the year of its light come in when the camera has left it behind.
 */
export function tiersFlight({ whole, depths, end, fovDeg, narrow = false }) {
  const n = depths.length; const t = [0, ...depths.map((_, i) => (n === 3 ? [0.42, 0.72, 1] : [0.55, 1])[i])]; const START = 3; const way = throughPoints(t, [START, ...whole].map(Math.log));
  const at = (u) => { const r = u >= 1 ? end.dist : Math.exp(way(u)); return { r, az: mix(end.az - 1.9, end.az, ease(u)), el: mix(0.12, end.el, ease(u)) }; };
  const shows = (pc) => { const i = depths.indexOf(pc); return i > 0 ? [whole[i - 1] * 1.04, whole[i - 1] * 1.35] : [pc * 1.3, pc * 2]; };
  return finish({ name: 'tiers', title: `From the Sun to ${lyOf(depths[n - 1])} light-years`, ms: narrow ? TIERS_MS.narrow : TIERS_MS.wide, cut: true, tiers: depths.slice(), rings: (u) => { const r = at(clamp01(u)).r; return (pc) => { const [a, b] = shows(pc); return smooth(Math.log(a), Math.log(b), Math.log(r)); }; },
    pose: (u) => { const o = at(u); return { ...cameraOf({ az: o.az, el: o.el, dist: o.r, at: [0, 0, 0] }), fovDeg }; } }, { ...end, at: [0, 0, 0] }, fovDeg);
}
/** Through a dark cloud: straight along the way of src/cosmos-v2/data/dark-cloud.json (chosen from the dust grid), slower inside the cloud. */
export function cloudFlight({ path, tiers, fovDeg }) {
  const d = path.to.map((v, i) => v - path.from[i]); const len = Math.hypot(...d); const f = d.map((v) => v / len); const s = throughPoints([0, 0.3, 0.72, 1], [0, 0.35, 0.66, 1], 0.9);
  const place = (u) => path.from.map((v, i) => v + d[i] * s(u)); const REACH = 40;
  return finish({ name: 'cloud', title: 'Through a dark cloud', ms: CLOUD_MS, cut: true, tiers: tiers.slice(), along: s, rings: () => () => 0, pose: (u) => ({ position: place(u), forward: f.slice(), fovDeg }) }, orbitFromPose({ position: path.to, forward: f }, REACH), fovDeg);
}
/** The speed of the camera (pc a second of the visitor's time) at u, for a flight played at `rate` (1: its own ms). */
export function speedAt(flight, u, rate = 1) {
  const h = 1e-3; const a = Math.max(0, u - h); const b = Math.min(1, u + h); const p = flight.pose(a).position; const q = flight.pose(b).position; return (Math.hypot(...q.map((v, i) => v - p[i])) / (((b - a) * flight.ms) / 1000)) * rate;
}
const SECONDS_A_YEAR = 31557600; // the Julian year, of the light-year
/** pc a second as a multiple of the speed of light: 1 pc is LY_PER_PC years of light. */
export const timesLight = (pcPerS) => pcPerS * LY_PER_PC * SECONDS_A_YEAR;
/** "120 million times the speed of light" (two figures: the camera's speed is staged). */
export function speedWords(pcPerS) {
  const c = timesLight(pcPerS); if (c < 1) return 'at rest'; const two = Number(c.toPrecision(2));
  const said = two >= 1e9 ? `${(two / 1e9).toFixed(two < 1e10 ? 1 : 0)} billion` : two >= 1e6 ? `${(two / 1e6).toFixed(two < 1e7 ? 1 : 0)} million` : two.toLocaleString('en-US'); return `${said} times the speed of light`;
}
/** The places to load for before a flight: evenly in u, both ends. */
export const waypoints = (flight, n = 40) => Array.from({ length: n }, (_, i) => flight.pose(i / (n - 1)));

/**
 * The clock of a flight as it is watched: u from the frames' times; a stall (a frame longer than 100 ms) slows it and never makes it jump;
 * rate below 1: slower (the data late); full(): they are there now, its own speed again over FULL_MS. stop(): it comes to rest within STOP_MS where it is. hurry(): the rest of the way in HURRY_MS, from the
 * speed it has, to rest at the end. now in ms.
 */
export const FULL_MS = 1500; export const STOP_MS = 500; export const HURRY_MS = 900;
export function createClock(ms, { rate = 1 } = {}) {
  let last = null; let u = 0; let stopping = null; let hurrying = null; let speed = rate; let filling = null; let base = rate;
  return {
    frame(now) {
      const dt = last === null ? 0 : Math.min(100, Math.max(0, now - last)); last = now;
      if (hurrying) { // a cubic from the speed it had to rest
        hurrying.t += dt; const x = Math.min(1, hurrying.t / HURRY_MS); const way = 1 - hurrying.from; const s = Math.min(3, (hurrying.speed / ms) * HURRY_MS / way); const next = hurrying.from + way * (s * x * (1 - x) * (1 - x) + x * x * (3 - 2 * x)); speed = dt > 0 ? ((next - u) * ms) / dt : speed; u = x >= 1 ? 1 : next; return u;
      }
      if (filling !== null) { filling += dt; base = rate + (1 - rate) * ease(filling / FULL_MS); speed = base; }
      if (stopping !== null) { stopping += dt; speed = base * (1 - ease(stopping / STOP_MS)); }
      u = Math.min(1, u + (dt * speed) / ms); return u;
    },
    stop() { if (!hurrying) stopping ??= 0; }, full() { filling ??= 0; }, hurry() { if (u < 1) hurrying ??= { from: u, speed, t: 0 }; },
    get stopped() { return stopping !== null && stopping >= STOP_MS; }, get stopping() { return stopping !== null; }, get hurrying() { return hurrying !== null; }, get rate() { return speed; },
  };
}

/** The moments whose light a filmed frame needs: the FILM_S seconds before it, every FILM_STEP_S. */
export const FILM_S = 2.1; export const FILM_STEP_S = 0.15;
export function filmMoments(flight, u) { const n = Math.round(FILM_S / FILM_STEP_S); return Array.from({ length: n + 1 }, (_, i) => Math.max(0, u - ((n - i) * FILM_STEP_S * 1000) / flight.ms)); }
/** The exposure of a filmed frame: the adaptation of light.js, played over those moments (goals: the exposure each of them asks for). */
export function filmExposure(goals, stepS = FILM_STEP_S) { let e = goals[0]; for (const g of goals.slice(1)) e = adapt(e, g, stepS); return e; }
