// LOT 67: the Sun, the Earth and the Moon at one instant, in km, in the Living Earth scene axes (src/earth/geo.js:
// x towards 0 E, y north, z towards 90 W), Earth-centred. Positions, phases, libration (the Moon's orientation with its real
// position) and the Earth's rotation come from Astronomy Engine; nothing is scaled.
import { add, cross, DEG, dot, length, scale, unit } from './vec.js';

export const AU_KM = 149597870.7;
export const MOON_RADIUS_KM = 1737.4;
export const EARTH_RADIUS_KM = 6371; // the sphere Living Earth draws (2 scene units)
export const KM_PER_EARTH_UNIT = EARTH_RADIUS_KM / 2;
export const SCHICKARD = Object.freeze({ lat: -44.5, lon: 304.9 });

/** The geographic direction in scene axes. */
export const geoDirection = (lon, lat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.sin(lat * DEG), -Math.cos(lat * DEG) * Math.sin(lon * DEG)];
/** The Moon body direction (planetocentric, x towards 0 E, z north). */
export const bodyDirection = (lon, lat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];

export function moonState(A, date) {
  const t = A.MakeTime(date);
  const toDate = A.Rotation_EQJ_EQD(t);
  const gast = A.SiderealTime(t) * 15 * DEG; const c = Math.cos(gast); const s = Math.sin(gast);
  const axes = (v) => { // EQJ vector -> scene axes
    const d = A.RotateVector(toDate, new A.Vector(v[0], v[1], v[2], t));
    return [d.x * c + d.y * s, d.z, -(-d.x * s + d.y * c)];
  };
  const m = A.GeoMoon(t); const sun = A.GeoVector(A.Body.Sun, t, true);
  const moonKm = scale(axes([m.x, m.y, m.z]), AU_KM); const sunKm = scale(axes([sun.x, sun.y, sun.z]), AU_KM);
  const ax = A.RotationAxis(A.Body.Moon, t);
  const z = unit([ax.north.x, ax.north.y, ax.north.z]); const node = [-Math.sin(ax.ra * 15 * DEG), Math.cos(ax.ra * 15 * DEG), 0];
  const q = cross(z, node); const w = ax.spin * DEG;
  const x = node.map((v, i) => v * Math.cos(w) + q[i] * Math.sin(w)); const y = cross(z, x);
  const body = [axes(x), axes(y), axes(z)]; // the Moon's axes in scene axes
  const toBody = (v) => body.map((b) => dot(b, v));
  const fromBody = (v) => add(add(scale(body[0], v[0]), body[1], v[1]), body[2], v[2]);
  const sunDir = unit(sunKm);
  return Object.freeze({
    date, moonKm, sunKm, body, toBody, fromBody,
    earthSunDir: sunDir, // from the Earth's centre
    moonSunBody: unit(toBody(add(sunKm, moonKm, -1))),
    subsolar: { lon: Math.atan2(-sunDir[2], sunDir[0]) / DEG, lat: Math.asin(sunDir[1]) / DEG },
  });
}

/** Local horizon of a Moon site: up, east, north (body), and altitude / azimuth of a body-frame point (km). */
export function moonSite(state, { lat, lon } = SCHICKARD) {
  const up = bodyDirection(lon, lat); const east = [-Math.sin(lon * DEG), Math.cos(lon * DEG), 0]; const north = cross(up, east);
  const at = scale(up, MOON_RADIUS_KM);
  const look = (point) => { const d = unit(add(point, at, -1)); return { alt: Math.asin(dot(d, up)) / DEG, az: ((Math.atan2(dot(d, east), dot(d, north)) / DEG) + 360) % 360, dir: d, distanceKm: length(add(point, at, -1)) }; };
  const sun = look(state.toBody(add(state.sunKm, state.moonKm, -1)));
  const earth = look(state.toBody(scale(state.moonKm, -1)));
  const toSun = unit(add(state.sunKm, [0, 0, 0])); const toSite = unit(add(state.moonKm, state.fromBody(at)));
  const cosPhase = dot(toSun, toSite); // Sun - Earth - site
  return { up, east, north, at, sun, earth, earthLit: (1 + cosPhase) / 2, earthDiameterDeg: (2 * Math.asin(EARTH_RADIUS_KM / earth.distanceKm)) / DEG };
}
