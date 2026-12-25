// COS-V2-07: choosing one star of the level-of-detail probe (a click), its streak and its explanation. LAB ONLY: not linked from
// any page. Pure functions (no DOM, no three.js): the probe gives the star arrays, the parts drawn and the view-projection matrix.
import { relErrOfRange, selectionStreak } from './probe-math.js';

/** The sentence the visitor reads under a chosen Gaia star (the design decision of 25 December). */
export const STREAK_EXPLANATION = 'The streak points to Earth: that is the line along which Gaia measured the distance.';
export const PICK_RADIUS_PX = 8;
/**
 * Only stars at least this bright (apparent magnitude seen from the camera) answer a click: the fainter ones are drawn too dim to
 * be aimed at, and with a million of them on the screen nearly every pixel would be "on a star" (no empty space to clear).
 */
export const PICK_MAX_MAG = 8;
const NO_MAG = 99;

/** Star k projected with the column-major view-projection `vp`: CSS px (x right, y down) and clip w; null behind the camera. */
export function projectPoint(vp, x, y, z, width, height) {
  const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (!(w > 1e-6)) return null;
  const cx = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w; const cy = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w;
  return { x: (cx * 0.5 + 0.5) * width, y: (1 - (cy * 0.5 + 0.5)) * height, w };
}

/** The magnitude of star k seen from `eye` (absG + 5 log10(d / 10); NO_MAG when its M_G is unknown). */
export function apparentMag(stars, k, eye) {
  const m = stars.absG[k]; if (m >= 90) return NO_MAG;
  const d = Math.hypot(stars.position[k * 3] - eye[0], stars.position[k * 3 + 1] - eye[1], stars.position[k * 3 + 2] - eye[2]);
  return m + 5 * Math.log10(Math.max(d, 1e-6) / 10);
}

/**
 * The star a click at (x, y) CSS px chooses: of the stars drawn (ranges: { first, count, block }) within radiusPx of the click,
 * the brightest as seen from `eye` (not fainter than maxMag). null: nothing there (the click is in empty space: the choice is cleared).
 */
export function pickStar({ stars, ranges, vp, width, height, eye, x, y, radiusPx = PICK_RADIUS_PX, maxMag = PICK_MAX_MAG }) {
  let best = null; const r2 = radiusPx * radiusPx;
  for (const part of ranges) {
    for (let k = part.first; k < part.first + part.count; k += 1) {
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (!p) continue;
      const d2 = (p.x - x) ** 2 + (p.y - y) ** 2; if (d2 > r2) continue;
      const mag = apparentMag(stars, k, eye); if (mag > maxMag) continue;
      if (!best || mag < best.mag || (mag === best.mag && d2 < best.d2)) best = { k, block: part.block ?? null, mag, d2, px: p.x, py: p.y };
    }
  }
  return best;
}

/**
 * What the probe knows of star k: its distance (dist50, from the decoded place), its 68 % interval (dist16 .. dist84, from the
 * relErr byte) and whether its uncertainty is known (the fourth colour byte, probe-tiles.js putStar). The streak only when known.
 */
export function starFacts(stars, k) {
  const position = [stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]];
  const known = stars.colour[k * 4 + 3] > 0; const low = stars.range[k * 2]; const high = stars.range[k * 2 + 1];
  const distPc = Math.hypot(...position);
  return { k, position, distPc, known, relErr: known ? relErrOfRange(low) : null, streak: known ? selectionStreak(position, low, high) : null };
}

/**
 * For ?certainty=1 captures and checks: the drawn star (known uncertainty, brighter than maxMag) whose streak is longest on the
 * screen, both ends inside it (margin px). null when none.
 */
export function longestStreak({ stars, ranges, vp, width, height, eye, maxMag = 6, margin = 40 }) {
  let best = null;
  for (const part of ranges) {
    for (let k = part.first; k < part.first + part.count; k += 1) {
      if (stars.colour[k * 4 + 3] === 0 || apparentMag(stars, k, eye) > maxMag) continue;
      const f = starFacts(stars, k); const a = projectPoint(vp, ...f.streak.near, width, height); const b = projectPoint(vp, ...f.streak.far, width, height);
      if (!a || !b) continue;
      const inside = (p) => p.x > margin && p.x < width - margin && p.y > margin && p.y < height - margin;
      if (!inside(a) || !inside(b)) continue;
      const px = Math.hypot(b.x - a.x, b.y - a.y);
      if (!best || px > best.streakPx) best = { k, block: part.block ?? null, streakPx: px };
    }
  }
  return best;
}

/** The lines of the box under a chosen star. nonGaia: its entry of the index (null for a Gaia star); sourceId: string or null. */
export function describeStar(facts, { nonGaia = null, sourceId = null } = {}) {
  const name = nonGaia ? `${nonGaia.mainId ?? nonGaia.key}${nonGaia.hip ? ` (HIP ${nonGaia.hip})` : ''}` : sourceId ? `Gaia DR4 ${sourceId}` : `Gaia DR4 star #${facts.k} (source_id not loaded)`;
  const lines = [name];
  if (!facts.known) {
    lines.push(`distance ${facts.distPc.toFixed(1)} pc; its uncertainty is unknown${nonGaia ? ` (${nonGaia.sourceName} gives a parallax of ${nonGaia.parallaxMas} mas, no error)` : ''}`);
    lines.push('Marked by a ring: no spread, no streak and no light are invented for it.');
    return lines;
  }
  const s = facts.streak;
  lines.push(`distance ${facts.distPc.toFixed(1)} pc; 68 % interval ${s.nearPc.toFixed(1)} – ${s.farPc.toFixed(1)} pc (relative error ${(100 * facts.relErr).toFixed(1)} %)`);
  lines.push(nonGaia ? `The streak points to Earth: that is the line along which the distance was measured (${nonGaia.sourceName}, not Gaia).` : STREAK_EXPLANATION);
  return lines;
}

/**
 * COS-V2-07b: the ring of a star whose uncertainty is unknown is an annotation over the image (a 2D layer of the page, never in the
 * accumulated light): a thin circle of fixed contrast, always visible, the same on every star.
 */
export const RING_ANNOTATION = Object.freeze({ radiusPx: 7, lineWidthPx: 1.5, colour: 'rgba(235, 238, 245, 0.95)' });
/**
 * Where the rings go: every star not from Gaia whose uncertainty is unknown (nonGaia entries), when it is drawn now (one of the
 * ranges) and in front of the camera, inside the screen. [{ k, key, x, y }] in CSS px.
 */
export function ringMarks({ stars, ranges, vp, width, height, nonGaia }) {
  const marks = [];
  for (const e of nonGaia ?? []) {
    if (e.uncertainty !== 'unknown') continue;
    const k = stars.blocks[e.block].first + e.index;
    if (!ranges.some((p) => k >= p.first && k < p.first + p.count)) continue;
    const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
    if (p && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) marks.push({ k, key: e.key, x: p.x, y: p.y });
  }
  return marks;
}

/**
 * For the captures: the drawn star with a known, large uncertainty (relErr >= minRelErr) and a clear colour (red / blue >=
 * minRedOverBlue in its colour bytes) that is brightest as seen from `eye`, inside the screen (margin px). null when none.
 */
export function brightestDiffuse({ stars, ranges, vp, width, height, eye, minRelErr = 0.12, minRedOverBlue = 1.8, margin = 60 }) {
  let best = null;
  for (const part of ranges) {
    for (let k = part.first; k < part.first + part.count; k += 1) {
      if (stars.colour[k * 4 + 3] === 0 || relErrOfRange(stars.range[k * 2]) < minRelErr) continue;
      if (stars.colour[k * 4] < minRedOverBlue * Math.max(1, stars.colour[k * 4 + 2])) continue;
      const mag = apparentMag(stars, k, eye); if (best && mag >= best.mag) continue;
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (!p || p.x < margin || p.x > width - margin || p.y < margin || p.y > height - margin) continue;
      best = { k, mag, x: p.x, y: p.y, colour: [stars.colour[k * 4], stars.colour[k * 4 + 1], stars.colour[k * 4 + 2]], relErr: relErrOfRange(stars.range[k * 2]) };
    }
  }
  return best;
}
