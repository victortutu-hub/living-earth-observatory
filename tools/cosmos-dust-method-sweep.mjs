// COS-V2-09c: which dust method where — the error of each method against the map along a row of camera positions, the crossing of the
// two errors, the transition zone there, and the blended method in the views of the probe.
// Local only, explicitly invoked; reads tmp/ (the truths of `grid.py truth`: tmp/cos-v2-09b/truth, tmp/cos-v2-09c/sweep-<k>/truth),
// writes tmp/cos-v2-09c/method-sweep.json.
//
//   node --max-old-space-size=8192 tools/cosmos-dust-method-sweep.mjs [--grid tmp/cos-v2-09/grid/grid-192] [--near <pc> --far <pc>]
//
// Methods (A_G of a star, the probe's steps: one per voxel, at most 48; probe-dust-grid.js correctedDust):
//   grid  (COS-V2-09):  A_G(grid, camera -> star)                                   = correctedDust(..., w = 0)
//   diff  (COS-V2-09b): A_G(08b) + [A_G(grid, camera -> star) - A_G(grid, Sun -> star)] = correctedDust(..., w = 1)
//   blend (COS-V2-09c): w = methodWeight(camera, near, far)
// Error: |A_G - A_G of the truth| (A0 camera -> star through the map within 300 pc, at the star's intrinsic colour), p99 over the sample.
// The zone: the crossing distance of the mean p99 (over the directions) of grid and diff, between the two sweep distances around it.
import fs from 'node:fs';
import { STEPS, agAt, correctedDust, integrateA0Path, methodWeight, reddeningAt } from '../src/lab/cosmos-probe/probe-dust-grid.js';
import { loadGrid, loadStars, loadTruth, stats } from './cosmos-dust-inputs.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const GRID = arg('grid', 'tmp/cos-v2-09/grid/grid-192');
const OUT = 'tmp/cos-v2-09c';
const t0 = Date.now(); const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);
const { n, ext, ok, top, starAt } = loadStars();
const { meta, g } = loadGrid(GRID);
const SUN = [0, 0, 0];
const path = (a, b) => integrateA0Path(g, a, b, STEPS, 1);

const views = loadTruth('tmp/cos-v2-09b/truth');
// the sweep (grid.py truth --sweep k) and, when present, the finer distances near the Sun (--sweep k --distances 2.5,5: sweep-k-fine)
const sweeps = [0, 1, 2].flatMap((k) => [`${OUT}/sweep-${k}/truth`, `${OUT}/sweep-${k}-fine/truth`].filter((d) => fs.existsSync(`${d}/truth.json`)).map((d) => ({ ...loadTruth(d), direction: k })));
const sample = views.sample; const S = sample.length;
for (const s of sweeps) if (s.sample.length !== S || s.sample.some((v, k) => v !== sample[k])) throw new Error('the sweeps and the views must use the same sample (--seed 9 --sample 50000)');
log(`${n} stars; grid ${GRID} (${meta.n}^3); sample ${S}; sweep cameras ${sweeps.map((s) => Object.keys(s.cameras).length).join(' + ')}`);

// per sample star: the grid's Sun line (camera independent)
const sunA0 = Float64Array.from(sample, (i) => (ok[i] ? path(SUN, starAt(i)) : 0));
/** For one camera: per sample star the grid's camera line; errors of a method (w: weight of the correction, a number or 'blend'). */
function cameraErrors(cam) {
  const c = cam.position; const camA0 = Float64Array.from(sample, (i) => (ok[i] ? path(c, starAt(i)) : 0));
  const truthAg = Float64Array.from(sample, (i, k) => (ok[i] ? agAt(ext.x0[i], cam.inside[k], top[i]) : Number.NaN));
  const err = (w) => { const e = []; for (let k = 0; k < S; k += 1) { const i = sample[k]; if (!ok[i]) continue; e.push(Math.abs(correctedDust(ext.ag[i], 0, ext.x0[i], camA0[k], sunA0[k], top[i], w).ag - truthAg[k])); } return stats(e); };
  return { distance: Math.hypot(...c), err };
}
const rows = [];
const sunCam = views.cameras.sun; const sunE = cameraErrors(sunCam);
rows.push({ camera: 'sun', position: sunCam.position, distance: 0, direction: null, grid: sunE.err(0), diff: sunE.err(1), _e: sunE });
for (const s of sweeps) {
  const k = s.direction;
  for (const [name, cam] of Object.entries(s.cameras)) {
    const e = cameraErrors(cam); rows.push({ camera: name, position: cam.position, distance: Math.round(e.distance * 10) / 10, direction: k, grid: e.err(0), diff: e.err(1), _e: e });
    log(`${name}: grid p99 ${rows.at(-1).grid.p99.toFixed(4)}, diff p99 ${rows.at(-1).diff.p99.toFixed(4)}`);
  }
}
// the mean p99 per distance (over the directions) and the crossing
const distances = [...new Set(rows.map((r) => r.distance))].sort((a, b) => a - b);
const curve = distances.map((d) => { const rs = rows.filter((r) => r.distance === d); const m = (f) => rs.reduce((s, r) => s + f(r), 0) / rs.length; return { distance: d, grid: m((r) => r.grid.p99), diff: m((r) => r.diff.p99), directions: rs.length }; });
let crossing = null; let near = null; let far = null;
for (let j = 1; j < curve.length; j += 1) {
  const a = curve[j - 1]; const b = curve[j]; const da = a.diff - a.grid; const db = b.diff - b.grid;
  if (da < 0 && db >= 0) { crossing = a.distance + ((b.distance - a.distance) * -da) / (db - da); near = a.distance; far = b.distance; break; }
}
if (crossing === null) throw new Error('the two errors do not cross along the sweep: no zone');
if (arg('near')) near = Number(arg('near')); if (arg('far')) far = Number(arg('far'));
log(`crossing of the mean p99 at ${crossing.toFixed(1)} pc: zone ${near} -> ${far} pc`);
for (const r of rows) { r.weight = methodWeight(r.position, near, far); r.blend = r._e.err(r.weight); }
for (const c of curve) { const rs = rows.filter((r) => r.distance === c.distance); c.blend = rs.reduce((s, r) => s + r.blend.p99, 0) / rs.length; c.weight = rs[0].weight; }
log('distance  weight  p99 grid  p99 diff  p99 blend (mean of the directions)');
for (const c of curve) log(`${String(c.distance).padStart(5)} pc  ${c.weight.toFixed(3)}  ${c.grid.toFixed(4)}  ${c.diff.toFixed(4)}  ${c.blend.toFixed(4)}`);

// the views of the probe with the blend, and the values below 0 (every star) before the clip
const result = { grid: GRID, sample: S, stepRule: 'perVoxel', crossingPc: crossing, nearPc: near, farPc: far, curve, cameras: rows.map(({ _e, ...r }) => r), views: {}, negatives: {} };
let nOk = 0; for (let i = 0; i < n; i += 1) if (ok[i]) nOk += 1;
const sunAll = new Float64Array(n); for (let i = 0; i < n; i += 1) if (ok[i]) sunAll[i] = path(SUN, starAt(i));
for (const name of ['near', 'out150', 'outside', 'outsideTaurus']) {
  const cam = views.cameras[name]; const e = cameraErrors(cam); const w = methodWeight(cam.position, near, far);
  result.views[name] = { distance: e.distance, weight: w, grid: e.err(0), diff: e.err(1), blend: e.err(w) };
  let count = 0; let countE = 0; const neg = [];
  for (let i = 0; i < n; i += 1) {
    if (!ok[i]) continue;
    const r = correctedDust(ext.ag[i], reddeningAt(ext.x0[i], ext.a0[i], top[i]), ext.x0[i], path(cam.position, starAt(i)), sunAll[i], top[i], w);
    if (r.agRaw < 0) { count += 1; neg.push(-r.agRaw); } if (r.eRaw < 0) countE += 1;
  }
  result.negatives[name] = { agBelow0: count, eBelow0: countE, stars: nOk, share: count / nOk, size: stats(neg) };
  const v = result.views[name]; const s = stats(neg);
  log(`${name} (${e.distance.toFixed(1)} pc, w ${w.toFixed(3)}): p99 grid ${v.grid.p99.toFixed(4)}, diff ${v.diff.p99.toFixed(4)}, blend ${v.blend.p99.toFixed(4)} (p50 ${v.blend.p50.toFixed(4)}); below 0: ${count} (${((100 * count) / nOk).toFixed(3)} %)${neg.length ? `, p99 ${s.p99.toFixed(4)}, max ${s.max.toFixed(4)}` : ''}`);
}
// the legend's words: the typical error (the largest median over every place measured: the sweep and the views) and the error that
// 1 star in 100 passes (the largest p99), rounded up to 0.01 mag
const places = [...rows.map((r) => r.blend), ...Object.values(result.views).map((v) => v.blend)];
const up = (v) => Math.ceil(v * 100 - 1e-9) / 100;
result.legend = { typicalMag: up(Math.max(...places.map((p) => p.p50))), p99Mag: up(Math.max(...places.map((p) => p.p99))) };
result.legend.words = `typically within ${result.legend.typicalMag.toFixed(2)} mag, 1 star in 100 off by up to ${result.legend.p99Mag.toFixed(2)} mag`;
log(`legend: ${result.legend.words}`);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/method-sweep.json`, JSON.stringify(result, null, 1));
log(`written ${OUT}/method-sweep.json`);
