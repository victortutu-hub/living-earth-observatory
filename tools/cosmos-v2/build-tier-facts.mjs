// COS-V2-13: the figures of the sheets "About this depth", computed from the data of the tiers and written to
// src/cosmos-v2/data/tier-facts.json (versioned, with the date). Nothing is written by hand: the counts, errors, velocities, dust and limits
// come from tmp/cos-v2-13/star-raw and tmp/cos-v2-06; the frame times and the bytes downloaded from the run of tools/cosmos-v2/run-prism.mjs
// --part tiertimes. tests/cos-v2-13-tiers.test.js computes them again. Local only, explicitly invoked.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAW_BYTES } from '../../src/cosmos-v2/engine/star-raw.js';
import { TIERS_PC, tierOfDistance } from '../../src/cosmos-v2/engine/tiers.js';
import { decodeAg } from '../../src/cosmos-v2/engine/dust.js';
import { RECORD_BYTES } from '../../src/cosmos-v2/engine/levels.js';
import { readDistances } from './star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p);
export const FACTS_FORMAT = 'luminomorphism.cosmos-v2-tier-facts/2'; export const FACTS_FILE = at('src', 'cosmos-v2', 'data', 'tier-facts.json');
/** The limit in absolute magnitude: the stars near the plane (|z| < PLANE_PC) in the outer fifth of a tier, per cubic parsec, against those within REFERENCE_PC, by bins of BIN mag. */
export const PLANE_PC = 50; export const REFERENCE_PC = 25; export const BIN = 0.5; export const COMPLETE = 0.5; const M0 = -2; const BINS = 48;
/** The volume (pc^3) of the part of a sphere of radius r with |z| < h. */
export const slab = (r, h = PLANE_PC) => (h >= r ? (4 / 3) * Math.PI * r ** 3 : 2 * Math.PI * (r * r * h - h ** 3 / 3));
const median = (list) => { const a = Float64Array.from(list).sort(); const n = a.length; return n === 0 ? null : n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
const round = (v, digits) => (v === null ? null : Number(v.toPrecision(digits)));

/** The figures from the data alone (star-raw.bin, distance.bin, index.json and its packs; COS-V2-18: ids and D: the marks of distances.py; removedIds: the stars taken out; mirror: the false ones left, counted by the mirror). */
export function computeFacts(raw, dist, index, readPack, { ids, D, removedIds, mirror }) {
  const n = index.counts.stars; const view = new DataView(raw.buffer, raw.byteOffset, raw.length); const matrix = index.matrixIcrsToGalactic[2];
  const tier = TIERS_PC.map(() => ({ stars: 0, rel: [], soft: 0, rv: 0, ag: [], notJudged: 0, removed: 0 })); const hist = TIERS_PC.map(() => new Float64Array(BINS)); const near = new Float64Array(BINS); let beyond = 0;
  // the A_G byte of every star, in the order of the set (engine/levels.js: a record ends with A_G and the flags)
  const dust = new Uint8Array(n); let k0 = 0;
  for (const b of index.blocks) { const pack = readPack(index.packs[b.pack].file); for (let i = 0; i < b.count; i += 1) dust[k0 + i] = pack[b.starsOffset + i * RECORD_BYTES + RECORD_BYTES - 2]; k0 += b.count; }
  // the limits of the last tier are open (tiers.js): a star at 300 pc is in it
  const tierAt = (d) => (d > TIERS_PC.at(-1) * 1.000001 ? -1 : tierOfDistance(d)); let removedBeyond = 0;
  for (const id of removedIds) { const i = D.find(id); const t = i < 0 ? -1 : tierAt(D.med[i]); if (t < 0) removedBeyond += 1; else tier[t].removed += 1; }
  for (let k = 0; k < n; k += 1) {
    const o = k * RAW_BYTES; const e = view.getFloat32(o + 24, true); const g = view.getFloat32(o + 28, true); const [d, lo, hi] = [dist[3 * k], dist[3 * k + 1], dist[3 * k + 2]]; const i = tierAt(d); if (i < 0) { beyond += 1; continue; }
    const t = tier[i]; t.stars += 1; if (!Number.isNaN(e)) { const rel = (hi - lo) / (2 * d); t.rel.push(rel); if (rel > 0.05) t.soft += 1; } const mark = ids[k] === 0n ? 0 : D.doubtful[D.find(ids[k])]; if (mark === 255) t.notJudged += 1; if (!Number.isNaN(view.getFloat32(o + 36, true))) t.rv += 1; const ag = decodeAg(dust[k]); if (ag !== null) t.ag.push(ag);
    if (Number.isNaN(g)) continue; const bin = Math.floor((g + 5 - 5 * Math.log10(d) - M0) / BIN); if (bin < 0 || bin >= BINS) continue;
    const ra = (view.getFloat64(o, true) * Math.PI) / 180; const dec = (view.getFloat64(o + 8, true) * Math.PI) / 180; const z = d * (matrix[0] * Math.cos(dec) * Math.cos(ra) + matrix[1] * Math.cos(dec) * Math.sin(ra) + matrix[2] * Math.sin(dec)); if (Math.abs(z) >= PLANE_PC) continue;
    if (d <= REFERENCE_PC) near[bin] += 1; if (d > 0.8 * TIERS_PC[i]) hist[i][bin] += 1;
  }
  const reference = slab(REFERENCE_PC); const tiers = tier.map((t, i) => {
    const pc = TIERS_PC[i]; const volume = slab(pc) - slab(0.8 * pc); let limit = null;
    // from the brightest well-counted bin on: the last bin before the density falls under COMPLETE of that near the Sun
    for (let b = 0; b < BINS; b += 1) { if (near[b] < 20) continue; if ((hist[i][b] / volume) / (near[b] / reference) < COMPLETE) break; limit = M0 + (b + 1) * BIN; }
    return { pc, from: i ? TIERS_PC[i - 1] : 0, stars: t.stars, removed: t.removed, falseLeft: mirror[i].falseLeft, notJudged: t.notJudged, medianErrorPercent: round(100 * median(t.rel), 3), softPercent: round((100 * t.soft) / t.stars, 3), velocityPercent: round((100 * t.rv) / t.stars, 3), medianDustMag: round(median(t.ag), 2), faintestAbsG: limit, megabytes: round((t.stars * index.recordBytes) / 1e6, 3) };
  });
  return { tiers, beyond, removedBeyond };
}
/** The figures of the data on this computer. */
export function factsHere() {
  const packs = new Map(); const readPack = (f) => { if (!packs.has(f)) packs.set(f, fs.readFileSync(at('tmp', 'cos-v2-06', f))); return packs.get(f); };
  const index = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')); const big = (type, ...p) => { const b = fs.readFileSync(at(...p)); return new type(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % type.BYTES_PER_ELEMENT))); };
  const ids = big(BigInt64Array, 'tmp', 'cos-v2-06', 'tiles-check.bin').subarray(0, index.counts.stars); const mirror = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-18', 'report.json'), 'utf8')).mirror;
  return computeFacts(fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', 'star-raw.bin')), big(Float32Array, 'tmp', 'cos-v2-13', 'star-raw', 'distance.bin'), index, readPack, { ids, D: readDistances(), removedIds: big(BigInt64Array, 'tmp', 'cos-v2-13', 'star-raw', 'removed-ids.bin'), mirror });
}
function main() {
  const index = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')); const { tiers, beyond, removedBeyond } = factsHere(); const run = at('tmp', 'cos-v2-13', 'run', 'tiertimes.json');
  const measured = fs.existsSync(run) ? JSON.parse(fs.readFileSync(run, 'utf8')) : null; if (!measured) console.log('no measured times yet: run-prism.mjs --part tiertimes');
  const out = { format: FACTS_FORMAT, note: 'COS-V2-13: the figures of the sheets "About this depth", written by tools/cosmos-v2/build-tier-facts.mjs from the data of the tiers; never edited by hand', builtAt: new Date().toISOString(), levelsBuiltAt: index.builtAt,
    how: { medianErrorPercent: 'median of half the 68 % interval of the distance over the distance', removed: 'stars taken out for a doubtful distance (more likely false than true), by the distance their parallax would give', falseLeft: 'false ones still in it: the sources with a clearly negative parallax that the same criterion does not mark (the mirror)', notJudged: 'stars the mirror says nothing of (solutions of double stars, or a value missing)', softPercent: 'stars with an error above 5 %, drawn soft', velocityPercent: 'stars with a radial velocity in Gaia DR4', medianDustMag: 'median A_G of the data (Edenhofer et al. 2024)', faintestAbsG: `the faintest absolute G (bins of ${BIN} mag) down to which the outer fifth of the tier, within ${PLANE_PC} pc of the plane, holds at least ${100 * COMPLETE} % of the stars per volume found within ${REFERENCE_PC} pc of the Sun`, megabytes: 'all the stars of the tier, as the page reads them', openMegabytes: 'read when the tier is switched on in the view of its whole sphere (measured)', frameMs: 'median frame with this tier and the nearer ones on, the camera moving (measured)' },
    measured: measured ? { at: measured.at, where: measured.where, browser: measured.browser } : null, starsBeyondTheTiers: beyond, removedBeyondTheTiers: removedBeyond, tiers: tiers.map((t) => ({ ...t, openMegabytes: measured?.tiers[t.pc]?.openMegabytes ?? null, frameMs: measured?.tiers[t.pc]?.frameMs ?? null })) };
  fs.mkdirSync(path.dirname(FACTS_FILE), { recursive: true }); fs.writeFileSync(FACTS_FILE, `${JSON.stringify(out, null, 1)}\n`); console.log(JSON.stringify(out.tiers, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
