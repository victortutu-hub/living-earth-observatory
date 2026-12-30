// COS-V2-20: "Light as time", the calculations. Pure: a function of time, no DOM, no three.js, no request, no clock; the page (light-mode.js) and later the entrance from the portal both
// draw what it says. NOT DEPLOYED. A sphere grows from the Sun; a star is lit when the sphere reaches its distance; on the edge stands the year in which the light now arriving at the Sun
// left a place that far away. The pace is that of the approved mockup: 9.6 s in all, of which this is what follows second 2 (the Sun alone) and second 3 (the sphere starts).
import { LY_PER_PC, decimalYear, lightLeftYear, yearWords } from './rings.js';
import { wholeDistance } from './whole-sphere.js';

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

/** COS-V2-21: the sphere of a year fills this share of the free part of the screen, and stays this far (px) from the panel and the controls. */
export const YEAR_VIEW = Object.freeze({ share: 0.65, margin: 10, least: 40, nearestPc: 0.25, perS: 6 });
/** The radius on the screen (px) of the sphere of a year. free: { left, right, top, bottom }, what the panel and the controls leave; the Sun stays in the middle of the screen. */
export function yearRadius({ width, height, free }) {
  const { share, margin, least } = YEAR_VIEW; const [x, y] = [width / 2, height / 2]; const room = Math.min(x - free.left, free.right - x, y - free.top, free.bottom - y) - margin;
  return Math.max(least, Math.min((share * Math.min(free.right - free.left, free.bottom - free.top)) / 2, room));
}
/** How far from the Sun the camera stands for it (pc). */
export const yearDistance = (pc, screen) => wholeDistance(Math.max(YEAR_VIEW.nearestPc, pc), { fovDeg: screen.fovDeg, aspect: screen.width / screen.height }, (2 * yearRadius(screen)) / Math.min(screen.width, screen.height));
/** One step of the camera after its goal, in the logarithm of the distance: it keeps its speed when the goal moves, so it never jumps. m: { dist, speed }. */
export function followed(m, goal, seconds) {
  const w = YEAR_VIEW.perS; const x = Math.log(m.dist / goal); const b = m.speed + w * x; const e = Math.exp(-w * seconds); const next = (x + b * seconds) * e; const speed = (b - w * (x + b * seconds)) * e;
  return Math.abs(next) < 1e-3 && Math.abs(speed) < 1e-2 ? { dist: goal, speed: 0, there: true } : { dist: goal * Math.exp(next), speed, there: false };
}
/** The four corners around the stars that are named: smaller where stars are close, one frame around those too close to be told apart. points: [{ x, y, alpha }] -> [{ x, y, half, alpha }]. */
export function markFrames(points, { half = 9, least = 5 } = {}) {
  let groups = points.map((p) => ({ x0: p.x, x1: p.x, y0: p.y, y1: p.y, alpha: p.alpha ?? 1 })); const gap = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
  for (let again = true; again;) { again = false; for (let i = 0; i < groups.length && !again; i += 1) for (let j = i + 1; j < groups.length && !again; j += 1) { const [a, b] = [groups[i], groups[j]]; if (gap(a, b) >= 2 * least + 2) continue; groups = groups.filter((g) => g !== a && g !== b); const c = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), alpha: Math.max(a.alpha, b.alpha) }; const s = Math.max(c.x1 - c.x0, c.y1 - c.y0) / 2; const [x, y] = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]; groups.push({ x0: x - s, x1: x + s, y0: y - s, y1: y + s, alpha: c.alpha }); again = true; } }
  return groups.map((g) => { const near = Math.min(Infinity, ...groups.filter((o) => o !== g).map((o) => gap(g, o))); return { x: (g.x0 + g.x1) / 2, y: (g.y0 + g.y1) / 2, half: (g.x1 - g.x0) / 2 + Math.max(least, Math.min(half, near / 2 - 1)), alpha: g.alpha }; });
}
