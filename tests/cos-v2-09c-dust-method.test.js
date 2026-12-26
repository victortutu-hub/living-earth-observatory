// COS-V2-09c: the dust method chosen by the camera's place, the WebGL2 fallback, the work spread over frames (probe only).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  METHOD_FAR_PC, METHOD_NEAR_PC, agAt, correctedDust, createLineCache, methodWeight, reddeningAt,
} from '../src/lab/cosmos-probe/probe-dust-grid.js';
import { ABSORB_PER_FRAME, GPU_STARS_PER_FRAME, rangesPart } from '../src/lab/cosmos-probe/probe-lod.js';
import { dustLegend, dustPlan } from '../src/lab/cosmos-probe/probe-lod-app.js';

const SUN = [0, 0, 0];
const at = (d) => [0, 0, d]; // hypot(0, 0, d) is d exactly
let seed = 7; const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe('COS-V2-09c: the method chosen by the place of the camera', () => {
  it('the zone is measured, between the Sun and the edge of the grid', () => {
    expect(METHOD_NEAR_PC).toBeGreaterThanOrEqual(0);
    expect(METHOD_FAR_PC).toBeGreaterThan(METHOD_NEAR_PC);
    expect(METHOD_FAR_PC).toBeLessThanOrEqual(300);
  });
  it('the camera at the Sun: weight 1, every star exactly its 08b values', () => {
    expect(methodWeight(SUN)).toBe(1);
    for (let n = 0; n < 2000; n += 1) {
      const ag08 = rand() * 2; const x0 = -0.3 + rand() * 3; const e08 = reddeningAt(x0, ag08 / 0.8, false); const a0 = rand() * 3; const top = rand() < 0.5;
      const r = correctedDust(ag08, e08, x0, a0, a0, top, methodWeight(SUN));
      expect(r.ag).toBe(ag08); expect(r.e).toBe(e08);
    }
  });
  it('the camera far from the Sun: weight 0, exactly the grid of COS-V2-09 (A_G and E of the camera line)', () => {
    for (const d of [METHOD_FAR_PC, METHOD_FAR_PC + 1, 150, 700]) expect(methodWeight(at(d))).toBe(0);
    for (let n = 0; n < 2000; n += 1) {
      const ag08 = rand() * 2; const x0 = -0.3 + rand() * 3; const a0c = rand() * 3; const a0s = rand() * 3; const top = rand() < 0.5;
      const r = correctedDust(ag08, 0.5, x0, a0c, a0s, top, methodWeight(at(150)));
      expect(r.ag).toBe(agAt(x0, a0c, top)); expect(r.e).toBe(reddeningAt(x0, a0c, top));
    }
  });
  it('the transition is continuous and smooth: no jump, falling from 1 to 0, flat at both ends', () => {
    let last = 1; let maxStep = 0; const step = 0.01;
    for (let d = 0; d <= METHOD_FAR_PC + 5; d += step) {
      const w = methodWeight(at(d)); expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(1);
      expect(w).toBeLessThanOrEqual(last + 1e-15); maxStep = Math.max(maxStep, last - w); last = w;
    }
    // smoothstep: the steepest slope is 1.5 / (far - near) per pc
    expect(maxStep).toBeLessThanOrEqual((1.5 / (METHOD_FAR_PC - METHOD_NEAR_PC)) * step * 1.0001);
    const eps = 1e-3 * (METHOD_FAR_PC - METHOD_NEAR_PC);
    expect(1 - methodWeight(at(METHOD_NEAR_PC + eps))).toBeLessThan(1e-5); // flat where it leaves 1
    expect(methodWeight(at(METHOD_FAR_PC - eps))).toBeLessThan(1e-5); // and where it reaches 0
    // the dust of a star follows: a small move of the camera, a small change
    const x0 = 0.8; const ag08 = 0.9; const e08 = 0.3; const a0c = 0.4; const a0s = 1.3;
    let prev = null;
    for (let d = 0; d <= METHOD_FAR_PC + 5; d += step) {
      const r = correctedDust(ag08, e08, x0, a0c, a0s, false, methodWeight(at(d)));
      if (prev) expect(Math.abs(r.ag - prev)).toBeLessThan(0.01); prev = r.ag;
    }
  });
  it('the GPU pass uses the same formula and the same weight', () => {
    const gpu = fs.readFileSync('src/lab/cosmos-probe/probe-dust-gpu.js', 'utf8');
    expect(gpu).toMatch(/d4\.y\.mul\(uW\)\.add\(agNode\(x0, a0, top\)\.sub\(agNode\(x0, a0s, top\)\.mul\(uW\)\)\)/);
    expect(fs.readFileSync('src/lab/cosmos-probe/probe-lod.js', 'utf8')).toMatch(/w: methodWeight\(schedule\.camera\)/);
  });
});

describe('COS-V2-09c: the WebGL2 fallback', () => {
  it('WebGPU: the camera line, the density view when asked', () => {
    expect(dustPlan('webgpu', { dust: true, dustPath: 'camera', densityView: true })).toEqual({ dustMode: 'camera', dustPath: 'camera', densityView: true, note: null });
  });
  it('WebGL2: the Sun line of 08b, no grid, no density view, no error, a note', () => {
    const p = dustPlan('webgl2', { dust: true, dustPath: 'camera', densityView: false });
    expect(p.dustMode).toBe('sunWebgl2'); expect(p.dustPath).toBe('sun'); expect(p.densityView).toBe(false); expect(p.note).toMatch(/needs WebGPU/);
    const q = dustPlan('webgl2', { dust: true, dustPath: 'camera', densityView: true });
    expect(q.densityView).toBe(false); expect(q.note).toMatch(/density is not drawn/);
    expect(dustLegend('sunWebgl2')).toContain('dust as seen from the Sun (WebGL2)');
  });
  it('the dust taken away and ?dustpath=sun are the same on both backends', () => {
    for (const backend of ['webgpu', 'webgl2']) {
      expect(dustPlan(backend, { dust: false, dustPath: 'camera', densityView: false }).dustMode).toBe('off');
      expect(dustPlan(backend, { dust: true, dustPath: 'sun', densityView: false }).dustMode).toBe('sun');
      expect(() => dustPlan(backend, { dust: false, dustPath: 'camera', densityView: true })).toThrow(/density/);
    }
  });
  it('the camera legend says how good the approximation is, in words', () => {
    const text = dustLegend('camera');
    expect(text).toContain('an approximation of the map');
    expect(text).toMatch(/typically within [0-9.]+ mag/);
  });
});

describe('COS-V2-09c: the work spread over frames', () => {
  it('the lines of the summed light: after a move at most perFrame a frame, the old value meanwhile, all redone in turn', () => {
    let calls = 0; const integrate = (from, to) => { calls += 1; return from[0] + to[0]; };
    const per = 5; const lines = createLineCache(integrate, per);
    const keys = Array.from({ length: 23 }, (_, k) => k);
    lines.beginFrame(); for (const k of keys) expect(lines.camera(k, [1, 0, 0], k, 0, 0, k)).toBe(1 + k); // first time: all at once
    expect(calls).toBe(23); expect(lines.stats.first).toBe(23);
    // the camera stays: nothing is integrated
    lines.beginFrame(); for (const k of keys) lines.camera(k, [1, 0, 0], k, 0, 0, k); expect(calls).toBe(23);
    // the camera moves: per frame at most `per` lines redone, the others keep the old value (stale, counted)
    lines.moved(); let frames = 0; const seen = new Set();
    while (seen.size < keys.length) {
      frames += 1; lines.beginFrame(); const before = calls;
      for (const k of keys) { const v = lines.camera(k, [10, 0, 0], k, 0, 0, k); if (v === 10 + k) seen.add(k); else expect(v).toBe(1 + k); }
      expect(calls - before).toBeLessThanOrEqual(per);
      if (seen.size < keys.length) { expect(lines.stats.stale).toBeGreaterThan(0); expect(lines.staleLeaves.size).toBeGreaterThan(0); }
      expect(frames).toBeLessThan(20);
    }
    expect(frames).toBe(Math.ceil(keys.length / per));
    // the Sun's lines do not depend on the camera
    lines.beginFrame(); const c0 = calls; lines.sun(0, 3, 0, 0, 0); lines.moved(); lines.beginFrame(); lines.sun(0, 3, 0, 0, 0); expect(calls - c0).toBe(1);
  });
  it('the probe keeps a budget of lines per frame and turns between the leaves', () => {
    expect(ABSORB_PER_FRAME).toBeGreaterThan(0);
    const src = fs.readFileSync('src/lab/cosmos-probe/probe-lod.js', 'utf8');
    expect(src).toMatch(/createLineCache\(\(from, to\) => integrateA0Path\(dust\.grid, from, to, maxSteps\), ABSORB_PER_FRAME\)/);
    expect(src).toMatch(/absorbCursor = stopped >= 0 \? stopped : start/);
  });
  it('the camera pass: parts of GPU_STARS_PER_FRAME stars, in order, every star once per turn, from where it stopped', () => {
    const ranges = [[0, 7], [100, 3], [200, 11], [500, 4]]; const total = 25;
    const all = (part) => part.flatMap(([f, c]) => Array.from({ length: c }, (_, i) => f + i));
    const every = all(ranges);
    expect(all(rangesPart(ranges, total, 0, total))).toEqual(every);
    const got = []; let cursor = 0;
    for (const n of [6, 6, 6, 6, 1]) { got.push(...all(rangesPart(ranges, total, cursor, n))); cursor = (cursor + n) % total; }
    expect(got).toEqual(every);
    // a new place of the camera mid-turn: it goes on from the cursor and wraps to the start
    expect(all(rangesPart(ranges, total, 20, 10))).toEqual([...every.slice(20), ...every.slice(0, 5)]);
    expect(GPU_STARS_PER_FRAME).toBeGreaterThan(0);
  });
  it('a star not reached yet shows 08b (the Sun pass writes it), never an empty value', () => {
    const gpu = fs.readFileSync('src/lab/cosmos-probe/probe-dust-gpu.js', 'utf8');
    expect(gpu).toMatch(/if \(writesSun\) \{ sDust\.element\(k\)\.assign\(vec4\(d4\.xyz, a0\)\); sOut\.element\(k\)\.assign\(vec2\(0, p4\.w\.add\(d4\.z\)\)\); return; \}/);
  });
});

describe('COS-V2-09c: the measurement (skipped until tmp/cos-v2-09c/results.json exists)', () => {
  const file = 'tmp/cos-v2-09c/results.json';
  const has = fs.existsSync(file);
  (has ? it : it.skip)('the GPU checks of the run: 08b at the Sun, conservation, WebGL2 drawn without error', () => {
    const results = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const entry of Object.values(results.browsers)) {
      for (const row of entry.runs) {
        if (row.status === 'error') throw new Error(`${row.label}: ${row.error}`);
        const m = row.measure; if (!m) continue;
        if (m.sunExact) { expect(m.sunExact.agNotZero).toBe(0); expect(m.sunExact.colourNotEqual).toBe(0); }
        if (m.conservation) expect(Math.abs(m.conservation.transmissionDiffPercent)).toBeLessThan(0.1);
      }
      for (const w of Object.values(entry.webgl2 ?? {})) { expect(w.status).toBe('drawn'); expect(w.dustMode).toBe('sunWebgl2'); }
    }
  });
});

describe('COS-V2-09c: the zone and the words come from the measurement (skipped until tmp/cos-v2-09c/method-sweep.json exists)', () => {
  const file = 'tmp/cos-v2-09c/method-sweep.json';
  (fs.existsSync(file) ? it : it.skip)('METHOD_NEAR_PC / METHOD_FAR_PC around the crossing, the legend words of the sweep', async () => {
    const r = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { CAMERA_PATH_ERROR_WORDS } = await import('../src/lab/cosmos-probe/probe-dust-grid.js');
    expect(METHOD_NEAR_PC).toBe(r.nearPc); expect(METHOD_FAR_PC).toBe(r.farPc);
    expect(r.crossingPc).toBeGreaterThan(METHOD_NEAR_PC); expect(r.crossingPc).toBeLessThan(METHOD_FAR_PC);
    expect(CAMERA_PATH_ERROR_WORDS).toBe(r.legend.words);
  });
});
