// COS-04: the flight of the camera to a star and back, pure (no DOM, no three.js). The stars stay at their measured places;
// the path, its speed (even on a log scale of the distance left) and the last view are staged (STYLISATION).
import { FOV_DEG, cameraPosition, clampView, direction } from './cosmos-camera.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };
export const TRAVEL = Object.freeze({ minMs: 3000, maxMs: 5000, farPc: 100, arrivalMagnitude: 3.5, nearPc: 0.03, widePc: 2, turnBy: 0.5 });

/** Longer for a longer way: 3 s beside, 5 s from 100 pc on. */
export const travelMs = (pc) => TRAVEL.minMs + (TRAVEL.maxMs - TRAVEL.minMs) * Math.sqrt(clamp(pc / TRAVEL.farPc, 0, 1));

/** How near to stop: where the star has apparent magnitude 3.5, bright but not larger than its neighbours allow. */
export const arrivalDistance = (absG) => (absG === null ? 0.1 : clamp(10 ** ((TRAVEL.arrivalMagnitude - absG) / 5 + 1), TRAVEL.nearPc, TRAVEL.widePc));

/**
 * The last view: the star in the middle, seen from the side that has the most neighbours (and the Sun) in the picture.
 * from: the camera now; neighbours: [{ at: [x, y, z], weight }]; free: the part of the picture without panels, in half heights.
 */
export function arrivalView({ star, absG, from, neighbours, free }) {
  const away = unit(from.map((v, k) => v - star[k])); const az0 = Math.atan2(away[1], away[0]); const el0 = Math.asin(clamp(away[2], -1, 1));
  const distance = arrivalDistance(absG); const half = Math.tan((FOV_DEG * Math.PI) / 360); let best = null;
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) for (const rise of [0, 0.3, -0.3]) {
    const view = clampView({ target: star, distance, az: az0 + turn, el: clamp(el0 + rise, -0.9, 0.9) });
    const eye = cameraPosition(view); const f = direction(view.az, view.el).map((v) => -v); const right = [-Math.sin(view.az), Math.cos(view.az), 0];
    const up = [right[1] * f[2], -right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
    let score = -0.2 * (Math.abs(turn) + Math.abs(rise));
    for (const { at, weight } of neighbours) {
      const v = at.map((c, k) => c - eye[k]); const dot = (a) => v[0] * a[0] + v[1] * a[1] + v[2] * a[2]; const depth = dot(f) * half; if (depth <= 0) continue;
      const x = dot(right) / depth; const y = dot(up) / depth;
      if (x > free.left && x < free.right && y > free.bottom && y < free.top && Math.hypot(x, y) > 0.08) score += weight;
    }
    if (!best || score > best.score) best = { score, view };
  }
  return best.view;
}

function between(a, b, t) { // unit vectors, along the great circle
  const angle = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  if (angle < 1e-6) return [...b];
  let c = b; if (Math.PI - angle < 1e-3) c = unit([b[0] - a[1] * 0.01, b[1] + a[0] * 0.01, b[2] + 0.01]); // opposite: any side
  const w = Math.acos(clamp(a[0] * c[0] + a[1] * c[1] + a[2] * c[2], -1, 1)); const p = Math.sin((1 - t) * w) / Math.sin(w); const q = Math.sin(t * w) / Math.sin(w);
  return unit(a.map((v, k) => v * p + c[k] * q));
}

/** The camera at u = 0..1, from { position, forward } to a view (cosmos-camera.js): it turns to its target first, then nears it. */
export function travelPose(from, view, u) {
  const way = direction(view.az, view.el);
  if (u >= 1) return { position: cameraPosition(view), forward: way.map((v) => -v), left: view.distance, done: 1 };
  const off = from.position.map((v, k) => v - view.target[k]); const start = Math.max(1e-9, Math.hypot(...off)); const e = smooth(0, 1, u);
  const left = Math.exp(Math.log(start) + (Math.log(view.distance) - Math.log(start)) * e); const side = between(off.map((v) => v / start), way, e);
  return { position: view.target.map((v, k) => v + left * side[k]), forward: between(from.forward, side.map((v) => -v), smooth(0, TRAVEL.turnBy, u)), left, done: e };
}
