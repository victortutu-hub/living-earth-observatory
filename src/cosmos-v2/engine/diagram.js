// COS-V2-17: the diagram of colour and brightness (Hertzsprung-Russell) of Living Cosmos v2. Pure (no DOM, no three.js): where a star stands on it, why another is
// missing, the density of the far depths, the equal light and the way there and back. Read only when the diagram is first opened. NOT DEPLOYED.
// The axes, the first frame, the zoom and the delays of the flight are those of v1 (src/cosmos/cosmos-hr.js), used as they are.
//   x: BP-RP as measured by Gaia; for a star whose BP-RP is not to be trusted or that Gaia lacks, worked out from the V-I of Hipparcos ("computed colour").
//   y: M_G, from the magnitude and the distance (COS-V2-18: the statistical one for the stars of Gaia). "As measured": with the dust in it, as in the 3D sky seen from the Sun; "dust removed": M_G - A_G and (BP-RP)0.
import { FLIGHT, HOME, MAX_ZOOM, flightDelay, flightProgress, smooth, toData } from '../../cosmos/cosmos-hr.js';
import { colourChoice } from './tiles.js';
import { PSF_PEAK } from './light.js';

export const DIAGRAM_FORMAT = 'luminomorphism.cosmos-v2-diagram/2';
export const WAY_MS = 7000;
/** The largest frame: that of v1 is made for the stars within 100 pc and ends at M_G -5; those of 300 pc and of the constellations go up to -7.2 (Alnilam). */
export const LARGEST = Object.freeze({ x: Object.freeze([-2.5, 14]), y: Object.freeze([-9, 23]) });
const fit = ([from, to], [lo, hi], least) => { const span = Math.min(hi - lo, Math.max(least, to - from)); const start = Math.min(hi - span, Math.max(lo, (from + to - span) / 2)); return [start, start + span]; };
const LEAST = { x: (HOME.x[1] - HOME.x[0]) / MAX_ZOOM, y: (HOME.y[1] - HOME.y[0]) / MAX_ZOOM };
/** A frame kept inside LARGEST; moved by (dx, dy) px; scaled (factor < 1: closer) around a place of the screen, which stays where it is (as v1's clampFrame, panFrame, zoomFrame). */
export const keptFrame = ({ x, y }) => ({ x: fit(x, LARGEST.x, LEAST.x), y: fit(y, LARGEST.y, LEAST.y) });
export function movedFrame(f, dx, dy, r) { const [mx, my] = [(dx / r.width) * (f.x[1] - f.x[0]), (dy / r.height) * (f.y[1] - f.y[0])]; return keptFrame({ x: f.x.map((v) => v - mx), y: f.y.map((v) => v - my) }); }
export function closerFrame(f, factor, px, py, r) { const at = toData(px, py, f, r); const scale = ([a, b], c, least) => { const k = Math.max(factor, least / (b - a)); return [c + (a - c) * k, c + (b - c) * k]; }; return keptFrame({ x: scale(f.x, at.bpRp, LEAST.x), y: scale(f.y, at.absG, LEAST.y) }); }
/** The first frame: v1's, taller when stars of a constellation stand above it. */
export const firstFrame = (heights = []) => ({ x: [...HOME.x], y: [Math.max(LARGEST.y[0], Math.min(HOME.y[0], ...heights.map((v) => v - 0.8))), HOME.y[1]] });
/** What the colour of a star on the diagram is, or why it is not on it. */
export const KIND = Object.freeze({ measured: 0, computed: 1, noColour: 2, tooBright: 3, noMagnitude: 4, offFrame: 5 }); export const KINDS = Object.freeze(Object.keys(KIND));

/**
 * BP-RP from the V-I of Hipparcos (Cousins): the relations of the Gaia DR4 documentation, table 5.3 (Johnson-Cousins), G_BP - I_C and G_RP - V as polynomials of
 * V - I_C, both valid for -0.3 < V-I < 4. Null outside. Its scatter on the Hipparcos stars of G 5 to 6 is 0.03 mag; the one of B-V is 0.08 to 0.13.
 */
export function computedBpRp(vI) {
  if (vI === null || vI === undefined || !(vI > -0.3 && vI < 4)) return null; const p = (c) => c.reduce((s, a) => s * vI + a, 0);
  return p([0.01787, -0.15404, 1.37879, -0.01677]) - vI - p([-0.00919, 0.05964, -0.13032, -0.82905, 0.01061]);
}
export const absGOf = (g, distPc) => g + 5 - 5 * Math.log10(distPc);
/** Where a star stands: { kind, x, y } (x, y null when it is not on the diagram). s: { g, bpRp, bV, vI, absG }. A BP-RP outside the table of temperatures is still a measured colour. */
export function standsAt({ g, bpRp, bV = null, vI = null, absG }) {
  if (absG === null || absG === undefined || !Number.isFinite(absG)) return { kind: KIND.noMagnitude, x: null, y: null };
  const bright = colourChoice({ g, bpRp, bV }).why === 'bright'; if (bpRp !== null && !bright) return { kind: KIND.measured, x: bpRp, y: absG };
  const x = computedBpRp(vI); return x === null ? { kind: bright ? KIND.tooBright : KIND.noColour, x: null, y: null } : { kind: KIND.computed, x, y: absG };
}
/** The vertical interval of a star: M_G at the ends of its distance (68 %; d: star-raw.js distanceOf): { bright, faint }; bright null when the distance has no far end; null without an error. */
export function heightInterval(g, d) { if (!d || g === null) return null; if (d.atLeast) return { faint: absGOf(g, d.atLeast), bright: null }; return d.dist16 === null ? null : { faint: absGOf(g, d.dist16), bright: absGOf(g, d.dist84) }; }

// ---- The density map of the depths beyond 100 pc: the number of stars in every small box, over all of LARGEST.
export const MAP = Object.freeze({ w: 1320, h: 880 });
export const boxOf = (x, y) => { const a = Math.floor(((x - LARGEST.x[0]) / (LARGEST.x[1] - LARGEST.x[0])) * MAP.w); const b = Math.floor(((y - LARGEST.y[0]) / (LARGEST.y[1] - LARGEST.y[0])) * MAP.h); return a >= 0 && a < MAP.w && b >= 0 && b < MAP.h ? b * MAP.w + a : -1; };
export const inside = (x, y, f = HOME) => x >= f.x[0] && x <= f.x[1] && y >= f.y[0] && y <= f.y[1];

// ---- The light of a star. In the sky: that of its magnitude. On the diagram: the same for all, less when more are shown, more when one looks closer (the rule of v1's diagramPoint).
const EQUAL = Object.freeze({ at: 0.22, stars: 300000, most: 2.5 });
/** The exposed light at the middle of a star on the diagram (L of the curve L / (1 + L)). */
export function equalPeak(shown, frame) { const closer = ((HOME.x[1] - HOME.x[0]) * (HOME.y[1] - HOME.y[0])) / ((frame.x[1] - frame.x[0]) * (frame.y[1] - frame.y[0])); return Math.min(EQUAL.most, EQUAL.at * Math.sqrt((EQUAL.stars / Math.max(1, shown)) * Math.max(0.5, closer))); }
/** The same as a flux (light.js units) at the exposure the picture is held at. */
export const equalFlux = (shown, frame, exposure) => equalPeak(shown, frame) / (PSF_PEAK * exposure);

// ---- The way: t 0 the sky, 1 the diagram. The shader (diagram-stars.js) does the same.
/** From here on a star is drawn by the flight and no longer by the sky: over the first moments one hands it to the other, before anything has moved by a pixel or so. */
export const HAND = 0.05;
export const wayLook = (t) => ({ hand: smooth(0, HAND, t), field: 1 - smooth(0, FLIGHT.fade, t), axes: smooth(FLIGHT.axesFrom, 1, t), map: smooth(0.6, 1, t) });
/** How far a star has come: v1's flightProgress of its magnitude at the camera. The light goes with it, in even steps of magnitude. */
export const wayOf = (t, mag) => (t <= 0 ? 0 : t >= 1 ? 1 : flightProgress(t, mag)); export { FLIGHT, flightDelay };
/**
 * COS-V2-17b: the light of a star on its way (flux): from the light it has in the picture of the sky to the equal one, in even steps of magnitude. One that the picture of the sky
 * does not draw (the Sun with the camera at the Sun; sky: 0) starts from nothing and grows evenly. One outside the frame or behind the camera starts from the light it would have in it (outside),
 * but at most from the equal one. So never more than the greater of the light drawn in the sky and the equal one.
 */
export const lightOnWay = (sky, equal, e, outside = 0) => { const from = sky > 0 ? sky : Math.min(outside, equal); return from > 0 ? Math.exp(Math.log(from) + (Math.log(equal) - Math.log(from)) * e) : equal * e; };
/** Nearer to the camera than this (pc) a star has no direction, nor is it drawn in the sky (lod.js: the Sun): it comes out at its place on the diagram. */
export const AT_EYE_PC = 1e-3;
/**
 * Where a star is on the screen (-1..1) at a moment of the way. eye: its place before the camera [x, y, z] (z < 0 in front), to: its place on the diagram, fx, fy: the
 * projection. It keeps its depth, so in front of the camera it goes straight on the screen; one behind the camera comes past it. Null while behind.
 */
export function onTheWay(eye, to, e, fx, fy) {
  const d = Math.max(Math.hypot(...eye) < AT_EYE_PC ? 1 : 1e-3, Math.abs(eye[2])); const z = eye[2] + (-d - eye[2]) * e; if (z > -1e-4) return null; const at = (v, n, f) => v + ((n * d) / f - v) * e;
  return { x: (at(eye[0], to.x, fx) * fx) / -z, y: (at(eye[1], to.y, fy) * fy) / -z };
}
/** The clock: t goes to `target` in WAY_MS for the whole way; stop() rests where it is; set(t) from the slider. */
export function createWay({ ms = WAY_MS } = {}) {
  let t = 0; let target = 0; let last = null;
  return { get t() { return t; }, get target() { return target; }, get moving() { return t !== target; }, to(v) { target = v; last = null; }, stop() { target = t; last = null; }, set(v) { t = Math.min(1, Math.max(0, v)); target = t; last = null; },
    frame(now) { if (t === target) return false; const step = last === null ? 0 : Math.min(FLIGHT.maxStepMs, Math.max(0, now - last)) / ms; last = now; t = target > t ? Math.min(target, t + step) : Math.max(target, t - step); return true; } };
}

// ---- The words, from the counts of the data ({ total, kinds: [..], outside, unsure } a depth; unsure: on it, with an uncertain colour).
export function sumCounts(depths) { const out = { total: 0, kinds: KINDS.map(() => 0), outside: 0, unsure: 0 }; for (const d of depths) { out.total += d.total; out.unsure += d.unsure; out.outside += d.outside; d.kinds.forEach((v, i) => { out.kinds[i] += v; }); } out.shown = out.kinds[0] + out.kinds[1]; out.missing = out.total - out.shown; return out; }
const n = (v) => v.toLocaleString('en-US');
export function countWords(c) {
  const why = [[KIND.noColour, 'have no BP−RP colour we can use', 'has no BP−RP colour we can use'], [KIND.tooBright, 'are too bright for Gaia’s colour and have no other we can convert', 'is too bright for Gaia’s colour and has no other we can convert'], [KIND.noMagnitude, 'have no brightness in the data', 'has no brightness in the data'], [KIND.offFrame, 'have a measured colour beyond the largest frame (it is mostly noise)', 'has a measured colour beyond the largest frame (it is mostly noise)']].filter(([k]) => c.kinds[k]).map(([k, w, one]) => `${n(c.kinds[k])} ${c.kinds[k] === 1 ? one : w}`);
  return { shown: `${n(c.shown)} of ${n(c.total)} stars are on it${c.kinds[1] ? `, ${n(c.kinds[1])} with a computed colour` : ''}.`, unsure: c.unsure ? `${n(c.unsure)} of the stars shown have an uncertain colour: they are faint, or have the light of other stars on them. Their height is good; their place from left to right may be wrong.` : '', missing: c.missing ? `${n(c.missing)} are missing: ${why.join('; ')}.` : 'None is missing.', outside: c.outside ? `${n(c.outside)} of them lie beyond the edges of the first frame: zoom out to see them.` : '' };
}
