// COS-V2-20: the names of the stars of Living Cosmos v2 in one list, for the search and for "Pick a year" (NOT DEPLOYED; explicitly invoked, after build-constellations.mjs):
//
//   node tools/cosmos-v2/build-names.mjs
//
// The names: those of v1 (assets/cosmos/cosmos-names.json), of the constellations (tmp/cos-v2-16/data), and every Bayer letter and Flamsteed number of the Bright Star Catalogue,
// linked through its HD number to Hipparcos and, by the published links, to Gaia DR4. A star of the catalogue that is neither a star of the depths nor of a figure is kept
// with its name alone (k and i null): the search says so instead of finding nothing. Writes tmp/cos-v2-20/data/ (files.json and one file under the hash of its content).
//   stars: [{ k (its number in the level set | null), i (its place among the stars of the constellations | null), title, names (as the data write them, the one the title is made of first), iau (1: that is a name of the IAU), named (1: it has a name, a Bayer letter
//   or a Flamsteed number, so the list of a year may name it), g, d: [d16, d50, d84] pc (68 %; the ends null when the error is not known) | null }]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseCsv, readStarNames, readVizier } from '../build-cosmos.mjs';
import { num } from '../cosmos-flux-map.mjs';
import { hipLinks } from '../cosmos-tiles-checks.mjs';
import { FILES_FORMAT } from '../../src/cosmos-v2/app/data-files.js';
import { NAMES_FORMAT, designationOf, shownName, titleOf } from '../../src/cosmos-v2/app/names.js';
import { nameEntry } from '../../src/cosmos-v2/app/constellations.js';
import { RAW_BYTES, distanceOf } from '../../src/cosmos-v2/engine/star-raw.js';
import { designations } from './build-constellations.mjs';
import { readDistances } from './star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const text = (...p) => fs.readFileSync(at(...p), 'utf8'); const read = (...p) => JSON.parse(text(...p));
/** The kinds of names (names.js titleOf) that a list of a year names: a number of a catalogue is not a name. */
const NAMED = new Set(['IAU', 'traditional', 'Bayer', 'Flamsteed']); const MOST_OFF = 2.5; // magnitudes between the V of the catalogue and the G of the star it is linked to

function main() {
  const index = read('tmp', 'cos-v2-06', 'index.json'); const n = index.counts.stars; const firsts = []; let first = 0; for (const b of index.blocks) { firsts.push(first); first += b.count; } const other = new Map(index.nonGaia.map((e) => [firsts[e.block] + e.index, e]));
  const rawMeta = read('tmp', 'cos-v2-13', 'star-raw', 'star-raw.json'); if (rawMeta.levelsBuiltAt !== index.builtAt) throw new Error('the published values are of another build'); const raw = fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', rawMeta.file)); const gOf = (k) => { const g = raw.readFloatLE(k * RAW_BYTES + 28); return Number.isNaN(g) ? null : g; };
  const check = fs.readFileSync(at('tmp', 'cos-v2-06', 'tiles-check.bin')); const ids = new BigInt64Array(check.buffer.slice(check.byteOffset, check.byteOffset + 8 * n)); const D = readDistances();
  const f = read('tmp', 'cos-v2-16', 'data', 'files.json').files['constellations.json'].file; const cons = JSON.parse(zlib.gunzipSync(fs.readFileSync(at('tmp', 'cos-v2-16', 'data', f)))); if (cons.levelsBuiltAt !== index.builtAt) throw new Error('the constellations are of another build');
  const distance = (k) => { const o = other.get(k); if (o) { const d = distanceOf({ parallax: o.parallaxMas, parallaxError: o.parallaxErrorMas }); return [d.dist16, d.dist50, d.dist84]; } const x = D.find(ids[k]); return [D.lo[x], D.med[x], D.hi[x]]; };
  // ---- the stars of v1, then those of the constellations: an entry each, as titleOf reads it
  const v1 = read('assets', 'cosmos', 'cosmos-names.json'); const kOf = new Map(rawMeta.named); const byK = new Map(); const rows = []; const add = (row) => { rows.push(row); if (row.k !== null) byK.set(row.k, row); return row; };
  for (const e of [...v1.entries, ...v1.supplement.entries]) { const k = kOf.get(e.i); if (k === undefined) continue; if (byK.has(k)) throw new Error(`two entries of v1 for star ${k}`); add({ k, i: null, entry: e, names: new Set([e.name, ...(e.aliases ?? []), ...(e.hip ? [`HIP ${e.hip}`] : [])].filter(Boolean)) }); }
  const byHip = new Map(); cons.stars.forEach((s, i) => { const e = nameEntry(s, i); const old = s.k === null ? null : byK.get(s.k); const row = old ?? add({ k: s.k, i, entry: e, names: new Set() }); for (const x of [e.name, ...(e.aliases ?? [])]) row.names.add(x); if (s.hip !== null) { row.names.add(`HIP ${s.hip}`); byHip.set(String(s.hip), row); } });
  // ---- the Bayer letters and Flamsteed numbers of the Bright Star Catalogue
  const source = (x) => text('tmp', 'cos01', 'source', x); const hipOf = new Map(readVizier(source('hip-hd.tsv')).filter((r) => r.HD).map((r) => [r.HD, r.HIP])); const iau = new Map(readStarNames(source('iau-csn.txt')).filter((x) => x.hip).map((x) => [String(x.hip), x.name]));
  const links = hipLinks({ bestNeighbour: parseCsv(source('dr4-hip-all.csv')), kervella: readVizier(source('kervella2022-hip-edr3.tsv')), neighbourhood: [...parseCsv(source('dr4-kervella-xhip.csv')), ...parseCsv(source('dr4-figures-kervella.csv'))] });
  const wanted = new Map(); const bsc = readVizier(text('tmp', 'cos-v2-16', 'cat', 'bsc.tsv')).map((r) => ({ hr: r.HR, hip: hipOf.get(r.HD) ?? null, v: num(r.Vmag), names: designations((r.Name ?? '').replace(/\s+/g, ' ').trim()) })).filter((r) => r.names.length);
  for (const r of bsc) for (const id of (r.hip && links.get(r.hip)) || []) wanted.set(BigInt(id), null); for (let k = 0; k < n; k += 1) if (wanted.has(ids[k])) wanted.set(ids[k], k); const kOfHip = new Map([...other].filter(([, e]) => e.hip).map(([k, e]) => [String(e.hip), k])); const count = { catalogue: bsc.length, bayer: 0, depths: 0, figures: 0, alone: 0, bayerAlone: 0, off: [] };
  for (const r of bsc) {
    const bayer = r.names.some((x) => designationOf(x)?.kind === 'Bayer'); if (bayer) count.bayer += 1; let row = r.hip ? byHip.get(r.hip) ?? null : null; if (row?.k === null) count.figures += 1; else if (!row && r.hip) { const own = kOfHip.get(r.hip); const ks = own !== undefined ? [own] : [...(links.get(r.hip) ?? [])].map((id) => wanted.get(BigInt(id))).filter((k) => k !== null && k !== undefined); const k = ks.sort((a, b) => (gOf(a) ?? 99) - (gOf(b) ?? 99))[0]; if (k !== undefined) { if (Math.abs((gOf(k) ?? 99) - r.v) > MOST_OFF) count.off.push([r.hr, r.names[0], r.v, gOf(k)]); else row = byK.get(k) ?? add({ k, i: null, entry: null, names: new Set([`HIP ${r.hip}`]) }); } }
    if (row && row.k !== null) count.depths += 1; if (!row) { count.alone += 1; if (bayer) count.bayerAlone += 1; row = add({ k: null, i: null, entry: null, names: new Set(), v: r.v }); if (r.hip) row.names.add(`HIP ${r.hip}`); }
    const proper = r.hip ? iau.get(r.hip) : null; if (!row.entry) row.entry = { name: proper ?? r.names[0], aliases: r.names.slice(proper ? 0 : 1), nameSource: proper ? 'IAU Catalog of Star Names' : 'Bright Star Catalogue' }; else if (row.entry.i !== undefined && !titleKind(row.entry)) row.better = { name: proper ?? r.names[0], aliases: [row.entry.name], nameSource: proper ? 'IAU Catalog of Star Names' : 'Bright Star Catalogue' }; for (const x of [proper, ...r.names, `HR ${r.hr}`]) if (x) row.names.add(x);
  }
  function titleKind(e) { return NAMED.has(titleOf(e)?.kind); }
  const round = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toPrecision(7))); const stars = rows.map((r) => {
    const t = titleOf(r.better ?? r.entry); const s = r.i !== null ? cons.stars[r.i] : null; let d = null; if (r.k !== null) d = distance(r.k).map(round); return { k: r.k, i: r.k === null ? r.i : null, title: t?.text ?? shownName([...r.names][0]), names: [...new Set([t?.raw ?? (r.better ?? r.entry).name, ...r.names])], ...(t?.kind === 'IAU' ? { iau: 1 } : {}), named: NAMED.has(t?.kind) || Boolean(s?.iau) ? 1 : 0, g: round(r.k !== null ? gOf(r.k) : s?.g ?? r.v ?? null), d };
  });
  // a second star of a pair that has only its name, the same as the first's: once is enough
  const titles = new Set(stars.filter((s) => s.k !== null || s.i !== null).map((s) => s.title)); const kept = stars.filter((s) => { if (s.k !== null || s.i !== null) return true; if (titles.has(s.title)) return false; titles.add(s.title); return true; }); count.alone = kept.filter((s) => s.k === null && s.i === null).length; count.bayerAlone = kept.filter((s) => s.k === null && s.i === null && s.names.some((x) => designationOf(x)?.kind === 'Bayer')).length;
  const body = Buffer.from(JSON.stringify({ format: NAMES_FORMAT, levelsBuiltAt: index.builtAt, stars: kept })); const gz = zlib.gzipSync(body, { level: 9 }); const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16); const out = at('tmp', 'cos-v2-20', 'data'); fs.mkdirSync(out, { recursive: true }); const file = `names.${hash}.gz.bin`;
  for (const x of fs.readdirSync(out)) if (/^names\.[0-9a-f]{16}\.gz\.bin$/.test(x) && x !== file) fs.unlinkSync(path.join(out, x)); // of an earlier run of this tool
  fs.writeFileSync(path.join(out, file), gz); fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify({ format: FILES_FORMAT, build: hash, files: { 'names.json': { file, bytes: gz.length, raw: body.length } } }));
  console.log(JSON.stringify({ stars: kept.length, named: kept.filter((s) => s.named && s.k !== null).length, ...count, bytes: body.length, packed: gz.length })); return kept;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
