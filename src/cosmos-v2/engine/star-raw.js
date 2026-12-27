// COS-V2-13: the values of every star as the catalogue publishes them (the level set of the app keeps them rounded to bytes, for the
// drawing). One record per star, in the order of the level set, read by a range of bytes when a star is chosen. Written by
// tools/cosmos-v2/build-star-raw.mjs. Pure. NOT DEPLOYED.
export const STAR_RAW_FORMAT = 'luminomorphism.cosmos-v2-star-raw/1';
export const RAW_BYTES = 48;
/** Where the parallax of a star comes from. */
export const ORIGIN = Object.freeze(['Gaia DR4 gaia_source', 'Gaia DR4 nss_acceleration_astro', 'Gaia DR4 nss_two_body_orbit', 'not Gaia']);
const INDEX_BITS = 29; const INDEX_MASK = 2 ** INDEX_BITS - 1;
/** r: { ra, dec, parallax, parallaxError, g, bpRp, rv, rvError (null: not published), v1 (its index in the data of v1, null beyond 100 pc), origin }. */
export function writeRaw(view, at, r) {
  [r.ra, r.dec, r.parallax].forEach((v, i) => view.setFloat64(at + i * 8, v ?? Number.NaN, true));
  [r.parallaxError, r.g, r.bpRp, r.rv, r.rvError].forEach((v, i) => view.setFloat32(at + 24 + i * 4, v ?? Number.NaN, true));
  view.setUint32(at + 44, ((r.origin << INDEX_BITS) | (r.v1 === null || r.v1 === undefined ? 0 : r.v1 + 1)) >>> 0, true);
}
export function readRaw(buffer, at = 0) {
  const view = buffer instanceof DataView ? buffer : new DataView(buffer); const f = (v) => (Number.isNaN(v) ? null : v);
  const f8 = (i) => f(view.getFloat64(at + i * 8, true)); const f4 = (i) => f(view.getFloat32(at + 24 + i * 4, true)); const u = view.getUint32(at + 44, true); const i = u & INDEX_MASK;
  return { ra: f8(0), dec: f8(1), parallax: f8(2), parallaxError: f4(0), g: f4(1), bpRp: f4(2), rv: f4(3), rvError: f4(4), v1: i === 0 ? null : i - 1, origin: u >>> INDEX_BITS };
}
/** A 32-bit value as short as it can be written without changing it (Float32 7.99414 is 7.9941401481628418 as a double). */
export function short32(v) { if (v === null) return null; for (let p = 6; p < 10; p += 1) { const s = Number(v.toPrecision(p)); if (Math.fround(s) === v) return s; } return v; }

/**
 * What the data of v1 hold of a star within 100 pc and the level set does not: its velocity and the Gaia temperature. One record per star,
 * in the order of the data of v1 (assets/cosmos/, only read), so that a star costs one small request and not two files of 10 MB.
 */
export const STAR_V1_FORMAT = 'luminomorphism.cosmos-v2-star-v1/1';
export const V1_BYTES = 20;
/** r: { velocity: [vx, vy, vz] km/s, speedError (km/s, null: not known), teff (K, null), kind, teffSource (their places in the lists of v1), teffConflict }. */
export function writeV1(view, at, r) {
  r.velocity.forEach((v, i) => view.setFloat32(at + i * 4, v, true)); view.setFloat32(at + 12, r.speedError ?? Number.NaN, true);
  view.setUint16(at + 16, r.teff ?? 65535, true); view.setUint8(at + 18, r.kind); view.setUint8(at + 19, r.teffSource | (r.teffConflict ? 128 : 0));
}
export function readV1(buffer, at = 0) {
  const view = buffer instanceof DataView ? buffer : new DataView(buffer); const e = view.getFloat32(at + 12, true); const t = view.getUint16(at + 16, true); const f = view.getUint8(at + 19);
  return { velocity: [0, 1, 2].map((i) => view.getFloat32(at + i * 4, true)), speedError: Number.isNaN(e) ? null : e, teff: t === 65535 ? null : t, kind: view.getUint8(at + 18), teffSource: f & 127, teffConflict: (f & 128) !== 0 };
}
