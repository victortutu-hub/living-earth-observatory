// COS-V2-14: no star appears at once. Pure (no DOM, no three.js). NOT DEPLOYED (the engine of Living Cosmos v2).
//
// lod-math.js chooseLevels says for every cube how many of its stars are drawn one by one; the rest is their summed light, and the two always add up to
// the light of the cube. That number may jump from one frame to the next (the camera moves fast, a star nearer than expected must come out of
// the sum, records arrive). Here the drawn level p = j + f of a cube goes to the chosen one at most LEVELS_PER_S levels a second: a star comes
// out of the summed light, or goes back into it, over 1 / LEVELS_PER_S s. And a cube whose stars are still on their way is drawn with those it
// holds and the summed light of ALL the others (their light is in the index): nothing is missing, and they come out of it when they arrive.
export const LEVELS_PER_S = 5;
/** The most of a frame's time that counts: a frame held up (records arriving) must not make a step that is seen (LEVELS_PER_S x STEP_S < SUDDEN). */
export const STEP_S = 0.04;
/** A star whose weight changes by more than this between two frames appears (or goes) at once: counted (suddenStars). */
export const SUDDEN = 0.25;

/** The highest level a cube can be drawn at with the stars it holds: the last one whose stars are all loaded. */
export function loadedLevel(levels, loaded) { let m = 0; while (m < levels.length - 1 && levels[m + 1] <= loaded) m += 1; return m; }

/**
 * shown: Float64Array, a level per cube as drawn last (NaN: not in the view), changed here. choice: of chooseLevels, one per leaf; leaves: [{ count,
 * whole, block: { loaded }, summary: { levels } }]; summable(i, m): whether the summed light of cube i from level m on is known. seconds since the
 * last frame; snap: at once (a still picture, a capture). Returns { choice, stars, instances, gliding }.
 */
export function glide({ shown, choice, leaves, summable, seconds, snap = false, nearCount = 0 }) {
  const out = new Array(leaves.length); let stars = nearCount; let instances = nearCount; let gliding = false; const step = LEVELS_PER_S * Math.min(STEP_S, Math.max(0, seconds));
  for (let i = 0; i < leaves.length; i += 1) {
    const c = choice[i]; const leaf = leaves[i];
    if (!c.visible) { shown[i] = Number.NaN; out[i] = c; continue; }
    const L = leaf.summary.levels; const last = L.length - 1; let target = c.j + c.f; let p = target;
    if (!leaf.whole) { // a cube cut by the edge of a tier is always whole (its summed light cannot be split)
      if (leaf.block.loaded < leaf.count) { const m = loadedLevel(L, leaf.block.loaded); if (target > m && summable(i, m)) target = m; }
      p = target;
      if (!snap && !Number.isNaN(shown[i])) { const d = target - shown[i]; p = Math.abs(d) <= step ? target : shown[i] + Math.sign(d) * step; if (p !== target) gliding = true; }
      // a level under the first one that may be summed (protected stars) is not drawable: go on at it
      if (p < target && !summable(i, Math.floor(p))) p = target;
    }
    shown[i] = p; const j = Math.min(last, Math.floor(p)); const f = j === last ? 0 : p - j; const n = f > 0 ? L[j] + f * (L[j + 1] - L[j]) : L[j];
    out[i] = { j, f, visible: true, c: n }; stars += n; instances += f > 0 ? L[j + 1] : L[j];
  }
  return { choice: out, stars, instances, gliding };
}

/** The weight of star number n of a cube drawn as { count, kFull, fade }. */
const weightOf = (part, n) => (!part || n >= part.count ? 0 : n < part.kFull ? 1 : part.fade);
/**
 * The stars that appeared or went at once between two frames, from what was really drawn (lists of { first, count, kFull, fade }, one per cube):
 * those whose weight changed by more than SUDDEN, in the cubes drawn in both frames (a cube that comes into the view comes in from outside it).
 * on(k): whether star k is on the screen (only those are counted). Returns their number.
 */
export function suddenStars(before, after, on = () => true) {
  const was = new Map(before.map((p) => [p.first, p])); let n = 0;
  for (const b of after) {
    const a = was.get(b.first); if (!a) continue; const cuts = [...new Set([0, a.kFull, a.count, b.kFull, b.count])].filter((x) => x <= Math.max(a.count, b.count)).sort((x, y) => x - y);
    for (let i = 0; i + 1 < cuts.length; i += 1) if (Math.abs(weightOf(b, cuts[i]) - weightOf(a, cuts[i])) > SUDDEN) for (let k = cuts[i]; k < cuts[i + 1]; k += 1) if (on(b.first + k)) n += 1;
  }
  return n;
}
