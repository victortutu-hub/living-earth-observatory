// COS-V2-08a: the stars whose extinction is computed, as plain arrays for tools/cosmos_dust (no rendering, nothing versioned is read
// for writing). Two sets, each written to tmp/cos-v2-08/input/<set>.bin + <set>.json (NOT versioned):
//  - tiles: the stars of tmp/cos-v2-03 (COS-V2-18: the planes, built first) in the order of its tiles-check.bin (block order; the source_id per star, 0 = not from
//    Gaia). A Gaia star takes ra, dec, parallax, G and BP-RP from the rows the tiles were built from (tools/cosmos-tiles-build.mjs:
//    tmp/cos01/source for 0-100 pc, tmp/cos-v2-03/raw for 100-300 pc, the first row of a source_id in the build's own order); a star not
//    from Gaia takes the place and distance of index.json (nonGaia: J2000 list position, its catalogue's parallax), no BP-RP.
//  - app: the 304 173 stars of the app (assets/cosmos, read only, through cosmos-data.js): its own place, distance (dist50), BP-RP, M_G.
// COS-V2-18: the distance of a Gaia star is the statistical one (tools/cosmos-v2/star-distances.mjs), as the tiles have it.
// Layout of <set>.bin: n x float64 l (deg), n x float64 b (deg), n x float64 distance (pc), n x float64 BP-RP (NaN: none),
// n x float64 M_G (NaN: none), n x BigInt64 source_id (0: not from Gaia). Galactic axes: the matrix of build-cosmos (icrsToGalactic).
// Usage: node --max-old-space-size=8192 tools/cosmos-dust-input.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { icrsToGalactic, parseCsv } from './build-cosmos.mjs';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { readDistances } from './cosmos-v2/star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const SOURCE = path.join(ROOT, 'tmp', 'cos01', 'source');
const RAW = path.join(ROOT, 'tmp', 'cos-v2-03', 'raw');
const LEVELS = path.join(ROOT, 'tmp', 'cos-v2-03'); const EDGE_DIR = path.join(ROOT, 'tmp', 'cos-v2-18', 'raw');
const APP = path.join(ROOT, 'assets', 'cosmos');
export const OUT = path.join(ROOT, 'tmp', 'cos-v2-08', 'input');
// The order in which the build meets the rows (selectInner: its groups in this order; selectFar: the raw answers sorted by name).
export const INNER_FILES = Object.freeze(['dr4-selection.csv', 'dr4-nss-acceleration.csv', 'dr4-nss-orbit.csv', 'dr4-nearest-rows.csv']);

const num = (v) => (v === '' || v === undefined || v === 'null' ? NaN : Number(v));
const DEG = 180 / Math.PI;
/** Galactic longitude / latitude (deg) of a unit or non-unit vector. */
export function lonLat(x, y, z) {
  const r = Math.hypot(x, y, z);
  let l = Math.atan2(y, x) * DEG; if (l < 0) l += 360;
  return [l, Math.asin(Math.max(-1, Math.min(1, z / r))) * DEG];
}

function writeSet(name, cols, info) {
  const n = cols.id.length;
  fs.mkdirSync(OUT, { recursive: true });
  const parts = ['l', 'b', 'dist', 'bpRp', 'absG'].map((k) => Buffer.from(cols[k].buffer, cols[k].byteOffset, n * 8));
  parts.push(Buffer.from(cols.id.buffer, cols.id.byteOffset, n * 8));
  fs.writeFileSync(path.join(OUT, `${name}.bin`), Buffer.concat(parts));
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ set: name, count: n, layout: ['l', 'b', 'dist', 'bpRp', 'absG', 'sourceId'], types: ['f64', 'f64', 'f64', 'f64', 'f64', 'i64'], ...info }, null, 1));
  console.log(`${name}: ${n} stars -> ${path.relative(ROOT, path.join(OUT, `${name}.bin`))}`);
}

function columns(n) {
  return { l: new Float64Array(n).fill(NaN), b: new Float64Array(n).fill(NaN), dist: new Float64Array(n).fill(NaN), bpRp: new Float64Array(n).fill(NaN), absG: new Float64Array(n).fill(NaN), id: new BigInt64Array(n) };
}

function tiles() {
  const index = JSON.parse(fs.readFileSync(path.join(LEVELS, 'tiles.json'), 'utf8'));
  const n = index.counts.stars;
  const raw = fs.readFileSync(path.join(LEVELS, 'tiles-check.bin'));
  if (raw.length !== n * 9) throw new Error(`tiles-check.bin: ${raw.length} bytes, expected ${n * 9}`);
  const ids = new BigInt64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + n * 8));
  const at = new Map(); // source_id (string) -> position in the tiles
  ids.forEach((id, k) => { if (id !== 0n) { const s = String(id); if (at.has(s)) throw new Error(`tiles: ${s} twice`); at.set(s, k); } });
  const cols = columns(n); cols.id.set(ids); const D = readDistances();
  const filled = new Uint8Array(n); const counts = {};
  const take = (file, label) => {
    let used = 0;
    for (const r of parseCsv(fs.readFileSync(file, 'utf8'))) {
      const k = at.get(r.source_id); if (k === undefined || filled[k]) continue;
      const parallax = num(r.parallax); if (!(parallax > 0)) continue;
      const row = D.find(ids[k]); if (row < 0) throw new Error(`${r.source_id}: no distance`); if (Math.abs(D.plx[row] - parallax) > 1e-9) continue; const dist = D.med[row]; const [ux, uy, uz] = icrsToGalactic(num(r.ra), num(r.dec)); const [l, b] = lonLat(ux, uy, uz);
      const g = num(r.phot_g_mean_mag);
      cols.l[k] = l; cols.b[k] = b; cols.dist[k] = dist; cols.bpRp[k] = num(r.bp_rp); cols.absG[k] = g - 5 * Math.log10(dist) + 5;
      filled[k] = 1; used += 1;
    }
    counts[label] = (counts[label] ?? 0) + used;
  };
  for (const f of INNER_FILES) take(path.join(SOURCE, f), f);
  for (const f of fs.readdirSync(RAW).filter((x) => x.endsWith('.csv')).sort()) take(path.join(RAW, f), `raw/${f.split('-')[0]}`);
  for (const f of fs.readdirSync(EDGE_DIR).filter((x) => /^(edge|nssAcceleration|nssOrbit)-.*\.csv$/.test(x)).sort()) take(path.join(EDGE_DIR, f), `edge/${f.split('-')[0]}`);
  // the stars not from Gaia: block / index -> position (the blocks in order, each with its count)
  const startOf = []; let s = 0; for (const blk of index.blocks) { startOf.push(s); s += blk.count; }
  if (s !== n) throw new Error(`blocks hold ${s} stars, index says ${n}`);
  for (const e of index.nonGaia) {
    const k = startOf[e.block] + e.index;
    if (ids[k] !== 0n) throw new Error(`nonGaia ${e.key}: position ${k} holds source_id ${ids[k]}`);
    const [ux, uy, uz] = icrsToGalactic(e.raJ2000, e.decJ2000); const [l, b] = lonLat(ux, uy, uz);
    cols.l[k] = l; cols.b[k] = b; cols.dist[k] = e.distPc; cols.absG[k] = e.absG ?? NaN; filled[k] = 1;
  }
  counts.nonGaia = index.nonGaia.length;
  const missing = []; filled.forEach((f, k) => { if (!f) missing.push(k); });
  if (missing.length) throw new Error(`tiles: ${missing.length} stars without a row (first: ${missing.slice(0, 5).map((k) => String(ids[k])).join(', ')})`);
  // checks: every distance within 300 pc; the first block (near) holds the stars within 25 pc
  const near = index.blocks[0]; let maxDist = 0; let nearOver = 0;
  for (let k = 0; k < n; k += 1) maxDist = Math.max(maxDist, cols.dist[k]);
  for (let k = 0; k < near.count; k += 1) if (cols.dist[k] >= index.tiles.nearPc) nearOver += 1;
  if (maxDist > index.tiles.radiusPc + 1e-9) throw new Error(`tiles: a star at ${maxDist} pc`);
  if (nearOver) throw new Error(`tiles: ${nearOver} stars of the near block at >= ${index.tiles.nearPc} pc (wrong order?)`);
  writeSet('tiles', cols, { from: 'tmp/cos-v2-03 (tiles-check.bin order)', rows: counts, maxDistPc: maxDist, noBpRp: cols.bpRp.reduce((a, v) => a + (Number.isNaN(v) ? 1 : 0), 0) });
}

function app() {
  const meta = JSON.parse(fs.readFileSync(path.join(APP, 'cosmos-meta.json'), 'utf8'));
  const data = createCosmosData(meta, fs.readFileSync(path.join(APP, 'stars-100pc.bin')));
  const raw = fs.readFileSync(path.join(APP, 'cosmos-ids.bin')); const ids = new BigInt64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const n = data.starCount();
  if (ids.length !== n) throw new Error(`app: ${ids.length} ids, ${n} stars`);
  const cols = columns(n); cols.id.set(ids);
  for (let i = 0; i < n; i += 1) {
    const s = data.starAt(i); const [l, b] = lonLat(s.x, s.y, s.z);
    cols.l[i] = l; cols.b[i] = b; cols.dist[i] = s.dist50; cols.bpRp[i] = s.bpRp ?? NaN; cols.absG[i] = s.absG ?? NaN;
  }
  writeSet('app', cols, { from: 'assets/cosmos (cosmos-meta.json, stars-100pc.bin, cosmos-ids.bin)', noBpRp: cols.bpRp.reduce((a, v) => a + (Number.isNaN(v) ? 1 : 0), 0), notGaia: ids.reduce((a, v) => a + (v === 0n ? 1 : 0), 0) });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { tiles(); app(); }
