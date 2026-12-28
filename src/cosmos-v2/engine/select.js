// COS-V2-07: choosing one star of the level-of-detail probe (a click), its streak and its explanation. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10): not linked from
// any page. Pure functions (no DOM, no three.js): the probe gives the star arrays, the parts drawn and the view-projection matrix.
import { missingMeasurements, relErrOfRange, selectionStreak } from './math.js';
import { BYTE, decodeLinear } from './tiles.js';
import { LAW, decodeAg, decodeDustFlags, dustLines, intrinsicOf } from './dust.js';

/** The sentence the visitor reads under a chosen Gaia star (the design decision of 25 December). */
export const STREAK_EXPLANATION = 'The streak points to Earth: that is the line along which Gaia measured the distance.';
export const PICK_RADIUS_PX = 8;
/**
 * Only stars at least this bright (apparent magnitude seen from the camera) answer a click: the fainter ones are drawn too dim to
 * be aimed at, and with a million of them on the screen nearly every pixel would be "on a star" (no empty space to clear).
 */
export const PICK_MAX_MAG = 8;
const NO_MAG = 99;
/**
 * The panel's line for each missing measurement (COS-V2-07c): built from the data of the star, never written on a star by hand.
 * COS-V2-07d: the brightness line comes from the app's own record of why the star has no G (brightnessLine); this fallback says
 * only what the probe knows when there is no such record, never "not measured".
 */
export const MISSING_TEXT = Object.freeze({ magnitude: 'Brightness: no Gaia G magnitude in the data of the probe', distanceUncertainty: 'Distance uncertainty: not given by the catalogue' });

/**
 * COS-V2-07d: the brightness line of a star from the app's record of what its Hipparcos values lack (cosmos-meta.json
 * hipparcos.incomplete, the same list in the probe index as nonGaiaChain.incomplete: { name, missing, reason }), as written by
 * tools/build-cosmos.mjs addHipparcos. Its two forms:
 *   missing 'G', reason "V-I <vi> is outside the range of the transformation (<lo> to <hi>); V = <v>"  (the V of Hipparcos is
 *     measured; the conversion gFromV to Gaia G does not hold for that colour);
 *   missing 'all the Hipparcos values', reason "no Hipparcos entry of its own ..." / "... shares the entry of its companion"
 *     (the light was measured for the pair, not for this star alone).
 * Any other record is quoted as it is. null without a record.
 */
const G_RANGE_REASON = /^V-I (-?[\d.]+) is outside the range of the transformation \((-?[\d.]+) to (-?[\d.]+)\); V = (-?[\d.]+)$/;
export function brightnessLine(record) {
  if (!record) return null;
  const m = record.missing === 'G' ? G_RANGE_REASON.exec(record.reason ?? '') : null;
  if (m) return `Brightness: measured by Hipparcos (V = ${m[4]}), but outside the range of the conversion to Gaia G (V−I = ${m[1]}; the conversion holds from ${m[2]} to ${m[3]}), so it is not drawn`;
  if (record.missing === 'all the Hipparcos values' && /no Hipparcos entry of its own|shares the entry of its companion/.test(record.reason ?? '')) return 'Brightness: measured only together with its companion, not on its own';
  return `Brightness: ${record.missing} missing in the Hipparcos values of the app (${record.reason})`;
}

/** What star k of the arrays lacks (math.js missingMeasurements): its magnitude (absG >= 90), its distance error (colour.w = 0). */
export const missingOf = (stars, k) => missingMeasurements({ magnitudeKnown: stars.absG[k] < 90, uncertaintyKnown: stars.colour[k * 4 + 3] > 0 });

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
 * the brightest as seen from `eye` (not fainter than maxMag). COS-V2-07c: a star with a ring (a measurement missing) answers a
 * click whatever its magnitude (it may have none): it is chosen when it is nearer the click than the brightest star there.
 * null: nothing there (the click is in empty space: the choice is cleared).
 */
export function pickStar({ stars, ranges, vp, width, height, eye, x, y, radiusPx = PICK_RADIUS_PX, maxMag = PICK_MAX_MAG }) {
  let best = null; let ring = null; const r2 = radiusPx * radiusPx;
  for (const part of ranges) {
    for (let k = part.first; k < part.first + part.count; k += 1) {
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (!p) continue;
      const d2 = (p.x - x) ** 2 + (p.y - y) ** 2; if (d2 > r2) continue;
      const mag = apparentMag(stars, k, eye); const hit = { k, block: part.block ?? null, mag, d2, px: p.x, py: p.y };
      if (missingOf(stars, k).length > 0 && (!ring || d2 < ring.d2)) ring = hit;
      if (mag > maxMag) continue;
      if (!best || mag < best.mag || (mag === best.mag && d2 < best.d2)) best = hit;
    }
  }
  return ring && (!best || ring.d2 <= best.d2) ? ring : best;
}

/**
 * What the probe knows of star k: its distance (dist50, from the decoded place), its 68 % interval (dist16 .. dist84, from the
 * relErr byte) and whether its uncertainty is known (the fourth colour byte, tiles.js putStar). The streak only when known.
 */
export function starFacts(stars, k) {
  const position = [stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]];
  const known = stars.colour[k * 4 + 3] > 0; const low = stars.range[k * 2]; const high = stars.range[k * 2 + 1];
  const distPc = Math.hypot(...position);
  return { k, position, distPc, known, magnitudeKnown: stars.absG[k] < 90, missing: missingOf(stars, k), relErr: known ? relErrOfRange(low) : null, streak: known ? selectionStreak(position, low, high) : null, dust: dustOf(stars, k) };
}
/**
 * COS-V2-08b: the dust of star k (the level format: stars.dust, 3 bytes per star) for the panel: { ag, flags, red } (red: its
 * intrinsic colour above the range of the Gaia law, from its BP-RP and A_G; null without BP-RP). null without dust data.
 */
export function dustOf(stars, k, { red = true } = {}) {
  if (!stars.dust) return null;
  const agByte = stars.dust[k * 3]; const flags = decodeDustFlags(stars.dust[k * 3 + 1]); const cb = stars.dust[k * 3 + 2];
  if (agByte === 255 && stars.dust[k * 3 + 1] === 255) return null; // not loaded (a record never has flags 255: "doubtful" needs a colour)
  const ag = decodeAg(agByte);
  // the fit of the law goes by the observed M_G (stars.dustRemoved: the arrays hold M_G - A_G)
  const obs = decodeLinear(cb, BYTE.bpRp); const absG = stars.absG[k] < 90 ? stars.absG[k] + (stars.dustRemoved && ag !== null ? ag : 0) : null;
  // only the panel needs it (a few hundred steps of the law): not for every star of a search
  const isRed = !red || obs === null || ag === null || !flags.outsideLaw ? null : intrinsicOf(obs, ag, absG).x0 > LAW.xMax;
  return { ag, flags, red: isRed };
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

/**
 * The lines of the box under a chosen star. nonGaia: its entry of the index (null for a Gaia star); sourceId: string or null;
 * incomplete: the app's record of what its Hipparcos values lack (COS-V2-07d, brightnessLine) or null.
 * COS-V2-07c: what is missing comes from facts.missing (the data of the star), one line each (MISSING_TEXT). Nothing is said about
 * variability: the sources of the app at hand (Hipparcos I/239 as downloaded) carry no variability indicator.
 */
export function describeStar(facts, { nonGaia = null, sourceId = null, incomplete = null } = {}) {
  const name = nonGaia ? `${nonGaia.mainId ?? nonGaia.key}${nonGaia.hip ? ` (HIP ${nonGaia.hip})` : ''}` : sourceId ? `Gaia DR4 ${sourceId}` : `Gaia DR4 star #${facts.k} (source_id not loaded)`;
  const lines = [name];
  const s = facts.streak;
  lines.push(s ? `distance ${facts.distPc.toFixed(1)} pc; 68 % interval ${s.nearPc.toFixed(1)} – ${s.farPc.toFixed(1)} pc (relative error ${(100 * facts.relErr).toFixed(1)} %)` : `distance ${facts.distPc.toFixed(1)} pc`);
  for (const m of facts.missing ?? []) lines.push(m === 'magnitude' ? (brightnessLine(incomplete) ?? MISSING_TEXT.magnitude) : MISSING_TEXT[m]);
  if (s) lines.push(nonGaia ? `The streak points to Earth: that is the line along which the distance was measured (${nonGaia.sourceName}, not Gaia).` : STREAK_EXPLANATION);
  if ((facts.missing ?? []).length) lines.push('Marked by a ring: nothing is invented for what is missing.');
  lines.push(...dustLines(facts.dust));
  return lines;
}

/**
 * COS-V2-07b: the ring is an annotation over the image (a 2D layer of the page, never in the accumulated light): a thin circle of
 * fixed contrast, always visible, the same on every star. COS-V2-07c: it marks a star with a measurement missing (missingOf).
 */
export const RING_ANNOTATION = Object.freeze({ radiusPx: 7, lineWidthPx: 1.5, colour: 'rgba(235, 238, 245, 0.95)' });
/**
 * Where the rings go: every drawn star (ranges) with a measurement missing, in front of the camera, inside the screen.
 * [{ k, key, missing, x, y }] in CSS px; key: the name of its nonGaia entry when it has one (optional, for the reports).
 * COS-V2-17b: a range with cut: true holds stars that are not drawn; keeps(k) says which are. stars.lacking (levels.js): the stars with something missing, already known.
 */
export function ringMarks({ stars, ranges, vp, width, height, nonGaia = null, keeps = null }) {
  const keyOf = new Map(); for (const e of nonGaia ?? []) keyOf.set(stars.blocks[e.block].first + e.index, e.key);
  const marks = [];
  const mark = (k, part) => {
    const missing = missingOf(stars, k); if (!missing.length || (part.cut && !keeps(k))) return;
    const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
    if (p && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) marks.push({ k, key: keyOf.get(k) ?? null, missing, x: p.x, y: p.y });
  };
  if (stars.lacking) { for (const k of stars.lacking) { const part = ranges.find((r) => k >= r.first && k < r.first + r.count); if (part) mark(k, part); } return marks.sort((a, b) => a.k - b.k); }
  for (const part of ranges) for (let k = part.first; k < part.first + part.count; k += 1) mark(k, part);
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

/**
 * COS-V2-08b, for the captures: of the drawn stars inside the screen (margin px), the brightest seen from `eye` whose dust has
 * A_G >= minAg and, if flag is given, that flag (decodeDustFlags: 'outsideLaw', 'colourUnknown', 'doubtful', 'nearerThanMap').
 * redOnly: of the stars outside the law's range, only those redder than it (outsideLaw also marks the bluer ones); the law is
 * inverted only for a star that would be the new brightest, so the search stays cheap.
 * { k, mag, x, y, ag } or null.
 */
export function brightestWithDust({ stars, ranges, vp, width, height, eye, minAg = 0.3, flag = null, redOnly = false, margin = 60 }) {
  let best = null;
  for (const part of ranges) {
    for (let k = part.first; k < part.first + part.count; k += 1) {
      const d = dustOf(stars, k, { red: false }); if (!d || d.ag === null || d.ag < minAg || (flag && !d.flags[flag])) continue;
      if (redOnly && !d.flags.outsideLaw) continue;
      const mag = apparentMag(stars, k, eye); if (best && mag >= best.mag) continue;
      if (redOnly && dustOf(stars, k).red !== true) continue;
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (!p || p.x < margin || p.x > width - margin || p.y < margin || p.y > height - margin) continue;
      best = { k, mag, x: p.x, y: p.y, ag: d.ag };
    }
  }
  return best;
}
