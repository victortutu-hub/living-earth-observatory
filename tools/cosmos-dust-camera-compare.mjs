// COS-V2-09b: the camera-star extinction of the probe against the map itself, before and after the differential correction.
// Local only, explicitly invoked; reads tmp/ (tmp/cos-v2-09b/truth from `grid.py truth`), writes tmp/cos-v2-09b/camera-compare.json.
//
//   node --max-old-space-size=8192 tools/cosmos-dust-camera-compare.mjs [--grid tmp/cos-v2-09/grid/grid-192]
//
// The reference: for a fixed sample of the tiles stars, A0 from each camera to the star through the map as dustmaps evaluates it
// (grid.py truth: the radial derivative of dustmaps' interpolated E, integrated in parts of 0.1 pc), inside the sphere of 300 pc; the
// dust beyond the sphere (the grid holds none) is reported apart. A_G by the Gaia law at the star's intrinsic colour (08b x0_mean).
//   before (COS-V2-09): A_G of the grid line camera -> star, 48 equal steps;
//   after  (COS-V2-09b): A_G(08b) + [A_G(grid, camera -> star) - A_G(grid, Sun -> star)], clipped at 0 (probe-dust-grid.js
//          correctedDust), with the steps of each rule tried: 48 equal steps, proportional (one per voxel, or per half voxel, at most
//          48), fine (quarter voxel parts, the limit of the grid).
// Then, on every tiles star from every camera with the chosen rule: how many corrected values are below 0 before the clip, and how far.
import fs from 'node:fs';
import path from 'node:path';
import { STEPS, agAt, correctedDust, integrateA0, integrateA0Fine, integrateA0Path, reddeningAt } from '../src/lab/cosmos-probe/probe-dust-grid.js';
import { loadGrid, loadStars, stats } from './cosmos-dust-inputs.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const GRID = arg('grid', 'tmp/cos-v2-09/grid/grid-192');
const OUT = 'tmp/cos-v2-09b';
const TRUTH = `${OUT}/truth`;

const t0 = Date.now(); const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);
const { n, ext, ok, top, starAt } = loadStars();
const { meta, g } = loadGrid(GRID);
const truthMeta = JSON.parse(fs.readFileSync(`${TRUTH}/truth.json`, 'utf8'));
const sample = new Uint32Array(fs.readFileSync(`${TRUTH}/sample.u32`).buffer.slice(0));
const S = sample.length;
log(`${n} stars; grid ${GRID} (${meta.n}^3, f16); reference: ${S} stars, parts of ${truthMeta.stepPc} pc`);
const SUN = [0, 0, 0];
const RULES = {
  equal48: (a, b) => integrateA0(g, a, b, STEPS),
  perVoxel: (a, b) => integrateA0Path(g, a, b, STEPS, 1),
  perHalfVoxel: (a, b) => integrateA0Path(g, a, b, STEPS, 0.5),
  fine: (a, b) => integrateA0Fine(g, a, b),
};
const result = { grid: GRID, n: meta.n, voxelPc: meta.voxelPc, sample: S, truth: { stepPc: truthMeta.stepPc, sunVsDustmaps: truthMeta.sunVsDustmaps }, cameras: {} };
// The Sun -> star integrals of the sample, per rule (shared by every camera).
const sunA0 = {}; for (const [rule, f] of Object.entries(RULES)) sunA0[rule] = Float64Array.from(sample, (i) => f(SUN, starAt(i)));
for (const [cam, entry] of Object.entries(truthMeta.cameras)) {
  const c = entry.position;
  const buf = fs.readFileSync(`${TRUTH}/${cam}.f32`); const tr = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const res = { position: c, beyondSphere: null, before: null, after: {} };
  const truthAg = new Float64Array(S); const beyondAg = [];
  for (let k = 0; k < S; k += 1) { const i = sample[k]; if (!ok[i]) { truthAg[k] = Number.NaN; continue; } truthAg[k] = agAt(ext.x0[i], tr[k], top[i]); beyondAg.push(agAt(ext.x0[i], tr[k] + tr[S + k], top[i]) - truthAg[k]); }
  res.beyondSphere = { note: 'A_G of the map beyond 300 pc on the camera-star line (the grid holds none): not in the reference, not drawn', ...stats(beyondAg) };
  const err = (fn) => { const e = []; for (let k = 0; k < S; k += 1) { const i = sample[k]; if (!ok[i]) continue; e.push(Math.abs(fn(k, i) - truthAg[k])); } return stats(e); };
  res.before = err((k, i) => agAt(ext.x0[i], RULES.equal48(c, starAt(i)), top[i]));
  for (const rule of Object.keys(RULES)) res.after[rule] = err((k, i) => correctedDust(ext.ag[i], 0, ext.x0[i], RULES[rule](c, starAt(i)), sunA0[rule][k], top[i]).ag);
  // 08b alone (the dust of the Sun-star line wherever the camera is): the drawing of ?dustpath=sun
  res.sunPath = err((k, i) => ext.ag[i]);
  result.cameras[cam] = res;
  const f = (s) => `p50 ${s.p50.toFixed(4)}, p90 ${s.p90.toFixed(4)}, p99 ${s.p99.toFixed(4)}, max ${s.max.toFixed(3)}`;
  log(`${cam}: before (09, 48 steps) ${f(res.before)}`);
  for (const rule of Object.keys(RULES)) log(`  after (${rule}) ${f(res.after[rule])}`);
  log(`  08b alone ${f(res.sunPath)}; the map beyond 300 pc: ${f(res.beyondSphere)}`);
}
// Negative values before the clip, every star, from every camera, the proportional rule of the shader (perVoxel).
const rule = arg('rule', 'perVoxel'); const stepVoxels = rule === 'perHalfVoxel' ? 0.5 : 1;
const sunAll = new Float64Array(n); for (let i = 0; i < n; i += 1) if (ok[i]) sunAll[i] = integrateA0Path(g, SUN, starAt(i), STEPS, stepVoxels);
let nOk = 0; for (let i = 0; i < n; i += 1) if (ok[i]) nOk += 1;
log(`every star: the Sun lines (${rule})`);
result.negatives = { rule, note: 'corrected A_G (or E) below 0 before the clip, every tiles star with A_G; clipped to 0 in the probe' };
for (const [cam, entry] of Object.entries(truthMeta.cameras)) {
  const c = entry.position; let count = 0; let countE = 0; const neg = []; const negE = [];
  for (let i = 0; i < n; i += 1) {
    if (!ok[i]) continue;
    const a0c = integrateA0Path(g, c, starAt(i), STEPS, stepVoxels);
    // E(BP-RP) of 08b at the star: the reddening of 08b's A0 (a0_mean) at its intrinsic colour, by the same law
    const r = correctedDust(ext.ag[i], reddeningAt(ext.x0[i], ext.a0[i], top[i]), ext.x0[i], a0c, sunAll[i], top[i]);
    if (r.agRaw < 0) { count += 1; neg.push(-r.agRaw); }
    if (r.eRaw < 0) { countE += 1; negE.push(-r.eRaw); }
  }
  result.negatives[cam] = { agBelow0: count, stars: nOk, share: count / nOk, size: stats(neg), eBelow0: countE, eSize: stats(negE) };
  log(`negatives from ${cam}: A_G below 0 for ${count} of ${nOk} stars (${((100 * count) / nOk).toFixed(3)} %), by p50 ${neg.length ? stats(neg).p50.toFixed(4) : '-'}, p99 ${neg.length ? stats(neg).p99.toFixed(4) : '-'}, max ${neg.length ? stats(neg).max.toFixed(4) : '-'}`);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, arg('name', 'camera-compare.json')), JSON.stringify(result, null, 1));
log(`written ${path.join(OUT, arg('name', 'camera-compare.json'))}`);
