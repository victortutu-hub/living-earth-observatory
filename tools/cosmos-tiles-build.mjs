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
// COS-V2-04: the tiles are complete.
//   - The 88 stars of the app that are not from Gaia (bright or near stars Gaia lacks), by the app's own chain (build-cosmos.mjs:
//     brightMissing on the GCNS missing list, then addHipparcos: van Leeuwen 2007, Kervella et al. 2016 for alpha Cen, the list
//     alone where Hipparcos has no entry of its own), with their source and the distance error of their catalogue; a star whose
//     catalogue gives no parallax error is marked "uncertainty unknown" (relErr byte 255). Their place is that of the list (J2000).
//   - Duplicates: the Gaia stars the app drops (two sources within 120 mas, dropDuplicates) are dropped here too; the same rule on
//     everything else (0-300 pc together, so across the 100 pc boundary too), never dropping a star of the app; a Gaia star that is
//     one of the 88 (the app's match: brightMissing on the stars of the tiles; and the HIP -> Gaia identifier lists of the app) is
//     dropped (the app keeps the Hipparcos star). Checks: tools/cosmos-tiles-checks.mjs (3a, 3b, 3c), after the build and --check.
//   - In every block the stars not from Gaia come first ("protected": always drawn as stars, never summed), then by luminosity.
//   - The 9 bytes per star do not change: the source, the HIP number and B-V of the 88 are a table of tiles.json (nonGaia).
//   - tiles-check.bin (next to the tiles, for the checks; COS-V2-07: the level-format probe also reads it, 8 bytes at k x 8, the
//     Gaia DR4 source_id of a star the visitor chooses, only when the server answers ranges): the source_id of every star (BigInt64 LE,
//     0 = not from Gaia), then one byte per star: 1 if the star passes the app's criterion (one of the 88, or a Gaia star with
//     parallax >= 10 and parallax_over_error >= 20 that the app does not drop).
// Tree:a cube of 600 pc around the Sun, each cube cut in 8 while it holds more than leafMax stars (65 536: with 16 384 the cubes were 1 170 draws, and the
// time of a frame was the CPU's, one draw per cube, not the GPU's: measured in COS-V2-03). The stars within 25 pc are
// a block of their own, always drawn as stars (never as summed light). In every block the stars are sorted by luminosity
// (M_G, brightest first). Format per star (9 bytes): x, y, z relative to the cube on 16 bits each, then one byte each for the
// colour (BP-RP), M_G and the relative error of the distance (parallax_error / parallax).
//
// COS-V2-06: --format levels writes the same stars in the level format instead (src/cosmos-v2/engine/levels.js): records of
// 9 bytes star by star, the summed light of every level before the stars of each cube, the cubes in packs of at most 16 MiB
// (the largest subtree of the octree that fits, COS-V2-05), and index.json; to tmp/cos-v2-06/ (format /2 stays the default, in
// tmp/cos-v2-03/, for the comparison).
// COS-V2-08b: the level format /4 adds the interstellar dust of every star (src/cosmos-v2/engine/dust.js: A_G and its flags,
// 2 bytes; records of 11), from tmp/cos-v2-08b/extinction/tiles.bin (tools/cosmos_dust/extinction.py, the same stars in the same
// order: checked by source_id), and stores the light of every cube twice: as observed, and with the dust taken away.
// COS-V2-18: the distance of a star from Gaia is the statistical one (tools/cosmos-v2/distances.py, by source_id; relErr: half its 68 % interval over it), so
// some stars leave the 300 pc and some of parallax 3.2 to 3.333 mas come in (tools/cosmos-v2/fetch-distances.mjs); the stars marked doubtful are taken out
// (removed-ids.bin next to the tiles). The rules of the selection above are read on the published parallax, as before. Check
// 3c: the stars of v1 that are marked doubtful are missing here, and only they.
//
// Usage:
//   node tools/cosmos-tiles-build.mjs --fetch    download 100-300 pc (raw answers kept in tmp/cos-v2-03/raw, reused)
//   node tools/cosmos-tiles-build.mjs            build tmp/cos-v2-03/tiles.bin, tiles.json, tiles-check.bin  [--leaf-max <stars per cube>]
//   node tools/cosmos-tiles-build.mjs --format levels   build tmp/cos-v2-06/index.json, pack-*.bin, tiles-check.bin (needs the dust)
//   node tools/cosmos-tiles-build.mjs --check [--format levels]   the checks 3a, 3b (by identifier), 3c on the files alone -> checks.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIGURES_RECORDED, GALACTIC_MATRIX, MOTION_RECORDED, RECORDED, SELECTION, addHipparcos, brightMissing, counterparts, dropDuplicates, icrsToGalactic, oneRecordPerStar, openSources, parseCsv, readVizier, selectGaia } from './build-cosmos.mjs';
import { BYTE, BYTES_PER_STAR, TILES_FORMAT, coordErrorMax, decodeBlock, encodeBlock, readTiles, starTables } from '../src/cosmos-v2/engine/tiles.js';
import { LEVELS_FORMAT, LIGHT_BYTES_PER_LEVEL, PACK_TARGET, RECORD_BYTES, cubeLayout, decodeRecords, encodeLights, interleave, packKeys } from '../src/cosmos-v2/engine/levels.js';
import { AG_MAX, DUST_FLAG, EXTRA_MAX, MAP_START_PC, createIntrinsicColours, decodeAg, decodeExtra, encodeAg, encodeDustFlags, removeDust } from '../src/cosmos-v2/engine/dust.js';
import { PER_LEVEL, summariseBlock } from '../src/cosmos-v2/engine/lod-math.js';
import { createCosmosData, relationTeff } from '../src/cosmos/cosmos-data.js';
import { starColour } from '../src/cosmos/cosmos-colour.js';
import { SAME_PLACE, compareIds, duplicateIds, hipLinks, identifierCounterparts, matchExtras, placeCounterparts, samePlace } from './cosmos-tiles-checks.mjs';
import { readDistances } from './cosmos-v2/star-distances.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const SOURCE = path.join(ROOT, 'tmp', 'cos01', 'source');
const OUT = path.join(ROOT, 'tmp', 'cos-v2-03');
export const OUT_LEVELS = path.join(ROOT, 'tmp', 'cos-v2-06');
export const DUST_DIR = path.join(ROOT, 'tmp', 'cos-v2-08b', 'extinction');
const RAW = path.join(OUT, 'raw');
const formatArg = () => { const i = process.argv.indexOf('--format'); return i > 0 ? process.argv[i + 1] : 'planes'; };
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
  return { id: r.source_id, x: ux * dist, y: uy * dist, z: uz * dist, dist, parallax, poe: parallax / error, relErr: error / parallax, absG: g === null ? null : g - 5 * Math.log10(dist) + 5, bpRp: num(r.bp_rp), origin: r.astrometry_origin ?? '',
    ra: num(r.ra), dec: num(r.dec), pmra: num(r.pmra), pmdec: num(r.pmdec), gMag: g };
}
/**
 * A star of the app that is not from Gaia (from addHipparcos of build-cosmos), in the form of the tiles. id null; key: its name in
 * the list; relErr null when its catalogue gives no parallax error (the stars of the list without a Hipparcos entry of their own).
 */
export function extraStar(s) {
  const [ux, uy, uz] = icrsToGalactic(s.ra, s.dec);
  return { id: null, key: s.mainId, mainId: s.mainId, hip: s.hip ?? null, source: s.source, x: ux * s.dist, y: uy * s.dist, z: uz * s.dist, dist: s.dist, parallax: s.parallax, error: s.error ?? null,
    relErr: s.relErr ?? null, absG: s.gMag === null || s.gMag === undefined ? null : s.gMag - 5 * Math.log10(s.dist) + 5, gMag: s.gMag ?? null, bpRp: null, bV: s.bV ?? null, ra: s.ra, dec: s.dec, pmra: null, pmdec: null, origin: '' };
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
/** gcns: DR4 source_id -> GCNS distance (pc), as build() of build-cosmos. */
export function gcnsDistances(sources) {
  const link = counterparts(sources.csv('dr4-gcns-match.csv'), 'dr3_source_id');
  const gcnsPc = new Map(sources.csv('gcns-main.csv').map((r) => [r.source_id, Number(r.dist_50) * 1000])); const gcns = new Map();
  for (const [id, rows] of link.groups) for (const r of rows) if (gcnsPc.has(id)) gcns.set(r.source_id, gcnsPc.get(id));
  return gcns;
}
function selectInner(sources, gcns) {
  const src = (name) => sources.csv(name);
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
/** COS-V2-18: the rows just beyond 300 pc by their parallax that the statistical distance brings in (the others are not kept, nor the doubtful). */
function selectEdge(D) {
  const dir = path.join(ROOT, 'tmp', 'cos-v2-18', 'raw'); const byId = new Map(); const counts = { edge: 0, nssAcceleration: 0, nssOrbit: 0 }; const doubtful = new Set();
  for (const name of fs.readdirSync(dir).filter((f) => /^(edge|nssAcceleration|nssOrbit)-.*\.csv$/.test(f)).sort()) for (const r of readCsv(path.join(dir, name))) {
    if (!(Number(r.parallax) > 0) || Number(r.parallax) >= P_OUT || byId.has(r.source_id)) continue; const i = D.find(BigInt(r.source_id)); if (i < 0) throw new Error(`${r.source_id}: no distance`); if (D.med[i] > TILES.radiusPc) continue; if (D.out(i)) { doubtful.add(r.source_id); continue; }
    const s = starOf(r); if (s) { byId.set(s.id, s); counts[name.split('-')[0]] += 1; }
  }
  return { stars: [...byId.values()], counts, doubtful };
}
/** COS-V2-18: a star at its statistical distance (its row of D). */
export function atDistance(s, D, i) {
  if (Math.abs(D.plx[i] - s.parallax) > 1e-9) throw new Error(`${s.id}: the distance was made for the parallax ${D.plx[i]}, this is ${s.parallax}`); const dist = D.med[i]; const f = dist / s.dist;
  s.x *= f; s.y *= f; s.z *= f; s.dist = dist; s.relErr = (D.hi[i] - D.lo[i]) / (2 * dist); s.absG = s.gMag === null ? null : s.gMag - 5 * Math.log10(dist) + 5; return s;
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

/** COS-V2-04: the stars not from Gaia (id null) first, by their name; then by luminosity. */
export const inBlock = (a, b) => {
  const ea = a.id === null || a.id === undefined; const eb = b.id === null || b.id === undefined;
  if (ea !== eb) return ea ? -1 : 1;
  return ea ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : byLuminosity(a, b);
};
/**
 * The blocks: the stars within nearPc (by their measured distance) in a block of their own, the others in the leaves of the tree;
 * in every block the stars not from Gaia first (their number: `protected`), then by luminosity. A star never is in both, and no
 * star nearer than nearPc is in a leaf.
 */
export function partition(stars, { radiusPc = TILES.radiusPc, nearPc = TILES.nearPc, leafMax = TILES.leafMax, maxDepth = TILES.maxDepth } = {}) {
  const all = stars.filter((s) => s.dist <= radiusPc);
  const protectedOf = (list) => list.reduce((n, s) => n + (s.id === null || s.id === undefined ? 1 : 0), 0);
  const near = all.filter((s) => s.dist < nearPc).sort(inBlock);
  const leaves = buildTree(all.filter((s) => s.dist >= nearPc), { half: radiusPc, leafMax, maxDepth }).map((l) => ({ ...l, stars: l.stars.sort(inBlock) }));
  return [{ kind: 'near', center: [0, 0, 0], half: nearPc, depth: 0, stars: near, protected: protectedOf(near) }, ...leaves.map((l) => ({ kind: 'leaf', ...l, protected: protectedOf(l.stars) }))];
}

/**
 * The duplicates of the tiles: two Gaia sources within 120 mas are one (dropDuplicates of build-cosmos, its order of preference),
 * except that a star of the app (appIds) is never dropped: of a pair of a star of the app and another, the other goes. Repeated
 * until no pair is left. Returns { stars, removed: [{ drop, keep }] }.
 */
export function dropTileDuplicates(stars, appIds) {
  let list = stars; const removed = [];
  for (let round = 0; ; round += 1) {
    const { dropped } = dropDuplicates(list);
    if (!dropped.size) break;
    if (round > 20) throw new Error('duplicates: no end');
    const out = new Map();
    for (const [d, k] of dropped) {
      if (appIds.has(d)) { if (appIds.has(k)) throw new Error(`duplicates: ${d} and ${k} are both stars of the app`); out.set(k, d); } else out.set(d, k);
    }
    for (const [drop, keep] of out) removed.push({ drop, keep });
    list = list.filter((s) => !out.has(s.id));
  }
  return { stars: list, removed };
}

const STAR_SOURCES_FALLBACK = ['Gaia DR4', 'GCNS missing list', 'Hipparcos (van Leeuwen 2007)', 'Kervella et al. 2016'];
/** The identifier links HIP -> DR4 source_ids of the app (counterparts: the DR3 -> DR4 rule of build-cosmos). */
export function appHipLinks(sources) {
  const flat = (groups) => [...groups.values()].flat();
  return hipLinks({
    bestNeighbour: flat(counterparts([...sources.csv('dr4-hip-all.csv'), ...sources.csv('dr4-hip.csv')], 'hip').groups),
    kervella: readVizier(sources.text('kervella2022-hip-edr3.tsv')),
    neighbourhood: flat(counterparts([...sources.csv('dr4-kervella-xhip.csv'), ...sources.csv('dr4-figures-kervella.csv')], 'dr3_source_id').groups),
  });
}
const LINK_FILES = Object.freeze({ ...Object.fromEntries(['dr4-hip-all.csv', 'dr4-kervella-xhip.csv'].map((n) => [n, MOTION_RECORDED[n]])), ...Object.fromEntries(['kervella2022-hip-edr3.tsv', 'dr4-figures-kervella.csv'].map((n) => [n, FIGURES_RECORDED[n]])), 'dr4-hip.csv': RECORDED['dr4-hip.csv'] });
const APP = path.join(ROOT, 'assets', 'cosmos');
/** The app's stars (read only): its meta, ids (cosmos-ids.bin) and the place of every star without a source_id. */
function readApp() {
  const meta = JSON.parse(fs.readFileSync(path.join(APP, 'cosmos-meta.json'), 'utf8'));
  const data = createCosmosData(meta, fs.readFileSync(path.join(APP, 'stars-100pc.bin')));
  const raw = fs.readFileSync(path.join(APP, 'cosmos-ids.bin')); const ids = new BigInt64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  if (ids.length !== data.positions.length / 3) throw new Error(`app: ${ids.length} ids, ${data.positions.length / 3} stars`);
  const extras = []; ids.forEach((id, i) => { if (id === 0n) extras.push({ i, x: data.positions[i * 3], y: data.positions[i * 3 + 1], z: data.positions[i * 3 + 2] }); });
  return { meta, ids, extras, sourceNames: meta.binary?.flags?.source?.values ?? STAR_SOURCES_FALLBACK };
}
export const EXTRA_MATCH_PC = 0.01; // 3c: a star not from Gaia is the app's star at the same place within this (both are quantised: <= 0.002 pc and ~0.003 pc)

/** 3a, 3b (by identifier) and 3c on what the tiles hold: ids (BigInt64Array), passes (Uint8Array), nonGaia (with decoded x, y, z). */
export function tileChecks({ ids, passes, nonGaia, links, app, removed = new Set() }) {
  const dup = duplicateIds(ids);
  const tileIdSet = new Set(); for (const id of ids) if (id !== 0n) tileIdSet.add(String(id));
  const byIdentifier = identifierCounterparts(nonGaia.map((e) => ({ key: e.key, hip: e.hip })), links, tileIdSet);
  const appIdSet = new Set(); for (const id of app.ids) if (id !== 0n) appIdSet.add(String(id));
  const inApp = byIdentifier.filter((c) => appIdSet.has(c.id));
  const passing = []; let passingCount = 0; for (let k = 0; k < ids.length; k += 1) if (passes[k]) { passingCount += 1; if (ids[k] !== 0n) passing.push(ids[k]); }
  const gaia = compareIds(passing, app.ids);
  const extra = matchExtras(nonGaia.map((e) => ({ key: e.key, x: e.x, y: e.y, z: e.z })), app.extras, EXTRA_MATCH_PC);
  const appCount = app.ids.length; const missing = Array.from(app.ids, String).filter((id) => removed.has(id)); const onlyInApp = gaia.onlyInApp.filter((id) => !removed.has(String(id)));
  return {
    a: { rule: 'no Gaia source_id twice in the tiles (all blocks, 0-300 pc)', idsInTiles: tileIdSet.size, duplicates: dup.length, list: dup, pass: dup.length === 0 },
    b: { rule: 'no star not from Gaia has a Gaia counterpart in the tiles, by the HIP -> Gaia DR3 -> DR4 identifier lists of the app', nonGaia: nonGaia.length,
      withIdentifierLink: nonGaia.filter((e) => e.hip && links.has(String(e.hip))).length, counterpartsInTiles: byIdentifier.length, list: byIdentifier, alsoInTheApp: inApp.length, pass: byIdentifier.length === 0 },
    c: { rule: 'the stars of the tiles within 100 pc that pass the app criterion are the stars of the app, one by one', passingInTiles: passingCount, app: appCount,
      gaia: { tiles: gaia.tiles, app: gaia.app, onlyInTiles: gaia.onlyInTiles, onlyInApp, takenOutAsDoubtful: missing },
      nonGaia: { tiles: nonGaia.length, app: app.extras.length, matched: extra.matched.length, maxOffsetPc: Math.max(0, ...extra.matched.map((m) => m.offsetPc)), onlyInTiles: extra.onlyInTiles, onlyInApp: extra.onlyInApp },
      pass: passingCount === appCount - missing.length && gaia.onlyInTiles.length === 0 && onlyInApp.length === 0 && extra.onlyInTiles.length === 0 && extra.onlyInApp.length === 0 },
  };
}

/**
 * The source marker, read back from the files: every star not from Gaia is in the nonGaia table at its place (id 0 in the check
 * file), its relErr byte 255 exactly when its uncertainty is unknown, the stars not from Gaia first in their block (protected).
 */
export function markerCheck(meta, ids, bin, decodeAt = (bi) => { const b = meta.blocks[bi]; return decodeBlock(new Uint8Array(bin.buffer, bin.byteOffset + b.offset, b.bytes), b.count, b.center, b.half); }) {
  const firsts = []; let first = 0; for (const b of meta.blocks) { firsts.push(first); first += b.count; }
  const problems = []; const listed = new Set(); const decoded = [];
  for (const e of meta.nonGaia) {
    const b = meta.blocks[e.block]; const k = firsts[e.block] + e.index; listed.add(k);
    if (ids[k] !== 0n) problems.push(`${e.key}: a source_id ${ids[k]} at its place`);
    if (e.index >= b.protected) problems.push(`${e.key}: index ${e.index} not among the ${b.protected} protected stars of block ${e.block}`);
    const back = decodeAt(e.block);
    if ((back.relErr[e.index] === null) !== (e.uncertainty === 'unknown')) problems.push(`${e.key}: relErr byte and the mark "${e.uncertainty}" disagree`);
    decoded.push({ ...e, x: back.x[e.index], y: back.y[e.index], z: back.z[e.index] });
  }
  ids.forEach((id, k) => { if (id === 0n && !listed.has(k)) problems.push(`star ${k}: no source_id and not in the nonGaia table`); });
  const protectedTotal = meta.blocks.reduce((s, b) => s + (b.protected ?? 0), 0);
  if (protectedTotal !== meta.nonGaia.length) problems.push(`protected ${protectedTotal}, nonGaia ${meta.nonGaia.length}`);
  const bySource = {}; for (const e of meta.nonGaia) bySource[e.sourceName] = (bySource[e.sourceName] ?? 0) + 1;
  return { nonGaia: meta.nonGaia.length, bySource, uncertaintyUnknown: meta.nonGaia.filter((e) => e.uncertainty === 'unknown').map((e) => e.key), problems, pass: problems.length === 0, decoded };
}

/** Every check passes; 3b may fail only by counterparts that are stars of the app itself (reported, not adjusted: 3c). */
const allPass = (checks) => Object.entries(checks).every(([k, c]) => c.pass !== false || (k === 'b' && c.alsoInTheApp === c.counterpartsInTiles));
const warnings = (checks) => (checks.b.pass ? [] : [`3b does NOT pass strictly: ${checks.b.counterpartsInTiles} Gaia counterpart(s) of the stars not from Gaia are in the tiles, all of them stars of the app itself (the app has them twice): ${checks.b.list.map((c) => `${c.key} = ${c.id}`).join('; ')}`]);

// ---- COS-V2-06: the level format.
/** The colours of the probe (probe-lod-app.js): BP-RP through the relation of cosmos-meta.json; B-V for the stars not from Gaia. */
export function probeColours(cosmosMeta) {
  const points = cosmosMeta.temperature.relation.points; const pointsBV = cosmosMeta.temperature.relationBV.points;
  return { colourOf: (bpRp) => starColour(relationTeff(points, bpRp)), colourOfBV: (bV) => starColour(relationTeff(pointsBV, bV)) };
}
// ---- COS-V2-08b: the dust.
// The flags of tools/cosmos_dust/extinction.py (<set>.json flags / flags2) that the two bytes carry.
const EXT_FLAG = Object.freeze({ NO_COLOUR: 1, X_CLAMPED: 2, UNDER_MAP: 64 });
const EXT_FLAG2 = Object.freeze({ DOUBTFUL: 2 });
/** The output of extinction.py for one set: ids, the float32 columns by name, flags, flags2 (checked against its json). */
export function readExtinction(dir = DUST_DIR, set = 'tiles') {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, `${set}.json`), 'utf8')); const n = meta.count; const cols = meta.columns;
  const raw = fs.readFileSync(path.join(dir, `${set}.bin`));
  if (raw.length !== n * (8 + 4 * cols.length + 2)) throw new Error(`${set}.bin: ${raw.length} bytes, expected ${n * (8 + 4 * cols.length + 2)}`);
  for (const [k, v] of Object.entries(EXT_FLAG)) if (meta.flags[k] !== v) throw new Error(`${set}.json: flag ${k} is ${meta.flags[k]}, expected ${v}`);
  for (const [k, v] of Object.entries(EXT_FLAG2)) if (meta.flags2[k] !== v) throw new Error(`${set}.json: flags2 ${k} is ${meta.flags2[k]}, expected ${v}`);
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const ids = new BigInt64Array(buf, 0, n); const col = {};
  cols.forEach((c, i) => { col[c] = new Float32Array(buf, n * 8 + i * n * 4, n); });
  const at = n * 8 + cols.length * n * 4;
  return { meta, n, ids, col, flags: new Uint8Array(buf, at, n), flags2: new Uint8Array(buf, at + n, n) };
}
/**
 * COS-V2-19: the output of extinction.py put in the order of `ids` when stars have only been taken out since: the dust of a star depends on its own place alone. A star it
 * does not have is an error. The stars not from Gaia have no number: keys, their names in the two orders, must be the same.
 */
export function extinctionFor(ext, ids, keys = null) {
  if (ext.n === ids.length && ext.ids.every((v, k) => v === ids[k])) return ext;
  if (!keys || keys.was.length !== keys.now.length || keys.was.some((k, i) => k !== keys.now[i])) throw new Error('dust: the stars not from Gaia are not in the same order');
  const at = new Map(); const none = []; ext.ids.forEach((v, k) => { if (v === 0n) none.push(k); else at.set(v, k); }); let z = 0; const from = Array.from(ids, (v) => { const k = v === 0n ? none[z++] : at.get(v); if (k === undefined) throw new Error(`dust: no value for ${v}: run extinction.py again`); return k; }); if (z !== none.length) throw new Error('dust: another number of stars not from Gaia');
  const pick = (a) => { const o = new a.constructor(ids.length); from.forEach((k, i) => { o[i] = a[k]; }); return o; }; return { ...ext, n: ids.length, ids: pick(ext.ids), col: Object.fromEntries(Object.entries(ext.col).map(([c, a]) => [c, pick(a)])), flags: pick(ext.flags), flags2: pick(ext.flags2) };
}
/**
 * The two dust bytes of every star (engine/dust.js) from the output of extinction.py, in the order of `ids` (the build's own:
 * BigInt64, 0 for a star not from Gaia), which must be that of the extinction (checked). extra: |tangent - edge| + the colour range.
 */
export function dustBytes(ext, ids) {
  if (ext.n !== ids.length) throw new Error(`dust: ${ext.n} stars, the tiles have ${ids.length}`);
  for (let k = 0; k < ids.length; k += 1) if (ext.ids[k] !== ids[k]) throw new Error(`dust: star ${k} is ${ext.ids[k]} in the extinction, ${ids[k]} in the tiles (not the same order)`);
  const ag = new Uint8Array(ids.length); const flags = new Uint8Array(ids.length);
  const q = { agMax: 0, agClipped: 0, agMissing: 0, errMax: 0, errs: [], extraMax: 0, extraCapped: 0, counts: { colourUnknown: 0, outsideLaw: 0, doubtful: 0, nearerThanMap: 0, extra: 0 } };
  for (let k = 0; k < ids.length; k += 1) {
    const a = ext.col.ag_mean[k]; const f = ext.flags[k]; const f2 = ext.flags2[k];
    ag[k] = encodeAg(Number.isFinite(a) ? a : null);
    if (Number.isFinite(a)) {
      q.agMax = Math.max(q.agMax, a); if (a > AG_MAX) q.agClipped += 1;
      const e = Math.abs(decodeAg(ag[k]) - Math.min(a, AG_MAX)); q.errMax = Math.max(q.errMax, e); if (k % 16 === 0) q.errs.push(e);
    } else q.agMissing += 1;
    const extra = (ext.col.d_ext[k] || 0) + (ext.col.d_col[k] || 0);
    const bits = { colourUnknown: (f & EXT_FLAG.NO_COLOUR) !== 0, outsideLaw: (f & EXT_FLAG.X_CLAMPED) !== 0 || (ext.flags2[k] & 1) !== 0, doubtful: (f2 & EXT_FLAG2.DOUBTFUL) !== 0, nearerThanMap: (f & EXT_FLAG.UNDER_MAP) !== 0, extra };
    flags[k] = encodeDustFlags(bits);
    for (const key of ['colourUnknown', 'outsideLaw', 'doubtful', 'nearerThanMap']) if (bits[key]) q.counts[key] += 1;
    if (extra > 0) { q.counts.extra += 1; q.extraMax = Math.max(q.extraMax, extra); if (extra >= EXTRA_MAX) q.extraCapped += 1; else if (decodeExtra(flags[k] >> 4) < extra) throw new Error(`dust: the extra bound of star ${k} is below its value`); }
  }
  q.errs.sort((x, y) => x - y);
  const quantisation = { agMaxMag: q.agMax, agScaleMaxMag: AG_MAX, agClipped: q.agClipped, agMissing: q.agMissing, agErrorMaxMag: q.errMax, agErrorMedianMag: q.errs[Math.floor(q.errs.length / 2)], agErrorP99Mag: q.errs[Math.floor(q.errs.length * 0.99)],
    extraMaxMag: q.extraMax, extraScaleMaxMag: EXTRA_MAX, extraCapped: q.extraCapped };
  return { ag, flags, counts: q.counts, quantisation };
}
/** The arrays with the dust taken away (engine/dust.js removeDust on a copy of readTiles' arrays; positions and ranges shared). */
function withoutDust(meta, bin, arrays, dust, colours) {
  const out = { ...arrays, colour: arrays.colour.slice(), absG: arrays.absG.slice() };
  const t = starTables(colours.colourOf); const intrinsic = createIntrinsicColours(); let k = 0;
  for (const b of meta.blocks) {
    const n = b.count; const planes = new Uint8Array(bin.buffer, bin.byteOffset + b.offset, n * BYTES_PER_STAR);
    for (let i = 0; i < n; i += 1, k += 1) removeDust(out, k, t, intrinsic, planes[6 * n + i], planes[7 * n + i], dust.ag[k]);
  }
  return out;
}

/**
 * Format /2 (tiles.json and tiles.bin, here in memory) to the level format: the same bytes of every star as records (COS-V2-08b: with
 * its two dust bytes, dust: dustBytes(...) or null), the summed light of the probe (summariseBlock on the arrays of readTiles, as the
 * probe computes it) stored per level from lightFrom, twice (as observed; without the dust), the cubes in packs (packKeys, at most
 * `target` bytes; the near block a pack of its own). Returns { index, packs: [Buffer] }.
 */
export function toLevels(meta, bin, colours, { target = PACK_TARGET, builtAt = new Date().toISOString(), dust = null } = {}) {
  const arrays = readTiles(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), colours.colourOf, colours.colourOfBV);
  const bare = dust ? withoutDust(meta, bin, arrays, dust, colours) : arrays;
  const layouts = meta.blocks.map((b) => cubeLayout(b.count, b.protected ?? 0, { light: b.kind === 'leaf' }));
  const leafIdx = []; meta.blocks.forEach((b, i) => { if (b.kind === 'leaf') leafIdx.push(i); });
  const keys = packKeys(leafIdx.map((i) => ({ center: meta.blocks[i].center, depth: meta.blocks[i].depth, size: layouts[i].bytes })), meta.tiles.radiusPc, (l) => l.size, target);
  const keyOf = new Map(leafIdx.map((i, n) => [i, keys[n]]));
  const packOf = []; const packIds = new Map();
  meta.blocks.forEach((b, i) => { const key = keyOf.get(i) ?? `${b.kind}:${i}`; if (!packIds.has(key)) packIds.set(key, packIds.size); packOf.push(packIds.get(key)); });
  packOf.forEach((p, i) => { if (i > 0 && p < packOf[i - 1]) throw new Error(`levels: block ${i} goes back to pack ${p} (the packs are not contiguous in the order of the tree)`); });
  const parts = Array.from({ length: packIds.size }, () => []); const sizes = new Array(packIds.size).fill(0); const blocks = []; let first = 0;
  meta.blocks.forEach((b, i) => {
    const L = layouts[i]; const p = packOf[i]; const offset = sizes[p];
    const planes = new Uint8Array(bin.buffer, bin.byteOffset + b.offset, b.count * BYTES_PER_STAR);
    let brightest = null; let light = new Uint8Array(0);
    if (b.kind === 'leaf') {
      const s = summariseBlock(arrays, first, b.count, b.center); brightest = Array.from(s.brightest);
      light = encodeLights(s.sums, (bare === arrays ? s : summariseBlock(bare, first, b.count, b.center)).sums, L.lightFrom, L.lightLevels);
    }
    const records = interleave(planes, b.count, dust ? { ag: dust.ag.subarray(first, first + b.count), flags: dust.flags.subarray(first, first + b.count) } : null);
    parts[p].push(Buffer.from(light.buffer, light.byteOffset, light.byteLength), Buffer.from(records.buffer, records.byteOffset, records.byteLength), Buffer.alloc(L.bytes - L.lightBytes - L.starsBytes));
    sizes[p] += L.bytes;
    blocks.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.count, protected: b.protected ?? 0, pack: p, offset, bytes: L.bytes, lightFrom: L.lightFrom, lightLevels: L.lightLevels, lightBytes: L.lightBytes, starsOffset: offset + L.lightBytes, levels: Array.from(L.levels), brightest });
    first += b.count;
  });
  const packs = parts.map((list) => Buffer.concat(list));
  const { blocks: _b, checks: _c, sizes: _s, note: _n, builtAt: _t, format: _f, ...rest } = meta;
  const index = {
    format: LEVELS_FORMAT, note: 'COS-V2-06 probe data in the level format (src/cosmos-v2/engine/levels.js), not versioned, not used by any page. Galactic heliocentric axes, pc, as cosmos-data.js.',
    builtAt, fromFormat: TILES_FORMAT, ...rest,
    light: { perLevel: PER_LEVEL, bytesPerLevel: LIGHT_BYTES_PER_LEVEL, layout: 'per cube, before its stars, twice (COS-V2-08b: as observed, then with the dust taken away, engine/dust.js removeDust): Float32 LE, levels lightFrom .. lightFrom + lightLevels - 1, each 8 octants x 4 terms x 13 sums (engine/lod-math.js summariseBlock)', colours: 'BP-RP through temperature.relation of assets/cosmos/cosmos-meta.json, B-V of the stars not from Gaia through temperature.relationBV, starColour (cosmos-colour.js): as the probe', protectedNeverSummed: 'lightFrom is the first level at or after the protected stars: their light is not stored' },
    packTarget: target,
    recordBytes: RECORD_BYTES,
    dust: dust ? { source: 'Edenhofer et al. 2024 3D dust map (Zenodo 8187943, 12 posterior samples), tools/cosmos_dust/extinction.py; A_G by the Gaia EDR3 extinction law (tangent above (BP-RP)0 = 2.5)', bytes: 'engine/dust.js: A_G = AG_MAX (q / 254)^2 (255: none); flags: colourUnknown 1, outsideLaw 2, doubtful 4, nearerThanMap 8, bits 4-7 extra uncertainty EXTRA_MAX (c / 15)^2 rounded up', agMax: AG_MAX, extraMax: EXTRA_MAX, mapStartPc: MAP_START_PC, flagBits: DUST_FLAG, counts: dust.counts, quantisation: dust.quantisation } : null,
    packs: packs.map((buf, p) => ({ file: `pack-${String(p).padStart(3, '0')}.bin`, bytes: buf.length, blocks: packOf.filter((x) => x === p).length })),
    sizes: { packs: packs.reduce((s, b) => s + b.length, 0), light: blocks.reduce((s, b) => s + b.lightBytes, 0), stars: blocks.reduce((s, b) => s + b.count, 0) * RECORD_BYTES },
    blocks,
  };
  return { index, packs };
}
/** The level files of a directory: index.json and its packs; decodeAt(block) decodes the stars of a block. */
export function readLevelsFiles(dir = OUT_LEVELS) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  if (index.format !== LEVELS_FORMAT) throw new Error(`levels: format ${index.format}, expected ${LEVELS_FORMAT}`);
  const packs = index.packs.map((p) => { const buf = fs.readFileSync(path.join(dir, p.file)); if (buf.length !== p.bytes) throw new Error(`${p.file}: ${buf.length} bytes, the index says ${p.bytes}`); return buf; });
  const decodeAt = (bi) => { const b = index.blocks[bi]; const buf = packs[b.pack]; return decodeRecords(new Uint8Array(buf.buffer, buf.byteOffset + b.starsOffset, b.count * RECORD_BYTES), b.count, b.center, b.half); };
  return { index, packs, decodeAt };
}
/** COS-V2-18: the source_id (text) of the stars taken out as doubtful, of a directory. */
const readRemoved = (dir) => { const b = fs.readFileSync(path.join(dir, 'removed-ids.bin')); return new Set(Array.from({ length: b.length / 8 }, (_, i) => String(b.readBigInt64LE(8 * i)))); };
/** The checks (marker, 3a, 3b, 3c) on the files of a directory, either format. */
function filesChecks(levels, links) {
  const dir = levels ? OUT_LEVELS : OUT; let meta; let bin = null; let decodeAt;
  if (levels) ({ index: meta, decodeAt } = readLevelsFiles(dir));
  else {
    meta = JSON.parse(fs.readFileSync(path.join(dir, 'tiles.json'), 'utf8'));
    if (meta.format !== TILES.format) throw new Error(`tiles: format ${meta.format}, expected ${TILES.format}`);
    bin = fs.readFileSync(path.join(dir, 'tiles.bin'));
  }
  const raw = fs.readFileSync(path.join(dir, 'tiles-check.bin')); const n = meta.counts.stars;
  if (raw.length !== n * 9) throw new Error(`tiles-check.bin: ${raw.length} bytes, expected ${n * 9}`);
  const ids = new BigInt64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + n * 8)); const passes = new Uint8Array(raw.buffer.slice(raw.byteOffset + n * 8, raw.byteOffset + n * 9));
  const marker = markerCheck(meta, ids, bin, decodeAt);
  return { dir, checks: { marker: { ...marker, decoded: undefined }, ...tileChecks({ ids, passes, nonGaia: marker.decoded, links, app: readApp(), removed: readRemoved(dir) }) } };
}
function writeLevels({ meta, bin, check, links, log, ids, doubtfulIds }) {
  const named = (list) => list.map((s) => s.key); const old = path.join(OUT, 'tiles.json'); const dust = dustBytes(extinctionFor(readExtinction(), ids, fs.existsSync(old) ? { was: named(JSON.parse(fs.readFileSync(old, 'utf8')).nonGaia), now: named(meta.nonGaia) } : null), ids);
  log(`dust: ${JSON.stringify(dust.counts)}; quantisation ${JSON.stringify(dust.quantisation)}`);
  const { index, packs } = toLevels(meta, bin, probeColours(readApp().meta), { dust });
  fs.mkdirSync(OUT_LEVELS, { recursive: true });
  index.packs.forEach((p, i) => fs.writeFileSync(path.join(OUT_LEVELS, p.file), packs[i]));
  fs.writeFileSync(path.join(OUT_LEVELS, 'tiles-check.bin'), check); fs.writeFileSync(path.join(OUT_LEVELS, 'removed-ids.bin'), doubtfulIds);
  fs.writeFileSync(path.join(OUT_LEVELS, 'index.json'), `${JSON.stringify(index)}\n`);
  log(`written ${path.relative(ROOT, OUT_LEVELS)}: ${index.packs.length} packs, ${index.sizes.packs} bytes (stars ${index.sizes.stars}, light ${index.sizes.light}), index ${fs.statSync(path.join(OUT_LEVELS, 'index.json')).size} bytes`);
  const { checks } = filesChecks(true, links);
  fs.writeFileSync(path.join(OUT_LEVELS, 'checks.json'), `${JSON.stringify(checks, null, 1)}\n`);
  console.log(JSON.stringify({ packs: index.packs, sizes: index.sizes, checks }, null, 1));
  for (const w of warnings(checks)) console.error(`WARNING ${w}`);
  if (!allPass(checks)) { console.error('CHECKS FAILED'); process.exitCode = 1; }
}

function build() {
  const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${m}`);
  const sources = openSources(SOURCE, { ...RECORDED, ...LINK_FILES });
  const gcns = gcnsDistances(sources);
  // The app's own set (build-cosmos, the same functions on the same files): its Gaia stars, the pairs it drops, the 88 not from Gaia.
  const app = selectGaia(sources, gcns);
  const gcnsMissing = sources.csv('gcns-missing.csv');
  const listed = brightMissing(gcnsMissing, app.stars);
  const hipparcos = addHipparcos(listed.kept, { index: readVizier(sources.text('bayer-flamsteed-hip.tsv')), newReduction: readVizier(sources.text('hip-new-reduction.tsv')), main: readVizier(sources.text('hip-main.tsv')) });
  // COS-DUP-01: one record per star, as the app (a Gaia record the app drops is not a star of the app; it goes as a counterpart below).
  const one = oneRecordPerStar(app.stars, hipparcos.kept, sources); const appIds = new Set(one.gaiaStars.map((s) => s.id));
  const extras = one.aux.map(extraStar);
  log(`app: ${one.gaiaStars.length} Gaia stars (${app.dropped.size} dropped as duplicates, ${one.dropGaia.size} as the same star as a Hipparcos one), ${extras.length} not from Gaia (${one.dropHip.size} kept as Gaia)`);
  const D = readDistances(); if (!D.meta.statistical) throw new Error('the rule kept 1/parallax: this build is for the statistical distances'); const edge = selectEdge(D);
  const inner = selectInner(sources, gcns); const far = selectFar(); for (const s of far.stars) s.far = true;
  // COS-V2-18: the doubtful stars go first (not the ones the app drops as duplicates), those of the edge come in
  const doubtful = new Set(); const reliable = (s) => { const i = D.find(BigInt(s.id)); if (i < 0) throw new Error(`${s.id}: no distance`); s.row = i; if (!D.out(i)) return true; if (!app.dropped.has(s.id)) doubtful.add(s.id); return false; };
  inner.stars = inner.stars.filter(reliable); far.stars = far.stars.filter(reliable); const goneBefore = doubtful.size; for (const id of edge.doubtful) doubtful.add(id); for (const s of edge.stars) { s.row = D.find(BigInt(s.id)); s.far = true; far.stars.push(s); }
  log(`taken out as doubtful: ${goneBefore}, and ${edge.doubtful.size} of the edge; the edge brings ${edge.stars.length} (${JSON.stringify(edge.counts)})`);
  log(`tiles before the duplicates: ${inner.stars.length} within 100 pc, ${far.stars.length} at 100-300 pc`);

  // Duplicates 1: the pairs the app drops (its own choice).
  const innerKept = inner.stars.filter((s) => !app.dropped.has(s.id));
  // 2: the same rule on everything else (0-300 pc together), never dropping a star of the app.
  const dedup = dropTileDuplicates([...innerKept, ...far.stars], appIds);
  const removedIds = new Set(dedup.removed.flatMap((r) => [r.drop, r.keep])); const where = new Map();
  for (const s of [...innerKept, ...far.stars]) if (removedIds.has(s.id)) where.set(s.id, s.far ? 'far' : 'inner');
  const pairKinds = {}; for (const r of dedup.removed) { const k = [where.get(r.drop), where.get(r.keep)].sort().join('-'); pairKinds[k] = (pairKinds[k] ?? 0) + 1; }
  log(`duplicates: ${inner.stars.length - innerKept.length} dropped by the app's choice, ${dedup.removed.length} more (${JSON.stringify(pairKinds)})`);

  // 3b, before writing: a Gaia star of the tiles that is one of the 88 is dropped (the app keeps the Hipparcos star).
  const extraNames = new Set(extras.map((e) => e.key));
  const byAppMatch = brightMissing(gcnsMissing, dedup.stars).leftOut.filter((l) => extraNames.has(l.name) && /^DR4 has it: /.test(l.reason)).map((l) => ({ key: l.name, id: l.reason.replace(/^DR4 has it: /, ''), via: 'brightMissing (the app: 10 arcsec at J2000, G < 7.5, parallax within 20 %)' }));
  const links = appHipLinks(sources); const tileIdSet = new Set(dedup.stars.map((s) => s.id));
  const byIdentifier = identifierCounterparts(extras, links, tileIdSet).map((c) => ({ ...c, via: 'HIP -> Gaia identifier lists of the app' }));
  // By place: every Gaia star of the tiles within 10 arcsec of one of the 88 is listed; those of samePlace (1 arcsec, G within
  // 1.5 mag) are the same star. The stars at 100-300 pc have no proper motion in the raw answers: their place is that of J2017.5.
  const step = SELECTION.brightMatch.arcsec / 3600; const bands = new Set(extras.flatMap((e) => [-3, -2, -1, 0, 1, 2, 3].map((d) => Math.floor(e.dec / step) + d)));
  const place = placeCounterparts(extras, dedup.stars.filter((s) => bands.has(Math.floor(s.dec / step))), SELECTION.brightMatch.arcsec);
  const byPlace = samePlace(place).map((c) => ({ key: c.key, hip: c.hip, id: c.id, separationArcsec: c.separationArcsec, gMag: c.gMag, extraGMag: c.extraGMag, via: `place: within ${SAME_PLACE.arcsec} arcsec, G within ${SAME_PLACE.maxDeltaG} mag` }));
  const found = [...byAppMatch, ...byIdentifier, ...byPlace]; const inAppToo = [...new Map(found.filter((c) => appIds.has(c.id)).map((c) => [c.id, c])).values()];
  const dropIds = new Set(found.filter((c) => !appIds.has(c.id)).map((c) => c.id));
  let gaiaStars = dedup.stars.filter((s) => !dropIds.has(s.id));
  log(`3b before writing: ${byAppMatch.length} by the app's match, ${byIdentifier.length} by identifier, ${byPlace.length} by place (${dropIds.size} dropped; ${inAppToo.length} are stars of the app, kept)`);

  const i = process.argv.indexOf('--leaf-max'); const leafMax = i > 0 ? Number(process.argv[i + 1]) : TILES.leafMax;
  for (const s of gaiaStars) atDistance(s, D, s.row); const beyond = gaiaStars.reduce((n, s) => n + (s.dist > TILES.radiusPc ? 1 : 0), 0); const entered = gaiaStars.reduce((n, s) => n + (s.parallax < P_OUT ? 1 : 0), 0); const wide = gaiaStars.reduce((n, s) => n + (s.dist <= TILES.radiusPc && s.relErr > 0.2 ? 1 : 0), 0); log(`statistical distances: ${beyond} stars go beyond ${TILES.radiusPc} pc, ${entered} come in; ${wide} with half an interval above 20 % (drawn as 20 %)`);
  const blocks = partition([...gaiaStars, ...extras], { leafMax }); gaiaStars = null;
  const near = blocks[0].stars; const leaves = blocks.slice(1);
  const total = blocks.reduce((s, b) => s + b.stars.length, 0);
  const ids = new BigInt64Array(total); const passes = new Uint8Array(total); const nonGaia = [];
  const sourceNames = readApp().sourceNames;
  const parts = []; let offset = 0; const index = []; let k = 0;
  let maxErr = 0; let maxRatio = 0; const ratios = []; let clampedAbsG = 0; let clampedBpRp = 0; let leafBelowNear = 0; let leafBelowNearDecoded = 0; let over10 = 0; let over100 = 0;
  blocks.forEach((b, bi) => {
    const buf = encodeBlock(b.stars, b.center, b.half); const pad = (4 - (buf.length % 4)) % 4;
    const back = decodeBlock(buf, b.stars.length, b.center, b.half);
    b.stars.forEach((s, j) => {
      const e = Math.hypot(back.x[j] - s.x, back.y[j] - s.y, back.z[j] - s.z); maxErr = Math.max(maxErr, e);
      if (s.relErr !== null) { const r = e / (s.relErr * s.dist); maxRatio = Math.max(maxRatio, r); if (r > 0.1) over10 += 1; if (r > 1) over100 += 1; if (j % 16 === 0) ratios.push(r); }
      if (b.kind === 'leaf' && s.dist < TILES.nearPc) leafBelowNear += 1;
      if (b.kind === 'leaf' && Math.hypot(back.x[j], back.y[j], back.z[j]) < TILES.nearPc) leafBelowNearDecoded += 1;
      if (s.absG !== null && (s.absG < BYTE.absG.min || s.absG > BYTE.absG.min + 254 * BYTE.absG.step)) clampedAbsG += 1;
      if (s.bpRp !== null && (s.bpRp < BYTE.bpRp.min || s.bpRp > BYTE.bpRp.min + 254 * BYTE.bpRp.step)) clampedBpRp += 1;
      if (s.id === null) {
        passes[k] = 1;
        nonGaia.push({ block: bi, index: j, key: s.key, mainId: s.mainId, hip: s.hip, source: s.source, sourceName: sourceNames[s.source], parallaxMas: s.parallax, parallaxErrorMas: s.error, uncertainty: s.relErr === null ? 'unknown' : 'known', relErr: s.relErr, gMag: s.gMag, absG: s.absG, bV: s.bV, raJ2000: s.ra, decJ2000: s.dec, distPc: s.dist });
      } else {
        ids[k] = BigInt(s.id); passes[k] = s.parallax >= SELECTION.minParallaxMas && s.poe >= SELECTION.minParallaxOverError ? 1 : 0;
      }
      k += 1;
    });
    index.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.stars.length, protected: b.protected, offset, bytes: buf.length });
    parts.push(Buffer.from(buf.buffer, buf.byteOffset, buf.length), Buffer.alloc(pad)); offset += buf.length + pad;
  });
  ratios.sort((a, b) => a - b);
  const bin = Buffer.concat(parts);
  const meta = {
    format: TILES.format, note: 'COS-V2-03/04 probe data, not versioned, not used by any page. Galactic heliocentric axes, pc, as cosmos-data.js.',
    builtAt: new Date().toISOString(), tiles: { ...TILES, leafMax }, doubtful: DOUBTFUL, byte: BYTE, bytesPerStar: BYTES_PER_STAR, matrixIcrsToGalactic: GALACTIC_MATRIX,
    sources: { values: sourceNames, note: 'the source of a star not from Gaia (nonGaia[].source), as binary.flags.source of cosmos-meta.json; every other star is from Gaia DR4' },
    counts: { stars: total, gaia: total - nonGaia.length, nonGaia: nonGaia.length, near: near.length, leafStarsBelowNearPc: leafBelowNear, leafStarsBelowNearPcAfterQuantisation: leafBelowNearDecoded, leaves: leaves.length, blocks: blocks.length, inner: inner.counts, innerRejected: inner.rejected, far: far.counts, edge: edge.counts, doubtfulOut: doubtful.size, beyondByDistance: beyond, enteredByDistance: entered, maxLeaf: Math.max(...leaves.map((l) => l.stars.length)), depths: Object.fromEntries([...new Set(leaves.map((l) => l.depth))].sort((a, b) => a - b).map((d) => [d, leaves.filter((l) => l.depth === d).length])) },
    duplicates: { droppedAsTheAppDoes: inner.stars.length - innerKept.length, droppedByTheSameRule: dedup.removed.length, pairKinds, sample: dedup.removed.slice(0, 20),
      gaiaCounterpartsOfTheNonGaia: found, droppedAsCounterparts: dropIds.size, counterpartsThatAreStarsOfTheApp: inAppToo,
      byPlace: { rule: `listed: Gaia stars of the tiles within ${SELECTION.brightMatch.arcsec} arcsec of a star not from Gaia (J2000; taken back by their proper motion when known; the stars at 100-300 pc have none in the raw answers); the same star (dropped): within ${SAME_PLACE.arcsec} arcsec and G within ${SAME_PLACE.maxDeltaG} mag (G < ${SAME_PLACE.brightG} when the star's G is unknown)`, listed: place } },
    nonGaiaChain: { leftOut: listed.leftOut, excluded: hipparcos.excluded, incomplete: hipparcos.incomplete, failedSolutions: hipparcos.failedSolutions },
    sizes: { bin: bin.length, perStar: bin.length / total },
    quantisation: { positionMaxPc: maxErr, positionStepPcLargestCube: (2 * Math.max(...blocks.map((b) => b.half))) / 65535, positionBoundPcLargestCube: coordErrorMax(Math.max(...blocks.map((b) => b.half))), ofMeasurementErrorMax: maxRatio, ofMeasurementErrorMedian: ratios[Math.floor(ratios.length / 2)], ofMeasurementErrorP99: ratios[Math.floor(ratios.length * 0.99)], starsOver10PercentOfMeasurementError: over10, starsOverMeasurementError: over100, absGStep: BYTE.absG.step, bpRpStep: BYTE.bpRp.step, absGClamped: clampedAbsG, bpRpClamped: clampedBpRp, uncertaintyUnknownNotCounted: nonGaia.filter((e) => e.uncertainty === 'unknown').length },
    nonGaia, blocks: index,
  };
  const check = Buffer.alloc(total * 9); Buffer.from(ids.buffer).copy(check, 0); Buffer.from(passes.buffer).copy(check, total * 8);
  const doubtfulIds = Buffer.from(BigInt64Array.from([...doubtful].map(BigInt).sort((a, b) => (a < b ? -1 : 1))).buffer);
  if (formatArg() === 'levels') { writeLevels({ meta, bin, check, links, log, ids, doubtfulIds }); if (!process.argv.includes('--planes')) return; } // COS-V2-06; format /2 in tmp/cos-v2-03 is left as it is, or (--planes) written too
  const marker = markerCheck(meta, ids, bin);
  const checks = { marker: { ...marker, decoded: undefined }, ...tileChecks({ ids, passes, nonGaia: marker.decoded, links, app: readApp(), removed: doubtful }) };
  meta.checks = checks;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'tiles.bin'), bin);
  fs.writeFileSync(path.join(OUT, 'tiles-check.bin'), check); fs.writeFileSync(path.join(OUT, 'removed-ids.bin'), doubtfulIds);
  fs.writeFileSync(path.join(OUT, 'tiles.json'), `${JSON.stringify(meta)}\n`);
  log('written');
  console.log(JSON.stringify({ counts: meta.counts, sizes: { ...meta.sizes, check: check.length }, duplicates: { ...meta.duplicates, sample: undefined }, quantisation: meta.quantisation, checks }, null, 1));
  for (const w of warnings(checks)) console.error(`WARNING ${w}`);
  if (!allPass(checks)) { console.error('CHECKS FAILED'); process.exitCode = 1; }
}

/** --check: the checks on the files alone (tiles.json, tiles.bin, tiles-check.bin; the app's files; the identifier lists). */
function checkFiles() {
  const { dir, checks } = filesChecks(formatArg() === 'levels', appHipLinks(openSources(SOURCE, LINK_FILES)));
  fs.writeFileSync(path.join(dir, 'checks.json'), `${JSON.stringify(checks, null, 1)}\n`);
  console.log(JSON.stringify(checks, null, 1));
  for (const w of warnings(checks)) console.error(`WARNING ${w}`);
  if (!allPass(checks)) { console.error('CHECKS FAILED'); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const run = process.argv.includes('--fetch') ? fetchFar : process.argv.includes('--check') ? checkFiles : build;
  Promise.resolve().then(run).catch((e) => { console.error(e); process.exitCode = 1; });
}
