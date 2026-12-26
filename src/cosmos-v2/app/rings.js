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
/** The label of a ring: { pc: '100 pc', text: 'light that left in 1700' }. */
export function ringLabel(pc, date = new Date()) {
  return { pc: `${pc} pc`, text: `light that left in ${yearWords(lightLeftYear(pc, date))}` };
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
