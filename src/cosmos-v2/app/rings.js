// COS-V2-10: the distance rings of the v2 app, labelled with the year the light left (computed from today's date, not the fixed
// values of the mockup). Pure, except ringsOnScreen which only projects (no DOM).
import { TIERS_PC } from '../engine/tiers.js';

/** Light-years in one parsec (IAU: 1 pc = 648000 / pi au; 1 ly = 63241.077 au). */
export const LY_PER_PC = 3.26156;
/** The rings of the mockup (pc), and one more at the edge of every deeper tier that is on. */
export const BASE_RINGS_PC = Object.freeze([10, 25, 50, 100]);

/** The date as a decimal year (UTC): 2026-12-26 -> 2026.98. */
export function decimalYear(date) {
  const y = date.getUTCFullYear(); const start = Date.UTC(y, 0, 1); const end = Date.UTC(y + 1, 0, 1);
  return y + (date.getTime() - start) / (end - start);
}
/** The year the light reaching us at `date` left a place `pc` away (the calendar year it was then; negative: BCE as astronomers count). */
export function lightLeftYear(pc, date = new Date()) {
  return Math.floor(decimalYear(date) - pc * LY_PER_PC);
}
/** "1700", or "315 BCE" for a year before 1 (astronomical year 0 is 1 BCE). */
export function yearWords(year) { return year >= 1 ? String(year) : `${1 - year} BCE`; }
/** The rings to draw for the tiers that are on: those of the mockup within the deepest tier on, and the outer edge of each deeper tier on. */
export function ringsFor(on, tiers = TIERS_PC) {
  let deepest = -1; on.forEach((v, i) => { if (v) deepest = i; });
  if (deepest < 0) return [];
  const out = BASE_RINGS_PC.filter((pc) => pc <= tiers[deepest]);
  for (let i = 0; i <= deepest; i += 1) if (on[i] && !out.includes(tiers[i])) out.push(tiers[i]);
  return out.sort((a, b) => a - b);
}
/** COS-V2-23: a distance in light-years, computed from its parsecs: whole ones (100 pc: 326). */
export const lyOf = (pc) => Math.round(pc * LY_PER_PC);
/** "26.1 light-years", and whole ones from 100 on; short: "26 ly". */
export const lyWords = (pc, { short = false } = {}) => { const ly = pc * LY_PER_PC; return `${short || ly >= 100 ? Math.round(ly).toLocaleString('en-US') : ly.toFixed(1)} ${short ? 'ly' : 'light-years'}`; };
/** The label of a ring: { far: '326 light-years', pc: ' (100 pc)', text: 'light that left in 1700' }; short (a small screen): { far: '326 ly', pc: '', text }. */
export function ringLabel(pc, date = new Date(), { short = false } = {}) {
  return { far: `${lyOf(pc)} ${short ? 'ly' : 'light-years'}`, pc: short ? '' : ` (${pc} pc)`, text: `light that left in ${yearWords(lightLeftYear(pc, date))}` };
}

/** COS-V2-12: the half width of the Milky Way's band kept free of labels (degrees of galactic latitude). */
export const BAND_DEG = 8;
/** Whether a place of the screen looks into the band. view: { forward, fovDeg }; up on the screen: galactic north (+z). */
export function inBand(x, y, view, width, height, halfDeg = BAND_DEG) {
  const [f0, f1, f2] = view.forward; const n = Math.hypot(f0, f1) || 1e-9; const t = Math.tan((view.fovDeg * Math.PI) / 360);
  const sx = ((2 * x) / width - 1) * t * (width / height); const sy = (1 - (2 * y) / height) * t;
  // z of f + sx right + sy up: right is level, up_z = |f_xy|
  return Math.abs(f2 + sy * n) / Math.hypot(1, sx, sy) < Math.sin((halfDeg * Math.PI) / 180);
}
/** COS-V2-22: the rings a small screen names. */
export const NARROW_LABELS_PC = Object.freeze([10, 100]);
/** Whether a line of points (null: a gap) goes through a box, `gap` px around it included. */
export function crosses(points, box, gap = 3) {
  const [x0, y0, x1, y1] = [box.x - gap, box.y - gap, box.x + box.w + gap, box.y + box.h + gap];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]; const b = points[i]; if (!a || !b) continue; let from = 0; let to = 1; let out = false;
    for (const [p, d, lo, hi] of [[a.x, b.x - a.x, x0, x1], [a.y, b.y - a.y, y0, y1]]) { if (d === 0) { if (p < lo || p > hi) out = true; continue; } const [u, v] = [(lo - p) / d, (hi - p) / d]; from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v)); }
    if (!out && from <= to) return true;
  } return false;
}
const overlap = (a, b, gap = 4) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/**
 * COS-V2-12: a place for the label of every ring: next to a point of its ring, or away from it with a line to that point; never over
 * another label, a control of the page (obstacles: { x, y, w, h }), the edge of the screen or the band (band(x, y)). A label without
 * such a place is left out (null). size(ring) -> { w, h }; before: the last answer (a label stays where it is while that is good).
 * lines: rings the labels must not cover (COS-V2-22), as lists of points.
 * Returns per ring { pc, box, anchor, line (drawn when the label is away from the ring), key } | null.
 */
export function placeLabels({ rings, size, obstacles = [], width, height, band = () => false, before = [], lines = [] }) {
  const taken = obstacles.slice(); const out = new Array(rings.length).fill(null); const reach = [0, 24, 60, 110, 170, 240, 320, 420].filter((v) => v < height * 0.6);
  for (let i = rings.length - 1; i >= 0; i -= 1) { // the largest ring first: it has the most room
    const ring = rings[i]; const { w, h } = size(ring); const last = before.find((b) => b?.pc === ring.pc)?.key; let best = null;
    ring.points.forEach((p, s) => {
      if (!p || s % 4 || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return;
      for (const right of [true, false]) for (const up of [true, false]) for (const far of reach) {
        const box = { x: Math.round(right ? p.x + 6 : p.x - 6 - w), y: Math.round(up ? p.y - 4 - h - far : p.y + 4 + far), w, h }; const key = `${s}:${right}:${up}:${far}`;
        const cost = far * 6 - (p.x - p.y) * 0.5 - (key === last ? 400 : 0); if (best && cost >= best.cost) continue;
        if (box.x < 4 || box.y < 4 || box.x + w > width - 4 || box.y + h > height - 4) continue;
        if (taken.some((t) => overlap(box, t))) continue;
        if ([0, 0.5, 1].some((u) => [0, 1].some((v) => band(box.x + u * w, box.y + v * h)))) continue;
        if (lines.some((l) => crosses(l, box))) continue;
        best = { cost, key, pc: ring.pc, box, anchor: { x: p.x, y: p.y }, line: far > 0 };
      }
    });
    if (best) { out[i] = best; taken.push(best.box); }
  }
  return out;
}

/**
 * The rings in the galactic plane around the Sun, projected: for each, the points on the screen (null where behind the camera) and the
 * place of its label (the point of the ring furthest up and to the right on the screen, as in the mockup). vp: column-major view-projection.
 */
export function ringsOnScreen(vp, width, height, radii, segments = 160) {
  return radii.map((pc) => {
    const pts = []; let label = null; let best = -Infinity;
    for (let s = 0; s <= segments; s += 1) {
      const a = (2 * Math.PI * s) / segments; const x = pc * Math.cos(a); const y = pc * Math.sin(a);
      const w = vp[3] * x + vp[7] * y + vp[15];
      if (w < 1e-3) { pts.push(null); continue; }
      const p = { x: ((vp[0] * x + vp[4] * y + vp[12]) / w * 0.5 + 0.5) * width, y: (1 - ((vp[1] * x + vp[5] * y + vp[13]) / w * 0.5 + 0.5)) * height };
      pts.push(p);
      const score = p.x - p.y; const inside = p.x > 0 && p.x < width - 220 && p.y > 20 && p.y < height;
      if (inside && score > best) { best = score; label = p; }
    }
    return { pc, points: pts, label };
  });
}
