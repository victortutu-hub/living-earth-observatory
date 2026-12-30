// COS-V2-20: "Light as time", the calculations. Pure: a function of time, no DOM, no three.js, no request, no clock; the page (light-mode.js) and later the entrance from the portal both
// draw what it says. NOT DEPLOYED. A sphere grows from the Sun; a star is lit when the sphere reaches its distance; on the edge stands the year in which the light now arriving at the Sun
// left a place that far away. The pace is that of the approved mockup: 9.6 s in all, of which this is what follows second 2 (the Sun alone) and second 3 (the sphere starts).
import { LY_PER_PC, decimalYear, lightLeftYear, yearWords } from './rings.js';

/** Seconds, from the start of this part. The mockup: the Sun 2.0 to 2.5, the sphere 3.05 to 7.55, its words gone 7.4 to 7.9, the Milky Way 7.85 to 9.1, the end 9.6. wordsOut, behind, rest: from the end of the sphere's way. */
export const PACE = Object.freeze({ sun: Object.freeze([0, 0.5]), grow: 1.05, growS: 4.5, wordsOut: Object.freeze([-0.15, 0.35]), behind: Object.freeze([0.3, 1.55]), rest: 2.05, power: 1.45 });
/** A slowing at a star: the seconds it adds, its width (in the share of the way), and how long the name is there (s): in, held, out. */
export const STOP = Object.freeze({ extraS: 1.1, width: 0.012, inS: 0.2, holdS: 1.7, outS: 0.4 });
/** The rule of the stars it slows down at (chooseStops). */
export const STOP_RULE = Object.freeze({ most: 4, apart: 0.12, apartPx: 90 });
/** On the slider the background comes in over this last part of the way. */
export const LAST_PART = 0.03;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const smooth = (a, b, v) => { const u = clamp01((v - a) / (b - a)); return u * u * u * (u * (6 * u - 15) + 10); };
/** The radius of the sphere (pc) at the share u of its way, and the share at which it reaches a distance. */
export const radiusAt = (u, maxPc) => (u >= 1 ? maxPc : maxPc * clamp01(u) ** PACE.power);
export const wayOf = (pc, maxPc) => (Math.max(0, pc) / maxPc) ** (1 / PACE.power);
const step = (x) => 1 / (1 + Math.exp(-x));
/** The year on the edge, and what is beside it. The year of a whole number of years ago belongs to the year it begins. */
export const edgeOf = (R, now) => ({ year: R > 0 ? lightLeftYear(R * (1 - 1e-12), now) : now.getUTCFullYear(), ly: R * LY_PER_PC });
export const edgeWords = (R, now) => { const { year, ly } = edgeOf(R, now); return { year: yearWords(year), text: `${ly < 10 ? ly.toFixed(1) : Math.round(ly)} light-years` }; };
/** What of the picture is there with the sphere at R, outside the scene (the slider): the background at the very end only. */
export const stillAt = (R, maxPc) => { const all = R >= maxPc; return { sun: 1, R: all ? Infinity : R, radius: Math.min(R, maxPc), behind: all ? 1 : smooth(1 - LAST_PART, 1, R / maxPc), words: all ? 0 : 1, stops: [] }; };

/**
 * The scene. maxPc: how far the sphere goes; stops: [{ pc, ... }], a few, in any order; -> { ms, at(t) } with t from 0 to 1:
 * { sun, R (Infinity once everything is lit), radius, behind (the background and the rings), words (the circle and its label), stops: [{ stop, alpha }] }.
 */
export function createLightTime({ maxPc, stops = [] }) {
  const list = stops.map((stop) => ({ stop, u: wayOf(stop.pc, maxPc) })).filter((x) => x.u < 1).sort((a, b) => a.u - b.u);
  // the time (s) at which the sphere is at u: that of the mockup, and softly longer around each stop
  const timeOf = (u) => PACE.growS * u + list.reduce((s, x) => s + STOP.extraS * (step((u - x.u) / STOP.width) - step(-x.u / STOP.width)), 0); const growS = timeOf(1); const seconds = PACE.grow + growS + PACE.rest;
  const shareAt = (s) => { if (s <= 0) return 0; if (s >= growS) return 1; let a = 0; let b = 1; for (let i = 0; i < 48; i += 1) { const m = (a + b) / 2; if (timeOf(m) < s) a = m; else b = m; } return (a + b) / 2; };
  const lit = list.map((x) => ({ stop: x.stop, s: PACE.grow + timeOf(x.u) })); const end = PACE.grow + growS;
  return {
    ms: 1000 * seconds, growS,
    /** The share of the scene at which the sphere reaches this distance. */
    whenAt: (pc) => (PACE.grow + timeOf(wayOf(pc, maxPc))) / seconds,
    at(t) {
      const s = clamp01(t) * seconds; const all = s >= end; const radius = radiusAt(all ? 1 : shareAt(s - PACE.grow), maxPc);
      return {
        sun: smooth(...PACE.sun, s), R: all ? Infinity : radius, radius, behind: t >= 1 ? 1 : smooth(end + PACE.behind[0], end + PACE.behind[1], s), words: s <= PACE.grow ? 0 : clamp01((s - PACE.grow) * 6) * (1 - smooth(end + PACE.wordsOut[0], end + PACE.wordsOut[1], s)),
        stops: lit.map((x) => ({ stop: x.stop, alpha: s < x.s ? 0 : smooth(0, STOP.inS, s - x.s) * (1 - smooth(STOP.inS + STOP.holdS, STOP.inS + STOP.holdS + STOP.outS, s - x.s)) })),
      };
    },
  };
}

/**
 * The stars the sphere slows down at. The rule: a name given by the IAU; in the picture (inFrame(row) -> { x, y } | null); then from the brightest seen from the Earth on, each star that is
 * at least `apart` of the way and `apartPx` on the screen away from every star taken before; at most four. rows: { iau, g, d: [16 %, 50 %, 84 %] (pc), title }.
 */
export function chooseStops(rows, { maxPc, inFrame, rule = STOP_RULE }) {
  const out = [];
  for (const row of rows.filter((r) => r.iau && r.k !== null && r.g !== null && r.d && r.d[1] < maxPc).sort((a, b) => a.g - b.g)) {
    if (out.length === rule.most) break; const u = wayOf(row.d[1], maxPc); if (out.some((o) => Math.abs(o.u - u) < rule.apart)) continue;
    const p = inFrame(row); if (!p || out.some((o) => Math.hypot(o.p.x - p.x, o.p.y - p.y) < rule.apartPx)) continue; out.push({ row, u, p, pc: row.d[1] });
  }
  return out.sort((a, b) => a.u - b.u).map(({ row, pc, p }) => ({ row, pc, p }));
}

/** The error of a year: half the 68 % interval of the distance, in light-years. */
export const yearError = (d) => ((d[2] - d[0]) / 2) * LY_PER_PC;
export const errorWords = (e) => `± ${e < 0.095 ? Math.max(0.01, e).toFixed(2) : e < 9.95 ? e.toFixed(1) : Math.round(e)} years`;
/** The radius at which exactly the stars whose light left in `year` or later are lit; 0 for a year still to come. */
export const radiusOfYear = (year, now) => Math.max(0, (decimalYear(now) - year) / LY_PER_PC);
/**
 * The stars with a name whose light left in a year (by the best estimate of their distance), brightest first; without one, the nearest in time. maxPc: only as far as the sphere goes.
 * -> { year, stars: [{ row, year, error }], nearest: the same | null, beyond: the year is before the light of the edge }
 */
export function starsOfYear(rows, year, { now, maxPc }) {
  const at = decimalYear(now); const all = rows.filter((r) => r.named && r.k !== null && r.d && r.d[1] < maxPc).map((row) => ({ row, year: lightLeftYear(row.d[1], now), left: at - row.d[1] * LY_PER_PC, error: yearError(row.d) }));
  const stars = all.filter((x) => x.year === year).sort((a, b) => (a.row.g ?? 99) - (b.row.g ?? 99)); const off = (x) => Math.abs(x.left - year - 0.5);
  return { year, stars, nearest: stars.length || !all.length ? null : all.reduce((a, b) => (off(b) < off(a) ? b : a)), beyond: year < lightLeftYear(maxPc, now) };
}
