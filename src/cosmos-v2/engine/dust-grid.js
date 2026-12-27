// COS-V2-09: the dust as a volume — the extinction along the line from the camera to a star, through a Cartesian grid of the
// Edenhofer et al. 2024 map (its posterior mean, resampled by tools/cosmos_dust/grid.py: A0 per pc, the cube [-300, 300] pc around
// the Sun, Galactic axes as the tiles). Pure (no DOM, no three.js): the probe (CPU side: the summed light, the checks), the shader
// (streaks.js does the same steps in TSL) and the tools use the same code. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// The integral: the segment camera -> star, clipped to the cube (outside it the grid holds no dust: from a camera beyond 300 pc the
// dust between the camera and the cube is not counted), cut into STEPS equal parts, the density read in the middle of each
// (trilinear, as the GPU's linear filter with clamp-to-edge), times the length of a part. The A0 found gives A_G and the reddening by
// the Gaia EDR3 law (dust.js kExt, tangent above 2.5) at the star's intrinsic colour, as COS-V2-08b.
import { LAW, kExt } from './dust.js';

export const GRID_FORMAT = 'luminomorphism.cosmos-dust-grid/1';
export const GRID_HALF = 300;
/** The grid the probe loads (tmp/cos-v2-09/grid/grid-<GRID_SIZE>.f16.bin) and the steps of the camera-star integral in the shader,
 * chosen by tools/cosmos-dust-grid-compare.mjs (docs/cosmos-dust-validation.md, COS-V2-09). */
export const GRID_SIZE = 192;
export const STEPS = 48;
/**
 * Whether the legend still calls the camera line an approximation: true while the grid's A_G from near the Sun differs from COS-V2-08b
 * by 0.02 mag or more at p99 (the rule of COS-V2-09; the measured value is in docs/cosmos-dust-validation.md).
 */
export const CAMERA_PATH_APPROXIMATE = true;
/**
 * COS-V2-09c: the typical error of the camera line in plain words, for the legend: the median and p99 of |A_G - the map| over the
 * sweep of camera places (tools/cosmos-dust-method-sweep.mjs, the blended method; docs/cosmos-dust-validation.md, COS-V2-09c).
 */
export const CAMERA_PATH_ERROR_WORDS = 'typically within 0.01 mag, 1 star in 100 off by up to 0.25 mag';

const HALF_BITS = new Float32Array(1);
const HALF_U32 = new Uint32Array(HALF_BITS.buffer);
/** IEEE half float (16 bits) -> number. */
export function fromHalf(h) {
  const s = h & 0x8000 ? -1 : 1; const e = (h >> 10) & 0x1f; const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? Number.NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}
/** number -> IEEE half float bits (round to nearest even), for tests and the GPU upload of a float grid. */
export function toHalf(v) {
  HALF_BITS[0] = v; const x = HALF_U32[0];
  const sign = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15; let m = x & 0x7fffff;
  if (e >= 31) return sign | 0x7c00;
  if (e <= 0) { if (e < -10) return sign; m |= 0x800000; const shift = 14 - e; let h = m >> shift; const rest = m & ((1 << shift) - 1); const halfway = 1 << (shift - 1); if (rest > halfway || (rest === halfway && (h & 1))) h += 1; return sign | h; }
  let h = (e << 10) | (m >> 13); const rest = m & 0x1fff; if (rest > 0x1000 || (rest === 0x1000 && (h & 1))) h += 1;
  return sign | h;
}

/**
 * The grid's densities (A0 per pc, Float32Array n^3, x fastest) from one encoding of grid.py (meta: grid-<n>.json; kind 'f32',
 * 'f16', 'u8sqrt', 'u8log'; bytes: the file's ArrayBuffer or Uint8Array).
 */
export function decodeGrid(meta, kind, bytes) {
  const n = meta.n; const count = n * n * n; const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const expected = { f32: 4, f16: 2, u8sqrt: 1, u8log: 1 }[kind] * count;
  if (u8.byteLength !== expected) throw new Error(`dust grid ${n}^3 ${kind}: ${u8.byteLength} bytes, expected ${expected}`);
  const out = new Float32Array(count); const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (kind === 'f32') for (let i = 0; i < count; i += 1) out[i] = view.getFloat32(4 * i, true);
  else if (kind === 'f16') for (let i = 0; i < count; i += 1) out[i] = fromHalf(view.getUint16(2 * i, true));
  else if (kind === 'u8sqrt') { const v = meta.encodings.u8sqrt.vmax; for (let i = 0; i < count; i += 1) out[i] = v * (u8[i] / 255) ** 2; }
  else if (kind === 'u8log') { const { vmax, vmin } = meta.encodings.u8log; const k = Math.log(vmax / vmin) / 254; for (let i = 0; i < count; i += 1) out[i] = u8[i] === 0 ? 0 : vmin * Math.exp((u8[i] - 1) * k); }
  else throw new Error(`dust grid: no encoding "${kind}"`);
  return out;
}

/** A grid object: { n, half, size (pc per voxel), data (Float32Array) }. */
export const makeGrid = (n, data, half = GRID_HALF) => ({ n, half, size: (2 * half) / n, data });

/** The density at (x, y, z) pc: trilinear between voxel centres, held at the outer centres inside the cube (clamp-to-edge); 0 outside. */
export function sampleGrid(g, x, y, z) {
  const { n, half, size, data } = g;
  if (x < -half || x > half || y < -half || y > half || z < -half || z > half) return 0;
  const fx = Math.min(n - 1, Math.max(0, (x + half) / size - 0.5)); const fy = Math.min(n - 1, Math.max(0, (y + half) / size - 0.5)); const fz = Math.min(n - 1, Math.max(0, (z + half) / size - 0.5));
  const ix = Math.min(n - 2, Math.floor(fx)); const iy = Math.min(n - 2, Math.floor(fy)); const iz = Math.min(n - 2, Math.floor(fz));
  const tx = fx - ix; const ty = fy - iy; const tz = fz - iz;
  const i = ix + n * (iy + n * iz); const sy = n; const sz = n * n;
  const c00 = data[i] + (data[i + 1] - data[i]) * tx; const c10 = data[i + sy] + (data[i + sy + 1] - data[i + sy]) * tx;
  const c01 = data[i + sz] + (data[i + sz + 1] - data[i + sz]) * tx; const c11 = data[i + sy + sz] + (data[i + sy + sz + 1] - data[i + sy + sz]) * tx;
  const c0 = c00 + (c10 - c00) * ty; const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

/** The part [t0, t1] of the segment a + t (b - a), t in [0, 1], inside the cube [-half, half]^3; null when it misses the cube. */
export function clipSegment(a, b, half = GRID_HALF) {
  let t0 = 0; let t1 = 1;
  for (let k = 0; k < 3; k += 1) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-12) { if (a[k] < -half || a[k] > half) return null; continue; }
    let u = (-half - a[k]) / d; let v = (half - a[k]) / d; if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** A0 from a to b (pc) through the grid: the clipped segment in `steps` equal parts, the density in the middle of each (the shader's rule). */
export function integrateA0(g, a, b, steps = STEPS) {
  const c = clipSegment(a, b, g.half); if (!c) return 0;
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const dz = b[2] - a[2]; const len = Math.hypot(dx, dy, dz) * (c[1] - c[0]);
  if (!(len > 0)) return 0;
  let s = 0;
  for (let k = 0; k < steps; k += 1) { const t = c[0] + ((k + 0.5) / steps) * (c[1] - c[0]); s += sampleGrid(g, a[0] + t * dx, a[1] + t * dy, a[2] + t * dz); }
  return (s * len) / steps;
}

/**
 * COS-V2-09b: the steps of a segment, proportional to its length inside the cube: one part per `stepVoxels` voxel, at least 1, at most
 * `maxSteps` (STEPS, the count of COS-V2-09: a line longer than STEPS x stepVoxels voxels keeps the step of COS-V2-09).
 */
export const STEP_VOXELS = 1;
export function stepsFor(g, a, b, maxSteps = STEPS, stepVoxels = STEP_VOXELS) {
  const c = clipSegment(a, b, g.half); if (!c) return 0;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (c[1] - c[0]);
  return Math.min(maxSteps, Math.max(1, Math.ceil(len / (stepVoxels * g.size))));
}
/** A0 from a to b with the proportional steps (the shader's rule of COS-V2-09b). */
export const integrateA0Path = (g, a, b, maxSteps = STEPS, stepVoxels = STEP_VOXELS) => integrateA0(g, a, b, Math.max(1, stepsFor(g, a, b, maxSteps, stepVoxels)));

/**
 * COS-V2-09b, the differential correction of a star's dust: the exact A_G and E(BP-RP) of the Sun-star line (COS-V2-08b, from the map
 * by dustmaps' own steps) plus what the grid says changes when the line starts at the camera instead of the Sun:
 *   A_G = A_G(08b) + [A_G(grid, camera -> star) - A_G(grid, Sun -> star)], the same for E, at the star's intrinsic colour and fit.
 * With the camera at the Sun the bracket is exactly 0 (the same integral twice): the result is 08b's, bit for bit.
 * COS-V2-09c: w, the weight of the correction (methodWeight: 1 near the Sun, 0 far away), blends it with the plain grid of COS-V2-09:
 *   A_G = w A_G(08b) + [A_G(grid, camera -> star) - w A_G(grid, Sun -> star)]
 * w = 1: the correction above (the same sums: 1 x a = a exactly); w = 0: the grid alone, A_G(grid, camera -> star) exactly.
 * A value below 0 (the grid's Sun line holds more dust than 08b's, and the camera's line less) is CLIPPED TO 0, and said so: clipped
 * (true when A_G or E was below 0 before the clip), agRaw / eRaw (before it).
 */
export function correctedDust(ag08b, e08b, x0, a0Camera, a0Sun, top, w = 1) {
  const agRaw = w * ag08b + (agAt(x0, a0Camera, top) - w * agAt(x0, a0Sun, top));
  const eRaw = w * e08b + (reddeningAt(x0, a0Camera, top) - w * reddeningAt(x0, a0Sun, top));
  // CLIP (COS-V2-09b): no negative extinction or reddening; counted by the callers (tools/cosmos-dust-camera-compare.mjs, the probe).
  return { ag: Math.max(0, agRaw), e: Math.max(0, eRaw), clipped: agRaw < 0 || eRaw < 0, agRaw, eRaw };
}

/**
 * COS-V2-09c: which method where. The correction (09b) is exact at the Sun and better near it; far away the two grid lines (camera
 * and Sun) cross different voxels, their errors add, and the plain grid (09) is better. The weight of the correction falls from 1 to 0
 * between METHOD_NEAR_PC and METHOD_FAR_PC of distance between the camera and the Sun, smoothly (smoothstep: no jump, no kink at the
 * ends). The two distances come from the measured crossing of the two errors (tools/cosmos-dust-method-sweep.mjs,
 * docs/cosmos-dust-validation.md, COS-V2-09c), not from a picture.
 */
export const METHOD_NEAR_PC = 5;
export const METHOD_FAR_PC = 10;
export function methodWeight(camera, near = METHOD_NEAR_PC, far = METHOD_FAR_PC) {
  const d = Math.hypot(camera[0], camera[1], camera[2]);
  if (d <= near) return 1; if (d >= far) return 0;
  const t = (d - near) / (far - near); return 1 - t * t * (3 - 2 * t);
}

/**
 * COS-V2-09b: the dust of the stars is computed again only when the camera has moved by more than MOVE_VOXELS of a voxel since the last
 * computation (or when the stars drawn change); in between the last result is drawn. 0.25 voxel = 0.78 pc for the 192^3 grid.
 */
export const MOVE_VOXELS = 0.25;
export const movedEnough = (last, now, g, share = MOVE_VOXELS) => !last || Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]) > share * g.size;
/**
 * COS-V2-09b: when the camera pass of the dust is due. move(position, on) before a choice: due when the camera moved by more than
 * `share` of a voxel since the last pass (then `camera` becomes the new place, the pass is computed from there; returns true);
 * drawn(ranges, on) after it (ranges: [first, count] of the star arrays drawn): due when they changed. Nothing is due while the dust is
 * off. take(): true when a pass is due (and clears it). force(): due again (the Sun pass of new stars ran).
 */
export function createDustSchedule(g, share = MOVE_VOXELS) {
  let camera = null; let key = ''; let ranges = []; let due = false;
  return {
    move(position, on = true) {
      if (!on || !movedEnough(camera, position, g, share)) return false;
      camera = position.slice(); due = true; return true;
    },
    drawn(list, on = true) {
      const k = list.map((r) => `${r[0]}:${r[1]}`).join(',');
      if (k !== key) { key = k; ranges = list; if (on) due = true; }
    },
    get due() { return due; },
    take() { const d = due && camera !== null; due = false; return d; },
    force() { due = true; },
    /** COS-V2-14: the next move() computes the dust from its exact place, however near the last one (a filmed frame must not depend on the frames before). */
    forget() { camera = null; },
    get camera() { return camera; },
    get ranges() { return ranges; },
  };
}

/**
 * COS-V2-09c: the grid lines of the summed light (camera -> octant centre, Sun -> octant centre), redone in turns. integrate(from, to):
 * the A0 of a line (integrateA0Path). After moved() (the dust camera moved: a new generation) a camera line of an earlier generation is
 * integrated again only while the frame's budget lasts (perFrame lines from beginFrame()); past it the old value is returned (stale,
 * counted, its leaf noted in staleLeaves). A line never computed is computed at once (first; nothing older to show). The Sun lines do
 * not depend on the camera: once per place. touched: the leaves with a line redone in this frame.
 */
/** COS-V2-14: the caches of the lines are arrays by key ((leaf x 64 + level) x 8 + octant), quicker to read than a Map while the camera moves; more than 512 leaves only make them grow. */
export const LINE_KEYS = 512 * 64 * 8;
export function createLineCache(integrate, perFrame) {
  let gen = 0; let budget = 0;
  const camera = new Array(LINE_KEYS); const sun = new Array(LINE_KEYS); const touched = new Set(); const staleLeaves = new Set();
  const stats = { refreshed: 0, stale: 0, first: 0 };
  const line = (cache, key, from, x, y, z, leaf, budgeted) => {
    const hit = cache[key]; const same = hit && hit.x === x && hit.y === y && hit.z === z;
    if (same && (!budgeted || hit.gen === gen)) return hit.v;
    if (same && budget <= 0) { stats.stale += 1; staleLeaves.add(leaf); return hit.v; } // its turn comes in a later frame
    if (same) { budget -= 1; stats.refreshed += 1; } else if (budgeted) stats.first += 1;
    const v = integrate(from, [x, y, z]); cache[key] = { x, y, z, v, gen };
    if (budgeted) touched.add(leaf);
    return v;
  };
  return {
    moved() { gen += 1; },
    beginFrame() { budget = perFrame; touched.clear(); staleLeaves.clear(); stats.stale = 0; },
    camera: (key, from, x, y, z, leaf) => line(camera, key, from, x, y, z, leaf, true),
    sun: (key, x, y, z, leaf) => line(sun, key, [0, 0, 0], x, y, z, leaf, false),
    get gen() { return gen; }, get budget() { return budget; },
    touched, staleLeaves, stats,
  };
}

/**
 * COS-V2-09b: the part [t0, t1] (t >= 0) of the ray a + t dir (dir of unit length) inside the sphere of radius `radius` around the Sun,
 * or null when it misses it: the same formula as the density view's shader (dust-gpu.js densityMesh), for the checks.
 */
export function raySphere(a, dir, radius) {
  const b = a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2]; const disc = b * b - (a[0] * a[0] + a[1] * a[1] + a[2] * a[2] - radius * radius);
  if (!(disc > 0)) return null;
  const root = Math.sqrt(disc); const t1 = -b + root; if (t1 <= 0) return null;
  return [Math.max(-b - root, 0), t1];
}

/** The same integral, finely (parts of at most `voxelShare` of a voxel): the reference for the steps of the shader. */
export function integrateA0Fine(g, a, b, voxelShare = 0.25) {
  const c = clipSegment(a, b, g.half); if (!c) return 0;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (c[1] - c[0]);
  return integrateA0(g, a, b, Math.max(1, Math.ceil(len / (voxelShare * g.size))));
}

/**
 * The typical intrinsic colour for an M_G (a star without BP-RP), from the Mamajek dwarf rows the app already ships
 * (cosmos-meta.json temperature.relation.points: [Bp-Rp, Teff, M_G]), as tools/cosmos_dust/colour_domain.py TypicalColour: the rows
 * where M_G grows, linear between them, held at the end rows.
 */
export function typicalColourOf(points) {
  const rows = []; let top = -Infinity;
  for (const [bpRp, , absG] of points) { if (absG > top) { rows.push([absG, bpRp]); top = absG; } }
  return (absG) => {
    if (absG <= rows[0][0]) return rows[0][1];
    if (absG >= rows[rows.length - 1][0]) return rows[rows.length - 1][1];
    let i = 1; while (rows[i][0] < absG) i += 1;
    const [m0, c0] = rows[i - 1]; const [m1, c1] = rows[i]; return c0 + ((absG - m0) / (m1 - m0)) * (c1 - c0);
  };
}

const fit = (top) => (top ? LAW.HRDTop : LAW.MainSequence);
/** A_G at intrinsic colour x0 for A0 (top: the HRDTop fit, the observed M_G below 5). */
export const agAt = (x0, a0, top) => (a0 > 0 ? kExt(fit(top).kG, x0, a0) * a0 : 0);
/** The reddening E(BP-RP) at intrinsic colour x0 for A0: (k_BP - k_RP) A0, the same law. */
export const reddeningAt = (x0, a0, top) => (a0 > 0 ? (kExt(fit(top).kBP, x0, a0) - kExt(fit(top).kRP, x0, a0)) * a0 : 0);

/**
 * The colour table of the shader: linear sRGB at every BP-RP byte centre (tiles.js BYTE.bpRp: -0.6 + 0.028 b, b = 0 .. 254),
 * read between the centres (held at the ends): the reddened colour of a star is colourAt(x0 + E(BP-RP)).
 */
export function colourTable(colourOf, min = -0.6, step = 0.028, count = 255) {
  const rgb = new Float32Array(count * 3);
  for (let b = 0; b < count; b += 1) { const c = colourOf(min + b * step); for (let k = 0; k < 3; k += 1) rgb[b * 3 + k] = Math.min(1, Math.max(0, c[k])); }
  // the blue share b / (r + g + b) of every entry, and the longest run of entries where it falls (bluer stars first: the range of the
  // colour relation; outside it the colour is neutral): there a colour is found by its blue share (nearestColour)
  const blue = Float32Array.from({ length: count }, (_, b) => { const s = rgb[b * 3] + rgb[b * 3 + 1] + rgb[b * 3 + 2]; return s > 0 ? rgb[b * 3 + 2] / s : Number.NaN; });
  let run = [0, 0]; let start = 0;
  for (let b = 1; b <= count; b += 1) {
    if (b === count || !(blue[b] < blue[b - 1])) { if (b - 1 - start > run[1] - run[0]) run = [start, b - 1]; start = b; }
  }
  return { rgb, min, step, count, blue, run, falling: run[1] - run[0] >= 2 };
}
export function colourAt(table, x, out = [0, 0, 0]) {
  const f = Math.min(table.count - 1, Math.max(0, (x - table.min) / table.step)); const i = Math.min(table.count - 2, Math.floor(f)); const t = f - i;
  for (let k = 0; k < 3; k += 1) out[k] = table.rgb[i * 3 + k] + (table.rgb[(i + 1) * 3 + k] - table.rgb[i * 3 + k]) * t;
  return out;
}
/**
 * The BP-RP whose colour matches rgb: the colour of a summed light, to redden it. Where the blue share falls along the table (table.run:
 * the colours of the stars), the BP-RP where the table has the blue share of rgb, between entries (bisection), held at the ends of the
 * run; otherwise the entry whose normalised colour is nearest.
 */
export function nearestColour(table, rgb) {
  const sum = rgb[0] + rgb[1] + rgb[2]; if (!(sum > 0)) return null;
  if (table.falling) {
    const q = rgb[2] / sum; const { blue } = table; const [a, z] = table.run;
    if (q >= blue[a]) return table.min + a * table.step;
    if (q <= blue[z]) return table.min + z * table.step;
    let lo = a; let hi = z; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (blue[mid] >= q) lo = mid; else hi = mid; }
    const t = blue[lo] === blue[hi] ? 0 : (blue[lo] - q) / (blue[lo] - blue[hi]);
    return table.min + (lo + t) * table.step;
  }
  const n = Math.hypot(rgb[0], rgb[1], rgb[2]);
  let best = 0; let bestD = Infinity;
  for (let b = 0; b < table.count; b += 1) {
    const r = table.rgb[b * 3]; const g = table.rgb[b * 3 + 1]; const bl = table.rgb[b * 3 + 2]; const m = Math.hypot(r, g, bl); if (!(m > 0)) continue;
    const d = (r / m - rgb[0] / n) ** 2 + (g / m - rgb[1] / n) ** 2 + (bl / m - rgb[2] / n) ** 2; if (d < bestD) { bestD = d; best = b; }
  }
  return table.min + best * table.step;
}

const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const dirOf = (l, b) => { const r = Math.PI / 180; return [Math.cos(b * r) * Math.cos(l * r), Math.cos(b * r) * Math.sin(l * r), Math.sin(b * r)]; };
const RHO_OPH = dirOf(353, 17).map((v) => v * 140); // the rho Ophiuchi cloud, about 140 pc away
/**
 * COS-V2-09: the views of the dust captures (the standard views near / out150 / outside are probe-lod-app.js LOD_VIEWS): from outside
 * the sphere of 300 pc towards the galactic centre and towards Taurus (through the sphere, the clouds on its far side), and from 150 pc
 * beside the Sun, looking at rho Ophiuchi from the side (the stars behind the cloud are not those behind it seen from the Sun).
 */
export const DUST_VIEWS = Object.freeze({
  outsideGC: Object.freeze({ position: [-600, 0, 60], forward: unit([600, 0, -60]), fovDeg: 60 }),
  outsideTaurus: Object.freeze({ position: dirOf(172, -15).map((v) => -650 * v), forward: dirOf(172, -15), fovDeg: 60 }),
  oph150: Object.freeze({ position: dirOf(263, 17).map((v) => 150 * v), forward: unit(RHO_OPH.map((v, i) => v - dirOf(263, 17)[i] * 150)), fovDeg: 50 }),
});

/** The per-star dust code of the shader (i_dust.y): none (no A_G: no dust drawn), grey (no BP-RP: the brightness only), colour; + top. */
export const DUST_CODE = Object.freeze({ none: 0, greyMain: 1, greyTop: 2, colourMain: 3, colourTop: 4 });
export const codeOf = (hasDust, hasColour, top) => (!hasDust ? 0 : (hasColour ? 3 : 1) + (top ? 1 : 0));
