// LOT 67: the camera of the Moon beats, on the score clock (T, seconds of the tour). Pure functions, km, scene axes.
//   0 - 5.10     Schickard whole, the camera rising and moving back towards WSW while the Earth enters above the horizon at
//                its real place; the focal length widens as a real lens does (the field of view), nothing is rescaled;
//   5.10 - 8.95  to the camera of the 'terminator' preset of Living Earth: ln(distance to the Moon / to the Earth) is linear
//                in time (LOT 69), the turn of the frame uniform; its last frame is that camera exactly
//                (position, target, up, field of view).
import { add, clamp01, conjugate, cross, DEG, dot, length, lerp, lookQuaternion, multiply, scale, slerp, unit } from './vec.js';
import { EARTH_RADIUS_KM, geoDirection, KM_PER_EARTH_UNIT, MOON_RADIUS_KM, moonSite } from './moon-ephemeris.js';

export const MOON_TIMELINE = Object.freeze({ flightAt: 5.1, end: 8.95 });
// = DISC_VIEW (dev/tour/adapters/earth-tour-adapter.js), the Living Earth camera (src/earth/scene-runtime.js): checked by tests.
export const TERMINATOR_CAMERA = Object.freeze({ lat: 12, distanceUnits: 6.6, fov: 45 });
export const SHOT = Object.freeze({
  landscape: Object.freeze({ from: { distance: 450, elevation: 23, fov: 27, tilt: 2.6 }, to: { distance: 680, elevation: 12, fov: 38, earthAt: 0.8, right: 0.36 } }),
  // LOT 72: Schickard whole in the subject zone of the portrait (0.40-0.76 of the height, under the caption) and the Earth just above it
  // at 4.5 s: a lower camera and a wider lens than in landscape.
  portrait: Object.freeze({ from: { distance: 500, elevation: 24, fov: 60, tilt: 0 }, to: { distance: 600, elevation: 7, fov: 70, earthAt: 0.1, right: 0 } }),
});

// PORTRAIT_EXIT (LOT 72): in the narrow frame the uniform turn alone takes the Moon out sideways, after 24 frames. The portrait adds a
// roll about the line of sight (`roll` radians, in over `turnSec`, given back after `holdSec`), lets the limb go a little later
// (`limbPower`) and widens the lens by up to `widen` degrees meanwhile: the Moon rises along the left edge and leaves at the top, as in
// landscape. Nothing else of the flight changes.
export const PORTRAIT_EXIT = Object.freeze({ roll: 0.5, turnSec: 2, holdSec: 2.3, limbPower: 2.5, widen: 40 });
export const FLIGHT = Object.freeze({ rampInSec: 1, rampOutSec: 0.3, limbPower: 1.96, azimuthPower: 1.65, placePower: 3.2, rotInSec: 0.4 });
const FLIGHT_SEC = MOON_TIMELINE.end - MOON_TIMELINE.flightAt;
const SHOT_SEC = MOON_TIMELINE.flightAt + 0.5; // the opening move ends 0.5 s into the flight: no stop at the cut
const smooth = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };
/** Starts and ends at rest; `w` of it uniform in between. */
const ease = (t, w) => lerp(t * t * (3 - 2 * t), t, w * Math.sin(Math.PI * t) ** 2);

const normLon = (lon) => ((lon + 540) % 360) - 180;
export const dawnLon = (state) => normLon(state.subsolar.lon - 90);
export const terminatorPosition = (state) => scale(geoDirection(dawnLon(state), TERMINATOR_CAMERA.lat), TERMINATOR_CAMERA.distanceUnits * KM_PER_EARTH_UNIT);

/** The opening shot, s in [0, 1]. */
export function shotPose(state, s, portrait = false) {
  const site = moonSite(state); const cfg = portrait ? SHOT.portrait : SHOT.landscape; const k = ease(clamp01(s), 0.55);
  const back = scale(unit(add(scale(site.east, Math.sin(site.earth.az * DEG)), site.north, Math.cos(site.earth.az * DEG))), -1);
  const d = lerp(cfg.from.distance, cfg.to.distance, k); const el = lerp(cfg.from.elevation, cfg.to.elevation, k) * DEG;
  const posBody = add(site.at, add(scale(back, Math.cos(el)), site.up, Math.tan(el) * Math.cos(el)), d);
  const fov = lerp(cfg.from.fov, cfg.to.fov, k); const half = (fov / 2) * DEG;
  // Tilt: from the crater a little below the middle to the Earth at a fixed height of the frame, in the plane of both.
  const toCrater = unit(add(site.at, posBody, -1));
  const earthDir = unit(add(state.toBody(scale(state.moonKm, -1)), posBody, -1));
  const sideways = unit(cross(toCrater, earthDir)); const rise = cross(sideways, toCrater);
  const separation = Math.acos(dot(toCrater, earthDir));
  const tiltEnd = separation - Math.atan(cfg.to.earthAt * Math.tan(half));
  const tilt = lerp(cfg.from.tilt * DEG, tiltEnd, k ** 1.4); // later than the move back: the whole crater stays in the frame
  // Landscape: the crater and the Earth move to the right of the frame, clear of the caption (a turn of the camera, nothing else).
  const turn = Math.atan(cfg.to.right * smooth(k * 1.8) * Math.tan(half) * (16 / 9));
  const ahead = add(scale(toCrater, Math.cos(tilt)), rise, Math.sin(tilt));
  const forward = add(scale(ahead, Math.cos(turn)), sideways, -Math.sin(turn));
  const upCam = unit(posBody);
  return { position: add(state.moonKm, state.fromBody(posBody)), quaternion: lookQuaternion(state.fromBody(forward), state.fromBody(upCam)), fov };
}

/** 0 -> 1 at constant speed, the speed ramped up over the first `rampIn` and down over the last `rampOut` (fractions). */
export function cruise(t, rampIn, rampOut = rampIn) {
  const x = clamp01(t); const v = 1 / (1 - (rampIn + rampOut) / 2);
  if (x < rampIn) return (v * x * x) / (2 * rampIn);
  if (x > 1 - rampOut) return 1 - (v * (1 - x) * (1 - x)) / (2 * rampOut);
  return v * (x - rampIn / 2);
}
export const earthDiameter = (distanceKm) => 2 * Math.asin(EARTH_RADIUS_KM / distanceKm); // radians, seen from that distance
/** Slow start, rest at the end. */
const late = (x, p) => 1 - (1 - x ** p) ** 2;

// The flight in bipolar coordinates about the centres of the Moon and the Earth (LOT 69): u = ln(distance to the Moon / distance to
// the Earth); sigma = the angle between the two centres seen from the camera; azimuth = the turn of the plane of the three
// points about the line of the centres.
export function toBipolar(state, position) {
  const toMoon = add(state.moonKm, position, -1); const dM = length(toMoon); const dE = length(position);
  const axis = scale(unit(state.moonKm), -1); // Moon -> Earth
  const aside = add(position, axis, -dot(position, axis));
  const [p, q] = planeAxes(axis);
  return { u: Math.log(dM / dE), sigma: Math.acos(Math.max(-1, Math.min(1, dot(toMoon, position) / (-dM * dE)))), azimuth: Math.atan2(dot(aside, q), dot(aside, p)), dM };
}
function planeAxes(axis) { const p = unit(cross(axis, [0, 1, 0])); return [p, cross(axis, p)]; }
export function fromBipolar(state, { u, sigma, azimuth }) {
  const span = length(state.moonKm); const c = span / 2; const axis = scale(unit(state.moonKm), -1); const [p, q] = planeAxes(axis);
  const w = Math.cosh(u) - Math.cos(sigma);
  const along = (c * Math.sinh(u)) / w - c; // from the Earth's centre, along Moon -> Earth
  const off = (c * Math.sin(sigma)) / w;
  return add(scale(axis, along), add(scale(p, Math.cos(azimuth)), q, Math.sin(azimuth)), off);
}
const moonRadiusSeen = (dM) => Math.asin(Math.min(1, MOON_RADIUS_KM / dM));
/** The rotation o as roll about the line of sight to the Earth, then the place of the Earth in the frame. */
function rollAndPlace(o) {
  const n = Math.hypot(o[2], o[3]); const roll = [0, 0, o[2] / n, o[3] / n];
  return { roll: wrap(2 * Math.atan2(roll[2], roll[3])), place: multiply(conjugate(roll), o) };
}
const aroundZ = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const look = (p) => lookQuaternion(scale(p, -1), [0, 1, 0]);

/** Where the camera is at t in [0, 1] of the flight, and the opening move it left (which runs out meanwhile). */
function flightPlace(state, t, portrait) {
  const from = shotPose(state, (MOON_TIMELINE.flightAt + t * FLIGHT_SEC) / SHOT_SEC, portrait);
  const target = terminatorPosition(state);
  const q = cruise(t, FLIGHT.rampInSec / FLIGHT_SEC, FLIGHT.rampOutSec / FLIGHT_SEC);
  const a = toBipolar(state, from.position); const b = toBipolar(state, target);
  const u = lerp(a.u, b.u, q);
  // sigma = the angle from the Earth to the Moon's limb + the Moon's apparent radius: the limb moves away slowly, then out of the frame.
  const limb = lerp(a.sigma - moonRadiusSeen(a.dM), b.sigma - moonRadiusSeen(b.dM), late(t, portrait ? PORTRAIT_EXIT.limbPower : FLIGHT.limbPower));
  const azimuth = a.azimuth + wrap(b.azimuth - a.azimuth) * late(t, FLIGHT.azimuthPower);
  let sigma = limb + moonRadiusSeen(a.dM * Math.exp(u - a.u));
  for (let i = 0; i < 6; i++) sigma = limb + moonRadiusSeen(length(add(fromBipolar(state, { u, sigma, azimuth }), state.moonKm, -1)));
  return { from, q, position: t >= 1 ? target : fromBipolar(state, { u, sigma, azimuth }) };
}

// The roll that makes the whole turn of the frame uniform: where the sight line itself swings (past u = 0) the roll gives way.
const ROLL_STEPS = 154; const rollTables = new WeakMap();
function rollTable(state, portrait) {
  const perState = rollTables.get(state) ?? {}; rollTables.set(state, perState);
  if (perState[portrait]) return perState[portrait];
  const looks = Array.from({ length: ROLL_STEPS + 1 }, (_, i) => look(flightPlace(state, i / ROLL_STEPS, portrait).position));
  const from = flightPlace(state, 0, portrait).from;
  const start = rollAndPlace(multiply(conjugate(looks[0]), from.quaternion));
  const sign = -Math.sign(start.roll);
  const share = looks.map((_, i) => cruise(i / ROLL_STEPS, FLIGHT.rotInSec / FLIGHT_SEC, FLIGHT.rampOutSec / FLIGHT_SEC));
  const run = (total) => { // total: the whole turn (radians)
    const rolls = [start.roll];
    for (let i = 1; i <= ROLL_STEPS; i++) {
      const step = total * (share[i] - share[i - 1]);
      const d = multiply(conjugate(looks[i - 1]), looks[i]); const n = Math.hypot(d[2], d[3]);
      const swing = Math.acos(Math.min(1, Math.cos(step / 2) / n)); // half the roll left once the sight line has swung
      rolls.push(rolls[i - 1] + sign * 2 * swing - 2 * Math.atan2(d[2], d[3]));
    }
    return rolls;
  };
  let lo = 0; let hi = 6 * Math.PI;
  for (let i = 0; i < 48; i++) { const mid = (lo + hi) / 2; if (sign * run(mid)[ROLL_STEPS] < 0) lo = mid; else hi = mid; }
  const rolls = run(hi); const left = rolls[ROLL_STEPS];
  return (perState[portrait] = rolls.map((x, i) => x - left * (i / ROLL_STEPS)));
}
function rollAt(table, t) { // Catmull-Rom
  const x = clamp01(t) * ROLL_STEPS; const i = Math.min(ROLL_STEPS - 1, Math.floor(x)); const f = x - i;
  const at = (k) => table[Math.max(0, Math.min(ROLL_STEPS, k))]; const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

/** The flight, t in [0, 1] (T = flightAt .. end). */
export function flightPose(state, t, portrait = false) {
  const { from, q, position } = flightPlace(state, t, portrait);
  const { place } = rollAndPlace(multiply(conjugate(look(from.position)), from.quaternion));
  const placed = slerp(place, [0, 0, 0, 1], late(t, FLIGHT.placePower)); let roll = rollAt(rollTable(state, portrait), t);
  if (portrait) roll += portraitExit(t);
  const offset = t >= 1 ? [0, 0, 0, 1] : multiply(aroundZ(roll), placed);
  const sec = t * FLIGHT_SEC; const widen = portrait ? PORTRAIT_EXIT.widen * smooth(sec / (PORTRAIT_EXIT.turnSec * 0.6)) * (1 - smooth((sec - PORTRAIT_EXIT.holdSec) / 1.2)) : 0;
  return { position, quaternion: multiply(look(position), offset), fov: lerp(from.fov, TERMINATOR_CAMERA.fov, q) + widen, phase: 'flight', q };
}

function portraitExit(t) {
  const sec = t * FLIGHT_SEC; const { roll, turnSec, holdSec } = PORTRAIT_EXIT;
  return roll * smooth(sec / turnSec) * (1 - smooth((sec - holdSec) / (FLIGHT_SEC - FLIGHT.rampOutSec - holdSec)));
}

export function moonPose(state, T, portrait = false) {
  if (T <= MOON_TIMELINE.flightAt) return { ...shotPose(state, T / SHOT_SEC, portrait), phase: 'schickard', q: 0 };
  return flightPose(state, clamp01((T - MOON_TIMELINE.flightAt) / FLIGHT_SEC), portrait);
}
