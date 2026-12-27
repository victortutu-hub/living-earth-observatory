// COS-V2-13: the adaptive smoothing of the background, for the display only. Pure (no DOM, no three.js). NOT DEPLOYED.
//
// A cell of the map (13.7') where the light comes from few stars shows the chance of where those few stars are, not the shape of the Milky
// Way: on the screen, a mosaic. How many stars a light comes from is measured, not chosen: N = (sum f)^2 / sum f^2 over the stars left in
// the cell (after the stars drawn one by one are taken away); the statistical noise of its light is 1 / sqrt(N). Spreading the light over a
// gaussian of variance s2 (in areas of a cell, per axis) averages 4 pi s2 cells, so the noise falls to 1 / sqrt(4 pi s2 N). The radius is the
// one that brings it to NOISE:   s2 = 1 / (4 pi NOISE^2 N),   and 0 where N >= 1 / NOISE^2 = 400: there the cell is left as it is.
//
// Each cell GIVES its light to its neighbours by its own radius (it does not take an average): what one gives another gets, so the total
// flux is kept, and the bright, well measured edge of a dark cloud does not flow into the cloud.
//
// How: diffusion between cells that share an edge (x_c += A sum(x_n - x_c)): symmetric, so exact in the total; one step adds 2 A to the
// variance. The light enters the chain at the step that leaves it its own variance; the large radii go first, on maps of cells 4 and 16
// times larger.

/** The noise left: 5 % of the light. On the screen (sRGB) that is about 2 % of the value of a pixel, a step or two of 255 in the dark sky. */
export const NOISE = 0.05;
/** The part of the difference two neighbours exchange per step; the variance of one step per axis (cells^2). */
const A = 1 / 6; export const STEP_VAR = 2 * A;
/** The steps on the maps of the cells themselves, of 4 and of 16 cells together. The largest variance: N = 1. */
export const STEPS = Object.freeze([5, 4, 5]);
/** The stars a light comes from: (sum f)^2 / sum f^2, at least 1 where there is light. */
export const starsBehind = (f, f2) => (f > 0 && f2 > 0 ? Math.max(1, (f * f) / f2) : f > 0 ? Infinity : 0);
/** The variance (cells^2, per axis) that brings the noise of a light of n stars to `noise`. */
export const varianceFor = (n, noise = NOISE) => (n > 0 && n * noise * noise < 1 ? 1 / (4 * Math.PI * noise * noise * n) : 0);
/** The radius (sigma) of a variance, in degrees, for cells of nside. */
export const sigmaDeg = (s2, nside) => Math.sqrt(s2) * Math.sqrt((4 * Math.PI) / (12 * nside * nside)) * (180 / Math.PI);

// ---- The order of the cells: face by face (12), row by row (ix + n iy), instead of nested; and the edges of the faces.
const compact = (v) => { let x = v & 0x55555555; x = (x | (x >> 1)) & 0x33333333; x = (x | (x >> 2)) & 0x0f0f0f0f; x = (x | (x >> 4)) & 0x00ff00ff; return (x | (x >> 8)) & 0xffff; };
/** nested index -> row index of the same face, for one face of nside n. */
export function faceOrder(n) { const out = new Uint32Array(n * n); for (let p = 0; p < n * n; p += 1) out[p] = compact(p) + n * compact(p >>> 1); return out; }
/** The place (unit vector) of a point of a face, x and y from 0 to 1 (Gorski et al. 2005, the 12 base pixels). */
export function facePoint(face, x, y) {
  const row = Math.floor(face / 4); const jr = [2, 3, 4][row] - x - y; const jp = (row === 1 ? 2 * (face % 4) : 2 * (face % 4) + 1) + x - y; // jr: rings from the north pole (0 .. 4); jp: eighths of a turn
  let z; let nr; if (jr < 1) { nr = jr; z = 1 - (nr * nr) / 3; } else if (jr > 3) { nr = 4 - jr; z = (nr * nr) / 3 - 1; } else { nr = 1; z = ((2 - jr) * 2) / 3; }
  const centre = row === 1 ? 2 * (face % 4) : 2 * (face % 4) + 1; const phi = nr < 1e-12 ? 0 : (Math.PI / 4) * (nr < 1 ? centre + (x - y) / nr : jp);
  const s = Math.sqrt(Math.max(0, 1 - z * z)); return [s * Math.cos(phi), s * Math.sin(phi), z];
}
/** For every face and side (0: x = 0, 1: x = 1, 2: y = 0, 3: y = 1): the side of the face on the other side, and whether it runs the other way. Found from the places. */
export const SIDES = (() => {
  const at = (f, s, t) => facePoint(f, s === 0 ? 0 : s === 1 ? 1 : t, s === 2 ? 0 : s === 3 ? 1 : t); const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-9;
  return Array.from({ length: 48 }, (_, k) => {
    const f = k >> 2; const s = k & 3; const [p, q] = [at(f, s, 0.25), at(f, s, 0.75)];
    for (let o = 0; o < 48; o += 1) { if (o >> 2 === f) continue; const [a, b] = [at(o >> 2, o & 3, 0.25), at(o >> 2, o & 3, 0.75)]; if (near(p, a) && near(q, b)) return { face: o >> 2, side: o & 3, back: false }; if (near(p, b) && near(q, a)) return { face: o >> 2, side: o & 3, back: true }; }
    throw new Error(`HEALPix: no neighbour for the side ${s} of face ${f}`);
  });
})();

/** The maps of one size: 12 faces of (n + 2)^2 values with a border for the neighbours of the edge. */
function level(n) { const w = n + 2; return { n, w, size: 12 * w * w, a: new Float32Array(12 * w * w), b: new Float32Array(12 * w * w) }; }
const cellAt = (L, f, s, t) => { const { n, w } = L; const [x, y] = s === 0 ? [0, t] : s === 1 ? [n - 1, t] : s === 2 ? [t, 0] : [t, n - 1]; return f * w * w + (y + 1) * w + x + 1; };
const bordAt = (L, f, s, t) => { const { n, w } = L; const [x, y] = s === 0 ? [-1, t] : s === 1 ? [n, t] : s === 2 ? [t, -1] : [t, n]; return f * w * w + (y + 1) * w + x + 1; };
function borderTable(L) { const to = []; const from = []; for (let k = 0; k < 48; k += 1) { const o = SIDES[k]; for (let t = 0; t < L.n; t += 1) { to.push(bordAt(L, k >> 2, k & 3, t)); from.push(cellAt(L, o.face, o.side, o.back ? L.n - 1 - t : t)); } } return { to: Uint32Array.from(to), from: Uint32Array.from(from) }; }
function diffuse(L) {
  const { n, w } = L; const { a, b } = L; const { to, from } = L.border; for (let i = 0; i < to.length; i += 1) a[to[i]] = a[from[i]];
  for (let f = 0; f < 12; f += 1) for (let y = 1; y <= n; y += 1) { let p = f * w * w + y * w + 1; for (const end = p + n; p < end; p += 1) b[p] = a[p] + A * (a[p - 1] + a[p + 1] + a[p - w] + a[p + w] - 4 * a[p]); }
  L.a = b; L.b = a;
}
/** Each value of the small map shared equally among its 4 cells of the large one. */
function spread(S, L) { const { n, w } = L; for (let f = 0; f < 12; f += 1) for (let y = 0; y < n; y += 1) { const r = f * w * w + (y + 1) * w + 1; const q = f * S.w * S.w + ((y >> 1) + 1) * S.w + 1; for (let x = 0; x < n; x += 1) L.a[r + x] = S.a[q + (x >> 1)] / 4; } }

/**
 * A smoother for maps of nside (12 nside^2 cells, nested). smooth(maps, s2, out): spreads every map (arrays of cells, the same radii for
 * all: the colours of a light travel together) by the variance s2[c] of each cell; the sum of each map is kept (to the rounding of
 * Float32). Its arrays are kept between calls.
 */
export function createSmoother(nside) {
  const order = faceOrder(nside); const levels = STEPS.map((_, i) => { const L = level(nside >> i); L.border = borderTable(L); return L; }); const N = nside * nside;
  // the variance left at the start of every step, from the first (the largest radius) to the last; a step on cells 4^i times larger counts 4^i times
  const chain = []; { let v = 0; for (let i = 0; i < STEPS.length; i += 1) for (let k = 0; k < STEPS[i]; k += 1) { v += STEP_VAR * 4 ** i; chain.unshift({ i, v }); } }
  const most = chain[0].v;
  function smooth(maps, s2, outs = maps.map((m) => new Float64Array(m.length))) {
    // a cell enters the chain between two of its stages: shares of its light in both, so that its mean variance is its own
    const stages = [...chain.map((c) => c.v), 0]; // the variance a light entering before step k gets
    const enter = new Uint8Array(s2.length); const share = new Float32Array(s2.length);
    for (let c = 0; c < s2.length; c += 1) { const v = Math.min(most, s2[c]); let k = stages.length - 1; while (k > 0 && stages[k - 1] <= v) k -= 1; enter[c] = k; share[c] = k === 0 ? 1 : 1 - (v - stages[k]) / (stages[k - 1] - stages[k]); } // share: the part entering at k, the rest one step before
    const lists = stages.map(() => []); for (let c = 0; c < s2.length; c += 1) { if (enter[c] === stages.length - 1 && share[c] === 1) continue; lists[enter[c]].push(c); if (share[c] < 1) lists[enter[c] - 1].push(c); }
    maps.forEach((map, m) => {
      for (const L of levels) L.a.fill(0);
      const add = (k, L, i) => { for (const c of lists[k]) { const part = enter[c] === k ? share[c] : 1 - share[c]; const f = Math.floor(c / N); const o = order[c - f * N]; const x = (o % nside) >> i; const y = Math.floor(o / nside) >> i; L.a[f * L.w * L.w + (y + 1) * L.w + x + 1] += map[c] * part; } };
      let at = STEPS.length - 1;
      for (let k = 0; k <= chain.length; k += 1) {
        const i = k < chain.length ? chain[k].i : 0; while (at > i) { spread(levels[at], levels[at - 1]); at -= 1; }
        add(k, levels[i], i); if (k < chain.length) diffuse(levels[i]);
      }
      const L = levels[0]; const out = outs[m]; const last = stages.length - 1;
      for (let c = 0; c < map.length; c += 1) { const f = Math.floor(c / N); const o = order[c - f * N]; out[c] = L.a[f * L.w * L.w + (Math.floor(o / nside) + 1) * L.w + (o % nside) + 1] + (enter[c] === last && share[c] === 1 ? map[c] : 0); }
    });
    return outs;
  }
  return { smooth, most };
}
