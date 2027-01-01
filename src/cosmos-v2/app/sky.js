// COS-V2-19: the sky seen from another star, the calculations. Pure (no DOM, no three.js, no request). The magnitudes, the look and the ways of writing are those
// of v1 (src/cosmos/cosmos-sky-view.js), imported and not changed. NOT DEPLOYED. Directions and places: galactic axes, pc, the Sun at 0.
import { SKY_VIEW, apparentMagnitude, formatMagnitude } from '../../cosmos/cosmos-sky-view.js';
import { EYE } from '../engine/light.js';
import { axesOf } from './constellations.js';
import { lyWords } from './rings.js';

export const SKY_DATA_FORMAT = 'luminomorphism.cosmos-v2-sky-from/1';
/** A star of the background stands at its distance when half its 68 % interval is under this share of the distance; else it stays at infinity. */
export const MOST_ERROR = 0.2;
/** From this error of the distance of the host on, the panel warns. */
export const HOST_ERROR = 0.05;
/** The faintest magnitude seen with the naked eye under a dark sky (light.js EYE: whose limit it is). */
export const NAKED_EYE = EYE.full;
/** The distance the words about the Milky Way take as an example (pc). */
export const EXAMPLE_PC = 500;
/** On the slider, the Sun and the host go out between these magnitudes as the camera comes to them: from beside a star its light would be all there is to see. */
export const FADE_G = Object.freeze([-5, -8]);

const RAD = Math.PI / 180; const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const clamp = (v, a, b) => Math.min(b, Math.max(a, v)); const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };
/** The share of its light a star keeps when it is seen at magnitude g: 1 down to FADE_G[0], 0 from FADE_G[1]. */
export const keepNear = (g) => { const t = clamp((g - FADE_G[1]) / (FADE_G[0] - FADE_G[1]), 0, 1); return t * t * (3 - 2 * t); };
/** The place on the line from the Sun to the host; the ends exactly. */
export const placeOn = (host, u) => (u <= 0 ? [0, 0, 0] : u >= 1 ? host.slice() : host.map((v) => v * u));

// ---- The look: right ascension and declination (north up, east on the left, as on every sky chart); m: ICRS -> galactic.
export const directionOf = (ra, dec) => [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
export const toGalactic = (m, v) => m.map((r) => dot(r, v)); export const toIcrs = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);
/** The angles of a look (radians) toward a galactic direction. */
export function lookOf(m, dir) { const v = unit(toIcrs(m, dir)); return { az: Math.atan2(v[1], v[0]), el: clamp(Math.asin(clamp(v[2], -1, 1)), -SKY_VIEW.maxElevation, SKY_VIEW.maxElevation) }; }
/** The camera of a look from a place. */
export function poseOf(m, look, position) { const forward = toGalactic(m, directionOf(look.az, look.el)); const x = axesOf({ forward, up: m.map((r) => r[2]) }); return { position: position.slice(), forward: x.f, up: x.u, fovDeg: look.fovDeg }; }

// ---- In which constellation a direction is: Roman 1987 (VizieR VI/42), borders of equinox B1875.
/** The precession from J2000 to B1875 (IAU 1976, Lieske et al. 1977), as a matrix. */
export const TO_B1875 = (() => {
  const t = (2405889.25855 - 2451545) / 36525; const sec = RAD / 3600; const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t ** 3) * sec; const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t ** 3) * sec; const th = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t ** 3) * sec;
  const [cz, sz, cZ, sZ, c, s] = [Math.cos(z), Math.sin(z), Math.cos(zeta), Math.sin(zeta), Math.cos(th), Math.sin(th)];
  return [[cz * c * cZ - sz * sZ, -cz * c * sZ - sz * cZ, -cz * s], [sz * c * cZ + cz * sZ, -sz * c * sZ + cz * cZ, -sz * s], [s * cZ, -s * sZ, c]];
})();
/** The abbreviation of the constellation of an ICRS direction. borders: [ra low (h), ra up (h), dec low (deg), abbreviation], in the order of the table. */
export function constellationAt(icrs, borders) {
  const v = TO_B1875.map((r) => dot(r, unit(icrs))); const ra = ((Math.atan2(v[1], v[0]) / RAD / 15) + 24) % 24; const dec = Math.asin(clamp(v[2], -1, 1)) / RAD;
  for (const [low, up, from, abbr] of borders) if (dec >= from && ra >= low && ra < up) return abbr; return null;
}

// ---- How much a figure changes.
/** The rotation (3 x 3) that brings the directions a nearest to b (Horn 1987: the quaternion of the largest eigenvalue, found by power steps). */
export function bestRotation(a, b) {
  const S = [0, 1, 2].map((i) => [0, 1, 2].map((j) => a.reduce((s, v, n) => s + v[i] * b[n][j], 0))); const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]]; const shift = 2 * a.length;
  // the eigenvalues lie within +- the number of stars; shifted they are all positive. Squaring the matrix: 40 times is 2^40 steps
  let P = N.map((r, i) => r.map((v, j) => v + (i === j ? shift : 0))); for (let k = 0; k < 40; k += 1) { const Q = P.map((r) => [0, 1, 2, 3].map((j) => r.reduce((s, v, n) => s + v * P[n][j], 0))); const m = Math.max(...Q.flat().map(Math.abs)); P = Q.map((r) => r.map((v) => v / m)); }
  const best = P.reduce((x, r) => (Math.hypot(...r) > Math.hypot(...x) ? r : x)); const l = Math.hypot(...best); const [w, x, y, z] = best.map((v) => v / l);
  return [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
}
const angle = (a, b) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2)) / RAD;
/** How far, on average, the stars of a figure stand from where the figure of the Earth has them, once it is turned to fit best (degrees). before, after: unit directions. */
export function shapeChange(before, after) { if (before.length < 3) return null; const R = bestRotation(before, after); return before.reduce((s, v, n) => s + angle(unit(R.map((r) => dot(r, v))), after[n]), 0) / before.length; }
/** Fewer than this many stars at a known distance, or less than this share of the figure: how it changes is not said. */
export const RANKED = Object.freeze({ stars: 3, share: 0.7 });
/**
 * Every figure as seen from `at`. figures: [{ abbr, name, stars: [{ dir, at (pc) | null (no good distance), host (the star the camera stands in) }], edges }].
 * compare: false: only the directions (while the camera moves).
 * -> [{ abbr, name, dirs: [direction from there | null (the host)], change (degrees | null), size (the mean angle of its stars from their middle, seen from the Earth) }].
 */
export function figuresFrom(figures, at, { compare = true } = {}) {
  return figures.map((f) => {
    const dirs = f.stars.map((s) => { if (s.host) return null; if (!s.at) return s.dir; const v = s.at.map((c, i) => c - at[i]); const n = Math.hypot(...v); return n > 1e-9 ? v.map((c) => c / n) : null; }); if (!compare) return { abbr: f.abbr, name: f.name, dirs, change: null, size: null };
    const use = f.stars.map((s, i) => i).filter((i) => dirs[i] && f.stars[i].at); const ranked = use.length >= RANKED.stars && use.length >= RANKED.share * f.stars.length; const mid = unit(f.stars.reduce((q, s) => q.map((c, i) => c + s.dir[i]), [0, 0, 0]));
    return { abbr: f.abbr, name: f.name, dirs, change: ranked ? shapeChange(use.map((i) => f.stars[i].dir), use.map((i) => dirs[i])) : null, size: f.stars.reduce((s, x) => s + angle(x.dir, mid), 0) / f.stars.length };
  });
}
/** The n steadiest and the n most changed of them, by the mean angle. */
export function rankFigures(list, n = 3) { const l = list.filter((f) => f.change !== null).sort((a, b) => a.change - b.change); return { steady: l.slice(0, n), broken: l.slice(-n).reverse(), ranked: l.length, not: list.length - l.length }; }

// ---- The brightest.
/** The n brightest rows ({ g (from there; null: not known), ... }), brightest first. */
export const brightest = (rows, n = SKY_VIEW.listSize) => rows.filter((x) => Number.isFinite(x.g)).sort((a, b) => a.g - b.g).slice(0, n);
/** Whether a star is so near the place that how far it is (d, pc) is not known: under three times what the two distances leave open (each distance times its error). */
export const tooNear = (d, place, star) => d < 3 * Math.hypot(place.pc * place.error, star.pc * star.error);
/** Closer to the host than this (pc) nothing is drawn: three times what two distances known as well as its own leave open, between the size of a planetary system and that of a wide pair. */
export const besidePc = (pc, error) => clamp(3 * Math.SQRT2 * pc * error, 1e-3, 0.1);
/** The brightest a star can be, seen from `at`, when it is in the cube (center, half) and no brighter than absG; -Infinity when the place is in the cube. */
export function cubeBound(at, center, half, absG) { const d = Math.hypot(...at.map((v, i) => Math.max(0, Math.abs(v - center[i]) - half))); return d > 0 ? apparentMagnitude(absG, d) : -Infinity; }

// ---- COS-V2-20: "As the eye sees it".
/** What the label says: exactly what was done to the picture. count: the stars above the limit there, or null while they are counted. */
export function eyeWords(on, count = null) {
  if (!on) return 'Every star with the light worked out for it, also the ones too faint for the eye.'; const many = count === null ? '' : ` ${count.toLocaleString('en-US')} stars are brighter than that here.`;
  return `As the eye sees it, under a dark sky: stars brighter than magnitude ${EYE.full} keep the light worked out for them, fainter ones fade out and are gone at ${EYE.gone}; the glow of the Milky Way ×${EYE.background}, the exposure ${String(EYE.ev).replace('-', '−')} EV.${many}`;
}
/** The same view in "More": whose limit, and what G is not. */
export const EYE_NOTES = Object.freeze([`The limit of ${EYE.full} is that of the Bright Star Catalogue (Hoffleit & Warren 1991), the list of the stars the naked eye sees under a dark sky; under the lights of a town it is far lower, and eyes differ.`,
  'The magnitudes here are G, those of Gaia, not V, the ones the eye goes by. For most stars the two are close; a red star is brighter in G than the eye sees it, by a magnitude or more for the reddest.', `The glow ×${EYE.background} is the light of the stars not drawn one by one. The exposure follows the sky by itself and would make up for that; so it is kept ${-EYE.ev} EV lower.`]);

// ---- The words of the panel.
const n0 = (v) => Math.round(v).toLocaleString('en-US'); export const pcOf = (d) => `${d < 10 ? d.toFixed(2) : d < 100 ? d.toFixed(1) : n0(d)} pc`; const degrees = (d) => `${d < 1 ? d.toFixed(2) : d.toFixed(1)}°`; const listed = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** How far, at most, something EXAMPLE_PC away stands from where the Sun has it, for a place d pc from the Sun (degrees; null: the place is farther than that). */
export const mostShift = (d, r = EXAMPLE_PC) => (d < r ? Math.asin(d / r) / RAD : null);
/** Half the 68 % interval over the distance, from (dist16 / dist50, dist84 / dist50). */
export const hostError = (range) => (range[1] - range[0]) / 2;
export const errorWords = (e) => `±${(100 * e).toFixed(e < 0.1 ? 1 : 0)} %`;
/** host: { name, distPc, error } or null (the Sun). u: the place on the slider. -> [{ text, tone }] */
export function skyWords({ host, u = 1, sunG = null, sunIn = null, placed, stay, depthPc, webgpu }) {
  const out = []; const here = !host ? 'the Sun' : u >= 1 ? host.name : u <= 0 ? 'the Sun' : `a place ${lyWords(host.distPc * u)} (${pcOf(host.distPc * u)}) from the Sun, on the way to ${host.name}`; const d = host ? host.distPc * u : 0;
  out.push({ text: `The sky as seen from space, ${host && u > 0 && u < 1 ? 'from' : 'beside'} ${here}. No planets, landscapes or atmosphere are shown: we have no data for them.`, tone: 'lead' });
  if (host && host.error > HOST_ERROR) out.push({ text: `The distance of ${host.name} is known only to ${errorWords(host.error)}: the sky from there is uncertain.`, tone: 'warn' });
  if (sunG !== null) out.push({ text: `The Sun is a star of magnitude G ${formatMagnitude(sunG)} from here${sunIn && sunG < NAKED_EYE ? `, in our constellation ${sunIn}` : ''}${sunG >= NAKED_EYE ? ': too faint to be seen with the naked eye. It is only marked' : ''}.` });
  out.push({ text: `${n0(placed)} bright stars beyond the depths switched on stand at their distance. ${n0(stay)} stay where the Earth sees them: their distance is not known well enough.` });
  if (d > 0) out.push({ text: `Stars fainter than G ${NAKED_EYE} beyond ${depthPc} pc also stay where the Earth sees them.`, tone: 'note' });
  if (host && u >= 1) out.push({ text: `Nothing closer than ${Number(besidePc(d, host.error).toPrecision(1))} pc to ${host.name} is drawn: distances are not known that finely.`, tone: 'note' });
  const shift = mostShift(d); if (d > 0) out.push({ text: `The Milky Way behind is the one seen from the Sun. From here a star ${EXAMPLE_PC} pc away would be shifted by ${shift === null ? 'any angle' : `at most ${degrees(shift)}`}.`, tone: 'note' });
  if (d > 0) out.push({ text: webgpu ? 'The dust is that of the lines from here; for the stars beyond the depths, that of the lines from the Sun.' : 'Without WebGPU the dust is that of the lines from the Sun, not from here.', tone: 'note' });
  return out;
}
/** What is said of the stars left out of the list (tooNear). */
export const besideWords = (names, host) => (names.length ? ` ${listed(names)} ${names.length > 1 ? 'stand' : 'stands'} beside ${host}: how bright ${names.length > 1 ? 'they are' : 'it is'} from here cannot be said, the distances are not known that finely.` : '');
/** What is said of our constellations, from rankFigures. */
export function figuresWords({ steady, broken, ranked, not }) {
  const one = (f) => `${f.name} (${degrees(f.change)})`; if (!ranked) return [];
  return [{ text: `Least changed: ${listed(steady.map(one))}.` }, { text: `Most changed: ${listed(broken.map(one))}.` }, { text: `The angle is how far their stars stand, on average, from the figure seen from the Earth, turned to fit best.${not ? ` ${not} figures are not compared: too few of their stars have a good distance.` : ''}`, tone: 'note' }];
}
