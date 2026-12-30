// COS-V2-18: what the statistical distances need from Gaia DR4 and the depth did not have (local only, explicitly invoked). The answers stay in tmp/cos-v2-18/raw and are used again.
//   node tools/cosmos-v2/fetch-distances.mjs bias    the tentative correction of the zero point of the parallax (tentative_parallax_bias, Lindegren et al. 2026) of the stars of the depth, of those just beyond 300 pc, and of their mirror
//   node tools/cosmos-v2/fetch-distances.mjs edge    the stars just beyond 300 pc (parallax EDGE to 3.333 mas), which the correction may bring in: all the columns the builds read; and their mirror
//   node tools/cosmos-v2/fetch-distances.mjs doubles the same for the solutions of double stars
//   node tools/cosmos-v2/fetch-distances.mjs special the bias of the stars of the depth that the filters of `bias` leave out (crowded or flagged solutions confirmed by GCNS), by number
//   node tools/cosmos-v2/fetch-distances.mjs gbms    the published geometric distances of "Gaia DR4: The bottom of the main sequence" (gaiadr4.gbms) in SAMPLE slices spread over the sky, to check ours against
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUALITY, ours, slice } from './fetch-quality.mjs';
import { TILES } from '../cosmos-tiles-build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); export const RAW18 = path.join(ROOT, 'tmp', 'cos-v2-18', 'raw');
/** The bias of a source is never as large as 0.13 mas (checked by distances.py): a star of a smaller parallax cannot come within 300 pc. */
export const EDGE = 3.2; const P = 1000 / TILES.radiusPc; const STEP = 50000000000000000n; const PARTS = 140; const SAMPLE = 14;
const at = (a, b, id = 'source_id') => `${id} >= ${a} AND ${id} < ${b}`; const poe = `parallax_over_error >= ${TILES.minPoe}`; const mirror = `parallax_over_error <= -${TILES.minPoe}`;
const nss = (table, types, origin) => (a, b) => `SELECT g.source_id, g.ra, g.dec, a.parallax, a.parallax_error, g.phot_g_mean_mag, g.bp_rp, g.tentative_parallax_bias AS bias, g.radial_velocity, g.radial_velocity_error FROM gaiadr4.${table} AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE ${at(a, b, 'a.source_id')} AND a.parallax >= ${EDGE} AND a.parallax/a.parallax_error >= ${TILES.minPoe} AND a.solution_type IN (${types}) AND g.astrometry_origin = '${origin}' AND g.parallax IS NULL`;
/** The stars of the depth (tmp/cos-v2-06 or its copy of before this lot) that the answers of `bias` and `doubles` do not have. */
let special = null; function specialIds() {
  if (special) return special; const have = new Set(); const idsOf = (f) => { const t = fs.readFileSync(f, 'latin1').split('\n'); return t.slice(1).filter(Boolean).map((l) => BigInt(l.split(',')[0])); };
  for (const f of fs.readdirSync(RAW18)) if (/^(bias|edge|nss)/.test(f)) for (const id of idsOf(path.join(RAW18, f))) have.add(id);
  const c = fs.readFileSync(path.join(ROOT, 'tmp', 'cos-v2-18', 'before', '06', 'tiles-check.bin')); const n = c.length / 9; special = []; for (let k = 0; k < n; k += 1) { const id = c.readBigInt64LE(8 * k); if (id !== 0n && !have.has(id)) special.push(id); } console.log(`special: ${special.length} stars`); return special;
}
export const ASK = {
  bias: (a, b) => `SELECT source_id, ROUND(tentative_parallax_bias, 6) AS bias FROM gaiadr4.gaia_source WHERE ${at(a, b)} AND ((parallax >= ${EDGE} AND ${poe}) OR (parallax <= -${EDGE} AND ${mirror})) AND ${ours}`,
  edge: (a, b) => `SELECT ${QUALITY}, ra, dec, parallax, parallax_error, phot_g_mean_mag, tentative_parallax_bias AS bias, radial_velocity, radial_velocity_error FROM gaiadr4.gaia_source WHERE ${at(a, b)} AND ((parallax >= ${EDGE} AND parallax < ${P} AND ${poe}) OR (parallax <= -${EDGE} AND parallax > -${P} AND ${mirror})) AND ${ours}`,
  nssAcceleration: nss('nss_acceleration_astro', "'JerkColour'", 'nss_acceleration_astro'), nssOrbit: nss('nss_two_body_orbit', "'OrbitalPoorlyConstrained', 'AstroSpectroSB2'", 'nss_two_body_orbit'),
  special: (a, b) => { const ids = specialIds().filter((x) => x >= a && x < b); return `SELECT source_id, tentative_parallax_bias AS bias FROM gaiadr4.gaia_source WHERE source_id IN (${ids.join(', ') || 0})`; },
  gbms: (a, b) => `SELECT source_id, r_lo_geo, r_med_geo, r_hi_geo FROM gaiadr4.gbms WHERE ${at(a, b)} AND r_med_geo < 320`,
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const what = process.argv[2]; const kinds = { doubles: ['nssAcceleration', 'nssOrbit'] }[what] ?? [what]; if (!kinds.every((k) => ASK[k])) throw new Error('bias, edge, doubles, special or gbms'); fs.mkdirSync(RAW18, { recursive: true }); const t0 = Date.now();
  // the numbers of the doubles are few: 14 slices; gbms: every tenth slice
  const list = kinds.flatMap((kind) => (what === 'doubles' || what === 'special' ? Array.from({ length: 14 }, (_, i) => [kind, STEP * BigInt(10 * i), STEP * BigInt(10 * i + 10)]) : Array.from({ length: what === 'gbms' ? SAMPLE : PARTS }, (_, i) => { const n = BigInt(what === 'gbms' ? 10 * i + 5 : i); return [kind, STEP * n, STEP * (n + 1n)]; })));
  let next = 0; await Promise.all(Array.from({ length: 2 }, async () => { while (next < list.length) { const [kind, a, b] = list[next]; next += 1; await slice(kind, a, b, 0, RAW18, ASK[kind]); } })); console.log(`done ${what}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
