// LOT 85 (SUN-01): geometry of the solar disc seen from the Earth at the scene time. Pure functions, no DOM: the
// Astronomy Engine module is passed in (the page loads it through the shared runtime src/earth/astronomy-runtime.js).
// Provenance: physical-model (computed ephemeris), never an observation.
//
//   P   position angle of the solar north pole, measured from the celestial north of date towards the east (degrees).
//       The Sun's pole from Astronomy Engine RotationAxis(Body.Sun) (IAU WGCCRE: alpha0 = 286.13 deg, delta0 = 63.87 deg,
//       J2000), the apparent Sun direction (light time + aberration), both rotated to the true equator of date.
//   B0  heliographic latitude of the disc centre (sub-observer point): asin(o . n), o = unit vector Sun -> Earth (geometric).
//   L0  Carrington longitude of the disc centre. Formula (ours, documented):
//         the prime meridian W = 84.176 + 14.1844 d (degrees, d = days TDB from J2000; IAU WGCCRE, the meridian of
//         the Carrington system: Archinal et al. 2011, Celest. Mech. Dyn. Astron. 109, 101; WGCCRE 2015 keeps it),
//         as returned by RotationAxis(Body.Sun).spin, evaluated at t - tau (tau = Sun-Earth light time: the Sun is seen
//         as it was when the light left it; Thompson 2006, A&A 449, 791, sec. 2.3);
//         node Q = (z x n) / |z x n| (ascending node of the solar equator on the J2000 equator), x_b = Q cos W +
//         (n x Q) sin W, y_b = n x x_b; L0 = atan2(o . y_b, o . x_b), longitudes increasing in the direction of
//         rotation (so L0 decreases by ~13.2 deg/day).
//   Carrington rotation number: rotation C starts at JDE 2398140.2270 + 27.2752316 C (Meeus 1998, Astronomical
//       Algorithms, ch. 29); the integer is fixed with L0 (a rotation starts at L0 = 360).
//   Apparent radius: asin(R / D) with R = 696 000 km, the RSUN_REF of the SDO image headers (so SUN-03 imagery and this
//       geometry share one scale); the IAU 2015 nominal radius 695 700 km would give 0.42 arcsec less.
// Checked against the SDO headers obtained in LOT 84 (CRLN_OBS, CRLT_OBS, RSUN_OBS, CAR_ROT) and against Meeus ch. 29
// in tests/sun-lot85.test.js.

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

export const SOLAR_RADIUS_KM = 696_000;
export const AU_KM = 149_597_870.7;
export const LIGHT_SECONDS_PER_AU = 499.004783836;
export const CARRINGTON_EPOCH_JDE = 2398140.2270;
export const CARRINGTON_SYNODIC_DAYS = 27.2752316;
const JD_J2000 = 2451545.0;

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const length = (a) => Math.hypot(a.x, a.y, a.z);
const unit = (a) => scale(a, 1 / length(a));
const wrap360 = (deg) => ((deg % 360) + 360) % 360;

/**
 * Carrington rotation number holding the disc centre at `jde` with central longitude `l0` (degrees).
 * @param {number} jde Julian ephemeris day
 * @param {number} l0
 */
export function carringtonRotation(jde, l0) {
  const approx = (jde - CARRINGTON_EPOCH_JDE) / CARRINGTON_SYNODIC_DAYS;
  const fraction = (360 - wrap360(l0)) / 360; // 0 at the start of a rotation (L0 = 360), 1 at its end (L0 = 0)
  return Math.round(approx - fraction);
}

/**
 * @param {object} A the Astronomy Engine module (lib/astronomy-engine@2.1.19)
 * @param {Date} date scene time (UTC)
 * @returns {{ time: string, pAngleDeg: number, b0Deg: number, l0Deg: number, carringtonRotation: number,
 *   apparentRadiusArcsec: number, distanceAu: number, lightTimeS: number, method: string }}
 */
export function solarDiscGeometry(A, date) {
  if (!A?.RotationAxis || !A?.GeoVector) throw new TypeError('solarDiscGeometry needs the Astronomy Engine module.');
  const time = A.MakeTime(date);
  // Geometric Earth -> Sun vector (J2000, AU): the observer's position in the heliographic frame.
  const geometric = A.GeoVector(A.Body.Sun, time, false);
  const distanceAu = length(geometric);
  const lightTimeS = distanceAu * LIGHT_SECONDS_PER_AU;
  const o = unit(scale(geometric, -1)); // Sun -> Earth
  const axis = A.RotationAxis(A.Body.Sun, time.AddDays(-lightTimeS / 86400));
  const n = unit(axis.north);

  const b0Deg = Math.asin(Math.max(-1, Math.min(1, dot(o, n)))) * DEG;

  const node = unit(cross({ x: 0, y: 0, z: 1 }, n));
  const w = axis.spin * RAD;
  const xb = add(scale(node, Math.cos(w)), scale(cross(n, node), Math.sin(w)));
  const yb = cross(n, xb);
  const l0Deg = wrap360(Math.atan2(dot(o, yb), dot(o, xb)) * DEG);

  // P on the sky: apparent Sun direction and the pole, both in the true equator of date.
  const rotation = A.Rotation_EQJ_EQD(time);
  const apparent = A.GeoVector(A.Body.Sun, time, true);
  const s = unit(A.RotateVector(rotation, apparent));
  const pole = unit(A.RotateVector(rotation, new A.Vector(n.x, n.y, n.z, time)));
  const ra = Math.atan2(s.y, s.x);
  const dec = Math.asin(s.z);
  const north = { x: -Math.sin(dec) * Math.cos(ra), y: -Math.sin(dec) * Math.sin(ra), z: Math.cos(dec) };
  const east = { x: -Math.sin(ra), y: Math.cos(ra), z: 0 };
  const pAngleDeg = Math.atan2(dot(pole, east), dot(pole, north)) * DEG;

  const apparentRadiusArcsec = Math.asin(SOLAR_RADIUS_KM / (length(apparent) * AU_KM)) * DEG * 3600;
  const jde = JD_J2000 + time.tt;

  return Object.freeze({
    time: new Date(date).toISOString(),
    pAngleDeg,
    b0Deg,
    l0Deg,
    carringtonRotation: carringtonRotation(jde, l0Deg),
    apparentRadiusArcsec,
    distanceAu,
    lightTimeS,
    method: 'astronomy-engine RotationAxis(Sun) + IAU Carrington meridian (light-time corrected)',
  });
}

/**
 * Orthographic projection of a heliographic point (Carrington latitude / longitude, degrees) on the disc seen from
 * the Earth, celestial north up and east to the left (the convention of solar images): x to the right (west), y up,
 * in units of the disc radius. `visible` is false on the far hemisphere.
 * @param {number} latDeg
 * @param {number} lonDeg Carrington longitude
 * @param {{pAngleDeg: number, b0Deg: number, l0Deg: number}} g
 * @param {{rotateP?: boolean}} [options] rotateP false: solar north up (the image convention after rotation by -P)
 */
export function projectHeliographic(latDeg, lonDeg, g, { rotateP = true } = {}) {
  const phi = latDeg * RAD;
  const delta = (lonDeg - g.l0Deg) * RAD;
  const b0 = g.b0Deg * RAD;
  const x = Math.cos(phi) * Math.sin(delta);
  const y = Math.sin(phi) * Math.cos(b0) - Math.cos(phi) * Math.cos(delta) * Math.sin(b0);
  const z = Math.sin(phi) * Math.sin(b0) + Math.cos(phi) * Math.cos(delta) * Math.cos(b0);
  if (!rotateP) return { x, y, visible: z >= 0 };
  // P > 0: the solar north pole turned towards the east (left, counter-clockwise on the sky).
  const p = g.pAngleDeg * RAD;
  return { x: x * Math.cos(p) - y * Math.sin(p), y: x * Math.sin(p) + y * Math.cos(p), visible: z >= 0 };
}

/**
 * Heliographic grid lines as polylines of projected points (visible hemisphere only, split at the limb).
 * @param {{pAngleDeg: number, b0Deg: number, l0Deg: number}} g
 * @param {{latStep?: number, lonStep?: number, sampleDeg?: number, rotateP?: boolean}} [options]
 * @returns {{ parallels: Array<{lat: number, segments: Array<Array<{x: number, y: number}>>}>,
 *   meridians: Array<{lon: number, segments: Array<Array<{x: number, y: number}>>}> }}
 */
export function heliographicGrid(g, { latStep = 15, lonStep = 15, sampleDeg = 2, rotateP = true } = {}) {
  const trace = (points) => {
    const segments = [];
    let current = null;
    for (const p of points) {
      if (p.visible) {
        if (!current) { current = []; segments.push(current); }
        current.push({ x: p.x, y: p.y });
      } else {
        current = null;
      }
    }
    return segments.filter((segment) => segment.length > 1);
  };
  const parallels = [];
  for (let lat = -90 + latStep; lat < 90; lat += latStep) {
    const points = [];
    for (let lon = 0; lon <= 360; lon += sampleDeg) points.push(projectHeliographic(lat, lon, g, { rotateP }));
    parallels.push({ lat, segments: trace(points) });
  }
  const meridians = [];
  for (let lon = 0; lon < 360; lon += lonStep) {
    const points = [];
    for (let lat = -90; lat <= 90; lat += sampleDeg) points.push(projectHeliographic(lat, lon, g, { rotateP }));
    meridians.push({ lon, segments: trace(points) });
  }
  return { parallels, meridians };
}
