// COS-V2-13: writes tmp/cos-v2-13/star-raw/ (star-raw.bin, star-raw.json): the published values of every star of the level set
// (tmp/cos-v2-06), in its order (src/cosmos-v2/engine/star-raw.js), from the answers of the archive kept by COS-V2-03 (parallax, G, BP-RP)
// and COS-V2-13 (radial velocity), with the index of the star in the data of v1 (its names, planets, motion); and star-v1.bin: the velocity
// and the Gaia temperature of every star of v1, read from assets/cosmos/ (never changed). COS-V2-18: the values of the statistical distance;
// distance.bin (for the tools: Float32 median, 16 % and 84 % ends of every star, pc); removed.bin: the same record for the stars taken out of the depth as
// doubtful, by source_id (removed-ids.bin), for the search. Local only, explicitly invoked.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, RAW_BYTES, STAR_RAW_FORMAT, STAR_V1_FORMAT, V1_BYTES, writeRaw, writeV1 } from '../../src/cosmos-v2/engine/star-raw.js';
import { readColumn } from '../../src/cosmos/cosmos-data.js';
import { keptRanges } from './fetch-extras.mjs';
import { RAW18 } from './fetch-distances.mjs';
import { readDistances, readPriors } from './star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const json = (...p) => JSON.parse(fs.readFileSync(at(...p), 'utf8'));
const OUT = at('tmp', 'cos-v2-13', 'star-raw'); const RAW03 = at('tmp', 'cos-v2-03', 'raw');

/** source_id -> number of the star, a table of open addresses (a Map of six million BigInt is too heavy). The low bits of a source_id repeat (its number within a cell): both halves are mixed. */
const pair = new BigInt64Array(1); const half = new Uint32Array(pair.buffer);
function idTable(ids) {
  const mask = 2 ** 24 - 1; const slot = new Int32Array(2 ** 24).fill(-1); const u = new Uint32Array(ids.buffer);
  const hash = (lo, hi) => { let x = Math.imul(hi ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(lo, 0xc2b2ae35); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; return (x >>> 0) & mask; };
  for (let k = 0; k < ids.length; k += 1) { if (u[2 * k] === 0 && u[2 * k + 1] === 0) continue; let h = hash(u[2 * k], u[2 * k + 1]); while (slot[h] >= 0) h = (h + 1) & mask; slot[h] = k; }
  return (id) => { pair[0] = id; const lo = half[0]; const hi = half[1]; let h = hash(lo, hi); while (slot[h] >= 0) { const k = slot[h]; if (u[2 * k] === lo && u[2 * k + 1] === hi) return k; h = (h + 1) & mask; } return -1; };
}
const num = (v) => (v === '' || v === undefined || v === 'null' ? null : Number(v));
/** Every row of a kept CSV, the columns asked for (names, comma separated) in their order. */
function* rows(file, columns) {
  const text = fs.readFileSync(file, 'utf8'); let p = text.indexOf('\n') + 1; const head = text.slice(0, p).trim().split(','); const at = columns.split(',').map((c) => head.indexOf(c)); if (at.includes(-1)) throw new Error(`${file}: no ${columns.split(',')[at.indexOf(-1)]}`);
  while (p < text.length) { let e = text.indexOf('\n', p); if (e < 0) e = text.length; if (e > p) { const v = text.slice(p, e).trim().split(','); yield at.map((i) => v[i]); } p = e + 1; }
}

function main() {
  const t0 = Date.now(); const say = (text) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s: ${text}`); const index = json('tmp', 'cos-v2-06', 'index.json'); const n = index.counts.stars;
  const check = fs.readFileSync(at('tmp', 'cos-v2-06', 'tiles-check.bin')); const D = readDistances(); const priors = readPriors(); const ids = new BigInt64Array(n); for (let k = 0; k < n; k += 1) ids[k] = check.readBigInt64LE(k * 8);
  const find = idTable(ids); const out = Buffer.alloc(n * RAW_BYTES); const view = new DataView(out.buffer, out.byteOffset, out.length); const filled = new Uint8Array(n);
  // the measured radial velocities
  const rv = new Float32Array(n).fill(Number.NaN); const rvError = new Float32Array(n).fill(Number.NaN); let rvRows = 0; let rvStars = 0;
  const edgeFiles = ['edge', 'nssAcceleration', 'nssOrbit'].flatMap((kind) => fs.readdirSync(RAW18).filter((x) => x.startsWith(`${kind}-`)).map((x) => path.join(RAW18, x)));
  for (const f of [...keptRanges('rv'), ...edgeFiles]) for (const [id, v, e] of rows(f, 'source_id,radial_velocity,radial_velocity_error')) { rvRows += 1; const k = find(BigInt(id)); if (k >= 0) { rv[k] = num(v) ?? Number.NaN; rvError[k] = num(e) ?? Number.NaN; rvStars += 1; } }
  say(`radial velocities: ${rvStars} of ${rvRows}`);
  // the index of v1
  const v1 = new Int32Array(n).fill(-1); const v1Ids = fs.readFileSync(at('assets', 'cosmos', 'cosmos-ids.bin')); let v1Found = 0; const v1Lost = [];
  for (let i = 0; i * 8 < v1Ids.length; i += 1) { const id = v1Ids.readBigInt64LE(i * 8); if (id === 0n) continue; const k = find(id); if (k >= 0) { v1[k] = i; v1Found += 1; } else v1Lost.push({ i, id: String(id) }); }
  // the raw answers of COS-V2-03: the gaia rows first, then the non-single-star solutions (they stand where gaia_source has no parallax)
  const firsts = []; let first = 0; for (const b of index.blocks) { firsts.push(first); first += b.count; }
  // within 100 pc: the files of v1 (tmp/cos01/source), in the order of preference of tools/cosmos-tiles-build.mjs selectInner; beyond: those of COS-V2-03
  const inner = (name) => at('tmp', 'cos01', 'source', name); const far = (kind) => fs.readdirSync(RAW03).filter((x) => x.startsWith(kind)).map((x) => path.join(RAW03, x));
  const removedIds = new BigInt64Array(new Uint8Array(fs.readFileSync(at('tmp', 'cos-v2-06', 'removed-ids.bin'))).buffer); const removedAt = new Map(Array.from(removedIds, (id, i) => [id, i])); const removed = Buffer.alloc(removedIds.length * RAW_BYTES); const removedView = new DataView(removed.buffer, removed.byteOffset, removed.length); const removedDone = new Uint8Array(removedIds.length); const dist = new Float32Array(3 * n);
  const edge = (kind) => fs.readdirSync(RAW18).filter((x) => x.startsWith(`${kind}-`)).map((x) => path.join(RAW18, x));
  const files = [[inner('dr4-selection.csv'), 0], [inner('dr4-nss-acceleration.csv'), 1], [inner('dr4-nss-orbit.csv'), 2], [inner('dr4-nearest-rows.csv'), 0], ...far('gaia-').map((x) => [x, 0]), ...far('nssAcceleration-').map((x) => [x, 1]), ...far('nssOrbit-').map((x) => [x, 2]), ...edge('edge').map((x) => [x, 0]), ...edge('nssAcceleration').map((x) => [x, 1]), ...edge('nssOrbit').map((x) => [x, 2])];
  for (const [f, origin] of files) for (const r of rows(f, 'source_id,ra,dec,parallax,parallax_error,phot_g_mean_mag,bp_rp')) {
    const id = BigInt(r[0]); const k = find(id); const gone = k < 0 ? removedAt.get(id) ?? -1 : -1; if (!(num(r[3]) > 0) || (k < 0 ? gone < 0 || removedDone[gone] : filled[k])) continue; const i = D.find(id); if (i < 0) throw new Error(`${id}: no distance`); if (Math.abs(D.plx[i] - num(r[3])) > 1e-9) continue; // another row of the same source (the distance is that of the row the build takes)
    const value = { ra: num(r[1]), dec: num(r[2]), parallax: num(r[3]), parallaxError: num(r[4]), g: num(r[5]), bpRp: num(r[6]), origin, prior: { bias: D.biasGiven[i] ? D.bias[i] : null, ...priors.of(id) }, colourUnsure: D.colour[i] === 1, doubtful: D.doubtful[i] === 1 };
    if (k < 0) { removedDone[gone] = 1; writeRaw(removedView, gone * RAW_BYTES, { ...value, rv: null, rvError: null, v1: null }); continue; }
    filled[k] = 1; dist.set([D.med[i], D.lo[i], D.hi[i]], 3 * k); writeRaw(view, k * RAW_BYTES, { ...value, rv: rv[k], rvError: rvError[k], v1: v1[k] < 0 ? null : v1[k] });
  }
  say('published values read');
  // the stars not from Gaia, with their entry of v1 (HIP number, or the name of the list)
  const names = json('assets', 'cosmos', 'cosmos-names.json'); const entries = [...names.entries, ...names.supplement.entries]; const without = entries.filter((e) => !e.gaiaDr4);
  for (const e of index.nonGaia) {
    const key = e.key.replace(/^\* /, ''); const found = without.filter((x) => (e.hip ? String(x.hip ?? '') === String(e.hip) : [x.name, ...(x.aliases ?? [])].includes(key))); if (found.length !== 1) throw new Error(`${e.key}: ${found.length} entries of v1`);
    const k = firsts[e.block] + e.index; filled[k] = 1; v1[k] = found[0].i; dist.set([1000 / e.parallaxMas, e.parallaxErrorMas ? 1000 / (e.parallaxMas + e.parallaxErrorMas) : Number.NaN, e.parallaxErrorMas ? 1000 / (e.parallaxMas - e.parallaxErrorMas) : Number.NaN], 3 * k); writeRaw(view, k * RAW_BYTES, { ra: e.raJ2000, dec: e.decJ2000, parallax: e.parallaxMas, parallaxError: e.parallaxErrorMas, g: e.gMag, bpRp: null, rv: null, rvError: null, v1: found[0].i, origin: 3 });
  }
  const empty = filled.reduce((s, v) => s + (v ? 0 : 1), 0); if (empty) throw new Error(`${empty} stars without their raw values`); if (removedDone.includes(0)) throw new Error('a star taken out has no raw values');
  const kOf = new Map(); for (let k = 0; k < n; k += 1) if (v1[k] >= 0) kOf.set(v1[k], k);
  const named = entries.map((e) => [e.i, kOf.get(e.i) ?? null]); const lost = named.filter((x) => x[1] === null).length;
  // the velocities and the Gaia temperatures of v1, one record per star
  const motion = json('assets', 'cosmos', 'cosmos-motion.json'); const meta = json('assets', 'cosmos', 'cosmos-meta.json'); const set = meta.binary.files['stars-100pc']; const mf = motion.fields; const flags = meta.binary.flags;
  const motionBytes = fs.readFileSync(at('assets', 'cosmos', motion.file)); const starBytes = fs.readFileSync(at('assets', 'cosmos', 'stars-100pc.bin')); if (motion.count !== set.count) throw new Error('the motions and the stars of v1 are not the same set');
  const m = Object.fromEntries(Object.keys(mf).map((c) => [c, readColumn(motionBytes, { offset: motion.offsets[c], type: mf[c].type }, motion.count)])); const c1 = Object.fromEntries(['teff', 'flags'].map((c) => [c, readColumn(starBytes, { offset: set.offsets[c], type: meta.binary.fields[c].type }, set.count)]));
  const v1Out = Buffer.alloc(motion.count * V1_BYTES); const v1View = new DataView(v1Out.buffer, v1Out.byteOffset, v1Out.length);
  for (let i = 0; i < motion.count; i += 1) writeV1(v1View, i * V1_BYTES, { velocity: [m.vx[i], m.vy[i], m.vz[i]], speedError: m.speedError[i] === mf.speedError.missing ? null : mf.speedError.min * Math.exp(m.speedError[i] * mf.speedError.logStep), teff: c1.teff[i] === 65535 ? null : c1.teff[i], kind: m.kind[i], teffSource: (c1.flags[i] >> flags.teffSource.shift) & flags.teffSource.mask, teffConflict: Boolean((c1.flags[i] >> flags.teffConflict.shift) & 1) });
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'star-raw.bin'), out); fs.writeFileSync(path.join(OUT, 'star-v1.bin'), v1Out); fs.writeFileSync(path.join(OUT, 'distance.bin'), Buffer.from(dist.buffer)); fs.writeFileSync(path.join(OUT, 'removed.bin'), removed); fs.writeFileSync(path.join(OUT, 'removed-ids.bin'), Buffer.from(removedIds.buffer));
  fs.writeFileSync(path.join(OUT, 'star-raw.json'), `${JSON.stringify({ format: STAR_RAW_FORMAT, builtAt: new Date().toISOString(), levelsBuiltAt: index.builtAt, file: 'star-raw.bin', count: n, recordBytes: RAW_BYTES, bytes: out.length, origins: ORIGIN, removed: { file: 'removed.bin', count: removedIds.length },
    epochs: 'ra, dec: ICRS, degrees; Gaia DR4 at J2017.5, the stars not from Gaia at J2000', units: { ra: 'deg', dec: 'deg', parallax: 'mas', parallaxError: 'mas', g: 'mag', bpRp: 'mag', rv: 'km/s', rvError: 'km/s', bias: 'mas', L: 'pc' }, distance: 'Malhan & Bailer-Jones 2026 (arXiv:2612.23146): the distribution of distances by direction; Bailer-Jones et al. 2021: the method',
    v1: { format: STAR_V1_FORMAT, file: 'star-v1.bin', count: motion.count, recordBytes: V1_BYTES, from: ['assets/cosmos/cosmos-motion.bin', 'assets/cosmos/stars-100pc.bin'], kinds: mf.kind.values, moved: mf.kind.moved, sky: mf.kind.sky, teffSources: flags.teffSource.values, encounters: motion.encounters, escape: { kmS: motion.counts.escape.kmS, short: motion.counts.escape.short }, units: { velocity: 'km/s, heliocentric, galactic axes', speedError: 'km/s', teff: 'K' } },
    counts: { rvRows, rvStars, v1Found, v1Lost: v1Lost.length, namedOutsideTheSet: lost }, named: named.filter((x) => x[1] !== null) })}\n`);
  console.log(JSON.stringify({ stars: n, rvRows, rvStars, v1Found, v1Lost: v1Lost.slice(0, 5), v1LostCount: v1Lost.length, named: named.length, lost, seconds: (Date.now() - t0) / 1000 }));
}
main();
