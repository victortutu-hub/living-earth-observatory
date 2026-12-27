// COS-V2-13: the figures of the sheets "About this depth", computed from the data of the tiers and written to
// src/cosmos-v2/data/tier-facts.json (versioned, with the date). Nothing is written by hand: the counts, errors, velocities, dust and limits
// come from tmp/cos-v2-13/star-raw and tmp/cos-v2-06; the frame times and the bytes downloaded from the run of tools/cosmos-v2/run-prism.mjs
// --part tiertimes. tests/cos-v2-13-tiers.test.js computes them again. Local only, explicitly invoked.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAW_BYTES } from '../../src/cosmos-v2/engine/star-raw.js';
import { TIERS_PC } from '../../src/cosmos-v2/engine/tiers.js';
import { decodeAg } from '../../src/cosmos-v2/engine/dust.js';
import { RECORD_BYTES } from '../../src/cosmos-v2/engine/levels.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p);
export const FACTS_FORMAT = 'luminomorphism.cosmos-v2-tier-facts/1'; export const FACTS_FILE = at('src', 'cosmos-v2', 'data', 'tier-facts.json');
/** The limit in absolute magnitude: the stars near the plane (|z| < PLANE_PC) in the outer fifth of a tier, per cubic parsec, against those within REFERENCE_PC, by bins of BIN mag. */
export const PLANE_PC = 50; export const REFERENCE_PC = 25; export const BIN = 0.5; export const COMPLETE = 0.5; const M0 = -2; const BINS = 48;
/** The volume (pc^3) of the part of a sphere of radius r with |z| < h. */
export const slab = (r, h = PLANE_PC) => (h >= r ? (4 / 3) * Math.PI * r ** 3 : 2 * Math.PI * (r * r * h - h ** 3 / 3));
const median = (list) => { const a = Float64Array.from(list).sort(); const n = a.length; return n === 0 ? null : n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
const round = (v, digits) => (v === null ? null : Number(v.toPrecision(digits)));

/** The figures from the data alone (star-raw.bin, index.json and its packs). */
export function computeFacts(raw, index, readPack) {
  const n = index.counts.stars; const view = new DataView(raw.buffer, raw.byteOffset, raw.length); const matrix = index.matrixIcrsToGalactic[2];
  const tier = TIERS_PC.map(() => ({ stars: 0, rel: [], soft: 0, rv: 0, ag: [] })); const hist = TIERS_PC.map(() => new Float64Array(BINS)); const near = new Float64Array(BINS); let beyond = 0;
  // the A_G byte of every star, in the order of the set (engine/levels.js: a record ends with A_G and the flags)
  const dust = new Uint8Array(n); let k0 = 0;
  for (const b of index.blocks) { const pack = readPack(index.packs[b.pack].file); for (let i = 0; i < b.count; i += 1) dust[k0 + i] = pack[b.starsOffset + i * RECORD_BYTES + RECORD_BYTES - 2]; k0 += b.count; }
  for (let k = 0; k < n; k += 1) {
    const o = k * RAW_BYTES; const p = view.getFloat64(o + 16, true); const e = view.getFloat32(o + 24, true); const g = view.getFloat32(o + 28, true); const d = 1000 / p; const i = TIERS_PC.findIndex((pc) => d <= pc); if (i < 0) { beyond += 1; continue; }
    const t = tier[i]; t.stars += 1; if (!Number.isNaN(e)) { t.rel.push(e / p); if (e / p > 0.05) t.soft += 1; } if (!Number.isNaN(view.getFloat32(o + 36, true))) t.rv += 1; const ag = decodeAg(dust[k]); if (ag !== null) t.ag.push(ag);
    if (Number.isNaN(g)) continue; const bin = Math.floor((g + 5 * Math.log10(p) - 10 - M0) / BIN); if (bin < 0 || bin >= BINS) continue;
    const ra = (view.getFloat64(o, true) * Math.PI) / 180; const dec = (view.getFloat64(o + 8, true) * Math.PI) / 180; const z = d * (matrix[0] * Math.cos(dec) * Math.cos(ra) + matrix[1] * Math.cos(dec) * Math.sin(ra) + matrix[2] * Math.sin(dec)); if (Math.abs(z) >= PLANE_PC) continue;
    if (d <= REFERENCE_PC) near[bin] += 1; if (d > 0.8 * TIERS_PC[i]) hist[i][bin] += 1;
  }
  const reference = slab(REFERENCE_PC); const tiers = tier.map((t, i) => {
    const pc = TIERS_PC[i]; const volume = slab(pc) - slab(0.8 * pc); let limit = null;
    // from the brightest well-counted bin on: the last bin before the density falls under COMPLETE of that near the Sun
    for (let b = 0; b < BINS; b += 1) { if (near[b] < 20) continue; if ((hist[i][b] / volume) / (near[b] / reference) < COMPLETE) break; limit = M0 + (b + 1) * BIN; }
    return { pc, from: i ? TIERS_PC[i - 1] : 0, stars: t.stars, medianErrorPercent: round(100 * median(t.rel), 3), softPercent: round((100 * t.soft) / t.stars, 3), velocityPercent: round((100 * t.rv) / t.stars, 3), medianDustMag: round(median(t.ag), 2), faintestAbsG: limit, megabytes: round((t.stars * index.recordBytes) / 1e6, 3) };
  });
  return { tiers, beyond };
}
/** The figures of the data on this computer. */
export function factsHere() {
  const packs = new Map(); const readPack = (f) => { if (!packs.has(f)) packs.set(f, fs.readFileSync(at('tmp', 'cos-v2-06', f))); return packs.get(f); };
  return computeFacts(fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', 'star-raw.bin')), JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')), readPack);
}
function main() {
  const index = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')); const { tiers, beyond } = factsHere(); const run = at('tmp', 'cos-v2-13', 'run', 'tiertimes.json');
  const measured = fs.existsSync(run) ? JSON.parse(fs.readFileSync(run, 'utf8')) : null; if (!measured) console.log('no measured times yet: run-prism.mjs --part tiertimes');
  const out = { format: FACTS_FORMAT, note: 'COS-V2-13: the figures of the sheets "About this depth", written by tools/cosmos-v2/build-tier-facts.mjs from the data of the tiers; never edited by hand', builtAt: new Date().toISOString(), levelsBuiltAt: index.builtAt,
    how: { medianErrorPercent: 'median of parallax error / parallax', softPercent: 'stars with an error above 5 %, drawn soft', velocityPercent: 'stars with a radial velocity in Gaia DR4', medianDustMag: 'median A_G of the data (Edenhofer et al. 2024)', faintestAbsG: `the faintest absolute G (bins of ${BIN} mag) down to which the outer fifth of the tier, within ${PLANE_PC} pc of the plane, holds at least ${100 * COMPLETE} % of the stars per volume found within ${REFERENCE_PC} pc of the Sun`, megabytes: 'all the stars of the tier, as the page reads them', openMegabytes: 'read when the tier is switched on in the view of its whole sphere (measured)', frameMs: 'median frame with this tier and the nearer ones on, the camera moving (measured)' },
    measured: measured ? { at: measured.at, where: measured.where, browser: measured.browser } : null, starsBeyondTheTiers: beyond, tiers: tiers.map((t) => ({ ...t, openMegabytes: measured?.tiers[t.pc]?.openMegabytes ?? null, frameMs: measured?.tiers[t.pc]?.frameMs ?? null })) };
  fs.mkdirSync(path.dirname(FACTS_FILE), { recursive: true }); fs.writeFileSync(FACTS_FILE, `${JSON.stringify(out, null, 1)}\n`); console.log(JSON.stringify(out.tiers, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
