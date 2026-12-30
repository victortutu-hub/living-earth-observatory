// COS-V2-16: the data of the constellations of Living Cosmos v2 (NOT DEPLOYED; explicitly invoked, after match-constellations.mjs):
//
//   node tools/cosmos-v2/build-constellations.mjs
//
// Reads tmp/cos-v2-16/match.json (which star is which, how far), the points of the background (tmp/cos-v2-13/background) and the rows of the archive they
// were made from (tmp/cos-v2-11/raw), XHIP for the radial velocities, the IAU list of star names. Writes tmp/cos-v2-16/data/ (files.json and one file under
// the hash of its content, as the files of COS-V2-15: read when a constellation is opened or a star is searched, never at the start) and
// tmp/cos-v2-16/report.json (the table of docs/cosmos-v2-constellations.md, the velocities of Ursa Major).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readStarNames, readVizier } from '../build-cosmos.mjs';
import { num } from '../cosmos-flux-map.mjs';
import { raDecToGalactic } from '../../src/cosmos-v2/engine/background.js';
import { FILES_FORMAT } from '../../src/cosmos-v2/app/data-files.js';
import { CONSTELLATIONS_FORMAT, intervalOf } from '../../src/cosmos-v2/app/constellations.js';
import { IAU_UNMARKED } from '../../src/cosmos/cosmos-names.js';
import { LINES_COMMIT, LINES_SHA256 } from './match-constellations.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const read = (...p) => JSON.parse(fs.readFileSync(at(...p), 'utf8'));
/** The IAU names (abbreviation, Latin) and what they mean in English. */
const NAMES = Object.freeze(Object.fromEntries(('And Andromeda=Andromeda,Ant Antlia=Air Pump,Aps Apus=Bird of Paradise,Aqr Aquarius=Water Bearer,Aql Aquila=Eagle,Ara Ara=Altar,Ari Aries=Ram,Aur Auriga=Charioteer,Boo Boötes=Herdsman,Cae Caelum=Chisel,Cam Camelopardalis=Giraffe,Cnc Cancer=Crab,'
  + 'CVn Canes Venatici=Hunting Dogs,CMa Canis Major=Great Dog,CMi Canis Minor=Little Dog,Cap Capricornus=Sea Goat,Car Carina=Keel,Cas Cassiopeia=Cassiopeia,Cen Centaurus=Centaur,Cep Cepheus=Cepheus,Cet Cetus=Sea Monster,Cha Chamaeleon=Chameleon,Cir Circinus=Compasses,Col Columba=Dove,'
  + 'Com Coma Berenices=Berenice’s Hair,CrA Corona Australis=Southern Crown,CrB Corona Borealis=Northern Crown,Crv Corvus=Crow,Crt Crater=Cup,Cru Crux=Southern Cross,Cyg Cygnus=Swan,Del Delphinus=Dolphin,Dor Dorado=Dolphinfish,Dra Draco=Dragon,Equ Equuleus=Little Horse,Eri Eridanus=River,'
  + 'For Fornax=Furnace,Gem Gemini=Twins,Gru Grus=Crane,Her Hercules=Hercules,Hor Horologium=Clock,Hya Hydra=Water Snake,Hyi Hydrus=Lesser Water Snake,Ind Indus=Indian,Lac Lacerta=Lizard,Leo Leo=Lion,LMi Leo Minor=Little Lion,Lep Lepus=Hare,Lib Libra=Scales,Lup Lupus=Wolf,Lyn Lynx=Lynx,'
  + 'Lyr Lyra=Lyre,Men Mensa=Table Mountain,Mic Microscopium=Microscope,Mon Monoceros=Unicorn,Mus Musca=Fly,Nor Norma=Carpenter’s Square,Oct Octans=Octant,Oph Ophiuchus=Serpent Bearer,Ori Orion=Hunter,Pav Pavo=Peacock,Peg Pegasus=Winged Horse,Per Perseus=Perseus,Phe Phoenix=Phoenix,'
  + 'Pic Pictor=Painter’s Easel,Psc Pisces=Fishes,PsA Piscis Austrinus=Southern Fish,Pup Puppis=Stern,Pyx Pyxis=Compass,Ret Reticulum=Reticle,Sge Sagitta=Arrow,Sgr Sagittarius=Archer,Sco Scorpius=Scorpion,Scl Sculptor=Sculptor,Sct Scutum=Shield,Ser Serpens=Serpent,Sex Sextans=Sextant,Tau Taurus=Bull,'
  + 'Tel Telescopium=Telescope,Tri Triangulum=Triangle,TrA Triangulum Australe=Southern Triangle,Tuc Tucana=Toucan,UMa Ursa Major=Great Bear,UMi Ursa Minor=Little Bear,Vel Vela=Sails,Vir Virgo=Maiden,Vol Volans=Flying Fish,Vul Vulpecula=Little Fox').split(',').map((s) => { const [a, en] = s.split('='); return [a.slice(0, 3), [a.slice(4), en]]; })));
const GREEK = Object.freeze({ Alp: 'alf', Bet: 'bet', Gam: 'gam', Del: 'del', Eps: 'eps', Zet: 'zet', Eta: 'eta', The: 'tet', Iot: 'iot', Kap: 'kap', Lam: 'lam', Mu: 'mu.', Nu: 'nu.', Xi: 'ksi', Omi: 'omi', Pi: 'pi.', Rho: 'rho', Sig: 'sig', Tau: 'tau', Ups: 'ups', Phi: 'phi', Chi: 'chi', Psi: 'psi', Ome: 'ome' });
/** The designations of the Bright Star Catalogue ("58Alp Ori", "Gam1Vel") as cosmos-names.js reads them: ["alf Ori", "58 Ori"]. */
export function designations(bsc) {
  const m = /^(\d+)?\s*([A-Z][a-z]{1,2})?\s*(\d)?\s*([A-Z][A-Za-z]{2})$/.exec(bsc.trim()); if (!m) return []; const [, fl, letter, n, con] = m;
  return [...(letter && GREEK[letter] ? [`${GREEK[letter].replace(/\.$/, n ? '.' : '')}${n ? `0${n}` : ''} ${con}`] : []), ...(fl ? [`${fl} ${con}`] : [])];
}

// ---- The velocity of a star through space (km/s, galactic: U to the centre, V with the turning of the Galaxy, W up), from published values, with its covariance.
export const KMS = 4.740470463; // km/s of 1 au a year
const RAD = Math.PI / 180;
/** s: { ra, dec, plx, pmra, pmdec, rv } (deg, mas, mas/yr, km/s); m: ICRS -> galactic. */
export function velocityOf({ ra, dec, plx, pmra, pmdec, rv }, m) {
  const a = ra * RAD; const d = dec * RAD; const p = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; const e = [-Math.sin(a), Math.cos(a), 0]; const n = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const v = p.map((x, i) => rv * x + (KMS / plx) * (pmra * e[i] + pmdec * n[i])); return m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
}
/** The covariance of velocityOf from the errors of its values (taken as independent). */
export function velocityCovariance(s, err, m) {
  const v0 = velocityOf(s, m); const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const [k, e] of Object.entries(err)) { const h = e / 100; const v = velocityOf({ ...s, [k]: s[k] + h }, m); const g = v.map((x, i) => ((x - v0[i]) / h) * e); for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) C[i][j] += g[i] * g[j]; } return C;
}
const invert = (A) => { const [[a, b, c], [d, e, f], [g, h, i]] = A; const D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [[e * i - f * h, c * h - b * i, b * f - c * e], [f * g - d * i, a * i - c * g, c * d - a * f], [d * h - e * g, b * g - a * h, a * e - b * d]].map((r) => r.map((x) => x / D)); };
/**
 * The nucleus of the Ursa Major group: Mamajek et al. 2010, AJ 139, 919 (arXiv:0911.5028), section 3.4.3: its mean velocity (U, V, W), its error, and the
 * spread of its members on one axis (section 3.4.4), from the members of King et al. 2003, AJ 125, 1980.
 */
export const UMA_GROUP = Object.freeze({ uvw: [15.0, 2.8, -8.1], error: [0.4, 0.7, 1.0], spread: 1.1, source: 'Mamajek et al. 2010, AJ 139, 919', url: 'https://arxiv.org/abs/0911.5028', members: 'King et al. 2003, AJ 125, 1980' });
/** Three numbers of 3 sigma: chi^2 with 3 degrees of freedom, probability 0.27 %. */
export const CHI2_3SIGMA = 14.16;
/** How a velocity compares with the group: { diff (km/s), chi2, together }. */
export function againstGroup(v, C, group = UMA_GROUP) {
  const d = v.map((x, i) => x - group.uvw[i]); const I = invert(C.map((r, i) => r.map((x, j) => x + (i === j ? group.error[i] ** 2 + group.spread ** 2 : 0)))); const chi2 = d.reduce((s, x, i) => s + x * (I[i][0] * d[0] + I[i][1] * d[1] + I[i][2] * d[2]), 0);
  return { diff: Math.hypot(...d), chi2, together: chi2 < CHI2_3SIGMA };
}

function main() {
  const match = read('tmp', 'cos-v2-16', 'match.json'); const index = read('tmp', 'cos-v2-06', 'index.json'); const M = index.matrixIcrsToGalactic; const report = read('tmp', 'cos-v2-13', 'map-report.json'); const problems = []; const byPlace = [];
  // ---- the points of the background, in the order the page has them (pack-loading.mjs: by G)
  const bg = read('tmp', 'cos-v2-13', 'background', 'background.json'); const b = fs.readFileSync(at('tmp', 'cos-v2-13', 'background', bg.bright.file)); const N = bg.bright.count; const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 28));
  const order = Array.from({ length: N }, (_, i) => i).sort((x, y) => f[x * 7 + 3] - f[y * 7 + 3]); const pointOf = new Map(); const key = (v) => v.map((x) => Math.fround(x)).join(','); order.forEach((i, p) => { const k = key([f[i * 7], f[i * 7 + 1], f[i * 7 + 2], f[i * 7 + 3]]); if (pointOf.has(k)) throw new Error('two points at one place'); pointOf.set(k, p); });
  const wanted = new Set(match.stars.map((s) => s.dr4).filter(Boolean)); const rows = new Map(); const raw = at('tmp', 'cos-v2-11', 'raw'); for (const n of fs.readdirSync(raw)) if (/^(bright|mid)-G/.test(n)) for (const r of JSON.parse(fs.readFileSync(path.join(raw, n), 'utf8')).rows) if (wanted.has(r.source_id)) rows.set(r.source_id, r);
  const lost = new Map(report.hipMissing.map((h) => [h.hip, h])); const others = new Map(index.nonGaia.filter((e) => e.hip).map((e) => [String(e.hip), e])); const xhip = new Map(readVizier(fs.readFileSync(at('tmp', 'cos-v2-16', 'cat', 'xhip.tsv'), 'utf8')).map((r) => [r.HIP, r]));
  // the light of a star the published lists do not link to DR4 (22): the points of the background at its Hipparcos place, moved to 2017.5 by its proper motion. For the light only, never for a distance.
  const PLACE_ARCSEC = 2; const hipList = new Map(read('tmp', 'cos-v2-11', 'raw', 'hip-list-Hp6.json').rows.map((r) => [r.hip, r])); const pointNo = new Int32Array(N); order.forEach((i, p) => { pointNo[i] = p; });
  function pointsAt(hip) { const h = hipList.get(hip); if (!h) return []; const dt = 2017.5 - 1991.25; const dec = Number(h.dec) + (Number(h.pm_de) * dt) / 3.6e6; const ra = Number(h.ra) + (Number(h.pm_ra) * dt) / 3.6e6 / Math.cos(Number(h.dec) * RAD); const u = raDecToGalactic(M, ra, dec); const out = [];
    for (let i = 0; i < N; i += 1) { const d = Math.hypot(f[i * 7] - u[0], f[i * 7 + 1] - u[1], f[i * 7 + 2] - u[2]) / RAD * 3600; if (d < PLACE_ARCSEC && f[i * 7 + 3] < 7) out.push({ p: pointNo[i], g: f[i * 7 + 3], bpRp: Number.isNaN(f[i * 7 + 4]) ? null : f[i * 7 + 4], arcsec: d }); } return out.sort((x, y) => x.p - y.p).map((x) => ({ ...x, ra, dec })); }
  const iau = new Map(readStarNames(fs.readFileSync(at('tmp', 'cos01', 'source', 'iau-csn.txt'), 'utf8')).filter((n) => n.hip).map((n) => [n.hip, n.name])); const sources = []; const src = (t) => { if (!sources.includes(t)) sources.push(t); return sources.indexOf(t); };
  const hipRows = new Map(readVizier(fs.readFileSync(at('tmp', 'cos-v2-16', 'cat', 'hipmain.tsv'), 'utf8')).map((r) => [r.HIP, r]));
  const stars = match.stars.map((s) => {
    const row = s.dr4 ? rows.get(s.dr4) : null; const h = lost.get(s.hip); const o = others.get(s.hip); let from = null; let point = null; const look = (e, how) => { const p = pointOf.get(key([...raDecToGalactic(M, e.ra, e.dec), e.g])); if (p !== undefined && point === null) { point = [p]; from = { ...e, how }; } };
    if (o) look({ ra: o.raJ2000, dec: o.decJ2000, g: o.gMag, bpRp: null }, 'converted'); if (row) { const c = (x) => num(row[x]); look({ ra: c('ra'), dec: c('dec'), g: c('phot_g_mean_mag'), bpRp: c('phot_bp_mean_mag') === null || c('phot_rp_mean_mag') === null ? null : c('phot_bp_mean_mag') - c('phot_rp_mean_mag') }, 'gaia'); }
    if (h) look({ ra: h.ra, dec: h.dec, g: h.g, bpRp: null }, 'reconstructed');
    if (point === null && !s.dr4) { const l = pointsAt(s.hip); if (l.length) { point = l.map((x) => x.p); from = { ra: l[0].ra, dec: l[0].dec, g: -2.5 * Math.log10(l.reduce((t, x) => t + 10 ** (-0.4 * x.g), 0)), bpRp: l.length === 1 ? l[0].bpRp : null, how: 'place' }; byPlace.push({ hr: s.hr, hip: s.hip, name: s.bscName, points: l.map(({ g, arcsec }) => ({ g: Number(g.toFixed(2)), arcsec: Number(arcsec.toFixed(2)) })) }); } }
    if (point === null) problems.push({ hr: s.hr, hip: s.hip, name: s.bscName, k: s.k, dr4: s.dr4, row: Boolean(row) });
    const m = hipRows.get(s.hip); const place = from ?? { ra: num(m.RAICRS), dec: num(m.DEICRS), g: null, bpRp: null, how: 'none' }; const x = xhip.get(s.hip); const names = designations(s.bscName); const iauName = iau.get(s.hip) ?? null;
    const relative = (p) => (p ? [p.parallax, p.error] : null); const other = s.used.source.startsWith('Gaia') ? relative(s.hipparcos) : relative(s.gaia);
    return { hr: s.hr, hip: s.hip === null ? null : Number(s.hip), name: iauName ?? names[0] ?? `HR ${s.hr}`, iau: Boolean(iauName) || IAU_UNMARKED.includes(names[0]) ? 1 : 0, also: [...(iauName ? names : names.slice(1)), `HR ${s.hr}`], k: s.k, p: point, ra: place.ra, dec: place.dec, plx: s.used.parallax, e: Number(s.used.error.toPrecision(7)), ...(s.used.pr ? { pr: s.used.pr } : {}), src: src(s.used.source), g: place.g, how: place.how, bpRp: place.bpRp, bV: s.bV ?? null, v: s.v ?? s.vBsc,
      rv: x && num(x.RV) !== null ? [num(x.RV), num(x.e_RV)] : null, gaia: s.dr4 ?? null, other: other && s.sigma > 3 ? [...other, Number(s.sigma.toFixed(1))] : null, pair: s.pair ? 1 : 0 };
  });
  const at_ = new Map(stars.map((s, i) => [s.hr, i])); const abbrs = [...new Set(match.lines.map((l) => l.abbr))]; for (const a of abbrs) if (!NAMES[a]) throw new Error(`no name for ${a}`); if (abbrs.length !== 88 || Object.keys(NAMES).length !== 88) throw new Error('not 88 constellations');
  const constellations = abbrs.map((abbr) => ({ abbr, name: NAMES[abbr][0], english: NAMES[abbr][1], lines: match.lines.filter((l) => l.abbr === abbr).map((l) => l.hr.map((h) => at_.get(h))) })).sort((x, y) => x.name.localeCompare(y.name, 'en'));

  // ---- Ursa Major: which stars of the figure move together
  const byHr = new Map(match.stars.map((s) => [s.hr, s])); const uma = constellations.find((c) => c.abbr === 'UMa'); const moves = [...new Set(uma.lines.flat())].map((i) => {
    const s = stars[i]; const full = byHr.get(s.hr); const x = xhip.get(String(s.hip)); const gaia = sources[s.src].startsWith('Gaia') && full.pm.gaia; const pm = gaia ? full.pm.gaia : full.pm.hipparcos;
    if (!pm || !x || num(x.RV) === null || !(num(x.e_RV) > 0)) return { hr: s.hr, name: s.name, i, together: null, why: !pm ? 'no proper motion in the sources used' : 'no radial velocity with an error in XHIP' };
    const v = { ra: s.ra, dec: s.dec, plx: s.plx, pmra: pm[0], pmdec: pm[2], rv: num(x.RV) }; const C = velocityCovariance(v, { plx: s.e, pmra: pm[1], pmdec: pm[3], rv: num(x.e_RV) }, M); const u = velocityOf(v, M); const g = againstGroup(u, C);
    return { hr: s.hr, name: s.name, i, distPc: intervalOf(s).dist50, uvw: u, error: C.map((r, k) => Math.sqrt(r[k])), ...g, pmFrom: gaia ? 'Gaia DR4' : 'Hipparcos', rv: [num(x.RV), num(x.e_RV)], rvGaia: full.pm.rvGaia };
  });
  uma.moves = { source: UMA_GROUP.source, url: UMA_GROUP.url, together: moves.filter((m) => m.together).map((m) => m.i), apart: moves.filter((m) => m.together === false).map((m) => m.i), unknown: moves.filter((m) => m.together === null).map((m) => m.i) };

  const data = { format: CONSTELLATIONS_FORMAT, builtAt: match.at, levelsBuiltAt: index.builtAt, points: N, reconstructedRms: report.hipFit.g.rms, sources, lines: { by: 'Marc van der Sluys, ConstellationLines', licence: 'CC BY 4.0', commit: LINES_COMMIT, sha256: LINES_SHA256 }, stars, constellations };
  const body = Buffer.from(JSON.stringify(data)); const gz = zlib.gzipSync(body, { level: 9 }); const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16); const out = at('tmp', 'cos-v2-16', 'data'); fs.mkdirSync(out, { recursive: true }); const file = `constellations.${hash}.gz.bin`;
  for (const n of fs.readdirSync(out)) if (/^constellations\.[0-9a-f]{16}\.gz\.bin$/.test(n) && n !== file) fs.unlinkSync(path.join(out, n)); // of an earlier run of this tool
  fs.writeFileSync(path.join(out, file), gz); fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify({ format: FILES_FORMAT, build: hash, files: { 'constellations.json': { file, bytes: gz.length, raw: body.length } } }));

  const table = constellations.map((c) => { const l = [...new Set(c.lines.flat())].map((i) => ({ ...stars[i], ...intervalOf(stars[i]) })); const closed = l.filter((s) => !s.open).sort((x, y) => x.dist50 - y.dist50); return { abbr: c.abbr, name: c.name, stars: l.length, nearest: closed[0], farthest: closed.at(-1), beyond300: closed.filter((s) => s.dist50 > 300).length, poor: l.filter((s) => s.e / s.plx > 0.2).map((s) => s.name) }; });
  fs.writeFileSync(at('tmp', 'cos-v2-16', 'report.json'), JSON.stringify({ table, moves, problems, byPlace }, null, 1)); console.log(`${body.length} bytes, ${gz.length} compressed; without a point: ${JSON.stringify(problems)}`); console.log(`light by place: ${byPlace.length} ${JSON.stringify(byPlace)}`); console.log(sources);
  for (const m of moves) console.log(m.name.padEnd(12), m.together, m.uvw ? `${m.distPc.toFixed(1)} pc  ${m.uvw.map((x, i) => `${x.toFixed(1)}±${m.error[i].toFixed(1)}`).join(' ')}  diff ${m.diff.toFixed(1)} chi2 ${m.chi2.toFixed(1)} ${m.pmFrom} rv ${m.rv} rvGaia ${m.rvGaia}` : m.why);
  for (const a of ['Ori', 'UMa', 'Cas', 'Cyg', 'Sco', 'Cru']) { const t = table.find((x) => x.abbr === a); const s = (x) => `${x.name} ${x.dist50.toFixed(1)} (${x.dist16.toFixed(1)}–${x.dist84.toFixed(1)})`; console.log(a, t.stars, s(t.nearest), s(t.farthest), t.beyond300, t.poor); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
