// LOT 100b (FLY-02): the path of the flight towards the Sun, as pure functions of time (tested; no DOM, no WebGL).
// Five moments, ~8 s: (1) the Earth, nearly full, north up, the Sun behind the camera and to one side; (2) a retreat until
// the Earth and the Moon are both in the frame; (3) a turn towards the real direction of the Sun, the exposure adapting;
// (4) a crossing on a logarithmic scale of distance; (5) the arrival in the Fit frame of the page (centre and radius of
// its disc), then the crossfade into the page's own drawing. Scene: J2000 equatorial (EQJ), unit = one Earth radius,
// positions at the scene time (Astronomy Engine); the camera path and the exposure are interpretive.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';

export const FLIGHT_TIMELINE = Object.freeze({ earthMs: 1200, retreatMs: 1800, turnMs: 1600, traverseMs: 2600, arrivalMs: 1000 });
export const FLIGHT_MOMENTS = Object.freeze(['earth', 'retreat', 'turn', 'traverse', 'arrival']);
export const FLIGHT_TOTAL_MS = Object.values(FLIGHT_TIMELINE).reduce((sum, ms) => sum + ms, 0);
/** The ENTERING text goes when the turn starts: it is never over the Sun. */
export const FLIGHT_TEXT_OUT_MS = FLIGHT_TIMELINE.earthMs + FLIGHT_TIMELINE.retreatMs;
export const FLIGHT_EARTH_PHASE_DEG = 20; // Sun-Earth-camera: (1 + cos 20) / 2 = 97 % of the visible disc in daylight
export const FLIGHT_SIDE_PHASE_DEG = 60; // the Earth and the Moon seen from the side of the Sun, gibbous
export const FLIGHT_EXPOSURE = Object.freeze({ earth: 1, sunInView: 0.25, nearSun: 0.06 });
const ARRIVAL_SETTLE = 0.45; // of the arrival: the disc is exactly on the page's one from here on, then the crossfade

const V = (v) => new THREE.Vector3(v.x, v.y, v.z);
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const smoother = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (6 * t - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
/** Any unit vector perpendicular to `v`. */
function perpendicular(v) {
  const a = Math.abs(v.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3().crossVectors(v, a).normalize();
}
/** The unit vector `t` of the way from unit `a` to unit `b` along their great circle (well defined when antiparallel). */
export function slerpUnit(a, b, t) {
  const dot = Math.min(1, Math.max(-1, a.dot(b)));
  const angle = Math.acos(dot);
  if (angle < 1e-9) return a.clone();
  const axis = new THREE.Vector3().crossVectors(a, b);
  if (axis.lengthSq() < 1e-16) axis.copy(perpendicular(a)); else axis.normalize();
  return a.clone().applyAxisAngle(axis, angle * t).normalize();
}

/** Half fields of view (rad) of a perspective camera: vertical `fovDeg`, `aspect` = width / height. */
export function halfFields(fovDeg, aspect) {
  const v = (fovDeg * Math.PI) / 360;
  return { v, h: Math.atan(Math.tan(v) * aspect), min: Math.min(v, Math.atan(Math.tan(v) * aspect)) };
}

/**
 * The fixed points of the path.
 * @param {{ sunDir: {x,y,z}, sunDistance: number, sunRadius: number, moon: {x,y,z}, moonRadius: number, north: {x,y,z} }} scene
 *   Earth radii; north: the Earth's axis (EQJ), also the camera's up all along (celestial north, as the page in sky mode).
 * @param {{ fovDeg: number, aspect: number }} view
 */
export function flightPlan(scene, { fovDeg, aspect }) {
  const s = V(scene.sunDir).normalize();
  const m = V(scene.moon);
  const mHat = m.clone().normalize();
  const north = V(scene.north).normalize();
  const half = halfFields(fovDeg, aspect);
  // (2) seen across the Earth-Moon line, from the side of the Sun
  let sPerp = s.clone().addScaledVector(mHat, -s.dot(mHat));
  sPerp = sPerp.lengthSq() < 1e-8 ? perpendicular(mHat) : sPerp.normalize();
  const n = new THREE.Vector3().crossVectors(mHat, sPerp).normalize();
  const side = (FLIGHT_SIDE_PHASE_DEG * Math.PI) / 180;
  const u1 = sPerp.clone().multiplyScalar(Math.cos(side)).addScaledVector(n, Math.sin(side)).normalize();
  const target1 = m.clone().multiplyScalar(0.5);
  // The Earth and the Moon (with their radii) either side of the middle, inside 80 % of the half fields: the line between
  // them seen on the screen of a camera looking along -u1 with the north up.
  const forward1 = u1.clone().negate();
  let right1 = new THREE.Vector3().crossVectors(forward1, north);
  right1 = right1.lengthSq() < 1e-8 ? perpendicular(forward1) : right1.normalize();
  const up1 = new THREE.Vector3().crossVectors(right1, forward1);
  const halfLine = m.length() / 2;
  const d1 = Math.max(
    (halfLine * Math.abs(mHat.dot(right1)) + 1) / Math.tan(0.8 * half.h),
    (halfLine * Math.abs(mHat.dot(up1)) + 1) / Math.tan(0.8 * half.v),
  );
  const p1 = target1.clone().addScaledVector(u1, d1);
  // (1) nearly full: the Sun behind the camera, turned towards the side the retreat will take
  let q = u1.clone().addScaledVector(s, -u1.dot(s));
  q = q.lengthSq() < 1e-8 ? n.clone() : q.normalize();
  const earthPhase = (FLIGHT_EARTH_PHASE_DEG * Math.PI) / 180;
  const u0 = s.clone().multiplyScalar(Math.cos(earthPhase)).addScaledVector(q, Math.sin(earthPhase)).normalize();
  const d0 = 1 / Math.sin(0.62 * half.min); // the Earth's radius at 62 % of the smaller half field
  // (3)-(5) towards the Sun
  const sun = s.clone().multiplyScalar(scene.sunDistance);
  const toSun = sun.clone().sub(p1);
  const dStart = toSun.length();
  return { s, north, half, fovDeg, aspect, u0, d0, u1, d1, target1, p1, sun, sunRadius: scene.sunRadius, fs: toSun.normalize(), dStart, moon: m, moonRadius: scene.moonRadius };
}

/**
 * Distance to the Sun's centre at which its projected radius is `radiusPx` on a viewport `heightPx` tall (vertical
 * field `fovDeg`): the sphere seen on the optical axis is an exact circle, a shift of the principal point keeps it so.
 */
export function arrivalDistance(sunRadius, radiusPx, heightPx, fovDeg) {
  const tanAlpha = (radiusPx * Math.tan((fovDeg * Math.PI) / 360)) / (heightPx / 2);
  return sunRadius / Math.sin(Math.atan(tanAlpha));
}

/** The arrival guessed before the page has told where its disc is: centred, radius 30 % of the smaller side. */
export const guessTarget = (width, height) => ({ cx: width / 2, cy: height / 2, r: 0.3 * Math.min(width, height), guessed: true });

/**
 * The camera at time `t` (ms from the start of the timeline, holds excluded).
 * @param {ReturnType<typeof flightPlan>} plan
 * @param {{ width: number, height: number, travel?: {cx, cy, r}, correction?: {to: {cx, cy, r}, k: number}|null }} frame
 *   travel: where the crossing goes, fixed when it starts (the page's disc if it is known then, else guessTarget());
 *   correction: from `travel` to the page's disc told later, k from 0 to 1 (eased by the caller's clock).
 * @returns {{ moment: string, position: THREE.Vector3, look: THREE.Vector3, up: THREE.Vector3, exposure: number,
 *   viewOffset: {x: number, y: number}, glow: number, settled: boolean }}
 */
export function flightPose(plan, t, { width, height, travel = guessTarget(width, height), correction = null }) {
  const T = FLIGHT_TIMELINE;
  const a = T.earthMs; const b = a + T.retreatMs; const c = b + T.turnMs; const d = c + T.traverseMs;
  const up = plan.north.clone();
  const still = { x: 0, y: 0 };
  if (t < a) { // (1)
    return { moment: 'earth', position: plan.u0.clone().multiplyScalar(plan.d0), look: new THREE.Vector3(), up, exposure: FLIGHT_EXPOSURE.earth, viewOffset: still, glow: 0, settled: false };
  }
  if (t < b) { // (2)
    const k = smoother((t - a) / T.retreatMs);
    const u = slerpUnit(plan.u0, plan.u1, k);
    const distance = Math.exp(lerp(Math.log(plan.d0), Math.log(plan.d1), k));
    // The aim: the Earth's angle off the centre grows in step with k up to the one of the end of the retreat, so the
    // Earth goes steadily to its side of the frame, never out of it, while the camera swings round.
    const half1 = plan.target1.length();
    const look = plan.target1.clone().multiplyScalar(half1 > 0 ? (distance * Math.tan(Math.atan(half1 / plan.d1) * k)) / half1 : 0);
    return { moment: 'retreat', position: look.clone().addScaledVector(u, distance), look, up, exposure: FLIGHT_EXPOSURE.earth, viewOffset: still, glow: 0, settled: false };
  }
  if (t < c) { // (3)
    const k = smoother((t - b) / T.turnMs);
    const forward = slerpUnit(plan.u1.clone().negate(), plan.fs, k);
    const exposure = Math.exp(lerp(Math.log(FLIGHT_EXPOSURE.earth), Math.log(FLIGHT_EXPOSURE.sunInView), smooth((t - b) / T.turnMs)));
    return { moment: 'turn', position: plan.p1.clone(), look: plan.p1.clone().add(forward), up, exposure, viewOffset: still, glow: k, settled: false };
  }
  // (4)+(5): one eased move of log(distance) from the end of the turn to the disc of `travel`, the principal point moving
  // onto its centre over the second half; settled at `settleAt`, then only a correction (if any) and the crossfade.
  const settleAt = d + ARRIVAL_SETTLE * T.arrivalMs;
  const tt = Math.min(t, settleAt);
  const fly = smoother((tt - c) / (settleAt - c));
  const shiftFrom = c + 0.5 * T.traverseMs;
  const shift = smoother((tt - shiftFrom) / (settleAt - shiftFrom));
  let logDistance = lerp(Math.log(plan.dStart), Math.log(arrivalDistance(plan.sunRadius, travel.r, height, plan.fovDeg)), fly);
  let ox = (width / 2 - travel.cx) * shift; let oy = (height / 2 - travel.cy) * shift;
  if (correction && t >= settleAt) {
    const k = Math.min(1, Math.max(0, correction.k));
    logDistance = lerp(logDistance, Math.log(arrivalDistance(plan.sunRadius, correction.to.r, height, plan.fovDeg)), k);
    ox = lerp(ox, width / 2 - correction.to.cx, k); oy = lerp(oy, height / 2 - correction.to.cy, k);
  }
  return {
    moment: t < d ? 'traverse' : 'arrival', position: plan.sun.clone().addScaledVector(plan.fs, -Math.exp(logDistance)), look: plan.sun.clone(), up,
    exposure: Math.exp(lerp(Math.log(FLIGHT_EXPOSURE.sunInView), Math.log(FLIGHT_EXPOSURE.nearSun), fly)), viewOffset: { x: ox, y: oy }, glow: 1,
    settled: t >= settleAt,
  };
}

/** When the disc is in place (ms): the crossfade into the page's drawing runs from here to FLIGHT_TOTAL_MS. */
export const FLIGHT_SETTLE_MS = FLIGHT_TOTAL_MS - (1 - ARRIVAL_SETTLE) * FLIGHT_TIMELINE.arrivalMs;

/** Where moment `name` starts (ms). */
export function momentStart(name) {
  const T = FLIGHT_TIMELINE;
  return { earth: 0, retreat: T.earthMs, turn: T.earthMs + T.retreatMs, traverse: T.earthMs + T.retreatMs + T.turnMs, arrival: FLIGHT_TOTAL_MS - T.arrivalMs }[name];
}
