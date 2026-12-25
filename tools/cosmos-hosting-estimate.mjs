// COS-V2-05: how much the depth tiers of Living Cosmos v2 (100-1000 pc) would take on the server, in the format of the probe tiles
// (COS-V2-03/04: 9 bytes per star, cubes of an octree, tiles.json, the summed light). No download: only the counts of COS-V2-01
// (tmp/cosmos-tiers-survey.json), the real tiles of 0-300 pc (tmp/cos-v2-03) and the parameters of tools/cosmos-tiles-build.mjs.
//
// - Stars per tier: the survey's counts with the exclusions of the tiles tool (an environment or crowded-field solution is not
//   taken beyond 100 pc; within 100 pc the rejections of the real build), plus the stars not from Gaia, minus their counterparts.
// - Cubes: the tree of buildTree (cosmos-tiles-build.mjs) on simulated places. Within 300 pc the counts per 50 pc shell and the
//   directions are those of the real tiles; beyond, the survey's counts per shell and the directions of the real stars of 250-300 pc
//   (model A), or the same made flatter by a disc of scale height 300 pc (model B). Large sets are simulated thinned by k with a
//   cube limit of leafMax / k (the same tree, statistically); checked on the real tiles.
// - The summed light, if stored (today the probe computes it when it loads every star): Float32 sums of every level of a cube.
// - What a visitor downloads: the levels chooseLevels draws (budget 1.5 M), at the first view (the view "near" of the probe, at the
//   Sun) and along the approach of ?path=1 (700 pc -> 2.4 pc, 60 steps): with one file per cube (whole files), or with packs whose
//   cubes are stored level by level (one HTTP range per cube). Exact on the real tiles; beyond, the same choice without its
//   floor of faint stars (checked against the exact choice on the real tiles).
//
// Usage: node tools/cosmos-hosting-estimate.mjs   -> tmp/cosmos-hosting-estimate.json and docs/cosmos-hosting-estimate.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TILES, buildTree } from './cosmos-tiles-build.mjs';
import { BYTES_PER_STAR, decodeBlock, readTiles } from '../src/lab/cosmos-probe/probe-tiles.js';
import { PER_LEVEL, boxDistance, cameraFrame, chooseLevels, levelFor, levelsOf, sphereInView, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { DEFAULT_BUDGET, LOD_VIEWS, PATH_STEPS, pathViews } from '../src/lab/cosmos-probe/probe-lod-app.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const TIERS = Object.freeze([100, 200, 300, 500, 750, 1000]);
export const SHELL = 50; // pc: the bins of the survey
export const PACK_TARGET = 16 * 1024 * 1024; // bytes: a pack is the largest subtree of the octree that fits
export const DISC_SCALE_HEIGHT = 300; // pc, model B (the thin disc near the Sun, order of magnitude)
export const SIM_MAX = 3_000_000; // simulated places at most (k = the smallest power of 2 that keeps N / k below)
/** The summed light of one level of a cube, stored: PER_LEVEL Float32 sums, the brightest (Float32) and the level (Int32). */
export const LIGHT_BYTES_PER_LEVEL = PER_LEVEL * 4 + 4 + 4;
const VIEW = { aspect: 16 / 9, heightPx: 1080 }; // the frame of the probe runs (1920 x 1080)

// ---- Stars per tier.
/**
 * The stars of the tiles within each tier, at each threshold. survey: tmp/cosmos-tiers-survey.json; inner: { 5, 20 } the Gaia stars
 * within 100 pc after the exclusions of the real builds; nonGaia: the stars not from Gaia; counterparts: { 5, 20 } the Gaia stars
 * dropped as counterparts of those, { inner, far } (within 100 pc, at 100-300 pc).
 */
export function tierStars(survey, { inner, nonGaia, counterparts }) {
  const out = {};
  for (const [q, key] of [[20, 'now'], [5, 'wide']]) {
    const shells = survey.shells.map((s) => ({ pc: s.shellPc, stars: s.shellPc[0] === 0 ? inner[q] : s[key].starsWithoutEnvironment, archive: s[key].stars, environmentOrCrowded: s[key].environmentOrCrowded }));
    out[q] = TIERS.map((R) => {
      const gaia = shells.filter((s) => s.pc[1] <= R).reduce((n, s) => n + s.stars, 0) - counterparts[q].inner - (R > 100 ? counterparts[q].far : 0);
      return { tierPc: R, gaia, nonGaia, stars: gaia + nonGaia };
    });
  }
  return out;
}

// ---- The tree on simulated places.
/** A small fast generator (mulberry32). */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/**
 * Places for a list of shells [{ r0, r1, n }]: radius uniform in volume, direction drawn from pools[shellIndex] (Float32 x, y, z
 * unit vectors; the last pool for the shells beyond). flatten: a disc scale height (pc) or null: a direction at radius r is kept
 * with probability exp(-(r - r0pool) |z| / h). Returns { points, near } (near: those nearer than nearPc, not in the tree).
 */
export function simulatePlaces(shells, pools, { k = 1, flatten = null, poolPc = 275, nearPc = TILES.nearPc, seed = 1 } = {}) {
  const rand = rng(seed); const points = []; let near = 0;
  shells.forEach((s, i) => {
    const pool = pools[Math.min(i, pools.length - 1)]; const m = pool.length / 3; let n = Math.round(s.n / k);
    while (n > 0) {
      const r = Math.cbrt(s.r0 ** 3 + rand() * (s.r1 ** 3 - s.r0 ** 3)); const j = Math.floor(rand() * m) * 3;
      const ux = pool[j]; const uy = pool[j + 1]; const uz = pool[j + 2];
      if (flatten && r > poolPc && rand() > Math.exp(-((r - poolPc) * Math.abs(uz)) / flatten)) continue;
      n -= 1; if (r < nearPc) { near += 1; continue; }
      points.push({ x: ux * r, y: uy * r, z: uz * r });
    }
  });
  return { points, near: near * k };
}
/** The leaves of buildTree on thinned places, their counts brought back (x k). */
export function simulatedLeaves(points, R, k, { leafMax = TILES.leafMax, maxDepth = TILES.maxDepth } = {}) {
  return buildTree(points, { half: R, leafMax: leafMax / k, maxDepth }).map((l) => ({ center: l.center, half: l.half, depth: l.depth, count: l.stars.length * k }));
}
export const thinning = (n) => { let k = 1; while (n / k > SIM_MAX && k < 1024) k *= 2; return k; };

// ---- Bytes and files.
/** The bytes of the summed light of a cube of n stars, stored. */
export const lightBytes = (n) => levelsOf(n).length * LIGHT_BYTES_PER_LEVEL;
/** A cube's bytes in tiles.bin: 9 per star, padded to 4. */
export const blockBytes = (n) => Math.ceil((n * BYTES_PER_STAR) / 4) * 4;
/**
 * Packs: every cube goes to the largest cube of the octree above it (its ancestor at the smallest depth) whose cubes together take
 * at most `target` bytes (stars + light); a cube larger than that is a pack alone. Returns [{ key, bytes, cubes }].
 */
export function packs(leaves, R, target = PACK_TARGET) {
  const anc = (l, d) => { const h = R / 2 ** d; return `${d}:${[0, 1, 2].map((a) => Math.floor((l.center[a] + R) / (2 * h))).join(',')}`; };
  const size = (l) => blockBytes(l.count) + lightBytes(l.count);
  const totals = new Map(); for (const l of leaves) for (let d = 0; d <= l.depth; d += 1) { const key = anc(l, d); totals.set(key, (totals.get(key) ?? 0) + size(l)); }
  const out = new Map();
  for (const l of leaves) {
    let key = anc(l, l.depth); for (let d = 0; d <= l.depth; d += 1) { const kk = anc(l, d); if (totals.get(kk) <= target) { key = kk; break; } }
    const p = out.get(key) ?? { key, bytes: 0, cubes: 0 }; p.bytes += size(l); p.cubes += 1; out.set(key, p);
  }
  return [...out.values()];
}

// ---- What a visitor downloads.
/**
 * The stars drawn per cube for a view: chooseLevels when the cubes have their sums (exact), otherwise the same rule without the
 * floor of faint stars (c = min(n, kappa P^2) within the budget). Returns per leaf { visible, drawn (instances), j }.
 */
export function drawnPerLeaf(leaves, view, { budget = DEFAULT_BUDGET, nearCount = 0, exact = false } = {}) {
  const frame = cameraFrame(view, VIEW.aspect, VIEW.heightPx);
  if (exact) {
    const r = chooseLevels(leaves, frame, { budget, nearCount });
    return r.choice.map((c, i) => { const L = leaves[i].summary.levels; return { visible: c.visible, j: c.j, drawn: !c.visible ? 0 : c.f > 0 ? L[c.j + 1] : L[c.j] }; });
  }
  const P2 = leaves.map((l) => { if (!sphereInView(frame, l.center, l.half * Math.sqrt(3))) return -1; const d = boxDistance(frame.position, l.center, l.half); return d <= 0 ? Infinity : ((l.half * frame.focalPx) / d) ** 2; });
  const total = (kappa) => leaves.reduce((s, l, i) => s + (P2[i] < 0 ? 0 : Math.min(l.count, P2[i] === Infinity ? l.count : kappa * P2[i])), nearCount);
  let lo = -30; let hi = 30; for (let it = 0; it < 80; it += 1) { const mid = (lo + hi) / 2; if (total(10 ** mid) <= budget) lo = mid; else hi = mid; }
  const kappa = 10 ** lo;
  return leaves.map((l, i) => {
    if (P2[i] < 0) return { visible: false, j: 0, drawn: 0 };
    const c = Math.min(l.count, P2[i] === Infinity ? l.count : kappa * P2[i]); const L = levelsOf(l.count); const { j, f } = levelFor(L, c);
    return { visible: true, j, drawn: f > 0 ? L[j + 1] : L[j] };
  });
}
/**
 * The bytes downloaded for a set of views (the union, a cube or a range fetched once): with one file per cube (every visible cube
 * whole: its light and its stars), and with level-by-level packs (per visible cube the prefix of its levels up to what is drawn,
 * with the light of those levels). base: the bytes always downloaded (tiles.json, the near block).
 */
export function downloads(leaves, views, opts) {
  const whole = new Set(); const prefix = new Map();
  for (const v of views) drawnPerLeaf(leaves, v, opts).forEach((d, i) => {
    if (!d.visible) return; whole.add(i);
    const p = prefix.get(i) ?? { drawn: 0, j: -1 }; prefix.set(i, { drawn: Math.max(p.drawn, d.drawn), j: Math.max(p.j, d.j + (d.drawn > levelsOf(leaves[i].count)[d.j] ? 1 : 0)) });
  });
  let perCube = 0; for (const i of whole) perCube += blockBytes(leaves[i].count) + lightBytes(leaves[i].count);
  let packed = 0; for (const [, p] of prefix) packed += p.drawn * BYTES_PER_STAR + (p.j + 1) * LIGHT_BYTES_PER_LEVEL;
  return { cubesVisible: whole.size, perCubeFiles: perCube, levelPacks: packed, starsDrawnUnion: [...prefix.values()].reduce((s, p) => s + p.drawn, 0) };
}

// ---- The real tiles.
function readReal() {
  const dir = path.join(ROOT, 'tmp', 'cos-v2-03');
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'tiles.json'), 'utf8')); const bin = fs.readFileSync(path.join(dir, 'tiles.bin'));
  const arrays = readTiles(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), () => [0.5, 0.5, 0.5]);
  const leaves = arrays.blocks.filter((b) => b.kind === 'leaf').map((b) => ({ center: b.center, half: b.half, depth: b.depth, count: b.count, first: b.first }));
  // Per 50 pc shell: the count and a pool of directions (all the stars, as unit vectors).
  const counts = new Array(6).fill(0); const dirs = Array.from({ length: 6 }, () => []);
  for (let i = 0; i < arrays.count; i += 1) {
    const x = arrays.position[i * 3]; const y = arrays.position[i * 3 + 1]; const z = arrays.position[i * 3 + 2]; const r = Math.hypot(x, y, z); const s = Math.min(5, Math.floor(r / SHELL));
    counts[s] += 1; if (r > 0) dirs[s].push(x / r, y / r, z / r);
  }
  const hosted = { ...meta }; for (const k of ['checks', 'duplicates', 'nonGaiaChain', 'quantisation', 'builtAt', 'note']) delete hosted[k];
  const blocksJson = JSON.stringify(meta.blocks).length; const fixedJson = JSON.stringify({ ...hosted, blocks: [] }).length;
  return { meta, bin, arrays, leaves, near: arrays.blocks.find((b) => b.kind === 'near'), counts, pools: dirs.map((d) => Float32Array.from(d)), json: { file: fs.statSync(path.join(dir, 'tiles.json')).size, fixed: fixedJson, perBlock: blocksJson / meta.blocks.length } };
}

const mb = (b) => `${(b / 1e6).toFixed(1)} MB`; const mb2 = (b) => `${(b / 1e6).toFixed(2)} MB`; const num = (n) => Math.round(n).toLocaleString('en-US');
const pct = (a, b) => `${a - b >= 0 ? '+' : ''}${((100 * (a - b)) / b).toFixed(a === b ? 0 : Math.abs((a - b) / b) < 1e-4 ? 4 : 2)} %`;

// ---- The report (docs/cosmos-hosting-estimate.md).
export const QUOTA = Object.freeze({ mb: 2000, usedMb: 406, asOf: '2026-12-17', source: 'docs/audit-2026-12.md, addendum' });
const modelName = (m) => (m === 'real' ? 'tiles' : m);
/** The markdown report of a result of main(). */
export function renderDoc(r) {
  const P = r.parameters; const c = r.check; const free = QUOTA.mb - QUOTA.usedMb;
  const L = [];
  L.push('# Living Cosmos v2: hosting estimate for the depth tiers (100–1000 pc)', '');
  L.push(`Computed on ${r.ranAt.slice(0, 10)} by \`node tools/cosmos-hosting-estimate.mjs\` (COS-V2-05). Estimate only: nothing is downloaded from the Gaia archive and the application is not changed.`, '');
  L.push('**Inputs.**');
  L.push('- The star counts of COS-V2-01 (`tmp/cosmos-tiers-survey.json`, summarised in `docs/cosmos-tiers-survey.md`).');
  L.push('- The real probe tiles of 0–300 pc at poe ≥ 5 (`tmp/cos-v2-03`, as rebuilt by COS-DUP-01).');
  L.push(`- The parameters of \`tools/cosmos-tiles-build.mjs\`: at most ${num(P.leafMax)} stars per cube, octree depth at most ${P.maxDepth}, the stars nearer than ${P.nearPc} pc in a block of their own, ${P.bytesPerStar} bytes per star (padded to 4 per cube).`);
  L.push(`- The summed light of the probe (\`probe-lod-math.js\`): ${P.perLevel} sums per level of a cube. Stored as Float32, with the brightest star and the level size, that is ${P.lightBytesPerLevel} bytes per level. The levels of a cube are 0, 16, 32, … doubling, then its count.`);
  L.push(`- What a visitor downloads: the levels the probe's chooseLevels draws, with a budget of ${num(P.budget)} stars in a ${P.view.heightPx}-pixel frame of aspect 16:9.`);
  L.push('  - The **first view** is the probe\'s view "near", at the Sun.');
  L.push(`  - The **exploration** is the probe's approach of \`?path=1\`: ${P.pathSteps} steps from 700 pc out to 2.4 pc, counting every cube or range once.`);
  L.push('- MB means 10^6 bytes. The near block and `tiles.json` are counted in every download.', '');

  L.push('## Size and files', '');
  L.push('| poe | Tier (pc) | Places | Stars | Cubes | Star data | Metadata | Summed light | **Total** | Files, one per cube | Files, packs | Largest pack |');
  L.push('|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const x of r.rows) L.push(`| ≥ ${x.threshold} | ${x.tierPc} | ${modelName(x.model)} | ${num(x.stars)} | ${num(x.blocks)} | ${mb(x.data)} | ${mb2(x.meta)} | ${mb(x.light)} | **${mb(x.total)}** | ${num(x.files.perCube)} | ${num(x.files.packs)} | ${mb(x.files.packMaxBytes)} |`);
  L.push('');
  L.push('- **Places.** "tiles" means the counts per 50 pc shell and the directions are those of the real tiles. At poe ≥ 20 they are scaled per 100 pc shell by the survey\'s ratio.');
  L.push('  - **A** takes the survey\'s counts beyond 300 pc, with the directions of the real stars of 250–300 pc.');
  L.push(`  - **B** is the same, made flatter by a disc of scale height ${DISC_SCALE_HEIGHT} pc beyond 275 pc.`);
  L.push('  - The two bracket the unknown shape of the sky beyond the tiles.');
  L.push('- **Cubes** are the cubes of the octree plus the near block.');
  L.push('- **Metadata** is `tiles.json` without its build reports (checks, duplicates, quantisation), which a server does not need.');
  L.push('- **Summed light** is the bytes it would take if stored. Today the probe computes it when it loads, which needs every star.');
  L.push('- **Files, one per cube** counts every cube and `tiles.json`.');
  L.push('- **Files, packs** counts the packs, the near block and `tiles.json` (see "The proposed grouping").', '');

  L.push('## What a visitor downloads', '');
  L.push('| poe | Tier (pc) | Places | First view, one file per cube | First view, level packs | Exploration, one file per cube | Exploration, level packs | Cubes seen (first / exploration) |');
  L.push('|---|---:|---|---:|---:|---:|---:|---:|');
  for (const x of r.rows) L.push(`| ≥ ${x.threshold} | ${x.tierPc} | ${modelName(x.model)} | ${mb(x.firstView.perCubeFiles)} | ${mb(x.firstView.levelPacks)} | ${mb(x.path.perCubeFiles)} | ${mb(x.path.levelPacks)} | ${num(x.firstView.cubesVisible)} / ${num(x.path.cubesVisible)} |`);
  L.push('');
  L.push('- **One file per cube:** a cube is used only whole, so every cube in view is downloaded with all its stars and its light.');
  L.push('- **Level packs:** only the prefix of a cube\'s stars up to the level drawn is fetched, plus the light of those levels, with one HTTP range per cube.');
  L.push('- The budget fixes how many stars are drawn, so with level packs the first view grows only slowly with the tier. With one file per cube it grows with the number of cubes in view.');
  L.push('- The exploration passes through the outside view of the whole tier. With one file per cube that view alone fetches nearly every cube.', '');

  L.push('## Check on the real tiles (0–300 pc, poe ≥ 5)', '');
  L.push('The same estimate, run on the tier the real tiles cover, against the real tiles:', '');
  L.push('| Quantity | Estimate | Real | Deviation |');
  L.push('|---|---:|---:|---:|');
  for (const v of c.validation) L.push(`| ${v.what} | ${num(v.estimate)} | ${num(v.real)} | ${v.deviation >= 0 ? '+' : ''}${num(v.deviation)} (${pct(v.estimate, v.real)}) |`);
  L.push('');
  L.push(`- **The file.** \`tiles.bin\` is ${num(c.bytes.real)} bytes. The ${num(c.stars.real)} stars × 9 bytes, each cube padded to 4, give exactly that.`);
  L.push('  - The COS-V2-04 file, before COS-DUP-01 removed 3 duplicate records, had 6,352,079 stars and 57,169,144 bytes.');
  L.push('  - The star-data deviation in the table comes from the simulated cubes padding to 4 differently.');
  L.push(`- **Cube counts.** The tree on simulated places gave ${c.simulatedOnRealShells.map((s) => s.leaves).join(', ')} cubes (thinning k = ${[...new Set(c.simulatedOnRealShells.map((s) => s.k))].join(', ')}, two seeds each).`);
  L.push(`  - The real places thinned by k = ${c.thinnedReal.map((s) => s.k).join(', ')} gave ${c.thinnedReal.map((s) => s.leaves).join(', ')}.`);
  L.push(`  - The real tiles have ${num(c.realTotal.blocks - 1)} cubes, so the thinning used for the large tiers does not change the cube count here.`);
  L.push(`- **Level choice.** Beyond the real tiles the level per cube is chosen without the probe's floor of faint stars, because that floor needs every star. On the real tiles this choice differs from chooseLevels in ${Object.entries(c.downloadsReal.cubesDiffering).map(([n, d]) => `${d} cubes (view ${n})`).join(', ')}.`);
  L.push('- **Metadata.** The hosted `tiles.json` is measured on the real file, so it is not an independent check.');
  L.push(`  - The real file is ${num(r.json.file)} bytes with its build reports.`);
  L.push(`  - Without them it is ${num(r.json.fixed)} bytes fixed plus about ${Math.round(r.json.perBlock)} bytes per cube.`, '');

  L.push('## The proposed grouping', '');
  L.push(`**Region packs, stored level by level.** A pack is the largest subtree of the octree whose cubes together take at most ${PACK_TARGET / 1024 / 1024} MiB (stars and light).`);
  L.push('- Inside a pack each cube is written level by level: its brightest 16 stars, then up to 32, and so on, each level followed by its light.');
  L.push('- A visitor fetches, per cube in view, one HTTP range: the prefix up to the level drawn.');
  L.push('- `tiles.json` gives each cube its pack, its offset and the offset of each level.', '');
  L.push('Why:');
  L.push(`- **Fewer files.** One file per cube means up to ${num(Math.max(...r.rows.map((x) => x.files.perCube)))} files at 1000 pc; packs mean ${num(Math.min(...r.rows.filter((x) => x.tierPc === 1000).map((x) => x.files.packs)))}–${num(Math.max(...r.rows.filter((x) => x.tierPc === 1000).map((x) => x.files.packs)))}. The upload goes through cPanel / WinSCP, and the account counts files too.`);
  L.push('- **Regions keep neighbours together.** The cubes a view sees are neighbours in space, so they fall in a few packs, and a pack can be cached as one object.');
  L.push('- **Levels make the first view small.** A far cube needs only its brightest stars.');
  const f1000 = r.rows.filter((x) => x.threshold === 5 && x.tierPc === 1000);
  L.push(`  At 1000 pc (poe ≥ 5) the first view fetches ${f1000.map((x) => mb(x.firstView.levelPacks)).join(' / ')} (models ${f1000.map((x) => x.model).join(' / ')}) instead of ${f1000.map((x) => mb(x.firstView.perCubeFiles)).join(' / ')} with whole cubes.`);
  L.push('- **Why not one pack per level of the whole sky.** The deep levels hold nearly all the stars, so such a pack would be nearly the whole tier, and a view would still need ranges inside it.', '');
  L.push('What it needs:');
  L.push('- the tiles tool to write the cubes level by level. The stars of a cube are already sorted brightest first, so a level is a prefix, but today each cube is stored as six planes (x, y, z, colour, brightness, error) over all its stars, and a prefix of the cube is not a prefix of the bytes;');
  L.push('- the light to be stored;');
  L.push('- the server to answer HTTP Range requests for these files.', '');

  L.push('## Against the account quota', '');
  L.push(`The cPanel account has ${num(QUOTA.mb)} MB, of which ${num(QUOTA.usedMb)} MB were used on ${QUOTA.asOf} (${QUOTA.source}). That leaves ${num(free)} MB.`, '');
  L.push('| Tier (pc) | Largest total, poe ≥ 20 | Of the free space | Largest total, poe ≥ 5 | Of the free space |');
  L.push('|---:|---:|---:|---:|---:|');
  for (const R of TIERS) {
    const t = (q) => Math.max(...r.rows.filter((x) => x.threshold === q && x.tierPc === R).map((x) => x.total));
    L.push(`| ${R} | ${mb(t(20))} | ${((100 * t(20)) / 1e6 / free).toFixed(0)} % | ${mb(t(5))} | ${((100 * t(5)) / 1e6 / free).toFixed(0)} % |`);
  }
  L.push('');
  L.push('The proxy cache shares the same account; its caps add up to about 900 MB (docs/audit-2026-12.md).', '');

  L.push('## Limits of the estimate', '');
  L.push('- **Places beyond 300 pc.** They are not known, so models A and B bracket them.');
  L.push('  - The directions are those of the 250–300 pc shell. The longitude anisotropy seen there (about ±18 %) is carried outward unchanged.');
  const ab = r.rows.filter((x) => x.model === 'A').map((a) => { const b = r.rows.find((x) => x.model === 'B' && x.threshold === a.threshold && x.tierPc === a.tierPc); return { cubes: Math.abs(b.blocks - a.blocks) / a.blocks, total: Math.abs(b.total - a.total) / a.total }; });
  L.push(`  - The cube counts of A and B differ by up to ${(100 * Math.max(...ab.map((x) => x.cubes))).toFixed(0)} %, not always in the same direction: the octree splits by eight, and the counts move with the seed. The totals differ by at most ${(100 * Math.max(...ab.map((x) => x.total))).toFixed(1)} %, because the star data does not depend on the places.`);
  L.push(`  - Per tier, two seeds gave: ${r.rows.filter((x) => x.model !== 'real').map((x) => `${x.tierPc}/${x.threshold}/${x.model} ${x.simulated.leavesSeeds.join('–')}`).join('; ')} (tier pc / poe / model).`);
  L.push('- **Star counts beyond 100 pc** follow the survey with the rule of the tiles: a source with an environment or crowded-field solution is not taken.');
  L.push(`  - Within 100 pc the counts follow the rejections of the real builds: ${num(r.formula.innerWide.result)} Gaia stars at poe ≥ 5 and ${num(r.formula.innerNow.result)} at poe ≥ 20, the latter equal to the application.`);
  L.push(`  - The ${num(r.stars[5][0].nonGaia)} stars not from Gaia are added everywhere.`);
  L.push(`  - Their Gaia counterparts are known only at poe ≥ 5 (${r.formula.counterparts[5].inner} within 100 pc, ${r.formula.counterparts[5].far} beyond); at poe ≥ 20 they are taken as 0.`);
  L.push('- **Summed light** is not stored today. Its bytes are for the format proposed here.');
  L.push('- **Downloads** are for the probe\'s budget and views. A visitor who turns around at every step fetches more. The browser cache and HTTP compression are not counted; the 9-byte planes compress little.');
  L.push('- **Range requests on the hosting** are not checked here (no deploy). Without them a pack is fetched whole, and the first view grows towards the whole packs in view.');
  L.push('');
  return `${L.join('\n')}\n`;
}

function main() {
  const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${m}`);
  const survey = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'cosmos-tiers-survey.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-meta.json'), 'utf8'));
  const real = readReal(); log(`real tiles: ${real.arrays.count} stars, ${real.meta.blocks.length} blocks`);
  const m = real.meta;
  // Within 100 pc, Gaia: the survey's count minus the rejections of the real builds, plus the flagged stars of the DPAC sample.
  const innerWide = survey.shells[0].wide.stars - m.counts.innerRejected.doubtfulNotConfirmed - m.counts.innerRejected.within10NotConfirmed + m.counts.inner.flaggedButInNearestStarsDynamics;
  const notConfirmed = Object.values(app.selection.notConfirmed).reduce((a, b) => a + b, 0);
  const innerNow = survey.shells[0].now.stars - notConfirmed + app.selection.added.flaggedButInNearestStarsDynamics - app.selection.duplicatesDropped - app.sameStar.pairs.filter((p) => p.keep === 'hipparcos').length;
  const nonGaia = m.counts.nonGaia;
  // The counterparts dropped in the real tiles (poe >= 5): within 100 pc, those the real count there lacks; at poe >= 20 they are
  // not known (no real tiles): taken as 0.
  const within100 = real.counts[0] + real.counts[1]; const innerDropped = innerWide + nonGaia - within100;
  const counterparts = { 5: { inner: innerDropped, far: m.duplicates.droppedAsCounterparts - innerDropped }, 20: { inner: 0, far: 0 } };
  const stars = tierStars(survey, { inner: { 5: innerWide, 20: innerNow }, nonGaia, counterparts });
  const formula = { counterparts, within100Real: within100, innerWide: { survey: survey.shells[0].wide.stars, rejected: m.counts.innerRejected, flaggedKept: m.counts.inner.flaggedButInNearestStarsDynamics, result: innerWide },
    innerNow: { survey: survey.shells[0].now.stars, notConfirmed, flaggedKept: app.selection.added.flaggedButInNearestStarsDynamics, duplicates: app.selection.duplicatesDropped, sameStar: app.sameStar.pairs.filter((p) => p.keep === 'hipparcos').length, result: innerNow, app: app.counts.bySource['Gaia DR4'] } };

  // ---- Shell counts for the simulation (per 50 pc): within 300 pc those of the real tiles (poe >= 5; at poe >= 20 scaled per
  // 100 pc shell by the survey); beyond, the survey's 100-250 pc shells split by volume.
  const realShell = real.counts; // poe >= 5, 0-300 pc, per 50 pc
  const shellsFor = (q, R) => {
    const list = [];
    for (let r0 = 0; r0 < R; r0 += SHELL) {
      const r1 = r0 + SHELL; let n;
      if (r1 <= 300) {
        const s100 = Math.floor(r0 / 100);
        const ratio = q === 5 ? 1 : s100 === 0 ? (innerNow + nonGaia) / (innerWide + nonGaia) : survey.shells[s100].now.starsWithoutEnvironment / survey.shells[s100].wide.starsWithoutEnvironment;
        n = realShell[r0 / SHELL] * ratio;
      } else {
        const s = survey.shells.find((x) => r0 >= x.shellPc[0] && r1 <= x.shellPc[1]); const [a, b] = s.shellPc;
        n = s[q === 5 ? 'wide' : 'now'].starsWithoutEnvironment * ((r1 ** 3 - r0 ** 3) / (b ** 3 - a ** 3));
      }
      list.push({ r0, r1, n });
    }
    return list;
  };

  // ---- Checks on the real tiles (0-300 pc, poe >= 5).
  const check = { stars: { estimate: stars[5][2].stars, real: real.arrays.count }, bytes: { real: real.bin.length, estimateExactBlocks: real.meta.blocks.reduce((s, b) => s + blockBytes(b.count), 0) } };
  const simReal = [];
  for (const k of [1, 2, 4, 8]) for (const seed of [1, 2]) {
    const { points, near } = simulatePlaces(shellsFor(5, 300), real.pools, { k, seed });
    const leaves = simulatedLeaves(points, 300, k); simReal.push({ k, seed, leaves: leaves.length, near, stars: points.length * k + near });
  }
  // The thinning alone, on the real places: every k-th star of the real tiles, cube limit leafMax / k.
  const thinReal = [];
  for (const k of [2, 4, 8]) {
    const pts = []; for (let i = 0; i < real.arrays.count; i += k) { const x = real.arrays.position[i * 3]; const y = real.arrays.position[i * 3 + 1]; const z = real.arrays.position[i * 3 + 2]; if (Math.hypot(x, y, z) >= TILES.nearPc) pts.push({ x, y, z }); }
    thinReal.push({ k, leaves: simulatedLeaves(pts, 300, k).length });
  }
  log(`checks: real leaves ${real.leaves.length}; simulated ${simReal.map((s) => `${s.k}/${s.seed}:${s.leaves}`).join(' ')}; thinned real ${thinReal.map((s) => `${s.k}:${s.leaves}`).join(' ')}`);

  // ---- Downloads on the real tiles: exact (chooseLevels) and the rule without its floor.
  const summaries = real.leaves.map((l) => ({ ...l, summary: summariseBlock(real.arrays, l.first, l.count, l.center) }));
  const nearBytes = blockBytes(real.near.count);
  const path60 = pathViews(PATH_STEPS).map((p) => p.view);
  const realDl = {};
  for (const exact of [true, false]) {
    const opts = { nearCount: real.near.count, exact };
    realDl[exact ? 'exact' : 'withoutFloor'] = { first: downloads(summaries, [LOD_VIEWS.near], opts), path: downloads(summaries, path60, opts), views: Object.fromEntries(Object.entries(LOD_VIEWS).map(([n, v]) => [n, downloads(summaries, [v], opts)])) };
  }
  // Per cube: does the rule without its floor choose the same level as chooseLevels?
  realDl.cubesDiffering = Object.fromEntries(Object.entries(LOD_VIEWS).map(([n, v]) => {
    const e = drawnPerLeaf(summaries, v, { nearCount: real.near.count, exact: true }); const p = drawnPerLeaf(summaries, v, { nearCount: real.near.count });
    return [n, e.filter((x, i) => x.visible !== p[i].visible || x.j !== p[i].j || x.drawn !== p[i].drawn).length];
  }));
  log('downloads on the real tiles done');

  // ---- The tiers.
  const metaBytes = (blocks) => Math.round(real.json.fixed + real.json.perBlock * blocks);
  const rows = [];
  for (const q of [20, 5]) for (const R of TIERS) for (const model of R > 300 ? ['A', 'B'] : ['real']) {
    const shells = shellsFor(q, R); const total = shells.reduce((s, x) => s + x.n, 0); const k = thinning(total);
    const runs = [1, 2].map((seed) => { const { points, near } = simulatePlaces(shells, real.pools, { k, seed, flatten: model === 'B' ? DISC_SCALE_HEIGHT : null }); return { leaves: simulatedLeaves(points, R, k), near }; });
    const leaves = runs[0].leaves; const near = Math.round(runs[0].near);
    const st = stars[q][TIERS.indexOf(R)].stars;
    const data = leaves.reduce((s, l) => s + blockBytes(l.count), 0) * (st / (leaves.reduce((s, l) => s + l.count, 0) + near)) + blockBytes(near);
    const light = leaves.reduce((s, l) => s + lightBytes(l.count), 0);
    const blocks = leaves.length + 1; const metaB = metaBytes(blocks);
    const pk = packs(leaves, R);
    const opts = { nearCount: near };
    const first = downloads(leaves, [LOD_VIEWS.near], opts); const pathDl = downloads(leaves, path60, opts);
    const base = metaB + blockBytes(near);
    rows.push({ threshold: q, tierPc: R, model, stars: st, simulated: { k, total: Math.round(total), leavesSeeds: runs.map((r) => r.leaves.length) }, blocks, data: Math.round(data), meta: metaB, light, total: Math.round(data) + metaB + light,
      files: { perCube: blocks + 1, packs: pk.length + 2, packMaxBytes: Math.max(...pk.map((p) => p.bytes)), packMeanBytes: pk.reduce((s, p) => s + p.bytes, 0) / pk.length },
      firstView: { perCubeFiles: base + first.perCubeFiles, levelPacks: base + first.levelPacks, cubesVisible: first.cubesVisible }, path: { perCubeFiles: base + pathDl.perCubeFiles, levelPacks: base + pathDl.levelPacks, cubesVisible: pathDl.cubesVisible } });
    log(`poe >= ${q}, ${R} pc, model ${model}: ${st} stars, ${blocks} blocks (k ${k}), ${mb(Math.round(data) + metaB + light)}`);
  }

  // The same tree, at 0-300 pc poe >= 5, for the real tiles (the check of the whole estimate).
  const r300 = rows.find((r) => r.threshold === 5 && r.tierPc === 300);
  const realTotal = { blocks: real.meta.blocks.length, data: real.bin.length, meta: metaBytes(real.meta.blocks.length), light: real.leaves.reduce((s, l) => s + lightBytes(l.count), 0) };
  const realPacks = packs(real.leaves, 300);
  const realBase = realTotal.meta + nearBytes; const ex = realDl.exact;
  const validation = [
    ['Stars', r300.stars, real.arrays.count],
    ['Blocks (cubes + the near block)', r300.blocks, realTotal.blocks],
    ['Star data, bytes (tiles.bin)', r300.data, realTotal.data],
    ['Star data from the real cube counts, bytes', check.bytes.estimateExactBlocks, realTotal.data],
    ['Summed light, bytes (not stored today: computed from the real cube counts)', r300.light, realTotal.light],
    ['Packs of ≤ 16 MiB', r300.files.packs - 2, realPacks.length],
    ['Largest pack, bytes', r300.files.packMaxBytes, Math.max(...realPacks.map((p) => p.bytes))],
    ['First view, one file per cube, bytes', r300.firstView.perCubeFiles, realBase + ex.first.perCubeFiles],
    ['First view, level packs, bytes', r300.firstView.levelPacks, realBase + ex.first.levelPacks],
    ['Exploration, one file per cube, bytes', r300.path.perCubeFiles, realBase + ex.path.perCubeFiles],
    ['Exploration, level packs, bytes', r300.path.levelPacks, realBase + ex.path.levelPacks],
  ].map(([what, estimate, realValue]) => ({ what, estimate, real: realValue, deviation: estimate - realValue, deviationPct: (100 * (estimate - realValue)) / realValue }));
  const result = { task: 'COS-V2-05', ranAt: new Date().toISOString(), parameters: { tiers: TIERS, leafMax: TILES.leafMax, maxDepth: TILES.maxDepth, nearPc: TILES.nearPc, bytesPerStar: BYTES_PER_STAR, lightBytesPerLevel: LIGHT_BYTES_PER_LEVEL, perLevel: PER_LEVEL, packTarget: PACK_TARGET, discScaleHeight: DISC_SCALE_HEIGHT, simMax: SIM_MAX, budget: DEFAULT_BUDGET, view: VIEW, pathSteps: PATH_STEPS },
    formula, stars, json: real.json, check: { ...check, realTotal, realPacks: { count: realPacks.length, maxBytes: Math.max(...realPacks.map((p) => p.bytes)) }, estimate300: r300, simulatedOnRealShells: simReal, thinnedReal: thinReal, downloadsReal: realDl, nearBytes, validation }, rows };
  fs.writeFileSync(path.join(ROOT, 'tmp', 'cosmos-hosting-estimate.json'), `${JSON.stringify(result, null, 1)}\n`);
  log('written tmp/cosmos-hosting-estimate.json');
  fs.writeFileSync(path.join(ROOT, 'docs', 'cosmos-hosting-estimate.md'), renderDoc(result));
  log('written docs/cosmos-hosting-estimate.md');
  console.log(JSON.stringify({ check: { ...result.check, downloadsReal: realDl }, rows: rows.map((r) => ({ q: r.threshold, R: r.tierPc, model: r.model, stars: r.stars, blocks: r.blocks, total: mb(r.total), data: mb(r.data), light: mb(r.light), meta: mb2(r.meta), files: r.files, first: [mb(r.firstView.perCubeFiles), mb(r.firstView.levelPacks)], path: [mb(r.path.perCubeFiles), mb(r.path.levelPacks)] })) }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
