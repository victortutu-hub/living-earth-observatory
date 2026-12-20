// COS-03: the colour-brightness (HR) diagram, pure (no DOM, no three.js): which stars are on it and why the others are not,
// where each one stands, the frame that is looked at, the place of the Sun among them, the flight 3D <-> diagram.
//   x: BP-RP, measured by Gaia (OBSERVED). y: M_G, from the magnitude and the distance (COMPUTED), the bright ones at the top.
//   The names of the regions are INTERPRETIVE: they stand beside the stars, they do not classify them.

// ---- The stars of the diagram ----------------------------------------------------------------------------------------
export const REASON = Object.freeze({ shown: 0, noColour: 1, otherColour: 2, noMagnitude: 3 });

/** Why a star (cosmos-data.js) is or is not on the diagram. B-V is another colour than BP-RP and is not converted. */
export function diagramReason(star) {
  if (star.bpRp === null) return star.colorSource === 'bV' ? REASON.otherColour : REASON.noColour;
  return star.absG === null ? REASON.noMagnitude : REASON.shown;
}

/** Shown, missing with the reason, outside the first frame, and the stars fainter than the Sun (M_G larger). */
export function countDiagram({ count, reason, bpRp, absG }, sunAbsG) {
  const by = [0, 0, 0, 0]; let fainter = 0; let outside = 0;
  for (let i = 0; i < count; i += 1) {
    by[reason[i]] += 1;
    if (reason[i] !== REASON.shown) continue;
    if (absG[i] > sunAbsG) fainter += 1;
    if (bpRp[i] < HOME.x[0] || bpRp[i] > HOME.x[1] || absG[i] < HOME.y[0] || absG[i] > HOME.y[1]) outside += 1;
  }
  const shown = by[REASON.shown];
  return { total: count, shown, missing: count - shown, noColour: by[REASON.noColour], otherColour: by[REASON.otherColour], noMagnitude: by[REASON.noMagnitude], outside, fainter, sunPercent: shown ? (100 * fainter) / shown : null };
}

// ---- The frame: [from, to] on both axes; y grows downwards (fainter) -------------------------------------------------
export const HOME = Object.freeze({ x: Object.freeze([-1, 6]), y: Object.freeze([-3, 20]) });
export const EXTENT = Object.freeze({ x: Object.freeze([-2.5, 14]), y: Object.freeze([-5, 23]) }); // all the stars, with a margin
export const MAX_ZOOM = 24;

const fit = ([from, to], [lo, hi], minSpan) => {
  const span = Math.min(hi - lo, Math.max(minSpan, to - from)); const middle = (from + to) / 2;
  const start = Math.min(hi - span, Math.max(lo, middle - span / 2));
  return [start, start + span];
};
export const clampFrame = ({ x, y }) => ({ x: fit(x, EXTENT.x, (HOME.x[1] - HOME.x[0]) / MAX_ZOOM), y: fit(y, EXTENT.y, (HOME.y[1] - HOME.y[0]) / MAX_ZOOM) });

/** A place in the data -> px in a rectangle { left, top, width, height }, and back. */
export const toScreen = (bpRp, absG, { x, y }, r) => ({ x: r.left + ((bpRp - x[0]) / (x[1] - x[0])) * r.width, y: r.top + ((absG - y[0]) / (y[1] - y[0])) * r.height });
export const toData = (px, py, { x, y }, r) => ({ bpRp: x[0] + ((px - r.left) / r.width) * (x[1] - x[0]), absG: y[0] + ((py - r.top) / r.height) * (y[1] - y[0]) });

/** The frame moved with the hand by (dx, dy) px. */
export function panFrame(frame, dx, dy, r) {
  const mx = (dx / r.width) * (frame.x[1] - frame.x[0]); const my = (dy / r.height) * (frame.y[1] - frame.y[0]);
  return clampFrame({ x: frame.x.map((v) => v - mx), y: frame.y.map((v) => v - my) });
}
/** The frame scaled (factor < 1: closer) around a place on screen, which stays where it is. */
export function zoomFrame(frame, factor, px, py, r) {
  const at = toData(px, py, frame, r);
  const scale = (range, centre, home) => { const span = range[1] - range[0]; const k = Math.max(factor, (home[1] - home[0]) / MAX_ZOOM / span); return range.map((v) => centre + (v - centre) * k); };
  return clampFrame({ x: scale(frame.x, at.bpRp, HOME.x), y: scale(frame.y, at.absG, HOME.y) });
}

/** Round values for an axis, at most `most` of them. */
export function axisTicks([from, to], most) {
  const rough = (to - from) / most; const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((k) => k * power).find((s) => s >= rough * (1 - 1e-9));
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); const out = [];
  for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i += 1) out.push({ value: i * step, text: (i * step).toFixed(digits).replace(/^-(0(?:\.0+)?)$/, '$1').replace('-', '−') });
  return out;
}

/** The names, at places of the diagram where the stars leave room (checked in the tests and on the captures). */
export const REGIONS = Object.freeze([
  Object.freeze({ key: 'giants', text: 'Giants', bpRp: 1.6, absG: 0.5 }),
  Object.freeze({ key: 'sequence', text: 'Main sequence · red dwarfs', bpRp: 2.8, absG: 4.6 }),
  Object.freeze({ key: 'white', text: 'White dwarfs', bpRp: -0.7, absG: 18 }),
]);

// ---- The flight ------------------------------------------------------------------------------------------------------
export const FLIGHT = Object.freeze({ ms: 3000, maxStepMs: 100, spread: 0.45, fade: 0.3, axesFrom: 0.86, firstMag: 5, lastMag: 15 });
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
/** COS-04, the declared delay: 0 for the stars seen at magnitude 5 or brighter in 3D, 1 for the dust from magnitude 15 on. */
export const flightDelay = (mag) => clamp01((mag - FLIGHT.firstMag) / (FLIGHT.lastMag - FLIGHT.firstMag));
/** How far a star has come at t = 0..1 of the flight: the brightest leave first, the dust follows, all have arrived at 1. */
export const flightProgress = (t, mag) => smooth(0, 1, t * (1 + FLIGHT.spread) - FLIGHT.spread * flightDelay(mag));
/** Where it is, between its place on screen in 3D and the one on the diagram. The shader (cosmos-scene.js) does the same. */
export const flyingPlace = (from, to, t, mag) => { const e = flightProgress(t, mag); return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }; };
/** What belongs to the 3D view goes first, the axes come last. */
export const flightLook = (t) => ({ space: 1 - smooth(0, FLIGHT.fade, t), axes: smooth(FLIGHT.axesFrom, 1, t) });

/** The clock of the flight: t = 0 the 3D view, 1 the diagram. It can be turned back on its way. onEnd(target) on arrival. */
export function createFlight({ reducedMotion = false, ms = FLIGHT.ms, onEnd = () => {} } = {}) {
  let t = 0; let target = 0; let last = null;
  const arrive = () => { t = target; last = null; onEnd(target); };
  return {
    get t() { return t; }, get target() { return target; }, get moving() { return t !== target; },
    to(next) { if (next === target) return; target = next; last = null; if (reducedMotion) arrive(); },
    frame(now) {
      if (t === target) return;
      const step = last === null ? 0 : Math.min(FLIGHT.maxStepMs, Math.max(0, now - last)) / ms; last = now;
      t = target > t ? Math.min(target, t + step) : Math.max(target, t - step);
      if (t === target) arrive();
    },
    skip() { if (t !== target) arrive(); },
  };
}
