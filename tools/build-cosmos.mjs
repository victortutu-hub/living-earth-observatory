// COS-01: builds assets/cosmos/ (the data of Living Cosmos: the stars within 100 pc) from public catalogues kept OUT of git:
//   - Gaia DR4 (ESA Gaia Archive, TAP): the stars; GCNS (GAVO, TAP): comparison, and the list of bright stars missing from Gaia;
//   - NASA Exoplanet Archive (TAP): the planets;
//   - the dwarf colour-temperature table of E. Mamajek and the IAU Catalog of Star Names.
// Every raw file is read from tmp/cos01/source/ and checked against the sha256 recorded in RECORDED (refused if it differs).
// No value is typed by hand except published constants, each with its citation. No new dependency.
//
// Usage:
//   node tools/build-cosmos.mjs --fetch            download the missing sources into tmp/cos01/source (network; tools/ only)
//   node tools/build-cosmos.mjs [--out <dir>]      build from the local sources (never overwrites an existing file)
//   node tools/build-cosmos.mjs --force            the same, replacing the files of the output directory
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const SOURCE_DIR = path.join(ROOT, 'tmp', 'cos01', 'source');
export const OUT_DIR = path.join(ROOT, 'assets', 'cosmos');

const GAIA_TAP = 'https://gea.esac.esa.int/tap-server/tap';
const GAVO_TAP = 'https://dc.g-vo.org/__system__/tap/run';
const NASA_TAP = 'https://exoplanetarchive.ipac.caltech.edu/TAP';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---- Queries. The archive stops an anonymous job after 60 s and 50 000 rows. gaia_source is stored in the order of
// source_id (a position on the sky), so the selections are cut into source_id ranges; the parts are joined and sorted here.
const GS = ['source_id', 'ra', 'dec', 'parallax', 'parallax_error', 'tentative_parallax_bias', 'pmra', 'pmdec', 'phot_g_mean_mag', 'phot_bp_mean_mag', 'phot_rp_mean_mag', 'bp_rp', 'radial_velocity', 'ruwe', 'unreliable_astrometry', 'astrometry_origin', 'unreliable_g_photometry', 'teff', 'ap_origin', 'ref_epoch'];
const NSS_SKIP = ['parallax', 'parallax_error', 'pmra', 'pmdec'];
const gsCols = (skip = []) => GS.filter((c) => !skip.includes(c)).map((c) => `g.${c}`).join(', ');
const STEP = 200000000000000000n; // 0.2e18; the largest source_id is below 6.92e18 (12 HEALPix base cells x 2^59)
const SKY = Array.from({ length: 35 }, (_, i) => [STEP * BigInt(i), STEP * BigInt(i + 1)]);
// A sliced query is a list of ranges; a range the archive cannot finish in 60 s is halved (see part).
const sliced = (column, make) => SKY.map((r) => Object.assign((a, b) => make(`${column} >= ${a} AND ${column} < ${b}`), { range: r }));
const gaia = (name, queries, sort) => ({ name, base: GAIA_TAP, format: 'csv', queries: [queries].flat(), sort });
const nss = (table, types, origin) => `SELECT ${gsCols(NSS_SKIP)}, a.parallax, a.parallax_error, a.pmra, a.pmdec, a.solution_type FROM gaiadr4.${table} AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.parallax >= 10 AND a.solution_type IN (${types}) AND g.astrometry_origin = '${origin}' AND g.parallax IS NULL`;
const QUERIES = [
  gaia('dr4-selection.csv', sliced('g.source_id', (r) => `SELECT ${gsCols()} FROM gaiadr4.gaia_source AS g WHERE ${r} AND g.parallax >= 10 AND g.parallax_over_error >= 5 AND (g.unreliable_astrometry = 'false' OR g.unreliable_astrometry IS NULL)`), ['source_id']),
  gaia('dr4-nss-acceleration.csv', nss('nss_acceleration_astro', "'JerkColour'", 'nss_acceleration_astro'), ['source_id']),
  gaia('dr4-nss-orbit.csv', nss('nss_two_body_orbit', "'OrbitalPoorlyConstrained', 'AstroSpectroSB2'", 'nss_two_body_orbit'), ['source_id']),
  gaia('dr4-nearest-dynamics.csv', 'SELECT source_id, dr3_source_id, common_name, simbad, gliese, hip, objtype, sptype, model_type, parallax, parallax_error, distance_pc, distance_pc_error FROM gaiadr4.nearest_stars_dynamics', ['source_id', 'model_type']),
  gaia('dr4-nearest-rows.csv', `SELECT DISTINCT ${gsCols()} FROM gaiadr4.gaia_source AS g JOIN gaiadr4.nearest_stars_dynamics AS n ON n.source_id = g.source_id`, ['source_id']),
  gaia('dr4-bright-astrometry.csv', 'SELECT source_id, designation, ra, dec, parallax, parallax_error, ref_epoch FROM gaiadr4.bright_source_astrometry', ['source_id']),
  gaia('dr4-gcns-match.csv', sliced('c.source_id', (r) => `SELECT c.source_id AS dr3_source_id, n.source_id, n.angular_distance, n.magnitude_difference, n.probable_match, g.parallax, g.parallax_error, g.ruwe, g.unreliable_astrometry, g.astrometry_origin, g.bp_rp, g.phot_g_mean_mag FROM external.gaiaedr3_gcns_main_1 AS c JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = c.source_id LEFT JOIN gaiadr4.gaia_source AS g ON g.source_id = n.source_id WHERE ${r}`), ['dr3_source_id', 'source_id']),
  gaia('dr4-counts.csv', [
    "SELECT 0 AS q, 'all' AS cut, astrometry_origin, unreliable_astrometry, COUNT(*) AS n FROM gaiadr4.gaia_source WHERE parallax >= 10 GROUP BY astrometry_origin, unreliable_astrometry",
    ...[5, 10].flatMap((q) => ['', ' AND ruwe < 1.4'].map((cut) => `SELECT ${q} AS q, '${cut ? 'ruwe<1.4' : 'all'}' AS cut, astrometry_origin, unreliable_astrometry, COUNT(*) AS n FROM gaiadr4.gaia_source WHERE parallax >= 10 AND parallax_over_error >= ${q}${cut} GROUP BY astrometry_origin, unreliable_astrometry`)),
  ], ['q', 'cut', 'astrometry_origin', 'unreliable_astrometry']),
  { name: 'gcns-main.csv', base: GAVO_TAP, format: 'csv', maxrec: 400000, queries: ['SELECT source_id, ra, dec, parallax, parallax_error, pmra, pmdec, phot_g_mean_mag, phot_bp_mean_mag, phot_rp_mean_mag, adoptedrv, ruwe, gcns_prob, dist_16, dist_50, dist_84 FROM gcns.main'], sort: ['source_id'] },
  { name: 'gcns-missing.csv', base: GAVO_TAP, format: 'csv', maxrec: 10000, queries: ['SELECT main_id, ra, dec, plx_value, plx_bibcode, otype FROM gcns.missing_10mas'], sort: ['main_id'] },
  { name: 'nasa-pscomppars.json', base: NASA_TAP, format: 'json', sync: true, queries: ['select pl_name,hostname,gaia_dr4_id,gaia_dr3_id,gaia_dr2_id,sy_dist,discoverymethod,disc_year,pl_orbper,pl_rade,pl_bmasse,pl_bmassprov,pl_controv_flag from pscomppars where sy_dist<=100 order by pl_name'] },
  { name: 'nasa-hosts-hip.json', base: NASA_TAP, format: 'json', sync: true, queries: ['select distinct hostname,hip_name from pscomppars where sy_dist<=100 and hip_name is not null order by hostname'] },
];
// VizieR through its mirror at the CfA: the TAP service of the CDS did not answer on 2026-12-20. The mirror gives the same tables.
const VIZIER = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv';
const vizier = (table, cols, hips) => `${VIZIER}?-source=${table}${hips ? `&HIP=${hips}` : ''}&-out=${cols}&-out.max=unlimited`;
const FILES = [
  { name: 'bayer-flamsteed-hip.tsv', url: vizier('IV/27A/catalog', 'HD,HIP,HR,Bayer,Fl,Cst,Vmag') },
  { name: 'mamajek-dwarfs.txt', url: 'https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt' },
  { name: 'iau-csn.txt', url: 'https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt' },
];

// ---- CSV (quoted fields, as the TAP services write them).
export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; } else cell += c; continue; }
    if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.map((r) => { if (r.length !== head.length) throw new Error(`CSV: ${r.length} cells, expected ${head.length}`); return Object.fromEntries(head.map((h, i) => [h, r[i]])); });
}
const read = (name) => fs.readFileSync(path.join(SOURCE_DIR, name), 'utf8');

// ---- Download (only with --fetch; no page ever asks these servers).
async function ok(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} ${(await res.text()).slice(0, 600)}`);
  return res;
}
async function tap({ name, base, format, sync, maxrec }, query) {
  // NASA and GAVO answer directly; the GAVO job queue kept the GCNS query waiting for more than 20 minutes.
  if (sync || base === GAVO_TAP) return Buffer.from(await (await ok(`${base}/sync`, { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', QUERY: query, FORMAT: format, ...(maxrec ? { MAXREC: String(maxrec) } : {}) }) })).arrayBuffer());
  const body = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: format, PHASE: 'RUN', QUERY: query, ...(maxrec ? { MAXREC: String(maxrec) } : {}) });
  const created = await fetch(`${base}/async`, { method: 'POST', body, redirect: 'manual' });
  const job = created.headers.get('location');
  if (!job) throw new Error(`${name}: no job (HTTP ${created.status}) ${(await created.text()).slice(0, 600)}`);
  let phase;
  do { await new Promise((r) => setTimeout(r, 2000)); phase = (await (await ok(`${job}/phase`)).text()).trim(); } while (['PENDING', 'QUEUED', 'EXECUTING', 'RUN'].includes(phase));
  if (phase !== 'COMPLETED') throw new Error(`${name}: ${phase} ${(await (await fetch(`${job}/error`)).text()).slice(0, 900)}`);
  return Buffer.from(await (await ok(`${job}/results/result`)).arrayBuffer());
}

/** The queries that need identifiers read from files already downloaded. */
function dependentQueries() {
  const ids = (list) => [...new Set(list)].sort().join(', ');
  const planets = JSON.parse(read('nasa-pscomppars.json'));
  const pick = (key) => planets.map((p) => (p[key] || '').match(/(\d+)$/)?.[1]).filter(Boolean);
  const hot = parseCsv(read('dr4-selection.csv')).filter((r) => r.ap_origin === 'ap_hot').map((r) => r.source_id);
  const index = readVizier(read('bayer-flamsteed-hip.tsv'));
  const bright = [...new Set(parseCsv(read('gcns-missing.csv')).flatMap((r) => hipCandidates(index, r.main_id)))].sort((a, b) => a - b).join(',');
  const hips = readStarNames(read('iau-csn.txt')).map((s) => s.hip).filter(Boolean);
  const dr2only = planets.filter((p) => p.gaia_dr2_id && !p.gaia_dr3_id && !p.gaia_dr4_id).map((p) => p.gaia_dr2_id.match(/(\d+)$/)[1]);
  return [
    { name: 'hip-new-reduction.tsv', url: vizier('I/311/hip2', 'HIP,Sn,Plx,e_Plx,F2', bright) },
    { name: 'hip-main.tsv', url: vizier('I/239/hip_main', 'HIP,AstroRef,Vmag,B-V,V-I,CombMag,Plx,e_Plx', bright) },
    gaia('dr4-hosts-rows.csv', `SELECT ${gsCols()} FROM gaiadr4.gaia_source AS g WHERE g.source_id IN (${ids([...pick('gaia_dr4_id'), ...pick('gaia_dr3_id')])})`, ['source_id']),
    // Known issue "Incorrect astrophysical parameters in gaia_source for 71,213 sources": ESA's own replacement query.
    gaia('dr4-hot-teff.csv', `SELECT h.source_id, h.flags_esphs, x.teff_gspphot FROM gaiadr4.ap_hot AS h JOIN gaiadr4.ap_xp AS x ON x.source_id = h.source_id WHERE h.source_id IN (${ids(hot)})`, ['source_id']),
    gaia('dr4-hosts-dr3.csv', `SELECT dr3_source_id, source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${ids(pick('gaia_dr3_id'))})`, ['dr3_source_id', 'source_id']),
    gaia('dr3-hosts-dr2.csv', `SELECT a.dr2_source_id, a.dr3_source_id, n.source_id, n.angular_distance, n.magnitude_difference, n.probable_match FROM gaiadr3.dr2_neighbourhood AS a JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = a.dr3_source_id WHERE a.dr2_source_id IN (${ids(dr2only)})`, ['dr2_source_id', 'source_id']),
    gaia('dr4-hip.csv', `SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE h.original_ext_source_id IN (${ids(hips)})`, ['hip', 'source_id']),
  ];
}

const queryText = (q) => (q.range ? q('<a>', '<b>') : q);

async function fetchSources() {
  fs.mkdirSync(SOURCE_DIR, { recursive: true });
  const manifestFile = path.join(SOURCE_DIR, 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
  const get = async (spec) => {
    const file = path.join(SOURCE_DIR, spec.name);
    if (fs.existsSync(file) && manifest[spec.name]) return;
    const t0 = Date.now();
    let buf; let rows;
    if (spec.url) buf = Buffer.from(await (await ok(spec.url)).arrayBuffer());
    else if (spec.sync) buf = await tap(spec, spec.queries[0]);
    else {
      const parts = [];
      for (let i = 0; i < spec.queries.length; i += 1) parts.push(...await part(spec, spec.queries[i], `${spec.name}.${i}`));
      const head = parts[0].split(/\r?\n/, 1)[0].trim();
      const all = parts.flatMap((text) => parseCsv(text));
      const cmp = (a, b) => { for (const k of spec.sort) { const x = a[k]; const y = b[k]; if (x !== y) { if (/^\d+$/.test(x) && /^\d+$/.test(y)) return BigInt(x) < BigInt(y) ? -1 : 1; return x < y ? -1 : 1; } } return 0; };
      all.sort(cmp);
      const cols = parseCsv(`${head}\n${head}\n`)[0]; const keys = Object.keys(cols);
      const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      rows = all.length;
      buf = Buffer.from(`${keys.join(',')}\n${all.map((r) => keys.map((k) => cell(r[k])).join(',')).join('\n')}\n`);
    }
    fs.writeFileSync(file, buf);
    manifest[spec.name] = { url: spec.url || spec.base, query: spec.queries && queryText(spec.queries[0]).slice(0, 1500), queryParts: spec.queries?.length, date: new Date().toISOString().slice(0, 10), bytes: buf.length, rows, sha256: sha256(buf) };
    fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
    console.log(`${spec.name}: ${rows ?? '-'} rows, ${buf.length} B, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  };
  // One part of a query, kept on disk. A range the archive stops at 60 s is cut in two, a broken connection is tried again.
  const part = async (spec, query, name, attempt = 1) => {
    const file = path.join(SOURCE_DIR, 'parts', name);
    if (fs.existsSync(file)) return [fs.readFileSync(file, 'utf8')];
    if (fs.existsSync(path.join(SOURCE_DIR, 'parts', `${name}.0`)) && query.range) return halves(spec, query, name);
    try {
      const buf = await tap(spec, query.range ? query(...query.range) : query);
      const n = parseCsv(buf.toString('utf8')).length;
      if (spec.base === GAIA_TAP && n >= 50000) throw new Error(`ABORTED: ${n} rows, the archive cut the result`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      return [buf.toString('utf8')];
    } catch (error) {
      console.error(`${name}, attempt ${attempt}: ${error.message.slice(0, 120).replace(/\s+/g, ' ')}`);
      if (query.range && /ABORTED/.test(error.message) && attempt >= 2) return halves(spec, query, name);
      if (attempt === 4) throw error;
      return part(spec, query, name, attempt + 1);
    }
  };
  const halves = async (spec, query, name) => {
    const [a, b] = query.range; const mid = (a + b) / 2n; const sub = (r) => Object.assign((x, y) => query(x, y), { range: r });
    return [...await part(spec, sub([a, mid]), `${name}.0`), ...await part(spec, sub([mid, b]), `${name}.1`)];
  };
  // Two jobs at a time: polite to the archives, and heavier loads hit the 60 s limit.
  const run = async (list) => { const queue = [...list]; const errors = []; await Promise.all([0, 1].map(async () => { while (queue.length) { const spec = queue.shift(); try { await get(spec); } catch (e) { errors.push(e.message); console.error(`FAILED ${e.message}`); } } })); if (errors.length) throw new Error(`${errors.length} downloads failed; run --fetch again (finished files are kept)`); };
  await run([...FILES, ...QUERIES]);
  await run(dependentQueries());
}

// ---- VizieR tables (tab separated; lines of # first, then the names, the units and a line of dashes).
export function readVizier(text) {
  const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith('#')); const head = lines[0].split('\t');
  return lines.slice(3).map((l) => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v.trim()])));
}
const designation = (name) => name.replace(/\s+/g, ' ').match(/^\* (\S+) (\w{3})(?: (\w))?$/);
/** The HIP numbers that the index of Kostjuk gives to a SIMBAD name ("* alf CMa"): Flamsteed number, or Bayer letter; a letter
 *  without a number that is not in the index is looked for as its numbered components (* alf Cru: alf01, alf02). */
export function hipCandidates(index, name) {
  const m = designation(name); if (!m) return [];
  const plain = (t) => t.replace('.', '').replace(/^the/, 'tet'); const rows = index.filter((r) => r.Cst === m[2]);
  let hits = /^\d+$/.test(m[1]) ? rows.filter((r) => r.Fl === m[1]) : rows.filter((r) => plain(r.Bayer) === plain(m[1]));
  if (!hits.length && !/\d$/.test(m[1])) hits = rows.filter((r) => plain(r.Bayer).replace(/\d\d$/, '') === plain(m[1]));
  return [...new Set(hits.map((r) => r.HIP).filter(Boolean))];
}

// ---- IAU Catalog of Star Names (fixed columns separated by 2+ spaces or single blanks; the HIP column is read from the right).
export function readStarNames(text) {
  return text.split(/\r?\n/).filter((l) => l && !/^[#$]/.test(l)).map((line) => {
    const name = line.slice(0, 18).trim();
    const m = line.match(/\s(\S+)\s+(\S+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(\d{4}-\d\d-\d\d)/);
    const d = line.slice(36).match(/^(\S.*?)\s{2,}(\S+)\s+(\S+)\s+([A-Z][A-Za-z]{2})\s+(\S+)/);
    if (!m) throw new Error(`IAU-CSN: cannot read "${line}"`);
    return { name, hip: /^\d+$/.test(m[1]) ? m[1] : null, designation: d?.[1] ?? null, bayer: d?.[2] ?? null, con: d?.[4] ?? null, component: d?.[5] ?? null };
  });
}

// ---- The sources used, as downloaded (url, date, size, sha256). The build refuses a file that differs.
export const RECORDED = Object.freeze({
  'nasa-hosts-hip.json': { url: 'https://exoplanetarchive.ipac.caltech.edu/TAP', date: '2026-12-20', bytes: 34408, sha256: '5427a5f386ab39d26ead5a30e05c1c849412fe52b70309b6134217e93afb7337' },
  'bayer-flamsteed-hip.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=IV/27A/catalog&-out=HD,HIP,HR,Bayer,Fl,Cst,Vmag&-out.max=unlimited', date: '2026-12-20', bytes: 145900, sha256: 'a4f556dda24d86bfec0d0a986400e92797905944c3ad365a38bd98bc4c35dfa8' },
  'hip-new-reduction.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/311/hip2&HIP=677,746,2487,2762,3093,3419,5447,6815,7588,8544,8796,8903,9236,9487,9727,9836,9884,10053,10064,10306,10535,10819,10826,11484,11548,12390,12719,13209,13702,13847,14135,14354,14576,15382,16852,21281,21421,23879,24608,25336,25428,27468,28358,28360,28380,28614,28734,30343,30438,31681,32349,32607,33449,36188,36850,37279,37826,38382,42913,45238,46390,46454,48002,48273,48356,48437,49641,49669,49841,49929,50583,51233,52401,53423,54061,54872,55203,57565,57632,57936,58001,59803,60718,61084,61585,61932,62434,62956,64241,65109,65378,65474,67301,67457,67927,68933,69415,69481,69673,70576,71352,71681,71683,71795,72607,72622,74785,75312,76852,76952,77516,78662,81693,82396,84012,85792,86032,86228,87833,88964,89908,89937,90185,91262,92041,92855,93506,93825,95261,95501,97496,97649,98066,98636,100591,100751,101769,102488,103569,104858,105199,106942,107089,107310,107354,107608,109268,109427,110778,110960,111200,112029,112122,112405,113368,113881,113963,115404&-out=HIP,Sn,Plx,e_Plx,F2&-out.max=unlimited', date: '2026-12-20', bytes: 7889, sha256: '7dda8951640a17450a61d0543eafb60da7cbbce46a04dbbb8ca2e4413c32582b' },
  'hip-main.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/239/hip_main&HIP=677,746,2487,2762,3093,3419,5447,6815,7588,8544,8796,8903,9236,9487,9727,9836,9884,10053,10064,10306,10535,10819,10826,11484,11548,12390,12719,13209,13702,13847,14135,14354,14576,15382,16852,21281,21421,23879,24608,25336,25428,27468,28358,28360,28380,28614,28734,30343,30438,31681,32349,32607,33449,36188,36850,37279,37826,38382,42913,45238,46390,46454,48002,48273,48356,48437,49641,49669,49841,49929,50583,51233,52401,53423,54061,54872,55203,57565,57632,57936,58001,59803,60718,61084,61585,61932,62434,62956,64241,65109,65378,65474,67301,67457,67927,68933,69415,69481,69673,70576,71352,71681,71683,71795,72607,72622,74785,75312,76852,76952,77516,78662,81693,82396,84012,85792,86032,86228,87833,88964,89908,89937,90185,91262,92041,92855,93506,93825,95261,95501,97496,97649,98066,98636,100591,100751,101769,102488,103569,104858,105199,106942,107089,107310,107354,107608,109268,109427,110778,110960,111200,112029,112122,112405,113368,113881,113963,115404&-out=HIP,AstroRef,Vmag,B-V,V-I,CombMag,Plx,e_Plx&-out.max=unlimited', date: '2026-12-20', bytes: 10251, sha256: '5eb6e4234f607cbf1190fc5ca36a8e460f296476d0ade3dd514b3b0bf3c54ffc' },
  'dr3-hosts-dr2.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 503, rows: 5, sha256: 'f246fe07d38a5ec5a52607879128712dfcbd556cfde9766e844d2cae55a61d00' },
  'dr4-bright-astrometry.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 5272, rows: 49, sha256: '089ba57bbc35d84ac029dda0926caea3c0c212b7e07de047c244e8dbec97ceff' },
  'dr4-counts.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 1076, rows: 28, sha256: 'f91dc9e92a26387ee1541c03e93a16384bdbe38fa241cd37c7355ce76b879602' },
  'dr4-gcns-match.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 56644293, rows: 372980, sha256: '12f6ccc89b627dfa6d95a7ff8f9bcc9271208f7155965d596b9ced3ef045d7e8' },
  'dr4-hip.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 13073, rows: 257, sha256: '477197c1ccb9401bc2a3f82b2848203ae1e5d666d9361ba6dcc6560bec2c171d' },
  'dr4-hosts-dr3.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 80317, rows: 1194, sha256: '76a8bfc91ad435d5ad7ff20e0df96c6859002d27cf108495d130d938a81dc611' },
  'dr4-hosts-rows.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 268679, rows: 1080, sha256: '2a38190c4afb302e55c196f369422e86b3f844276a9438036ac22eeed3b69851' },
  'dr4-hot-teff.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 22086, rows: 641, sha256: '46f50835857962c79d85b64e5039610e5a023048362a6c7b0b926dcc8ee423ef' },
  'dr4-nearest-dynamics.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 125475, rows: 1077, sha256: '0d4d9858273a57d25aa1df2a9a3fafde38be43df5b4661dc950746c123e0c47a' },
  'dr4-nearest-rows.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 87662, rows: 355, sha256: 'e95f93d628fadf4ec072ef7685417ac52f57d82cd7ff4130b79b08b362202572' },
  'dr4-nss-acceleration.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 1701804, rows: 6600, sha256: 'fa731b888ee42a12b51adb60f720007d2c06bfca9569530c5efd069e4d41e105' },
  'dr4-nss-orbit.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 330229, rows: 1243, sha256: 'e6c3d676aee7bc346bcccffad7ea42eb3e3604ef01c222251d7371cdbb7aa838' },
  'dr4-selection.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-20', bytes: 81772381, rows: 322320, sha256: '100bb69733e77cbb324dec00a00a673b41c845059de2817cb2892e1e0942a103' },
  'gcns-main.csv': { url: 'https://dc.g-vo.org/__system__/tap/run', date: '2026-12-20', bytes: 59298543, rows: 331312, sha256: 'b466a8df94f092db5502aaceb817dfecad29ce9e10f493d9852f5c37cfa9d7f4' },
  'gcns-missing.csv': { url: 'https://dc.g-vo.org/__system__/tap/run', date: '2026-12-20', bytes: 77665, rows: 1259, sha256: '97fefc5025a2a0933335eea05767638849d18b622fb053bdf6c12207ac7322ce' },
  'iau-csn.txt': { url: 'https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt', date: '2026-12-20', bytes: 71800, sha256: '84fac0c90f1b19abc491c2793469e0caa7b003ad1bc93a790ca41147010d0eb0' },
  'mamajek-dwarfs.txt': { url: 'https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt', date: '2026-12-20', bytes: 55680, sha256: '1de2edeec17bb3346e0e4e70b999de5ee29947df38474e64cddb7cfacc164b7f' },
  'nasa-pscomppars.json': { url: 'https://exoplanetarchive.ipac.caltech.edu/TAP', date: '2026-12-20', bytes: 636655, sha256: '1421ca46249b62ce85b8e0ff2f77d8d7365b805b5874ad285ea79fc3eae3c63d' },
});

// ---- Constants, each with its citation.
const GDR4_DOC = 'https://gea.esac.esa.int/archive/documentation/GDR4';
const DM = `${GDR4_DOC}/Gaia_archive/chap_datamodel`;
// ICRS -> galactic: the rows are the galactic x, y, z axes in ICRS.
export const GALACTIC_MATRIX = Object.freeze([
  [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
]);
const GALACTIC_SOURCE = { citation: "Gaia DR4 documentation, section 4.1.7, Eq. 4.84 (A'_G; the transpose of A_G of ESA 1997, The Hipparcos and Tycho Catalogues, ESA SP-1200, Vol. 1, Eq. 1.5.11)", url: `${GDR4_DOC}/Data_processing/chap_cu3ast/sec_cu3ast_intro/ssec_cu3ast_intro_tansforms.html` };
const SUN = Object.freeze({
  position: [0, 0, 0], bpRp: 0.815, bpRpError: 0.018, absG: 4.665, absGError: 0.006, teff: 5772, system: 'Gaia EDR3',
  citation: 'Casagrande, L., Lin, J., Rains, A. D., et al. 2021, The GALAH survey: effective temperature calibration from the InfraRed Flux Method in the Gaia system, MNRAS 507, 2684 (Appendix C, Table C1)',
  url: 'https://arxiv.org/abs/2011.02517',
  teffCitation: 'IAU 2015 Resolution B3 (nominal solar effective temperature)',
  compared: { bpRp: 0.82, absG: 4.67, system: 'Gaia DR2', citation: 'Casagrande, L. & VandenBerg, D. A. 2018, On the use of Gaia magnitudes and new tables of bolometric corrections, MNRAS 479, L102', url: 'https://arxiv.org/abs/1806.01953', note: 'the 2021 paper states that its values supersede these' },
  limit: 'Solar values published for the EDR3 photometric system; no published value for the DR4 system was found on 2026-12-20.',
});
// The choices of this observatory (not Gaia's); written in the meta file as such.
export const SELECTION = Object.freeze({ minParallaxMas: 10, minParallaxOverError: 20, confirmDistance: 0.2, confirmWithinPc: 10, duplicateMas: 120, teffConflict: 0.25, nonDwarfMag: 3, brightMatch: Object.freeze({ arcsec: 10, maxG: 7.5, parallaxRatio: 0.2 }) });
const RADII = [10, 25, 50, 100];

// ---- Geometry.
const RAD = Math.PI / 180;
/** Unit vector in galactic cartesian axes of an ICRS direction (degrees). */
export function icrsToGalactic(raDeg, decDeg) {
  const c = Math.cos(decDeg * RAD); const v = [c * Math.cos(raDeg * RAD), c * Math.sin(raDeg * RAD), Math.sin(decDeg * RAD)];
  return GALACTIC_MATRIX.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
}
/** Octahedral code of a unit vector: two values 0..65535 (decoded by src/cosmos/cosmos-data.js). */
export function unitToOct([x, y, z]) {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z); let u = x / s; let v = y / s;
  if (z < 0) { const t = u; u = (1 - Math.abs(v)) * (t >= 0 ? 1 : -1); v = (1 - Math.abs(t)) * (v >= 0 ? 1 : -1); }
  return [u, v].map((k) => Math.round(((k + 1) / 2) * 65535));
}

// ---- Dwarf sequence (Mamajek): Bp-Rp -> Teff and M_G, linear between the rows, only where Bp-Rp grows with the type.
export function readDwarfTable(text, colour = 'Bp-Rp', mag = 'M_G') {
  const lines = text.split(/\r?\n/);
  const head = lines.find((l) => /^#SpT\s+Teff/.test(l)).slice(1).trim().split(/\s+/);
  const rows = [];
  for (const line of lines) {
    if (!/^[OBAFGKMLTY]\d/.test(line)) continue;
    const cells = line.trim().split(/\s+/); const value = (k) => Number((cells[head.indexOf(k)] ?? '...').replace(/:$/, ''));
    const row = { type: cells[0], teff: value('Teff'), bpRp: value(colour), absG: value(mag) };
    if (!Number.isFinite(row.bpRp) || !Number.isFinite(row.teff) || !Number.isFinite(row.absG)) continue;
    if (rows.length && row.bpRp <= rows.at(-1).bpRp) break; // the colour turns back after M8.5V
    rows.push(row);
  }
  return rows;
}
/** The dwarf sequence at a colour, or null outside its range (never extrapolated). */
export function dwarfAt(table, bpRp) {
  if (!(bpRp >= table[0].bpRp && bpRp <= table.at(-1).bpRp)) return null;
  let i = 1; while (table[i].bpRp < bpRp) i += 1;
  const a = table[i - 1]; const b = table[i]; const t = (bpRp - a.bpRp) / (b.bpRp - a.bpRp);
  return { teff: a.teff + t * (b.teff - a.teff), absG: a.absG + t * (b.absG - a.absG) };
}

// ---- Binary: columns with byte planes (read by src/cosmos/cosmos-data.js).
const FIELDS = {
  dist50: { type: 'Float32', unit: 'pc', note: '1000 / parallax (mas); the stars are sorted by it' },
  dirU: { type: 'Uint16', note: 'galactic direction, octahedral code u (0..65535); x, y, z = direction x dist50' },
  dirV: { type: 'Uint16', note: 'octahedral code v' },
  relErr: { type: 'Uint8', min: 1e-5, logStep: Math.log(0.2 / 1e-5) / 254, missing: 255, note: 'e = standard error of the parallax / parallax = min x exp(value x logStep); dist16 = dist50 / (1 + e), dist84 = dist50 / (1 - e)' },
  gMag: { type: 'Uint16', scale: 0.001, offset: -2, missing: 65535, unit: 'mag' },
  bpRp: { type: 'Uint16', scale: 0.001, offset: -3, missing: 65535, unit: 'mag' },
  teff: { type: 'Uint16', scale: 1, offset: 0, missing: 65535, unit: 'K' },
  flags: { type: 'Uint8', note: 'see binary.flags' },
  nameIndex: { type: 'Uint32', note: '0 = no name; otherwise 1 + the position in the entries of cosmos-names.json' },
};
const TEFF_SOURCES = ['none (no colour)', 'Gaia DR4 teff', 'colour relation (dwarf)', 'colour relation (star far from the dwarf sequence)', 'none (colour outside the relation)', 'colour relation B-V (dwarf)', 'colour relation B-V (star far from the dwarf sequence)'];
const STAR_SOURCES = ['Gaia DR4', 'GCNS missing list', 'Hipparcos (van Leeuwen 2007)', 'Kervella et al. 2016'];
const COLOR_SOURCES = ['none', 'bpRp', 'bV', 'outside-relation'];
const COLOR_LABELS = { none: 'no colour measured', 'outside-relation': 'colour outside the relation' };
const FLAGS = { teffSource: { shift: 0, mask: 7, values: TEFF_SOURCES }, source: { shift: 3, mask: 3, values: STAR_SOURCES }, teffConflict: { shift: 5, mask: 1, note: `the Gaia temperature differs by more than ${SELECTION.teffConflict * 100} % from the dwarf relation at the same colour (kept as published, marked)` },
  colorSource: { shift: 6, mask: 3, values: COLOR_SOURCES, labels: COLOR_LABELS, note: 'where the colour of the star comes from, through temperature.relation: bpRp = Gaia BP-RP, bV = Johnson B-V of Hipparcos, none = no measured colour, outside-relation = a measured colour that the relation does not cover; the last two give no colour to draw' } };
const ARRAYS = { Uint8: Uint8Array, Uint16: Uint16Array, Uint32: Uint32Array, Float32: Float32Array };

export function encode(stars) {
  const n = stars.length; const offsets = {}; const parts = []; let offset = 0;
  const quantise = (key) => (s) => { const f = FIELDS[key]; const v = s[key]; if (v === null) return f.missing; const q = Math.round((v - f.offset) / f.scale); if (q < 0 || q >= f.missing) throw new Error(`${key} ${v} does not fit its column`); return q; };
  const value = {
    dist50: (s) => s.dist, dirU: (s) => s.oct[0], dirV: (s) => s.oct[1],
    relErr: (s) => { const f = FIELDS.relErr; if (s.relErr === null) return f.missing; const q = Math.round(Math.log(s.relErr / f.min) / f.logStep); if (q < 0 || q > 254) throw new Error(`parallax error ratio ${s.relErr} does not fit its column`); return q; },
    gMag: quantise('gMag'), bpRp: quantise('bpRp'), teff: quantise('teff'),
    flags: (s) => s.teffSource | (s.source << FLAGS.source.shift) | ((s.teffConflict ? 1 : 0) << FLAGS.teffConflict.shift) | (s.colorSource << FLAGS.colorSource.shift), nameIndex: (s) => s.nameIndex,
  };
  for (const [key, field] of Object.entries(FIELDS)) {
    const column = Buffer.from(ARRAYS[field.type].from(stars, value[key]).buffer); const size = column.length / n; const planes = Buffer.alloc(column.length);
    for (let b = 0; b < size; b += 1) for (let i = 0; i < n; i += 1) planes[b * n + i] = column[i * size + b];
    offsets[key] = offset; offset += planes.length; parts.push(planes);
  }
  return { bytes: Buffer.concat(parts), offsets };
}

// ---- Selection.
const num = (v) => (v === '' || v === undefined || v === 'null' ? null : Number(v));
const idOf = (text) => (text || '').match(/(\d+)$/)?.[1] ?? null;
const countWithin = (stars) => Object.fromEntries(RADII.map((r) => [r, stars.reduce((n, s) => n + (s.dist <= r ? 1 : 0), 0)]));
const separationMas = (a, b) => { const d = Math.abs(a.ra - b.ra); return Math.hypot(Math.min(d, 360 - d) * Math.cos(a.dec * RAD), a.dec - b.dec) * 3.6e6; };

function gaiaStar(r) {
  const parallax = num(r.parallax); const error = num(r.parallax_error);
  return { id: r.source_id, ra: num(r.ra), dec: num(r.dec), pmra: num(r.pmra), pmdec: num(r.pmdec), parallax, error, relErr: error / parallax, dist: 1000 / parallax, gMag: num(r.phot_g_mean_mag), bpRp: num(r.bp_rp), gaiaTeff: num(r.teff), origin: r.astrometry_origin, source: 0, bias: num(r.tentative_parallax_bias) };
}

/** Gaia's own rule (two sources within 120 mas are one); the known issue says that some pairs remain in gaia_source. */
function dropDuplicates(stars) {
  const step = SELECTION.duplicateMas / 3.6e6; const rows = new Map();
  for (const s of stars) { const k = Math.floor(s.dec / step); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(s); }
  const rank = (s) => ({ all_source_astrometry: 0, gaia_source_environment: 2, crowded_field_source: 3 }[s.origin] ?? 1);
  const better = (a, b) => (rank(a) - rank(b)) || ((a.bpRp === null) - (b.bpRp === null)) || (a.relErr - b.relErr) || (a.id < b.id ? -1 : 1);
  const dropped = new Map();
  for (const [k, row] of rows) for (const a of row) for (const b of [...row, ...(rows.get(k + 1) || [])]) {
    if (a === b || dropped.has(a.id) || dropped.has(b.id) || separationMas(a, b) > SELECTION.duplicateMas) continue;
    const [keep, drop] = better(a, b) < 0 ? [a, b] : [b, a]; dropped.set(drop.id, keep.id);
  }
  return { stars: stars.filter((s) => !dropped.has(s.id)), dropped };
}

// Solutions made for crowded or disturbed places: most of those GCNS does not know are false (almost no proper motion, towards the galactic centre).
const DOUBTFUL = new Set(['gaia_source_environment', 'crowded_field_source']);

/** gcnsDistance: DR4 source_id -> distance in GCNS (pc), by identifier. */
function selectGaia(src, gcnsDistance) {
  const take = (name, ok = () => true) => src.csv(name).filter(ok).map(gaiaStar).filter((s) => s.parallax >= SELECTION.minParallaxMas && s.error > 0 && s.parallax / s.error >= SELECTION.minParallaxOverError);
  const groups = {
    reliable: take('dr4-selection.csv', (r) => r.unreliable_astrometry === 'false'),
    flagIsNull: take('dr4-selection.csv', (r) => r.unreliable_astrometry === ''),
    recoveredFromNssAcceleration: take('dr4-nss-acceleration.csv'),
    recoveredFromNssOrbit: take('dr4-nss-orbit.csv'),
    flaggedButInNearestStarsDynamics: take('dr4-nearest-rows.csv', (r) => r.unreliable_astrometry === 'true'),
  };
  const sample = new Set(src.csv('dr4-nearest-dynamics.csv').map((r) => r.source_id));
  const agrees = (s) => gcnsDistance.has(s.id) && Math.abs(s.dist / gcnsDistance.get(s.id) - 1) <= SELECTION.confirmDistance;
  const rejected = new Map();
  const byId = new Map(); const added = {};
  for (const [name, list] of Object.entries(groups)) { added[name] = 0; for (const s of list) {
    if (byId.has(s.id) || rejected.has(s.id)) continue;
    if (DOUBTFUL.has(s.origin) && !agrees(s)) { rejected.set(s.id, `${s.origin} solution not confirmed by GCNS`); continue; }
    if (s.dist <= SELECTION.confirmWithinPc && !sample.has(s.id) && !agrees(s)) { rejected.set(s.id, 'within 10 pc, confirmed neither by the DPAC sample nor by GCNS'); continue; }
    byId.set(s.id, s); added[name] += 1;
  } }
  return { ...dropDuplicates([...byId.values()]), added, rejected };
}

/** The bright stars Gaia does not give: entries of the GCNS missing list with a Bayer or Flamsteed name, brown dwarfs left out. */
export function brightMissing(rows, gaiaStars) {
  const list = rows.filter((r) => /^\* /.test(r.main_id) && r.otype !== 'BD' && Number(r.plx_value) >= SELECTION.minParallaxMas)
    .map((r) => ({ id: null, mainId: r.main_id.replace(/\s+/g, ' '), ra: Number(r.ra), dec: Number(r.dec), parallax: Number(r.plx_value), bibcode: r.plx_bibcode, dist: 1000 / Number(r.plx_value), relErr: null, gMag: null, bpRp: null, gaiaTeff: null, source: 1 }));
  const numbered = (s) => /^\* [a-z]+\.?\d\d /.test(s.mainId); const stem = (s) => s.mainId.replace(/^\* ([a-z]+)\.?(\d\d)? /, '$1 ');
  const leftOut = [];
  const separate = list.filter((s) => {
    const part = !numbered(s) && list.find((o) => o !== s && numbered(o) && stem(o) === stem(s) && separationMas(s, o) < 5000);
    if (part) leftOut.push({ name: s.mainId, reason: `the pair as a whole; its component ${part.mainId} is listed` });
    return !part;
  });
  // The place is used only to leave out a star that DR4 does have, never to identify one (epoch 2000, like the list).
  const bright = gaiaStars.filter((s) => s.gMag !== null && s.gMag < SELECTION.brightMatch.maxG && s.pmra !== null);
  const at2000 = (b) => ({ ra: b.ra - (17.5 * b.pmra) / 3.6e6 / Math.cos(b.dec * RAD), dec: b.dec - (17.5 * b.pmdec) / 3.6e6 });
  const kept = separate.filter((s) => {
    const same = bright.find((b) => separationMas(s, at2000(b)) < SELECTION.brightMatch.arcsec * 1000 && Math.abs(b.parallax / s.parallax - 1) < SELECTION.brightMatch.parallaxRatio);
    if (same) leftOut.push({ name: s.mainId, reason: `DR4 has it: ${same.id}` });
    return !same;
  });
  return { kept, leftOut };
}

// ---- Hipparcos for the bright stars (positions stay those of the list, J2000).
const G_FROM_V = Object.freeze({ formula: 'G - V = sum of c[k] (V-I)^k', coefficients: Object.freeze([-0.00408, -0.01065, -0.29455, 0.06793, -0.00799]), rangeVI: Object.freeze([-0.3, 4]),
  citation: 'Gaia DR4 documentation, section 5.5.1, Table 5.3 (coefficients, Johnson-Cousins of Pancino et al. 2022) and Table 5.5 (range)', url: `${GDR4_DOC}/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html` });
/** G (Gaia DR4) from Johnson V and Cousins V-I, or null outside the published range. */
export const gFromV = (v, vi) => (vi > G_FROM_V.rangeVI[0] && vi < G_FROM_V.rangeVI[1] ? v + G_FROM_V.coefficients.reduce((sum, c, k) => sum + c * vi ** k, 0) : null);
const FAILED_F2 = 99; // the largest value the goodness-of-fit column can hold: the new reduction found no solution
const LEEUWEN = '2007A&A...474..653V';
// Where the new reduction failed: a parallax read from a published article (section 3.1 and Table 1; one value for the system).
const ALPHA_CEN = Object.freeze({ parallaxMas: 747.17, errorMas: 0.61, source: 3, citation: 'Kervella, P., Mignard, F., Merand, A. & Thevenin, F. 2016, Close stellar conjunctions of alpha Centauri A and B until 2050, A&A 594, A107 (section 3.1 and Table 1)', doi: '10.1051/0004-6361/201629201', url: 'https://arxiv.org/pdf/1610.06079', sha256: '8c5a316d61004ee92d63f30d58ffbe26fd7f4cf44284a789bda45e00ef232ee2', date: '2026-12-20' });
const PUBLISHED_PARALLAX = Object.freeze({ 71683: ALPHA_CEN, 71681: ALPHA_CEN });

/** Completes the stars of the GCNS missing list from Hipparcos. Returns the ones kept and what is missing, with the reason. */
export function addHipparcos(list, { index, newReduction, main, published = PUBLISHED_PARALLAX }) {
  const byHip = (rows) => new Map(rows.map((r) => [r.HIP, r])); const leeuwen = byHip(newReduction); const catalogue = byHip(main);
  const kept = []; const excluded = []; const incomplete = []; const failedSolutions = []; let confirmed = 0;
  for (const s of list) {
    const component = designation(s.mainId)?.[3]; let hips = hipCandidates(index, s.mainId);
    // A named component must be the one the entry of the catalogue refers to (AstroRef): the light or place of another star is not used.
    if (component) hips = hips.filter((h) => catalogue.get(h)?.AstroRef === component);
    if (hips.length !== 1) { incomplete.push({ name: s.mainId, missing: 'all the Hipparcos values', reason: component ? `no Hipparcos entry of its own: component ${component} is not the reference star of an entry` : 'no HIP number of its own in the index (the star shares the entry of its companion)' }); kept.push(s); continue; }
    const [hip] = hips; const cat = catalogue.get(hip); const solution = leeuwen.get(hip); let source = 2;
    if (!cat || !solution) throw new Error(`HIP ${hip} (${s.mainId}) is not in the two Hipparcos files`);
    if (s.bibcode === LEEUWEN) { if (Number(solution.Plx) !== s.parallax) throw new Error(`${s.mainId}: the list says ${s.parallax} mas from van Leeuwen 2007, HIP ${hip} has ${solution.Plx}`); confirmed += 1; }
    let parallax = Number(solution.Plx); let error = Number(solution.e_Plx);
    if (Number(solution.F2) >= FAILED_F2) {
      const other = published[hip]; if (!other) throw new Error(`${s.mainId}: the new reduction has no valid solution for HIP ${hip}, and no published parallax is given`);
      failedSolutions.push({ name: s.mainId, hip, newReduction: { parallaxMas: Number(solution.Plx), errorMas: Number(solution.e_Plx), F2: Number(solution.F2) }, catalogue1997: { parallaxMas: Number(cat.Plx), errorMas: Number(cat.e_Plx) }, used: other });
      parallax = other.parallaxMas; error = other.errorMas; source = other.source;
    }
    if (parallax < SELECTION.minParallaxMas) { excluded.push({ name: s.mainId, hip, parallaxMas: parallax, errorMas: error, listParallaxMas: s.parallax, listBibcode: s.bibcode, reason: 'beyond 100 pc in Hipparcos (van Leeuwen 2007)' }); continue; }
    const vMag = Number(cat.Vmag); const bV = num(cat['B-V']); const vI = num(cat['V-I']); const gMag = vI === null ? null : gFromV(vMag, vI);
    if (gMag === null) incomplete.push({ name: s.mainId, hip, missing: 'G', reason: `V-I ${vI} is outside the range of the transformation (${G_FROM_V.rangeVI.join(' to ')}); V = ${vMag}` });
    if (bV === null) incomplete.push({ name: s.mainId, hip, missing: 'B-V', reason: 'not in the catalogue' });
    kept.push({ ...s, hip, parallax, error, relErr: error / parallax, dist: 1000 / parallax, gMag, vMag, bV, vI, combined: cat.CombMag === '*', source });
  }
  return { kept, excluded, incomplete, failedSolutions, confirmed };
}

/** Johnson B-V of a Hipparcos star: the same rule as BP-RP, on the B-V column of the same table. */
function assignColourBV(star, table) {
  const dwarf = star.bV === null ? null : dwarfAt(table, star.bV);
  star.teffConflict = false; star.teff = dwarf ? dwarf.teff : null; star.colorSource = dwarf ? 2 : star.bV === null ? 0 : 3;
  const far = dwarf && Math.abs(star.vMag - 5 * Math.log10(star.dist) + 5 - dwarf.absG) > SELECTION.nonDwarfMag;
  star.teffSource = star.bV === null ? 0 : !dwarf ? 4 : far ? 6 : 5;
}

function assignTemperature(star, table, hot) {
  const dwarf = star.bpRp === null ? null : dwarfAt(table, star.bpRp);
  const absG = star.gMag === null ? null : star.gMag - 5 * Math.log10(star.dist) + 5;
  const gaia = hot.get(star.id) ?? star.gaiaTeff;
  star.colorSource = star.bpRp === null ? 0 : dwarfAt(table, Math.round(star.bpRp * 1000) / 1000) ? 1 : 3; // on the stored value (0.001 mag), which the reader sees
  star.teffConflict = gaia !== null && dwarf !== null && Math.abs(gaia / dwarf.teff - 1) > SELECTION.teffConflict;
  star.teff = gaia ?? (dwarf ? dwarf.teff : null);
  const far = dwarf !== null && absG !== null && Math.abs(absG - dwarf.absG) > SELECTION.nonDwarfMag;
  star.teffSource = gaia !== null ? 1 : star.bpRp === null ? 0 : !dwarf ? 4 : far ? 3 : 2;
}

// ---- DR3 -> DR4, by the official table only: the rows with probable_match = true; when a source has none, its neighbour with the
// same source_id (probable_match is false for many stars whose DR4 solution carries no proper motion in gaia_source, although the
// identifier and the magnitude are the same).
const DR3_RULE = 'gaiadr4.dr3_neighbourhood: the rows with probable_match = true; if a source has none, its neighbour with the same source_id; never a match by position';
export function counterparts(rows, key) {
  const groups = new Map(); let sameId = 0;
  for (const r of rows) { if (!groups.has(r[key])) groups.set(r[key], []); groups.get(r[key]).push(r); }
  for (const [id, list] of groups) {
    let use = list.filter((r) => r.probable_match === 'true');
    if (!use.length) { use = list.filter((r) => r.source_id === r.dr3_source_id); sameId += use.length ? 1 : 0; }
    if (use.length) groups.set(id, use); else groups.delete(id);
  }
  return { groups, sameId };
}

// ---- Names.
function collectNames(src, gaiaById, aux) {
  const names = new Map(); // star -> { name, aliases, nameSource }
  const add = (star, raw, source, first = false) => {
    const name = (raw || '').replace(/^(\*|V\*|NAME)\s+/, '').replace(/\s+/g, ' ').trim();
    if (!star || !name) return;
    const e = names.get(star);
    if (!e) { names.set(star, { name, aliases: [], nameSource: source }); return; }
    if (e.name === name) return;
    if (first) { e.aliases = [e.name, ...e.aliases.filter((a) => a !== name)]; e.name = name; e.nameSource = source; } else if (!e.aliases.includes(name)) e.aliases.push(name);
  };
  for (const r of src.csv('dr4-nearest-dynamics.csv')) for (const n of [r.common_name, r.simbad, r.gliese, r.hip && `HIP ${r.hip}`]) add(gaiaById.get(r.source_id), n, 'Gaia DR4 nearest_stars_dynamics');
  for (const s of aux) add(s, s.mainId, 'GCNS missing list (SIMBAD name)');
  const hip = new Map(); for (const [id, rows] of counterparts(src.csv('dr4-hip.csv'), 'hip').groups) { const r = rows.find((x) => gaiaById.has(x.source_id)); if (r) hip.set(id, gaiaById.get(r.source_id)); }
  const bayer = (text) => text.replace(/^\* /, '').replace(/^(\S+?)\. /, '$1 ');
  const listed = new Map(aux.map((s) => [bayer(s.mainId), s]));
  let iau = 0;
  for (const n of readStarNames(src.text('iau-csn.txt'))) {
    const key = n.bayer && n.con ? bayer(`${n.bayer} ${n.con}`) : null;
    const star = hip.get(n.hip) || (key && (listed.get(`${key} ${n.component}`) || (/^(_|A.*)$/.test(n.component) && listed.get(key))));
    if (star) { add(star, n.name, 'IAU Catalog of Star Names', true); iau += 1; }
  }
  return { names, add, iau };
}

/** Why a source of DR4 is not in the set. */
function whyNot(r, rejected) {
  if (r.parallax === '') return `no parallax in gaia_source (${r.astrometry_origin})`;
  if (Number(r.parallax) < SELECTION.minParallaxMas) return 'DR4 parallax below 10 mas (beyond 100 pc)';
  if (Number(r.parallax) / Number(r.parallax_error) < SELECTION.minParallaxOverError) return `parallax_over_error below ${SELECTION.minParallaxOverError}`;
  return rejected.get(r.source_id) ?? 'unreliable_astrometry is true in DR4';
}

// ---- Planets: a host is matched by its Gaia identifier only.
const gliese = (name) => (name || '').replace(/^Gl\b/, 'GJ').replace(/\s+/g, ' ').trim(); // Gl and GJ are the same catalogue
const AMBIGUOUS = Object.freeze({ 'HD 196067': 'ambiguous, pending SIMBAD', 'HD 220842': 'ambiguous, pending SIMBAD' }); // one DR4 neighbour of nearly the same magnitude, with another identifier and not marked probable

function matchPlanets(src, gaiaById, dropped, rejected, aux) {
  // Two more ways, for the hosts the identifiers of the archive leave out: the DPAC sample of 10 pc (its DR3 identifier, or its
  // Gliese name), and the HIP number of the archive for the stars taken from Hipparcos.
  const sample = src.csv('dr4-nearest-dynamics.csv'); const hipOf = new Map(JSON.parse(src.text('nasa-hosts-hip.json')).map((r) => [r.hostname, r.hip_name.match(/\d+/)[0]]));
  const byHip = new Map(aux.filter((s) => s.hip).map((s) => [s.hip, s]));
  const inSample = (h) => gaiaById.get(sample.find((r) => (h.dr3 && r.dr3_source_id === h.dr3) || (r.gliese && gliese(r.gliese) === gliese(h.host)))?.source_id);
  const probable = (name, key) => new Map([...counterparts(src.csv(name), key).groups].map(([id, rows]) => [id, rows.map((r) => r.source_id)]));
  const dr3 = probable('dr4-hosts-dr3.csv', 'dr3_source_id'); const dr2 = probable('dr3-hosts-dr2.csv', 'dr2_source_id');
  const rows = new Map(src.csv('dr4-hosts-rows.csv').map((r) => [r.source_id, r]));
  const hosts = new Map();
  for (const p of JSON.parse(src.text('nasa-pscomppars.json'))) {
    if (!hosts.has(p.hostname)) hosts.set(p.hostname, { host: p.hostname, distPc: p.sy_dist, dr4: idOf(p.gaia_dr4_id), dr3: idOf(p.gaia_dr3_id), dr2: idOf(p.gaia_dr2_id), planets: [] });
    hosts.get(p.hostname).planets.push({ name: p.pl_name, method: p.discoverymethod, year: p.disc_year, periodDays: p.pl_orbper, radiusEarth: p.pl_rade, massEarth: p.pl_bmasse, massKind: p.pl_bmassprov, ...(p.pl_controv_flag ? { controversial: true } : {}) });
  }
  const matched = []; const unmatched = []; const via = { 'gaia_dr4_id': 0, 'gaia_dr3_id -> dr3_neighbourhood': 0, 'gaia_dr2_id -> dr2_neighbourhood -> dr3_neighbourhood': 0, 'gaia-id-dpac': 0, 'hip-name': 0 }; const differ = [];
  for (const h of hosts.values()) {
    const routes = Object.keys(via); const viaDr3 = dr3.get(h.dr3) || [];
    const [route, ids] = h.dr4 ? [routes[0], [h.dr4]] : h.dr3 ? [routes[1], viaDr3] : [routes[2], dr2.get(h.dr2) || []];
    if (h.dr4 && viaDr3.length && !viaDr3.includes(h.dr4)) differ.push(h.host);
    const star = ids.map((id) => gaiaById.get(id) || gaiaById.get(dropped.get(id))).find(Boolean);
    if (star) { via[route] += 1; matched.push({ ...h, star, match: 'gaia-id' }); continue; }
    const near = inSample(h); const bright = byHip.get(hipOf.get(h.host));
    if (near || bright) { const match = near ? 'gaia-id-dpac' : 'hip-name'; via[match] += 1; matched.push({ ...h, star: near || bright, match }); continue; }
    const r = rows.get(ids[0]); let reason;
    if (!h.dr4 && !h.dr3 && !h.dr2) reason = 'no Gaia identifier in the archive';
    else if (!ids.length) reason = 'no counterpart in dr3_neighbourhood';
    else if (!r) reason = 'identifier not in gaiadr4.gaia_source';
    else reason = whyNot(r, rejected);
    unmatched.push({ host: h.host, distPc: h.distPc, planets: h.planets.length, reason, ...(AMBIGUOUS[h.host] ? { note: AMBIGUOUS[h.host] } : {}) });
  }
  return { hosts: hosts.size, planets: [...hosts.values()].reduce((n, h) => n + h.planets.length, 0), matched, unmatched, via, differ };
}

// ---- GCNS comparison, by identifier: GCNS gives DR3 ids, gaiadr4.dr3_neighbourhood gives their DR4 ids.
function compareGcns(src, gaiaById, dropped, rejected, { groups: match, sameId }) {
  const hit = new Set(); const reasons = {};
  const gcns = src.csv('gcns-main.csv').map((r) => {
    const s = { id: r.source_id, dist: Number(r.dist_50) * 1000, dist16: Number(r.dist_16) * 1000, dist84: Number(r.dist_84) * 1000, gMag: num(r.phot_g_mean_mag) };
    const rows = match.get(s.id) || [];
    s.star = rows.map((m) => gaiaById.get(m.source_id) || gaiaById.get(dropped.get(m.source_id))).find(Boolean) || null;
    if (s.star) { hit.add(s.star.id); return s; }
    if (s.dist > 100) return s;
    const m = rows[0]; let why;
    if (!m) why = 'no counterpart in DR4'; else if (m.astrometry_origin === '') why = 'the matched source is not in gaiadr4.gaia_source';
    else why = whyNot(m, rejected);
    reasons[why] = (reasons[why] || 0) + 1;
    return s;
  });
  const common = gcns.filter((s) => s.star && s.dist <= 100);
  const ratios = common.map((s) => s.star.dist / s.dist - 1).sort((a, b) => a - b); const q = (f) => Number(ratios[Math.floor(f * (ratios.length - 1))].toExponential(2));
  return { gcns, summary: {
    key: `GCNS source_id (DR3) -> DR4: ${DR3_RULE}`, matchedBySameIdOnly: sameId,
    gcnsRows: gcns.length, gcnsByRadiusPc: countWithin(gcns), commonByRadiusPc: countWithin(common), onlyGcnsByRadiusPc: countWithin(gcns.filter((s) => !s.star)), onlyDr4ByRadiusPc: countWithin([...gaiaById.values()].filter((s) => !hit.has(s.id))),
    radiusNote: 'GCNS counts use the GCNS distance (dist_50), DR4-only counts the DR4 distance', onlyGcnsReasonsWithin100pc: reasons, distanceDr4OverGcnsMinus1: { p05: q(0.05), p50: q(0.5), p95: q(0.95) },
  } };
}

const CONTROL = ['Proxima Centauri', 'Rigil Kentaurus', 'Toliman', "Barnard's Star", 'Sirius', 'Wolf 359', 'Lalande 21185', 'Vega', 'Arcturus', 'Canopus'];

// ---- Sources: every file is checked before anything is written.
export function openSources(dir = SOURCE_DIR, recorded = RECORDED) {
  const buffers = new Map();
  for (const [name, rec] of Object.entries(recorded)) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) throw new Error(`refused: ${name} is missing from ${dir} (run with --fetch); nothing written`);
    const buf = fs.readFileSync(file); const got = sha256(buf);
    if (got !== rec.sha256) throw new Error(`refused: ${name} has sha256 ${got}, recorded ${rec.sha256}; nothing written`);
    buffers.set(name, buf);
  }
  const cache = new Map();
  const text = (name) => { if (!buffers.has(name)) throw new Error(`${name} is not a recorded source`); return buffers.get(name).toString('utf8'); };
  return { text, csv: (name) => { if (!cache.has(name)) cache.set(name, parseCsv(text(name))); return cache.get(name); } };
}

const CREDITS = {
  gaia: { citation: 'Gaia Collaboration, Prusti, T., et al. 2016, The Gaia mission, A&A 595, A1; Gaia Collaboration et al. 2026, Gaia Data Release 4: content and properties (2026b in the DR4 documentation)',
    credit: 'ESA/Gaia/DPAC', acknowledgement: 'This work has made use of data from the European Space Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement.',
    acknowledgementPage: `${GDR4_DOC}/Miscellaneous/sec_credit_and_citation_instructions/`,
    license: 'CC BY-NC 3.0 IGO', licensePage: 'https://cosmos.esa.int/web/gaia-users/license' },
  gcns: { citation: 'Gaia Collaboration, Smart, R. L., et al. 2021, Gaia Early Data Release 3: The Gaia Catalogue of Nearby Stars, A&A 649, A6', credit: 'ESA/Gaia/DPAC; GCNS served by the GAVO Data Center', license: 'CC BY-NC 3.0 IGO', licensePage: 'https://cosmos.esa.int/web/gaia-users/license' },
  nasaExoplanetArchive: { citation: 'Christiansen et al. 2025 (the archive paper named by its acknowledgement page, Planetary Science Journal); NASA Exoplanet Archive, Planetary Systems Composite Parameters (pscomppars)',
    credit: "This research has made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.", creditPage: 'https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html' },
  mamajek: { citation: 'Mamajek, E., A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence, version 2022.04.16; Pecaut, M. J. & Mamajek, E. E. 2013, ApJS 208, 9 (Table 5)', credit: 'E. Mamajek' },
  iau: { citation: 'IAU Catalog of Star Names (IAU-CSN), IAU Division C Working Group on Star Names, file last updated 2022-04-04', credit: 'IAU Working Group on Star Names (WGSN)', license: 'Creative Commons Attribution', licenseNote: 'the file says: "All IAU-produced products (Images, Videos, Texts) are released under Creative Commons Attribution (i.e. free to use in all perpetuity, world-wide, as long as the source is mentioned)." It names no version.' },
  hipparcos: { citation: 'ESA 1997, The Hipparcos and Tycho Catalogues, ESA SP-1200 (VizieR I/239, table hip_main)', credit: 'Credit: ESA', license: 'CC BY-NC 3.0 IGO', licensePage: 'https://www.cosmos.esa.int/web/hipparcos/catalogues' },
  hipparcosNewReduction: { citation: 'van Leeuwen, F. 2007, Validation of the new Hipparcos reduction, A&A 474, 653 (VizieR I/311, table hip2)', credit: 'F. van Leeuwen; ESA Hipparcos mission', doi: '10.1051/0004-6361:20078357' },
  kostjuk: { citation: 'Kostjuk, N. D. 2002, HD-DM-GC-HR-HIP-Bayer-Flamsteed Cross Index (VizieR IV/27A)', credit: 'N. D. Kostjuk; VizieR, CDS Strasbourg' },
};
const creditOf = (name) => CREDITS[/^hip-new/.test(name) ? 'hipparcosNewReduction' : /^hip-main/.test(name) ? 'hipparcos' : /^bayer/.test(name) ? 'kostjuk' : /^dr[34]-/.test(name) ? 'gaia' : /^gcns/.test(name) ? 'gcns' : /^nasa/.test(name) ? 'nasaExoplanetArchive' : /^mamajek/.test(name) ? 'mamajek' : 'iau'];

// ---- Build.
export const OUTPUT_FILES = Object.freeze(['stars-100pc.bin', 'stars-25pc.bin', 'cosmos-names.json', 'cosmos-meta.json']);
/** COS-04c: the Gaia DR4 source_id of every star, in its own file, asked for only when it is needed; its hash is in a file of its own,
 *  so that the files above stay as they are. */
export const ID_FILES = Object.freeze(['cosmos-ids.bin', 'cosmos-ids.json']);
/** One signed 64-bit integer per star, little-endian, in the order of the binaries; 0 for a star that DR4 does not give. */
export function encodeIds(stars) {
  const out = Buffer.alloc(stars.length * 8);
  stars.forEach((s, i) => { if (s.id) out.writeBigInt64LE(BigInt(s.id), i * 8); });
  return out;
}
/** idsOnly: the files of OUTPUT_FILES must be there and equal, byte for byte, to what is built; only ID_FILES are written. */
export function build({ sourceDir = SOURCE_DIR, outDir = OUT_DIR, force = false, idsOnly = false, recorded = RECORDED } = {}) {
  const existing = [...(idsOnly ? [] : OUTPUT_FILES), ...ID_FILES].filter((f) => fs.existsSync(path.join(outDir, f)));
  if (existing.length && !force) throw new Error(`refused: ${existing.join(', ')} already in ${outDir} (use --force to replace); nothing written`);
  const src = openSources(sourceDir, recorded);
  const table = readDwarfTable(src.text('mamajek-dwarfs.txt'));
  const link = counterparts(src.csv('dr4-gcns-match.csv'), 'dr3_source_id');
  const gcnsPc = new Map(src.csv('gcns-main.csv').map((r) => [r.source_id, Number(r.dist_50) * 1000])); const gcnsDistance = new Map();
  for (const [id, rows] of link.groups) for (const r of rows) if (gcnsPc.has(id)) gcnsDistance.set(r.source_id, gcnsPc.get(id));
  const { stars: gaiaStars, dropped, added, rejected } = selectGaia(src, gcnsDistance);
  const gaiaById = new Map(gaiaStars.map((s) => [s.id, s]));
  const { kept: listed, leftOut } = brightMissing(src.csv('gcns-missing.csv'), gaiaStars);
  const hipparcos = addHipparcos(listed, { index: readVizier(src.text('bayer-flamsteed-hip.tsv')), newReduction: readVizier(src.text('hip-new-reduction.tsv')), main: readVizier(src.text('hip-main.tsv')) });
  const aux = hipparcos.kept; const tableBV = readDwarfTable(src.text('mamajek-dwarfs.txt'), 'B-V', 'Mv');
  const hot = new Map(src.csv('dr4-hot-teff.csv').filter((r) => r.flags_esphs !== '0' && num(r.teff_gspphot) !== null).map((r) => [r.source_id, Number(r.teff_gspphot)]));
  const key = (s) => s.id ?? s.mainId;
  const stars = [...gaiaStars, ...aux].sort((a, b) => a.dist - b.dist || (key(a) < key(b) ? -1 : 1));
  stars.forEach((s, i) => { s.i = i; s.oct = unitToOct(icrsToGalactic(s.ra, s.dec)); s.nameIndex = 0; if (s.hip) assignColourBV(s, tableBV); else assignTemperature(s, table, hot); });

  const { names, add, iau } = collectNames(src, gaiaById, aux);
  const planets = matchPlanets(src, gaiaById, dropped, rejected, aux);
  for (const h of planets.matched) { add(h.star, h.host, 'NASA Exoplanet Archive (host name)'); (h.star.planets ||= []).push(...h.planets); h.star.hostMatch ??= h.match; }
  const entries = [...names].sort((a, b) => a[0].i - b[0].i).map(([star, n], k) => {
    star.nameIndex = k + 1;
    return { i: star.i, name: n.name, ...(n.aliases.length ? { aliases: n.aliases } : {}), nameSource: n.nameSource, ...(star.id ? { gaiaDr4: star.id } : star.hip ? { hip: star.hip, vMag: star.vMag, bV: star.bV, vI: star.vI, ...(star.combined ? { combinedLight: true } : {}) } : { parallaxBibcode: star.bibcode }), ...(star.planets ? { hostMatch: star.hostMatch, planets: star.planets } : {}) };
  });

  const comparison = compareGcns(src, gaiaById, dropped, rejected, link);
  const inGcns = new Map(comparison.gcns.filter((s) => s.star).map((s) => [s.star, s]));
  const control = CONTROL.map((name) => {
    const s = [...names].find(([, n]) => n.name === name || n.aliases.includes(name))?.[0];
    if (!s) throw new Error(`control star ${name} is not in the set`);
    const g = inGcns.get(s);
    return { name, i: s.i, source: STAR_SOURCES[s.source], gaiaDr4: s.id, raDeg: s.ra, decDeg: s.dec, parallaxMas: s.parallax, parallaxErrorMas: s.error ?? null, distPc: s.dist, gMag: s.gMag, bpRp: s.bpRp, teffK: s.teff, ...(s.hip ? { hip: s.hip, vMag: s.vMag, bV: s.bV, vI: s.vI } : {}),
      gcns: g ? { gaiaDr3: g.id, distPc: g.dist, dist16: g.dist16, dist84: g.dist84, gMag: g.gMag } : s.mainId ? { list: 'gcns.missing_10mas', mainId: s.mainId, parallaxBibcode: s.bibcode } : null };
  });

  const full = encode(stars); const near = stars.filter((s) => s.dist <= 25); const small = encode(near);
  const tally = (values, of) => Object.fromEntries(values.map((v, k) => [v, stars.filter((s) => of(s) === k).length]));
  const archiveCounts = {};
  for (const r of src.csv('dr4-counts.csv')) {
    const k = `parallax >= 10${r.q === '0' ? '' : `, parallax_over_error >= ${r.q}`}${r.cut === 'all' ? '' : `, ${r.cut}`}`; const n = Number(r.n);
    const c = (archiveCounts[k] ??= { total: 0, unreliableTrue: 0, unreliableFalse: 0, unreliableNull: 0 });
    c.total += n; c[{ true: 'unreliableTrue', false: 'unreliableFalse' }[r.unreliable_astrometry] || 'unreliableNull'] += n;
  }
  const biases = gaiaStars.map((s) => s.bias).filter((b) => b !== null).sort((a, b) => a - b); const bias = biases[biases.length >> 1];
  const meta = {
    format: 'luminomorphism.cosmos/3',
    note: 'Living Cosmos (COS-01): the stars within 100 pc. Positions, magnitudes and colours are Gaia DR4 measurements; the bright stars Gaia does not give are listed by GCNS and measured by Hipparcos, and are marked; planets are reported by the NASA Exoplanet Archive. Built by tools/build-cosmos.mjs; the raw files are not distributed.',
    provenance: { positions: 'OBSERVED (parallax and direction)', photometry: 'OBSERVED; COMPUTED for the G of the Hipparcos stars (from V and V-I)', absoluteMagnitude: 'COMPUTED: G - 5 log10(distance in pc) + 5, no extinction', temperature: 'COMPUTED: Gaia DR4 astrophysical parameters, or a published colour relation', planets: 'REPORTED' },
    binary: { byteOrder: 'little-endian; every column is split into byte planes (the lowest byte of all the stars first, the highest last)', order: 'increasing distance; stars-25pc.bin holds the first stars of stars-100pc.bin, with the same indices', fields: FIELDS, flags: FLAGS,
      files: { 'stars-100pc': { file: 'stars-100pc.bin', count: stars.length, bytes: full.bytes.length, sha256: sha256(full.bytes), offsets: full.offsets }, 'stars-25pc': { file: 'stars-25pc.bin', count: near.length, bytes: small.bytes.length, sha256: sha256(small.bytes), offsets: small.offsets } } },
    frame: { axes: 'heliocentric galactic cartesian, pc: x to the galactic centre, y along the galactic rotation, z to the north galactic pole; the Sun at the origin', matrixIcrsToGalactic: GALACTIC_MATRIX, ...GALACTIC_SOURCE, epoch: 'Gaia DR4 positions at J2017.5; the stars of the GCNS missing list at J2000 (SIMBAD)' },
    counts: { total: stars.length, byRadiusPc: countWithin(stars), bySource: tally(STAR_SOURCES, (s) => s.source), temperature: tally(TEFF_SOURCES, (s) => s.teffSource), teffConflict: stars.filter((s) => s.teffConflict).length, colorSource: tally(COLOR_SOURCES, (s) => s.colorSource), noGmag: stars.filter((s) => s.gMag === null).length, named: entries.length, iauNames: iau },
    selection: {
      choice: 'These thresholds are a choice of this observatory, not of Gaia.', ...SELECTION,
      rule: [`parallax >= ${SELECTION.minParallaxMas} mas and parallax / parallax_error >= ${SELECTION.minParallaxOverError}`,
        'unreliable_astrometry is not true; a source flagged true is taken only when it is in gaiadr4.nearest_stars_dynamics (the 10 pc sample studied by DPAC)',
        `a gaia_source_environment or crowded_field_source solution is taken only if GCNS has the same source (by identifier) at a distance within ${SELECTION.confirmDistance * 100} %: most of the others are false (median tangential speed 3 km/s against 28 km/s for the confirmed ones, two thirds of them towards the galactic centre)`,
        `within ${SELECTION.confirmWithinPc} pc a source must also be in gaiadr4.nearest_stars_dynamics or in GCNS (same distance rule)`,
        'no cut on RUWE: in DR4 it is null by construction for the binary, source-environment and crowded-field solutions, so a cut would silently remove them',
        'a source whose parallax is missing from gaia_source by a known issue (JerkColour, OrbitalPoorlyConstrained, AstroSpectroSB2) takes it from its nss_* table, as ESA tells',
        `of two sources closer than ${SELECTION.duplicateMas} mas only one is kept (Gaia's own definition of a duplicate)`],
      knownIssues: 'https://www.cosmos.esa.int/web/gaia/dr4-known-issues', added, notConfirmed: Object.fromEntries([...new Set(rejected.values())].sort().map((why) => [why, [...rejected.values()].filter((v) => v === why).length])), duplicatesDropped: dropped.size, archiveCounts },
    distance: { method: 'dist50 = 1000 / parallax (mas); dist16 and dist84 = 1000 / (parallax +/- parallax_error). gaia_source gives no geometric distance (distance_gspphot depends on a stellar model and is often missing), so the inverse of the parallax is used for every star.',
      limit: `Not a Bayesian distance: no prior. The tentative parallax bias of DR4 (median ${bias.toFixed(3)} mas for these stars, to be subtracted from the parallax) is not applied: at 100 pc it would shorten the distance by ${(Math.abs(bias) * 10).toFixed(1)} %. The Hipparcos stars use the parallax and error of van Leeuwen 2007 in the same way, without the parallax_over_error threshold. A star left with the GCNS missing list alone has no interval, because the list gives no parallax error.` },
    temperature: { rule: ['Gaia DR4 gaia_source.teff where it exists (for sources of the known issue on ap_hot, the GSP-Phot value, as ESA tells)', 'otherwise the dwarf sequence of E. Mamajek, Bp-Rp -> Teff, linear between its rows', 'outside the range of the sequence no temperature is given', 'the Hipparcos stars: Johnson B-V -> Teff, on the B-V column of the same table, with the same limits',
        'the colour drawn for a star comes from its colour index (colorSource), never from the Gaia temperature; with colorSource "none" or "outside-relation" the star has no colour'],
      relation: { columns: ['Bp-Rp', 'Teff [K]', 'M_G'], rangeBpRp: [table[0].bpRp, table.at(-1).bpRp], types: [table[0].type, table.at(-1).type], points: table.map((r) => [r.bpRp, r.teff, r.absG]), system: 'Gaia DR2 colours, applied to DR4 colours', url: FILES.find((f) => f.name === 'mamajek-dwarfs.txt').url, citation: CREDITS.mamajek.citation },
      relationBV: { columns: ['B-V', 'Teff [K]', 'M_V'], rangeBV: [tableBV[0].bpRp, tableBV.at(-1).bpRp], types: [tableBV[0].type, tableBV.at(-1).type], points: tableBV.map((r) => [r.bpRp, r.teff, r.absG]), system: 'Johnson', limit: 'made for dwarfs: for the giants (Arcturus, Aldebaran) the temperature is an approximation' },
      nonDwarf: `a star more than ${SELECTION.nonDwarfMag} mag from the sequence at its colour is marked (white dwarfs, giants): the relation is made for dwarfs`, correctedKnownIssue: gaiaStars.filter((s) => hot.has(s.id)).length },
    sun: SUN,
    auxiliary: { source: 'gcns.missing_10mas', rule: 'entries with a Bayer or Flamsteed name (the list has no magnitudes), brown dwarfs left out. A star is left out when DR4 has it: same place at epoch 2000 within 10 arcsec, G < 7.5 and parallax within 20 %. The place is used only to leave out, never to identify.', listed: src.csv('gcns-missing.csv').length, used: listed.length, leftOut, limit: 'the list has no magnitude, colour or parallax error: they come from Hipparcos (next section); a star without an entry of its own there keeps these fields empty' },
    hipparcos: { tables: { parallax: 'VizieR I/311/hip2 (HIP, Sn, Plx, e_Plx, F2)', photometry: 'VizieR I/239/hip_main (HIP, AstroRef, Vmag, B-V, V-I, CombMag, Plx, e_Plx)', names: 'VizieR IV/27A/catalog (HIP, Bayer, Fl, Cst)' },
      match: 'by name: the Bayer or Flamsteed name of the list -> HIP in the index of Kostjuk; a component letter must be the AstroRef of the entry; never by position', parallaxEqualToTheList: hipparcos.confirmed,
      stars: listed.length, complete: aux.filter((s) => s.hip && s.gMag !== null && s.bV !== null).length, excluded: hipparcos.excluded, incomplete: hipparcos.incomplete,
      failedSolutions: { rule: `F2 = ${FAILED_F2} (the limit of the column) means that the new reduction has no valid solution; a parallax published for the star is used instead, and the source says so; V, B-V and V-I stay those of Hipparcos`, stars: hipparcos.failedSolutions },
      gMag: G_FROM_V, combinedLight: { note: 'CombMag = *: V, B-V and V-I are of the components together', stars: aux.filter((s) => s.combined).map((s) => s.mainId) }, positions: 'those of the list (J2000)' },
    control, gcns: comparison.summary,
    planets: { source: 'NASA Exoplanet Archive, pscomppars, sy_dist <= 100 pc', hosts: planets.hosts, planets: planets.planets, matchedHosts: planets.matched.length, matchedPlanets: planets.matched.reduce((n, h) => n + h.planets.length, 0), identifierRule: DR3_RULE, matchedVia: planets.via, hostMatch: { 'gaia-id': 'a Gaia identifier of the archive', 'gaia-id-dpac': 'gaiadr4.nearest_stars_dynamics: the DR3 identifier or the Gliese name of the host gives the DR4 source', 'hip-name': 'the HIP number of the archive, for a star taken from Hipparcos' }, dr4IdDiffersFromNeighbourhood: planets.differ, unmatched: planets.unmatched },
    sources: Object.entries(recorded).map(([name, r]) => { const c = creditOf(name); const q = QUERIES.find((x) => x.name === name)?.queries; return { name, url: r.url, date: r.date, sha256: r.sha256, bytes: r.bytes, ...(r.rows ? { rows: r.rows } : {}), ...(q ? { query: queryText(q[0]) } : {}), citation: c.citation, credit: c.credit, ...(c.license ? { license: c.license } : {}) }; }),
    documentation: { gaia_source: `${DM}/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html`, dr3_neighbourhood: `${DM}/sec_dm_cross_match/ssec_dm_dr3_neighbourhood.html`, bright_source_astrometry: `${DM}/sec_dm_bright_stars/ssec_dm_bright_source_astrometry.html`, nearest_stars_dynamics: `${DM}/sec_dm_performance_verification/ssec_dm_nearest_stars_dynamics.html` },
    credits: CREDITS,
  };
  const outputs = { 'stars-100pc.bin': full.bytes, 'stars-25pc.bin': small.bytes,
    'cosmos-names.json': Buffer.from(`${JSON.stringify({ format: 'luminomorphism.cosmos-names/3', note: 'i = index of the star in the binaries; gaiaDr4 = Gaia DR4 source_id; planets as reported by the NASA Exoplanet Archive', entries })}\n`),
    'cosmos-meta.json': Buffer.from(`${JSON.stringify(meta, null, 1)}\n`) };
  const ids = encodeIds(stars);
  outputs['cosmos-ids.bin'] = ids;
  outputs['cosmos-ids.json'] = Buffer.from(`${JSON.stringify({ format: 'luminomorphism.cosmos-ids/1', note: 'Gaia DR4 source_id of every star of stars-100pc.bin, in the same order; built by tools/build-cosmos.mjs', provenance: 'OBSERVED (identifiers of the catalogue)',
    file: 'cosmos-ids.bin', type: 'BigInt64', byteOrder: 'little-endian', count: stars.length, zero: 'the star is not from Gaia DR4', withoutId: stars.filter((s) => !s.id).length, bytes: ids.length, sha256: sha256(ids), stars: { file: 'stars-100pc.bin', sha256: sha256(full.bytes) }, credit: CREDITS.gaia.credit, citation: CREDITS.gaia.citation, license: CREDITS.gaia.license, licensePage: CREDITS.gaia.licensePage }, null, 1)}\n`);
  if (idsOnly) for (const name of OUTPUT_FILES) { const file = path.join(outDir, name); if (!fs.existsSync(file) || !fs.readFileSync(file).equals(outputs[name])) throw new Error(`refused: ${name} in ${outDir} is not what is built now, so the identifiers would not match it; nothing written`); }
  const written = [...(idsOnly ? [] : OUTPUT_FILES), ...ID_FILES];
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of written) fs.writeFileSync(path.join(outDir, name), outputs[name], { flag: force ? 'w' : 'wx' });
  return { meta, sizes: Object.fromEntries(written.map((n) => [n, { bytes: outputs[n].length, gzip: zlib.gzipSync(outputs[n], { level: 9 }).length }])) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? path.resolve(process.argv[i + 1]) : undefined; };
  try {
    if (process.argv.includes('--fetch')) await fetchSources();
    else {
      const { meta, sizes } = build({ sourceDir: arg('--source'), outDir: arg('--out'), force: process.argv.includes('--force'), idsOnly: process.argv.includes('--ids-only') });
      console.log(JSON.stringify({ counts: meta.counts, added: meta.selection.added, notConfirmed: meta.selection.notConfirmed, duplicatesDropped: meta.selection.duplicatesDropped, gcns: meta.gcns, planets: { ...meta.planets, unmatched: meta.planets.unmatched.map((u) => `${u.host}: ${u.reason}`) }, sizes }, null, 1));
    }
  } catch (error) { console.error(error.message); process.exit(1); }
}
