// LOT 100b (FLY-02): the path of the flight towards the Sun, as pure functions of time (tested; no DOM, no WebGL).
// LOT 101 (FLY-03): the rhythm. The moments overlap: the turn starts while the camera is still retreating, the approach
// starts while it is still turning, so the frames with nothing but stars stay short, and the time won goes to the
// approach (an ease-out of log distance: the Sun grows early, it does not sit as a point). The last second is only the
// approach onto the page's Fit frame; the page's drawing then comes in over FLIGHT_TIMELINE.fadeMs.
//   earth    [0, 1000)        the Earth, nearly full, north up, the Sun behind the camera and to one side
//   retreat  [1000, 2400)     back until the Earth and the Moon are both in the frame
//   turn     [2300, 3400)     towards the real direction of the Sun, the exposure adapting
//   approach [2700, 8000]     log distance from the end of the retreat to the page's disc (labelled 'traverse' from the
//                             end of the turn, 'arrival' for its last second)
// Scene: J2000 equatorial (EQJ), unit = one Earth radius, positions at the scene time (Astronomy Engine); the camera path
// and the exposure are interpretive.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';

export const FLIGHT_TIMELINE = Object.freeze({
  earthMs: 1000, // the Earth frame alone; the retreat starts here
  retreatEnd: 2400,
  turnStart: 2300,
  turnEnd: 3400,
  approachStart: 2700,
  arrivalMs: 1000, // the last second of the approach: only the approach
  settleMs: 8000, // the disc is on the page's one
  fadeMs: 300, // then the page's drawing (grid, labels) comes in over the same pixels
});
export const FLIGHT_MOMENTS = Object.freeze(['earth', 'retreat', 'turn', 'traverse', 'arrival']);
export const FLIGHT_SETTLE_MS = FLIGHT_TIMELINE.settleMs;
export const FLIGHT_TOTAL_MS = FLIGHT_TIMELINE.settleMs + FLIGHT_TIMELINE.fadeMs;
/** The ENTERING text goes when the turn starts: it is never over the Sun. */
export const FLIGHT_TEXT_OUT_MS = FLIGHT_TIMELINE.turnStart;
export const FLIGHT_EARTH_PHASE_DEG = 20; // Sun-Earth-camera: (1 + cos 20) / 2 = 97 % of the visible disc in daylight
export const FLIGHT_SIDE_PHASE_DEG = 85; // the Earth and the Moon seen from the side, about half lit: a turn of ~95 deg to the Sun
export const FLIGHT_EXPOSURE = Object.freeze({ earth: 1, sunInView: 0.25, nearSun: 0.06 });
export const APPROACH_EASE_POWER = 2.5; // share of the log distance = 1 - (1 - u)^2.5: fast at first, at rest on the Fit frame

const V = (v) => new THREE.Vector3(v.x, v.y, v.z);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const smoother = (x) => { const t = clamp01(x); return t * t * t * (t * (6 * t - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
/** The share of the log distance covered at time t of the approach. */
export function approachShare(t) {
  const u = clamp01((t - FLIGHT_TIMELINE.approachStart) / (FLIGHT_SETTLE_MS - FLIGHT_TIMELINE.approachStart));
  return 1 - (1 - u) ** APPROACH_EASE_POWER;
}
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

/** The projected radius (px) of the Sun at `distance`: the inverse of arrivalDistance. */
export function projectedRadius(sunRadius, distance, heightPx, fovDeg) {
  return (Math.tan(Math.asin(Math.min(1, sunRadius / distance))) * (heightPx / 2)) / Math.tan((fovDeg * Math.PI) / 360);
}

/** The arrival guessed before the page has told where its disc is: centred, radius 30 % of the smaller side. */
export const guessTarget = (width, height) => ({ cx: width / 2, cy: height / 2, r: 0.3 * Math.min(width, height), guessed: true });

/** Where moment `name` starts (ms): the boundaries of the labels; the motions overlap (see the table above). */
export function momentStart(name) {
  const T = FLIGHT_TIMELINE;
  return { earth: 0, retreat: T.earthMs, turn: T.turnStart, traverse: T.turnEnd, arrival: T.settleMs - T.arrivalMs }[name];
}

/** The retreat at time t (held at its end after retreatEnd): position and aim. */
function retreatAt(plan, t) {
  const T = FLIGHT_TIMELINE;
  const k = smoother((t - T.earthMs) / (T.retreatEnd - T.earthMs));
  const u = slerpUnit(plan.u0, plan.u1, k);
  const distance = Math.exp(lerp(Math.log(plan.d0), Math.log(plan.d1), k));
  // The aim: the Earth's angle off the centre grows in step with k up to the one of the end of the retreat, so the
  // Earth goes steadily to its side of the frame, never out of it, while the camera swings round.
  const half1 = plan.target1.length();
  const look = plan.target1.clone().multiplyScalar(half1 > 0 ? (distance * Math.tan(Math.atan(half1 / plan.d1) * k)) / half1 : 0);
  const position = look.clone().addScaledVector(u, distance);
  return { position, aim: look.clone().sub(position).normalize() };
}

/**
 * The camera at time `t` (ms from the start of the timeline, holds excluded).
 * @param {ReturnType<typeof flightPlan>} plan
 * @param {{ width: number, height: number, travel?: {cx, cy, r}, correction?: {to: {cx, cy, r}, k: number}|null }} frame
 *   travel: where the approach goes, fixed when it starts (the page's disc if it is known then, else guessTarget());
 *   correction: from `travel` to the page's disc told later, k from 0 to 1 (eased by the caller's clock).
 * @returns {{ moment: string, position: THREE.Vector3, look: THREE.Vector3, up: THREE.Vector3, exposure: number,
 *   viewOffset: {x: number, y: number}, settled: boolean, sunDistance: number }}
 */
export function flightPose(plan, t, { width, height, travel = guessTarget(width, height), correction = null }) {
  const T = FLIGHT_TIMELINE;
  const up = plan.north.clone();
  const moment = t < T.earthMs ? 'earth' : t < T.turnStart ? 'retreat' : t < T.turnEnd ? 'turn' : t < momentStart('arrival') ? 'traverse' : 'arrival';
  // The approach: log distance along the line from the end of the retreat to the Sun, the principal point moving onto
  // the disc's centre over its second half; after settleMs only a correction (if any).
  const tt = Math.min(t, T.settleMs);
  const f = approachShare(tt);
  let logDistance = lerp(Math.log(plan.dStart), Math.log(arrivalDistance(plan.sunRadius, travel.r, height, plan.fovDeg)), f);
  const shiftFrom = T.approachStart + 0.5 * (T.settleMs - T.approachStart);
  const shift = smoother((tt - shiftFrom) / (T.settleMs - shiftFrom));
  let ox = (width / 2 - travel.cx) * shift; let oy = (height / 2 - travel.cy) * shift;
  if (correction && t >= T.settleMs) {
    const k = clamp01(correction.k);
    logDistance = lerp(logDistance, Math.log(arrivalDistance(plan.sunRadius, correction.to.r, height, plan.fovDeg)), k);
    ox = lerp(ox, width / 2 - correction.to.cx, k); oy = lerp(oy, height / 2 - correction.to.cy, k);
  }
  let position; let aim;
  if (t < T.earthMs) { position = plan.u0.clone().multiplyScalar(plan.d0); aim = position.clone().negate().normalize(); }
  else if (t < T.approachStart) ({ position, aim } = retreatAt(plan, t)); // at p1, aiming along -u1, after retreatEnd
  else { position = plan.sun.clone().addScaledVector(plan.fs, -Math.exp(logDistance)); aim = plan.u1.clone().negate(); }
  // The aim turns (from turnStart, while the camera may still move) towards the Sun as seen from where the camera is.
  const sunDistance = plan.sun.distanceTo(position);
  const toSun = plan.sun.clone().sub(position).divideScalar(sunDistance);
  const forward = t < T.turnStart ? aim : slerpUnit(aim, toSun, smoother((t - T.turnStart) / (T.turnEnd - T.turnStart)));
  const exposure = FLIGHT_EXPOSURE.earth * Math.exp(
    smooth((t - T.turnStart) / (T.turnEnd - T.turnStart)) * Math.log(FLIGHT_EXPOSURE.sunInView / FLIGHT_EXPOSURE.earth)
    + f * Math.log(FLIGHT_EXPOSURE.nearSun / FLIGHT_EXPOSURE.sunInView));
  return {
    moment, position, look: position.clone().addScaledVector(forward, sunDistance), up, exposure,
    viewOffset: { x: ox, y: oy }, settled: t >= T.settleMs, sunDistance,
  };
}

// ---- LOT 102 (FLY-04): what the flight says about itself. A discreet provenance line in a corner (changing with the
// moment), the real distance left to the Sun and the light time to the Earth during the approach (computed from the
// ephemeris, in step with the camera on the path), the Earth-Sun distance at arrival, and the planets near the
// direction of travel. Pure: the DOM is in sun-flight.js.

export const LIGHT_KM_S = 299_792.458; // IAU: the speed of light
export const HUD_PLANET_MAX_DEG = 5; // a planet is marked only within this angle of the direction of travel
export const HUD_PLANET_CLEAR_RADII = 1.15; // ... and never on or at the limb of the Sun's disc

/** The provenance line shown at time t: the Earth until the turn, the path, then the Sun once its image carries the disc. */
export function hudStage(t, imageShare = 0) {
  if (t < FLIGHT_TIMELINE.turnStart) return 'earth';
  return imageShare >= 0.5 ? 'sun' : 'path';
}

/**
 * The text of the provenance line.
 * @param {'earth'|'path'|'sun'} stage
 * @param {{ channel?: string|null, observedAt?: string|null }} [sun] channel: 'SDO AIA 171 Å'; observedAt: ISO time
 */
export function hudProvenanceText(stage, { channel = null, observedAt = null } = {}) {
  if (stage === 'earth') return 'Earth · observed · NASA Blue Marble (not VIIRS) · lighting computed (Astronomy Engine, scene time)';
  if (stage === 'path') return 'Path & distance · stylisation · distance compressed (log scale)';
  const when = observedAt && Number.isFinite(Date.parse(observedAt)) ? ` · ${new Date(observedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '';
  return `Sun · observed · ${channel || 'SDO (channel not told by the page)'}${when}`;
}

/** '8 min 10.6 s', '42.3 s'. */
export function formatLightTime(seconds) {
  const s = Math.max(0, seconds);
  if (s < 59.95) return `${s.toFixed(1)} s`;
  let min = Math.floor(s / 60);
  let rest = Math.round((s - min * 60) * 10) / 10;
  if (rest >= 60) { min += 1; rest -= 60; }
  return `${min} min ${rest.toFixed(1)} s`;
}

/** '147.10 million km · 0.98329 au', '2.784 million km · 0.01861 au', '812 400 km · 0.00543 au'. */
export function formatDistance(km, auKm) {
  const au = `${(km / auKm).toFixed(5)} au`;
  if (km >= 1e8) return `${(km / 1e6).toFixed(2)} million km · ${au}`;
  if (km >= 1e6) return `${(km / 1e6).toFixed(3)} million km · ${au}`;
  return `${String(Math.round(km / 100) * 100).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} km · ${au}`;
}

/**
 * The counter lines (computed). During the approach: the distance left to the Sun's centre and the light time from the
 * camera to the Earth's centre; from the arrival moment: the Earth-Sun distance at the scene time and its light time.
 * @param {number} t ms of the path
 * @param {{ cameraSunKm: number, cameraEarthKm: number, earthSunKm: number, auKm: number }} d
 * @returns {{ counter: string|null, arrival: string|null }}
 */
export function hudCounterText(t, { cameraSunKm, cameraEarthKm, earthSunKm, auKm }) {
  if (t < FLIGHT_TIMELINE.approachStart) return { counter: null, arrival: null };
  const counter = `To the Sun's centre ${formatDistance(cameraSunKm, auKm)} · light from here to the Earth ${formatLightTime(cameraEarthKm / LIGHT_KM_S)} · computed`;
  const arrival = t >= momentStart('arrival')
    ? `Earth–Sun at the scene time ${formatDistance(earthSunKm, auKm)} · light time ${formatLightTime(earthSunKm / LIGHT_KM_S)} · computed (Astronomy Engine)`
    : null;
  return { counter, arrival };
}

/**
 * The planets near the direction of travel (the approach's straight line, plan.fs) as seen from `position`.
 * @param {ReturnType<typeof flightPlan>} plan
 * @param {{x,y,z}} position the camera (Earth radii, EQJ)
 * @param {{ name: string, position: {x,y,z} }[]} planets geocentric positions at the scene time (Earth radii, EQJ)
 * @returns {{ name: string, angleDeg: number, distance: number, hiddenBySun: boolean }[]} within maxDeg, nearest first
 */
export function planetsAhead(plan, position, planets, maxDeg = HUD_PLANET_MAX_DEG) {
  const cam = V(position);
  const toSun = plan.sun.clone().sub(cam);
  const dSun = toSun.length();
  const sunAngle = Math.asin(Math.min(1, plan.sunRadius / dSun));
  const out = [];
  for (const planet of planets) {
    const rel = V(planet.position).sub(cam);
    const distance = rel.length();
    const angleDeg = (Math.acos(Math.min(1, Math.max(-1, rel.dot(plan.fs) / distance))) * 180) / Math.PI;
    if (angleDeg >= maxDeg) continue;
    const offSun = Math.acos(Math.min(1, Math.max(-1, rel.dot(toSun) / (distance * dSun))));
    out.push({ name: planet.name, angleDeg, distance, hiddenBySun: distance > dSun && offSun < sunAngle });
  }
  return out.sort((a, b) => a.angleDeg - b.angleDeg);
}

/**
 * The corner of the provenance box: `prefer` (the corner it is in) while it stays clear, else the first of bottom-left,
 * top-left, bottom-right, top-right where the box (w x h) stays clear of the Sun's disc (with `pad`) and of `obstacles`.
 * The flight's own frames have no page header or footer (they come with the page, as the HUD goes): the caller passes
 * the arriving disc only, so the box does not jump from corner to corner.
 * @param {{ w: number, h: number }} box
 * @param {{ width: number, height: number }} viewport
 * @param {{ cx: number, cy: number, r: number }} disc
 * @param {{ obstacles?: {left: number, top: number, right: number, bottom: number}[], margin?: number, pad?: number, prefer?: string|null }} [options]
 * @returns {{ corner: string, x: number, y: number, clearOfDisc: boolean, clearOfOthers: boolean }}
 */
export function hudCorner(box, viewport, disc, { obstacles = [], margin = 12, pad = 8, prefer = null } = {}) {
  const corners = [['bottom-left', 0, 1], ['top-left', 0, 0], ['bottom-right', 1, 1], ['top-right', 1, 0]];
  const place = ([corner, right, bottom]) => {
    const x = right ? viewport.width - margin - box.w : margin;
    const y = bottom ? viewport.height - margin - box.h : margin;
    const rect = { left: x, top: y, right: x + box.w, bottom: y + box.h };
    return { corner, x, y, clearOfDisc: !rectMeetsCircle(rect, disc, pad), clearOfOthers: !obstacles.some((o) => rectsMeet(rect, o)) };
  };
  const all = corners.map(place);
  const clear = (c) => c.clearOfDisc && c.clearOfOthers;
  const kept = all.find((c) => c.corner === prefer);
  return (kept && clear(kept) ? kept : null) || all.find(clear) || all.find((c) => c.clearOfDisc) || all[0];
}

/**
 * Where a planet's label goes, relative to its dot at `at`: the side away from the Sun first, then the other side,
 * below, above; the first fully on the screen and clear of the disc (with `pad`). None: the away side, kept on screen.
 * @param {{x: number, y: number}} at the dot (px)
 * @param {{w: number, h: number}} label
 * @param {{width: number, height: number}} viewport
 * @param {{cx: number, cy: number, r: number}} disc NaN cx: no disc in front of the camera
 * @param {{left: number, top: number, right: number, bottom: number}[]} [avoid] other boxes (the provenance box)
 * @returns {{ side: string, left: number, top: number, clear: boolean }} left/top: offsets from the dot
 */
export function planetLabelPlacement(at, label, viewport, disc, avoid = [], gap = 7, pad = 4) {
  const hasDisc = Number.isFinite(disc.cx);
  const away = hasDisc && disc.cx > at.x ? 'left' : 'right';
  const order = [away, away === 'left' ? 'right' : 'left', 'below', 'above'];
  // below / above: centred on the dot, slid along to stay on the screen; a wider gap (they pass near the disc's row)
  const centred = Math.min(Math.max(-label.w / 2, -at.x), viewport.width - at.x - label.w);
  const offset = (side) => ({
    left: { left: -gap - label.w, top: -label.h / 2 }, right: { left: gap, top: -label.h / 2 },
    below: { left: centred, top: gap + 3 }, above: { left: centred, top: -gap - 3 - label.h },
  })[side];
  const test = (side) => {
    const o = offset(side);
    const rect = { left: at.x + o.left, top: at.y + o.top, right: at.x + o.left + label.w, bottom: at.y + o.top + label.h };
    const onScreen = rect.left >= 0 && rect.top >= 0 && rect.right <= viewport.width && rect.bottom <= viewport.height;
    return { side, ...o, clear: onScreen && !(hasDisc && rectMeetsCircle(rect, disc, pad)) && !avoid.some((box) => rectsMeet(rect, box)) };
  };
  const found = order.map(test).find((c) => c.clear);
  if (found) return found;
  const o = offset(away); // last resort: the away side, slid back onto the screen
  const left = Math.min(Math.max(o.left, -at.x), viewport.width - at.x - label.w);
  const top = Math.min(Math.max(o.top, -at.y), viewport.height - at.y - label.h);
  return { side: away, left, top, clear: false };
}

/** Does the rectangle come within `pad` of the circle? */
export function rectMeetsCircle(rect, { cx, cy, r }, pad = 0) {
  const nx = Math.min(Math.max(cx, rect.left), rect.right);
  const ny = Math.min(Math.max(cy, rect.top), rect.bottom);
  return Math.hypot(cx - nx, cy - ny) < r + pad;
}

const rectsMeet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** WCAG 2 contrast ratio of two sRGB colours ([r, g, b], 0-255). */
export function contrastRatio(a, b) {
  const L = ([r, g, bl]) => {
    const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [hi, lo] = [L(a), L(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
