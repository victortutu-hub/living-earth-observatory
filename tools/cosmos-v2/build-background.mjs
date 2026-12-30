// COS-V2-11: builds the background of Living Cosmos v2 (NOT DEPLOYED; explicitly invoked) from the answers of the archive kept by
// tools/cosmos-flux-map.mjs (tmp/cos-v2-11/raw) and the level set of the app (tmp/cos-v2-06: records and tiles-check.bin, the
// source_id of every star). Writes tmp/cos-v2-13/background/ (background.json, faint.bin, bright.bin; format /3, COS-V2-13:
// with the sums of the squares of the fluxes, for the smoothing: src/cosmos-v2/engine/smooth.js) and tmp/cos-v2-13/map-report.json. It needs
// the answers of tools/cosmos-v2/fetch-extras.mjs --part flux2 and the published G of the stars (build-star-raw.mjs).
//
// The total sky (seen from the Sun, as Gaia DR4 measured it):
//   faint   per cell (HEALPix level 8): the sums of the archive over the sources with G >= 7.06 or without G;
//   bright  every DR4 source with G < 7.06, one by one;
//   + the 87 stars of the app not from Gaia (Hipparcos, Kervella et al. 2016, the GCNS missing list), with their G of the set; a DR4
//     counterpart of one of them (a source near its place, of similar G, without a usable parallax) is taken out, so it is not counted
//     twice;
//   + the Hipparcos stars brighter than Hp 7.5 that DR4 does not have (no DR4 source within 120 arcsec of similar brightness, even
//     at the place moved by the proper motion): G, BP and RP from Hp by a fit to the Hipparcos stars DR4 does have (a reconstruction,
//     said so).
// The stars drawn one by one: those of the level set, each in the tier of its distance from the Sun (tiers.js, as the shader). A faint
// one is summed in the cell of its source_id (the same cell as the archive's); a bright one is marked with its tier in the bright list.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVEL, NSIDE, CELLS, BRIGHT_G, POINT_G, CONE_ARCSEC, CONE_DG, HIP_HP, num, parseCsv } from '../cosmos-flux-map.mjs';
import { BACKGROUND_FORMAT, cellOfRaDec, cellOfSourceId, fluxOfMag, raDecToGalactic, subtract, brightInBackground, decodeSquares, encodeSquares, starsLeft } from '../../src/cosmos-v2/engine/background.js';
import { keptRanges } from './fetch-extras.mjs';
import { RAW_BYTES } from '../../src/cosmos-v2/engine/star-raw.js';
import { RECORD_BYTES, recordAt } from '../../src/cosmos-v2/engine/levels.js';
import { BYTE, decodeCoord, decodeLinear } from '../../src/cosmos-v2/engine/tiles.js';
import { TIERS_PC, tierOfDistance } from '../../src/cosmos-v2/engine/tiers.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'cos-v2-13');
const RAW = path.join(ROOT, 'tmp', 'cos-v2-11', 'raw');
const LV = path.join(ROOT, 'tmp', 'cos-v2-06');
const BG = path.join(OUT, 'background');
const NT = TIERS_PC.length;
export const SOURCE = Object.freeze({ gaia: 0, nonGaia: 1, hipparcos: 2 });
/** A DR4 source this near a star of the app not from Gaia (and of similar G) is that star or one of its components. */
export const COMPONENT_ARCSEC = 15;
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const readRaw = (key) => JSON.parse(fs.readFileSync(path.join(RAW, `${key}.json`), 'utf8'));

/** Least squares polynomial of degree 2: y = c0 + c1 x + c2 x^2. */
function fit2(xs, ys) {
  const S = Array.from({ length: 5 }, (_, p) => xs.reduce((s, x) => s + x ** p, 0)); const T = Array.from({ length: 3 }, (_, p) => xs.reduce((s, x, i) => s + ys[i] * x ** p, 0));
  const A = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]]; const b = T.slice();
  for (let i = 0; i < 3; i += 1) { for (let j = i + 1; j < 3; j += 1) { const f = A[j][i] / A[i][i]; for (let k = i; k < 3; k += 1) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; } }
  const c = [0, 0, 0]; for (let i = 2; i >= 0; i -= 1) { let s = b[i]; for (let k = i + 1; k < 3; k += 1) s -= A[i][k] * c[k]; c[i] = s / A[i][i]; }
  const res = xs.map((x, i) => ys[i] - (c[0] + c[1] * x + c[2] * x * x)); const rms = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / res.length);
  return { c, rms, n: xs.length };
}
const poly = (f, x) => f.c[0] + f.c[1] * x + f.c[2] * x * x;

async function main() {
  const t0 = Date.now(); const log = (s) => console.log(s);
  const index = JSON.parse(fs.readFileSync(path.join(LV, 'index.json'), 'utf8')); const M = index.matrixIcrsToGalactic;
  // the time the archive took, from the kept answers (a run reuses what is kept: its own log says only what it asked)
  const rawFiles = fs.readdirSync(RAW); const secondsOf = (p) => rawFiles.filter((f) => f.startsWith(p)).reduce((s, f) => s + (JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')).seconds ?? 0), 0);
  const harvest = { faintSeconds: secondsOf('faint-'), brightSeconds: secondsOf('bright-'), conesSeconds: secondsOf('cone-') - secondsOf('cone-hip-'), hipSeconds: secondsOf('hip-'), hipJobs: rawFiles.filter((f) => f.startsWith('hip-')).length, extraCones: rawFiles.filter((f) => f.startsWith('cone-hip-')).length };

  // ---- The faint map: the answers of every source_id range, summed (a cell may lie across two ranges).
  const C = { n: new Float64Array(CELLS), ng: new Float64Array(CELLS), fg: new Float64Array(CELLS), fbp: new Float64Array(CELLS), frp: new Float64Array(CELLS) };
  const faintFiles = fs.readdirSync(RAW).filter((f) => f.startsWith(`faint-L${LEVEL}-`));
  const ranges = faintFiles.map((f) => f.slice(`faint-L${LEVEL}-`.length, -5).split('-').map(BigInt)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (let i = 1; i < ranges.length; i += 1) if (ranges[i][0] !== ranges[i - 1][1]) throw new Error(`the source_id ranges leave a gap or overlap at ${ranges[i][0]}`);
  if (ranges[0][0] !== 0n || ranges[ranges.length - 1][1] < 6917529027641081856n) throw new Error('the source_id ranges do not cover the sky');
  let jobs = 0; let jobSeconds = 0; let slowest = 0;
  for (const f of faintFiles) {
    const k = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')); jobs += 1; jobSeconds += k.seconds; slowest = Math.max(slowest, k.seconds);
    for (const r of k.rows) { const h = Number(r.h); for (const key of Object.keys(C)) C[key][h] += num(r[key]) ?? 0; }
  }
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  log(`faint: ${jobs} jobs, ${sum(C.n)} sources (${sum(C.ng)} with G)`);

  // ---- Zero points of DR4 (mag + 2.5 log10 flux, the median over the bright stars).
  const bright = readRaw(`bright-G${BRIGHT_G}`).rows;
  const zp = { g: median(bright.filter((r) => num(r.phot_g_mean_flux) > 0).map((r) => num(r.phot_g_mean_mag) + 2.5 * Math.log10(num(r.phot_g_mean_flux)))), bp: median(bright.filter((r) => num(r.phot_bp_mean_flux) > 0).map((r) => num(r.phot_bp_mean_mag) + 2.5 * Math.log10(num(r.phot_bp_mean_flux)))), rp: median(bright.filter((r) => num(r.phot_rp_mean_flux) > 0).map((r) => num(r.phot_rp_mean_mag) + 2.5 * Math.log10(num(r.phot_rp_mean_flux)))) };

  // ---- The bright list.
  const list = []; const byId = new Map();
  for (const r of bright) {
    const g = num(r.phot_g_mean_mag); const e = { id: r.source_id, ra: num(r.ra), dec: num(r.dec), g, flux: num(r.phot_g_mean_flux), fbp: num(r.phot_bp_mean_flux) ?? 0, frp: num(r.phot_rp_mean_flux) ?? 0, bpRp: num(r.phot_bp_mean_mag) !== null && num(r.phot_rp_mean_mag) !== null ? num(r.phot_bp_mean_mag) - num(r.phot_rp_mean_mag) : null, bV: null, tier: 255, source: SOURCE.gaia, cell: cellOfSourceId(r.source_id, LEVEL) };
    list.push(e); byId.set(r.source_id, e);
  }
  // the stars of G BRIGHT_G .. POINT_G: points of the background too, taken out of the cell of their source_id (the archive summed them there)
  const pointEntry = (r) => ({ id: r.source_id, ra: num(r.ra), dec: num(r.dec), g: num(r.phot_g_mean_mag), flux: num(r.phot_g_mean_flux), fbp: num(r.phot_bp_mean_flux) ?? 0, frp: num(r.phot_rp_mean_flux) ?? 0, bpRp: num(r.phot_bp_mean_mag) !== null && num(r.phot_rp_mean_mag) !== null ? num(r.phot_bp_mean_mag) - num(r.phot_rp_mean_mag) : null, bV: null, tier: 255, source: SOURCE.gaia, cell: cellOfSourceId(r.source_id, LEVEL) });
  const midFiles = rawFiles.filter((f) => f.startsWith(`mid-G${POINT_G}-`)); let midRows = 0; const midRanges = midFiles.map((f) => f.slice(`mid-G${POINT_G}-`.length, -5).split('-').map(BigInt)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (let i = 1; i < midRanges.length; i += 1) if (midRanges[i][0] !== midRanges[i - 1][1]) throw new Error(`the mid ranges leave a gap or overlap at ${midRanges[i][0]}`);
  for (const f of midFiles) for (const r of JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')).rows) {
    const e = pointEntry(r); if (byId.has(e.id)) throw new Error(`${e.id} twice`); list.push(e); byId.set(e.id, e); midRows += 1;
    const h = e.cell; C.fg[h] -= e.flux; C.fbp[h] -= e.fbp; C.frp[h] -= e.frp; C.n[h] -= 1; C.ng[h] -= 1;
  }
  // the cell from the place agrees with the one of the source_id (a check of ang2pixNest; a star near an edge may differ)
  const placeCellAgrees = list.filter((e) => cellOfRaDec(NSIDE, e.ra, e.dec) === e.cell).length; const placeCellOf = list.length; // every DR4 point (G < POINT_G)

  // ---- COS-V2-13: the sums of squares of the light of the cells (asked for G >= POINT_G, so what is left in C.fg now), checked against its sums.
  const sq = new Float64Array(CELLS); const sums = new Float64Array(CELLS);
  for (const f of keptRanges('flux2')) for (const r of parseCsv(fs.readFileSync(f, 'utf8'))) { const h = Number(r.h); sq[h] += num(r.f2) ?? 0; sums[h] += num(r.f) ?? 0; }
  { const [a, b] = [sum(sums), sum(C.fg)]; if (Math.abs(a / b - 1) > 1e-6) throw new Error(`the squares were asked over other stars than the light of the cells: ${a} against ${b}`); }

  // ---- The 87 stars not from Gaia and their DR4 counterparts.
  const counterparts = []; const used = new Set(); const corrections = [];
  const ng = index.nonGaia.map((e) => ({ e, cands: readRaw(`cone-${e.key.replace(/[^A-Za-z0-9]+/g, '_')}`).rows.map((r) => ({ id: r.source_id, g: num(r.phot_g_mean_mag), sep: num(r.sep), flux: num(r.phot_g_mean_flux), fbp: num(r.phot_bp_mean_flux) ?? 0, frp: num(r.phot_rp_mean_flux) ?? 0, parallax: num(r.parallax) })).filter((c) => c.g !== null && e.gMag !== null && Math.abs(c.g - e.gMag) < CONE_DG).sort((a, b) => a.sep - b.sep) }));
  ng.sort((a, b) => (a.cands[0]?.sep ?? 1e9) - (b.cands[0]?.sep ?? 1e9));
  // every DR4 source of the cone within COMPONENT_ARCSEC and of similar G is the star itself or one of its components (29 of the 87
  // have the light of their components together, cosmos-meta.json hipparcos.combinedLight; DR4 often has two components): all are
  // taken out, the star of the app stands for them (its G). The nearest-only rule left a second component counted twice.
  for (const { e, cands } of ng) {
    const taken = cands.filter((x) => x.sep < COMPONENT_ARCSEC && !used.has(x.id)); for (const c of taken) used.add(c.id);
    const appFlux = e.gMag === null ? 0 : fluxOfMag(e.gMag, zp.g); const removed = taken.reduce((s2, c) => s2 + c.flux, 0);
    counterparts.push({ key: e.key, hip: e.hip ?? null, gApp: e.gMag, removed: taken.map((c) => ({ id: c.id, g: c.g, sep: Number(c.sep.toFixed(2)), parallax: c.parallax, bright: c.g < BRIGHT_G })), removedOverApp: appFlux > 0 ? removed / appFlux : 0, candidates: cands.length });
    for (const c of taken) {
      const b = byId.get(c.id); if (b) { list.splice(list.indexOf(b), 1); byId.delete(c.id); }
      else { const h = cellOfSourceId(c.id, LEVEL); C.fg[h] -= c.flux; C.fbp[h] -= c.fbp; C.frp[h] -= c.frp; C.n[h] -= 1; C.ng[h] -= 1; sq[h] = Math.max(0, sq[h] - c.flux ** 2); corrections.push({ key: e.key, cell: h }); }
    }
    // COS-V2-19: no magnitude known (3 of them: Mira, mu Ori B, gam02 Leo): no light. Before, the missing number became G 0: three bright stars that are not there
    if (e.gMag === null) { counterparts.at(-1).noMagnitude = true; continue; }
    const nge = { id: null, key: e.key, ra: e.raJ2000, dec: e.decJ2000, g: e.gMag, flux: fluxOfMag(e.gMag, zp.g), fbp: 0, frp: 0, bpRp: null, bV: e.bV ?? null, tier: 255, source: SOURCE.nonGaia, cell: cellOfRaDec(NSIDE, e.raJ2000, e.decJ2000), block: e.block, index: e.index };
    list.push(nge);
  }

  // ---- Hipparcos stars DR4 lacks: each Hipparcos star (Hp < HIP_HP) is moved to 2016 by its proper motion and matched here against
  // the DR4 bright list (within CONE_ARCSEC, |G - Hp| < CONE_DG); one without a match is a star Gaia lacks (unless it is one of the 87).
  let hipMissing = []; let hipFit = null; let hipNote = null; let hipStats = null;
  const hipFile = rawFiles.find((f) => f.startsWith(`hip-list-Hp${HIP_HP}`));
  if (!hipFile) hipNote = 'no kept Hipparcos list';
  else {
    const hipRows = JSON.parse(fs.readFileSync(path.join(RAW, hipFile), 'utf8')).rows;
    const ours = new Set(index.nonGaia.map((e) => String(e.hip ?? '')).filter((h) => h && h !== 'null'));
    const RAD = Math.PI / 180; const cosSep = Math.cos((CONE_ARCSEC / 3600) * RAD);
    const unit = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
    const gaiaAll = bright.map((r) => ({ id: r.source_id, u: unit(num(r.ra), num(r.dec)), g: num(r.phot_g_mean_mag), bp: num(r.phot_bp_mean_mag), rp: num(r.phot_rp_mean_mag), dec: num(r.dec) }));
    const band = new Map(); for (const x of gaiaAll) { const k = Math.floor(x.dec); if (!band.has(k)) band.set(k, []); band.get(k).push(x); }
    const pairs = [];
    for (const r of hipRows) {
      const dec0 = num(r.dec); const ra0 = num(r.ra); const pmra = num(r.pm_ra) ?? 0; const pmde = num(r.pm_de) ?? 0; const hp = num(r.hp_mag);
      const dt = 2016 - 1991.25; const dec = dec0 + (pmde * dt) / 3.6e6; const ra = ra0 + (pmra * dt) / 3.6e6 / Math.cos(dec0 * RAD);
      const u = unit(ra, dec); let best = null;
      for (let k = Math.floor(dec) - 1; k <= Math.floor(dec) + 1; k += 1) for (const x of band.get(k) ?? []) {
        const c = u[0] * x.u[0] + u[1] * x.u[1] + u[2] * x.u[2]; if (c < cosSep || x.g === null || Math.abs(x.g - hp) >= CONE_DG) continue;
        if (!best || c > best.c) best = { x, c };
      }
      pairs.push({ r, hp, best, ra, dec });
    }
    const matched = pairs.filter((p) => p.best); const lacking = pairs.filter((p) => !p.best && !ours.has(String(p.r.hip)));
    const fitPts = matched.filter((p) => num(p.r.v_i) !== null && p.best.x.bp !== null && p.best.x.rp !== null && p.best.x.g > 3.5);
    const vi = fitPts.map((p) => num(p.r.v_i));
    hipFit = { g: fit2(vi, fitPts.map((p) => p.best.x.g - p.hp)), bp: fit2(vi, fitPts.map((p) => p.best.x.bp - p.hp)), rp: fit2(vi, fitPts.map((p) => p.best.x.rp - p.hp)), range: [Math.min(...vi), Math.max(...vi)], from: 'Hipparcos stars with a DR4 counterpart of G > 3.5' };
    hipStats = { asked: hipRows.length, matched: matched.length, lacking: lacking.length, lackingAmongThe87: pairs.filter((p) => !p.best && ours.has(String(p.r.hip))).length, matchedAmongThe87: pairs.filter((p) => p.best && ours.has(String(p.r.hip))).length };
    hipMissing = lacking.map((p) => {
      const v = num(p.r.v_i); const vv = v === null ? 0.5 : Math.min(hipFit.range[1], Math.max(hipFit.range[0], v));
      const g = p.hp + poly(hipFit.g, vv); const bp = p.hp + poly(hipFit.bp, vv); const rp = p.hp + poly(hipFit.rp, vv);
      return { hip: p.r.hip, ra: num(p.r.ra), dec: num(p.r.dec), hp: p.hp, vI: v, bV: num(p.r.b_v), plx: num(p.r.plx), g, bpRp: bp - rp };
    }).sort((x, y) => x.g - y.g);
    for (const h of hipMissing) list.push({ id: null, hip: h.hip, ra: h.ra, dec: h.dec, g: h.g, flux: fluxOfMag(h.g, zp.g), fbp: 0, frp: 0, bpRp: h.bpRp, bV: h.bV, tier: 255, source: SOURCE.hipparcos, cell: cellOfRaDec(NSIDE, h.ra, h.dec) });
  }

  // ---- The stars of the level set, per tier.
  const tierF = Array.from({ length: NT }, () => new Float64Array(CELLS)); const tierSq = Array.from({ length: NT }, () => new Float64Array(CELLS));
  const published = fs.readFileSync(path.join(OUT, 'star-raw', 'star-raw.bin')); if (published.length !== index.counts.stars * RAW_BYTES) throw new Error('star-raw.bin: made for another level set');
  const ids = fs.readFileSync(path.join(LV, 'tiles-check.bin')); const idView = new DataView(ids.buffer, ids.byteOffset, ids.byteLength);
  if (ids.byteLength !== index.counts.stars * 9) throw new Error(`tiles-check.bin: ${ids.byteLength} bytes for ${index.counts.stars} stars (8 for the source_id, then 1 per star)`);
  const ngByPlace = new Map(list.filter((e) => e.source === SOURCE.nonGaia).map((e) => [`${e.block}:${e.index}`, e]));
  const packs = new Map(); const packOf = (b) => { const f = index.packs[b.pack].file; if (!packs.has(f)) { packs.clear(); packs.set(f, fs.readFileSync(path.join(LV, f))); } return packs.get(f); };
  const stats = { stars: 0, noG: 0, faint: 0, bright: 0, nonGaia: 0, brightNotInList: 0, perTier: TIERS_PC.map(() => ({ stars: 0, flux: 0 })) };
  let k = 0;
  for (let b = 0; b < index.blocks.length; b += 1) {
    const blk = index.blocks[b]; const bytes = packOf(blk).subarray(blk.starsOffset, blk.starsOffset + blk.count * RECORD_BYTES);
    for (let i = 0; i < blk.count; i += 1, k += 1) {
      const [x, y, z, , m] = recordAt(bytes, i); stats.stars += 1;
      const px = Math.fround(decodeCoord(x, blk.center[0], blk.half)); const py = Math.fround(decodeCoord(y, blk.center[1], blk.half)); const pz = Math.fround(decodeCoord(z, blk.center[2], blk.half));
      const d = Math.fround(Math.hypot(px, py, pz)); const t = tierOfDistance(d);
      const absG = decodeLinear(m, BYTE.absG);
      if (absG === null) { stats.noG += 1; continue; } // not drawn (lod.js certainty: no light without a magnitude)
      const g = absG + 5 * Math.log10(d) - 5; const flux = fluxOfMag(g, zp.g);
      const id = idView.getBigInt64(k * 8, true);
      stats.perTier[t].stars += 1; stats.perTier[t].flux += flux;
      if (id === 0n) { const e = ngByPlace.get(`${b}:${i}`); if (!e) throw new Error(`star ${k}: no source_id and no entry not from Gaia`); e.tier = t; e.drawnFlux = flux; stats.nonGaia += 1; continue; }
      const s = id.toString(); const be = byId.get(s);
      if (be) { be.tier = t; be.drawnFlux = flux; stats.bright += 1; continue; }
      if (g < BRIGHT_G - 0.2) stats.brightNotInList += 1;
      const h = cellOfSourceId(id, LEVEL); tierF[t][h] += flux; stats.faint += 1; const pg = published.readFloatLE(k * RAW_BYTES + 28); tierSq[t][h] += fluxOfMag(Number.isNaN(pg) ? g : pg, zp.g) ** 2; // its published G: the squares are to cancel, the drawn 0.1 mag steps would leave 9 % of a bright star
    }
  }
  log(`level set: ${JSON.stringify(stats)}`);

  // ---- Totals and the conservation over every combination of tiers.
  const totF = new Float64Array(CELLS); const bpRp = new Float32Array(CELLS);
  for (let c = 0; c < CELLS; c += 1) { totF[c] = C.fg[c]; bpRp[c] = C.fbp[c] > 0 && C.frp[c] > 0 ? -2.5 * Math.log10(C.fbp[c] / C.frp[c]) + zp.bp - zp.rp : Number.NaN; }
  const totalFlux = sum(totF) + list.reduce((s, e) => s + e.flux, 0);
  const combos = [];
  for (let mask = 0; mask < 2 ** NT; mask += 1) {
    const on = TIERS_PC.map((_, i) => Boolean(mask & (1 << i)));
    const f = subtract(totF, tierF, on);
    const bgBrightF = list.filter((e) => brightInBackground(e.tier, on)).reduce((s, e) => s + e.flux, 0);
    const drawnBrightF = list.filter((e) => !brightInBackground(e.tier, on)).reduce((s, e) => s + e.drawnFlux, 0);
    const drawnF = f.drawn + drawnBrightF; const bgF = f.sum + bgBrightF;
    combos.push({ on: TIERS_PC.filter((_, i) => on[i]), flux: { drawn: drawnF, background: bgF, total: totalFlux, error: (drawnF + bgF - totalFlux) / totalFlux, drawnShare: drawnF / totalFlux }, negative: { cells: f.negative, deficitShare: f.deficit / totalFlux, worstCellShare: f.worst } });
  }

  // ---- Level 7 from level 8 (the four children of a cell), for the report.
  const l7 = new Float64Array(CELLS / 4); for (let c = 0; c < CELLS; c += 1) l7[c >> 2] += totF[c];

  // ---- The files of the app.
  fs.mkdirSync(BG, { recursive: true });
  const cols = [Float32Array.from(totF), bpRp, ...tierF.map((a) => Float32Array.from(a))];
  const sqCols = [sq, ...tierSq].map((a) => Uint16Array.from(a, encodeSquares));
  const faintBuf = Buffer.concat([...cols, ...sqCols].map((a) => Buffer.from(a.buffer))); fs.writeFileSync(path.join(BG, 'faint.bin'), faintBuf);
  const N = list.length; const f32 = new Float32Array(N * 7); const u8 = new Uint8Array(N * 2);
  list.forEach((e, i) => { const v = raDecToGalactic(M, e.ra, e.dec); f32.set([v[0], v[1], v[2], e.g, e.bpRp ?? Number.NaN, e.bV ?? Number.NaN, e.flux], i * 7); u8[i * 2] = e.tier; u8[i * 2 + 1] = e.source; });
  const brightBuf = Buffer.concat([Buffer.from(f32.buffer), Buffer.from(u8.buffer)]); fs.writeFileSync(path.join(BG, 'bright.bin'), brightBuf);
  const meta = {
    format: BACKGROUND_FORMAT, builtAt: new Date().toISOString(), level: LEVEL, nside: NSIDE, cells: CELLS, tiersPc: TIERS_PC, brightG: POINT_G, archiveSplitG: BRIGHT_G, zeroPoints: zp,
    faint: { file: 'faint.bin', bytes: faintBuf.length, columns: ['flux', 'bpRp', ...TIERS_PC.map((p) => `flux${p}`)], type: 'Float32 LE, one column of `cells` values after the other', squares: ['fluxSq', ...TIERS_PC.map((p) => `fluxSq${p}`)], squaresType: 'then Uint16 LE columns: the sum of the squares of the fluxes, as encodeSquares of background.js (its logarithm)' },
    bright: { file: 'bright.bin', bytes: brightBuf.length, count: N, layout: 'Float32 LE x 7 per star [gx, gy, gz (galactic unit vector), G, BP-RP (NaN: none), B-V (NaN: none), G flux e-/s], then Uint8 x 2 per star [tier (255: never drawn one by one), source (0 Gaia DR4, 1 the app not from Gaia, 2 Hipparcos not in DR4)]' },
    sources: { archive: 'ESA Gaia Archive, TAP (gaiadr4.gaia_source, public.hipparcos_newreduction)', release: 'Gaia DR4', units: 'flux: e-/s in G (phot_g_mean_flux), seen from the Sun' },
    provenance: { faint: 'observed (Gaia DR4 G, BP, RP fluxes, summed per cell by the archive)', bright: 'observed (Gaia DR4, one by one)', nonGaia: 'observed (the G of the app: Hipparcos V and V-I, Kervella et al. 2016, the GCNS missing list)', hipparcos: 'reconstructed (Hipparcos Hp, with G and BP-RP from a fit to the Hipparcos stars DR4 has)' },
  };
  fs.writeFileSync(path.join(BG, 'background.json'), `${JSON.stringify(meta, null, 2)}\n`);

  // ---- The report.
  const quantiles = (on) => { const lit = TIERS_PC.map((_, i) => i).filter((i) => on[i]); const v = []; for (let c = 0; c < CELLS; c += 1) { const f = totF[c] - lit.reduce((s, i) => s + tierF[i][c], 0); if (f > 0) v.push(starsLeft(f, decodeSquares(encodeSquares(sq[c])), lit.reduce((s, i) => s + tierSq[i][c], 0))); } v.sort((a, b) => a - b); const q = (p) => v[Math.floor(p * (v.length - 1))]; return { p01: q(0.01), p10: q(0.1), p50: q(0.5), p90: q(0.9), p99: q(0.99), under400: v.filter((x) => x < 400).length / v.length }; };
  const starsBehindTheLight = { none: quantiles([false, false, false]), 100: quantiles([true, false, false]), all: quantiles([true, true, true]) }; log(`stars behind the light of a cell: ${JSON.stringify(starsBehindTheLight)}`);
  const brightSum = list.reduce((s, e) => s + e.flux, 0);
  const report = {
    at: new Date().toISOString(), seconds: (Date.now() - t0) / 1000, harvest,
    level: { L: LEVEL, nside: NSIDE, cells: CELLS, cellArcmin: Math.sqrt((4 * Math.PI) / CELLS) * (180 / Math.PI) * 60, cellDeg2: (4 * 180 * 180) / Math.PI / CELLS, level7Cells: CELLS / 4, level7Arcmin: Math.sqrt((4 * Math.PI) / (CELLS / 4)) * (180 / Math.PI) * 60 },
    faint: { jobs, jobSeconds, slowestJob: slowest, sources: sum(C.n), withG: sum(C.ng), flux: sum(C.fg), emptyCells: C.n.filter((v) => v === 0).length, level7SameTotal: Math.abs(sum(l7) - sum(totF)) / sum(totF) },
    points: { midRows, pointG: POINT_G, residualNegativeCells: { fg: C.fg.filter((v) => v < -1e-6 * 1e3).length } },
    bright: { gaia: list.filter((e) => e.source === SOURCE.gaia).length, nonGaia: list.filter((e) => e.source === SOURCE.nonGaia).length, hipparcos: list.filter((e) => e.source === SOURCE.hipparcos).length, flux: brightSum, placeCellAgrees, placeCellOf },
    total: { flux: totalFlux, gMag: zp.g - 2.5 * Math.log10(totalFlux), brightShare: brightSum / totalFlux },
    zeroPoints: zp, counterparts, faintCorrections: corrections, hipFit, hipStats, hipMissing, hipNote, levelSet: stats, combos,
    starsBehindTheLight, files: { faint: faintBuf.length, bright: brightBuf.length },
  };
  fs.writeFileSync(path.join(OUT, 'map-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  log(`total G flux ${totalFlux.toExponential(4)} e-/s (G = ${report.total.gMag.toFixed(3)}), bright share ${(report.total.brightShare * 100).toFixed(2)} %`);
  for (const c of combos) log(`  [${c.on.join('+') || 'none'}] flux error ${(c.flux.error * 100).toFixed(4)} %, negative cells ${c.negative.cells} (deficit ${(c.negative.deficitShare * 100).toFixed(4)} %)`);
  log(`done in ${report.seconds.toFixed(1)} s`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(err); process.exit(1); });
