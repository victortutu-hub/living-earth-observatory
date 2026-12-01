// LOT 51: predicted aligned error (PAE) of an AlphaFold DB model (pure functions, tested in tests/protein-lot51.test.js).
// PAE(i, j) = expected position error (Å) at residue j when the predicted and true structures are aligned on residue i
// (AlphaFold DB file: predicted_aligned_error[i][j]; i = aligned residue = map row, j = scored residue = map column).
// The matrix is not symmetric. It is a model output (provenance: prediction), not experimental evidence.
// Indices are 0-based model positions; the AlphaFold DB F1 models number their residues 1..N contiguously, and the app
// refuses a PAE whose N differs from the model (pae-unavailable).

export const PAE_PROVENANCE_TEXT = "PAE is AlphaFold's expected position error between residue pairs, not experimental evidence.";
export const PAE_SCALE_MAX = 30; // Å: the AlphaFold DB plot range; larger values share the end colour
/** A region's "to the rest" mean is shown only when the rest has at least this many residues (fewer = too noisy). */
export const MIN_REST_RESIDUES = 10;

// The AlphaFold DB PAE palette (Greens: dark = low error -> white = high error, 0-30 Å). Checked in LOT 51 against the
// 220 colours of the AlphaFold DB PAE image of P69905: largest RGB distance 2.4.
export const PAE_STOPS = Object.freeze([
  [0, [0, 68, 27]], [3.75, [0, 109, 44]], [7.5, [35, 139, 69]], [11.25, [65, 171, 93]], [15, [116, 196, 118]],
  [18.75, [161, 217, 155]], [22.5, [199, 233, 192]], [26.25, [229, 245, 224]], [30, [247, 252, 245]],
].map(([v, c]) => Object.freeze([v, Object.freeze(c)])));
// The 3D mode only (stylisation, declared): the same ramp with its dark end lifted, so a low error reads against the
// dark background; the map keeps the exact palette.
export const PAE_STOPS_3D = Object.freeze([
  [0, [46, 160, 88]], [7.5, [86, 190, 110]], [15, [140, 212, 140]], [22.5, [205, 236, 198]], [30, [247, 252, 245]],
].map(([v, c]) => Object.freeze([v, Object.freeze(c)])));

function ramp(stops, value) {
  const v = Math.min(PAE_SCALE_MAX, Math.max(0, Number(value) || 0));
  for (let k = 1; k < stops.length; k++) {
    const [v1, c1] = stops[k];
    if (v <= v1) {
      const [v0, c0] = stops[k - 1]; const t = (v - v0) / (v1 - v0);
      return [0, 1, 2].map((ch) => Math.round(c0[ch] + (c1[ch] - c0[ch]) * t));
    }
  }
  return [...stops.at(-1)[1]];
}
/** [r, g, b] 0-255 of the map palette for a PAE value (Å). */
export const paeColor = (value) => ramp(PAE_STOPS, value);
/** 0xRRGGBB of the lifted 3D ramp for a PAE value (Å). */
export function paeColor3d(value) { const [r, g, b] = ramp(PAE_STOPS_3D, value); return (r << 16) | (g << 8) | b; }
/** CSS gradient of a ramp (legends). */
export const paeGradient = (stops = PAE_STOPS) => `linear-gradient(to right, ${stops.map(([v, c]) => `rgb(${c.join(',')}) ${((v / PAE_SCALE_MAX) * 100).toFixed(1)}%`).join(', ')})`;

// Stored as Å × 4 in a byte (0.25 Å steps, up to 63.75 Å): the AlphaFold DB v6 files hold whole Å up to 32
// (P04637 reaches 32, which Å × 8 could not hold in a byte).
export const PAE_SCALE = 4;

/** The AlphaFold DB PAE JSON -> { n, values: Uint8Array (row-major i * n + j, Å × PAE_SCALE), maxPae }. */
export function parsePae(text) {
  const json = JSON.parse(text);
  const entry = Array.isArray(json) ? json[0] : json;
  const m = entry?.predicted_aligned_error;
  if (!Array.isArray(m) || !m.length || m.some((row) => !Array.isArray(row) || row.length !== m.length)) {
    throw new Error('PAE file without a square predicted_aligned_error matrix.');
  }
  const n = m.length; const values = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) {
    const row = m[i];
    for (let j = 0; j < n; j++) {
      const v = Number(row[j]);
      if (!Number.isFinite(v)) throw new Error(`PAE value at ${i + 1},${j + 1} is not a number.`);
      values[i * n + j] = Math.min(255, Math.max(0, Math.round(v * PAE_SCALE)));
    }
  }
  return { n, values, maxPae: Number(entry.max_predicted_aligned_error) || null };
}

/** PAE (Å) aligned on residue position i (0-based), scored at j. */
export const paeAt = (pae, i, j) => pae.values[i * pae.n + j] / PAE_SCALE;

/** [a, b] 0-based inclusive positions of a 1-based residue range, clamped to the matrix. */
export function positionRange(pae, start, end) {
  return [Math.max(0, Math.min(start, end) - 1), Math.min(pae.n - 1, Math.max(start, end) - 1)];
}

/**
 * Mean PAE of a residue range [start, end] (1-based):
 *  within  = over ordered pairs i != j both inside; null below 2 residues;
 *  toRest  = over i inside, j outside, of (PAE(i, j) + PAE(j, i)) / 2 (both alignment directions); null when the rest
 *            has fewer than MIN_REST_RESIDUES residues (restTooSmall true);
 *  residues / rest = the residue counts.
 */
export function regionStats(pae, start, end, { minRest = MIN_REST_RESIDUES } = {}) {
  const [a, b] = positionRange(pae, start, end);
  const residues = b - a + 1; const rest = pae.n - residues;
  let within = 0; let nw = 0; let toRest = 0; let nr = 0;
  for (let i = a; i <= b; i++) {
    for (let j = 0; j < pae.n; j++) {
      if (j >= a && j <= b) { if (i !== j) { within += paeAt(pae, i, j); nw++; } } else { toRest += (paeAt(pae, i, j) + paeAt(pae, j, i)) / 2; nr++; }
    }
  }
  return {
    residues, rest,
    within: residues >= 2 && nw ? within / nw : null,
    toRest: rest >= minRest && nr ? toRest / nr : null,
    restTooSmall: rest < minRest,
  };
}

/** Per residue position j: mean over i in the region of PAE(i, j) = the error at j when aligned on the region. */
export function relativeToRegion(pae, start, end) {
  const [a, b] = positionRange(pae, start, end);
  const out = new Float32Array(pae.n);
  for (let j = 0; j < pae.n; j++) { let s = 0; for (let i = a; i <= b; i++) s += paeAt(pae, i, j); out[j] = s / (b - a + 1); }
  return out;
}

/** Mean PAE of a map rectangle: aligned rows i0..i1 x scored columns j0..j1 (1-based, either order). */
export function rectMean(pae, i0, i1, j0, j1) {
  const [a, b] = positionRange(pae, i0, i1); const [c, d] = positionRange(pae, j0, j1);
  let s = 0; for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) s += paeAt(pae, i, j);
  return s / ((b - a + 1) * (d - c + 1));
}

/** RGBA pixels of the N×N map (row i = aligned residue i, top to bottom; column j = scored residue j). */
export function paeImage(pae) {
  const lut = Array.from({ length: 256 }, (_, k) => paeColor(k / PAE_SCALE));
  const px = new Uint8ClampedArray(pae.n * pae.n * 4);
  for (let k = 0; k < pae.n * pae.n; k++) { const c = lut[pae.values[k]]; px[k * 4] = c[0]; px[k * 4 + 1] = c[1]; px[k * 4 + 2] = c[2]; px[k * 4 + 3] = 255; }
  return px;
}

/** The text of a region's PAE values on an annotation. */
export function regionStatsText(stats) {
  const within = stats.within === null ? 'within n/a (1 residue)' : `within ${stats.within.toFixed(1)} Å`;
  const rest = stats.restTooSmall ? `rest too small (${stats.rest} residue${stats.rest === 1 ? '' : 's'})` : `to the rest (${stats.rest} residues) ${stats.toRest.toFixed(1)} Å`;
  return `PAE ${within} · ${rest}`;
}
