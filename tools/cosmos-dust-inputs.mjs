// COS-V2-09c: the inputs shared by the local dust comparisons (tools/cosmos-dust-camera-compare.mjs, tools/cosmos-dust-method-sweep.mjs).
// Local only, explicitly invoked; reads tmp/ (tmp/cos-v2-08/input, tmp/cos-v2-08b/extinction, a grid, a truth of `grid.py truth`).
import fs from 'node:fs';
import path from 'node:path';
import { decodeGrid, makeGrid } from '../src/lab/cosmos-probe/probe-dust-grid.js';

export function readInput(name) {
  const meta = JSON.parse(fs.readFileSync(`tmp/cos-v2-08/input/${name}.json`, 'utf8')); const n = meta.count;
  const buf = fs.readFileSync(`tmp/cos-v2-08/input/${name}.bin`); if (buf.byteLength !== n * 48) throw new Error(`${name}.bin: ${buf.byteLength} bytes, expected ${n * 48}`);
  const f = new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 40));
  return { n, l: f.subarray(0, n), b: f.subarray(n, 2 * n), dist: f.subarray(2 * n, 3 * n), bprp: f.subarray(3 * n, 4 * n), absg: f.subarray(4 * n, 5 * n), ids: new BigInt64Array(buf.buffer.slice(buf.byteOffset + n * 40, buf.byteOffset + n * 48)) };
}
export function readExtinction(name) {
  const meta = JSON.parse(fs.readFileSync(`tmp/cos-v2-08b/extinction/${name}.json`, 'utf8')); const n = meta.count;
  const buf = fs.readFileSync(`tmp/cos-v2-08b/extinction/${name}.bin`);
  const ids = new BigInt64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 8));
  const col = (c) => new Float32Array(buf.buffer.slice(buf.byteOffset + n * 8 + meta.columns.indexOf(c) * n * 4, buf.byteOffset + n * 8 + (meta.columns.indexOf(c) + 1) * n * 4));
  return { n, ids, ag: col('ag_mean'), x0: col('x0_mean'), a0: col('a0_mean') };
}
export function stats(values) {
  const a = Float64Array.from(values).sort(); if (!a.length) return { n: 0 };
  const q = (p) => a[Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))))];
  return { n: a.length, p50: q(50), p90: q(90), p99: q(99), p999: q(99.9), max: a[a.length - 1] };
}
/** The tiles stars with their 08b extinction, in the same order: positions (pc, Galactic heliocentric), ok (has A_G), top (M_G < 5). */
export function loadStars() {
  const stars = readInput('tiles'); const ext = readExtinction('tiles');
  if (ext.n !== stars.n) throw new Error('the extinction and the input are not the same stars');
  for (let i = 0; i < stars.n; i += 1) if (ext.ids[i] !== stars.ids[i]) throw new Error(`star ${i}: not the same order`);
  const n = stars.n; const pos = new Float64Array(n * 3); const ok = new Uint8Array(n); const top = new Uint8Array(n);
  const R = Math.PI / 180;
  for (let i = 0; i < n; i += 1) {
    const l = stars.l[i] * R; const b = stars.b[i] * R; const d = stars.dist[i];
    pos[3 * i] = d * Math.cos(b) * Math.cos(l); pos[3 * i + 1] = d * Math.cos(b) * Math.sin(l); pos[3 * i + 2] = d * Math.sin(b);
    ok[i] = Number.isFinite(stars.absg[i]) && Number.isFinite(ext.x0[i]) && Number.isFinite(ext.ag[i]) ? 1 : 0; top[i] = stars.absg[i] < 5 ? 1 : 0;
  }
  return { n, ext, pos, ok, top, starAt: (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]] };
}
/** A grid of grid.py build (its .json beside the f16 file). */
export function loadGrid(grid) {
  const meta = JSON.parse(fs.readFileSync(`${grid}.json`, 'utf8'));
  return { meta, g: makeGrid(meta.n, decodeGrid(meta, 'f16', fs.readFileSync(path.join(path.dirname(grid), meta.encodings.f16.file))), meta.half) };
}
/** A truth of grid.py truth: { meta, sample, cameras: name -> { position, inside: Float32Array, beyond: Float32Array } }. */
export function loadTruth(dir) {
  const meta = JSON.parse(fs.readFileSync(`${dir}/truth.json`, 'utf8'));
  const sample = new Uint32Array(fs.readFileSync(`${dir}/sample.u32`).buffer.slice(0)); const S = sample.length;
  const cameras = {};
  for (const [name, entry] of Object.entries(meta.cameras)) {
    const buf = fs.readFileSync(`${dir}/${name}.f32`); const tr = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    cameras[name] = { position: entry.position, inside: tr.subarray(0, S), beyond: tr.subarray(S, 2 * S) };
  }
  return { meta, sample, cameras };
}
