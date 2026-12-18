// Pure read model for the interior of the Sun (INS-01).
//
// No DOM, no three.js, no network. The caller passes the parsed contents of
// src/sun/data/sun-interior.json (built by tools/build-sun-interior.mjs);
// loading that file belongs to the caller (a later lot loads it through the
// shared request runtime). Nothing in the platform imports this module yet.
//
// Provenance labels used here:
//   COMPUTED - derived from the solar model (Model S) and/or from helioseismic
//              measurements; not an image of the Sun.
//   OBSERVED - a layer seen directly by an instrument (SDO/HMI, SDO/AIA,
//              SOHO/LASCO).

const FORMAT = 'luminomorphism.sun-interior/1';

function bracket(xs, x) {
  // index i with xs[i] <= x <= xs[i + 1]; xs ascending.
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  return lo;
}

function logLerp(a, b, t) {
  if (a > 0 && b > 0) return Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * t);
  return a + (b - a) * t;
}

export function createSunInteriorModel(data) {
  if (!data || data.format !== FORMAT) {
    throw new Error(`sun-interior: expected format ${FORMAT}`);
  }
  const points = data.profile.points;
  const radii = points.map((p) => p[0]);
  const L = data.layers;
  const coreR = L.core.r;
  const tachoR = L.tachocline.r;
  const czR = L.convectionZoneBase.r;

  const rot = data.rotation;
  const rGrid = rot.grid.r;
  const latGrid = rot.grid.latDeg;

  function layerAt(r) {
    const x = Number(r);
    if (!Number.isFinite(x) || x < 0) return null;
    if (x >= 1) return 5;
    if (x < coreR) return 1;
    if (x < tachoR) return 2;
    if (x < czR) return 3;
    return 4;
  }

  function profileAt(r) {
    const x = Number(r);
    if (!Number.isFinite(x) || x < 0 || x > radii[radii.length - 1]) return null;
    const i = Math.min(bracket(radii, x), points.length - 2);
    const a = points[i];
    const b = points[i + 1];
    const t = b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0]);
    return { T: logLerp(a[1], b[1], t), rho: logLerp(a[2], b[2], t), P: logLerp(a[3], b[3], t) };
  }

  const NOT_RESOLVED = Object.freeze({ omegaNhz: null, valid: false });

  function rotationAt(r, latDeg) {
    const x = Number(r);
    const lat = Math.abs(Number(latDeg));
    if (!Number.isFinite(x) || !Number.isFinite(lat) || lat > 90) return NOT_RESOLVED;
    if (x < rGrid[0] || x > rGrid[rGrid.length - 1]) return NOT_RESOLVED;
    if (x < rot.validity.minR || lat > rot.validity.maxLatDeg) return NOT_RESOLVED;
    const i = Math.min(bracket(rGrid, x), rGrid.length - 2);
    const j = Math.min(bracket(latGrid, lat), latGrid.length - 2);
    const u = (x - rGrid[i]) / (rGrid[i + 1] - rGrid[i]);
    const v = (lat - latGrid[j]) / (latGrid[j + 1] - latGrid[j]);
    // Bilinear; every grid point that carries weight must be valid (a point on
    // the edge of the valid zone needs only the corners it actually uses).
    const corners = [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]];
    let omega = 0;
    for (const [a, b, weight] of corners) {
      if (weight === 0) continue;
      if (!rot.valid[a][b]) return NOT_RESOLVED;
      omega += weight * rot.omega[a][b];
    }
    return { omegaNhz: omega, valid: true };
  }

  const modelS = data.source.modelS.citation;
  const centreT = data.control.centralT_K;
  const tAt = (r) => profileAt(r).T;

  const SHELLS = Object.freeze([
    { id: 1, name: 'Core', rInner: 0, rOuter: coreR,
      temperatureK: centreT, temperatureNote: 'centre of Model S',
      provenance: 'COMPUTED', source: `Model S; core edge where L(r) = 0.99 Lsun (${modelS})` },
    { id: 2, name: 'Radiative zone', rInner: coreR, rOuter: tachoR,
      temperatureK: [tAt(coreR), tAt(tachoR)], temperatureNote: 'Model S at the shell edges',
      provenance: 'COMPUTED', source: `Model S (${modelS})` },
    { id: 3, name: 'Tachocline', rInner: tachoR, rOuter: czR,
      temperatureK: tAt(tachoR), temperatureNote: 'Model S',
      provenance: 'COMPUTED', source: `measured position: ${L.tachocline.source}; rotation: ${rot.source.series} (${rot.source.citation})` },
    { id: 4, name: 'Convection zone', rInner: czR, rOuter: 1,
      temperatureK: [tAt(czR), tAt(1)], temperatureNote: 'Model S at the shell edges',
      provenance: 'COMPUTED', source: `measured base: ${L.convectionZoneBase.source}; profile: Model S (${modelS})` },
    { id: 5, name: 'Photosphere', rInner: 1, rOuter: 1,
      temperatureK: L.photosphere.Teff, temperatureNote: 'nominal effective temperature (IAU 2015 B3)',
      provenance: 'OBSERVED', source: 'SDO/HMI continuum' },
    { id: 6, name: 'Chromosphere', rInner: 1, rOuter: 1.003,
      temperatureK: 50000, temperatureNote: 'approximate, He II 304 A formation',
      provenance: 'OBSERVED', source: 'SDO/AIA 304 A' },
    { id: 7, name: 'Low corona (cool)', rInner: 1, rOuter: 1.3,
      temperatureK: 6e5, temperatureNote: 'approximate, Fe IX 171 A formation',
      provenance: 'OBSERVED', source: 'SDO/AIA 171 A' },
    { id: 8, name: 'Low corona (warm)', rInner: 1, rOuter: 1.3,
      temperatureK: 1.5e6, temperatureNote: 'approximate, Fe XII 193 A; flares ~10 MK in 131 A',
      provenance: 'OBSERVED', source: 'SDO/AIA 193 A + 131 A' },
    { id: 9, name: 'Extended corona', rInner: 2.3, rOuter: 6,
      temperatureK: null, temperatureNote: 'white light (scattered photospheric light), no temperature',
      provenance: 'OBSERVED', source: 'SOHO/LASCO C2 white light (about 4 days delay)' },
  ].map((s) => Object.freeze(s)));

  function layers() {
    return SHELLS;
  }

  return Object.freeze({ layerAt, profileAt, rotationAt, layers });
}
