// COS-V2-16: which star is every end of the constellation lines, by published catalogues only, and how far it is (NOT DEPLOYED; explicitly invoked).
//
//   node tools/cosmos-v2/match-constellations.mjs
//
//   HR -> HIP       Kostjuk 2002 (VizieR IV/27A, HR and HIP columns); without a row there: HR -> HD (Bright Star Catalogue, V/50) -> HIP (the HD
//                   column of Hipparcos, I/239). Both roads are followed; where they differ the star is listed. The place is only a check.
//                   The other star of a pair Hipparcos measured as one: HR -> HD -> CCDM (Dommanget 2002, I/274: HD and HIP by component), marked `pair`.
//   without HIP     HR -> HD -> Tycho-2 (Fabricius 2002, IV/25) -> gaiadr3.tycho2tdsc_merge_best_neighbour -> DR4 (one star, Gamma1 Velorum).
//   HIP -> Gaia     as the rest of the project (tools/build-cosmos.mjs FIGURE_MATCH): gaiadr3.hipparcos2_best_neighbour, else Kervella et al. 2022
//                   table A1 (HIP -> EDR3 = DR3); then DR3 -> DR4 by gaiadr4.dr3_neighbourhood.
//   the distance    a star of the page keeps the parallax the page has. Another: Gaia DR4 or Hipparcos (van Leeuwen 2007), the one with the smaller relative error.
//                   COS-V2-18: a parallax of Gaia gives the statistical distance (star-raw.js); one of Hipparcos stays 1000 / parallax.
// Reads tmp/cos-v2-16/lines/158ea7c/ConstellationLines.dat, tmp/cos-v2-16/cat/*.tsv (VizieR, mirror of the CfA), tmp/cos01/source; asks the ESA Gaia
// Archive for the DR4 rows once and keeps the answers in tmp/cos-v2-16/cat/. Writes tmp/cos-v2-16/match.json (every star, every doubt).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { counterparts, readVizier } from '../build-cosmos.mjs';
import { num, parseCsv, runJob } from '../cosmos-flux-map.mjs';
import { readPriors } from './star-distances.mjs';
import { ORIGIN, RAW_BYTES, distanceOf, readRaw } from '../../src/cosmos-v2/engine/star-raw.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const CAT = at('tmp', 'cos-v2-16', 'cat'); const SRC = at('tmp', 'cos01', 'source');
export const LINES_SHA256 = '8115433215be8cff8f5edec763d808ce21bad9704bcd5202be19b205d09cb4f1';
export const LINES_COMMIT = '158ea7c588dd78a295dc977326e72ad29004d8eb';
/** The .dat of ConstellationLines: [{ abbr, hr: [numbers] }], one per line drawn without lifting the pen. */
export function readLines(text) {
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [abbr, n, ...hr] = l.trim().split(/\s+/); if (hr.length !== Number(n)) throw new Error(`${abbr}: ${hr.length} stars, ${n} said`); return { abbr, hr: hr.map(Number) }; });
}
const RAD = Math.PI / 180; const unit = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
const arcsec = (a, b) => (2 * Math.asin(Math.min(1, Math.hypot(...a.map((v, i) => v - b[i])) / 2)) / RAD) * 3600;
const sexa = (t) => { const [a, b, c] = t.replace(/^[+-]/, '').split(' ').map(Number); return (t.startsWith('-') ? -1 : 1) * (a + b / 60 + c / 3600); };
async function kept(name, query) { const f = path.join(CAT, name); if (!fs.existsSync(f)) { const { text, seconds } = await runJob(query); fs.writeFileSync(f, text); console.log(`${name}: ${seconds.toFixed(0)} s`); } return parseCsv(fs.readFileSync(f, 'utf8')); }

async function main() {
  const lineBytes = fs.readFileSync(at('tmp', 'cos-v2-16', 'lines', '158ea7c', 'ConstellationLines.dat')); if (crypto.createHash('sha256').update(lineBytes).digest('hex') !== LINES_SHA256) throw new Error('ConstellationLines.dat is not the file agreed on');
  const lines = readLines(lineBytes.toString('utf8')); const wanted = [...new Set(lines.flatMap((l) => l.hr))].sort((a, b) => a - b); const tsv = (n) => readVizier(fs.readFileSync(path.join(CAT, n), 'utf8'));
  const group = (rows, key) => { const m = new Map(); for (const r of rows) if (r[key]) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); } return m; };
  const bsc = new Map(tsv('bsc.tsv').map((r) => [Number(r.HR), r])); const kost = group(tsv('iv27a.tsv'), 'HR'); const hipRows = tsv('hipmain.tsv'); const hipOf = new Map(hipRows.map((r) => [r.HIP, r])); const hipByHd = group(hipRows, 'HD'); const hip2 = new Map(tsv('hip2.tsv').map((r) => [r.HIP, r])); const ccdm = group(tsv('ccdm.tsv'), 'HD'); const tycho = group(tsv('tyc2-hd.txt'), 'HD');
  const doubts = { ambiguous: [], roadsDiffer: [], noHip: [], farInTheSky: [], severalGaia: [], noGaia: [] };
  const stars = new Map();
  for (const hr of wanted) {
    const b = bsc.get(hr); if (!b) throw new Error(`HR ${hr} is not in the Bright Star Catalogue`);
    const a = [...new Set((kost.get(String(hr)) ?? []).map((r) => r.HIP).filter(Boolean))]; const h = [...new Set((hipByHd.get(b.HD) ?? []).map((r) => r.HIP))]; let hip = null; let via = null;
    if (a.length === 1) { [hip] = a; via = 'Kostjuk 2002'; if (h.length && !h.includes(hip)) doubts.roadsDiffer.push({ hr, name: b.Name, kostjuk: hip, throughHd: h }); } else if (a.length > 1) doubts.ambiguous.push({ hr, name: b.Name, hips: a, road: 'Kostjuk 2002' });
    else if (h.length === 1) { [hip] = h; via = 'HD number'; } else if (h.length > 1) doubts.ambiguous.push({ hr, name: b.Name, hips: h, road: 'HD number' });
    let pair = false; if (hip === null && a.length < 2 && h.length < 2) { const c = [...new Set((ccdm.get(b.HD) ?? []).map((r) => r.HIC).filter(Boolean))]; if (c.length === 1) { [hip] = c; via = 'CCDM'; pair = true; } else if (c.length > 1) doubts.ambiguous.push({ hr, name: b.Name, hips: c, road: 'CCDM' }); }
    if (hip === null && a.length < 2 && h.length < 2) doubts.noHip.push({ hr, name: b.Name, hd: b.HD });
    const s = { hr, hip, via, pair, viaBoth: a.length === 1 && h.length === 1 && a[0] === h[0], bscName: b.Name.replace(/\s+/g, ' ').trim(), hd: b.HD, vBsc: num(b.Vmag) }; stars.set(hr, s);
    if (hip) { const m = hipOf.get(hip); if (!m) throw new Error(`HIP ${hip} (HR ${hr}) is not among the Hipparcos rows kept`); s.v = num(m.Vmag); s.bV = num(m['B-V']); s.vI = num(m['V-I']); s.ccdm = m.CCDM || null; s.ncomp = num(m.Ncomp); s.multFlag = m.MultFlag || null; const bu = unit(15 * sexa(b.RAJ2000), sexa(b.DEJ2000)); s.sep = m.RAICRS ? arcsec(bu, unit(num(m.RAICRS), num(m.DEICRS))) : null; if (s.sep > 60) doubts.farInTheSky.push({ hr, hip, arcsec: s.sep, vBsc: s.vBsc, vHip: s.v }); }
  }
  // ---- HIP -> DR3 -> DR4
  const src = (n) => fs.readFileSync(path.join(SRC, n), 'utf8'); const hips = new Set([...stars.values()].map((s) => s.hip).filter(Boolean));
  const best = counterparts(parseCsv(src('dr4-hip-all.csv')).filter((r) => hips.has(r.hip)), 'hip').groups; const kerv = new Map(readVizier(src('kervella2022-hip-edr3.tsv')).filter((r) => hips.has(r.HIP) && r.GaiaEDR3).map((r) => [r.HIP, r.GaiaEDR3]));
  const need = [...hips].filter((h) => !best.has(h) && kerv.has(h)).map((h) => kerv.get(h)); const kd = counterparts(await kept('dr4-kervella.csv', `SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN (${need.join(', ')})`), 'dr3_source_id').groups;
  for (const s of stars.values()) { // without HIP: by Tycho-2
    const t = s.hip ? null : tycho.get(s.hd); if (t?.length !== 1) continue; s.tycho = `${t[0].TYC1}-${t[0].TYC2}-${t[0].TYC3}`; const [g] = await kept(`dr3-tyc-${s.tycho}.csv`, `SELECT source_id FROM gaiadr3.tycho2tdsc_merge_best_neighbour WHERE original_ext_source_id = '${s.tycho}'`); if (!g) continue;
    const to = await kept(`dr4-tyc-${s.tycho}.csv`, `SELECT dr3_source_id, source_id, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id = ${g.source_id}`); const l = [...new Set((counterparts(to, 'dr3_source_id').groups.get(g.source_id) ?? []).map((r) => r.source_id))]; if (l.length === 1) { [s.dr4] = l; s.via = 'Tycho-2'; s.gaiaVia = 'tycho2tdsc_merge_best_neighbour'; }
  }
  for (const s of stars.values()) {
    if (!s.hip) continue; const rows = best.get(s.hip) ?? kd.get(kerv.get(s.hip)) ?? []; const list = [...new Set(rows.map((r) => r.source_id))];
    if (list.length === 1) { [s.dr4] = list; s.gaiaVia = best.has(s.hip) ? 'hipparcos2_best_neighbour' : 'Kervella et al. 2022'; } else { s.dr4 = null; (list.length ? doubts.severalGaia : doubts.noGaia).push({ hr: s.hr, hip: s.hip, name: s.bscName, ...(list.length ? { ids: list } : {}) }); }
  }
  const twice = new Map(); for (const s of stars.values()) if (s.dr4) twice.set(s.dr4, [...(twice.get(s.dr4) ?? []), s]); doubts.noHip = doubts.noHip.filter((x) => !stars.get(x.hr).dr4); doubts.oneGaiaForTwo = [...twice.values()].filter((l) => l.length > 1).map((l) => l.map((s) => s.hr));
  // ---- the rows of DR4, and of its solutions for double stars
  const ids = [...new Set([...stars.values()].map((s) => s.dr4).filter(Boolean))]; const list = ids.join(', ');
  const cols = 'source_id, ra, dec, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, radial_velocity, radial_velocity_error, ruwe, phot_g_mean_mag, astrometry_origin';
  const [gaia, acc, orb] = await Promise.all([kept('dr4-rows.csv', `SELECT ${cols} FROM gaiadr4.gaia_source WHERE source_id IN (${list})`), ...['nss_acceleration_astro', 'nss_two_body_orbit'].map((t) => kept(`dr4-${t}.csv`, `SELECT source_id, parallax, parallax_error FROM gaiadr4.${t} WHERE source_id IN (${list}) AND parallax IS NOT NULL`))]);
  const biasOf = new Map((await kept('dr4-bias.csv', `SELECT source_id, tentative_parallax_bias AS bias FROM gaiadr4.gaia_source WHERE source_id IN (${list})`)).map((r) => [r.source_id, num(r.bias)])); const priors = readPriors(); const four = (p) => [p.bias, p.alpha, p.beta, p.L].map((v) => (v === null || v === undefined ? null : Number(v.toPrecision(7))));
  const lost = ids.filter((i) => !gaia.some((r) => r.source_id === i)); if (lost.length) throw new Error(`the kept DR4 rows lack ${lost.join(', ')}: remove tmp/cos-v2-16/cat/dr4-rows.csv and dr4-nss_*.csv`);
  const gaiaOf = new Map(gaia.map((r) => [r.source_id, r])); const nss = new Map([...orb.map((r) => [r.source_id, { ...r, origin: ORIGIN[2] }]), ...acc.map((r) => [r.source_id, { ...r, origin: ORIGIN[1] }])]);
  // ---- the stars of the page: their number k and the parallax the page has
  const index = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')); const firsts = []; let first = 0; for (const b of index.blocks) { firsts.push(first); first += b.count; } const n = index.counts.stars;
  const check = fs.readFileSync(at('tmp', 'cos-v2-06', 'tiles-check.bin')); const all = new BigInt64Array(check.buffer.slice(check.byteOffset, check.byteOffset + 8 * n)); const askedIds = new Map(ids.map((i) => [BigInt(i), i])); const kOf = new Map(); for (let k = 0; k < n; k += 1) { const i = askedIds.get(all[k]); if (i) kOf.set(i, k); }
  const nonGaia = new Map(index.nonGaia.filter((e) => e.hip).map((e) => [String(e.hip), firsts[e.block] + e.index])); const fd = fs.openSync(at('tmp', 'cos-v2-13', 'star-raw', 'star-raw.bin'), 'r'); const rec = (k) => { const b = Buffer.alloc(RAW_BYTES); fs.readSync(fd, b, 0, RAW_BYTES, k * RAW_BYTES); return readRaw(b.buffer, b.byteOffset); };
  const names = JSON.parse(fs.readFileSync(at('assets', 'cosmos', 'cosmos-names.json'), 'utf8')); const kNamed = new Map(JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', 'star-raw.json'), 'utf8')).named);
  const v1Names = new Map(); for (const e of [...names.entries, ...names.supplement.entries]) for (const n of [e.name, ...(e.aliases ?? []), e.hip ? `HIP ${e.hip}` : '']) { const m = /^HIP (\d+)$/.exec(n); if (m && e.gaiaDr4) v1Names.set(m[1], e); }
  for (const s of stars.values()) {
    if (!s.hip && !s.dr4) continue; const g = s.dr4 ? gaiaOf.get(s.dr4) : null; const x = s.dr4 ? nss.get(s.dr4) : null; const h = hip2.get(s.hip);
    s.gaia = g && num(g.parallax) !== null ? { parallax: num(g.parallax), error: num(g.parallax_error), ruwe: num(g.ruwe), source: ORIGIN[0] } : x ? { parallax: num(x.parallax), error: num(x.parallax_error), ruwe: num(g?.ruwe), source: x.origin } : null;
    s.hipparcos = h ? { parallax: num(h.Plx), error: num(h.e_Plx), sn: num(h.Sn) } : null; s.gGaia = num(g?.phot_g_mean_mag);
    s.pm = { gaia: g && num(g.pmra) !== null ? [num(g.pmra), num(g.pmra_error), num(g.pmdec), num(g.pmdec_error)] : null, hipparcos: h ? [num(h.pmRA), num(h.e_pmRA), num(h.pmDE), num(h.e_pmDE)] : null, rvGaia: num(g?.radial_velocity) === null ? null : [num(g.radial_velocity), num(g.radial_velocity_error)] };
    const named = v1Names.get(s.hip); let k = nonGaia.get(s.hip) ?? kOf.get(s.dr4); if (k === undefined && named !== undefined) { k = kNamed.get(named.i); if (k !== undefined) { s.dr4 ??= named.gaiaDr4; s.gaiaVia ??= named.nameSource; s.kVia = 'the names of the page (HIP and Gaia number of one star in ' + named.nameSource + ')'; } } s.k = k ?? null;
    if (s.k !== null) { const r = rec(s.k); s.used = { parallax: r.parallax, error: r.parallaxError, source: r.origin === 3 ? index.nonGaia.find((e) => String(e.hip) === s.hip).sourceName : ORIGIN[r.origin], pr: r.prior ? four(r.prior) : null, why: 'the star is on the page: its value there' }; }
    else {
      const usable = [s.gaia && { ...s.gaia }, s.hipparcos && { ...s.hipparcos, source: 'Hipparcos (van Leeuwen 2007)' }].filter((p) => p && p.parallax > 0 && p.error > 0); usable.sort((p, q) => p.error / p.parallax - q.error / q.parallax);
      s.used = usable.length ? { parallax: usable[0].parallax, error: usable[0].error, source: usable[0].source, why: usable.length > 1 ? 'the smaller relative error' : 'the only positive parallax', pr: ORIGIN.slice(0, 3).includes(usable[0].source) ? four({ bias: biasOf.get(s.dr4) ?? null, ...priors.of(s.dr4) }) : null } : null;
    }
    if (s.gaia && s.hipparcos) s.sigma = Math.abs(s.gaia.parallax - s.hipparcos.parallax) / Math.hypot(s.gaia.error, s.hipparcos.error);
  }
  const L = [...stars.values()]; const count = (f) => L.filter(f).length;
  const summary = { constellations: new Set(lines.map((l) => l.abbr)).size, lines: lines.length, stars: L.length, hip: count((s) => s.hip), hipByBothRoads: count((s) => s.viaBoth), viaKostjuk: count((s) => s.via === 'Kostjuk 2002'), viaHd: count((s) => s.via === 'HD number'), viaCcdm: count((s) => s.via === 'CCDM'), viaTycho: count((s) => s.via === 'Tycho-2'), gaia: count((s) => s.dr4), gaiaRowKept: gaia.length, onThePage: count((s) => s.k !== null), distance: count((s) => s.used), noDistance: L.filter((s) => !s.used).map((s) => s.hr), double: count((s) => s.ncomp > 1 || s.multFlag), over3Sigma: count((s) => s.sigma > 3), error20: count((s) => s.used && s.used.error / s.used.parallax > 0.2), open: count((s) => s.used && s.used.parallax <= s.used.error), beyond300: count((s) => s.used && distanceOf({ parallax: s.used.parallax, parallaxError: s.used.error, prior: s.used.pr ? { bias: s.used.pr[0], alpha: s.used.pr[1], beta: s.used.pr[2], L: s.used.pr[3] } : null }).dist50 > 300), statistical: count((s) => s.used?.pr), bySource: L.reduce((o, s) => { const c = s.used?.source ?? 'none'; o[c] = (o[c] ?? 0) + 1; return o; }, {}) };
  fs.writeFileSync(at('tmp', 'cos-v2-16', 'match.json'), JSON.stringify({ at: new Date().toISOString(), summary, doubts, lines, stars: L }, null, 1)); console.log(JSON.stringify(summary, null, 1)); console.log(JSON.stringify(doubts, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
