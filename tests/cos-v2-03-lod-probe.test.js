// COS-V2-03: the level-of-detail probe. The format of the tiles (quantisation, reading), the light of the summed stars against
// the stars one by one (flux conservation), the choice of the cubes (budget, faint stars only in the summed light), the 25 pc rule
// (a star nearer than 25 pc is never in a leaf, the near block is never summed), and the probe stays a lab page.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BYTE, BYTES_PER_STAR, NO_ABS_G, TILES_FORMAT, coordErrorMax, decodeBlock, decodeCoord, decodeLinear, decodeRelErr, encodeBlock, encodeCoord, encodeLinear, encodeRelErr, readTiles } from '../src/lab/cosmos-probe/probe-tiles.js';
import { ETA, RHO, TERMS, UNRESOLVED_LIGHT, boxDistance, cameraFrame, chooseLevels, diffuseAt, exactLight, faintScreenLight, levelFor, levelsOf, starLightAt, sphereInView, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { prng, streakPeakScale } from '../src/lab/cosmos-probe/probe-math.js';
import { BRIGHTNESS, HALO, POINT_PX } from '../src/cosmos/cosmos-scene.js';
import { TILES, buildTree, byLuminosity, partition } from '../tools/cosmos-tiles-build.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

/** Random stars in a cube (deterministic), sorted brightest first as in the tiles. */
function randomStars(n, center, half, seed = 7) {
  const rnd = prng(seed); const out = [];
  for (let i = 0; i < n; i += 1) {
    const x = center[0] + (rnd() * 2 - 1) * half; const y = center[1] + (rnd() * 2 - 1) * half; const z = center[2] + (rnd() * 2 - 1) * half;
    const missing = rnd() < 0.03;
    out.push({ id: String(i).padStart(8, '0'), x, y, z, dist: Math.hypot(x, y, z), absG: missing ? null : 2 + rnd() * 14, bpRp: rnd() < 0.05 ? null : -0.2 + rnd() * 4, relErr: 0.002 + rnd() * 0.19 });
  }
  return out.sort(byLuminosity);
}
/** A one-block tiles file of these stars, read back as the probe reads it. */
function tilesOf(stars, center, half, kind = 'leaf') {
  const bytes = encodeBlock(stars, center, half);
  const meta = { format: TILES_FORMAT, blocks: [{ kind, center, half, depth: 3, count: stars.length, offset: 0, bytes: bytes.length }] };
  const colourOf = (bpRp) => (bpRp === null ? [0.62, 0.64, 0.68] : [Math.min(1, 0.4 + bpRp / 5), 0.6, Math.max(0, 1 - bpRp / 4)]);
  return readTiles(meta, bytes.buffer, colourOf);
}

describe('COS-V2-03: the format of the tiles', () => {
  it('stores a position on 16 bits per axis within half a step of the cube', () => {
    for (const [c, h] of [[0, 300], [37.5, 18.75], [-120, 4.6875]]) {
      for (const v of [c - h, c - h / 3, c, c + h * 0.77, c + h]) {
        const back = decodeCoord(encodeCoord(v, c, h), c, h);
        expect(Math.abs(back - v)).toBeLessThanOrEqual(h / 65535 + 1e-12);
      }
    }
    expect(coordErrorMax(300)).toBeCloseTo((Math.sqrt(3) / 2) * (600 / 65535), 12);
    expect(coordErrorMax(300)).toBeLessThan(0.008); // pc, for the largest cube
  });

  it('stores colour and M_G to half a step, the relative error to half a log step, and keeps "missing"', () => {
    for (const v of [-0.6, 0, 0.82, 3.3, 6.5]) expect(Math.abs(decodeLinear(encodeLinear(v, BYTE.bpRp), BYTE.bpRp) - v)).toBeLessThanOrEqual(BYTE.bpRp.step / 2 + 1e-12);
    for (const v of [-5, -1.23, 4.56, 15.1, 20.4]) expect(Math.abs(decodeLinear(encodeLinear(v, BYTE.absG), BYTE.absG) - v)).toBeLessThanOrEqual(BYTE.absG.step / 2 + 1e-12);
    for (const e of [1e-5, 0.0013, 0.05, 0.2]) expect(Math.abs(Math.log(decodeRelErr(encodeRelErr(e)) / e))).toBeLessThanOrEqual(BYTE.relErr.logStep / 2 + 1e-12);
    expect(encodeLinear(null, BYTE.absG)).toBe(BYTE.missing); expect(decodeLinear(BYTE.missing, BYTE.absG)).toBeNull();
    expect(encodeRelErr(null)).toBe(BYTE.missing); expect(decodeRelErr(BYTE.missing)).toBeNull();
  });

  it('writes 9 bytes per star and reads every value back (plain decode and the arrays for the GPU)', () => {
    const center = [60, -30, 15]; const half = 18.75; const stars = randomStars(500, center, half);
    const bytes = encodeBlock(stars, center, half);
    expect(bytes.length).toBe(500 * BYTES_PER_STAR); expect(BYTES_PER_STAR).toBe(9);
    const back = decodeBlock(bytes, stars.length, center, half); const arrays = tilesOf(stars, center, half);
    expect(arrays.count).toBe(500); expect(arrays.blocks[0]).toMatchObject({ kind: 'leaf', first: 0, count: 500 });
    stars.forEach((s, i) => {
      expect(Math.hypot(back.x[i] - s.x, back.y[i] - s.y, back.z[i] - s.z)).toBeLessThanOrEqual(coordErrorMax(half) + 1e-9);
      expect(arrays.position[i * 3]).toBeCloseTo(back.x[i], 4);
      if (s.absG === null) { expect(back.absG[i]).toBeNull(); expect(arrays.absG[i]).toBe(NO_ABS_G); } else expect(arrays.absG[i]).toBeCloseTo(back.absG[i], 5);
      const e = back.relErr[i]; expect(arrays.range[i * 2]).toBeCloseTo(1 / (1 + e), 6); expect(arrays.range[i * 2 + 1]).toBeCloseTo(1 / (1 - e), 6);
      expect(arrays.colour[i * 4 + 3]).toBe(255);
    });
  });

  it('refuses a file of another format', () => {
    expect(() => readTiles({ format: 'other/1', blocks: [] }, new ArrayBuffer(0), () => [0, 0, 0])).toThrow(/format/);
  });
});

describe('COS-V2-03: the light of a faint star, and of a streak, on screen', () => {
  // The shader profile of a point (core c, soft edge at RHO c), summed on a fine grid.
  const pointLight = (light, step = 0.02) => {
    const c = 0.6 + Math.sqrt(light); const R = Math.max(0.5 * Math.max(POINT_PX.min, POINT_PX.scale * Math.sqrt(light)), RHO * c); let sum = 0;
    for (let y = -R; y <= R; y += step) for (let x = -R; x <= R; x += step) {
      const r = Math.hypot(x, y); if (r > R) continue;
      const t = Math.min(1, Math.max(0, (1 - r / R) / 0.3)); sum += Math.exp(-((r / c) ** 2)) * t * t * (3 - 2 * t) * step * step;
    }
    return HALO.peak * light * sum;
  };
  it('matches faintScreenLight up to UNRESOLVED_LIGHT (the soft edge counted by ETA)', () => {
    expect(ETA.disc).toBeGreaterThan(0.85); expect(ETA.disc).toBeLessThan(1); expect(ETA.line).toBeGreaterThan(ETA.disc); expect(ETA.line).toBeLessThan(1);
    for (const l of [0.001, 0.03, 0.12, UNRESOLVED_LIGHT]) expect(faintScreenLight(l) / pointLight(l)).toBeCloseTo(1, 3);
    expect(faintScreenLight(0.1, 2) / faintScreenLight(0.1, 1)).toBeCloseTo(4, 10);
  });
  it('keeps the light of a streak with its soft edge the same for any length', () => {
    const c = 1.1; const R = RHO * c; const step = 0.02;
    const streak = (L) => { let s = 0; const k = streakPeakScale(c, L, ETA);
      for (let y = -R; y <= R; y += step) for (let x = -R; x <= L + R; x += step) {
        const d = Math.hypot(Math.max(0, -x, x - L), y); if (d > R) continue;
        const t = Math.min(1, Math.max(0, (1 - d / R) / 0.3)); s += k * Math.exp(-((d / c) ** 2)) * t * t * (3 - 2 * t) * step * step;
      } return s; };
    const point = streak(0);
    for (const L of [2, 15, 80]) expect(streak(L) / point).toBeCloseTo(1, 3);
  });
  it('uses the light of cosmos-scene.js: A d^-1.3, a fixed light without M_G', () => {
    expect(starLightAt(5, 10)).toBeCloseTo(10 ** (-0.4 * BRIGHTNESS.exponent * (5 - BRIGHTNESS.zero)), 12);
    expect(starLightAt(NO_ABS_G, 123)).toBe(BRIGHTNESS.unknown);
    expect(TERMS.map((t) => t.p)).toEqual([1, 1.5, 2, 0]);
  });
});

describe('COS-V2-03: the summed light equals the light of the stars it stands for', () => {
  const center = [120, 40, -20]; const half = 18.75; const stars = randomStars(3000, center, half, 11);
  const arrays = tilesOf(stars, center, half); const summary = summariseBlock(arrays, 0, arrays.count, center);
  const total = (rgb) => rgb[0] + rgb[1] + rgb[2];
  const summed = (j, cam, weight = 1) => { const o = diffuseAt(summary, j, cam, 1, new Float64Array(56), weight); let s = 0; for (let k = 0; k < 8; k += 1) s += o[k * 7] + o[k * 7 + 1] + o[k * 7 + 2]; return s; };

  it('has levels 0, 16, 32 ... and n, the last holding nothing', () => {
    expect([...levelsOf(3000)]).toEqual([0, 16, 32, 64, 128, 256, 512, 1024, 2048, 3000]);
    expect([...levelsOf(10)]).toEqual([0, 10]);
    expect(summed(summary.levels.length - 1, [0, 0, 0])).toBe(0);
  });

  it('is within 1 % of the stars one by one from 3 cube sizes away, within 0.05 % from 20', () => {
    for (const [far, tol] of [[3, 0.01], [6, 0.002], [20, 0.0005]]) {
      const cam = [center[0] - far * 2 * half, center[1] + 0.3 * far * half, center[2] + 0.2 * far * half];
      for (const j of [0, 3, 7]) {
        const exact = total(exactLight(arrays, summary.levels[j], arrays.count, cam, 1));
        expect(Math.abs(summed(j, cam) / exact - 1)).toBeLessThan(tol);
      }
    }
  });

  it('fades without losing light: (1 - f) x level j + f x level j+1 is the band at weight 1 - f plus the rest', () => {
    const cam = [0, 0, 0]; const j = 4; const K = summary.levels; const f = 0.37;
    const band = total(exactLight(arrays, K[j], K[j + 1], cam, 1)); const rest = total(exactLight(arrays, K[j + 1], arrays.count, cam, 1));
    const lod = summed(j, cam, 1 - f) + summed(j + 1, cam, f);
    expect(lod / ((1 - f) * band + rest)).toBeCloseTo(1, 3);
  });

  it('places the light of each octant inside the cube', () => {
    const o = diffuseAt(summary, 0, [0, 0, 0], 1);
    for (let k = 0; k < 8; k += 1) for (let a = 0; a < 3; a += 1) expect(Math.abs(o[k * 7 + 3 + a] - center[a])).toBeLessThanOrEqual(half);
  });
});

describe('COS-V2-03: choosing the cubes', () => {
  const blocks = []; let first = 0; const position = []; const colour = []; const absG = [];
  const all = randomStars(40000, [0, 0, 0], 300, 5).map((s) => ({ ...s, dist: Math.hypot(s.x, s.y, s.z) }));
  const parts = partition(all, { leafMax: 2000 });
  for (const b of parts) { for (const s of b.stars) { position.push(s.x, s.y, s.z); colour.push(200, 200, 200, 255); absG.push(s.absG ?? NO_ABS_G); } blocks.push({ ...b, first, count: b.stars.length }); first += b.stars.length; }
  const arrays = { position: Float32Array.from(position), colour: Uint8Array.from(colour), absG: Float32Array.from(absG) };
  const leaves = blocks.filter((b) => b.kind === 'leaf').map((b) => ({ block: b, half: b.half, count: b.count, summary: summariseBlock(arrays, b.first, b.count, b.center) }));
  const nearCount = blocks[0].count;

  it('the 25 pc rule: every star nearer than 25 pc is in the near block, never in a leaf', () => {
    expect(parts[0].kind).toBe('near'); expect(TILES.nearPc).toBe(25);
    expect(parts[0].stars.every((s) => s.dist < 25)).toBe(true);
    expect(parts.slice(1).every((b) => b.stars.every((s) => s.dist >= 25))).toBe(true);
    expect(parts.reduce((s, b) => s + b.stars.length, 0)).toBe(all.filter((s) => s.dist <= 300).length);
    expect(parts[0].stars.length).toBe(all.filter((s) => s.dist < 25).length);
  });

  for (const [name, view] of Object.entries({ near: { position: [-1, -2, 0.5], forward: [1, 0.3, 0], fovDeg: 60 }, outside: { position: [0, -700, 120], forward: [0, 700, -120], fovDeg: 60 } })) {
    it(`keeps the budget and sums only faint stars (${name})`, () => {
      const frame = cameraFrame(view, 16 / 9, 1080); const budget = 9000;
      const r = chooseLevels(leaves, frame, { budget, nearCount });
      if (!r.overBudget) expect(r.stars).toBeLessThanOrEqual(budget + 1e-6);
      expect(r.stars).toBeGreaterThanOrEqual(nearCount);
      leaves.forEach((leaf, i) => {
        const c = r.choice[i]; if (!c.visible) return;
        for (let k = leaf.block.first + leaf.summary.levels[c.j]; k < leaf.block.first + leaf.count; k += 1) {
          const d = Math.hypot(arrays.position[k * 3] - view.position[0], arrays.position[k * 3 + 1] - view.position[1], arrays.position[k * 3 + 2] - view.position[2]);
          expect(starLightAt(arrays.absG[k], d)).toBeLessThanOrEqual(UNRESOLVED_LIGHT * 1.0001);
          expect(Math.hypot(arrays.position[k * 3], arrays.position[k * 3 + 1], arrays.position[k * 3 + 2])).toBeGreaterThanOrEqual(25 - 1e-3);
        }
      });
    });
  }

  it('draws every star of a cube the camera stands in, and more stars of a cube nearer the camera', () => {
    const inside = leaves.findIndex((l) => boxDistance([150, 10, 5], l.summary.center, l.half) === 0);
    const frame = cameraFrame({ position: [150, 10, 5], forward: [1, 0, 0], fovDeg: 60 }, 16 / 9, 1080);
    const r = chooseLevels(leaves, frame, { budget: 9000, nearCount });
    expect(r.choice[inside]).toMatchObject({ visible: true, j: leaves[inside].summary.levels.length - 1, f: 0 });
  });

  it('maps a wanted count to a level and a fade, continuous in the count', () => {
    const L = levelsOf(3000);
    expect(levelFor(L, 0)).toEqual({ j: 0, f: 0 }); expect(levelFor(L, 24)).toEqual({ j: 1, f: 0.5 }); expect(levelFor(L, 3000)).toEqual({ j: L.length - 1, f: 0 });
    const a = levelFor(L, 63.999); const b = levelFor(L, 64);
    expect(L[a.j] + a.f * (L[a.j + 1] - L[a.j])).toBeCloseTo(L[b.j] + b.f * (L[b.j + 1] - L[b.j]), 2);
  });

  it('culls a cube behind the camera and keeps one in front', () => {
    const frame = cameraFrame({ position: [0, 0, 0], forward: [1, 0, 0], fovDeg: 60 }, 16 / 9, 1080);
    expect(sphereInView(frame, [100, 0, 0], 10)).toBe(true); expect(sphereInView(frame, [-100, 0, 0], 10)).toBe(false);
    expect(sphereInView(frame, [0, 100, 0], 10)).toBe(false); expect(sphereInView(frame, [100, 60, 0], 10)).toBe(true);
  });

  it('builds a tree whose leaves hold at most leafMax stars, inside their cube', () => {
    const tree = buildTree(all.filter((s) => s.dist >= 25 && s.dist <= 300), { half: 300, leafMax: 2000, maxDepth: 10 });
    for (const l of tree) { expect(l.stars.length).toBeLessThanOrEqual(2000); for (const s of l.stars) for (let a = 0; a < 3; a += 1) expect(Math.abs([s.x, s.y, s.z][a] - l.center[a])).toBeLessThanOrEqual(l.half + 1e-9); }
  });
});

describe('COS-V2-03: a lab probe, local data', () => {
  it('is not linked from the public pages, and its data path is only in the lab code', () => {
    for (const page of ['index.html', 'living-cosmos.html', 'atlas.html']) {
      if (!fs.existsSync(new URL(`../${page}`, import.meta.url))) continue;
      const text = file(page); expect(text).not.toContain('cosmos-webgpu-probe'); expect(text).not.toContain('cos-v2-03'); expect(text).not.toContain('probe-lod');
    }
    expect(file('src/lab/cosmos-probe/probe-lod-app.js')).toContain("'../../../tmp/cos-v2-03/'");
    expect(file('src/lab/cosmos-probe/probe-lod-app.js')).toContain('createRequestRuntime');
    expect(file('.gitignore')).toMatch(/^\/?tmp\/?$/m);
  });
});
