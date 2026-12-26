// COS-V2-09b: the camera-star dust of the probe, with the differential correction, computed only when the camera moves (lab only).
// Here the JavaScript side on synthetic grids: the correction gives exactly COS-V2-08b with the camera at the Sun; the negative values
// are clipped at 0 and said so; the proportional steps; the camera pass is not run again without a move (or a change of the stars
// drawn); the density view is cut at the sphere of the stars. The GPU side is checked in the browser by tools/cosmos-probe/run-probe.mjs
// --volume-b (the camera pass from the Sun read back: 08b bit for bit; no haze outside the sphere; the light conserved), and the
// accuracy against the map by tools/cosmos-dust-camera-compare.mjs (docs/cosmos-dust-validation.md).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRID_HALF, MOVE_VOXELS, STEPS, agAt, correctedDust, createDustSchedule, integrateA0, integrateA0Fine, integrateA0Path, makeGrid, movedEnough, raySphere, reddeningAt, stepsFor } from '../src/lab/cosmos-probe/probe-dust-grid.js';
import { diffuseAt, dimming, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';

function gridOf(n, f, half = GRID_HALF) {
  const size = (2 * half) / n; const data = new Float32Array(n * n * n);
  for (let z = 0; z < n; z += 1) for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) data[x + n * (y + n * z)] = f(-half + (x + 0.5) * size, -half + (y + 0.5) * size, -half + (z + 0.5) * size);
  return makeGrid(n, data, half);
}
const cloudy = gridOf(48, (x, y, z) => 0.0004 + 0.25 * Math.exp(-((x - 120) ** 2 + (y - 15) ** 2 + z ** 2) / (2 * 8 ** 2)) + 0.15 * Math.exp(-((x + 60) ** 2 + (y - 140) ** 2 + (z - 20) ** 2) / (2 * 12 ** 2)));
let seed = 3; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const randomStar = () => { const r = 300 * Math.cbrt(rnd()); const u = 2 * rnd() - 1; const t = 2 * Math.PI * rnd(); const s = Math.sqrt(1 - u * u); return [r * s * Math.cos(t), r * s * Math.sin(t), r * u]; };

describe('COS-V2-09b the differential correction', () => {
  it('with the camera at the Sun it gives the A_G and E of 08b exactly (bit for bit), whatever the grid says', () => {
    for (let k = 0; k < 2000; k += 1) {
      const star = randomStar(); const x0 = -0.2 + 4 * rnd(); const top = rnd() < 0.3; const ag08 = 2 * rnd() ** 2; const e08 = 0.8 * rnd() ** 2;
      const a0 = integrateA0Path(cloudy, [0, 0, 0], star); const r = correctedDust(ag08, e08, x0, integrateA0Path(cloudy, [0, 0, 0], star), a0, top);
      expect(r.ag).toBe(ag08); expect(r.e).toBe(e08); expect(r.clipped).toBe(false);
    }
  });
  it('away from the Sun it adds what the grid changes between the two lines (at the star\'s intrinsic colour)', () => {
    const star = [140, 20, 5]; const cam = [60, -40, 10]; const x0 = 1.1; const top = false;
    const a0c = integrateA0Path(cloudy, cam, star); const a0s = integrateA0Path(cloudy, [0, 0, 0], star);
    const r = correctedDust(1.5, 0.6, x0, a0c, a0s, top); expect(r.clipped).toBe(false);
    expect(r.ag).toBeCloseTo(1.5 + agAt(x0, a0c, top) - agAt(x0, a0s, top), 12);
    expect(r.e).toBeCloseTo(0.6 + reddeningAt(x0, a0c, top) - reddeningAt(x0, a0s, top), 12);
  });
  it('a value below 0 is clipped to 0 and marked (agRaw, eRaw kept), never drawn as light added', () => {
    // 08b says little dust, the grid's Sun line more, the camera's line none: the bracket is negative
    const r = correctedDust(0.05, 0.02, 1.0, 0, 0.5, false);
    expect(r.agRaw).toBeLessThan(0); expect(r.ag).toBe(0); expect(r.e).toBe(0); expect(r.clipped).toBe(true);
    expect(r.agRaw).toBeCloseTo(0.05 - agAt(1.0, 0.5, false), 12);
    const fine = correctedDust(0.6, 0.2, 1.0, 0.1, 0.3, false); expect(fine.clipped).toBe(false); expect(fine.ag).toBeGreaterThan(0);
  });
  it('the summed light: with the camera at the Sun the correction factor is exactly 1 (the observed light of 08b)', () => {
    const c = [103, 42, -2]; const a0c = integrateA0Path(cloudy, [0, 0, 0], c); const a0s = integrateA0Path(cloudy, [0, 0, 0], c);
    expect(dimming(agAt(1.0, a0c, false) - agAt(1.0, a0s, false))).toBe(1);
    // and the octant light of diffuseAt with tau = 1 equals the light without absorb, term by term
    const n = 30; const s = { position: new Float32Array(n * 3), colour: new Uint8Array(n * 4), absG: new Float32Array(n) };
    for (let i = 0; i < n; i += 1) { s.position.set([100 + (i % 7), 40 + (i % 5), -3 + (i % 3)], i * 3); s.colour.set([200, 190, 160, 255], i * 4); s.absG[i] = 8 + (i % 9) * 0.5; }
    const sum = summariseBlock(s, 0, n, c);
    const a = diffuseAt(sum, 0, [0, 0, 0], 1, new Float64Array(56), 1, () => ({ tau: 1, f: [1, 1, 1] })); const b = diffuseAt(sum, 0, [0, 0, 0], 1);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe('COS-V2-09b the steps proportional to the length of the line', () => {
  it('one step per voxel, at least 1, at most STEPS; the clipped length counts', () => {
    const g = cloudy; const v = g.size;
    expect(stepsFor(g, [0, 0, 0], [v * 0.4, 0, 0])).toBe(1);
    expect(stepsFor(g, [0, 0, 0], [v * 10.5, 0, 0])).toBe(11);
    expect(stepsFor(g, [0, 0, 0], [290, 0, 0])).toBe(Math.min(STEPS, Math.ceil(290 / v)));
    expect(stepsFor(g, [0, -700, 0], [0, 290, 0])).toBe(STEPS); // only 590 pc inside the cube
    expect(stepsFor(g, [0, -700, 0], [0, -400, 0])).toBe(0); // misses the cube
  });
  it('a constant density is integrated exactly with any steps; a cloud comes close to the fine integral', () => {
    const flat = gridOf(16, () => 0.002); expect(integrateA0Path(flat, [0, 0, 0], [100, 50, -20])).toBeCloseTo(0.002 * Math.hypot(100, 50, -20), 6);
    const star = [250, 30, 0]; const fine = integrateA0Fine(cloudy, [0, 0, 0], star);
    expect(Math.abs(integrateA0Path(cloudy, [0, 0, 0], star) - fine) / fine).toBeLessThan(0.05);
    expect(integrateA0Path(cloudy, [0, 0, 0], star)).toBe(integrateA0(cloudy, [0, 0, 0], star, stepsFor(cloudy, [0, 0, 0], star)));
  });
});

describe('COS-V2-09b the camera pass only when needed', () => {
  const g = makeGrid(192, new Float32Array(1), 300); const ranges = [[0, 5330], [5330, 1000]];
  it('nothing is computed again while the camera stands still and the stars drawn do not change', () => {
    const s = createDustSchedule(g);
    expect(s.move([1, 2, 3])).toBe(true); s.drawn(ranges); expect(s.take()).toBe(true); // the first frame
    for (let k = 0; k < 100; k += 1) { expect(s.move([1, 2, 3])).toBe(false); s.drawn(ranges.map((r) => r.slice())); expect(s.take()).toBe(false); }
    expect(s.camera).toEqual([1, 2, 3]);
  });
  it(`a move under ${MOVE_VOXELS} voxel (${(MOVE_VOXELS * g.size).toFixed(2)} pc) keeps the last result; beyond it the pass runs from the new place`, () => {
    const s = createDustSchedule(g); s.move([0, 0, 0]); s.drawn(ranges); s.take();
    const small = MOVE_VOXELS * g.size * 0.9; const big = MOVE_VOXELS * g.size * 1.1;
    expect(s.move([small, 0, 0])).toBe(false); expect(s.take()).toBe(false); expect(s.camera).toEqual([0, 0, 0]);
    expect(s.move([big, 0, 0])).toBe(true); expect(s.take()).toBe(true); expect(s.camera).toEqual([big, 0, 0]);
    expect(movedEnough(null, [0, 0, 0], g)).toBe(true);
  });
  it('a change of the stars drawn (more loaded, another level) runs the pass; a new Sun pass forces it; nothing with the dust off', () => {
    const s = createDustSchedule(g); s.move([0, 0, 0]); s.drawn(ranges); s.take();
    s.drawn([[0, 5330], [5330, 1200]]); expect(s.take()).toBe(true); expect(s.ranges).toEqual([[0, 5330], [5330, 1200]]);
    s.force(); expect(s.take()).toBe(true);
    expect(s.move([50, 0, 0], false)).toBe(false); s.drawn([[0, 10]], false); expect(s.take()).toBe(false);
  });
});

describe('COS-V2-09b the density view inside the sphere of the stars', () => {
  it('a ray that misses the sphere gets nothing; one that crosses it, the chord; from inside, from the camera on', () => {
    expect(raySphere([0, -700, 0], [1, 0, 0], 300)).toBe(null); // passes beside it
    expect(raySphere([0, -700, 0], [0, -1, 0], 300)).toBe(null); // looks away
    const [t0, t1] = raySphere([0, -700, 0], [0, 1, 0], 300); expect(t0).toBeCloseTo(400, 9); expect(t1).toBeCloseTo(1000, 9);
    const inside = raySphere([10, 0, 0], [1, 0, 0], 300); expect(inside[0]).toBe(0); expect(inside[1]).toBeCloseTo(290, 9);
    // the corners of the cube of the grid are outside the sphere: a ray through a corner only gets nothing there
    expect(raySphere([0, 0, 0], [1, 0, 0], 300)[1]).toBeLessThan(Math.hypot(300, 300, 300));
  });
  it('the shader cuts the march at the sphere (densityMesh: the radius is required; the sphere drawn barely larger)', () => {
    const src = fs.readFileSync('src/lab/cosmos-probe/probe-dust-gpu.js', 'utf8');
    expect(src).toMatch(/throw new Error\('densityMesh: the radius of the sphere of the stars is needed'\)/);
    expect(src).toMatch(/SphereGeometry\(radius \* 1\.002/);
    expect(fs.readFileSync('src/lab/cosmos-probe/probe-lod-app.js', 'utf8')).toMatch(/sphereRadius: index\.tiles\?\.radiusPc/);
  });
});

describe('COS-V2-09b the GPU checks, when tools/cosmos-probe/run-probe.mjs --volume-b has run', () => {
  const file = 'tmp/cos-v2-09b/results.json';
  it.skipIf(!fs.existsSync(file))('the camera pass from the Sun gives 08b bit for bit; no haze past the sphere; the light conserved', () => {
    const r = JSON.parse(fs.readFileSync(file, 'utf8')); const runs = Object.values(r.browsers).flatMap((b) => b.runs ?? []);
    const sun = runs.map((x) => x.measure?.sunExact).filter(Boolean); expect(sun.length).toBeGreaterThan(0);
    for (const s of sun) { expect(s.stars).toBeGreaterThan(0); expect(s.agNotZero).toBe(0); expect(s.colourNotEqual).toBe(0); }
    const dens = runs.map((x) => x.measure?.densityOutside).filter(Boolean); expect(dens.length).toBeGreaterThan(0);
    for (const d of dens) expect(d.outsideLit).toBe(0);
    const cons = runs.map((x) => x.measure?.conservation).filter(Boolean);
    for (const c of cons) expect(Math.abs(c.transmissionDiffPercent)).toBeLessThan(0.1);
  });
});
