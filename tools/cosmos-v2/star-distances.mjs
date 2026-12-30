// COS-V2-18: the statistical distances (tools/cosmos-v2/distances.py) and the marks of the doubtful stars, by Gaia DR4 number, for the tools that build the data. Local only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const DIR = path.join(ROOT, 'tmp', 'cos-v2-18');
/** The marked stars that are left in the depth until the user decides (they are in the Gaia Catalogue of Nearby Stars): see the note in the file. */
export const HELD = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'cosmos-v2', 'doubtful-held.json'), 'utf8')).stars.map((s) => [BigInt(s.id), s]));
/** The columns of distances.bin (numbers sorted by id) and find(id: BigInt) -> its row, or -1. */
export function readDistances(dir = DIR) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'distances.json'), 'utf8')); const n = meta.count; const b = fs.readFileSync(path.join(dir, 'distances.bin')); const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); const nc = meta.columns.length;
  if (buf.byteLength !== n * (8 + 8 * nc + 3)) throw new Error('distances.bin: another length'); const ids = new BigInt64Array(buf, 0, n); const d = { meta, n, ids }; meta.columns.forEach((c, i) => { d[c] = new Float64Array(buf, 8 * n * (i + 1), n); }); ['doubtful', 'colour', 'biasGiven'].forEach((c, i) => { d[c] = new Uint8Array(buf, n * (8 + 8 * nc + i), n); });
  d.find = (id) => { let lo = 0; let hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; const v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
  /** Is it taken out of the depth: marked, and not one of those left for the user to decide. */
  d.out = (i) => d.doubtful[i] === 1 && !HELD.has(ids[i]); return d;
}
/** The fits of Malhan & Bailer-Jones 2026 (arXiv:2612.23146) by cell of the sky: of(id) -> { alpha, beta, L }. */
export function readPriors(file = path.join(DIR, 'papers', 'distance_priors_in_pc.csv')) {
  const [head, ...rows] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/); const c = head.split(',').map((x) => x.trim()); const at = ['healpix_id', 'ggd_alpha', 'ggd_beta', 'ggd_L'].map((x) => c.indexOf(x)); if (at.includes(-1)) throw new Error('the columns of the priors have other names');
  const list = rows.map((r) => { const v = r.split(',').map(Number); return at.map((i) => v[i]); }); list.forEach((r, i) => { if (r[0] !== i) throw new Error('the priors are not in order'); }); return { cells: list.length, of(id) { const [, alpha, beta, L] = list[Number(BigInt(id) >> 49n)]; return { alpha, beta, L }; } };
}
