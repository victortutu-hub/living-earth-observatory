// COS-V2-17b: the quality columns of Gaia DR4 for the stars of the depth, and their mirror: the sources with parallaxes just as large but negative.
//   node tools/cosmos-v2/fetch-quality.mjs            the same filters as tools/cosmos-tiles-build.mjs, both signs of the parallax (kind "both")
//   node tools/cosmos-v2/fetch-quality.mjs dropped    only the negative ones that those filters already drop (kind "dropped")
//   node tools/cosmos-v2/fetch-quality.mjs gcns       the stars the Gaia Catalogue of Nearby Stars looked at and left out (its table "rejected"), with their probability, from GAVO
// The answers stay in tmp/cos-v2-17b/raw (not versioned) and are used again. Slices of source_id; a slice that the archive cuts off is halved.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOUBTFUL, TILES } from '../cosmos-tiles-build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const RAW = path.join(ROOT, 'tmp', 'cos-v2-17b', 'raw');
const TAP = 'https://gea.esac.esa.int/tap-server/tap'; const PARALLEL = 3; const STEP = 50000000000000000n; const PARTS = 140; const ROW_LIMIT = 50000; // the archive gives no more to a visitor without an account, and says nothing
const P = 1000 / TILES.radiusPc; const list = DOUBTFUL.map((o) => `'${o}'`).join(', ');
export const QUALITY = "source_id, ROUND(parallax, 4) AS plx, ROUND(parallax_over_error, 2) AS poe, ROUND(phot_g_mean_mag, 3) AS g, ROUND(phot_bp_mean_mag, 3) AS bp, ROUND(bp_rp, 3) AS bp_rp, astrometry_origin AS origin, unreliable_astrometry AS unreliable, "
  + 'ROUND(astrometric_sigma5d_max, 3) AS s5, ROUND(astrometric_gof_al, 2) AS gof, ROUND(astrometric_excess_noise, 3) AS aen, ROUND(ruwe, 3) AS ruwe, visibility_periods_used AS vp, ipd_frac_multi_peak AS mp, ROUND(ipd_gof_harmonic_amplitude, 3) AS ha, ipd_frac_high_gof AS hg, '
  + "ROUND(phot_bp_mean_flux_over_error, 2) AS bpoe, ROUND(gaia_phot_bp_rp_excess_factor_corr(phot_g_mean_flux, phot_bp_mean_flux, phot_rp_mean_flux, bp_rp, 'Gaia DR4'), 4) AS cstar, ROUND(phot_bp_mean_flux, 2) AS fb, ROUND(pmra, 2) AS pmra, ROUND(pmdec, 2) AS pmdec, ROUND(ecl_lat, 2) AS ecl_lat";
export const ours = `(unreliable_astrometry = 'false' OR unreliable_astrometry IS NULL) AND (astrometry_origin IS NULL OR astrometry_origin NOT IN (${list}))`;
const negative = `(parallax <= -${P} AND parallax_over_error <= -${TILES.minPoe})`; const positive = `(parallax >= ${P} AND parallax_over_error >= ${TILES.minPoe})`;
export const WHERE = { both: `(${positive} OR ${negative}) AND ${ours}`, dropped: `${negative} AND (unreliable_astrometry = 'true' OR astrometry_origin IN (${list}))` };

async function job(query) {
  const made = await fetch(`${TAP}/async`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', PHASE: 'RUN', QUERY: query }) });
  const at = made.headers.get('location'); if (!at) throw new Error(`no job (HTTP ${made.status})`); let phase;
  do { await new Promise((r) => setTimeout(r, 1500)); const r = await fetch(`${at}/phase`); if (!r.ok) throw new Error(`phase: HTTP ${r.status}`); phase = (await r.text()).trim(); } while (['PENDING', 'QUEUED', 'EXECUTING', 'RUN'].includes(phase));
  if (phase !== 'COMPLETED') { const text = (await (await fetch(`${at}/error`)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); throw Object.assign(new Error(`${phase} ${text.slice(0, 300)}`), { parse: /Cannot parse|parameters/.test(text), cut: phase === 'ABORTED' }); }
  const r = await fetch(`${at}/results/result`); if (!r.ok) throw new Error(`result: HTTP ${r.status}`); return r.text();
}
/** One slice of source_id of a kind, kept in `dir`; ask(a, b): its question. */
export async function slice(kind, a, b, depth = 0, dir = RAW, ask = (x, y) => `SELECT ${QUALITY} FROM gaiadr4.gaia_source WHERE source_id >= ${x} AND source_id < ${y} AND ${WHERE[kind]}`) {
  const file = path.join(dir, `${kind}-${a}-${b}.csv`); if (fs.existsSync(file)) return;
  const half = path.join(dir, `${kind}-${a}-${(a + b) / 2n}.csv`); const halves = async () => { const m = (a + b) / 2n; await slice(kind, a, m, depth + 1, dir, ask); await slice(kind, m, b, depth + 1, dir, ask); };
  if (fs.existsSync(half)) { await halves(); return; }
  for (let attempt = 1; ; attempt += 1) {
    const t0 = Date.now();
    try {
      const text = await job(ask(a, b)); const rows = text.trim().split('\n').length - 1;
      if (rows >= ROW_LIMIT) throw Object.assign(new Error('cut'), { cut: true }); fs.writeFileSync(`${file}.part`, text); fs.renameSync(`${file}.part`, file); console.log(`${kind} ${a}: ${rows} rows, ${((Date.now() - t0) / 1000).toFixed(0)} s`); return;
    } catch (err) {
      if (err.parse) throw err; if (err.cut && depth < 8) { console.log(`${kind} ${a}: ${err.message.slice(0, 80)}; halved`); await halves(); return; }
      if (attempt >= 6) throw err; console.log(`${kind} ${a}: ${err.message.slice(0, 120)}; again ${attempt}`); await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kind = process.argv[2] ?? 'both';
  if (kind === 'gcns') {
    const dir = path.join(ROOT, 'tmp', 'cos-v2-17b', 'gcns'); fs.mkdirSync(dir, { recursive: true }); const cut = [0, 2, 3.5, 4.5, 5.5, 9].map((v) => BigInt(v * 10) * 10n ** 17n);
    await Promise.all(cut.slice(1).map(async (b, i) => { const file = path.join(dir, `rejected-${i}.csv`); if (fs.existsSync(file)) return; const r = await fetch('https://dc.g-vo.org/tap/sync', { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', MAXREC: '2000000', FORMAT: 'csv', QUERY: `SELECT source_id, gcns_prob, dist_50, ruwe FROM gcns.rejected WHERE parallax >= 8.5 AND parallax/parallax_error >= 4 AND source_id >= ${cut[i]} AND source_id < ${b}` }) }); if (!r.ok) throw new Error(`gcns: HTTP ${r.status}`); fs.writeFileSync(file, await r.text()); console.log(file); })); process.exit(0);
  }
  if (!WHERE[kind]) throw new Error(`kind: ${Object.keys(WHERE)}`); fs.mkdirSync(RAW, { recursive: true }); let next = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < PARTS) { const i = BigInt(next); next += 1; await slice(kind, STEP * i, STEP * (i + 1n)); } })); console.log(`done ${kind}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
