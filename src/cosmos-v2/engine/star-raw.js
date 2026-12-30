// COS-V2-13: the values of every star as the catalogue publishes them (the level set of the app keeps them rounded to bytes, for the
// drawing). One record per star, in the order of the level set, read by a range of bytes when a star is chosen. Written by
// tools/cosmos-v2/build-star-raw.mjs. Pure. NOT DEPLOYED.
// COS-V2-18 (/2): with what the statistical distance needs besides the parallax (statisticalDistance below), and two marks.
export const STAR_RAW_FORMAT = 'luminomorphism.cosmos-v2-star-raw/2';
export const RAW_BYTES = 64;
/** Where the parallax of a star comes from. */
export const ORIGIN = Object.freeze(['Gaia DR4 gaia_source', 'Gaia DR4 nss_acceleration_astro', 'Gaia DR4 nss_two_body_orbit', 'not Gaia']);
const INDEX_BITS = 24; const INDEX_MASK = 2 ** INDEX_BITS - 1; const COLOUR_UNSURE = 1 << 24; const DOUBTFUL = 1 << 25; const ORIGIN_SHIFT = 29;
/**
 * r: { ra, dec, parallax, parallaxError, g, bpRp, rv, rvError (null: not published), v1 (its index in the data of v1, null beyond 100 pc), origin;
 * COS-V2-18: prior: { bias (mas; null: the archive gives none), alpha, beta, L (pc) } or null (not from Gaia: its distance is 1000 / parallax); colourUnsure; doubtful }.
 */
export function writeRaw(view, at, r) {
  [r.ra, r.dec, r.parallax].forEach((v, i) => view.setFloat64(at + i * 8, v ?? Number.NaN, true));
  [r.parallaxError, r.g, r.bpRp, r.rv, r.rvError].forEach((v, i) => view.setFloat32(at + 24 + i * 4, v ?? Number.NaN, true));
  view.setUint32(at + 44, ((r.origin << ORIGIN_SHIFT) | (r.colourUnsure ? COLOUR_UNSURE : 0) | (r.doubtful ? DOUBTFUL : 0) | (r.v1 === null || r.v1 === undefined ? 0 : r.v1 + 1)) >>> 0, true);
  [r.prior?.bias, r.prior?.alpha, r.prior?.beta, r.prior?.L].forEach((v, i) => view.setFloat32(at + 48 + i * 4, v ?? Number.NaN, true));
}
export function readRaw(buffer, at = 0) {
  const view = buffer instanceof DataView ? buffer : new DataView(buffer); const f = (v) => (Number.isNaN(v) ? null : v);
  const f8 = (i) => f(view.getFloat64(at + i * 8, true)); const f4 = (i) => f(view.getFloat32(at + 24 + i * 4, true)); const u = view.getUint32(at + 44, true); const i = u & INDEX_MASK;
  const p4 = (n) => f(view.getFloat32(at + 48 + n * 4, true)); const alpha = p4(1);
  return { ra: f8(0), dec: f8(1), parallax: f8(2), parallaxError: f4(0), g: f4(1), bpRp: f4(2), rv: f4(3), rvError: f4(4), v1: i === 0 ? null : i - 1, origin: u >>> ORIGIN_SHIFT, prior: alpha === null ? null : { bias: p4(0), alpha, beta: p4(2), L: p4(3) }, colourUnsure: (u & COLOUR_UNSURE) !== 0, doubtful: (u & DOUBTFUL) !== 0 };
}
/**
 * COS-V2-18: the distance of a star from its parallax and from how the stars in its direction are spread in distance (the method of Bailer-Jones et al. 2021, the
 * distribution of Malhan & Bailer-Jones 2026, arXiv:2612.23146): P(r) ~ exp(-(parallax - bias - 1000 / r)^2 / (2 error^2)) r^beta exp(-(r / L)^alpha). Our own
 * code; tools/cosmos-v2/distances.py does the same for all the stars. { dist16, dist50, dist84 }: 16, 50 and 84 % of P (pc).
 */
export function statisticalDistance({ parallax, error, bias, alpha, beta, L }) {
  const p = parallax - (bias ?? 0); const r = [];
  if (p / error >= 11) for (let i = 0; i <= 140; i += 1) r.push(1000 / (p + error * (7 - i * 0.1))); // even steps of parallax
  else { const top = Math.max(p, 0) + 7 * error; const low = Math.max(p - 7 * error, 0.15 * p, 0.05 * error); for (let i = 0; i <= 180; i += 1) r.push(1000 / (top + ((low - top) * i) / 180)); const last = r[180]; for (let i = 1; i <= 160; i += 1) r.push(last * (Math.max(1e5, 2 * last) / last) ** (i / 160)); } // the tail of small parallaxes: even steps of log r
  const lg = r.map((d) => -0.5 * ((p - 1000 / d) / error) ** 2 + beta * Math.log(d) - (d / L) ** alpha); const most = Math.max(...lg); const f = lg.map((v) => Math.exp(v - most)); const c = [0];
  for (let i = 1; i < r.length; i += 1) c.push(c[i - 1] + ((f[i] + f[i - 1]) / 2) * (r[i] - r[i - 1])); const all = c[c.length - 1];
  const at = (q) => { let i = 0; while (i < c.length - 2 && c[i + 1] < q * all) i += 1; const h = r[i + 1] - r[i]; const part = (q * all - c[i]) / h; const k = (f[i + 1] - f[i]) / 2; const x = (2 * part) / (f[i] + Math.sqrt(Math.max(0, f[i] ** 2 + 4 * k * part)) + 1e-300); return r[i] + Math.min(1, Math.max(0, x)) * h; };
  return { dist16: at(0.158655), dist50: at(0.5), dist84: at(0.841345) };
}
/** The distance of a record: statistical when it has what that needs, else from the parallax alone (ends null without an error; atLeast: the near end when there is no far one). Null without a parallax. */
export function distanceOf(raw) {
  const { parallax: p, parallaxError: e, prior } = raw; if (prior && e > 0) return { ...statisticalDistance({ parallax: p, error: e, ...prior }), statistical: true }; if (!(p > 0)) return null; const ok = e !== null && e > 0 && e < p;
  return { dist50: 1000 / p, dist16: ok ? 1000 / (p + e) : null, dist84: ok ? 1000 / (p - e) : null, ...(e !== null && e >= p ? { atLeast: 1000 / (p + e) } : {}) };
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
