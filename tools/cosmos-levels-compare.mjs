// COS-V2-06: the level format against format /2, on the real tiles (0-300 pc, parallax_over_error >= 5). Local, explicitly invoked;
// reads tmp/cos-v2-03 (format /2) and tmp/cos-v2-06 (levels, tools/cosmos-tiles-build.mjs --format levels), writes
// tmp/cos-v2-06/compare.json.
//   a. the same stars: the same source_id (tiles-check.bin) at the same place, the same 9 quantised bytes, the same decoded values
//      (COS-V2-08b, format /4: the first 9 bytes of every record; the 2 dust bytes after them are not in format /2; the values as observed);
//   b. the light: for every cube, every level whose light is stored and the cameras of the three views of the probe, the light of
//      the prefix read (star by star) plus the stored summed light, against the same with the sums of format /2 (Float64,
//      computed from every star as the probe does);
//   c. the choice: chooseLevels in the three views (budgets 1.5 M, 500 k, 150 k) on the summaries of each format, and a digest of
//      every star drawn (drawnDigest);
//   and the bytes the loader asks per view, cold, against the estimate of COS-V2-05 (tmp/cosmos-hosting-estimate.json).
// Usage: node --max-old-space-size=8000 tools/cosmos-levels-compare.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTiles, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { PER_LEVEL, cameraFrame, chooseLevels, diffuseAt, exactLight, levelsOf, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { RECORD_BYTES, decodeLight, drawnDigest, interleave, levelStarSink, planRanges, summaryOf, wantOf } from '../src/lab/cosmos-probe/probe-levels.js';
import { LIGHT_BUDGETS, LOD_VIEWS } from '../src/lab/cosmos-probe/probe-lod-app.js';
import { OUT_LEVELS, probeColours, readLevelsFiles } from './cosmos-tiles-build.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const OLD = path.join(ROOT, 'tmp', 'cos-v2-03');
const VIEW = { aspect: 16 / 9, heightPx: 1080, dpr: 1 }; // the frame of the probe runs (1920 x 1080, DPR 1)

/** The largest relative difference between two numbers, against a scale (0 when both are 0). */
const rel = (a, b, scale = Math.max(Math.abs(a), Math.abs(b))) => (scale > 0 ? Math.abs(a - b) / scale : 0);

function main() {
  const t0 = Date.now(); const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${m}`);
  const cosmosMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-meta.json'), 'utf8'));
  const colours = probeColours(cosmosMeta);
  const meta = JSON.parse(fs.readFileSync(path.join(OLD, 'tiles.json'), 'utf8')); const bin = fs.readFileSync(path.join(OLD, 'tiles.bin'));
  const oldArrays = readTiles(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), colours.colourOf, colours.colourOfBV);
  const { index, packs } = readLevelsFiles(OUT_LEVELS);
  log(`format /2: ${oldArrays.count} stars, ${meta.blocks.length} blocks; levels: ${index.counts.stars} stars, ${index.blocks.length} blocks in ${index.packs.length} packs`);

  // ---- a. The same stars.
  const a = { blocks: { old: meta.blocks.length, levels: index.blocks.length }, stars: { old: oldArrays.count, levels: index.counts.stars }, blockFieldsDiffering: 0, recordBytesDiffering: 0, starsWithADifferentRecord: 0 };
  meta.blocks.forEach((b, i) => {
    const n = index.blocks[i];
    if (!n || n.kind !== b.kind || n.count !== b.count || (n.protected ?? 0) !== (b.protected ?? 0) || n.half !== b.half || n.center.some((v, k) => v !== b.center[k])) { a.blockFieldsDiffering += 1; return; }
    const want = interleave(new Uint8Array(bin.buffer, bin.byteOffset + b.offset, b.count * 9), b.count);
    const got = new Uint8Array(packs[n.pack].buffer, packs[n.pack].byteOffset + n.starsOffset, n.count * RECORD_BYTES);
    for (let s = 0; s < b.count; s += 1) { let d = 0; for (let k = 0; k < 9; k += 1) if (want[s * RECORD_BYTES + k] !== got[s * RECORD_BYTES + k]) d += 1; if (d) { a.recordBytesDiffering += d; a.starsWithADifferentRecord += 1; } }
  });
  const idsOld = fs.readFileSync(path.join(OLD, 'tiles-check.bin')); const idsNew = fs.readFileSync(path.join(OUT_LEVELS, 'tiles-check.bin'));
  a.checkFileIdentical = idsOld.equals(idsNew); a.checkFileBytes = [idsOld.length, idsNew.length];
  a.nonGaiaTableIdentical = JSON.stringify(meta.nonGaia) === JSON.stringify(index.nonGaia);
  // The values the probe draws, decoded through the level reader (records, star by star) against readTiles (planes).
  const newArrays = starArrays(index.counts.stars); const sink = levelStarSink(index, newArrays, starTables(colours.colourOf), colours.colourOfBV);
  index.blocks.forEach((b, i) => { const p = packs[b.pack]; sink.put(i, 0, new Uint8Array(p.buffer, p.byteOffset + b.starsOffset, b.count * RECORD_BYTES)); });
  const differing = (x, y) => { let d = 0; const xa = new Uint32Array(x.buffer, x.byteOffset, x.byteLength / 4); const ya = new Uint32Array(y.buffer, y.byteOffset, y.byteLength / 4); for (let k = 0; k < xa.length; k += 1) if (xa[k] !== ya[k]) d += 1; return d; };
  a.decodedDiffering = { position: differing(oldArrays.position, newArrays.position), range: differing(oldArrays.range, newArrays.range), absG: differing(oldArrays.absG, newArrays.absG), colour: differing(oldArrays.colour, newArrays.colour) };
  a.pass = a.blocks.old === a.blocks.levels && a.stars.old === a.stars.levels && a.blockFieldsDiffering === 0 && a.recordBytesDiffering === 0 && a.checkFileIdentical && a.nonGaiaTableIdentical && Object.values(a.decodedDiffering).every((d) => d === 0);
  log(`a: ${JSON.stringify(a)}`);

  // ---- b. The light: prefix (star by star) + stored sums, against the same with the sums of format /2.
  const leaves = []; meta.blocks.forEach((b, i) => { if (b.kind === 'leaf') leaves.push(i); });
  const cams = Object.entries(LOD_VIEWS).map(([name, v]) => ({ name, position: v.position }));
  const b = { cubes: leaves.length, levelsCompared: 0, levelsNotStored: 0, protectedInStoredLight: 0, sumsMaxRel: 0, totalLightMaxRel: 0, diffuseMaxRel: 0, worst: null, perView: {} };
  const oldSummaries = new Map(); const out = new Float64Array(56);
  const diffuseTotal = (summary, j, cam) => { diffuseAt(summary, j, cam, VIEW.dpr, out); let s = 0; for (let o = 0; o < 8; o += 1) s += out[o * 7] + out[o * 7 + 1] + out[o * 7 + 2]; return s; };
  for (const cam of cams) b.perView[cam.name] = { totalLightMaxRel: 0, diffuseMaxRel: 0 };
  for (const bi of leaves) {
    const blk = meta.blocks[bi]; const nb = index.blocks[bi]; const first = oldArrays.blocks[bi].first;
    const s = summariseBlock(oldArrays, first, blk.count, blk.center); oldSummaries.set(bi, s);
    const p = packs[nb.pack]; const sums = decodeLight(new Uint8Array(p.buffer, p.byteOffset + nb.offset, nb.lightBytes), nb.levels.length, nb.lightFrom);
    const L = s.levels; b.levelsNotStored += nb.lightFrom;
    if (L[nb.lightFrom] < (blk.protected ?? 0)) b.protectedInStoredLight += 1;
    if (L.length !== nb.levels.length || L.some((v, k) => v !== nb.levels[k])) throw new Error(`block ${bi}: level boundaries differ`);
    for (let j = nb.lightFrom; j < L.length - 1; j += 1) for (let v = 0; v < PER_LEVEL; v += 1) b.sumsMaxRel = Math.max(b.sumsMaxRel, rel(s.sums[j * PER_LEVEL + v], sums[j * PER_LEVEL + v]));
    const newSummary = { levels: L, sums, brightest: s.brightest, center: blk.center };
    for (const cam of cams) {
      // the light of the prefix, star by star, at every level boundary
      const prefix = new Float64Array(L.length); let acc = 0; let j = 0;
      for (let k = 0; k <= blk.count; k += 1) {
        while (j < L.length && L[j] === k) { prefix[j] = acc; j += 1; }
        if (k < blk.count) { const e = exactLight(oldArrays, first + k, first + k + 1, cam.position, VIEW.dpr); acc += e[0] + e[1] + e[2]; }
      }
      for (let jj = nb.lightFrom; jj < L.length - 1; jj += 1) {
        const dOld = diffuseTotal(s, jj, cam.position); const dNew = diffuseTotal(newSummary, jj, cam.position);
        const tOld = prefix[jj] + dOld; const tNew = prefix[jj] + dNew; const r = rel(tNew, tOld, tOld); const rd = rel(dNew, dOld, dOld);
        b.levelsCompared += 1;
        if (r > b.totalLightMaxRel) { b.totalLightMaxRel = r; b.worst = { block: bi, level: jj, stars: L[jj], view: cam.name, old: tOld, levels: tNew }; }
        b.diffuseMaxRel = Math.max(b.diffuseMaxRel, rd);
        const pv = b.perView[cam.name]; pv.totalLightMaxRel = Math.max(pv.totalLightMaxRel, r); pv.diffuseMaxRel = Math.max(pv.diffuseMaxRel, rd);
      }
    }
  }
  b.pass = b.protectedInStoredLight === 0 && b.totalLightMaxRel < 1e-5;
  log(`b: ${JSON.stringify(b)}`);

  // ---- c. The choice and the stars drawn.
  const c = { views: {} }; let cPass = true;
  const oldLeaves = leaves.map((bi) => ({ summary: oldSummaries.get(bi), half: meta.blocks[bi].half, count: meta.blocks[bi].count, protected: meta.blocks[bi].protected ?? 0 }));
  const newLeaves = leaves.map((bi) => ({ summary: summaryOf(index.blocks[bi]), half: index.blocks[bi].half, count: index.blocks[bi].count, protected: index.blocks[bi].protected ?? 0 }));
  const nearIdx = meta.blocks.findIndex((x) => x.kind === 'near'); const nearCount = meta.blocks[nearIdx].count;
  const parts = (choice) => { const list = [{ block: nearIdx, first: oldArrays.blocks[nearIdx].first, count: nearCount, j: 0, f: 0 }]; choice.forEach((ch, i) => { if (!ch.visible) return; const bi = leaves[i]; const L = levelsOf(meta.blocks[bi].count); list.push({ block: bi, first: oldArrays.blocks[bi].first, count: ch.f > 0 ? L[ch.j + 1] : L[ch.j], j: ch.j, f: ch.f }); }); return list; };
  for (const [name, v] of Object.entries(LOD_VIEWS)) {
    const frame = cameraFrame(v, VIEW.aspect, VIEW.heightPx);
    c.views[name] = [];
    for (const budget of LIGHT_BUDGETS) {
      const o = chooseLevels(oldLeaves, frame, { budget, nearCount }); const n = chooseLevels(newLeaves, frame, { budget, nearCount });
      const cubesDiffering = o.choice.filter((x, i) => x.visible !== n.choice[i].visible || x.j !== n.choice[i].j || x.f !== n.choice[i].f).length;
      const dOld = drawnDigest(oldArrays, parts(o.choice)); const dNew = drawnDigest(newArrays, parts(n.choice));
      const row = { budget, kappa: [o.kappa, n.kappa], stars: [o.stars, n.stars], instances: [o.instances, n.instances], cubesDiffering, digest: [dOld.digest, dNew.digest], starsDrawn: dOld.stars, same: cubesDiffering === 0 && o.kappa === n.kappa && dOld.digest === dNew.digest && dOld.stars === dNew.stars };
      if (!row.same) cPass = false;
      c.views[name].push(row);
    }
  }
  c.pass = cPass;
  log(`c: ${JSON.stringify(c)}`);

  // ---- What the loader asks per view, cold (the same plan as the probe), against the estimate of COS-V2-05.
  const plan = {}; const est = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'cosmos-hosting-estimate.json'), 'utf8'));
  const indexBytes = fs.statSync(path.join(OUT_LEVELS, 'index.json')).size;
  for (const [name, v] of Object.entries(LOD_VIEWS)) {
    const frame = cameraFrame(v, VIEW.aspect, VIEW.heightPx); const n = chooseLevels(newLeaves, frame, { budget: LIGHT_BUDGETS[0], nearCount });
    const wants = new Map([[nearIdx, { stars: nearCount, light: false }]]);
    n.choice.forEach((ch, i) => { const blk = index.blocks[leaves[i]]; const w = wantOf(ch, blk.levels, blk.count); if (w.stars > 0 || w.light) wants.set(leaves[i], w); });
    const ranges = planRanges(index.blocks, index.blocks.map(() => ({ stars: 0, light: false })), wants);
    const tiles = ranges.reduce((s, r) => s + r.end - r.start, 0);
    const e = est.check.downloadsReal.exact.views[name];
    const estimate = { levelPacks: e.levelPacks + est.check.realTotal.meta + est.check.nearBytes, perCubeFiles: e.perCubeFiles + est.check.realTotal.meta + est.check.nearBytes };
    plan[name] = { requests: ranges.length + 1, bytes: tiles + indexBytes, tiles, index: indexBytes, light: ranges.reduce((s, r) => s + (r.light ? index.blocks[r.block].lightBytes : 0), 0), cubes: ranges.length - 1, estimate, deviation: tiles + indexBytes - estimate.levelPacks, deviationPct: (100 * (tiles + indexBytes - estimate.levelPacks)) / estimate.levelPacks };
  }
  log(`plan: ${JSON.stringify(plan)}`);

  const result = { task: 'COS-V2-06', ranAt: new Date().toISOString(), view: VIEW, a, b, c, plan, sizes: { planes: { bin: bin.length, json: fs.statSync(path.join(OLD, 'tiles.json')).size }, levels: { packs: index.sizes, index: indexBytes, packFiles: index.packs } } };
  fs.writeFileSync(path.join(OUT_LEVELS, 'compare.json'), `${JSON.stringify(result, null, 1)}\n`);
  log(`written ${path.relative(ROOT, path.join(OUT_LEVELS, 'compare.json'))}; a ${a.pass ? 'PASS' : 'FAIL'}, b ${b.pass ? 'PASS' : 'FAIL'}, c ${c.pass ? 'PASS' : 'FAIL'}`);
  if (!(a.pass && b.pass && c.pass)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
