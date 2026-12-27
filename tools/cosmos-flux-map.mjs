// COS-V2-11: the light of the whole sky as Gaia DR4 measured it, for the background of Living Cosmos v2 (NOT DEPLOYED; an explicitly
// invoked tool, as build-cosmos and cosmos-tiers-survey; the same archive). Every number of the faint map is an aggregate computed BY
// THE ARCHIVE; only the bright stars (G < BRIGHT_G, about 22,000) and the counterparts of the stars not from Gaia come as rows.
//
// What it asks (async jobs at the ESA Gaia Archive, TAP; raw answers kept in tmp/cos-v2-11/raw and reused on a new run):
//   faint   per HEALPix cell (level LEVEL, nested, the cell encoded in source_id: GAIA_HEALPIX_INDEX), over the sources with
//           G >= BRIGHT_G or without G: the count, the count with G, the sums of the G, BP and RP fluxes (e-/s), and the sums of
//           l, l^1.5 and l^2 with l = 10^(-0.26 (G - 5.2)), the light of a star of apparent magnitude G in the app
//           (cosmos-scene.js BRIGHTNESS). Cut into source_id ranges (an anonymous job is stopped after about a minute); a range
//           the archive stops is halved.
//   bright  every source with G < BRIGHT_G (one row each): source_id, ra, dec, G, BP, RP magnitudes and fluxes, parallax.
//   mid     the same for BRIGHT_G <= G < POINT_G, per source_id range: these too are points of the background, taken out of their cell.
//   cones   for each star of the app not from Gaia (index.json nonGaia, 87): the DR4 sources within CONE_ARCSEC of its J2000 place
//           with G < its G + CONE_DG (a counterpart without a usable parallax: its flux is in the map and must not be counted twice).
//   hip     the Hipparcos stars (van Leeuwen 2007, public.hipparcos_newreduction) with Hp < HIP_HP, matched against the DR4 bright
//           list here (a join in the archive was stopped after a minute even over 2,500 HIP numbers): the bright stars Gaia lacks.
//           Below Hp 6 a DR4 counterpart has G < 7.06 (G - Hp is between about -1.2 and +0.3), so it is in the bright list.
//
// Usage:
//   node tools/cosmos-flux-map.mjs              run what is not kept yet, then write tmp/cos-v2-11/flux-map.json (+ .bin)
//   node tools/cosmos-flux-map.mjs --verify     a few cells asked directly, and the count of all DR4 sources (tmp/cos-v2-11/verify.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const TAP = 'https://gea.esac.esa.int/tap-server/tap';
const OUT = path.join(ROOT, 'tmp', 'cos-v2-11');
const RAW = path.join(OUT, 'raw');
const LEVELS_INDEX = path.join(ROOT, 'tmp', 'cos-v2-06', 'index.json');
const PARALLEL = 3;
const ROW_LIMIT = 50000;

export const LEVEL = 8;
export const NSIDE = 2 ** LEVEL;
export const CELLS = 12 * NSIDE * NSIDE;
/** The app's light of a star of apparent G: l = 10^(-0.4 x 0.65 (G - 5.2)); below BRIGHT_G a star is drawn larger than its core
 * (lod-math.js UNRESOLVED_LIGHT, G 7.057) and its light is no longer the sum l, l^1.5, l^2: such stars are asked one by one. */
export const BRIGHT_G = 7.06;
/** Below this G a star of the background is a point (one row each); the cells keep the light of the fainter ones. A cell of 13.7' that
 * held the light of a G 8 star showed as a bright square (the first captures): such stars are points in the sky. DR4 has 474,739 of them. */
export const POINT_G = 10;
export const CONE_ARCSEC = 120;
export const CONE_DG = 2;
export const HIP_HP = 6;
const STEP = 200000000000000000n;
export const SKY = Array.from({ length: 35 }, (_, i) => [STEP * BigInt(i), STEP * BigInt(i + 1)]);

export const ADQL = Object.freeze({
  faint: (a, b) => `SELECT t.h, COUNT(*) AS n, COUNT(t.g) AS ng, SUM(t.fg) AS fg, SUM(t.fbp) AS fbp, SUM(t.frp) AS frp, SUM(t.l1) AS l1, SUM(t.l15) AS l15, SUM(t.l2) AS l2 FROM (SELECT GAIA_HEALPIX_INDEX(${LEVEL}, source_id) AS h, phot_g_mean_mag AS g, phot_g_mean_flux AS fg, phot_bp_mean_flux AS fbp, phot_rp_mean_flux AS frp, POWER(10, -0.26*(phot_g_mean_mag-5.2)) AS l1, POWER(10, -0.39*(phot_g_mean_mag-5.2)) AS l15, POWER(10, -0.52*(phot_g_mean_mag-5.2)) AS l2 FROM gaiadr4.gaia_source WHERE source_id >= ${a} AND source_id < ${b} AND (phot_g_mean_mag >= ${BRIGHT_G} OR phot_g_mean_mag IS NULL)) AS t GROUP BY t.h`,
  mid: (a, b) => `SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_mag, phot_bp_mean_flux, phot_rp_mean_mag, phot_rp_mean_flux FROM gaiadr4.gaia_source WHERE source_id >= ${a} AND source_id < ${b} AND phot_g_mean_mag >= ${BRIGHT_G} AND phot_g_mean_mag < ${POINT_G}`,
  bright: () => `SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_mag, phot_bp_mean_flux, phot_rp_mean_mag, phot_rp_mean_flux FROM gaiadr4.gaia_source WHERE phot_g_mean_mag < ${BRIGHT_G}`,
  cone: (ra, dec, gMax) => `SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_flux, phot_rp_mean_flux, DISTANCE(POINT('ICRS', ra, dec), POINT('ICRS', ${ra}, ${dec}))*3600 AS sep FROM gaiadr4.gaia_source WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${ra}, ${dec}, ${CONE_ARCSEC / 3600})) AND phot_g_mean_mag < ${gMax}`,
  cell: (h) => { const lo = BigInt(h) << BigInt(35 + 2 * (12 - LEVEL)); const hi = (BigInt(h) + 1n) << BigInt(35 + 2 * (12 - LEVEL)); return `SELECT COUNT(*) AS n, SUM(phot_g_mean_flux) AS fg, SUM(phot_bp_mean_flux) AS fbp, SUM(phot_rp_mean_flux) AS frp, SUM(POWER(10, -0.26*(phot_g_mean_mag-5.2))) AS l1 FROM gaiadr4.gaia_source WHERE source_id >= ${lo} AND source_id < ${hi} AND (phot_g_mean_mag >= ${BRIGHT_G} OR phot_g_mean_mag IS NULL)`; },
  count: () => 'SELECT COUNT(*) AS n FROM gaiadr4.gaia_source',
  hip: () => `SELECT hip, ra, dec, plx, pm_ra, pm_de, hp_mag, b_v, v_i FROM public.hipparcos_newreduction WHERE hp_mag < ${HIP_HP}`,
});

// ---- Archive (the pattern of cosmos-tiers-survey.mjs).
async function ok(url, init) { const r = await fetch(url, init); if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${(await r.text()).slice(0, 400)}`); return r; }
export async function runJob(query) {
  const t0 = Date.now();
  const created = await fetch(`${TAP}/async`, { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', PHASE: 'RUN', QUERY: query }), redirect: 'manual' });
  const job = created.headers.get('location');
  if (!job) throw new Error(`no job (HTTP ${created.status}) ${(await created.text()).slice(0, 400)}`);
  let phase;
  do { await new Promise((r) => setTimeout(r, 2000)); phase = (await (await ok(`${job}/phase`)).text()).trim(); } while (['PENDING', 'QUEUED', 'EXECUTING', 'RUN'].includes(phase));
  const seconds = (Date.now() - t0) / 1000;
  if (phase !== 'COMPLETED') {
    const detail = (await (await fetch(`${job}/error`)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const e = new Error(`${phase} after ${seconds.toFixed(0)} s: ${detail.slice(0, 300)}`); e.parse = /Cannot parse|not found|Unknown/i.test(detail); e.aborted = phase === 'ABORTED'; throw e;
  }
  return { text: await (await ok(`${job}/results/result`)).text(), seconds };
}
export function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/); const head = lines.shift().split(',');
  return lines.filter(Boolean).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v.replace(/^"|"$/g, '')])));
}
export const num = (v) => (v === '' || v === undefined || v === null || v === 'null' ? null : Number(v));

/** One kept query: the answer of `key` from RAW, or asked now (and kept). */
async function kept(key, query, log) {
  const file = path.join(RAW, `${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (process.argv.includes('--report')) throw new Error(`${key}: no kept answer (run without --report)`);
  let answer = null;
  for (let attempt = 1; !answer; attempt += 1) {
    try { answer = await runJob(query); } catch (err) { if (err.parse || err.aborted || attempt >= 4) throw err; log(`  ${key}: ${err.message.slice(0, 100)}: again (${attempt})`); await new Promise((r) => setTimeout(r, 5000 * attempt)); }
  }
  const { text, seconds } = answer;
  const rows = parseCsv(text);
  if (rows.length >= ROW_LIMIT) throw Object.assign(new Error(`${key}: ${rows.length} rows, the answer may be cut`), { aborted: true });
  const out = { key, query, seconds, at: new Date().toISOString(), rows };
  fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(out)}\n`);
  log(`  ${key}: ${seconds.toFixed(1)} s, ${rows.length} rows`);
  return out;
}
/** A source_id range of the faint map; a range the archive stops is halved (at most 6 times). */
async function faintRange([a, b], log, depth = 0) {
  const key = `faint-L${LEVEL}-${a}-${b}`;
  for (let attempt = 1; ; attempt += 1) {
    try { return [{ ...(await kept(key, ADQL.faint(a, b), log)), range: [String(a), String(b)], depth }]; } catch (err) {
      if (err.parse) throw err;
      if (err.aborted && depth < 6) { log(`  ${key}: ${err.message.slice(0, 80)}: halved`); const m = (a + b) / 2n; return [...(await faintRange([a, m], log, depth + 1)), ...(await faintRange([m, b], log, depth + 1))]; }
      if (attempt >= 3) throw err;
      log(`  ${key}: ${err.message.slice(0, 120)}: again (${attempt})`); await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}
async function pool(items, n, fn) { const out = new Array(items.length); let next = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next; next += 1; out[i] = await fn(items[i], i); } })); return out; }

/** --verify: the sums of a few cells asked directly (the source_id range of one cell, no grouping) against the map, and the count of
 * all DR4 sources against the sources summed (faint + bright). */
async function verify() {
  const log = (x) => console.log(x); const cells = [];
  const map = new Map(); for (const f of fs.readdirSync(RAW).filter((x) => x.startsWith(`faint-L${LEVEL}-`))) for (const r of JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')).rows) { const h = Number(r.h); const m = map.get(h) ?? { n: 0, fg: 0, fbp: 0, frp: 0, l1: 0 }; for (const k of Object.keys(m)) m[k] += num(r[k]) ?? 0; map.set(h, m); }
  let densest = 0; let dv = -1; for (const [h, m] of map) if (m.n > dv) { dv = m.n; densest = h; }
  const across = Number((2n * STEP) >> BigInt(35 + 2 * (12 - LEVEL))); // a cell cut by the edge of two source_id ranges
  const picks = [['densest', densest], ['cell 0 (the first of face 0)', 0], ['the last cell (face 11)', CELLS - 1], ['across two ranges', across], ['middle', CELLS / 2 + 12345]];
  for (const [what, h] of picks) {
    const k = await kept(`verify-cell-L${LEVEL}-${h}`, ADQL.cell(h), log); const d = k.rows[0]; const m = map.get(h);
    const rel = (a, b) => (b ? (a - b) / b : a === 0 ? 0 : Infinity);
    cells.push({ what, cell: h, direct: { n: num(d.n), fg: num(d.fg), fbp: num(d.fbp), frp: num(d.frp), l1: num(d.l1) }, map: m, diff: { n: num(d.n) - m.n, fg: rel(m.fg, num(d.fg)), l1: rel(m.l1, num(d.l1)) }, seconds: k.seconds });
    log(`  ${what} (cell ${h}): direct n ${d.n}, map n ${m.n}; G flux rel. diff ${rel(m.fg, num(d.fg)).toExponential(2)}`);
  }
  let count = null;
  try { const k = await kept('verify-count', ADQL.count(), log); count = { n: num(k.rows[0].n), seconds: k.seconds }; } catch (err) { count = { error: err.message }; }
  const summed = [...map.values()].reduce((a, m) => a + m.n, 0); const bright = JSON.parse(fs.readFileSync(path.join(RAW, `bright-G${BRIGHT_G}.json`), 'utf8')).rows.length;
  const out = { at: new Date().toISOString(), cells, count, summed: { faint: summed, bright, total: summed + bright } };
  fs.writeFileSync(path.join(OUT, 'verify.json'), `${JSON.stringify(out, null, 2)}\n`); log(JSON.stringify(out.count)); log(JSON.stringify(out.summed));
}

async function main() {
  if (process.argv.includes('--verify')) { await verify(); return; }
  const log = (s) => console.log(s);
  const t0 = Date.now();
  const index = JSON.parse(fs.readFileSync(LEVELS_INDEX, 'utf8'));
  log(`faint map, level ${LEVEL} (${CELLS} cells), ${SKY.length} source_id ranges, ${PARALLEL} jobs at once`);
  const faint = (await pool(SKY, PARALLEL, (r) => faintRange(r, log))).flat();
  log('bright stars'); const bright = await kept(`bright-G${BRIGHT_G}`, ADQL.bright(), log);
  log(`the stars of G ${BRIGHT_G} to ${POINT_G} (points of the background, one row each), per source_id range`);
  const midRange = async ([a, b], depth = 0) => {
    try { return [await kept(`mid-G${POINT_G}-${a}-${b}`, ADQL.mid(a, b), log)]; } catch (err) {
      if (err.aborted && depth < 6) { const m = (a + b) / 2n; log(`  mid ${a}-${b}: ${err.message.slice(0, 40)}: halved`); return [...(await midRange([a, m], depth + 1)), ...(await midRange([m, b], depth + 1))]; }
      throw err;
    }
  };
  await pool(SKY, PARALLEL, (r) => midRange(r));
  log(`counterparts of the ${index.nonGaia.length} stars not from Gaia`);
  const cones = await pool(index.nonGaia, PARALLEL, (e) => kept(`cone-${e.key.replace(/[^A-Za-z0-9]+/g, '_')}`, ADQL.cone(e.raJ2000, e.decJ2000, (e.gMag + CONE_DG).toFixed(3)), log));
  log('Hipparcos stars (matched against the DR4 bright stars here, by tools/cosmos-v2/build-background.mjs)');
  const hipList = await kept(`hip-list-Hp${HIP_HP}`, ADQL.hip(), log);
  const hip = { rows: hipList.rows, seconds: hipList.seconds, jobs: 1 };
  fs.writeFileSync(path.join(OUT, 'harvest.json'), `${JSON.stringify({ at: new Date().toISOString(), seconds: (Date.now() - t0) / 1000, faintJobs: faint.length, faintSeconds: faint.reduce((s, f) => s + f.seconds, 0), brightRows: bright.rows.length, brightSeconds: bright.seconds, cones: cones.length, conesSeconds: cones.reduce((s, c) => s + c.seconds, 0), hipRows: hip.rows.length, hipSeconds: hip.seconds, hipJobs: hip.jobs }, null, 2)}\n`);
  log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(err); process.exit(1); });
