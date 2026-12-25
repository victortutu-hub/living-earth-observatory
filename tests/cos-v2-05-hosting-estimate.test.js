// COS-V2-05: the hosting estimate of the depth tiers. Pure functions on small made-up sets: the bytes of a cube and of its summed
// light, the stars per tier, the thinning, the packs, what a view downloads, and pathViews of the probe (unchanged approach).
import { describe, expect, it } from 'vitest';
import { LIGHT_BYTES_PER_LEVEL, PACK_TARGET, TIERS, blockBytes, downloads, lightBytes, packs, renderDoc, simulatePlaces, simulatedLeaves, thinning, tierStars } from '../tools/cosmos-hosting-estimate.mjs';
import { PER_LEVEL, levelsOf } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { LOD_VIEWS, PATH_STEPS, pathViews } from '../src/lab/cosmos-probe/probe-lod-app.js';

describe('COS-V2-05 bytes', () => {
  it('a cube is 9 bytes per star, padded to 4', () => {
    expect(blockBytes(0)).toBe(0);
    expect(blockBytes(1)).toBe(12);
    expect(blockBytes(4)).toBe(36);
    expect(blockBytes(5)).toBe(48);
  });
  it('the summed light is PER_LEVEL Float32 sums plus two numbers per level', () => {
    expect(LIGHT_BYTES_PER_LEVEL).toBe(PER_LEVEL * 4 + 8);
    expect(lightBytes(100)).toBe(levelsOf(100).length * LIGHT_BYTES_PER_LEVEL);
  });
});

describe('COS-V2-05 stars per tier', () => {
  const shell = (a, b, now, wide) => ({ shellPc: [a, b], now: { stars: now + 1, starsWithoutEnvironment: now }, wide: { stars: wide + 2, starsWithoutEnvironment: wide } });
  const survey = { shells: [shell(0, 100, 0, 0), shell(100, 200, 10, 20), shell(200, 300, 30, 60), shell(300, 500, 100, 200), shell(500, 750, 300, 600), shell(750, 1000, 500, 1000)] };
  it('adds the shells, the stars not from Gaia, and takes away their counterparts where they lie', () => {
    const s = tierStars(survey, { inner: { 5: 7, 20: 5 }, nonGaia: 3, counterparts: { 5: { inner: 1, far: 2 }, 20: { inner: 0, far: 0 } } });
    expect(s[5].map((t) => t.tierPc)).toEqual([...TIERS]);
    expect(s[5][0].stars).toBe(7 - 1 + 3);
    expect(s[5][1].stars).toBe(7 + 20 - 1 - 2 + 3);
    expect(s[20][5].stars).toBe(5 + 10 + 30 + 100 + 300 + 500 + 3);
  });
});

describe('COS-V2-05 the tree on simulated places', () => {
  it('thins by the smallest power of 2 that keeps at most 3 M places', () => {
    expect(thinning(3_000_000)).toBe(1);
    expect(thinning(3_000_001)).toBe(2);
    expect(thinning(66_000_000)).toBe(32);
  });
  it('simulates the asked counts and keeps the near stars out of the tree', () => {
    const pool = Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0]);
    const { points, near } = simulatePlaces([{ r0: 0, r1: 50, n: 400 }, { r0: 50, r1: 100, n: 600 }], [pool], { k: 2, nearPc: 25, seed: 3 });
    expect(points.length * 2 + near).toBe(1000);
    expect(points.every((p) => Math.hypot(p.x, p.y, p.z) >= 25)).toBe(true);
    const leaves = simulatedLeaves(points, 100, 2, { leafMax: 64 });
    expect(leaves.reduce((s, l) => s + l.count, 0)).toBe(points.length * 2);
    expect(leaves.every((l) => l.count <= 64)).toBe(true);
  });
});

describe('COS-V2-05 packs', () => {
  const leaf = (x, y, z, half, depth, count) => ({ center: [x, y, z], half, depth, count });
  const size = (n) => blockBytes(n) + lightBytes(n);
  it('puts a cube in the largest subtree that fits, and a cube larger than the target alone', () => {
    const R = 100;
    const small = [leaf(-75, -75, -75, 25, 2, 10), leaf(-25, -75, -75, 25, 2, 10), leaf(-75, -25, -75, 25, 2, 10)];
    const big = leaf(50, 50, 50, 50, 1, Math.ceil(PACK_TARGET / 9) + 1);
    const out = packs([...small, big], R);
    expect(out).toHaveLength(2);
    const p = out.find((x) => x.cubes === 3);
    expect(p.bytes).toBe(3 * size(10));
    expect(p.key).toBe('1:0,0,0');
    expect(out.find((x) => x.cubes === 1).bytes).toBe(size(big.count));
    expect(packs(small, R)).toEqual([{ key: '0:0,0,0', bytes: 3 * size(10), cubes: 3 }]);
  });
});

describe('COS-V2-05 downloads', () => {
  it('a level pack never fetches more than whole cubes, and a cube out of view costs nothing', () => {
    const leaves = [{ center: [30, 0, 0], half: 5, depth: 3, count: 5000 }, { center: [-400, 0, 0], half: 5, depth: 3, count: 5000 }];
    const view = { position: [0, 0, 0], forward: [1, 0, 0], fovDeg: 60 };
    const d = downloads(leaves, [view], { budget: 1000, nearCount: 0 });
    expect(d.cubesVisible).toBe(1);
    expect(d.perCubeFiles).toBe(blockBytes(5000) + lightBytes(5000));
    expect(d.levelPacks).toBeLessThan(d.perCubeFiles);
    expect(d.starsDrawnUnion).toBeGreaterThan(0);
  });
});

describe('COS-V2-05 pathViews of the probe', () => {
  it('goes from the outside view to 2.4 pc in PATH_STEPS steps', () => {
    const steps = pathViews();
    expect(steps).toHaveLength(PATH_STEPS);
    expect(steps[0].distancePc).toBeCloseTo(Math.hypot(...LOD_VIEWS.outside.position), 6);
    expect(steps.at(-1).distancePc).toBeCloseTo(2.4, 6);
    for (let k = 1; k < steps.length; k += 1) expect(steps[k].distancePc).toBeLessThan(steps[k - 1].distancePc);
  });
});

describe('COS-V2-05 report', () => {
  it('renders the tables from a result', () => {
    const row = (q, R, model, blocks) => ({ threshold: q, tierPc: R, model, stars: 1000, blocks, data: 9000, meta: 100, light: 500, total: 9600, simulated: { k: 1, total: 1000, leavesSeeds: [blocks - 1, blocks - 1] }, files: { perCube: blocks + 1, packs: 3, packMaxBytes: 9000, packMeanBytes: 9000 }, firstView: { perCubeFiles: 9600, levelPacks: 5000, cubesVisible: 1 }, path: { perCubeFiles: 9600, levelPacks: 8000, cubesVisible: 2 } });
    const rows = [];
    for (const q of [20, 5]) for (const R of TIERS) for (const m of R > 300 ? ['A', 'B'] : ['real']) rows.push(row(q, R, m, 3));
    const doc = renderDoc({
      ranAt: '2026-12-25T00:00:00Z', parameters: { leafMax: 65536, maxDepth: 10, nearPc: 25, bytesPerStar: 9, perLevel: PER_LEVEL, lightBytesPerLevel: LIGHT_BYTES_PER_LEVEL, budget: 1_500_000, view: { heightPx: 1080 }, pathSteps: 60 },
      formula: { innerWide: { result: 10 }, innerNow: { result: 9 }, counterparts: { 5: { inner: 0, far: 1 } } }, stars: { 5: [{ nonGaia: 2 }] }, json: { file: 1000, fixed: 300, perBlock: 120 },
      check: { bytes: { real: 9000 }, stars: { real: 1000 }, realTotal: { blocks: 3 }, simulatedOnRealShells: [{ k: 1, leaves: 2 }], thinnedReal: [{ k: 2, leaves: 2 }], downloadsReal: { cubesDiffering: { near: 0 } }, validation: [{ what: 'Stars', estimate: 1000, real: 1000, deviation: 0 }] },
      rows,
    });
    expect(doc).toContain('## Size and files');
    expect(doc).toContain('## Check on the real tiles (0–300 pc, poe ≥ 5)');
    expect(doc).toContain('| Stars | 1,000 | 1,000 | +0 (+0 %) |');
    expect(doc.split('\n').filter((l) => l.startsWith('| ≥ ')).length).toBe(2 * rows.length);
  });
});
