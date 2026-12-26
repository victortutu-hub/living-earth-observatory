// COS-V2-02: the pure part of the WebGPU probe (no DOM, no three.js): the light of a streak, the stress copies, the statistics
// of the frame times and the budget at 60 frames per second. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10): lab/cosmos-webgpu-probe.html is not linked from any page.

/** A stress copy is placed at most this far (pc, on each axis) from the star it copies. */
export const STRESS_SHIFT_PC = 2;
/** The sizes measured: the real set of 100 pc, then stress copies. */
export const STRESS_COUNTS = Object.freeze([1e6, 2e6, 5e6, 1e7]);
export const FRAME_60_MS = 1000 / 60;

/**
 * A star of today is a gaussian point of core c (px): its light on screen is peak x pi c^2. As a streak of length L (px), the
 * same profile around a segment (distance to the segment) holds peak' x (pi c^2 + sqrt(pi) c L). The factor peak' / peak keeps
 * the total light of the star: the light is spread evenly along its interval of distance.
 * COS-V2-03: eta, the light the soft edge keeps of the disc and of the line (ETA of lod-math.js; 1 and 1: no edge), so the
 * light of the streak is that of the point with its edge, whatever the length.
 */
export function streakPeakScale(corePx, lengthPx, eta = { disc: 1, line: 1 }) {
  const disc = Math.PI * corePx * corePx * eta.disc;
  return disc / (disc + Math.sqrt(Math.PI) * corePx * Math.max(0, lengthPx) * eta.line);
}

/** The light of a streak summed over its pixels (the same profile as the shader, without the soft edge): to check the factor. */
export function streakLight({ peak, corePx, lengthPx, step = 0.25 }) {
  const scale = streakPeakScale(corePx, lengthPx); const reach = 6 * corePx; let sum = 0;
  for (let y = -reach; y <= reach; y += step) for (let x = -reach; x <= lengthPx + reach; x += step) {
    const dx = Math.max(0, -x, x - lengthPx); const d2 = (dx * dx + y * y) / (corePx * corePx);
    sum += peak * scale * Math.exp(-d2) * step * step;
  }
  return sum;
}

// ---- COS-V2-07: the stars soft after their certainty (the rule "predicted = diffuse"), in the probe.
/**
 * The one transition from the relative error of the distance (e = sigma_d / d, read from the relErr byte) to how much a star's
 * profile is widened (its spread g, x its core and its edge; its peak / g^2, so its light stays):
 *   e <= sharpBelow (0.05, the threshold of the app: parallax_over_error >= 20)  -> g = 1: a sharp point, as today;
 *   sharpBelow < e < fullAt (0.20)                                               -> g = 1 + (maxSpread - 1) S(t), t = (e - 0.05) / 0.15,
 *                                                                                    S(t) = 3 t^2 - 2 t^3 (smoothstep: continuous, flat at both ends);
 *   e >= fullAt                                                                  -> g = maxSpread.
 * COS-V2-07b: maxSpread 2.5 (was 4: a bright star at 4 x looked like a nebula), so g = 1 + 1.5 S(t).
 * The spread scales the whole profile, the same factor on the three channels: the colour of the star is kept.
 * A star whose uncertainty is unknown gets no spread, a star whose magnitude is unknown no light (certaintyStyle); either gets a
 * ring, an annotation over the image, not light (missingMeasurements, COS-V2-07c).
 */
export const CERTAINTY = Object.freeze({ sharpBelow: 0.05, fullAt: 0.2, maxSpread: 2.5 });
/** Plain numbers for certaintySpread (the shader passes its own node operations: the same formula, written once). */
export const NUMBER_OPS = Object.freeze({ sub: (a, b) => a - b, div: (a, b) => a / b, mul: (a, b) => a * b, add: (a, b) => a + b, clamp: (a, lo, hi) => Math.min(hi, Math.max(lo, a)) });
export function certaintySpread(e, k = NUMBER_OPS) {
  const { sharpBelow, fullAt, maxSpread } = CERTAINTY;
  const t = k.clamp(k.div(k.sub(e, sharpBelow), fullAt - sharpBelow), 0, 1);
  return k.add(1, k.mul(maxSpread - 1, k.mul(k.mul(t, t), k.sub(3, k.mul(2, t)))));
}
/** The relative error from the range attribute (dist16 / dist50 = 1 / (1 + e)). */
export const relErrOfRange = (rangeLow) => 1 / rangeLow - 1;
/**
 * COS-V2-07c: the ring means "a measurement is missing". The one rule: a star has a ring when at least one of these is missing —
 * its magnitude (G, or the app's existing conversion to G), the error of its distance. Returns the missing ones, in this order.
 */
export const MEASUREMENTS = Object.freeze(['magnitude', 'distanceUncertainty']);
export function missingMeasurements({ magnitudeKnown, uncertaintyKnown }) {
  const missing = [];
  if (!magnitudeKnown) missing.push('magnitude');
  if (!uncertaintyKnown) missing.push('distanceUncertainty');
  return missing;
}
/**
 * How the certainty drawing treats one star (the shader of streaks.js certaintyMaterial makes the same choice, written with
 * its node operations): its light only when its magnitude is known (COS-V2-07c: never a fixed stand-in light, for any star); a
 * spread only when the error of its distance is known; a ring (an annotation, not light) when a measurement is missing.
 */
export function certaintyStyle({ uncertaintyKnown, magnitudeKnown, relErr = 0 }) {
  const missing = missingMeasurements({ magnitudeKnown, uncertaintyKnown });
  return { spread: uncertaintyKnown ? certaintySpread(relErr) : 1, light: magnitudeKnown ? 'own' : 'none', ring: missing.length > 0, missing };
}

/** The drawn profile at r px of the centre, per unit of the star's colour: peak / g^2 x exp(-(r / gc)^2) x smoothstep(0, 0.3, 1 - r / gR). */
export function profileAt({ peak = 1, core, radius, spread = 1 }, r) {
  const c = core * spread; const R = radius * spread; const x = 1 - r / R; if (x <= 0) return 0;
  const t = Math.min(1, x / 0.3);
  return (peak / (spread * spread)) * Math.exp(-((r / c) ** 2)) * t * t * (3 - 2 * t);
}
/**
 * The light of a star's drawn profile summed over the screen (numerically, rings of width `step` px), as the fragment of the
 * probe draws it (profileAt). To check that the spread neither adds nor removes light.
 */
export function profileLight({ peak = 1, core, radius, spread = 1, step = 0.002 }) {
  let sum = 0;
  for (let r = step / 2; r < radius * spread; r += step) sum += profileAt({ peak, core, radius, spread }, r) * 2 * Math.PI * r * step;
  return sum;
}
/**
 * The streak of a chosen star: from dist16 to dist84 on the line from the Sun through the star (the 68 % interval of its parallax,
 * 1000 / (parallax + error) .. 1000 / (parallax - error), as drawn by today's streaks), not lengthened. position: its dist50 place.
 */
export function selectionStreak(position, rangeLow, rangeHigh) {
  const d = Math.hypot(...position);
  return { near: position.map((v) => v * rangeLow), far: position.map((v) => v * rangeHigh), nearPc: d * rangeLow, farPc: d * rangeHigh, lengthPc: d * (rangeHigh - rangeLow) };
}

/** A small deterministic generator (mulberry32): the same stress test on every run. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * STRESS TEST, NOT DATA: `total` instances made of the real stars repeated in order, each copy moved by a random shift of at
 * most STRESS_SHIFT_PC on each axis (the first `real.count` are the real stars, unmoved). Only to measure the budget.
 * real: { count, position: Float32Array(3n), range: Float32Array(2n), colour: Uint8Array(4n), absG: Float32Array(n) }.
 */
export function stressInstances(real, total, seed = 2026) {
  const n = real.count; const rnd = prng(seed);
  const out = { count: total, position: new Float32Array(total * 3), range: new Float32Array(total * 2), colour: new Uint8Array(total * 4), absG: new Float32Array(total), stress: total > n };
  for (let k = 0; k < total; k += 1) {
    const i = k % n; const moved = k >= n;
    for (let a = 0; a < 3; a += 1) out.position[k * 3 + a] = real.position[i * 3 + a] + (moved ? (rnd() * 2 - 1) * STRESS_SHIFT_PC : 0);
    out.range[k * 2] = real.range[i * 2]; out.range[k * 2 + 1] = real.range[i * 2 + 1];
    for (let a = 0; a < 4; a += 1) out.colour[k * 4 + a] = real.colour[i * 4 + a];
    out.absG[k] = real.absG[i];
  }
  return out;
}

/** Median, 95th percentile and mean of a list of times (ms); null for an empty list. */
export function frameStats(samples) {
  const xs = samples.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return null;
  const at = (q) => { const p = q * (xs.length - 1); const i = Math.floor(p); return xs[i] + (xs[Math.min(i + 1, xs.length - 1)] - xs[i]) * (p - i); };
  return { n: xs.length, median: at(0.5), p95: at(0.95), mean: xs.reduce((s, x) => s + x, 0) / xs.length };
}

/**
 * How many stars fit in `ms` per frame, read from measured points [{ count, ms }] (linear between two points, and beyond the
 * last point only if the time grows with the count; null when even the smallest count is over the budget).
 */
export function budgetAt(points, ms = FRAME_60_MS) {
  const p = points.filter((x) => Number.isFinite(x.ms)).sort((a, b) => a.count - b.count);
  if (!p.length || p[0].ms > ms) return null;
  for (let i = 1; i < p.length; i += 1) if (p[i].ms > ms) return { count: Math.round(p[i - 1].count + ((ms - p[i - 1].ms) / (p[i].ms - p[i - 1].ms)) * (p[i].count - p[i - 1].count)), within: true };
  const last = p[p.length - 1]; const prev = p[p.length - 2];
  if (!prev || last.ms <= prev.ms) return { count: last.count, within: false, note: 'every size measured fits' };
  return { count: Math.round(last.count + ((ms - last.ms) / (last.ms - prev.ms)) * (last.count - prev.count)), within: false, note: 'extrapolated beyond the largest size measured' };
}
