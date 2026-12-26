// COS-V2-08a: the extinction Gaia itself estimates for the stars of the tiles, for the validation of the dust map (no rendering).
// Gaia DR4, the same edition as the tiles (tools/cosmos-tiles-build.mjs): gaiadr4.ap_xp (GSP-Phot, "Aeneas best library",
// from the BP/RP spectra): ag_gspphot with its 16 % / 84 % levels, azero_gspphot, teff/logg, the library and the GSP-Phot distance;
// with gaiadr4.gaia_source.ag / ebpminrp / ap_origin alongside (for information: the archive does not say which module fills them).
// Asked by source_id range, with a selection wider than the tiles' (parallax >= 3.3 mas, parallax_over_error >= 5; for the stars whose
// parallax comes from an NSS solution, the same on the NSS table): the extra rows are harmless, the match is by source_id later.
// Raw answers in tmp/cos-v2-08/gaia-ap/ (NOT versioned), reused when present; an answer as long as the anonymous row limit is halved.
// Usage: node tools/cosmos-dust-gaia-ap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const OUT = path.join(ROOT, 'tmp', 'cos-v2-08', 'gaia-ap');
const TAP = 'https://gea.esac.esa.int/tap-server/tap';
export const ROW_LIMIT = 50000; // as cosmos-tiles-build.mjs: an answer this long may be cut, so it is halved, never used
const PARALLEL = 3;
const ranges = (step, until = 7000000000000000000n) => Object.freeze(Array.from({ length: Number(until / step) }, (_, i) => [step * BigInt(i), step * BigInt(i + 1)]));
// gaia_source: ~23 000 rows per range of 2.5e16 (the raw answers of the tiles hold ~30 000 per 5e16 for 100-300 pc alone); NSS: few rows
export const SKY = Object.freeze({ gaia: ranges(25000000000000000n), nssAcceleration: ranges(200000000000000000n), nssOrbit: ranges(200000000000000000n) });
export const MIN_PARALLAX = 3.3; // mas; the tiles stop at 1000 / 300 = 3.333
export const MIN_POE = 5; // the tiles' threshold (TILES.minPoe)
export const AP_COLS = 'x.source_id, x.ag_gspphot, x.ag_gspphot_lower, x.ag_gspphot_upper, x.azero_gspphot, x.teff_gspphot, x.logg_gspphot, x.libname_gspphot, x.distance_gspphot, g.ag, g.ebpminrp, g.ap_origin';

export function apQueries([a, b] = ['<a>', '<b>']) {
  const nss = (table) => `SELECT ${AP_COLS} FROM gaiadr4.ap_xp AS x JOIN gaiadr4.gaia_source AS g ON g.source_id = x.source_id JOIN gaiadr4.${table} AS n ON n.source_id = x.source_id WHERE x.source_id >= ${a} AND x.source_id < ${b} AND g.parallax IS NULL AND n.parallax >= ${MIN_PARALLAX} AND n.parallax/n.parallax_error >= ${MIN_POE}`;
  return {
    gaia: `SELECT ${AP_COLS} FROM gaiadr4.ap_xp AS x JOIN gaiadr4.gaia_source AS g ON g.source_id = x.source_id WHERE x.source_id >= ${a} AND x.source_id < ${b} AND g.parallax >= ${MIN_PARALLAX} AND g.parallax_over_error >= ${MIN_POE}`,
    nssAcceleration: nss('nss_acceleration_astro'),
    nssOrbit: nss('nss_two_body_orbit'),
  };
}

async function ok(url, init) { const r = await fetch(url, init); if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`); return r; }
async function runJob(query) {
  const t0 = Date.now();
  const created = await fetch(`${TAP}/async`, { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', PHASE: 'RUN', QUERY: query }), redirect: 'manual' });
  const job = created.headers.get('location');
  if (!job) throw new Error(`no job (HTTP ${created.status})`);
  let phase;
  do { await new Promise((r) => setTimeout(r, 2000)); phase = (await (await ok(`${job}/phase`)).text()).trim(); } while (['PENDING', 'QUEUED', 'EXECUTING', 'RUN'].includes(phase));
  if (phase !== 'COMPLETED') { const d = (await (await fetch(`${job}/error`)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); throw Object.assign(new Error(`${phase}: ${d.slice(0, 200)}`), { parse: /Cannot parse/.test(d), aborted: phase === 'ABORTED' }); }
  return { text: await (await ok(`${job}/results/result`)).text(), seconds: (Date.now() - t0) / 1000 };
}
async function ask(kind, range, log, depth = 0) {
  const file = path.join(OUT, `${kind}-${range[0]}-${range[1]}.csv`);
  if (fs.existsSync(file)) return [file];
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { text, seconds } = await runJob(apQueries(range)[kind]);
      if (!text.startsWith('source_id,')) throw new Error(`unexpected answer: ${text.slice(0, 120)}`);
      const rows = text.trim().split('\n').length - 1;
      if (rows >= ROW_LIMIT) throw Object.assign(new Error(`${rows} rows (cut)`), { aborted: true });
      fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(file, text);
      log(`  ${kind} ${range[0]}..${range[1]}: ${rows} rows, ${seconds.toFixed(0)} s`);
      return [file];
    } catch (err) {
      if (err.parse) throw err;
      if (err.aborted && depth < 10) { const mid = (range[0] + range[1]) / 2n; log(`  ${kind} ${range[0]}..${range[1]}: ${err.message.slice(0, 80)}; halved`); return [...await ask(kind, [range[0], mid], log, depth + 1), ...await ask(kind, [mid, range[1]], log, depth + 1)]; }
      if (attempt >= 6) throw err;
      log(`  ${kind} ${range[0]}..${range[1]}: ${err.message.slice(0, 120)}; retry ${attempt}`); await new Promise((r) => setTimeout(r, 10000 * attempt));
    }
  }
}

async function main() {
  const log = (m) => console.log(m);
  const tasks = Object.keys(apQueries()).flatMap((kind) => SKY[kind].map((r) => () => ask(kind, r, log)));
  let next = 0; const files = []; const errors = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < tasks.length) { const i = next; next += 1; try { files.push(...await tasks[i]()); } catch (e) { errors.push(e.message); log(`FAILED ${e.message}`); } }
  }));
  console.log(`fetched: ${files.length} answers in ${path.relative(ROOT, OUT)}`);
  if (errors.length) { console.error(`${errors.length} queries failed; run again (finished answers are kept)`); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exitCode = 1; });
