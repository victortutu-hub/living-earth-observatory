// COS-V2-19: the data of the sky seen from another star and of the stars with planets (NOT DEPLOYED; explicitly invoked, after build-constellations.mjs, build-names.mjs and build-background.mjs):
//
//   node tools/cosmos-v2/build-sky.mjs
//
// The bright stars that are points of the background (at infinity) get their distance, so that they can stand at it: every point with G < BRIGHT_G, and those of the
// constellations. The distance of a star is, in this order: that of the constellations (match-constellations.mjs); that of the page, for a star of the depths; else Gaia DR4 (the
// statistical distance) or Hipparcos (van Leeuwen 2007, 1000 / parallax), the one with the smaller relative error, as match-constellations.mjs does. A star whose distance is not
// known better than MOST_ERROR (half the 68 % interval over the distance) stays at infinity and is counted.
// Also: the names of these stars (IAU; Bright Star Catalogue through the HD number), the borders of the constellations (Roman 1987, VizieR VI/42), the stars with planets.
// Asks the ESA Gaia Archive once (tmp/cos-v2-19/cat/); writes tmp/cos-v2-19/data/ (files.json and one file under the hash of its content) and tmp/cos-v2-19/sky-report.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readStarNames, readVizier } from '../build-cosmos.mjs';
import { num, parseCsv, runJob } from '../cosmos-flux-map.mjs';
import { raDecToGalactic } from '../../src/cosmos-v2/engine/background.js';
import { FILES_FORMAT } from '../../src/cosmos-v2/app/data-files.js';
import { ORIGIN, distanceOf } from '../../src/cosmos-v2/engine/star-raw.js';
import { MOST_ERROR, SKY_DATA_FORMAT } from '../../src/cosmos-v2/app/sky.js';
import { intervalOf } from '../../src/cosmos-v2/app/constellations.js';
import { designations } from './build-constellations.mjs';
import { properName, shownName } from '../../src/cosmos-v2/app/names.js';
import { readDistances, readPriors } from './star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const text = (...p) => fs.readFileSync(at(...p), 'utf8'); const read = (...p) => JSON.parse(text(...p));
export const BRIGHT_G = 6.5; const CAT = ['tmp', 'cos-v2-19', 'cat'];
const KEPT = Object.freeze({
  'hip2-hp75.csv': 'SELECT hip, ra, dec, plx, e_plx, pm_ra, pm_de, hp_mag FROM public.hipparcos_newreduction WHERE hp_mag < 7.5',
  ...Object.fromEntries(['nss_acceleration_astro', 'nss_two_body_orbit'].map((t) => [`dr4-${t}.csv`, `SELECT n.source_id, n.parallax, n.parallax_error FROM gaiadr4.${t} AS n JOIN gaiadr4.gaia_source AS g ON g.source_id = n.source_id WHERE g.phot_g_mean_mag < 6.7 AND n.parallax IS NOT NULL`])),
});
/** The Gaia rows with G < 6.7 of cosmos-flux-map.mjs, with what the distance needs: asked by the ids, 1,500 at a time (a search by magnitude runs into the time limit of the archive). */
async function brightRows() {
  const f = at(...CAT, 'dr4-g67.csv'); if (!fs.existsSync(f)) {
    const ids = read('tmp', 'cos-v2-11', 'raw', 'bright-G7.06.json').rows.filter((r) => num(r.phot_g_mean_mag) < 6.7).map((r) => r.source_id); const out = []; fs.mkdirSync(at(...CAT), { recursive: true });
    for (let i = 0; i < ids.length; i += 1500) { const lines = (await runJob(`SELECT source_id, ra, dec, parallax, parallax_error, tentative_parallax_bias AS bias, phot_g_mean_mag FROM gaiadr4.gaia_source WHERE source_id IN (${ids.slice(i, i + 1500).join(',')})`)).text.trim().split(/\r?\n/); out.push(...(i ? lines.slice(1) : lines)); }
    if (out.length !== ids.length + 1) throw new Error(`${out.length - 1} rows of ${ids.length}`); fs.writeFileSync(f, `${out.join('\n')}\n`);
  }
  return parseCsv(fs.readFileSync(f, 'utf8'));
}
async function kept(name) { const f = at(...CAT, name); if (!fs.existsSync(f)) { fs.mkdirSync(at(...CAT), { recursive: true }); fs.writeFileSync(f, (await runJob(KEPT[name])).text); } return parseCsv(fs.readFileSync(f, 'utf8')); }
/** The borders: VizieR VI/42 as [ra low (h), ra up (h), dec low (deg), abbreviation], equinox B1875, in the order of the table (the first that holds a place is its constellation). */
export function readBorders(tsv) { return tsv.split(/\r?\n/).map((l) => /^\s*([\d.]+)\t\s*([\d.]+)\t\s*([+-]?[\d.]+)\t(\w{3})\s*$/.exec(l)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), m[4]]); }
/** Half the 68 % interval over the distance; Infinity without a far end. */
export const errorOf = (d) => (d.dist84 === null || d.dist16 === null || d.open ? Infinity : (d.dist84 - d.dist16) / (2 * d.dist50));

async function main() {
  const [rows, hipRows, acc, orb] = await Promise.all([brightRows(), ...Object.keys(KEPT).map((n) => kept(n))]); const index = read('tmp', 'cos-v2-06', 'index.json'); const M = index.matrixIcrsToGalactic; const report = read('tmp', 'cos-v2-13', 'map-report.json');
  // ---- the points, in the order of the page (pack-loading.mjs: by G), as build-constellations.mjs
  const bg = read('tmp', 'cos-v2-13', 'background', 'background.json'); const N = bg.bright.count; const b = fs.readFileSync(at('tmp', 'cos-v2-13', 'background', bg.bright.file)); const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 28)); const flags = new Uint8Array(b.buffer.slice(b.byteOffset + N * 28, b.byteOffset + N * 30));
  const order = Array.from({ length: N }, (_, i) => i).sort((x, y) => f[x * 7 + 3] - f[y * 7 + 3]); const key = (v) => v.map((x) => Math.fround(x)).join(',');
  const figures = read('tmp', 'cos-v2-16', 'data', 'files.json'); const cons = JSON.parse(zlib.gunzipSync(fs.readFileSync(at('tmp', 'cos-v2-16', 'data', figures.files['constellations.json'].file)))); if (cons.levelsBuiltAt !== index.builtAt || cons.points !== N) throw new Error('the constellations are of another build'); const inFigure = new Map(); cons.stars.forEach((s, i) => { for (const p of s.p ?? []) inFigure.set(p, i); });
  const gaiaAt = new Map(rows.map((r) => [key([...raDecToGalactic(M, num(r.ra), num(r.dec)), num(r.phot_g_mean_mag)]), r])); const lostAt = new Map(report.hipMissing.map((h) => [key([...raDecToGalactic(M, h.ra, h.dec), h.g]), h]));
  const firsts = []; let first = 0; for (const x of index.blocks) { firsts.push(first); first += x.count; } const otherAt = new Map(index.nonGaia.map((e) => [key([...raDecToGalactic(M, e.raJ2000, e.decJ2000), e.gMag]), { ...e, k: firsts[e.block] + e.index }]));
  // ---- the lists that link the numbers
  const hip2 = new Map(hipRows.map((r) => [r.hip, r])); const nss = new Map([...orb.map((r) => [r.source_id, { ...r, origin: 2 }]), ...acc.map((r) => [r.source_id, { ...r, origin: 1 }])]); const ids = new Set(rows.map((r) => r.source_id)); const hipOf = new Map(); const twice = new Set();
  for (const r of parseCsv(text('tmp', 'cos01', 'source', 'dr4-hip-all.csv'))) if (ids.has(r.source_id) && r.probable_match === 'true') { if (hipOf.has(r.source_id) && hipOf.get(r.source_id) !== r.hip) twice.add(r.source_id); hipOf.set(r.source_id, r.hip); } for (const i of twice) hipOf.delete(i);
  // a star of Gaia the archive links to no HIP number: the Hipparcos star within 1 arcsec of it (moved to the epoch of DR4), when there is one of a similar magnitude
  const near = hipRows.map((r) => { const dt = 2017.5 - 1991.25; const dec = num(r.dec); const c = Math.cos((dec * Math.PI) / 180); return { hip: r.hip, ra: num(r.ra) + (dt * num(r.pm_ra)) / 3.6e6 / c, dec: dec + (dt * num(r.pm_de)) / 3.6e6, c, mag: num(r.hp_mag) }; });
  const byPlace = (r) => { const ra = num(r.ra); const dec = num(r.dec); const l = near.filter((h) => Math.abs(h.dec - dec) < 1 / 3600 && 3600 * Math.hypot((h.ra - ra) * h.c, h.dec - dec) < 1 && Math.abs(h.mag - num(r.phot_g_mean_mag)) < 2); return l.length === 1 ? l[0].hip : null; };
  const n = index.counts.stars; const check = fs.readFileSync(at('tmp', 'cos-v2-06', 'tiles-check.bin')); const all = new BigInt64Array(check.buffer.slice(check.byteOffset, check.byteOffset + 8 * n)); const asked = new Map(rows.map((r) => [BigInt(r.source_id), r.source_id])); const kOf = new Map(); for (let k = 0; k < n; k += 1) { const i = asked.get(all[k]); if (i) kOf.set(i, k); }
  const D = readDistances(); const priors = readPriors(); const iau = new Map(readStarNames(text('tmp', 'cos01', 'source', 'iau-csn.txt')).filter((x) => x.hip).map((x) => [String(x.hip), x.name]));
  const bsc = new Map(readVizier(text('tmp', 'cos-v2-16', 'cat', 'bsc.tsv')).filter((r) => r.HD).map((r) => [r.HD, r])); const hdOf = new Map(readVizier(text('tmp', 'cos01', 'source', 'hip-hd.tsv')).map((r) => [r.HIP, r.HD])); const v1 = read('assets', 'cosmos', 'cosmos-names.json'); const v1Name = new Map([...v1.entries, ...v1.supplement.entries].filter((e) => e.gaiaDr4).map((e) => [e.gaiaDr4, e.name]));
  const file20 = read('tmp', 'cos-v2-20', 'data', 'files.json').files['names.json'].file; const names = JSON.parse(zlib.gunzipSync(fs.readFileSync(at('tmp', 'cos-v2-20', 'data', file20)))); if (names.levelsBuiltAt !== index.builtAt) throw new Error('run tools/cosmos-v2/build-names.mjs first'); const titleOfK = new Map(names.stars.filter((s) => s.k !== null).map((s) => [s.k, s.title])); // COS-V2-20: one name per star, on every list
  const rawName = (hip, id) => { const r = hip ? bsc.get(hdOf.get(hip)) : null; return (hip && iau.get(hip)) || (id && v1Name.get(id)) || (r && (designations(r.Name.replace(/\s+/g, ' ').trim())[0] ?? `HR ${r.HR}`)) || (hip ? `HIP ${hip}` : `Gaia DR4 ${id}`); }; const nameOf = (hip, id) => properName(rawName(hip, id));

  // ---- every bright point: its distance
  const stars = []; const count = { points: 0, placed: 0, poor: 0, none: 0, figure: 0, page: 0, gaia: 0, hipparcos: 0, disagree: 0, stayed: [] };
  for (let p = 0; p < N; p += 1) {
    const i = order[p]; const g = f[i * 7 + 3]; const own = inFigure.get(p); if (g >= BRIGHT_G && own === undefined) { if (g > 8) break; continue; } if (g < BRIGHT_G) count.points += 1; const where = key([f[i * 7], f[i * 7 + 1], f[i * 7 + 2], g]); const r = gaiaAt.get(where); const o = otherAt.get(where); const h = lostAt.get(where); if (!r && !o && !h) throw new Error(`point ${p} (G ${g}): no row`); if (flags[i * 2 + 1] !== (r ? 0 : o ? 1 : 2)) throw new Error(`point ${p}: another source`);
    const id = r?.source_id ?? null; const hip = own !== undefined ? (cons.stars[own].hip === null ? null : String(cons.stars[own].hip)) : o?.hip ? String(o.hip) : h?.hip ?? hipOf.get(id) ?? (r && num(r.parallax) === null && !nss.has(id) ? byPlace(r) : null); let d = null; let from = 'none'; let k = o?.k ?? (id ? kOf.get(id) ?? null : null);
    if (own !== undefined) { d = intervalOf(cons.stars[own]); from = 'figure'; k = cons.stars[own].k; } else if (k !== null) { if (o) d = distanceOf({ parallax: o.parallaxMas, parallaxError: o.parallaxErrorMas }); else { const x = D.find(BigInt(id)); d = { dist50: D.med[x], dist16: D.lo[x], dist84: D.hi[x] }; } from = 'page'; } else {
      const own2 = r && num(r.parallax) !== null ? { parallax: num(r.parallax), error: num(r.parallax_error) } : id && nss.has(id) ? { parallax: num(nss.get(id).parallax), error: num(nss.get(id).parallax_error), origin: nss.get(id).origin } : null; const x = hip ? hip2.get(hip) : null; const list = [own2 && { ...own2, source: 'gaia' }, x && { parallax: num(x.plx), error: num(x.e_plx), source: 'hipparcos' }].filter((v) => v && v.parallax > 0 && v.error > 0).sort((u, v) => u.error / u.parallax - v.error / v.parallax);
      if (list.length > 1 && Math.abs(list[0].parallax - list[1].parallax) > 3 * Math.hypot(list[0].error, list[1].error)) count.disagree += 1; if (list.length) { [{ source: from }] = list; d = distanceOf({ parallax: list[0].parallax, parallaxError: list[0].error, prior: from === 'gaia' ? { bias: num(r.bias), ...priors.of(id) } : null }); }
    }
    const e = d ? errorOf(d) : Infinity; const good = e < MOST_ERROR; if (g < BRIGHT_G) { count[good ? 'placed' : from === 'none' ? 'none' : 'poor'] += 1; if (good && from !== 'none') count[from] += 1; if (!good) count.stayed.push([nameOf(hip, id) + (id || hip ? '' : JSON.stringify(o ?? h)), Number(g.toFixed(2)), Number.isFinite(e) ? Number((100 * e).toFixed(0)) : null]); }
    stars.push({ p, k, name: titleOfK.get(k) ?? (own !== undefined ? properName(cons.stars[own].name) : nameOf(hip, id)), d: good ? d : null });
  }
  // ---- the borders, and the stars with planets
  const borders = readBorders(text('tmp', 'cos-v2-19', 'cat', 'vi42.tsv')); if (borders.length !== 357 || new Set(borders.map((x) => x[3])).size !== 88) throw new Error(`the borders: ${borders.length} rows`);
  const raw = read('tmp', 'cos-v2-13', 'star-raw', 'star-raw.json'); const named = new Map(raw.named); const meta = read('assets', 'cosmos', 'cosmos-meta.json'); const list = meta.sources.find((s) => s.name === 'nasa-pscomppars.json'); const planets = []; let left = 0; const nonGaiaAt = new Map(index.nonGaia.map((e) => [firsts[e.block] + e.index, e]));
  for (const e of v1.entries) { if (!e.planets?.length) continue; const k = named.get(e.i); if (k === undefined) { left += 1; continue; } const o = nonGaiaAt.get(k); const pc = o ? o.distPc : D.med[D.find(all[k])]; const title = titleOfK.get(k) ?? shownName(e.name); planets.push([k, title, Number(pc.toPrecision(6)), e.planets.length, e.planets.filter((x) => x.controversial).length, [e.name, ...(e.aliases ?? [])].filter((x) => shownName(x) !== title)]); /* the other names: found too */ } planets.sort((x, y) => x[2] - y[2]);
  const six = (v) => (v === null ? null : Number(v.toPrecision(7))); const col = (get) => stars.map(get);
  const data = { format: SKY_DATA_FORMAT, levelsBuiltAt: index.builtAt, points: N, brightG: BRIGHT_G, mostError: MOST_ERROR, stars: { p: col((s) => s.p), k: col((s) => s.k), name: col((s) => s.name), d50: col((s) => six(s.d?.dist50 ?? null)), d16: col((s) => six(s.d?.dist16 ?? null)), d84: col((s) => six(s.d?.dist84 ?? null)) }, borders, names: Object.fromEntries(cons.constellations.map((c) => [c.abbr, c.name])),
    planets: { source: 'NASA Exoplanet Archive', table: 'pscomppars', date: list.date, stars: planets } };
  const body = Buffer.from(JSON.stringify(data)); const gz = zlib.gzipSync(body, { level: 9 }); const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16); const out = at('tmp', 'cos-v2-19', 'data'); fs.mkdirSync(out, { recursive: true }); const file = `sky.${hash}.gz.bin`;
  for (const x of fs.readdirSync(out)) if (/^sky\.[0-9a-f]{16}\.gz\.bin$/.test(x) && x !== file) fs.unlinkSync(path.join(out, x)); // of an earlier run of this tool
  fs.writeFileSync(path.join(out, file), gz); fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify({ format: FILES_FORMAT, build: hash, files: { 'sky.json': { file, bytes: gz.length, raw: body.length } } }));
  const { stayed, ...counts } = count; fs.writeFileSync(at('tmp', 'cos-v2-19', 'sky-report.json'), JSON.stringify({ ...counts, planets: planets.length, planetsInAll: planets.reduce((s, x) => s + x[3], 0), hostsLeftOut: left, origins: ORIGIN.length, stayed }, null, 1));
  console.log(JSON.stringify({ ...counts, planets: planets.length, planetsInAll: planets.reduce((s, x) => s + x[3], 0), hostsLeftOut: left, date: list.date, bytes: body.length, packed: gz.length })); console.log('the brightest that stay at infinity:', JSON.stringify(stayed.slice(0, 25)));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
