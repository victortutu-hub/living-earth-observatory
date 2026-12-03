// LOT 67: the camera of the Moon beats, on the score clock (T, seconds of the tour). Pure functions, km, scene axes.
//   0 - 5.10     Schickard whole, the camera rising and moving back towards WSW while the Earth enters above the horizon at
//                its real place; the focal length widens as a real lens does (the field of view), nothing is rescaled;
//   5.10 - 8.95  to the camera of the 'terminator' preset of Living Earth: the Earth's angular diameter grows exponentially
//                (LOT 68), the turn around it and of the frame spread over the whole flight; its last frame is that camera exactly
//                (position, target, up, field of view).
import { add, clamp01, conjugate, cross, DEG, dot, length, lerp, lookQuaternion, multiply, scale, slerp, unit } from './vec.js';
import { EARTH_RADIUS_KM, geoDirection, KM_PER_EARTH_UNIT, moonSite } from './moon-ephemeris.js';

export const MOON_TIMELINE = Object.freeze({ flightAt: 5.1, end: 8.95 });
// = DISC_VIEW (dev/tour/adapters/earth-tour-adapter.js), the Living Earth camera (src/earth/scene-runtime.js): checked by tests.
export const TERMINATOR_CAMERA = Object.freeze({ lat: 12, distanceUnits: 6.6, fov: 45 });
export const SHOT = Object.freeze({
  landscape: Object.freeze({ from: { distance: 450, elevation: 23, fov: 27, tilt: 2.6 }, to: { distance: 680, elevation: 12, fov: 38, earthAt: 0.8, right: 0.36 } }),
  portrait: Object.freeze({ from: { distance: 720, elevation: 17, fov: 40, tilt: 8 }, to: { distance: 900, elevation: 14, fov: 48, earthAt: 0.55, right: 0 } }),
});
const FLIGHT = Object.freeze({ rampSec: 0.3 });
const FLIGHT_SEC = MOON_TIMELINE.end - MOON_TIMELINE.flightAt;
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

/** 0 -> 1 at constant speed, with the speed ramped up and down over the first and last `ramp` (fraction). */
export function cruise(t, ramp) {
  const x = clamp01(t); const v = 1 / (1 - ramp);
  if (x < ramp) return (v * x * x) / (2 * ramp);
  if (x > 1 - ramp) return 1 - (v * (1 - x) * (1 - x)) / (2 * ramp);
  return v * (x - ramp / 2);
}
export const earthDiameter = (distanceKm) => 2 * Math.asin(EARTH_RADIUS_KM / distanceKm); // radians, seen from that distance

/** The flight, t in [0, 1]: log(angular diameter of the Earth) and the turn around it advance together, at a constant rate. */
export function flightPose(state, t, portrait = false) {
  const from = shotPose(state, 1, portrait); const target = terminatorPosition(state); const q = cruise(t, FLIGHT.rampSec / FLIGHT_SEC);
  const d0 = length(from.position); const d1 = length(target);
  const diameter = Math.exp(lerp(Math.log(earthDiameter(d0)), Math.log(earthDiameter(d1)), q));
  const distance = EARTH_RADIUS_KM / Math.sin(diameter / 2);
  // The direction from the Earth, on the arc from the Moon's side to the terminator view.
  const a = unit(from.position); const b = unit(target); const angle = Math.acos(Math.min(1, dot(a, b)));
  const k = Math.sin(angle);
  const direction = unit(add(scale(a, Math.sin((1 - q) * angle) / k), b, Math.sin(q * angle) / k));
  const position = q >= 1 ? target : scale(direction, distance);
  // The frame: from the Earth where the opening shot has it (place and roll) to the middle, north up.
  const look = (p) => lookQuaternion(scale(p, -1), [0, 1, 0]);
  const offset = multiply(conjugate(look(from.position)), from.quaternion);
  return { position, quaternion: multiply(look(position), slerp(offset, [0, 0, 0, 1], q)), fov: lerp(from.fov, TERMINATOR_CAMERA.fov, q), phase: 'flight', q, diameterDeg: diameter / DEG };
}

export function moonPose(state, T, portrait = false) {
  if (T <= MOON_TIMELINE.flightAt) return { ...shotPose(state, T / MOON_TIMELINE.flightAt, portrait), phase: 'schickard', q: 0 };
  return flightPose(state, clamp01((T - MOON_TIMELINE.flightAt) / FLIGHT_SEC), portrait);
}
