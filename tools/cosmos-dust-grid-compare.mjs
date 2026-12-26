// COS-V2-09: how well the dust grids (tools/cosmos_dust/grid.py) keep the map, and how many steps the camera-star integral needs.
// Local only, explicitly invoked; reads tmp/, writes tmp/cos-v2-09/compare.json.
//
//   node --max-old-space-size=8192 tools/cosmos-dust-grid-compare.mjs [--sizes 128,192,256] [--sample 200000]
//
// A. Every tiles star (6.35 M), from the Sun: A_G through each grid (fine integral, parts of 1/4 voxel) against A_G through the map
//    (the same mean map by dustmaps' own steps, grid.py reference), both with the star's intrinsic colour and fit of COS-V2-08b
//    (x0_mean, M_G < 5: HRDTop). Per grid size, for the float grid and each stored encoding: |difference| median, p90, p99, p99.9, max.
//    Also the mean map against COS-V2-08b (the mean of 12 samples), so the parts of the difference are apart.
// B. A fixed random sample of stars, from the cameras of the views: A_G with N steps (the shader's rule) against the fine integral.
// C. Every tiles star, from the near view's camera (1.2, 2.0, 0.5 pc from the Sun), with the shader's steps: against COS-V2-08b.
import fs from 'node:fs';
import path from 'node:path';
import { DUST_VIEWS, agAt, decodeGrid, integrateA0, integrateA0Fine, makeGrid } from '../src/lab/cosmos-probe/probe-dust-grid.js';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const SIZES = arg('sizes', '128,192,256').split(',').map(Number);
const SAMPLE = Number(arg('sample', 200000));
const STEPS_TRIED = [16, 24, 32, 48, 64, 96, 128];
const OUT = 'tmp/cos-v2-09';
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const CAMERAS = {
  sun: [0, 0, 0], near: [-1.2, -2.0, 0.5], out150: [106.07, 106.07, 0], outside: [0, -700, 120],
  outsideGC: DUST_VIEWS.outsideGC.position, outsideTaurus: DUST_VIEWS.outsideTaurus.position, oph150: DUST_VIEWS.oph150.position,
};

function readInput(name) {
  const meta = JSON.parse(fs.readFileSync(`tmp/cos-v2-08/input/${name}.json`, 'utf8')); const n = meta.count;
  const buf = fs.readFileSync(`tmp/cos-v2-08/input/${name}.bin`); if (buf.byteLength !== n * 48) throw new Error(`${name}.bin: ${buf.byteLength} bytes, expected ${n * 48}`);
  const f = new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 40));
  return { n, l: f.subarray(0, n), b: f.subarray(n, 2 * n), dist: f.subarray(2 * n, 3 * n), bprp: f.subarray(3 * n, 4 * n), absg: f.subarray(4 * n, 5 * n), ids: new BigInt64Array(buf.buffer.slice(buf.byteOffset + n * 40, buf.byteOffset + n * 48)) };
}
function readExtinction(name) {
  const meta = JSON.parse(fs.readFileSync(`tmp/cos-v2-08b/extinction/${name}.json`, 'utf8')); const n = meta.count;
  const buf = fs.readFileSync(`tmp/cos-v2-08b/extinction/${name}.bin`);
  const ids = new BigInt64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 8));
  const col = (c) => new Float32Array(buf.buffer.slice(buf.byteOffset + n * 8 + meta.columns.indexOf(c) * n * 4, buf.byteOffset + n * 8 + (meta.columns.indexOf(c) + 1) * n * 4));
  return { n, ids, ag: col('ag_mean'), x0: col('x0_mean'), a0: col('a0_mean') };
}
function stats(values) {
  const a = Float64Array.from(values).sort(); const q = (p) => a[Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))))];
  return { n: a.length, p50: q(50), p90: q(90), p99: q(99), p999: q(99.9), max: a[a.length - 1] };
}
const signedMean = (v) => { let s = 0; for (const x of v) s += x; return s / v.length; };

const t0 = Date.now(); const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);
const stars = readInput('tiles'); const ext = readExtinction('tiles');
if (ext.n !== stars.n) throw new Error('the extinction and the input are not the same stars');
for (let i = 0; i < stars.n; i += 1) if (ext.ids[i] !== stars.ids[i]) throw new Error(`star ${i}: not the same order`);
const ref = new Float32Array(fs.readFileSync(`${OUT}/reference/tiles-mean-a0.f32`).buffer.slice(0));
if (ref.length !== stars.n) throw new Error('reference: not the same stars');
const n = stars.n; const pos = new Float64Array(n * 3); const ok = new Uint8Array(n); const top = new Uint8Array(n);
const R = Math.PI / 180;
for (let i = 0; i < n; i += 1) {
  const l = stars.l[i] * R; const b = stars.b[i] * R; const d = stars.dist[i];
  pos[3 * i] = d * Math.cos(b) * Math.cos(l); pos[3 * i + 1] = d * Math.cos(b) * Math.sin(l); pos[3 * i + 2] = d * Math.sin(b);
  ok[i] = Number.isFinite(stars.absg[i]) && Number.isFinite(ext.x0[i]) && Number.isFinite(ext.ag[i]) ? 1 : 0; top[i] = stars.absg[i] < 5 ? 1 : 0;
}
log(`${n} stars (${ok.reduce((s, v) => s + v, 0)} with A_G)`);
const starAt = (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
const agMap = new Float64Array(n); for (let i = 0; i < n; i += 1) agMap[i] = ok[i] ? agAt(ext.x0[i], ref[i], top[i]) : 0;
const result = { stars: n, withAg: ok.reduce((s, v) => s + v, 0), cameras: CAMERAS, stepsTried: STEPS_TRIED, sample: SAMPLE };
{
  const d = []; for (let i = 0; i < n; i += 1) if (ok[i]) d.push(agMap[i] - ext.ag[i]);
  result.meanMapVs08b = { absDiff: stats(d.map(Math.abs)), signedMean: signedMean(d), note: 'A_G through the mean map (dustmaps steps) minus COS-V2-08b (the mean over 12 samples of A_G)' };
  log(`mean map vs 08b: |dA_G| p50 ${result.meanMapVs08b.absDiff.p50.toFixed(4)}, p99 ${result.meanMapVs08b.absDiff.p99.toFixed(4)}`);
}

// A fixed sample (a simple LCG: the same stars every run).
let seed = 9; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const sample = []; { const withAg = []; for (let i = 0; i < n; i += 1) if (ok[i]) withAg.push(i); for (let k = 0; k < Math.min(SAMPLE, withAg.length); k += 1) sample.push(withAg[Math.floor(rnd() * withAg.length)]); }

result.grids = {};
const SUN = [0, 0, 0];
for (const size of SIZES) {
  const meta = JSON.parse(fs.readFileSync(`${OUT}/grid/grid-${size}.json`, 'utf8'));
  const entry = { voxelPc: meta.voxelPc, subsamples: meta.subsamples, bytes: { f32: size ** 3 * 4 }, sunVsMap: {}, gpuBytes: { f16: size ** 3 * 2 } };
  result.grids[size] = entry;
  const kinds = ['f32', ...Object.keys(meta.encodings)];
  for (const kind of kinds) {
    const file = kind === 'f32' ? `${OUT}/grid/grid-${size}.f32` : `${OUT}/grid/${meta.encodings[kind].file}`;
    const g = makeGrid(size, decodeGrid(meta, kind, fs.readFileSync(file)), meta.half);
    if (kind !== 'f32') entry.bytes[kind] = meta.encodings[kind].bytes;
    // A. from the Sun, finely, every star
    const d = new Float64Array(entry.withAg ?? result.withAg); let m = 0; const behind = [];
    for (let i = 0; i < n; i += 1) {
      if (!ok[i]) continue;
      const a = agAt(ext.x0[i], integrateA0Fine(g, SUN, starAt(i)), top[i]); d[m] = a - agMap[i]; m += 1;
      if (agMap[i] >= 0.3) behind.push(a - agMap[i]);
    }
    entry.sunVsMap[kind] = { absDiff: stats(Array.from(d, Math.abs)), signedMean: signedMean(d), behindClouds: { note: 'stars with A_G (map) >= 0.3 mag', ...stats(behind.map(Math.abs)), signedMean: signedMean(behind) } };
    log(`${size}^3 ${kind}: |A_G grid - map| p50 ${entry.sunVsMap[kind].absDiff.p50.toFixed(4)}, p90 ${entry.sunVsMap[kind].absDiff.p90.toFixed(4)}, p99 ${entry.sunVsMap[kind].absDiff.p99.toFixed(4)}, max ${entry.sunVsMap[kind].absDiff.max.toFixed(3)} (behind clouds p50 ${entry.sunVsMap[kind].behindClouds.p50.toFixed(3)}, p99 ${entry.sunVsMap[kind].behindClouds.p99.toFixed(3)})`);
    if (kind !== 'f16') continue;
    // B. the steps, from every camera, on the sample (the half-float grid: what the GPU holds)
    entry.steps = {};
    for (const [cam, c] of Object.entries(CAMERAS)) {
      const fine = sample.map((i) => agAt(ext.x0[i], integrateA0Fine(g, c, starAt(i)), top[i]));
      entry.steps[cam] = {};
      for (const N of STEPS_TRIED) {
        const e = sample.map((i, k) => Math.abs(agAt(ext.x0[i], integrateA0(g, c, starAt(i), N), top[i]) - fine[k]));
        entry.steps[cam][N] = stats(e);
      }
      log(`  steps from ${cam}: p99 ${STEPS_TRIED.map((N) => `${N}: ${entry.steps[cam][N].p99.toFixed(4)}`).join(', ')}`);
    }
    // C. from the near camera with each step count, every star, against 08b
    entry.nearVs08b = {};
    for (const N of [32, 48, 64]) {
      const e = new Float64Array(result.withAg); let k = 0;
      for (let i = 0; i < n; i += 1) { if (!ok[i]) continue; e[k] = agAt(ext.x0[i], integrateA0(g, CAMERAS.near, starAt(i), N), top[i]) - ext.ag[i]; k += 1; }
      entry.nearVs08b[N] = { absDiff: stats(Array.from(e, Math.abs)), signedMean: signedMean(e) };
      log(`  near camera, ${N} steps, vs 08b: |dA_G| p50 ${entry.nearVs08b[N].absDiff.p50.toFixed(4)}, p99 ${entry.nearVs08b[N].absDiff.p99.toFixed(4)}`);
    }
  }
}
fs.writeFileSync(path.join(OUT, 'compare.json'), JSON.stringify(result, null, 1));
log(`written ${path.join(OUT, 'compare.json')}`);
