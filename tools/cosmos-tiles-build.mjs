// COS-V2-03: probe data for the level-of-detail test of Living Cosmos v2. The stars of Gaia DR4 within 300 pc, in a tree of
// cubes around the Sun, written to tmp/cos-v2-03/ (NOT versioned, NOT used by any page; only by the lab probe).
//
// Selection (parallax_over_error >= 5, the wider threshold of docs/cosmos-tiers-survey.md):
//   - 0-100 pc: the rules of build-cosmos today, with the wider threshold, on the sources it already downloaded
//     (tmp/cos01/source: dr4-selection.csv is parallax >= 10, parallax_over_error >= 5, not flagged unreliable):
//     unreliable_astrometry not true (except the stars of gaiadr4.nearest_stars_dynamics), the parallax of the NSS solutions for
//     the sources whose parallax is missing, a gaia_source_environment or crowded_field_source solution only if GCNS confirms it
//     (within 20 %), within 10 pc only a source of the DPAC sample or of GCNS;
//   - 100-300 pc: asked here from the archive (the same TAP as build-cosmos), with the same exclusions, and WITHOUT the
//     solutions made for crowded fields (gaia_source_environment, crowded_field_source): GCNS stops at 100 pc, so they cannot
//     be confirmed (the decision of this task).
//   Not included: the bright stars Gaia lacks (Hipparcos, GCNS missing list: 88 in the 100 pc set), and no duplicate check.
// Tree: a cube of 600 pc around the Sun, each cube cut in 8 while it holds more than leafMax stars (65 536: with 16 384 the cubes were 1 170 draws, and the
// time of a frame was the CPU's, one draw per cube, not the GPU's: measured in COS-V2-03). The stars within 25 pc are
// a block of their own, always drawn as stars (never as summed light). In every block the stars are sorted by luminosity
// (M_G, brightest first). Format per star (9 bytes): x, y, z relative to the cube on 16 bits each, then one byte each for the
// colour (BP-RP), M_G and the relative error of the distance (parallax_error / parallax).
//
// Usage:
//   node tools/cosmos-tiles-build.mjs --fetch    download 100-300 pc (raw answers kept in tmp/cos-v2-03/raw, reused)
//   node tools/cosmos-tiles-build.mjs            build tmp/cos-v2-03/tiles.bin and tiles.json  [--leaf-max <stars per cube>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GALACTIC_MATRIX, counterparts, icrsToGalactic, parseCsv } from './build-cosmos.mjs';
import { BYTE, BYTES_PER_STAR, TILES_FORMAT, coordErrorMax, decodeBlock, encodeBlock } from '../src/lab/cosmos-probe/probe-tiles.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const SOURCE = path.join(ROOT, 'tmp', 'cos01', 'source');
const OUT = path.join(ROOT, 'tmp', 'cos-v2-03');
const RAW = path.join(OUT, 'raw');
const TAP = 'https://gea.esac.esa.int/tap-server/tap';
const ROW_LIMIT = 50000; // an anonymous answer is cut at this many rows: an answer that long is halved, never used
const PARALLEL = 3;

export const TILES = Object.freeze({
  radiusPc: 300, nearPc: 25, innerPc: 100, minPoe: 5, leafMax: 65536, maxDepth: 10, confirmDistance: 0.2, confirmWithinPc: 10,
  format: TILES_FORMAT,
});
export const DOUBTFUL = Object.freeze(['gaia_source_environment', 'crowded_field_source']);
// ---- The tree.
/** Cuts a list of stars ({ x, y, z }) into cubes; returns the leaves { center, half, depth, stars }. */
export function buildTree(stars, { half = TILES.radiusPc, leafMax = TILES.leafMax, maxDepth = TILES.maxDepth } = {}) {
  const leaves = [];
  const split = (list, center, h, depth) => {
    if (list.length <= leafMax || depth >= maxDepth) { if (list.length) leaves.push({ center, half: h, depth, stars: list }); return; }
    const parts = Array.from({ length: 8 }, () => []);
    for (const s of list) parts[(s.x >= center[0] ? 1 : 0) | (s.y >= center[1] ? 2 : 0) | (s.z >= center[2] ? 4 : 0)].push(s);
    parts.forEach((p, i) => split(p, [center[0] + (i & 1 ? h / 2 : -h / 2), center[1] + (i & 2 ? h / 2 : -h / 2), center[2] + (i & 4 ? h / 2 : -h / 2)], h / 2, depth + 1));
  };
  split(stars, [0, 0, 0], half, 0);
  return leaves;
}
/** Brightest first; a star without M_G last; ties by id, so the order is the same on every run. */
export const byLuminosity = (a, b) => ((a.absG ?? 99) - (b.absG ?? 99)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ---- Stars from rows.
const num = (v) => (v === '' || v === undefined || v === 'null' ? null : Number(v));
export function starOf(r) {
  const parallax = num(r.parallax); const error = num(r.parallax_error);
  if (!(parallax > 0) || !(error > 0)) return null;
  const dist = 1000 / parallax; const [ux, uy, uz] = icrsToGalactic(num(r.ra), num(r.dec)); const g = num(r.phot_g_mean_mag);
  return { id: r.source_id, x: ux * dist, y: uy * dist, z: uz * dist, dist, parallax, relErr: error / parallax, absG: g === null ? null : g - 5 * Math.log10(dist) + 5, bpRp: num(r.bp_rp), origin: r.astrometry_origin ?? '' };
}

// ---- The archive (100-300 pc).
const STEP = 200000000000000000n;
const SKY = Array.from({ length: 35 }, (_, i) => [STEP * BigInt(i), STEP * BigInt(i + 1)]);
const P_IN = 1000 / TILES.innerPc; const P_OUT = 1000 / TILES.radiusPc;
export const COLS = 'source_id, ra, dec, parallax, parallax_error, phot_g_mean_mag, bp_rp';
export function farQueries([a, b] = ['<a>', '<b>']) {
  const nss = (table, types, origin) => `SELECT g.source_id, g.ra, g.dec, a.parallax, a.parallax_error, g.phot_g_mean_mag, g.bp_rp FROM gaiadr4.${table} AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.source_id >= ${a} AND a.source_id < ${b} AND a.parallax >= ${P_OUT} AND a.parallax < ${P_IN} AND a.parallax/a.parallax_error >= ${TILES.minPoe} AND a.solution_type IN (${types}) AND g.astrometry_origin = '${origin}' AND g.parallax IS NULL`;
  return {
    gaia: `SELECT ${COLS} FROM gaiadr4.gaia_source WHERE source_id >= ${a} AND source_id < ${b} AND parallax >= ${P_OUT} AND parallax < ${P_IN} AND parallax_over_error >= ${TILES.minPoe} AND (unreliable_astrometry = 'false' OR unreliable_astrometry IS NULL) AND (astrometry_origin IS NULL OR astrometry_origin NOT IN (${DOUBTFUL.map((o) => `'${o}'`).join(', ')}))`,
    nssAcceleration: nss('nss_acceleration_astro', "'JerkColour'", 'nss_acceleration_astro'),
    nssOrbit: nss('nss_two_body_orbit', "'OrbitalPoorlyConstrained', 'AstroSpectroSB2'", 'nss_two_body_orbit'),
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
  const file = path.join(RAW, `${kind}-${range[0]}-${range[1]}.csv`);
  if (fs.existsSync(file)) return [file];
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { text, seconds } = await runJob(farQueries(range)[kind]);
      const rows = text.trim().split('\n').length - 1;
      if (rows >= ROW_LIMIT) throw Object.assign(new Error(`${rows} rows (cut)`), { aborted: true });
      fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(file, text);
      log(`  ${kind} ${range[0]}..${range[1]}: ${rows} rows, ${seconds.toFixed(0)} s`);
      return [file];
    } catch (err) {
      if (err.parse) throw err;
      if (err.aborted && depth < 10) { const mid = (range[0] + range[1]) / 2n; log(`  ${kind} ${range[0]}..${range[1]}: ${err.message.slice(0, 80)}; halved`); return [...await ask(kind, [range[0], mid], log, depth + 1), ...await ask(kind, [mid, range[1]], log, depth + 1)]; }
      if (attempt >= 4) throw err;
      log(`  ${kind} ${range[0]}..${range[1]}: ${err.message.slice(0, 120)}; retry ${attempt}`); await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}
async function fetchFar() {
  const log = (m) => console.log(m);
  const tasks = Object.keys(farQueries()).flatMap((kind) => SKY.map((r) => () => ask(kind, r, log)));
  let next = 0; const files = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < tasks.length) { const i = next; next += 1; files.push(...await tasks[i]()); } }));
  console.log(`fetched: ${files.length} answers in ${path.relative(ROOT, RAW)}`);
}

// ---- Selection.
const readCsv = (file) => parseCsv(fs.readFileSync(file, 'utf8'));
function selectInner() {
  const src = (name) => readCsv(path.join(SOURCE, name));
  const link = counterparts(src('dr4-gcns-match.csv'), 'dr3_source_id');
  const gcnsPc = new Map(src('gcns-main.csv').map((r) => [r.source_id, Number(r.dist_50) * 1000])); const gcns = new Map();
  for (const [id, rows] of link.groups) for (const r of rows) if (gcnsPc.has(id)) gcns.set(r.source_id, gcnsPc.get(id));
  const sample = new Set(src('dr4-nearest-dynamics.csv').map((r) => r.source_id));
  const agrees = (s) => gcns.has(s.id) && Math.abs(s.dist / gcns.get(s.id) - 1) <= TILES.confirmDistance;
  const take = (rows) => rows.map(starOf).filter((s) => s && s.parallax >= P_IN && 1 / s.relErr >= TILES.minPoe);
  const groups = {
    reliable: take(src('dr4-selection.csv').filter((r) => r.unreliable_astrometry === 'false')),
    flagIsNull: take(src('dr4-selection.csv').filter((r) => r.unreliable_astrometry === '')),
    recoveredFromNssAcceleration: take(src('dr4-nss-acceleration.csv')),
    recoveredFromNssOrbit: take(src('dr4-nss-orbit.csv')),
    flaggedButInNearestStarsDynamics: take(src('dr4-nearest-rows.csv').filter((r) => r.unreliable_astrometry === 'true')),
  };
  const byId = new Map(); const counts = {}; const rejected = { doubtfulNotConfirmed: 0, within10NotConfirmed: 0 };
  for (const [name, list] of Object.entries(groups)) { counts[name] = 0; for (const s of list) {
    if (byId.has(s.id)) continue;
    if (DOUBTFUL.includes(s.origin) && !agrees(s)) { rejected.doubtfulNotConfirmed += 1; continue; }
    if (s.dist <= TILES.confirmWithinPc && !sample.has(s.id) && !agrees(s)) { rejected.within10NotConfirmed += 1; continue; }
    byId.set(s.id, s); counts[name] += 1;
  } }
  return { stars: [...byId.values()], counts, rejected };
}
function selectFar() {
  if (!fs.existsSync(RAW)) throw new Error('no raw answers: run with --fetch first');
  const byId = new Map(); const counts = { gaia: 0, nssAcceleration: 0, nssOrbit: 0 };
  for (const name of fs.readdirSync(RAW).filter((f) => f.endsWith('.csv')).sort()) {
    const kind = name.split('-')[0];
    for (const r of readCsv(path.join(RAW, name))) { const s = starOf(r); if (!s || byId.has(s.id) || s.parallax < P_OUT || s.parallax >= P_IN) continue; byId.set(s.id, s); counts[kind] += 1; }
  }
  return { stars: [...byId.values()], counts };
}

/**
 * The blocks: the stars within nearPc (by their measured distance) in a block of their own, the others in the leaves of the tree;
 * every block sorted by luminosity. A star never is in both, and no star nearer than nearPc is in a leaf.
 */
export function partition(stars, { radiusPc = TILES.radiusPc, nearPc = TILES.nearPc, leafMax = TILES.leafMax, maxDepth = TILES.maxDepth } = {}) {
  const all = stars.filter((s) => s.dist <= radiusPc);
  const near = all.filter((s) => s.dist < nearPc).sort(byLuminosity);
  const leaves = buildTree(all.filter((s) => s.dist >= nearPc), { half: radiusPc, leafMax, maxDepth }).map((l) => ({ ...l, stars: l.stars.sort(byLuminosity) }));
  return [{ kind: 'near', center: [0, 0, 0], half: nearPc, depth: 0, stars: near }, ...leaves.map((l) => ({ kind: 'leaf', ...l }))];
}

function build() {
  const inner = selectInner(); const far = selectFar();
  const i = process.argv.indexOf('--leaf-max'); const leafMax = i > 0 ? Number(process.argv[i + 1]) : TILES.leafMax;
  const blocks = partition([...inner.stars, ...far.stars], { leafMax });
  const near = blocks[0].stars; const leaves = blocks.slice(1);
  const parts = []; let offset = 0; const index = [];
  let maxErr = 0; let maxRatio = 0; const ratios = []; let clampedAbsG = 0; let clampedBpRp = 0; let leafBelowNear = 0; let leafBelowNearDecoded = 0; let over10 = 0; let over100 = 0;
  for (const b of blocks) {
    const buf = encodeBlock(b.stars, b.center, b.half); const pad = (4 - (buf.length % 4)) % 4;
    const back = decodeBlock(buf, b.stars.length, b.center, b.half);
    b.stars.forEach((s, i) => {
      const e = Math.hypot(back.x[i] - s.x, back.y[i] - s.y, back.z[i] - s.z); maxErr = Math.max(maxErr, e);
      const r = e / (s.relErr * s.dist); maxRatio = Math.max(maxRatio, r); if (r > 0.1) over10 += 1; if (r > 1) over100 += 1; if (i % 16 === 0) ratios.push(r);
      if (b.kind === 'leaf' && s.dist < TILES.nearPc) leafBelowNear += 1;
      if (b.kind === 'leaf' && Math.hypot(back.x[i], back.y[i], back.z[i]) < TILES.nearPc) leafBelowNearDecoded += 1;
      if (s.absG !== null && (s.absG < BYTE.absG.min || s.absG > BYTE.absG.min + 254 * BYTE.absG.step)) clampedAbsG += 1;
      if (s.bpRp !== null && (s.bpRp < BYTE.bpRp.min || s.bpRp > BYTE.bpRp.min + 254 * BYTE.bpRp.step)) clampedBpRp += 1;
    });
    index.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.stars.length, offset, bytes: buf.length });
    parts.push(Buffer.from(buf.buffer, buf.byteOffset, buf.length), Buffer.alloc(pad)); offset += buf.length + pad;
  }
  ratios.sort((a, b) => a - b);
  const bin = Buffer.concat(parts);
  const total = blocks.reduce((s, b) => s + b.stars.length, 0);
  const meta = {
    format: TILES.format, note: 'COS-V2-03 probe data, not versioned, not used by any page. Galactic heliocentric axes, pc, as cosmos-data.js.',
    builtAt: new Date().toISOString(), tiles: { ...TILES, leafMax }, doubtful: DOUBTFUL, byte: BYTE, bytesPerStar: BYTES_PER_STAR, matrixIcrsToGalactic: GALACTIC_MATRIX,
    counts: { stars: total, near: near.length, leafStarsBelowNearPc: leafBelowNear, leafStarsBelowNearPcAfterQuantisation: leafBelowNearDecoded, leaves: leaves.length, blocks: blocks.length, inner: inner.counts, innerRejected: inner.rejected, far: far.counts, maxLeaf: Math.max(...leaves.map((l) => l.stars.length)), depths: Object.fromEntries([...new Set(leaves.map((l) => l.depth))].sort((a, b) => a - b).map((d) => [d, leaves.filter((l) => l.depth === d).length])) },
    sizes: { bin: bin.length, perStar: bin.length / total },
    quantisation: { positionMaxPc: maxErr, positionStepPcLargestCube: (2 * Math.max(...blocks.map((b) => b.half))) / 65535, positionBoundPcLargestCube: coordErrorMax(Math.max(...blocks.map((b) => b.half))), ofMeasurementErrorMax: maxRatio, ofMeasurementErrorMedian: ratios[Math.floor(ratios.length / 2)], ofMeasurementErrorP99: ratios[Math.floor(ratios.length * 0.99)], starsOver10PercentOfMeasurementError: over10, starsOverMeasurementError: over100, absGStep: BYTE.absG.step, bpRpStep: BYTE.bpRp.step, absGClamped: clampedAbsG, bpRpClamped: clampedBpRp },
    blocks: index,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'tiles.bin'), bin);
  fs.writeFileSync(path.join(OUT, 'tiles.json'), `${JSON.stringify(meta)}\n`);
  console.log(JSON.stringify({ counts: meta.counts, sizes: meta.sizes, quantisation: meta.quantisation }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (process.argv.includes('--fetch') ? fetchFar() : Promise.resolve(build())).catch((e) => { console.error(e); process.exitCode = 1; });
}
