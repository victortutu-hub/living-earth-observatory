// LOT 71: the orbit of the everest-observed beat and the layout of its labels (pure: no three.js, no DOM).
import { HIMALAYA_REGION_CENTER } from '../../../src/config/himalaya-peaks.js';
import { localBasis, projectLonLat } from '../../../src/himalaya/projection.js';

const RAD = Math.PI / 180;
export const SUMMIT = Object.freeze({ lat: 27.98806, lon: 86.92521 });
// Kilometres from the summit (east, north) and above sea level; azimuth of the camera from the summit. It starts south of the
// summit, north up, as the descent before it ends; the whole frame stays on the 20 x 20 km image. spanSec = beat + crossfade.
export const EVEREST_ORBIT = Object.freeze({
  heightKm: 12, radiusKm: 4, fromAzimuth: 180, arcDeg: 110, spanSec: 9.6, targetHeightKm: 7,
  fromTarget: Object.freeze([-1.2, -1]), toTarget: Object.freeze([-0.4, 1]),
});
// LOT 72, 9:16: framed on its content, not zoomed. Summit, Camp IV · South Col, Camp III and Camp II fit across the narrow frame with
// a margin (0.26-0.79 of the width) and in the subject zone (0.42-0.75 of the height): the camera is farther and the target is the
// middle of the four. The camera looks down more steeply than in landscape (75 degrees below the horizon at the start, 57 in
// landscape) for a reason: at the landscape tilt the four do not fit in the height of the subject zone and the top of the frame
// leaves the 10 m image; here the whole frame stays on it (checked down to the lowest valley of the patch, 4.4 km). shiftKm moves
// the camera and the target along the up axis of the view (no rotation): the subject sits below the caption. Same arc, same span;
// at most ~15 degrees/s.
export const EVEREST_ORBIT_PORTRAIT = Object.freeze({
  heightKm: 21.3, radiusKm: 4.6, fromAzimuth: 180, arcDeg: 110, spanSec: 9.6, targetHeightKm: 7, shiftKm: 1.2,
  fromTarget: Object.freeze([-1, -1]), toTarget: Object.freeze([-1, -0.4]),
});
export const PORTRAIT_LABELS = Object.freeze(['summit', 's4', 's3', 's2']);
export const PORTRAIT_LABEL_VMIN = 2.4;
export const isPortrait = ({ width, height }) => height > width;
export const orbitFor = (frame) => (isPortrait(frame) ? EVEREST_ORBIT_PORTRAIT : EVEREST_ORBIT);

const origin = projectLonLat(SUMMIT.lon, SUMMIT.lat, HIMALAYA_REGION_CENTER);
const basis = localBasis(SUMMIT.lon, SUMMIT.lat, HIMALAYA_REGION_CENTER);
export const placeKm = (e, n, y) => [origin.x + basis.east.x * e + basis.north.x * n, y, origin.z + basis.east.z * e + basis.north.z * n];

/** Camera and target (scene km) at `t` seconds of the beat; held at both ends. Constant angular speed around the summit. */
export function orbitView(t, o = EVEREST_ORBIT) {
  const u = Math.min(1, Math.max(0, t / o.spanSec));
  const az = (o.fromAzimuth + o.arcDeg * u) * RAD;
  const k = (u + u * u * (3 - 2 * u)) / 2;
  const at = (i) => o.fromTarget[i] + (o.toTarget[i] - o.fromTarget[i]) * k;
  const view = { camera: placeKm(o.radiusKm * Math.sin(az), o.radiusKm * Math.cos(az), o.heightKm), target: placeKm(at(0), at(1), o.targetHeightKm) };
  if (!o.shiftKm) return view;
  const { u: up } = viewAxes(view);
  return { camera: view.camera.map((x, i) => x + up[i] * o.shiftKm), target: view.target.map((x, i) => x + up[i] * o.shiftKm) };
}

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function viewAxes({ camera, target }) {
  const d = unit(sub(target, camera));
  const r = unit(cross(d, [0, 1, 0]));
  return { d, r, u: cross(r, d) };
}
/** Rotation (degrees) between two views. */
export function rotationDeg(a, b) {
  const x = viewAxes(a); const y = viewAxes(b);
  return Math.acos(Math.min(1, Math.max(-1, (dot(x.d, y.d) + dot(x.r, y.r) + dot(x.u, y.u) - 1) / 2))) / RAD;
}
/** Ground size of a pixel (m) at the target, facing the camera. */
export function metresPerPixel(view, heightPx, fovDeg = 42) {
  return (2 * Math.hypot(...sub(view.target, view.camera)) * Math.tan((fovDeg / 2) * RAD) * 1000) / heightPx;
}
export function projectPoint(view, p, { width, height, fovDeg = 42 }) {
  const a = viewAxes(view); const w = sub(p, view.camera); const z = dot(w, a.d);
  if (z <= 0.1) return null;
  const f = height / 2 / Math.tan((fovDeg / 2) * RAD);
  return { x: width / 2 + (dot(w, a.r) / z) * f, y: height / 2 - (dot(w, a.u) / z) * f };
}

// Sides of a label: where its box starts, from the point (px).
const GAP = 11;
export const SIDES = Object.freeze([
  (w, h) => [GAP, -h / 2], (w, h) => [-GAP - w, -h / 2], (w, h) => [-w / 2, -GAP - h], (w) => [-w / 2, GAP],
  (w, h) => [GAP * 0.7, -GAP * 0.7 - h], (w, h) => [-GAP * 0.7 - w, -GAP * 0.7 - h], () => [GAP * 0.7, GAP * 0.7], (w) => [-GAP * 0.7 - w, GAP * 0.7],
]);
export const LABEL_STEP_SEC = 0.1;
export const LABEL_MIN_SEC = 1.2;
const PAD = 5;
const overlaps = (a, b) => a.left < b.right + PAD && b.left < a.right + PAD && a.top < b.bottom + PAD && b.top < a.bottom + PAD;

/**
 * The caption block (left, below), the badge of simulated time and the attribution: no label there. 9:16 (LOT 72): the safe zones
 * of Reels/Stories - the app bar, the badge and the caption at the top (to 0.40 of the height), the bottom 24 % (the apps cover 22 %;
 * the attribution sits just above them) and the band of 10 % on the right.
 */
export function keepOut({ width, height }) {
  if (height > width) {
    return [
      { left: 0, right: width, top: 0, bottom: height * 0.4 },
      { left: 0, right: width, top: height * 0.76, bottom: height },
      { left: width * 0.9, right: width, top: 0, bottom: height },
    ];
  }
  return [
    { left: 0, right: width * 0.69, top: height * 0.793, bottom: height },
    { left: width * 0.705, right: width, top: 0, bottom: height * 0.07 },
    { left: width * 0.78, right: width, top: height * 0.94, bottom: height },
  ];
}

/**
 * The labels over the whole beat, decided once: for each (highest priority first) one side and the intervals in which it is
 * shown - in the frame, its point not behind the relief, off the caption and off every label placed before. `labels`:
 * [{ id, point, w, h }] in priority order; `occluded(point, camera)`. A generator: the caller may spread the work over frames.
 */
export function* layoutLabels({ labels, dots = [], frame, occluded, spanSec = EVEREST_ORBIT.spanSec, view = orbitView }) {
  const n = Math.round(spanSec / LABEL_STEP_SEC) + 1;
  const views = Array.from({ length: n }, (_, k) => view(k * LABEL_STEP_SEC));
  const taken = Array.from({ length: n }, () => [...keepOut(frame)]);
  const marks = views.map((v) => dots.map((p) => projectPoint(v, p, frame)));
  const out = [];
  for (const label of labels) {
    const at = [];
    for (let k = 0; k < n; k++) { at.push(occluded(label.point, views[k].camera) ? null : projectPoint(views[k], label.point, frame)); if (k % 12 === 11) yield label.id; }
    let best = null;
    for (let side = 0; side < SIDES.length; side++) {
      const [ox, oy] = SIDES[side](label.w, label.h);
      const rects = at.map((p, k) => {
        if (!p) return null;
        const r = { left: p.x + ox, right: p.x + ox + label.w, top: p.y + oy, bottom: p.y + oy + label.h };
        if (r.left < 12 || r.top < 12 || r.right > frame.width - 12 || r.bottom > frame.height - 12 || taken[k].some((q) => overlaps(r, q))) return null;
        return marks[k].some((m) => m && m.x > r.left - 4 && m.x < r.right + 4 && m.y > r.top - 4 && m.y < r.bottom + 4) ? null : r;
      });
      const runs = [];
      let start = null;
      for (let k = 0; k <= n; k++) {
        if (k < n && rects[k]) { if (start === null) start = k; continue; }
        if (start !== null && (k - 1 - start) * LABEL_STEP_SEC >= LABEL_MIN_SEC) runs.push([start, k - 1]);
        start = null;
      }
      const total = runs.reduce((s, [a, b]) => s + b - a, 0);
      if (!best || total > best.total) best = { side, runs, rects, total };
    }
    for (const [a, b] of best.runs) for (let k = a; k <= b; k++) taken[k].push(best.rects[k]);
    out.push({ id: label.id, side: best.side, intervals: best.runs.map(([a, b]) => [a * LABEL_STEP_SEC, b * LABEL_STEP_SEC]) });
    yield label.id;
  }
  return out;
}

/** 0..1 at `t`: faded inside its intervals (not at the first frame nor the last of the beat). */
export function labelOpacity(intervals, t, spanSec = EVEREST_ORBIT.spanSec, fade = 0.3) {
  for (const [a, b] of intervals) {
    const open = a === 0; const last = b >= spanSec - 0.05;
    if ((!open && t < a) || (!last && t > b)) continue;
    return Math.max(0, Math.min(1, open ? 1 : (t - a) / fade, last ? 1 : (b - t) / fade));
  }
  return 0;
}
