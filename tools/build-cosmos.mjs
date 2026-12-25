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
//   node tools/build-cosmos.mjs --fetch-motion     COS-06b: download the sources of the motions (network; tools/ only)
//   node tools/build-cosmos.mjs --motion [--force] COS-06b: only cosmos-motion.bin and .json; the other files must equal what is built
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

/** The HIP numbers of the bright stars of the GCNS missing list (index of Kostjuk), as they are asked for. */
const brightHips = () => { const index = readVizier(read('bayer-flamsteed-hip.tsv')); return [...new Set(parseCsv(read('gcns-missing.csv')).flatMap((r) => hipCandidates(index, r.main_id)))].sort((a, b) => a - b).join(','); };

/** The queries that need identifiers read from files already downloaded. */
function dependentQueries() {
  const ids = (list) => [...new Set(list)].sort().join(', ');
  const planets = JSON.parse(read('nasa-pscomppars.json'));
  const pick = (key) => planets.map((p) => (p[key] || '').match(/(\d+)$/)?.[1]).filter(Boolean);
  const hot = parseCsv(read('dr4-selection.csv')).filter((r) => r.ap_origin === 'ap_hot').map((r) => r.source_id);
  const bright = brightHips();
  const hips = readStarNames(read('iau-csn.txt')).map((s) => s.hip).filter(Boolean);
  const dr2only = planets.filter((p) => p.gaia_dr2_id && !p.gaia_dr3_id && !p.gaia_dr4_id).map((p) => p.gaia_dr2_id.match(/(\d+)$/)[1]);
  return [
    { name: 'hip-new-reduction.tsv', url: vizier('I/311/hip2', 'HIP,Sn,Plx,e_Plx,F2', bright) },
    { name: 'hip-main.tsv', url: vizier('I/239/hip_main', 'HIP,AstroRef,Vmag,B-V,V-I,CombMag,Plx,e_Plx', bright) },
    // COS-DUP-01: the double/multiple notes of the Hipparcos catalogue (MultFlag: the Double and Multiple Systems Annex; CCDM).
    { name: 'hip-multiplicity.tsv', url: vizier('I/239/hip_main', 'HIP,MultFlag,CCDM,Ncomp', bright) },
    gaia('dr4-hosts-rows.csv', `SELECT ${gsCols()} FROM gaiadr4.gaia_source AS g WHERE g.source_id IN (${ids([...pick('gaia_dr4_id'), ...pick('gaia_dr3_id')])})`, ['source_id']),
    // Known issue "Incorrect astrophysical parameters in gaia_source for 71,213 sources": ESA's own replacement query.
    gaia('dr4-hot-teff.csv', `SELECT h.source_id, h.flags_esphs, x.teff_gspphot FROM gaiadr4.ap_hot AS h JOIN gaiadr4.ap_xp AS x ON x.source_id = h.source_id WHERE h.source_id IN (${ids(hot)})`, ['source_id']),
    gaia('dr4-hosts-dr3.csv', `SELECT dr3_source_id, source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${ids(pick('gaia_dr3_id'))})`, ['dr3_source_id', 'source_id']),
    gaia('dr3-hosts-dr2.csv', `SELECT a.dr2_source_id, a.dr3_source_id, n.source_id, n.angular_distance, n.magnitude_difference, n.probable_match FROM gaiadr3.dr2_neighbourhood AS a JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = a.dr3_source_id WHERE a.dr2_source_id IN (${ids(dr2only)})`, ['dr2_source_id', 'source_id']),
    gaia('dr4-hip.csv', `SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE h.original_ext_source_id IN (${ids(hips)})`, ['hip', 'source_id']),
  ];
}

const queryText = (q) => (q.range ? q('<a>', '<b>') : q);

async function fetchSources(first = [...FILES, ...QUERIES], dependent = dependentQueries) {
  fs.mkdirSync(SOURCE_DIR, { recursive: true });
  const manifestFile = path.join(SOURCE_DIR, 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
  const get = async (spec) => {
    const file = path.join(SOURCE_DIR, spec.name);
    if (fs.existsSync(file) && manifest[spec.name]) return;
    const t0 = Date.now();
    let buf; let rows;
    if (spec.url) {
      buf = Buffer.from(await (await ok(spec.url)).arrayBuffer());
      // COS-06b: VizieR answers 200 with an error page when its database is down; such an answer is never kept.
      if (/\.tsv$/.test(spec.name) && (/QUERY_STATUS=ERROR/.test(buf.toString('utf8')) || !/^-+(\t-+)*\r?$/m.test(buf.toString('utf8')))) throw new Error(`${spec.name}: VizieR gave no table (${(buf.toString('utf8').match(/#INFO\tError=(.*)/) || [])[1] ?? 'no data'})`);
    }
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
  await run(first);
  await run(dependent());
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
  'hip-multiplicity.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/239/hip_main&HIP=677,746,2487,2762,3093,3419,5447,6815,7588,8544,8796,8903,9236,9487,9727,9836,9884,10053,10064,10306,10535,10819,10826,11484,11548,12390,12719,13209,13702,13847,14135,14354,14576,15382,16852,21281,21421,23879,24608,25336,25428,27468,28358,28360,28380,28614,28734,30343,30438,31681,32349,32607,33449,36188,36850,37279,37826,38382,42913,45238,46390,46454,48002,48273,48356,48437,49641,49669,49841,49929,50583,51233,52401,53423,54061,54872,55203,57565,57632,57936,58001,59803,60718,61084,61585,61932,62434,62956,64241,65109,65378,65474,67301,67457,67927,68933,69415,69481,69673,70576,71352,71681,71683,71795,72607,72622,74785,75312,76852,76952,77516,78662,81693,82396,84012,85792,86032,86228,87833,88964,89908,89937,90185,91262,92041,92855,93506,93825,95261,95501,97496,97649,98066,98636,100591,100751,101769,102488,103569,104858,105199,106942,107089,107310,107354,107608,109268,109427,110778,110960,111200,112029,112122,112405,113368,113881,113963,115404&-out=HIP,MultFlag,CCDM,Ncomp&-out.max=unlimited', date: '2026-12-25', bytes: 6355, sha256: '37212faf36d8584292a0b0d1dee99e7830ad817237fb1b8eef6cb24119fe345c' }, // COS-DUP-01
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
  return { id: r.source_id, ra: num(r.ra), dec: num(r.dec), pmra: num(r.pmra), pmdec: num(r.pmdec), parallax, error, relErr: error / parallax, dist: 1000 / parallax, gMag: num(r.phot_g_mean_mag), bpRp: num(r.bp_rp), gaiaTeff: num(r.teff), origin: r.astrometry_origin, source: 0, bias: num(r.tentative_parallax_bias), ruwe: num(r.ruwe) };
}

/** Gaia's own rule (two sources within 120 mas are one); the known issue says that some pairs remain in gaia_source. */
export function dropDuplicates(stars) {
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
export function selectGaia(src, gcnsDistance) {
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

// ---- COS-DUP-01: a Hipparcos star of the list that DR4 has too, with a parallax more than 20 % away (brightMissing keeps it).
export const SAME_STAR = Object.freeze({ arcsec: 1, maxDeltaG: 1.5, maxRuwe: 1.4, disputedSigma: 3,
  rule: 'a star of the list (Hipparcos) and a Gaia DR4 star are the same star when their places at epoch 2000 (the Gaia place taken back by its proper motion) are within 1 arcsec and their G within 1.5 mag (the G of the Hipparcos star from V and V-I). One record is kept: the Gaia one if its RUWE <= 1.4 and its relative parallax error is smaller than that of Hipparcos, otherwise the Hipparcos one (a Gaia solution without RUWE, as the binary ones, keeps Hipparcos). When the two parallaxes differ by more than 3 sigma (the two errors in quadrature) and the star is a known double or multiple in the Hipparcos catalogue (MultFlag or CCDM set), the record kept is marked "distance disputed".' });
const at2000 = (b) => ({ ra: b.ra - (17.5 * b.pmra) / 3.6e6 / Math.cos(b.dec * RAD), dec: b.dec - (17.5 * b.pmdec) / 3.6e6 });
/**
 * The pairs (Hipparcos star of the list, Gaia star) that are one star by SAME_STAR, and which record is kept.
 * multiplicity: Map(HIP -> { MultFlag, CCDM, Ncomp }) of hip-multiplicity.tsv.
 */
export function sameStars(aux, gaiaStars, multiplicity, rule = SAME_STAR) {
  const step = rule.arcsec / 3600; const rows = new Map();
  for (const g of gaiaStars) { if (g.pmra === null || g.pmdec === null || g.gMag === null) continue; const p = at2000(g); const k = Math.floor(p.dec / step); if (!rows.has(k)) rows.set(k, []); rows.get(k).push({ g, p }); }
  const pairs = [];
  for (const h of aux) {
    const k = Math.floor(h.dec / step);
    for (const kk of [k - 1, k, k + 1]) for (const { g, p } of rows.get(kk) ?? []) {
      const sep = separationMas(h, p) / 1000; if (sep > rule.arcsec) continue;
      if (h.gMag === null ? g.gMag >= SELECTION.brightMatch.maxG : Math.abs(g.gMag - h.gMag) > rule.maxDeltaG) continue;
      const m = multiplicity.get(h.hip) ?? null; const knownDouble = Boolean(m && (m.MultFlag || m.CCDM));
      const known = h.error !== undefined && h.error !== null; // the stars of the list without a Hipparcos entry have no parallax error
      const sigma = known ? Math.abs(g.parallax - h.parallax) / Math.hypot(g.error, h.error) : null;
      const keep = !known ? null : g.ruwe !== null && g.ruwe <= rule.maxRuwe && g.relErr < h.relErr ? 'gaia' : 'hipparcos';
      pairs.push({ name: h.mainId, hip: h.hip, gaiaDr4: g.id, separationArcsec: sep, gGaia: g.gMag, gHipparcos: h.gMag,
        gaia: { parallaxMas: g.parallax, errorMas: g.error, relErr: g.relErr, ruwe: g.ruwe }, hipparcos: { parallaxMas: h.parallax, errorMas: h.error, relErr: h.relErr, source: STAR_SOURCES[h.source] },
        multiplicity: m, knownDouble, sigma, keep, distanceDisputed: known && sigma > rule.disputedSigma && knownDouble, hipStar: h, gaiaStar: g });
    }
  }
  return pairs;
}

/**
 * COS-DUP-01: the stars of the set with one record per star. gaia: the Gaia stars (selectGaia), hip: the stars of the list
 * (addHipparcos .kept), src: openSources (hip-multiplicity.tsv). The record kept by the rule of SAME_STAR stays, the other goes;
 * a kept record over 3 sigma in a known multiple gets distanceDisputed. Refuses a pair the rule cannot decide.
 */
export function oneRecordPerStar(gaia, hip, src) {
  const multiplicity = new Map(readVizier(src.text('hip-multiplicity.tsv')).map((r) => [r.HIP, r]));
  const pairs = sameStars(hip, gaia, multiplicity);
  const twice = (key) => { const seen = new Set(); for (const p of pairs) { if (seen.has(p[key])) throw new Error(`same star: ${p[key]} is in two pairs; nothing written`); seen.add(p[key]); } };
  twice('name'); twice('gaiaDr4');
  const undecided = pairs.filter((p) => p.keep === null); if (undecided.length) throw new Error(`same star without a Hipparcos parallax error, the rule cannot choose: ${undecided.map((p) => `${p.name} = ${p.gaiaDr4}`).join('; ')}; nothing written`);
  const dropGaia = new Set(pairs.filter((p) => p.keep === 'hipparcos').map((p) => p.gaiaDr4)); const dropHip = new Set(pairs.filter((p) => p.keep === 'gaia').map((p) => p.name));
  for (const p of pairs.filter((x) => x.distanceDisputed)) (p.keep === 'gaia' ? p.gaiaStar : p.hipStar).distanceDisputed = { other: p.keep === 'gaia' ? { source: p.hipparcos.source, hip: p.hip, parallaxMas: p.hipparcos.parallaxMas, errorMas: p.hipparcos.errorMas } : { source: 'Gaia DR4', gaiaDr4: p.gaiaDr4, parallaxMas: p.gaia.parallaxMas, errorMas: p.gaia.errorMas, ruwe: p.gaia.ruwe }, sigma: p.sigma };
  return { gaiaStars: gaia.filter((s) => !dropGaia.has(s.id)), aux: hip.filter((s) => !dropHip.has(s.mainId)), pairs, dropGaia, dropHip };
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
const creditOf = (name) => CREDITS[/^hip-new/.test(name) ? 'hipparcosNewReduction' : /^hip-(main|multiplicity)/.test(name) ? 'hipparcos' : /^bayer/.test(name) ? 'kostjuk' : /^dr[34]-/.test(name) ? 'gaia' : /^gcns/.test(name) ? 'gcns' : /^nasa/.test(name) ? 'nasaExoplanetArchive' : /^mamajek/.test(name) ? 'mamajek' : 'iau'];

// ---- COS-06b: the stars in time. Their motions, in files of their own (cosmos-motion.bin and .json); the files above stay as they
// are, byte for byte, and so do the sources recorded above (the meta lists them).
const MOTION_COLS = 'g.source_id, g.pmra, g.pmdec, g.pmra_error, g.pmdec_error, g.radial_velocity, g.radial_velocity_error';
const nssMotion = (table, types, origin) => `SELECT a.source_id, a.pmra, a.pmdec, a.pmra_error, a.pmdec_error, g.radial_velocity, g.radial_velocity_error FROM gaiadr4.${table} AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.parallax >= 10 AND a.solution_type IN (${types}) AND g.astrometry_origin = '${origin}' AND g.parallax IS NULL`;
const MOTION_QUERIES = [ // the same selections as dr4-selection, dr4-nearest-rows and dr4-nss-*: every Gaia star of the set is in one of them
  gaia('dr4-motion.csv', sliced('g.source_id', (r) => `SELECT ${MOTION_COLS} FROM gaiadr4.gaia_source AS g WHERE ${r} AND g.parallax >= 10 AND g.parallax_over_error >= 5 AND (g.unreliable_astrometry = 'false' OR g.unreliable_astrometry IS NULL)`), ['source_id']),
  gaia('dr4-motion-nearest.csv', `SELECT DISTINCT ${MOTION_COLS} FROM gaiadr4.gaia_source AS g JOIN gaiadr4.nearest_stars_dynamics AS n ON n.source_id = g.source_id`, ['source_id']),
  gaia('dr4-motion-nss.csv', [nssMotion('nss_acceleration_astro', "'JerkColour'", 'nss_acceleration_astro'), nssMotion('nss_two_body_orbit', "'OrbitalPoorlyConstrained', 'AstroSpectroSB2'", 'nss_two_body_orbit')], ['source_id']),
  { name: 'cns3-gl710.tsv', url: `${VIZIER}?-source=V/70A/catalog&Name=Gl%20710&-out=Name,Comp,HD,DM,RV,plx&-out.max=unlimited` }, // Gliese 710 -> its HD number
];
const gl710Hd = (text) => readVizier(text).find((r) => r.Name.trim() === 'Gl 710')?.HD;
const motionDependent = () => {
  const hd = gl710Hd(read('cns3-gl710.tsv')); if (!hd) throw new Error('Gliese 710: no HD number in CNS3');
  const bright = brightHips();
  return [
    { name: 'hip-motion.tsv', url: vizier('I/311/hip2', 'HIP,pmRA,pmDE,e_pmRA,e_pmDE', bright) },
    { name: 'xhip-rv.tsv', url: vizier('V/137D/XHIP', 'HIP,RV,e_RV,q_RV,r_RV', bright) },
    { name: 'hip-gl710.tsv', url: `${VIZIER}?-source=I/239/hip_main&HD=${hd}&-out=HIP,HD&-out.max=unlimited` }, // HD -> HIP in the Hipparcos catalogue itself
  ];
};
const motionDependent2 = () => {
  const hip = readVizier(read('hip-gl710.tsv'))[0]?.HIP; if (!hip) throw new Error('Gliese 710: its HD number has no entry in the Hipparcos catalogue');
  return [
    gaia('dr4-encounter-hip.csv', `SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE h.original_ext_source_id IN (${hip})`, ['hip', 'source_id']),
  ];
};
export const MOTION_RECORDED = Object.freeze({
  'dr4-motion.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-23', bytes: 30363495, rows: 322320, sha256: '5a52077167a783c022ce06f6664b8546f65a064ba4d5a3b87a699e683eb70dae' },
  'dr4-motion-nearest.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-23', bytes: 33107, rows: 355, sha256: '1dd8d6294d95aeaf3cb76b1434bf77dfaa53626e045f32aa59e56e002bbc1b77' },
  'dr4-motion-nss.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-23', bytes: 764021, rows: 7843, sha256: 'b07114ee08971ae30abaa0619ea40471c90bf619d0e3cc97d174da24f3e9c025' },
  'cns3-gl710.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/70A/catalog&Name=Gl%20710&-out=Name,Comp,HD,DM,RV,plx&-out.max=unlimited', date: '2026-12-23', bytes: 1887, sha256: 'f5355610283c5c6cffb812cb37de036e7a4dd9373bec83cbdb98f9a74240b735' },
  'hip-motion.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/311/hip2&HIP=677,746,2487,2762,3093,3419,5447,6815,7588,8544,8796,8903,9236,9487,9727,9836,9884,10053,10064,10306,10535,10819,10826,11484,11548,12390,12719,13209,13702,13847,14135,14354,14576,15382,16852,21281,21421,23879,24608,25336,25428,27468,28358,28360,28380,28614,28734,30343,30438,31681,32349,32607,33449,36188,36850,37279,37826,38382,42913,45238,46390,46454,48002,48273,48356,48437,49641,49669,49841,49929,50583,51233,52401,53423,54061,54872,55203,57565,57632,57936,58001,59803,60718,61084,61585,61932,62434,62956,64241,65109,65378,65474,67301,67457,67927,68933,69415,69481,69673,70576,71352,71681,71683,71795,72607,72622,74785,75312,76852,76952,77516,78662,81693,82396,84012,85792,86032,86228,87833,88964,89908,89937,90185,91262,92041,92855,93506,93825,95261,95501,97496,97649,98066,98636,100591,100751,101769,102488,103569,104858,105199,106942,107089,107310,107354,107608,109268,109427,110778,110960,111200,112029,112122,112405,113368,113881,113963,115404&-out=HIP,pmRA,pmDE,e_pmRA,e_pmDE&-out.max=unlimited', date: '2026-12-23', bytes: 9077, sha256: 'e6adb99d009b883b84cfcf2573ebdf52f89cb31c41195bc67671e8c28f9248ce' },
  'xhip-rv.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/137D/XHIP&HIP=677,746,2487,2762,3093,3419,5447,6815,7588,8544,8796,8903,9236,9487,9727,9836,9884,10053,10064,10306,10535,10819,10826,11484,11548,12390,12719,13209,13702,13847,14135,14354,14576,15382,16852,21281,21421,23879,24608,25336,25428,27468,28358,28360,28380,28614,28734,30343,30438,31681,32349,32607,33449,36188,36850,37279,37826,38382,42913,45238,46390,46454,48002,48273,48356,48437,49641,49669,49841,49929,50583,51233,52401,53423,54061,54872,55203,57565,57632,57936,58001,59803,60718,61084,61585,61932,62434,62956,64241,65109,65378,65474,67301,67457,67927,68933,69415,69481,69673,70576,71352,71681,71683,71795,72607,72622,74785,75312,76852,76952,77516,78662,81693,82396,84012,85792,86032,86228,87833,88964,89908,89937,90185,91262,92041,92855,93506,93825,95261,95501,97496,97649,98066,98636,100591,100751,101769,102488,103569,104858,105199,106942,107089,107310,107354,107608,109268,109427,110778,110960,111200,112029,112122,112405,113368,113881,113963,115404&-out=HIP,RV,e_RV,q_RV,r_RV&-out.max=unlimited', date: '2026-12-23', bytes: 7430, sha256: 'b77a8ca1d80634fdaafaec7d66d305d0e192ea9170cd7970d6c1fb31ad02bbaf' },
  'hip-gl710.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/239/hip_main&HD=168442&-out=HIP,HD&-out.max=unlimited', date: '2026-12-23', bytes: 1595, sha256: '18fa554fc2e5aa5560829449f82c62f0045382f06ce5013f5acea92445961253' },
  'dr4-encounter-hip.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-23', bytes: 94, rows: 1, sha256: '5fcb77dc5a7cea1e3770cd0c1e870de36549d9ee91df44b3ec6de48e718b2959' },
  // COS-06h (node tools/build-cosmos.mjs --fetch-xhip)
  'xhip-readme.txt': { url: 'https://vizier.cfa.harvard.edu/ftp/cats/V/137D/ReadMe', date: '2026-12-24', bytes: 20903, sha256: '72ce28907e3bee7a67ffb1d9dd9dc480816944d2582eed184d039d42c9172fab' },
  'xhip-all.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/137D/XHIP&-out=HIP,Plx,RV,e_RV,q_RV,r_RV&-out.max=unlimited', date: '2026-12-24', bytes: 3924190, sha256: 'f0795777a9bd11a883b396bf35c45ef33d8bd2b0113126e4b70623f3cf89e627' },
  'xhip-refs.tsv': { url: 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=V/137D/refs&-out=KeyCode,BibCode&-out.max=unlimited', date: '2026-12-24', bytes: 17870, sha256: '76d729fddaa56ba6fc26488b39a2a85f25221b75db852dbac77f9014743dcc59' },
  'dr4-hip-all.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-24', bytes: 6273390, rows: 123068, sha256: 'cc710569b1c941e6c52e62d437003a288b9f22f92df1a95667fc5531d8b4c499' },
  'dr4-kervella-xhip.csv': { url: 'https://gea.esac.esa.int/tap-server/tap', date: '2026-12-24', bytes: 457087, rows: 10176, sha256: 'c2ed92d171dc9f291ec5f97342f62697db3f7a93180f232ecc27bd4e8d8009bc' },
});
export const MOTION_FILES = Object.freeze(['cosmos-motion.bin', 'cosmos-motion.json']);

// ---- COS-06h: XHIP radial velocities for the Gaia DR4 stars that have none, linked by identifier only, by the path of the
// figures (COS-06g): HIP -> Gaia DR3 (gaiadr3.hipparcos2_best_neighbour, here the whole table) or Kervella et al. 2022 table A1
// -> DR4 (gaiadr4.dr3_neighbourhood). The columns of XHIP as its ReadMe gives them (VizieR V/137D, mirror of the CfA).
const XHIP_README = 'https://vizier.cfa.harvard.edu/ftp/cats/V/137D/ReadMe';
const XHIP_QUERIES = [
  { name: 'xhip-readme.txt', url: XHIP_README },
  { name: 'xhip-all.tsv', url: vizier('V/137D/XHIP', 'HIP,Plx,RV,e_RV,q_RV,r_RV') },
  { name: 'xhip-refs.tsv', url: vizier('V/137D/refs', 'KeyCode,BibCode') },
  gaia('dr4-hip-all.csv', sliced('h.source_id', (r) => `SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE ${r}`), ['hip', 'source_id']),
];
/** XHIP rows with a radial velocity (e_RV 999: "error not available though RV is available", ReadMe Note 12). */
export const readXhip = (text) => readVizier(text).filter((r) => r.RV !== '').map((r) => ({ ...r, e_RV: r.e_RV === '' || Number(r.e_RV) === 999 ? '' : r.e_RV }));
const XHIP = Object.freeze({
  citation: 'Anderson, E. & Francis, C. 2012, XHIP: An extended Hipparcos compilation, Astronomy Letters 38, 331 (VizieR V/137D)', credit: 'E. Anderson, C. Francis; VizieR, CDS Strasbourg', readme: XHIP_README,
  rule: ['a Gaia DR4 star of this data with a proper motion and no radial_velocity takes the RV of XHIP of its HIP number; the radial velocity of Gaia is never replaced', 'HIP -> Gaia DR3 by gaiadr3.hipparcos2_best_neighbour, else Kervella et al. 2022 table A1 (HIP -> EDR3 = DR3); DR3 -> DR4 by gaiadr4.dr3_neighbourhood (probable_match, else the same source_id); by identifier only, as the figures (COS-06g)', 'one HIP for one star: a HIP that reaches two stars of this data, or a star that two HIP numbers reach, is left out', 'every quality flag (A to D) is used, as for the Hipparcos stars (COS-06b); the flag is kept per star', 'the escape-speed cut (COS-06e) applies: such a star is not moved (kind 5)'],
  columns: { RV: 'RV (F7.2, km/s): "? Radial velocity"', e_RV: 'e_RV (F6.2, km/s): "? Standard error on RV"; Note 12: "999 = error not available though RV is available" (read here as not known)', q_RV: 'q_RV (A1): "[ABCD] Quality flag on RV"; Note 13: A = most likely to be within stated error bounds, B = may have small systematic errors, C = may have larger systematic errors, D = no error available or other serious problems', r_RV: 'r_RV (A15, biblio.dat): "Reference for RV"; key codes 501-703 of refs.dat (Note 25), a bibcode each; "2010.........SIMBAD": through SIMBAD without a source reference (Note 26)' },
});
const SKY_ONLY_PROVENANCE = 'PREDICTED, with an assumption: no radial velocity is measured, so it is taken as 0; the star is moved across the sky by its OBSERVED proper motion and its distance from the Sun is kept as today';
/** The HIP numbers with an XHIP radial velocity that the whole of hipparcos2_best_neighbour does not link: by Kervella et al. 2022. */
const xhipDependent = () => {
  const linked = new Set(parseCsv(read('dr4-hip-all.csv')).map((r) => r.hip)); const wanted = new Set(readXhip(read('xhip-all.tsv')).map((r) => r.HIP).filter((h) => !linked.has(h)));
  const dr3 = [...new Set(readVizier(read('kervella2022-hip-edr3.tsv')).filter((r) => wanted.has(r.HIP)).map((r) => r.GaiaEDR3).filter(Boolean))].sort();
  const chunks = []; for (let k = 0; k < dr3.length; k += 1000) chunks.push(`SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${dr3.slice(k, k + 1000).join(', ')})`);
  return [gaia('dr4-kervella-xhip.csv', chunks, ['dr3_source_id', 'source_id'])];
};

// ---- COS-06g: the constellation figures (Stellarium, sky culture "modern", pinned to one commit) and the Gliese names (CNS3).
// Matched by identifier only: HIP -> Gaia DR3 (gaiadr3.hipparcos2_best_neighbour) -> Gaia DR4 (gaiadr4.dr3_neighbourhood), or the
// HIP number of a star taken from Hipparcos; never by position. CNS3 -> HD -> HIP (the HD column of the Hipparcos catalogue).
export const STELLARIUM_COMMIT = '69b2bf384e8eea3438208f5f6e1a9c410b87db5f'; // 2026-12-23, "Fix missing and garbled star names in the modern sky culture (#5297)"
const STELLARIUM_RAW = `https://raw.githubusercontent.com/Stellarium/stellarium/${STELLARIUM_COMMIT}/skycultures/modern`;
const FIGURES_QUERIES = [
  { name: 'stellarium-modern-index.json', url: `${STELLARIUM_RAW}/index.json` },
  { name: 'stellarium-modern-description.md', url: `${STELLARIUM_RAW}/description.md` }, // its "License" section
  { name: 'cns3-catalog.tsv', url: `${VIZIER}?-source=V/70A/catalog&-out=Name,Comp,HD&-out.max=unlimited` },
  { name: 'hip-hd.tsv', url: `${VIZIER}?-source=I/239/hip_main&-out=HIP,HD,RAICRS,DEICRS,Plx&-out.max=unlimited` },
];
/** The figures drawn: the 88 constellations and the asterisms (the "ray helpers", guide lines of Stellarium, are not figures). */
export const figureList = (index) => [...index.constellations.map((f) => ({ ...f, kind: 'constellation' })), ...(index.asterisms ?? []).filter((a) => !a.is_ray_helper).map((f) => ({ ...f, kind: 'asterism' }))];
const ids = (index) => figureList(index).flatMap((f) => (f.lines ?? []).flat());
/** The HIP numbers of the figures (integers in the lines of Stellarium). */
export const figureHips = (index) => [...new Set(ids(index).filter((h) => Number.isInteger(h)))].sort((a, b) => a - b);
/** The Gaia DR3 source_id of the figures (strings of digits in the lines of Stellarium); other strings ("DSO:IC2602") are not stars. */
export const figureDr3 = (index) => [...new Set(ids(index).filter((h) => typeof h === 'string' && /^\d+$/.test(h)))].sort();
/** CNS3 rows with an HD number -> HIP (the Hipparcos catalogue's own HD column). */
export function cnsHips(cns, hipHd) {
  const byHd = new Map(); for (const r of hipHd) if (r.HD) { const list = byHd.get(r.HD) ?? []; list.push(r.HIP); byHd.set(r.HD, list); }
  return cns.filter((r) => r.HD).map((r) => ({ name: r.Name.trim(), comp: r.Comp.trim(), hd: r.HD, hips: byHd.get(r.HD) ?? [] }));
}
const figuresDependent = () => {
  const index = JSON.parse(read('stellarium-modern-index.json'));
  const cns = cnsHips(readVizier(read('cns3-catalog.tsv')), readVizier(read('hip-hd.tsv')));
  const hips = [...new Set([...figureHips(index).map(String), ...cns.flatMap((c) => c.hips)])].sort((a, b) => a - b);
  return [gaia('dr4-figures-hip.csv', `SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE h.original_ext_source_id IN (${hips.join(', ')})`, ['hip', 'source_id']),
    gaia('dr4-figures-dr3.csv', `SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${figureDr3(index).join(', ')})`, ['dr3_source_id', 'source_id'])];
};
/** The HIP numbers asked for that gaiadr3.hipparcos2_best_neighbour does not give (the brightest stars mostly: Alkaid, Merak, ...). */
const unmatchedHips = () => {
  const index = JSON.parse(read('stellarium-modern-index.json'));
  const cns = cnsHips(readVizier(read('cns3-catalog.tsv')), readVizier(read('hip-hd.tsv')));
  const got = new Set(parseCsv(read('dr4-figures-hip.csv')).map((r) => r.hip));
  return [...new Set([...figureHips(index).map(String), ...cns.flatMap((c) => c.hips)])].filter((h) => !got.has(h)).sort((a, b) => a - b);
};
// Kervella et al. 2022, table A1: the Gaia EDR3 source of every Hipparcos star, a published cross-identification (EDR3 = DR3 source_id).
// The whole table (HIP, GaiaEDR3 only): a list of the HIP numbers wanted is too long for one VizieR request.
const figuresDependent2 = () => [{ name: 'kervella2022-hip-edr3.tsv', url: vizier('J/A%2BA/657/A7/tablea1', 'HIP,GaiaEDR3') }];
const figuresDependent3 = () => {
  const wanted = new Set(unmatchedHips());
  const dr3 = [...new Set(readVizier(read('kervella2022-hip-edr3.tsv')).filter((r) => wanted.has(r.HIP)).map((r) => r.GaiaEDR3).filter(Boolean))].sort();
  return [gaia('dr4-figures-kervella.csv', `SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${dr3.join(', ')})`, ['dr3_source_id', 'source_id'])];
};
export const FIGURES_RECORDED = Object.freeze({
  'stellarium-modern-index.json': { url: `${STELLARIUM_RAW}/index.json`, date: '2026-12-23', bytes: 219079, sha256: '893fa01007278fd7bd0a4462307d8e5dace6496d51d1fcf3ee0db50fb1f1fc13' },
  'stellarium-modern-description.md': { url: `${STELLARIUM_RAW}/description.md`, date: '2026-12-23', bytes: 64272, sha256: 'eca35d4ce0ac45ef330f7d95a34ca6d8f79c076b51e2f597e5170ce61c327204' },
  'cns3-catalog.tsv': { url: `${VIZIER}?-source=V/70A/catalog&-out=Name,Comp,HD&-out.max=unlimited`, date: '2026-12-23', bytes: 59303, sha256: '65a36efd22d7eb98071e1e5ee69f477d984f44136f9aa701ceea7dcf4b92f41d' },
  'hip-hd.tsv': { url: `${VIZIER}?-source=I/239/hip_main&-out=HIP,HD,RAICRS,DEICRS,Plx&-out.max=unlimited`, date: '2026-12-23', bytes: 5674540, sha256: 'ab01c2e789942159e2c0b0e04c0505afe080de8b4d671ffb798a03721e9d6d44' },
  'dr4-figures-hip.csv': { url: GAIA_TAP, date: '2026-12-23', bytes: 82790, rows: 1626, sha256: 'af7666af126ccb1980be35670a5370968caa94f98b03ade616d621db4189d09e' },
  'dr4-figures-dr3.csv': { url: GAIA_TAP, date: '2026-12-23', bytes: 4734, rows: 106, sha256: 'ee87c23089c9880d20dc2ace7046d2ff89f3d56c02c895d328abbc1070ed2466' },
  'kervella2022-hip-edr3.tsv': { url: vizier('J/A%2BA/657/A7/tablea1', 'HIP,GaiaEDR3'), date: '2026-12-23', bytes: 3132654, sha256: 'ae07746e00d8531244a5ae8f3faf073febf873ce8669181c1e0d967a2520b8e2' },
  'dr4-figures-kervella.csv': { url: GAIA_TAP, date: '2026-12-23', bytes: 24785, rows: 551, sha256: '2c8864019698d7135116b66f5693275aa0a5246b662aa30a868feba4a17de6b8' },
});
export const FIGURES_FILE = 'cosmos-figures.json';
const STELLARIUM = Object.freeze({ name: 'Stellarium, sky culture "modern" (skycultures/modern/index.json)', authors: "Stellarium's team", commit: STELLARIUM_COMMIT, repository: 'https://github.com/Stellarium/stellarium',
  license: 'CC BY-SA 4.0', licenseText: 'Text and data: CC BY-SA 4.0', licenseFile: 'skycultures/modern/description.md, section "License" (the illustrations, not used here, are under the Free Art License)', licensePage: 'https://creativecommons.org/licenses/by-sa/4.0/',
  changes: 'only the lines of the figures and their English names are used; the HIP and Gaia DR3 numbers of their ends are matched to the stars of this data (rule below); nothing else is taken' });
const KERVELLA_2022 = Object.freeze({ citation: 'Kervella, P., Arenou, F. & Thevenin, F. 2022, Stellar and substellar companions from Gaia EDR3. Proper-motion anomaly and resolved common proper-motion pairs, A&A 657, A7 (table A1: the Gaia EDR3 source of every Hipparcos star)', doi: '10.1051/0004-6361/202142146', vizier: 'J/A+A/657/A7' });
const CNS3 = Object.freeze({ citation: 'Gliese, W. & Jahreiss, H. 1991, Preliminary Version of the Third Catalogue of Nearby Stars (VizieR V/70A)', credit: 'W. Gliese, H. Jahreiss; VizieR, CDS Strasbourg' });
export const FIGURE_MATCH = Object.freeze([
  'by identifier only, never by position',
  'a HIP number: the star of this data taken from Hipparcos with that number; otherwise gaiadr3.hipparcos2_best_neighbour (HIP -> Gaia DR3); otherwise Kervella et al. 2022, table A1 (HIP -> Gaia EDR3 = DR3); then DR3 -> DR4 by gaiadr4.dr3_neighbourhood (probable_match, else the same source_id)',
  'a Gaia DR3 number: DR3 -> DR4 by gaiadr4.dr3_neighbourhood (same rule)',
  'a line is drawn only when both of its ends are stars of this data (within 100 pc)']);
const CNS_NAME = 'CNS3 -> HD -> HIP -> Gaia DR3 -> DR4';
const IAU_LINK = 'IAU-CSN HIP -> Gaia DR3 (gaiadr3.hipparcos2_best_neighbour, or Kervella et al. 2022 table A1) -> DR4 (gaiadr4.dr3_neighbourhood)';
/** "Gl 710" -> "Gliese 710" (the name Gl stands for); GJ, NN and Wo numbers are written as CNS3 has them. */
export const cnsName = (name, comp) => `${name.replace(/^Gl\s+/, 'Gliese ').replace(/\s+/g, ' ')}${comp ? ` ${comp}` : ''}`;

/**
 * COS-06g: the HIP and Gaia DR3 numbers -> the stars of the set. stars: as built (s.i, s.id, s.hip); src: the sources (with FIGURES_RECORDED).
 * -> { hipStar: Map(HIP string -> i), dr3Star: Map(DR3 id -> i), via: counts, ambiguous: [] }
 */
export function figureMatcher(stars, src) {
  const byId = new Map(stars.filter((s) => s.id).map((s) => [s.id, s.i]));
  const hipStar = new Map(); const via = { hipparcosStar: 0, hipparcos2BestNeighbour: 0, kervella2022: 0 }; const ambiguous = [];
  const ofRows = (rows) => [...new Set(rows.map((r) => byId.get(r.source_id)).filter((i) => i !== undefined))];
  for (const s of stars) if (s.hip && !s.id) { hipStar.set(String(s.hip), s.i); via.hipparcosStar += 1; }
  const take = (hip, hit, key) => {
    if (!hit.length) return;
    if (hipStar.has(hip)) { if (!hit.includes(hipStar.get(hip))) ambiguous.push({ hip: Number(hip), kept: hipStar.get(hip), alsoGaia: hit, rule: 'the star taken from Hipparcos with this number is kept' }); return; }
    if (hit.length > 1) ambiguous.push({ hip: Number(hip), stars: hit, rule: 'more than one DR4 counterpart: the nearest of them in the list of the data is kept' });
    hipStar.set(hip, Math.min(...hit)); via[key] += 1;
  };
  for (const [hip, rows] of counterparts(src.csv('dr4-figures-hip.csv'), 'hip').groups) take(hip, ofRows(rows), 'hipparcos2BestNeighbour');
  const kd = counterparts(src.csv('dr4-figures-kervella.csv'), 'dr3_source_id').groups; const best = new Set(src.csv('dr4-figures-hip.csv').map((r) => r.hip));
  for (const r of readVizier(src.text('kervella2022-hip-edr3.tsv'))) if (r.GaiaEDR3 && !best.has(r.HIP) && kd.has(r.GaiaEDR3)) take(r.HIP, ofRows(kd.get(r.GaiaEDR3)), 'kervella2022');
  const dr3Star = new Map(); for (const [id, rows] of counterparts(src.csv('dr4-figures-dr3.csv'), 'dr3_source_id').groups) { const hit = ofRows(rows); if (hit.length) dr3Star.set(id, Math.min(...hit)); }
  return { hipStar, dr3Star, via, ambiguous };
}

/** COS-CLIP-04b: the places of the figures in time, in the words of the page (COS-06h: the legend of the dimmed stars and the
 *  styles of the lines). "star not moved" only for the stars that are not moved: a radial velocity faster than the escape speed. */
export const FIGURES_IN_TIME = 'PREDICTED: the straight-line motion of cosmos-motion.json. A star without a measured radial velocity is moved across the sky only (radial velocity assumed 0, distance kept as today): its lines are dotted, approximate. Only a star that is not moved, its radial velocity faster than the escape speed of the Galaxy (probably wrong) or no proper motion measured, keeps its place of today: its lines are marked "star not moved" (dash-dot).';

/** COS-06g: cosmos-figures.json. Every end of a line is a star index (>= 0) or -(k + 1) for missing[k]. */
export function buildFigures(stars, src, match, starsSha) {
  const index = JSON.parse(src.text('stellarium-modern-index.json'));
  const hipRows = new Map(readVizier(src.text('hip-hd.tsv')).map((r) => [r.HIP, r]));
  const common = (h) => index.common_names?.[`HIP ${h}`]?.[0]?.english ?? null;
  const missing = []; const missingAt = new Map();
  const refOf = (h) => {
    if (Number.isInteger(h) && match.hipStar.has(String(h))) return match.hipStar.get(String(h));
    if (typeof h === 'string' && match.dr3Star.has(h)) return match.dr3Star.get(h);
    const key = String(h); if (missingAt.has(key)) return -(missingAt.get(key) + 1);
    let m;
    if (Number.isInteger(h)) {
      const r = hipRows.get(String(h)); const plx = r ? num(r.Plx) : null;
      const reason = !r ? 'not in the Hipparcos catalogue' : plx !== null && plx >= SELECTION.minParallaxMas ? `within 100 pc by its Hipparcos parallax (${plx} mas), but not matched by identifier to a star of this data` : 'beyond 100 pc (Hipparcos parallax below 10 mas)';
      m = { ref: `HIP ${h}`, name: common(h), reason, ...(r ? { dir: icrsToGalactic(Number(r.RAICRS), Number(r.DEICRS)).map((v) => Number(v.toFixed(6))), distPc: plx > 0 ? Number((1000 / plx).toFixed(1)) : null } : {}) };
    } else if (/^\d+$/.test(key)) m = { ref: `Gaia DR3 ${key}`, name: null, reason: 'no Gaia DR4 counterpart among the stars of this data (no place given here)' };
    else m = { ref: key, name: null, reason: 'not a star (a deep-sky object)' };
    missing.push(m); missingAt.set(key, missing.length - 1); return -missing.length;
  };
  const figures = figureList(index).map((f) => {
    const lines = (f.lines ?? []).map((line) => line.map(refOf));
    const ends = [...new Set(lines.flat())]; const absent = ends.filter((e) => e < 0);
    const segments = lines.reduce((n, l) => n + l.length - 1, 0); const drawn = lines.reduce((n, l) => n + l.slice(1).filter((e, k) => e >= 0 && l[k] >= 0).length, 0);
    return { id: f.id.replace(/^(CON|AST) modern /, ''), kind: f.kind, name: f.common_name?.english ?? f.common_name?.native ?? f.id, ...(f.common_name?.native && f.kind === 'constellation' ? { latin: f.common_name.native } : {}),
      state: absent.length === 0 ? 'complete' : absent.length < ends.length ? 'partial' : 'absent', segments, drawn, ...(absent.length ? { missing: absent.map((e) => -e - 1) } : {}), lines };
  });
  const state = (s, kind) => figures.filter((f) => f.state === s && f.kind === kind).length;
  const sources = Object.entries(FIGURES_RECORDED).filter(([name]) => !/^cns3/.test(name)).map(([name, r]) => ({ name, url: r.url, date: r.date, sha256: r.sha256, bytes: r.bytes, ...(r.rows ? { rows: r.rows } : {}) }));
  return {
    format: 'luminomorphism.cosmos-figures/1',
    note: 'Living Cosmos (COS-06g): the lines of the constellations and asterisms of the sky culture "modern" of Stellarium, matched to the stars of stars-100pc.bin; built by tools/build-cosmos.mjs.',
    provenance: { figures: 'INTERPRETIVE: a cultural convention, not a physical structure; the stars of a figure are mostly at very different distances', placesToday: 'OBSERVED (the places of the stars of this data)', placesInTime: FIGURES_IN_TIME, missingEnds: 'OBSERVED direction and Hipparcos parallax, never moved; drawn only with "Show partial figures", marked as missing' },
    source: STELLARIUM, match: { rule: FIGURE_MATCH, via: match.via, ambiguous: match.ambiguous, credits: { kervella2022: KERVELLA_2022, gaia: CREDITS.gaia.credit, hipparcos: CREDITS.hipparcos.citation } },
    stars: { file: 'stars-100pc.bin', sha256: starsSha },
    counts: { figures: figures.length, constellations: { complete: state('complete', 'constellation'), partial: state('partial', 'constellation'), absent: state('absent', 'constellation') }, asterisms: { complete: state('complete', 'asterism'), partial: state('partial', 'asterism'), absent: state('absent', 'asterism') }, missingEnds: missing.length },
    sources, missing, figures,
  };
}

/**
 * COS-06g: names for the stars that have none, by the links of the figures (figureMatcher, Kervella 2022 included):
 * the IAU names that collectNames could not place (their HIP was not in dr4-hip.csv: Alkaid, Merak, Phecda, ...), then the Gliese
 * names of CNS3 (CNS3 -> HD -> HIP). An IAU name comes first; the CNS3 name of the same star is then one of its other names.
 * Left out (reported): a CNS3 row whose HD number has more than one HIP; two CNS3 rows, or two IAU names, that end at the same star.
 */
export function cnsSupplement(stars, src, match, named) {
  const leftOut = { hdWithSeveralHip: [], sameStar: [], iauSameStar: [], alreadyNamed: 0, notInData: 0 };
  const iau = new Map();
  for (const n of readStarNames(src.text('iau-csn.txt'))) {
    const i = n.hip ? match.hipStar.get(n.hip) : undefined; if (i === undefined || named.has(i)) continue;
    if (iau.has(i)) { leftOut.iauSameStar.push({ i, names: [iau.get(i).name, n.name] }); iau.get(i).dropped = true; continue; }
    iau.set(i, { name: n.name, hip: n.hip });
  }
  const rows = cnsHips(readVizier(src.text('cns3-catalog.tsv')), readVizier(src.text('hip-hd.tsv'))).filter((c) => c.name !== 'Sun');
  const toStar = new Map();
  for (const c of rows) {
    if (c.hips.length > 1) { leftOut.hdWithSeveralHip.push(`${c.name}${c.comp ? ` ${c.comp}` : ''} (HD ${c.hd}: HIP ${c.hips.join(', ')})`); continue; }
    const i = c.hips.length ? match.hipStar.get(c.hips[0]) : undefined; if (i === undefined) { leftOut.notInData += 1; continue; }
    if (named.has(i)) { leftOut.alreadyNamed += 1; continue; }
    const list = toStar.get(i) ?? []; list.push(c); toStar.set(i, list);
  }
  const entries = [];
  for (const i of [...new Set([...iau.keys(), ...toStar.keys()])].sort((a, b) => a - b)) {
    const s = stars[i]; const name = iau.get(i); const list = toStar.get(i) ?? [];
    if (list.length > 1) leftOut.sameStar.push({ i, rows: list.map((c) => `${c.name}${c.comp ? ` ${c.comp}` : ''}`) });
    const c = list.length === 1 ? list[0] : null; const gaiaAlias = s.id ? [`Gaia DR4 ${s.id}`] : [];
    if (name && !name.dropped) {
      entries.push({ i, name: name.name, aliases: [...(c ? [cnsName(c.name, c.comp), `HD ${c.hd}`] : []), `HIP ${name.hip}`, ...gaiaAlias], nameSource: 'IAU Catalog of Star Names', link: IAU_LINK, ...(c ? { cns: `${c.name}${c.comp ? ` ${c.comp}` : ''}` } : {}), ...(s.id ? { gaiaDr4: s.id } : {}) });
    } else if (c) {
      entries.push({ i, name: cnsName(c.name, c.comp), aliases: [`HD ${c.hd}`, `HIP ${c.hips[0]}`, ...gaiaAlias], nameSource: CNS_NAME, cns: `${c.name}${c.comp ? ` ${c.comp}` : ''}`, ...(s.id ? { gaiaDr4: s.id } : {}) });
    }
  }
  return { entries, leftOut };
}

// Units: the IAU 2012 astronomical unit (Resolution B2), the parsec of 648000/pi au, the Julian year.
const AU_KM = 149597870.7; const YEAR_S = 31557600; const PC_AU = 648000 / Math.PI;
export const KM_S_AU_YR = AU_KM / YEAR_S; // 4.74047... km/s for 1 au per year (1 mas/yr at 1 kpc)
export const KM_S_PC_MYR = (1e6 * YEAR_S) / (PC_AU * AU_KM); // 1 km/s in pc per million years
/** Heliocentric space velocity (km/s, galactic axes) from an ICRS place (deg), a parallax (mas), proper motions (mas/yr) and a radial velocity (km/s). */
export function spaceVelocity({ ra, dec, parallax, pmra, pmdec, rv }) {
  const a = ra * RAD; const d = dec * RAD; const va = (KM_S_AU_YR * pmra) / parallax; const vd = (KM_S_AU_YR * pmdec) / parallax;
  const v = [rv * Math.cos(d) * Math.cos(a) - va * Math.sin(a) - vd * Math.sin(d) * Math.cos(a), rv * Math.cos(d) * Math.sin(a) + va * Math.cos(a) - vd * Math.sin(d) * Math.sin(a), rv * Math.sin(d) + vd * Math.cos(d)];
  return GALACTIC_MATRIX.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
}
/** The standard error of the speed (km/s) from the errors of the proper motions, the parallax and the radial velocity, taken as independent. */
export function speedError({ parallax, error, pmra, pmdec, pmraError, pmdecError, rvError }) {
  const k = KM_S_AU_YR / parallax; const rel = error / parallax;
  return Math.sqrt((k * pmraError) ** 2 + (k * pmra * rel) ** 2 + (k * pmdecError) ** 2 + (k * pmdec * rel) ** 2 + rvError ** 2);
}
/** Closest approach to the Sun on a straight line: r0 (pc), v (pc/Myr) -> { tMyr, dPc }. */
export function closestApproach(r0, v) {
  const vv = v[0] ** 2 + v[1] ** 2 + v[2] ** 2; const t = vv > 0 ? -(r0[0] * v[0] + r0[1] * v[1] + r0[2] * v[2]) / vv : 0;
  return { tMyr: t, dPc: Math.hypot(r0[0] + v[0] * t, r0[1] + v[1] * t, r0[2] + v[2] * t) };
}
const ENCOUNTER_SAMPLES = 20000;
function gaussians(seed) { // mulberry32 and Box-Muller: the same draws at every build
  let a = seed >>> 0; const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}
/** The closest approach of a star, nominal and from 20 000 draws of its measured values within their errors (5, 50, 95 %). */
export function encounterOf(m, seed) {
  const dir = icrsToGalactic(m.ra, m.dec); const at = (p) => dir.map((c) => (c * 1000) / p);
  const nominal = closestApproach(at(m.parallax), spaceVelocity(m).map((c) => c * KM_S_PC_MYR));
  const g = gaussians(seed); const t = []; const d = [];
  for (let k = 0; k < ENCOUNTER_SAMPLES; k += 1) {
    const s = { ra: m.ra, dec: m.dec, parallax: m.parallax + g() * m.error, pmra: m.pmra + g() * m.pmraError, pmdec: m.pmdec + g() * m.pmdecError, rv: m.rv + g() * m.rvError };
    const c = closestApproach(at(s.parallax), spaceVelocity(s).map((x) => x * KM_S_PC_MYR)); t.push(c.tMyr * 1e6); d.push(c.dPc);
  }
  const q = (list, f) => { const sorted = [...list].sort((x, y) => x - y); return sorted[Math.round(f * (sorted.length - 1))]; };
  return { years: nominal.tMyr * 1e6, pc: nominal.dPc, au: nominal.dPc * PC_AU, sampled: { draws: ENCOUNTER_SAMPLES, years: [q(t, 0.05), q(t, 0.5), q(t, 0.95)], pc: [q(d, 0.05), q(d, 0.5), q(d, 0.95)] } };
}

const MOTION_KINDS = ['no radial velocity measured', 'no proper motion measured', 'Gaia DR4', 'Hipparcos (van Leeuwen 2007) proper motion, XHIP radial velocity', 'Kervella et al. 2016: barycentre of alpha Cen A and B', 'radial velocity probably wrong: faster than the escape speed of the Galaxy', 'Gaia DR4 proper motion, XHIP radial velocity'];
const MOVED_KINDS = [2, 3, 4, 6]; // COS-06e: kinds 1 and 5 are not moved; COS-06h: 6, Gaia DR4 with the radial velocity of XHIP
const SKY_KINDS = [0]; // COS-06h: no radial velocity measured: moved across the sky only, the distance kept as today
export const SKY_ONLY_TEXT = 'No radial velocity measured: moved across the sky only, distance kept as today.';
const MOTION_FIELDS = {
  vx: { type: 'Float32', unit: 'km/s', note: 'heliocentric velocity, galactic x (to the galactic centre); 0 for a star that does not move here; for a star of the kinds in kind.sky, the tangential velocity alone (radial velocity taken as 0). Float32: over 1.3 million years a step of 0.05 km/s would already move Gliese 710 by 0.03 pc' },
  vy: { type: 'Float32', unit: 'km/s', note: 'galactic y (along the rotation)' },
  vz: { type: 'Float32', unit: 'km/s', note: 'galactic z (to the north galactic pole)' },
  speedError: { type: 'Uint8', unit: 'km/s', min: 0.001, logStep: Math.log(1000 / 0.001) / 254, missing: 255, note: 'standard error of the speed = min x exp(value x logStep); 255: not known (and for every star moved across the sky only)' },
  kind: { type: 'Uint8', values: MOTION_KINDS, moved: MOVED_KINDS, sky: SKY_KINDS, note: 'where the motion comes from; kinds in moved: on a straight line in space; kinds in sky (COS-06h): across the sky only, by the tangential velocity, the distance kept as today (place = today distance x direction of place + velocity x t); 1 and 5: not moved (5: COS-06e, its catalogue speed is in counts.escape)' },
};
/**
 * COS-06h: the Gaia DR4 stars of the set linked to a HIP number with an XHIP radial velocity, by identifier only and by the path of
 * the figures (figureMatcher): hipparcos2_best_neighbour (HIP -> DR3), else Kervella et al. 2022 table A1 (HIP -> EDR3 = DR3), then
 * gaiadr4.dr3_neighbourhood (counterparts). Only one HIP for one star: a HIP that reaches two stars of the set, or a star that two HIP
 * numbers reach, is left out (one radial velocity is never given to two stars). -> { links: Map(i -> { hip, via }), leftOut }
 */
export function xhipLinks(stars, src, wanted) {
  const byId = new Map(stars.filter((s) => s.id).map((s) => [s.id, s.i]));
  const ofRows = (rows) => [...new Set(rows.map((r) => byId.get(r.source_id)).filter((i) => i !== undefined))];
  const hits = new Map();
  const bestRows = src.csv('dr4-hip-all.csv'); const best = new Set(bestRows.map((r) => r.hip));
  for (const [hip, rows] of counterparts(bestRows, 'hip').groups) if (wanted.has(hip)) { const h = ofRows(rows); if (h.length) hits.set(hip, { stars: h, via: 'hipparcos2BestNeighbour' }); }
  const kd = counterparts(src.csv('dr4-kervella-xhip.csv'), 'dr3_source_id').groups;
  for (const r of readVizier(src.text('kervella2022-hip-edr3.tsv'))) if (wanted.has(r.HIP) && !best.has(r.HIP) && r.GaiaEDR3 && kd.has(r.GaiaEDR3)) { const h = ofRows(kd.get(r.GaiaEDR3)); if (h.length) hits.set(r.HIP, { stars: h, via: 'kervella2022' }); }
  const leftOut = { hipWithSeveralStars: [], starWithSeveralHip: [] }; const toStar = new Map();
  for (const [hip, h] of hits) {
    if (h.stars.length > 1) { leftOut.hipWithSeveralStars.push({ hip: Number(hip), stars: h.stars }); continue; }
    const list = toStar.get(h.stars[0]) ?? []; list.push({ hip, via: h.via }); toStar.set(h.stars[0], list);
  }
  const links = new Map();
  for (const [i, list] of toStar) { if (list.length > 1) leftOut.starWithSeveralHip.push({ i, hips: list.map((x) => Number(x.hip)) }); else links.set(i, list[0]); }
  return { links, leftOut };
}
const GALAXY_TEXT = "Straight-line motion: the galaxy's pull is ignored; uncertainty grows with time.";
const G_BANDS = [[-Infinity, 6], [6, 9], [9, 12], [12, 15], [15, 18], [18, Infinity]];
const MOTION_CONTROL = ['Proxima Centauri', 'Rigil Kentaurus', "Barnard's Star", 'Sirius', 'Gliese 710'];
// COS-06d: a published value beside ours, read from the abstract of the article (not adjusted to, only shown): their model
// integrates the orbits through the Galactic potential, ours is a straight line.
const GL710_PUBLISHED = Object.freeze({ author: 'Bailer-Jones', year: 2022, data: 'Gaia DR3', model: "orbits integrated through the Galactic potential (the galaxy's pull included)", pc: 0.0636, pcInterval90: [0.0595, 0.0678], years: 1.3e6,
  quote: 'The K7 dwarf Gl 710 remains the closest known encounter, with an estimated (median) encounter distance of 0.0636 pc (90% confidence interval 0.0595-0.0678 pc) to take place in 1.3 Myr.',
  citation: 'Bailer-Jones, C. A. L. 2022, ApJ Letters (accepted 2022; arXiv:2207.06258v2, abstract)', doi: '10.3847/2041-8213/ac816a', url: 'https://arxiv.org/abs/2207.06258', date: '2026-12-23' });
// COS-06f (replaces the 550 km/s of COS-06d): a star moved whose speed relative to the centre of the Galaxy is above this, and
// below the escape speed, is flagged as very fast (INTERPRETIVE): possible for a halo star, while the radial velocities of faint
// stars can be wrong. Neither hidden nor corrected. The limit, as a selection of high-velocity (halo) stars in the literature:
const HALO = Object.freeze({ aboveKmS: 400, short: 'Quispe-Huaynasi et al. 2023',
  quote: 'In this work, we select stars with galactocentric velocity V_GC greater than 400 km/s. We take this limit to avoid the high velocity tail of the velocity distribution of disc stars. (Sect. 3) ... All the stars are gravitationally bound to the Galaxy and exhibit halo kinematics. (abstract)',
  citation: 'Quispe-Huaynasi, F., Roig, F., Placco, V. M. et al., Characterisation of high velocity stars in the S-PLUS internal fourth data release, MNRAS (accepted 2023 November 20; arXiv:2311.11940v1, Sect. 3 and abstract)', doi: '10.1093/mnras/stad3610', url: 'https://arxiv.org/abs/2311.11940', date: '2026-12-23',
  rule: 'INTERPRETIVE: a star moved with a Galactocentric speed above 400 km/s and at most the escape speed; flagged, neither hidden nor corrected' });
// COS-06e: no stricter radial-velocity cut is recommended by Gaia DR4 (2612.05093, Sect. 10 and Appendix E: the recommended
// sample is the valid one of gaia_source, which is what is read here). A star whose speed relative to the centre of the Galaxy
// is above the upper bound of the published local escape speed is not moved: its radial velocity is probably wrong
// (INTERPRETIVE). The heliocentric velocity goes to the Galactocentric rest frame with the solar motion of the same article.
const ESCAPE = Object.freeze({ kmS: 533 + 54, median: 533, plus: 54, minus: 41, confidence: '90%', author: 'Piffl et al.', year: 2014, short: 'Piffl et al. 2014',
  quote: 'Our best estimate of the local Galactic escape speed ... is 533 (+54, -41) km/s (90% confidence) with an additional 5% systematic uncertainty (arXiv abstract; 4% in the body of v3, Sect. 3.1.2 and 6.1)',
  citation: 'Piffl, T. et al. 2014, The RAVE survey: the Galactic escape speed and the mass of the Milky Way, A&A (arXiv:1309.4293v3, abstract; Sect. 4.2 for the solar motion)', doi: '10.1051/0004-6361/201322531', url: 'https://arxiv.org/abs/1309.4293', date: '2026-12-23',
  frame: 'Galactocentric rest frame: v = heliocentric velocity + (U, VLSR + V, W) of the Sun',
  sun: { uKmS: 11.1, vKmS: 12.24, wKmS: 7.25, vLsrKmS: 220, citation: 'as adopted by Piffl et al. 2014, Sect. 4.2: VLSR = 220 km/s; peculiar motion of the Sun from Schoenrich et al. (2010)' },
  rule: 'INTERPRETIVE: a Galactocentric speed above the upper bound of the 90% interval of the local escape speed; the radial velocity is probably wrong, the star is not moved and its catalogue speed is kept here' });
const SUN_GC = [ESCAPE.sun.uKmS, ESCAPE.sun.vLsrKmS + ESCAPE.sun.vKmS, ESCAPE.sun.wKmS]; // galactic x, y, z as vx, vy, vz
const galactocentric = (v) => Math.hypot(v[0] + SUN_GC[0], v[1] + SUN_GC[1], v[2] + SUN_GC[2]);

/** The motion of every star of the set, its file, and the closest approaches. stars: as built; names: star -> entry of collectNames. */
export function buildMotion(stars, names, src, starsSha) {
  const rows = new Map(); const take = (name) => { for (const r of src.csv(name)) if (!rows.has(r.source_id)) rows.set(r.source_id, r); };
  ['dr4-motion.csv', 'dr4-motion-nss.csv', 'dr4-motion-nearest.csv'].forEach(take); // the nss rows before nearest: a parallax missing from gaia_source is in its nss table
  const byHip = (name) => new Map(readVizier(src.text(name)).map((r) => [r.HIP, r]));
  const hipPm = byHip('hip-motion.tsv'); const xhip = new Map(readXhip(src.text('xhip-rv.tsv')).map((r) => [r.HIP, r]));
  const xhipAll = new Map(readXhip(src.text('xhip-all.tsv')).map((r) => [r.HIP, r])); // COS-06h
  const { links: xhipLink, leftOut: xhipLeftOut } = xhipLinks(stars, src, new Set(xhipAll.keys()));
  const kervella ={ pmra: -3619.9, pmdec: 693.8, pmraError: 3.9, pmdecError: 3.9, rv: -22.393, rvError: 0.0043, citation: 'Kervella, P., Mignard, F., Merand, A. & Thevenin, F. 2016, A&A 594, A107, section 3.2 and Table 1: barycentric proper motion and radial velocity of alpha Cen A and B', doi: '10.1051/0004-6361/201629201', url: 'https://arxiv.org/pdf/1610.06079', sha256: '8c5a316d61004ee92d63f30d58ffbe26fd7f4cf44284a789bda45e00ef232ee2' };
  const measured = stars.map((s) => {
    let m = null; let kind;
    if (s.id) {
      const r = rows.get(s.id); if (!r) throw new Error(`motion: Gaia DR4 ${s.id} is in none of the motion files`);
      if (num(r.pmra) !== s.pmra || num(r.pmdec) !== s.pmdec) throw new Error(`motion: the proper motion of ${s.id} differs from the selection`);
      m = num(r.pmra) === null ? null : { pmra: num(r.pmra), pmdec: num(r.pmdec), pmraError: num(r.pmra_error), pmdecError: num(r.pmdec_error), rv: num(r.radial_velocity), rvError: num(r.radial_velocity_error) }; kind = 2;
      if (m && m.rv === null && xhipLink.has(s.i)) { // COS-06h: Gaia gives no radial velocity, XHIP does (Gaia's own is never replaced)
        const l = xhipLink.get(s.i); const v = xhipAll.get(l.hip);
        m = { ...m, rv: num(v.RV), rvError: num(v.e_RV), rvQuality: v.q_RV || null, rvRef: v.r_RV || null, hip: l.hip, via: l.via }; kind = 6;
      }
    } else if (s.source === 3) { m = { ...kervella }; kind = 4; } else if (s.hip) {
      const p = hipPm.get(s.hip); const v = xhip.get(s.hip); if (!p) throw new Error(`motion: HIP ${s.hip} is not in hip-motion.tsv`);
      m = { pmra: num(p.pmRA), pmdec: num(p.pmDE), pmraError: num(p.e_pmRA), pmdecError: num(p.e_pmDE), rv: v ? num(v.RV) : null, rvError: v ? num(v.e_RV) : null, rvQuality: v?.q_RV || null, rvRef: v?.r_RV || null }; kind = 3;
    }
    if (!m || m.pmra === null || m.pmdec === null) return { kind: 1, m };
    if (m.rv === null) { // COS-06h: across the sky only, by the proper motion; the radial velocity taken as 0
      const sky = spaceVelocity({ ra: s.ra, dec: s.dec, parallax: s.parallax, ...m, rv: 0 });
      return { kind: 0, m, sky, skyGc: galactocentric(sky) };
    }
    const velocity = spaceVelocity({ ra: s.ra, dec: s.dec, parallax: s.parallax, ...m });
    const sigma = m.rvError === null || m.pmraError === null || s.error === null || s.error === undefined ? null : speedError({ parallax: s.parallax, error: s.error, ...m });
    if (galactocentric(velocity) > ESCAPE.kmS) return { kind: 5, m, catalogue: velocity, sigma, from: kind }; // COS-06e: not moved
    return { kind, m, velocity, sigma };
  });
  // The file: columns in byte planes, as the stars.
  const n = stars.length; const f = MOTION_FIELDS; const parts = []; const offsets = {}; let offset = 0;
  const drawn = (x) => x.velocity ?? x.sky ?? [0, 0, 0]; // COS-06h: x.sky, the tangential velocity of a star moved across the sky only
  const value = {
    vx: (x) => drawn(x)[0], vy: (x) => drawn(x)[1], vz: (x) => drawn(x)[2],
    speedError: (x) => { if (x.sigma === null || x.sigma === undefined) return 255; return Math.min(254, Math.max(0, Math.round(Math.log(Math.max(x.sigma, f.speedError.min) / f.speedError.min) / f.speedError.logStep))); },
    kind: (x) => x.kind,
  };
  for (const [key, field] of Object.entries(f)) {
    const column = Buffer.from(ARRAYS[field.type].from(measured, value[key]).buffer); const size = column.length / n; const planes = Buffer.alloc(column.length);
    for (let b = 0; b < size; b += 1) for (let i = 0; i < n; i += 1) planes[b * n + i] = column[i * size + b];
    offsets[key] = offset; offset += planes.length; parts.push(planes);
  }
  const bytes = Buffer.concat(parts);
  // The closest approaches, from the measured values (never the quantised ones).
  const named = (name) => { const s = [...names].find(([, e]) => e.name === name || e.aliases.includes(name))?.[0]; if (!s) throw new Error(`motion: ${name} is not in the set`); return s; };
  const gl710Hip = readVizier(src.text('hip-gl710.tsv')).find((r) => r.HD === gl710Hd(src.text('cns3-gl710.tsv')))?.HIP;
  const gl710Rows = counterparts(src.csv('dr4-encounter-hip.csv'), 'hip').groups.get(gl710Hip) || [];
  const byId = new Map(stars.filter((s) => s.id).map((s) => [s.id, s]));
  const gl710 = gl710Rows.map((r) => byId.get(r.source_id)).find(Boolean); if (!gl710) throw new Error('motion: Gliese 710 has no star in the set');
  const encounterStars = [
    { key: 'alphaCentauri', label: 'Alpha Centauri', star: named('Rigil Kentaurus'), note: 'Rigil Kentaurus (alpha Cen A); Toliman (B) has the same barycentric motion and a place 1 arcsec away' },
    { key: 'gliese710', label: 'Gliese 710', star: gl710, published: GL710_PUBLISHED, identification: `Gl 710 -> HD ${gl710Hd(src.text('cns3-gl710.tsv'))} (CNS3, VizieR V/70A) -> HIP ${gl710Hip} (Hipparcos, VizieR I/239) -> Gaia DR3 -> DR4 ${gl710.id} (gaiadr3.hipparcos2_best_neighbour, gaiadr4.dr3_neighbourhood)` },
  ];
  const input = (s) => { const x = measured[s.i].m; return { ra: s.ra, dec: s.dec, parallax: s.parallax, error: s.error, ...x }; };
  const encounters = encounterStars.map(({ key, label, star, ...rest }, k) => ({ key, label, i: star.i, ...rest, ...encounterOf(input(star), 710 + k) }));
  const controlStar = (name) => (name === 'Gliese 710' ? gl710 : named(name));
  const control = MOTION_CONTROL.map((name) => { const s = controlStar(name); const x = measured[s.i]; return { name, i: s.i, kind: MOTION_KINDS[x.kind], raDeg: s.ra, decDeg: s.dec, parallaxMas: s.parallax, parallaxErrorMas: s.error ?? null, pmraMasYr: x.m?.pmra ?? null, pmdecMasYr: x.m?.pmdec ?? null, rvKmS: x.m?.rv ?? null, rvErrorKmS: x.m?.rvError ?? null }; });
  const band = (s) => (s.gMag === null ? 'no G' : (() => { const [a, b] = G_BANDS.find(([lo, hi]) => s.gMag >= lo && s.gMag < hi); return a === -Infinity ? `G < ${b}` : b === Infinity ? `G >= ${a}` : `${a} <= G < ${b}`; })());
  const byBand = {}; stars.forEach((s, i) => { const b = (byBand[band(s)] ??= { withRadialVelocity: 0, without: 0, ofWhichAboveEscapeSpeed: 0, ofWhichXhip: 0, skyOnly: 0 }); if (measured[i].velocity) b.withRadialVelocity += 1; else b.without += 1; if (measured[i].kind === 5) b.ofWhichAboveEscapeSpeed += 1; if (measured[i].kind === 6) b.ofWhichXhip += 1; if (measured[i].sky) b.skyOnly += 1; }); // COS-06h: ofWhichXhip among withRadialVelocity, skyOnly among without
  const escape = measured.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === 5)
    .map(({ x, i }) => ({ i, gaiaDr4: stars[i].id ?? null, hip: stars[i].hip ?? null, name: names.get(stars[i])?.name ?? null, from: MOTION_KINDS[x.from], speedKmS: Number(Math.hypot(...x.catalogue).toFixed(1)), galactocentricKmS: Number(galactocentric(x.catalogue).toFixed(1)), rvKmS: Number(x.m.rv.toFixed(1)), gMag: stars[i].gMag === null ? null : Number(stars[i].gMag.toFixed(2)) }))
    .sort((a, b) => b.galactocentricKmS - a.galactocentricKmS);
  const speeds = measured.filter((x) => x.velocity).map((x) => Math.hypot(...x.velocity)).sort((a, b) => a - b); // the stars moved
  const catalogueSpeeds = measured.filter((x) => x.velocity || x.catalogue).map((x) => Math.hypot(...(x.velocity ?? x.catalogue))).sort((a, b) => a - b);
  const fast = measured.map((x, i) => ({ x, i })).filter(({ x }) => x.velocity && galactocentric(x.velocity) > HALO.aboveKmS)
    .map(({ x, i }) => ({ i, gaiaDr4: stars[i].id ?? null, hip: stars[i].hip ?? null, name: names.get(stars[i])?.name ?? null, speedKmS: Number(Math.hypot(...x.velocity).toFixed(1)), galactocentricKmS: Number(galactocentric(x.velocity).toFixed(1)), rvKmS: Number(x.m.rv.toFixed(1)), rvErrorKmS: x.m.rvError === null ? null : Number(x.m.rvError.toFixed(1)), gMag: stars[i].gMag === null ? null : Number(stars[i].gMag.toFixed(2)) }))
    .sort((a, b) => b.galactocentricKmS - a.galactocentricKmS);
  // COS-06h: the radial velocities given by XHIP to Gaia DR4 stars (kind 6; kind 5 when the escape-speed cut stops them), per star.
  const refs = new Map(readVizier(src.text('xhip-refs.tsv')).map((r) => [r.KeyCode, r.BibCode]));
  const filled = measured.map((x, i) => ({ x, i })).filter(({ x }) => x.m?.via);
  const keys = [...new Set(filled.flatMap(({ x }) => (x.m.rvRef ?? '').split(',').map((k) => k.trim()).filter(Boolean)))].sort();
  const bandCount = (list) => Object.fromEntries(Object.keys(byBand).map((k) => [k, list.filter(({ i }) => band(stars[i]) === k).length]));
  const moved6 = filled.filter(({ x }) => x.kind === 6); const cut6 = filled.filter(({ x }) => x.kind === 5);
  const xhipCounts = { ...XHIP, count: moved6.length, aboveEscapeSpeed: cut6.length, byGBand: bandCount(moved6), byGBandAboveEscapeSpeed: bandCount(cut6),
    byQuality: Object.fromEntries(['A', 'B', 'C', 'D'].map((q) => [q, moved6.filter(({ x }) => x.m.rvQuality === q).length])), withoutError: moved6.filter(({ x }) => x.m.rvError === null).length,
    via: { hipparcos2BestNeighbour: filled.filter(({ x }) => x.m.via === 'hipparcos2BestNeighbour').length, kervella2022: filled.filter(({ x }) => x.m.via === 'kervella2022').length },
    leftOut: { hipWithSeveralStars: xhipLeftOut.hipWithSeveralStars.filter(({ stars: s }) => s.some((i) => measured[i].kind === 0 || measured[i].m?.via)), starWithSeveralHip: xhipLeftOut.starWithSeveralHip.filter(({ i }) => measured[i].kind === 0) },
    references: Object.fromEntries(keys.map((k) => [k, refs.get(k) ?? null])),
    columns: ['i', 'hip', 'rvKmS', 'rvErrorKmS', 'quality', 'reference'], stars: filled.map(({ x, i }) => [i, Number(x.m.hip), x.m.rv, x.m.rvError, x.m.rvQuality, x.m.rvRef]) };
  const skyList = measured.map((x, i) => ({ x, i })).filter(({ x }) => x.sky);
  const skyCounts = { text: SKY_ONLY_TEXT, provenance: SKY_ONLY_PROVENANCE, kinds: SKY_KINDS.map((k) => MOTION_KINDS[k]), count: skyList.length, byGBand: bandCount(skyList),
    tangentialKmS: (() => { const v = skyList.map(({ x }) => Math.hypot(...x.sky)).sort((a, b) => a - b); return { p50: Number(v[v.length >> 1].toFixed(2)), p99: Number(v[Math.floor(0.99 * (v.length - 1))].toFixed(1)), max: Number(v.at(-1).toFixed(1)) }; })(),
    aboveEscapeSpeedWithRadialVelocity0: skyList.filter(({ x }) => x.skyGc > ESCAPE.kmS).length };
  const json = {
    format: 'luminomorphism.cosmos-motion/1',
    note: 'Living Cosmos (COS-06b): the motion of every star of stars-100pc.bin, in the same order; built by tools/build-cosmos.mjs. A star is moved in space when its proper motion and its radial velocity are both measured (Gaia DR4; COS-06h: else XHIP); with a proper motion and no radial velocity it is moved across the sky only, its distance kept as today (COS-06h).',
    provenance: { velocities: 'COMPUTED from OBSERVED parallaxes, proper motions and radial velocities', positionsInTime: 'PREDICTED: straight-line motion from the OBSERVED place', skyOnly: SKY_ONLY_PROVENANCE, encounters: 'PREDICTED from the same data' },
    model: { rule: 'position(t) = place + velocity x t, heliocentric galactic axes, t from the epoch of the catalogue (J2017.5 for Gaia DR4, J2000 for the stars of the GCNS missing list; the 17.5 years between them are not applied)', range: { years: [-2e6, 2e6] }, warnBeyondYears: 1e5, warning: GALAXY_TEXT,
      limits: ['no galactic potential, no encounters between the stars, no orbits of binaries: each star moves as its catalogue values say', 'the velocity of the Sun is not added: the frame moves with the Sun', 'COS-06h: a star with a proper motion and no measured radial velocity is moved across the sky only: its radial velocity is taken as 0 and its distance kept as today (place = today distance x direction of place + tangential velocity x t); a star without a proper motion, or faster than the escape speed, is not moved: it stays at its place of today', 'errors of the proper motions, parallaxes and radial velocities taken as independent (the correlations are not in these sources)'],
      units: { kmPerSecondInPcPerMyr: KM_S_PC_MYR, kmPerSecondPerAuPerYear: KM_S_AU_YR, citation: 'IAU 2012 Resolution B2 (au), parsec = 648000/pi au, Julian year' } },
    file: 'cosmos-motion.bin', byteOrder: 'little-endian; every column split into byte planes, as stars-100pc.bin', count: n, bytes: bytes.length, sha256: sha256(bytes), offsets, fields: f, stars: { file: 'stars-100pc.bin', sha256: starsSha },
    counts: { byKind: Object.fromEntries(MOTION_KINDS.map((k, i) => [k, measured.filter((x) => x.kind === i).length])), moving: speeds.length, notMoving: n - speeds.length, byGBand: byBand,
      speedKmSCatalogue: { stars: catalogueSpeeds.length, p50: Number(catalogueSpeeds[catalogueSpeeds.length >> 1].toFixed(2)), max: Number(catalogueSpeeds.at(-1).toFixed(1)), note: 'every measured velocity, before the escape-speed cut' },
      escape: { ...ESCAPE, count: escape.length, byGBand: Object.fromEntries(Object.entries(byBand).map(([k, b]) => [k, b.ofWhichAboveEscapeSpeed])), stars: escape },
      speedKmS: { p50: Number(speeds[speeds.length >> 1].toFixed(2)), p99: Number(speeds[Math.floor(0.99 * (speeds.length - 1))].toFixed(1)), max: Number(speeds.at(-1).toFixed(1)) },
      halo: { ...HALO, belowKmS: ESCAPE.kmS, count: fast.length, byGBand: Object.fromEntries(G_BANDS.map(([lo, hi]) => [lo === -Infinity ? `G < ${hi}` : hi === Infinity ? `G >= ${lo}` : `${lo} <= G < ${hi}`, fast.filter((x) => x.gMag !== null && x.gMag >= lo && x.gMag < hi).length])), stars: fast },
      xhipQuality: Object.fromEntries(['A', 'B', 'C', 'D'].map((q) => [q, measured.filter((x) => x.kind === 3 && x.velocity && x.m.rvQuality === q).length])), xhip: xhipCounts, skyOnly: skyCounts },
    encounters, control,
    sources: [...Object.entries(MOTION_RECORDED).map(([name, r]) => { const query = [...MOTION_QUERIES, ...XHIP_QUERIES].find((x) => x.name === name)?.queries ?? (name === 'dr4-kervella-xhip.csv' ? ['SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (<the Gaia EDR3 numbers that Kervella et al. 2022 gives to the HIP stars with an XHIP radial velocity that hipparcos2_best_neighbour does not link>)'] : null) ?? (name === 'dr4-encounter-hip.csv' ? [`SELECT h.original_ext_source_id AS hip, h.source_id AS dr3_source_id, n.source_id, n.probable_match FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id WHERE h.original_ext_source_id IN (${readVizier(src.text('hip-gl710.tsv'))[0].HIP})`] : null); return { name, url: r.url, date: r.date, sha256: r.sha256, bytes: r.bytes, ...(r.rows ? { rows: r.rows } : {}), ...(query ? { query: queryText(query[0]) } : {}) }; }), { name: 'Kervella et al. 2016', ...kervella }],
    credits: { gaia: CREDITS.gaia, hipparcosNewReduction: CREDITS.hipparcosNewReduction, xhip: { citation: 'Anderson, E. & Francis, C. 2012, XHIP: An extended Hipparcos compilation, Astronomy Letters 38, 331 (VizieR V/137D)', credit: 'E. Anderson, C. Francis; VizieR, CDS Strasbourg' }, cns3: { citation: 'Gliese, W. & Jahreiss, H. 1991, Preliminary Version of the Third Catalogue of Nearby Stars (VizieR V/70A)', use: 'only the HD number of Gliese 710' }, hipparcos: { ...CREDITS.hipparcos, use: 'only the HIP number of Gliese 710, from its HD number' }, kervella2022: { ...KERVELLA_2022, use: 'COS-06h: HIP -> Gaia EDR3 for the XHIP radial velocities, where hipparcos2_best_neighbour gives none' } },
  };
  return { bytes, json };
}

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
export function build({ sourceDir = SOURCE_DIR, outDir = OUT_DIR, force = false, idsOnly = false, motion = false, figures = false, recorded = RECORDED, motionRecorded = MOTION_RECORDED, figuresRecorded = FIGURES_RECORDED } = {}) {
  const existing = (motion ? MOTION_FILES : figures ? ['cosmos-names.json', FIGURES_FILE] : [...(idsOnly ? [] : OUTPUT_FILES), ...ID_FILES]).filter((f) => fs.existsSync(path.join(outDir, f)));
  if (existing.length && !force) throw new Error(`refused: ${existing.join(', ')} already in ${outDir} (use --force to replace); nothing written`);
  const src = openSources(sourceDir, { ...recorded, ...(motion ? motionRecorded : {}), ...figuresRecorded }); // COS-06g: the names of CNS3 are in every build
  const table = readDwarfTable(src.text('mamajek-dwarfs.txt'));
  const link = counterparts(src.csv('dr4-gcns-match.csv'), 'dr3_source_id');
  const gcnsPc = new Map(src.csv('gcns-main.csv').map((r) => [r.source_id, Number(r.dist_50) * 1000])); const gcnsDistance = new Map();
  for (const [id, rows] of link.groups) for (const r of rows) if (gcnsPc.has(id)) gcnsDistance.set(r.source_id, gcnsPc.get(id));
  const selected = selectGaia(src, gcnsDistance); const { dropped, added, rejected } = selected;
  const { kept: listed, leftOut } = brightMissing(src.csv('gcns-missing.csv'), selected.stars);
  const hipparcos = addHipparcos(listed, { index: readVizier(src.text('bayer-flamsteed-hip.tsv')), newReduction: readVizier(src.text('hip-new-reduction.tsv')), main: readVizier(src.text('hip-main.tsv')) });
  // COS-DUP-01: one record per star, by SAME_STAR.
  const { gaiaStars, aux, pairs } = oneRecordPerStar(selected.stars, hipparcos.kept, src);
  const gaiaById = new Map(gaiaStars.map((s) => [s.id, s])); const tableBV = readDwarfTable(src.text('mamajek-dwarfs.txt'), 'B-V', 'Mv');
  const hot = new Map(src.csv('dr4-hot-teff.csv').filter((r) => r.flags_esphs !== '0' && num(r.teff_gspphot) !== null).map((r) => [r.source_id, Number(r.teff_gspphot)]));
  const key = (s) => s.id ?? s.mainId;
  const stars = [...gaiaStars, ...aux].sort((a, b) => a.dist - b.dist || (key(a) < key(b) ? -1 : 1));
  stars.forEach((s, i) => { s.i = i; s.oct = unitToOct(icrsToGalactic(s.ra, s.dec)); s.nameIndex = 0; if (s.hip) assignColourBV(s, tableBV); else assignTemperature(s, table, hot); });

  const { names, add, iau } = collectNames(src, gaiaById, aux);
  // COS-DUP-01: the name of the list stays with the star when its Gaia record is the one kept (an alias: θ¹ Eri of Acamar).
  for (const p of pairs.filter((x) => x.keep === 'gaia')) add(p.gaiaStar, p.hipStar.mainId, 'GCNS missing list (SIMBAD name)');
  const planets = matchPlanets(src, gaiaById, dropped, rejected, aux);
  for (const h of planets.matched) { add(h.star, h.host, 'NASA Exoplanet Archive (host name)'); (h.star.planets ||= []).push(...h.planets); h.star.hostMatch ??= h.match; }
  const entries = [...names].sort((a, b) => a[0].i - b[0].i).map(([star, n], k) => {
    star.nameIndex = k + 1;
    return { i: star.i, name: n.name, ...(n.aliases.length ? { aliases: n.aliases } : {}), nameSource: n.nameSource, ...(star.id ? { gaiaDr4: star.id } : star.hip ? { hip: star.hip, vMag: star.vMag, bV: star.bV, vI: star.vI, ...(star.combined ? { combinedLight: true } : {}) } : { parallaxBibcode: star.bibcode }), ...(star.planets ? { hostMatch: star.hostMatch, planets: star.planets } : {}), ...(star.distanceDisputed ? { distanceDisputed: star.distanceDisputed } : {}) };
  });

  const figureMatch = figureMatcher(stars, src); // COS-06g
  const supplement = cnsSupplement(stars, src, figureMatch, new Set(entries.map((e) => e.i)));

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
    auxiliary: { source: 'gcns.missing_10mas', rule: 'entries with a Bayer or Flamsteed name (the list has no magnitudes), brown dwarfs left out. A star is left out when DR4 has it: same place at epoch 2000 within 10 arcsec, G < 7.5 and parallax within 20 %. The place is used only to leave out, never to identify. COS-DUP-01: a star kept here can still be one star with a Gaia star whose parallax differs more (see sameStar): one record is kept.', listed: src.csv('gcns-missing.csv').length, used: listed.length, leftOut, limit: 'the list has no magnitude, colour or parallax error: they come from Hipparcos (next section); a star without an entry of its own there keeps these fields empty' },
    hipparcos: { tables: { parallax: 'VizieR I/311/hip2 (HIP, Sn, Plx, e_Plx, F2)', photometry: 'VizieR I/239/hip_main (HIP, AstroRef, Vmag, B-V, V-I, CombMag, Plx, e_Plx)', names: 'VizieR IV/27A/catalog (HIP, Bayer, Fl, Cst)' },
      match: 'by name: the Bayer or Flamsteed name of the list -> HIP in the index of Kostjuk; a component letter must be the AstroRef of the entry; never by position', parallaxEqualToTheList: hipparcos.confirmed,
      stars: listed.length, complete: aux.filter((s) => s.hip && s.gMag !== null && s.bV !== null).length, excluded: hipparcos.excluded, incomplete: hipparcos.incomplete,
      failedSolutions: { rule: `F2 = ${FAILED_F2} (the limit of the column) means that the new reduction has no valid solution; a parallax published for the star is used instead, and the source says so; V, B-V and V-I stay those of Hipparcos`, stars: hipparcos.failedSolutions },
      gMag: G_FROM_V, combinedLight: { note: 'CombMag = *: V, B-V and V-I are of the components together', stars: aux.filter((s) => s.combined).map((s) => s.mainId) }, positions: 'those of the list (J2000)' },
    sameStar: { rule: SAME_STAR.rule, thresholds: { arcsec: SAME_STAR.arcsec, maxDeltaG: SAME_STAR.maxDeltaG, maxRuwe: SAME_STAR.maxRuwe, disputedSigma: SAME_STAR.disputedSigma }, multiplicitySource: 'VizieR I/239/hip_main (HIP, MultFlag, CCDM, Ncomp)',
      pairs: pairs.map(({ hipStar, gaiaStar, ...p }) => ({ ...p, i: (p.keep === 'gaia' ? gaiaStar : hipStar).i })), distanceDisputed: stars.filter((s) => s.distanceDisputed).map((s) => ({ i: s.i, name: s.mainId ?? null, gaiaDr4: s.id ?? null, ...s.distanceDisputed })) },
    control, gcns: comparison.summary,
    planets: { source: 'NASA Exoplanet Archive, pscomppars, sy_dist <= 100 pc', hosts: planets.hosts, planets: planets.planets, matchedHosts: planets.matched.length, matchedPlanets: planets.matched.reduce((n, h) => n + h.planets.length, 0), identifierRule: DR3_RULE, matchedVia: planets.via, hostMatch: { 'gaia-id': 'a Gaia identifier of the archive', 'gaia-id-dpac': 'gaiadr4.nearest_stars_dynamics: the DR3 identifier or the Gliese name of the host gives the DR4 source', 'hip-name': 'the HIP number of the archive, for a star taken from Hipparcos' }, dr4IdDiffersFromNeighbourhood: planets.differ, unmatched: planets.unmatched },
    sources: Object.entries(recorded).map(([name, r]) => { const c = creditOf(name); const q = QUERIES.find((x) => x.name === name)?.queries; return { name, url: r.url, date: r.date, sha256: r.sha256, bytes: r.bytes, ...(r.rows ? { rows: r.rows } : {}), ...(q ? { query: queryText(q[0]) } : {}), citation: c.citation, credit: c.credit, ...(c.license ? { license: c.license } : {}) }; }),
    documentation: { gaia_source: `${DM}/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html`, dr3_neighbourhood: `${DM}/sec_dm_cross_match/ssec_dm_dr3_neighbourhood.html`, bright_source_astrometry: `${DM}/sec_dm_bright_stars/ssec_dm_bright_source_astrometry.html`, nearest_stars_dynamics: `${DM}/sec_dm_performance_verification/ssec_dm_nearest_stars_dynamics.html` },
    credits: CREDITS,
  };
  const outputs = { 'stars-100pc.bin': full.bytes, 'stars-25pc.bin': small.bytes,
    'cosmos-names.json': Buffer.from(`${JSON.stringify({ format: 'luminomorphism.cosmos-names/3', note: 'i = index of the star in the binaries; gaiaDr4 = Gaia DR4 source_id; planets as reported by the NASA Exoplanet Archive', entries,
      supplement: { note: 'COS-06g: the IAU names and the Gliese names (CNS3) of stars that had none; not indexed by nameIndex of the binaries (0 for these stars), found by i', nameSource: CNS_NAME,
        rule: ['the IAU names whose HIP number the first build could not link to Gaia (it used gaiadr3.hipparcos2_best_neighbour only): HIP -> the star of this data by the rule of the figures (identifier only, Kervella et al. 2022 included)', 'the CNS3 row -> its HD number -> HIP by the HD column of the Hipparcos catalogue (VizieR I/239) -> the star of this data by the same rule', 'an IAU name comes first; "Gl" is written "Gliese"; GJ, NN and Wo numbers as CNS3 has them', 'left out: an HD number with more than one HIP; two CNS3 rows, or two IAU names, that end at the same star'],
        credits: { cns3: CNS3, hipparcos: CREDITS.hipparcos.citation, kervella2022: KERVELLA_2022.citation, gaia: CREDITS.gaia.credit },
        leftOut: { hdWithSeveralHip: supplement.leftOut.hdWithSeveralHip, sameStar: supplement.leftOut.sameStar, iauSameStar: supplement.leftOut.iauSameStar }, count: supplement.entries.length, iau: supplement.entries.filter((e) => e.link).length, entries: supplement.entries } })}\n`),
    'cosmos-meta.json': Buffer.from(`${JSON.stringify(meta, null, 1)}\n`) };
  const ids = encodeIds(stars);
  outputs['cosmos-ids.bin'] = ids;
  outputs['cosmos-ids.json'] = Buffer.from(`${JSON.stringify({ format: 'luminomorphism.cosmos-ids/1', note: 'Gaia DR4 source_id of every star of stars-100pc.bin, in the same order; built by tools/build-cosmos.mjs', provenance: 'OBSERVED (identifiers of the catalogue)',
    file: 'cosmos-ids.bin', type: 'BigInt64', byteOrder: 'little-endian', count: stars.length, zero: 'the star is not from Gaia DR4', withoutId: stars.filter((s) => !s.id).length, bytes: ids.length, sha256: sha256(ids), stars: { file: 'stars-100pc.bin', sha256: sha256(full.bytes) }, credit: CREDITS.gaia.credit, citation: CREDITS.gaia.citation, license: CREDITS.gaia.license, licensePage: CREDITS.gaia.licensePage }, null, 1)}\n`);
  if (motion) { // COS-06b: the files of the stars must be there and equal to what is built; only the motion is written
    for (const name of [...OUTPUT_FILES, ...ID_FILES]) { const file = path.join(outDir, name); if (!fs.existsSync(file) || !fs.readFileSync(file).equals(outputs[name])) throw new Error(`refused: ${name} in ${outDir} is not what is built now, so the motions would not match it; nothing written`); }
    const { bytes, json } = buildMotion(stars, names, src, sha256(full.bytes));
    const files = { 'cosmos-motion.bin': bytes, 'cosmos-motion.json': Buffer.from(`${JSON.stringify(json, null, 1)}\n`) };
    for (const name of MOTION_FILES) fs.writeFileSync(path.join(outDir, name), files[name], { flag: force ? 'w' : 'wx' });
    return { meta: json, motion: true, sizes: Object.fromEntries(MOTION_FILES.map((n) => [n, { bytes: files[n].length, gzip: zlib.gzipSync(files[n], { level: 9 }).length }])) };
  }
  if (figures) { // COS-06g: the stars, the meta and the identifiers must be there and equal to what is built; the names (with their supplement) and the figures are written
    for (const name of [...OUTPUT_FILES.filter((n) => n !== 'cosmos-names.json'), ...ID_FILES]) { const file = path.join(outDir, name); if (!fs.existsSync(file) || !fs.readFileSync(file).equals(outputs[name])) throw new Error(`refused: ${name} in ${outDir} is not what is built now; nothing written`); }
    const json = buildFigures(stars, src, figureMatch, sha256(full.bytes));
    const files = { 'cosmos-names.json': outputs['cosmos-names.json'], [FIGURES_FILE]: Buffer.from(`${JSON.stringify(json)}\n`) };
    for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), buf, { flag: force ? 'w' : 'wx' });
    return { meta: json, figures: true, supplement: { count: supplement.entries.length, leftOut: { ...supplement.leftOut, hdWithSeveralHip: supplement.leftOut.hdWithSeveralHip.length } }, sizes: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, { bytes: b.length, gzip: zlib.gzipSync(b, { level: 9 }).length }])) };
  }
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
    else if (process.argv.includes('--fetch-figures')) { await fetchSources(FIGURES_QUERIES, figuresDependent); await fetchSources([], figuresDependent2); await fetchSources([], figuresDependent3); }
    else if (process.argv.includes('--fetch-xhip')) await fetchSources(XHIP_QUERIES, xhipDependent); // COS-06h
    else if (process.argv.includes('--fetch-motion')) { await fetchSources(MOTION_QUERIES, motionDependent); await fetchSources([], motionDependent2); }
    else if (process.argv.includes('--figures')) { const { meta, supplement, sizes } = build({ sourceDir: arg('--source'), outDir: arg('--out'), force: process.argv.includes('--force'), figures: true }); console.log(JSON.stringify({ counts: meta.counts, via: meta.match.via, ambiguous: meta.match.ambiguous, supplement, sizes }, null, 1)); }
    else if (process.argv.includes('--motion')) { const { meta, sizes } = build({ sourceDir: arg('--source'), outDir: arg('--out'), force: process.argv.includes('--force'), motion: true }); console.log(JSON.stringify({ counts: meta.counts, encounters: meta.encounters, sizes }, null, 1)); }
    else {
      const { meta, sizes } = build({ sourceDir: arg('--source'), outDir: arg('--out'), force: process.argv.includes('--force'), idsOnly: process.argv.includes('--ids-only') });
      console.log(JSON.stringify({ counts: meta.counts, added: meta.selection.added, notConfirmed: meta.selection.notConfirmed, duplicatesDropped: meta.selection.duplicatesDropped, gcns: meta.gcns, planets: { ...meta.planets, unmatched: meta.planets.unmatched.map((u) => `${u.host}: ${u.reason}`) }, sizes }, null, 1));
    }
  } catch (error) { console.error(error.message); process.exit(1); }
}
