// COS-V2-02: the pure part of the WebGPU probe (no DOM, no three.js): the light of a streak, the stress copies, the statistics
// of the frame times and the budget at 60 frames per second. LAB ONLY: lab/cosmos-webgpu-probe.html is not linked from any page.

/** A stress copy is placed at most this far (pc, on each axis) from the star it copies. */
export const STRESS_SHIFT_PC = 2;
/** The sizes measured: the real set of 100 pc, then stress copies. */
export const STRESS_COUNTS = Object.freeze([1e6, 2e6, 5e6, 1e7]);
export const FRAME_60_MS = 1000 / 60;

/**
 * A star of today is a gaussian point of core c (px): its light on screen is peak x pi c^2. As a streak of length L (px), the
 * same profile around a segment (distance to the segment) holds peak' x (pi c^2 + sqrt(pi) c L). The factor peak' / peak keeps
 * the total light of the star: the light is spread evenly along its interval of distance.
 * COS-V2-03: eta, the light the soft edge keeps of the disc and of the line (ETA of probe-lod-math.js; 1 and 1: no edge), so the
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
