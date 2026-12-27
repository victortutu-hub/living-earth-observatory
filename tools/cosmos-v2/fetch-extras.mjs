// COS-V2-13: what the panel of a star, the sheets of the tiers and the smoothing of the background need from the ESA Gaia Archive and the
// earlier harvests do not hold (NOT DEPLOYED; explicitly invoked). Raw answers kept in tmp/cos-v2-13/raw and reused on a new run:
//   flux2  per HEALPix cell (level 8), over the sources with G >= 10 (cosmos-flux-map.mjs POINT_G: the light of the cells): the sum of
//          the SQUARES of the G fluxes. With the sum of the fluxes it says how many stars the light of the cell comes from:
//          (sum f)^2 / (sum f^2).
//   rv     the measured radial velocities (km/s, with their error) of the stars that can be in the tiers (parallax >= 3.33 mas and
//          parallax_over_error >= 5, or the parallax of a non-single-star solution).
// Usage: node tools/cosmos-v2/fetch-extras.mjs --part flux2 | rv
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVEL, POINT_G, SKY, parseCsv, runJob } from '../cosmos-flux-map.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const RAW = path.join(ROOT, 'tmp', 'cos-v2-13', 'raw');
const PARALLEL = 3;
/** The archive cuts an anonymous answer at 50,000 rows without saying so: an answer that long is thrown away and its range halved. */
const CUT_ROWS = 50000;
export const ADQL = Object.freeze({
  flux2: (a, b) => `SELECT t.h, COUNT(*) AS n, SUM(t.f) AS f, SUM(t.f*t.f) AS f2 FROM (SELECT GAIA_HEALPIX_INDEX(${LEVEL}, source_id) AS h, phot_g_mean_flux AS f FROM gaiadr4.gaia_source WHERE source_id >= ${a} AND source_id < ${b} AND phot_g_mean_mag >= ${POINT_G}) AS t GROUP BY t.h`,
  rv: (a, b) => `SELECT source_id, radial_velocity, radial_velocity_error FROM gaiadr4.gaia_source WHERE source_id >= ${a} AND source_id < ${b} AND radial_velocity IS NOT NULL AND ((parallax >= 3.33 AND parallax_over_error >= 5) OR (parallax IS NULL AND astrometry_origin IN ('nss_acceleration_astro', 'nss_two_body_orbit')))`,
});
/** One range: the kept answer, or asked now; a range the archive stops is halved. */
async function range(part, a, b, depth = 0) {
  const file = path.join(RAW, `${part}-${a}-${b}.csv`); if (fs.existsSync(file)) return;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { text, seconds } = await runJob(ADQL[part](a, b)); const rows = parseCsv(text).length; if (rows >= CUT_ROWS) throw Object.assign(new Error('cut'), { aborted: true });
      fs.writeFileSync(`${file}.part`, text); fs.renameSync(`${file}.part`, file); console.log(`${part} ${a}-${b}: ${rows} rows, ${seconds.toFixed(1)} s`); return;
    } catch (err) {
      if (err.parse) throw err;
      if (err.aborted && depth < 6) { const m = (a + b) / 2n; console.log(`${part} ${a}-${b}: stopped or cut by the archive, halved`); await range(part, a, m, depth + 1); await range(part, m, b, depth + 1); return; }
      if (attempt >= 5) throw err; console.log(`${part} ${a}-${b}: ${err.message.slice(0, 120)}: again (${attempt})`); await new Promise((r) => { setTimeout(r, 4000 * attempt); });
    }
  }
}
/** The kept answers of a part, checked to cover the whole range of source_id without a gap: [{ file, rows() }]. */
export function keptRanges(part) {
  const list = fs.readdirSync(RAW).filter((f) => f.startsWith(`${part}-`) && f.endsWith('.csv')).map((f) => ({ f, r: f.slice(part.length + 1, -4).split('-').map(BigInt) })).sort((x, y) => (x.r[0] < y.r[0] ? -1 : 1));
  if (!list.length || list[0].r[0] !== 0n || list[list.length - 1].r[1] < 6917529027641081856n) throw new Error(`${part}: the kept answers do not cover the sky`);
  for (let i = 1; i < list.length; i += 1) if (list[i].r[0] !== list[i - 1].r[1]) throw new Error(`${part}: a gap or an overlap at ${list[i].r[0]}`);
  return list.map(({ f }) => path.join(RAW, f));
}
async function main() {
  const part = process.argv[process.argv.indexOf('--part') + 1]; if (!ADQL[part]) throw new Error('--part flux2 | rv');
  fs.mkdirSync(RAW, { recursive: true }); const todo = part === 'rv' ? SKY.flatMap(([a, b]) => [0n, 1n, 2n, 3n].map((k) => [a + ((b - a) * k) / 4n, a + ((b - a) * (k + 1n)) / 4n])) : SKY.slice(); const t0 = Date.now();
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (todo.length) { const [a, b] = todo.shift(); await range(part, a, b); } }));
  console.log(`${part}: done in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${keptRanges(part).length} answers`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
