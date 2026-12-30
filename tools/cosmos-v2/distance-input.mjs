// COS-V2-18: every Gaia star that can be in the depth, once, as plain columns for distances.py (local only, explicitly invoked). Reads the rows the level set is built from (tmp/cos01/source, tmp/cos-v2-03/raw),
// those just beyond 300 pc and the bias of the parallax (tools/cosmos-v2/fetch-distances.mjs), and the quality columns of both (fetch-quality.mjs). Writes tmp/cos-v2-18/input/:
//   stars.bin    n x int64 source_id, then n x float64 of each of STAR_COLUMNS         quality.bin   m x int64 source_id, then m x float64 of each of QUALITY_COLUMNS (both signs of the parallax: the mirror too)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INNER_FILES } from '../cosmos-dust-input.mjs';
import { RAW18 } from './fetch-distances.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const at = (...p) => path.join(ROOT, 'tmp', ...p); const OUT = at('cos-v2-18', 'input'); const t0 = Date.now(); const say = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s: ${s}`);
export const STAR_COLUMNS = ['plx', 'err', 'g', 'bp_rp', 'ra', 'dec', 'bias', 'origin']; // origin: 0 Gaia's own table, 1 a solution of a double star
export const QUALITY_COLUMNS = ['plx', 'poe', 'g', 'bp_rp', 'origin', 's5', 'gof', 'aen', 'ruwe', 'vp', 'mp', 'ha', 'hg', 'bpoe', 'cstar', 'ecl_lat', 'bias'];
const ORIGIN = ['', 'all_source_astrometry', 'gaia_source_environment', 'crowded_field_source', 'nss_two_body_orbit', 'nss_acceleration_astro', 'nss_vim_fl', 'nss_multiple_orbits'];
const num = (v) => (v === '' || v === undefined || v === 'null' ? NaN : Number(v));
/** The rows of a kept answer: the wanted columns by name, a missing column is undefined. */
function* rows(file, want) { const t = fs.readFileSync(file, 'latin1'); let p = t.indexOf('\n') + 1; const head = t.slice(0, p).trim().split(','); const c = want.map((w) => head.indexOf(w)); while (p < t.length) { let e = t.indexOf('\n', p); if (e < 0) e = t.length; if (e > p) { const v = t.slice(p, e).trim().split(','); yield c.map((i) => (i < 0 ? undefined : v[i])); } p = e + 1; } }
const files = (dir, kind) => fs.readdirSync(dir).filter((f) => f.startsWith(`${kind}-`) && f.endsWith('.csv')).sort().map((f) => path.join(dir, f));
/** Numbers of rows by source_id: sorted ids and a search in them (a Map of eight million BigInt is too heavy). */
function sorted(ids) { const order = Uint32Array.from({ length: ids.length }, (_, i) => i).sort((a, b) => (ids[a] < ids[b] ? -1 : ids[a] > ids[b] ? 1 : a - b)); const s = BigInt64Array.from(order, (i) => ids[i]); return (id) => { let lo = 0; let hi = s.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (s[m] < id) lo = m + 1; else if (s[m] > id) hi = m - 1; else return order[m]; } return -1; }; }
const grow = (n) => { const ids = []; const cols = []; return { ids, cols, add(id, v) { ids.push(id); for (let i = 0; i < n; i += 1) (cols[i] ??= []).push(v[i]); } }; };
function write(name, ids, cols, names, extra = {}) { const n = ids.length; const fd = fs.openSync(path.join(OUT, `${name}.bin`), 'w'); fs.writeSync(fd, new Uint8Array(BigInt64Array.from(ids).buffer)); for (const c of cols) fs.writeSync(fd, new Uint8Array(Float64Array.from(c).buffer)); fs.closeSync(fd); fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ count: n, columns: names, ...extra }, null, 1)); say(`${name}: ${n}`); }

fs.mkdirSync(OUT, { recursive: true });
const biasIds = []; const biasOf = []; for (const kind of ['bias', 'edge', 'special', 'nssAcceleration', 'nssOrbit']) for (const f of files(RAW18, kind)) for (const [id, b] of rows(f, ['source_id', 'bias'])) { biasIds.push(BigInt(id)); biasOf.push(num(b)); }
const findBias = sorted(BigInt64Array.from(biasIds)); const bias = (id) => { const i = findBias(id); return i < 0 ? NaN : biasOf[i]; }; say(`bias of ${biasIds.length} sources`);
const S = grow(STAR_COLUMNS.length); const seen = new Set(); const WANT = ['source_id', 'parallax', 'parallax_error', 'phot_g_mean_mag', 'bp_rp', 'ra', 'dec']; const counts = {};
const list = [...INNER_FILES.map((f) => at('cos01', 'source', f)), ...files(at('cos-v2-03', 'raw'), 'gaia'), ...files(at('cos-v2-03', 'raw'), 'nssAcceleration'), ...files(at('cos-v2-03', 'raw'), 'nssOrbit'), ...['edge', 'nssAcceleration', 'nssOrbit'].flatMap((k) => files(RAW18, k))];
for (const f of list) { const nss = /nss/i.test(path.basename(f)) ? 1 : 0; let used = 0; for (const r of rows(f, WANT)) { const id = BigInt(r[0]); const p = num(r[1]); const e = num(r[2]); const key = r[0]; if (!(p > 0) || !(e > 0) || seen.has(key)) continue; seen.add(key); S.add(id, [p, e, num(r[3]), num(r[4]), num(r[5]), num(r[6]), bias(id), nss]); used += 1; } const label = path.basename(f).replace(/-\d+.*$/, ''); counts[label] = (counts[label] ?? 0) + used; }
seen.clear(); say(JSON.stringify(counts)); write('stars', S.ids, S.cols, STAR_COLUMNS, { counts });
const Q = grow(QUALITY_COLUMNS.length); const q = QUALITY_COLUMNS.slice(0, -1); for (const f of [...files(at('cos-v2-17b', 'raw'), 'both'), ...files(RAW18, 'edge')]) for (const r of rows(f, ['source_id', ...q])) { const id = BigInt(r[0]); Q.add(id, [...q.map((c, i) => (c === 'origin' ? Math.max(-1, ORIGIN.indexOf(r[i + 1])) : num(r[i + 1]))), bias(id)]); }
write('quality', Q.ids, Q.cols, QUALITY_COLUMNS);
