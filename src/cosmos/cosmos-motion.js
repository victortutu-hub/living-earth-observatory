// COS-06b: the stars in time, pure (no DOM, no three.js, no request). Reads assets/cosmos/cosmos-motion.bin (built by
// tools/build-cosmos.mjs), asked for only when the Time mode is first opened. Every star moves on a straight line from its
// OBSERVED place with its COMPUTED velocity (Gaia DR4, or Hipparcos with a published radial velocity): the places in time are
// PREDICTED. The galaxy's pull is ignored. COS-06h: a star with a proper motion and no measured radial velocity is moved across
// the sky only (its radial velocity taken as 0, its distance kept as today), dimmed; a star without a proper motion, or one whose
// radial velocity is probably wrong (faster than the escape speed), is not moved: it stays where it is today.
// The positions are moved on the GPU (cosmos-scene.js, uTime); here only for a few stars at a time (labels, the chosen star)
// and, on demand, for the whole set (picking, the brightest of a sky).
import { readColumn } from './cosmos-data.js';

const FORMAT = 'luminomorphism.cosmos-motion/1';
export const TIME = Object.freeze({
  maxYears: 2e6, warnYears: 1e5, // the range of the bar; beyond warnYears the warning is shown
  curve: 5, // the bar is not linear: years = max * (e^(curve |u|) - 1) / (e^curve - 1), so that the near past and future have room
  steps: 1000, // the slider: -steps .. steps
  speeds: Object.freeze([1000, 10000, 100000]), // years per second of playback
  stillLight: 0.3, // the light of the stars that do not move, in the Time mode (0 when they are hidden)
});
export const GALAXY_WARNING = "Straight-line motion: the galaxy's pull is ignored; uncertainty grows with time.";
export const NO_RV_TEXT = 'no radial velocity measured';
/** COS-06h: the legend of the stars moved across the sky only (the same sentence as counts.skyOnly.text of the data). */
export const SKY_ONLY_TEXT = 'No radial velocity measured: moved across the sky only, distance kept as today.';
// COS-06f: the stars moved faster than 400 km/s relative to the centre of the Galaxy, below its escape speed (counts.halo).
export const HALO_TEXT = "Very fast, but below the galaxy's escape speed: possible for a halo star; radial velocities of faint stars can be wrong.";
/** COS-06d: a published closest approach beside ours (encounter.published, from the data): "With the galaxy's pull included, ...". */
/** COS-06e: the escape-speed cut (counts.escape of the data): "Faster than the galaxy's escape speed (587 km/s, Piffl et al. 2014): ..." */
export const escapeText = (e) => (e ? `Faster than the galaxy's escape speed (${e.kmS} km/s, ${e.short}): almost certainly a catalogue error, so not moved.` : null);
export const publishedText = (p) => (p ? `With the galaxy's pull included, ${p.author} (${p.year}, ${p.data}) finds ${p.pc.toFixed(3)} pc.` : null);
const K = TIME.curve; const E = Math.exp(K) - 1;

/** The years of a place on the bar (u = -1 .. 1). */
export const barToYears = (u) => (Math.abs(u) >= 1 ? Math.sign(u) * TIME.maxYears : Math.sign(u) * TIME.maxYears * (Math.exp(K * Math.abs(u)) - 1) / E);
/** The place on the bar (-1 .. 1) of a time in years. */
export const yearsToBar = (years) => Math.sign(years) * Math.log(1 + (Math.min(TIME.maxYears, Math.abs(years)) / TIME.maxYears) * E) / K;

const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** A time as written: "now", "+12,300 years", "−1.28 million years" (a real minus sign). */
export function formatYears(years) {
  const a = Math.abs(years); const sign = years < 0 ? '−' : '+';
  if (a < 0.5) return 'now';
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(2)} million years`;
  const step = a >= 1e5 ? 1000 : a >= 1e4 ? 100 : a >= 1000 ? 10 : 1;
  return `${sign}${group(Math.round(a / step) * step)} years`;
}
/** The marks of the bar: [years, text]. */
export const TICKS = Object.freeze([[-2e6, '−2 Myr'], [-1e5, '−100 kyr'], [0, 'now'], [1e5, '+100 kyr'], [2e6, '+2 Myr']]); // far enough apart on the curved bar to never overlap

/**
 * The motions of the first `count` stars of stars-100pc.bin (count: the stars of the set loaded; the 25 pc set is its start).
 * -> { velocity (pc per million years, 3 per star), moving (1: moved in space; 2: COS-06h, across the sky only; 0: not moved),
 *      kindAt(i), speedErrorAt(i) (km/s or null), placeAt(...) }
 */
export function createCosmosMotion(meta, buffer, count) {
  if (meta.format !== FORMAT) throw new Error(`cosmos: format ${meta.format}, this reader needs ${FORMAT}`);
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length !== meta.bytes) throw new Error(`cosmos: ${bytes.length} bytes of motions, the schema says ${meta.bytes}`);
  const total = meta.count; const f = meta.fields; const unit = meta.model.units.kmPerSecondInPcPerMyr;
  const col = (k) => readColumn(bytes, { offset: meta.offsets[k], type: f[k].type }, total);
  const [vx, vy, vz] = ['vx', 'vy', 'vz'].map(col); const kind = col('kind'); const error = col('speedError');
  const n = Math.min(count, total);
  const moves = new Set(f.kind.moved ?? [2, 3, 4]); // COS-06e: kind 5 (faster than the escape speed) is not moved
  const escape = new Map((meta.counts?.escape?.stars ?? []).filter((s) => s.i < n).map((s) => [s.i, s]));
  const halo = new Map((meta.counts?.halo?.stars ?? []).filter((s) => s.i < n).map((s) => [s.i, s]));
  const skyOnly = new Set(f.kind.sky ?? []); // COS-06h: across the sky only
  const velocity = new Float32Array(n * 3); const moving = new Uint8Array(n); let moved = 0; let sky = 0;
  for (let i = 0; i < n; i += 1) {
    if (moves.has(kind[i])) { moving[i] = 1; moved += 1; } else if (skyOnly.has(kind[i])) { moving[i] = 2; sky += 1; } else continue; // not measured, or a radial velocity probably wrong: not moved
    velocity[i * 3] = vx[i] * unit; velocity[i * 3 + 1] = vy[i] * unit; velocity[i * 3 + 2] = vz[i] * unit; // km/s -> pc per million years
  }
  /** COS-06h: the direction of p, at the distance of today of star i (a star moved across the sky only). */
  const keep = (p, positions, i) => { const r = Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]) / Math.hypot(p[0], p[1], p[2]); return [p[0] * r, p[1] * r, p[2] * r]; };
  /** The place of star i (positions: the places of today, pc) after `years`. */
  const placeAt = (positions, i, years) => {
    const t = years / 1e6; const p = [positions[i * 3] + velocity[i * 3] * t, positions[i * 3 + 1] + velocity[i * 3 + 1] * t, positions[i * 3 + 2] + velocity[i * 3 + 2] * t];
    return moving[i] === 2 && t ? keep(p, positions, i) : p;
  };
  /** All the places after `years`, in a new array (on demand only: the picture is moved by the GPU). */
  const placesAt = (positions, years) => {
    const t = years / 1e6; const out = new Float32Array(n * 3); for (let k = 0; k < n * 3; k += 1) out[k] = positions[k] + velocity[k] * t;
    if (t) for (let i = 0; i < n; i += 1) if (moving[i] === 2) { const p = keep([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]], positions, i); out[i * 3] = p[0]; out[i * 3 + 1] = p[1]; out[i * 3 + 2] = p[2]; }
    return out;
  };
  return {
    count: n, velocity, moving, moved, sky, still: n - moved, fixed: n - moved - sky, // still: the stars dimmed (across the sky only, or not moved)
    kindAt: (i) => f.kind.values[kind[i]] ?? null,
    speedErrorAt: (i) => (error[i] === f.speedError.missing ? null : f.speedError.min * Math.exp(error[i] * f.speedError.logStep)),
    placeAt, placesAt, encounters: meta.encounters,
    /** COS-06d: the speed (km/s, relative to the Sun) of a star above the threshold of the data, or null. */
    /** COS-06f: { speedKmS, galactocentricKmS } of a star moved above 400 km/s (Galactocentric), below the escape speed, or null. */
    haloAt: (i) => halo.get(i) ?? null, haloBand: meta.counts?.halo ?? null,
    /** COS-06e: { speedKmS, galactocentricKmS } of a star faster than the escape speed (not moved), or null; the cut itself. */
    escapeAt: (i) => escape.get(i) ?? null, escapeCut: meta.counts?.escape ?? null,
  };
}
