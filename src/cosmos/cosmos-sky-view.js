// COS-06: the sky seen from another star, pure (no DOM, no three.js, no request). The camera stands in the star (the host) and
// only turns and zooms; the host is not drawn. Everything here is COMPUTED from the OBSERVED places and magnitudes of the
// data (Gaia DR4, Hipparcos): the apparent G magnitude of each star from the host, m = M_G + 5 log10(d / 10 pc), with d from
// the host, no extinction - the same rule as the rest of the page (cosmos-scene.js, apparentMagnitude).
// The limits of the data are said on the page, not in a footnote: only the stars within 100 pc of the Sun are here.
// No import of cosmos-scene.js: that would bring three.js before the page asks for it. The same formula, tested equal.
// COS-06c: no cap any more: a star brighter than magnitude 0 is drawn with a glare (cosmos-scene.js), its magnitude written as it is.
// COS-06g: the Sun may be the host too ('sun'): the sky of today from the Solar System, by the same rules.
import { formatShortDistance, SHORT_PC } from './cosmos-star.js';

/** Apparent G magnitude of a star of absolute magnitude absG seen from dPc parsecs (no extinction), as cosmos-scene.js. */
export const apparentMagnitude = (absG, dPc) => absG + 5 * Math.log10(dPc / 10);

export const SKY_VIEW = Object.freeze({
  fovDeg: 60, minFovDeg: 30, maxFovDeg: 120, // the field: scroll or pinch between 30 and 120 degrees
  maxElevation: (89 * Math.PI) / 180,
  entryMs: 2500, // from the end of the flight into the star, turning to the Sun (STYLISATION)
  capMag: 0, // COS-06c: where the disc stops growing and the glare begins (cosmos-scene.js, DISC_MAG); nothing is capped any more
  farPc: 50, // beyond it the warning about the missing half of the sky is stronger
  mapLight: 0.5, // the Gaia map, dimmed again: it is the sky seen from the Sun
  listSize: 10, labels: 4,
});
const UNKNOWN = 90; // cosmos-scene.js stores 99 for a star without a G magnitude
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };

/** A magnitude as written on the page: one decimal, a real minus sign, never "−0.0". */
export function formatMagnitude(m) {
  const r = Math.round(m * 10) / 10;
  return `${r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}`;
}
/** A distance from the host: COS-06c, in AU below 0.1 pc (cosmos-star.js, formatShortDistance), else in pc. */
export function formatSkyDistance(pc) {
  if (pc < SHORT_PC) return formatShortDistance(pc);
  return `${pc.toFixed(pc < 10 ? 2 : 1)} pc`;
}

/** The apparent magnitude of the Sun seen from a place (pc from the Sun). */
export const sunMagnitudeFrom = (at, sunAbsG) => apparentMagnitude(sunAbsG, Math.hypot(...at));

/**
 * The n brightest of this sky, brightest first: every star of the set but the host, and the Sun.
 * absG: per star, 99 when unknown (createStarArrays); at: the host's place. -> [{ i ('sun' for the Sun), m, d, at }]
 */
export function brightestFrom({ positions, absG, count, host, at, sunAbsG, n = SKY_VIEW.listSize }) {
  const best = []; // sorted by m
  const offer = (i, m, d, place) => {
    if (best.length === n && m >= best[n - 1].m) return;
    let k = best.length; while (k > 0 && best[k - 1].m > m) k -= 1;
    best.splice(k, 0, { i, m, d, at: place });
    if (best.length > n) best.pop();
  };
  for (let i = 0; i < count; i += 1) {
    if (i === host || absG[i] >= UNKNOWN) continue;
    const x = positions[i * 3] - at[0]; const y = positions[i * 3 + 1] - at[1]; const z = positions[i * 3 + 2] - at[2];
    const d = Math.hypot(x, y, z); if (d <= 0) continue;
    const m = apparentMagnitude(absG[i], d);
    if (best.length === n && m >= best[n - 1].m) continue;
    offer(i, m, d, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
  }
  if (host !== 'sun') { const dSun = Math.hypot(...at); offer('sun', apparentMagnitude(sunAbsG, dSun), dSun, [0, 0, 0]); } // COS-06g: from Earth the Sun is not in its own night sky
  return best;
}

export const DATA_LIMIT_TEXT = "Only stars within 100 pc of the Sun are in this data. Distant luminous stars that dominate Earth's night sky, such as Rigel and Deneb, are missing.";
export const MAP_TEXT = 'Milky Way as seen from the Sun; from within 100 pc it looks almost the same';

/**
 * What the panel says. hostName: the star's name; dSun: its distance from the Sun (pc); radius: the radius of the set that is
 * loaded (100, or 25 on a phone before "Load all stars"); sunMag: the Sun's magnitude from there.
 */
export function skyTexts({ hostName, dSun, radius, sunMag }) {
  const reach = Math.max(0, radius - dSun);
  return {
    sentence: `From ${hostName}, the Sun would be a magnitude ${formatMagnitude(sunMag)} star.`,
    limit: DATA_LIMIT_TEXT,
    coverage: `In the direction away from the Sun, the data reaches only ${reach.toFixed(1)} pc from here.`,
    far: dSun > SKY_VIEW.farPc
      ? `This star is ${dSun.toFixed(1)} pc from the Sun, more than ${SKY_VIEW.farPc} pc: on the side facing away from the Sun the data stops after ${reach.toFixed(1)} pc, so that half of this sky is largely empty here, not in reality.`
      : null,
    set: radius < 100 ? `Only the stars within ${radius} pc are loaded on this device: load all the stars for the rest of this sky.` : null,
  };
}

/** COS-06g: what the panel says from Earth (the Sun as the host): the night sky of the Solar System, with the stars of this data only. */
export function earthTexts({ radius }) {
  return {
    sentence: 'The night sky from the Solar System, drawn from this data alone: the stars within 100 pc, each as bright as its distance makes it.',
    limit: DATA_LIMIT_TEXT,
    coverage: `From here the data reach ${radius} pc in every direction.`,
    far: null,
    set: radius < 100 ? `Only the stars within ${radius} pc are loaded on this device: load all the stars for the rest of this sky.` : null,
  };
}

/** The direction from a place to a target, as the two angles of a look: forward = direction(az, el) of cosmos-camera.js. */
export function lookToward(from, to) {
  const v = unit(to.map((c, k) => c - from[k]));
  return { az: Math.atan2(v[1], v[0]), el: Math.asin(clamp(v[2], -1, 1)) };
}

/** The look from inside the host: only turning (az, el) and the field (fovDeg); no movement. */
export function createSkyLook({ az, el, fovDeg = SKY_VIEW.fovDeg }) {
  let look = { az, el: clamp(el, -SKY_VIEW.maxElevation, SKY_VIEW.maxElevation), fovDeg: clamp(fovDeg, SKY_VIEW.minFovDeg, SKY_VIEW.maxFovDeg) };
  return {
    get az() { return look.az; }, get el() { return look.el; }, get fovDeg() { return look.fovDeg; },
    /** Turned by the hand: the sky follows the pointer (radians on the sky; right and down positive on screen). */
    turn(dAz, dEl) { look = { ...look, az: look.az + dAz, el: clamp(look.el + dEl, -SKY_VIEW.maxElevation, SKY_VIEW.maxElevation) }; },
    /** factor > 1: a wider field. */
    zoom(factor) { look = { ...look, fovDeg: clamp(look.fovDeg * factor, SKY_VIEW.minFovDeg, SKY_VIEW.maxFovDeg) }; },
    set(next) { look = { ...look, ...next, el: clamp(next.el ?? look.el, -SKY_VIEW.maxElevation, SKY_VIEW.maxElevation) }; },
  };
}

function slerp(a, b, t) {
  const angle = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  if (angle < 1e-6) return [...b];
  const p = Math.sin((1 - t) * angle) / Math.sin(angle); const q = Math.sin(t * angle) / Math.sin(angle);
  return unit(a.map((v, k) => v * p + b[k] * q));
}

/**
 * The entry, u = 0..1: from the end of the flight (position, forward, fovDeg) into the host, turning to the Sun (STYLISATION).
 * hostFade: how much the host is hidden (0 drawn .. 1 gone); it is gone before the camera reaches it.
 */
export function entryPose(from, to, u) {
  if (u >= 1) return { position: [...to.position], forward: [...to.forward], fovDeg: to.fovDeg, hostFade: 1, done: 1 };
  const e = smooth(0, 1, u);
  return {
    position: from.position.map((v, k) => v + (to.position[k] - v) * e),
    forward: slerp(unit(from.forward), unit(to.forward), smooth(0.15, 0.85, u)),
    fovDeg: from.fovDeg + (to.fovDeg - from.fovDeg) * e,
    hostFade: smooth(0, 0.5, u), done: e,
  };
}
