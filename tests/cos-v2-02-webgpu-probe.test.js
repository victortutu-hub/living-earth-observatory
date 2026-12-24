// COS-V2-02: the WebGPU probe. The pure part (probe-math.js): a streak keeps the light of the star, the stress copies are
// deterministic and marked, the statistics and the budget; the vendored WebGPU build of three@0.185.1 matches its manifest; the
// probe page is not linked from any public page.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRAME_60_MS, STRESS_SHIFT_PC, budgetAt, frameStats, prng, streakLight, streakPeakScale, stressInstances } from '../src/lab/cosmos-probe/probe-math.js';
import { importSpecifiers } from '../tools/vendor-libs.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));

describe('COS-V2-02: a streak keeps the light of its star', () => {
  it('scales the peak by pi c^2 / (pi c^2 + sqrt(pi) c L): 1 for a point, smaller for a longer streak', () => {
    expect(streakPeakScale(2, 0)).toBe(1);
    expect(streakPeakScale(2, 10)).toBeCloseTo((Math.PI * 4) / (Math.PI * 4 + Math.sqrt(Math.PI) * 2 * 10), 12);
    expect(streakPeakScale(2, 100)).toBeLessThan(streakPeakScale(2, 10));
  });

  it('gives the same total light for any length (summed over the pixels)', () => {
    const point = streakLight({ peak: 1, corePx: 1.5, lengthPx: 0 });
    expect(point).toBeCloseTo(Math.PI * 1.5 * 1.5, 2);
    for (const L of [3, 20, 120]) expect(streakLight({ peak: 1, corePx: 1.5, lengthPx: L }) / point).toBeCloseTo(1, 3);
  });
});

describe('COS-V2-02: the stress test (not data)', () => {
  const real = { count: 3, position: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), range: new Float32Array([0.9, 1.1, 0.8, 1.2, 0.95, 1.05]), colour: new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255]), absG: new Float32Array([4, 5, 6]) };
  it('keeps the real stars first and unmoved, repeats them, moves each copy by at most the declared shift', () => {
    const s = stressInstances(real, 10);
    expect(s.count).toBe(10); expect(s.stress).toBe(true);
    expect([...s.position.subarray(0, 9)]).toEqual([...real.position]);
    for (let k = 3; k < 10; k += 1) {
      const i = k % 3;
      for (let a = 0; a < 3; a += 1) expect(Math.abs(s.position[k * 3 + a] - real.position[i * 3 + a])).toBeLessThanOrEqual(STRESS_SHIFT_PC + 1e-5);
      expect(s.absG[k]).toBe(real.absG[i]); expect(s.range[k * 2 + 1]).toBeCloseTo(real.range[i * 2 + 1], 6); expect(s.colour[k * 4]).toBe(real.colour[i * 4]);
    }
    expect(stressInstances(real, 3).stress).toBe(false);
  });
  it('is the same on every run (a seeded generator)', () => {
    expect([...stressInstances(real, 50).position]).toEqual([...stressInstances(real, 50).position]);
    const r = prng(1); const xs = Array.from({ length: 1000 }, r);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0); expect(Math.max(...xs)).toBeLessThan(1);
  });
});

describe('COS-V2-02: frame statistics and the 60 fps budget', () => {
  it('reads median and p95', () => {
    const s = frameStats(Array.from({ length: 101 }, (_, i) => i));
    expect(s.median).toBe(50); expect(s.p95).toBeCloseTo(95, 9); expect(s.n).toBe(101);
    expect(frameStats([])).toBeNull();
  });
  it('interpolates the count that fits 16.7 ms, and says when it extrapolates', () => {
    expect(budgetAt([{ count: 1e6, ms: 10 }, { count: 2e6, ms: 20 }])).toEqual({ count: Math.round(1e6 + ((FRAME_60_MS - 10) / 10) * 1e6), within: true });
    expect(budgetAt([{ count: 1e6, ms: 2 }, { count: 2e6, ms: 4 }]).note).toMatch(/extrapolated/);
    expect(budgetAt([{ count: 1e6, ms: 30 }])).toBeNull();
  });
});

describe('COS-V2-02: lib/ and the page', () => {
  it('vendors build/three.webgpu.js of three@0.185.1 with the sha256 of the manifest, and nothing imports from outside', () => {
    const manifest = JSON.parse(file('lib/MANIFEST.json').toString());
    const entry = manifest.packages.find((p) => p.name === 'three').files.find((f) => f.path === 'three@0.185.1/build/three.webgpu.js');
    const bytes = file('lib/three@0.185.1/build/three.webgpu.js');
    expect(entry.sha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
    expect(entry.bytes).toBe(bytes.length);
    expect(importSpecifiers(bytes.toString())).toEqual(['./three.core.js']);
  });
  it('skips an import written in a comment line', () => {
    expect(importSpecifiers("// import 'https://example.org/x.js';\nimport { a } from './a.js';")).toEqual(['./a.js']);
  });
  it('is a lab page: not linked from the public pages', () => {
    for (const page of ['index.html', 'living-cosmos.html', 'living-sun.html', 'earth-eonet-relief.html', 'living-protein.html']) {
      if (!fs.existsSync(new URL(`../${page}`, import.meta.url))) continue;
      expect(file(page).toString()).not.toContain('cosmos-webgpu-probe');
    }
    expect(file('lab/cosmos-webgpu-probe.html').toString()).toContain('noindex');
  });
});
