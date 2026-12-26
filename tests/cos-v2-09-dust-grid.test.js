// COS-V2-09: the dust as a volume (lab only). The resampling of the real map is checked in Python (tools/cosmos_dust/grid.py check: known
// voxels recomputed from the map, the point error) and against every star by tools/cosmos-dust-grid-compare.mjs; here the JavaScript
// side, on synthetic grids: the decoding, the trilinear sampling, the camera-star integral, the equality with COS-V2-08b at the Sun, the
// conservation of the light (absorption only), the typical colour and the per-star dust of the shader.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRID_HALF, STEPS, agAt, clipSegment, codeOf, colourAt, colourTable, decodeGrid, fromHalf, integrateA0, integrateA0Fine, makeGrid, nearestColour, reddeningAt, sampleGrid, toHalf, typicalColourOf } from '../src/lab/cosmos-probe/probe-dust-grid.js';
import { agOf, encodeAg, encodeDustFlags, intrinsicAtA0 } from '../src/lab/cosmos-probe/probe-dust.js';
import { diffuseAt, dimming, faintScreenLight, screenLightOf, summariseBlock, UNRESOLVED_LIGHT } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { BYTE, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { DUST_ATTR, encodeRecords, levelStarSink } from '../src/lab/cosmos-probe/probe-levels.js';

/** A grid whose voxel centres hold f(x, y, z). */
function gridOf(n, f, half = GRID_HALF) {
  const size = (2 * half) / n; const data = new Float32Array(n * n * n);
  for (let z = 0; z < n; z += 1) for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) data[x + n * (y + n * z)] = f(-half + (x + 0.5) * size, -half + (y + 0.5) * size, -half + (z + 0.5) * size);
  return makeGrid(n, data, half);
}

describe('COS-V2-09 the grid: decoding and sampling', () => {
  it('half floats go there and back (the GPU copy of the grid)', () => {
    for (const v of [0, 1e-7, 3.1e-5, 0.001234, 0.0517, 0.3946, 1, 2.5]) { const back = fromHalf(toHalf(v)); expect(Math.abs(back - v)).toBeLessThanOrEqual(Math.max(v * 2 ** -11, 2 ** -25)); }
  });
  it('decodes every encoding of grid.py within its stated error', () => {
    const n = 4; const vals = Float32Array.from({ length: 64 }, (_, i) => (i === 0 ? 0 : 0.4 * (i / 63) ** 3));
    const vmax = Math.max(...vals); const meta = { n, encodings: { u8sqrt: { vmax }, u8log: { vmax, vmin: 1e-6 } } };
    const sq = Uint8Array.from(vals, (v) => Math.round(255 * Math.sqrt(v / vmax)));
    const lg = Uint8Array.from(vals, (v) => (v < 1e-6 ? 0 : 1 + Math.round((254 * Math.log(v / 1e-6)) / Math.log(vmax / 1e-6))));
    const h = new Uint8Array(128); const dv = new DataView(h.buffer); vals.forEach((v, i) => dv.setUint16(2 * i, toHalf(v), true));
    const f = new Uint8Array(256); const fv = new DataView(f.buffer); vals.forEach((v, i) => fv.setFloat32(4 * i, v, true));
    expect(Array.from(decodeGrid(meta, 'f32', f))).toEqual(Array.from(vals));
    decodeGrid(meta, 'f16', h).forEach((v, i) => expect(Math.abs(v - vals[i])).toBeLessThanOrEqual(vals[i] * 2 ** -11 + 2 ** -24));
    decodeGrid(meta, 'u8sqrt', sq).forEach((v, i) => expect(Math.abs(Math.sqrt(v) - Math.sqrt(vals[i]))).toBeLessThanOrEqual(Math.sqrt(vmax) / 510 + 1e-9));
    decodeGrid(meta, 'u8log', lg).forEach((v, i) => { if (vals[i] >= 1e-6) expect(Math.abs(Math.log(v / vals[i]))).toBeLessThanOrEqual(Math.log(vmax / 1e-6) / 508 + 1e-9); });
    expect(() => decodeGrid(meta, 'f16', new Uint8Array(10))).toThrow(/bytes, expected/);
  });
  it('a known point: at a voxel centre the grid gives its value; between centres a linear field exactly (trilinear)', () => {
    const lin = (x, y, z) => 0.01 + 1e-5 * x - 2e-5 * y + 3e-5 * z;
    const g = gridOf(16, lin);
    const s = g.size; expect(sampleGrid(g, -GRID_HALF + 2.5 * s, -GRID_HALF + 7.5 * s, -GRID_HALF + 11.5 * s)).toBeCloseTo(lin(-GRID_HALF + 2.5 * s, -GRID_HALF + 7.5 * s, -GRID_HALF + 11.5 * s), 8);
    for (const p of [[0, 0, 0], [123.4, -56.7, 89.1], [-250, 250, -250], [12.3, 45.6, -78.9]]) expect(sampleGrid(g, ...p)).toBeCloseTo(lin(...p), 7);
    expect(sampleGrid(g, 301, 0, 0)).toBe(0); // outside the cube: no dust
  });
  it.skipIf(!fs.existsSync('tmp/cos-v2-09/check-grid-192.json'))('the real map: voxels recomputed from the map equal the stored grid (grid.py check)', () => {
    const c = JSON.parse(fs.readFileSync('tmp/cos-v2-09/check-grid-192.json', 'utf8'));
    expect(c.voxelPass).toBe(true); expect(c.voxelMaxRelDiff).toBeLessThan(1e-6);
  });
});

describe('COS-V2-09 the camera-star integral', () => {
  const rho = 0.002; const flat = gridOf(8, () => rho);
  it('a constant density: A0 = density x the length inside the cube, for any number of steps', () => {
    expect(integrateA0(flat, [0, 0, 0], [100, 50, -20], 1)).toBeCloseTo(rho * Math.hypot(100, 50, -20), 6);
    expect(integrateA0(flat, [0, 0, 0], [100, 50, -20], STEPS)).toBeCloseTo(rho * Math.hypot(100, 50, -20), 6);
    // from outside the cube: only the part inside counts (the camera at 700 pc, the star at 100 pc: 200 pc inside)
    expect(integrateA0(flat, [0, -700, 0], [0, 100, 0], 7)).toBeCloseTo(rho * 400, 6);
    expect(integrateA0(flat, [0, -700, 0], [0, -400, 0], 7)).toBe(0);
    expect(clipSegment([0, -700, 0], [0, 100, 0])).toEqual([0.5, 1]);
  });
  it('a linear density: the middle of each part gives the integral exactly', () => {
    const g = gridOf(32, (x, y, z) => 0.01 + 2e-5 * x + 1e-5 * z);
    const a = [-10, 20, 5]; const b = [150, -80, 60]; const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const exact = L * (0.01 + 2e-5 * (a[0] + b[0]) / 2 + 1e-5 * (a[2] + b[2]) / 2);
    for (const N of [1, 8, STEPS]) expect(integrateA0(g, a, b, N) / exact).toBeCloseTo(1, 6);
    expect(integrateA0Fine(g, a, b) / exact).toBeCloseTo(1, 6);
  });
  it('a cloud: more steps come closer to the fine integral; zero length gives zero', () => {
    const cloud = gridOf(64, (x, y, z) => 0.0005 + 0.2 * Math.exp(-((x - 120) ** 2 + (y - 15) ** 2 + z ** 2) / (2 * 6 ** 2)));
    const fine = integrateA0Fine(cloud, [0, 0, 0], [250, 30, 0]);
    const err = (N) => Math.abs(integrateA0(cloud, [0, 0, 0], [250, 30, 0], N) - fine);
    expect(err(128)).toBeLessThan(err(8)); expect(err(STEPS) / fine).toBeLessThan(0.05);
    expect(integrateA0(cloud, [1, 2, 3], [1, 2, 3])).toBe(0);
  });
});

describe('COS-V2-09 at the Sun the camera line is the dust of COS-V2-08b', () => {
  it('with the same A0, A_G and the observed colour of 08b come back from the intrinsic colour (the shader reddens it again)', () => {
    for (const [obs, a0, absG] of [[0.8, 0.3, 4.0], [1.2, 0.05, 6.0], [2.0, 1.0, 8.0], [3.2, 0.4, 11.0], [4.5, 0.8, 13.0], [-0.1, 0.5, 2.0]]) {
      const top = absG < 5; const x0 = intrinsicAtA0(obs, a0, absG);
      expect(Math.abs(agAt(x0, a0, top) - agOf(obs, a0, absG))).toBeLessThan(1e-12);
      expect(Math.abs(x0 + reddeningAt(x0, a0, top) - obs)).toBeLessThan(1e-9);
    }
    expect(agAt(1.0, 0, false)).toBe(0); expect(reddeningAt(1.0, 0, false)).toBe(0);
  });
});

describe('COS-V2-09 absorption only: the light is conserved', () => {
  const stars = (() => { const n = 40; const s = { position: new Float32Array(n * 3), colour: new Uint8Array(n * 4), absG: new Float32Array(n) };
    for (let i = 0; i < n; i += 1) { s.position.set([100 + (i % 7) * 1.3, 40 + (i % 5) * 0.9, -3 + (i % 3) * 1.1], i * 3); s.colour.set([200, 180 + (i % 4) * 10, 150, 255], i * 4); s.absG[i] = 9 + (i % 9) * 0.6; }
    return s; })();
  it('the summed light of a cube with dust = the summed light of the same stars each dimmed by A_G (tau^p per term)', () => {
    const ag = 0.37; const center = [103, 42, -2]; const cam = [0, 0, 0];
    const dimmed = { ...stars, absG: stars.absG.map((m) => m + ag) };
    const a = diffuseAt(summariseBlock(stars, 0, 40, center), 0, cam, 1, new Float64Array(56), 1, () => ({ tau: dimming(ag), f: [1, 1, 1] }));
    const b = diffuseAt(summariseBlock(dimmed, 0, 40, center), 0, cam, 1);
    for (let o = 0; o < 8; o += 1) for (let k = 0; k < 3; k += 1) if (b[o * 7 + k] > 0) expect(a[o * 7 + k] / b[o * 7 + k]).toBeCloseTo(1, 6); // float32 M_G + A_G: 1e-6
    const none = diffuseAt(summariseBlock(stars, 0, 40, center), 0, cam, 1);
    let lw = 0; let l0 = 0; for (let o = 0; o < 8; o += 1) for (let k = 0; k < 3; k += 1) { lw += a[o * 7 + k]; l0 += none[o * 7 + k]; }
    expect(lw).toBeLessThan(l0); // the dust takes light, never adds it
  });
  it('the light of one star on screen: the faint formula below UNRESOLVED_LIGHT, and it never grows when dimmed', () => {
    for (const l of [1e-4, 0.01, UNRESOLVED_LIGHT * 0.9]) expect(screenLightOf(l, 1)).toBeCloseTo(faintScreenLight(l, 1), 12);
    let prev = Infinity; for (let ag = 0; ag <= 6; ag += 0.25) { const v = screenLightOf(50 * dimming(ag), 1.25); expect(v).toBeLessThanOrEqual(prev); prev = v; }
    expect(dimming(0)).toBe(1); expect(dimming(1)).toBeCloseTo(10 ** -0.26, 12);
  });
  it('the reddening of a summed light: its colour found in the table, then moved by E(BP-RP)', () => {
    const t = colourTable((x) => [1, Math.max(0, 1 - 0.2 * x), Math.max(0, 1 - 0.35 * x)]);
    const c = colourAt(t, 1.0); expect(nearestColour(t, c.map((v) => 3 * v))).toBeCloseTo(1.0, 1);
    const r = colourAt(t, 1.0 + reddeningAt(1.0, 0.8, false)); expect(r[2] / r[0]).toBeLessThan(c[2] / c[0]); // redder
  });
});

describe('COS-V2-09 the typical colour and the dust of every star for the shader', () => {
  const points = [[-0.12, 10700, 0.515], [0.5, 6800, 2.9], [0.45, 6900, 2.8], [1.0, 5000, 5.9], [2.0, 3800, 9.0], [5.1, 2500, 15.9]];
  it('typicalColourOf: the rows where M_G grows, linear between them, held at the ends (colour_domain.py TypicalColour)', () => {
    const t = typicalColourOf(points);
    expect(t(0)).toBe(-0.12); expect(t(20)).toBe(5.1); expect(t(2.9)).toBeCloseTo(0.5, 12);
    expect(t((5.9 + 9.0) / 2)).toBeCloseTo(1.5, 12); // the row (0.45, 2.8) is dropped: M_G did not grow
  });
  it('levelStarSink camera (COS-V2-09b): the stars as observed, and per star x0, the code, the A_G and E of 08b', () => {
    const tables = starTables(() => [1, 1, 1]); const out = starArrays(3);
    const index = { blocks: [{ count: 3, center: [0, 0, 0], half: 300, protected: 0 }], nonGaia: [] };
    const sink = levelStarSink(index, out, tables, null, { dust: true, camera: { typical: () => 1.25 } });
    const stars = [{ x: 10, y: 0, z: 0, bpRp: 1.2, absG: 6, relErr: 0.01 }, { x: 20, y: 0, z: 0, bpRp: null, absG: 8, relErr: 0.01 }, { x: 30, y: 0, z: 0, bpRp: 0.5, absG: 3, relErr: 0.01 }];
    const dust = { ag: Uint8Array.from([encodeAg(0.3), encodeAg(0.2), 255]), flags: Uint8Array.from([0, encodeDustFlags({ colourUnknown: true }), 0]) };
    sink.put(0, 0, encodeRecords(stars, [0, 0, 0], 300, dust));
    const at = (k, q) => out.dustAttr[k * DUST_ATTR + q];
    expect(at(0, 1)).toBe(codeOf(true, true, false)); expect(at(0, 0)).toBeLessThan(1.2 + 1e-9); // its intrinsic colour
    expect(Math.abs(at(0, 2) - 0.3)).toBeLessThan(0.01); // the A_G of 08b (its byte)
    expect(Math.abs(at(0, 0) + at(0, 3) - 1.2)).toBeLessThan(0.015); // x0 + E = the observed BP-RP (its byte)
    expect(at(1, 1)).toBe(codeOf(true, false, false)); expect(at(1, 0)).toBe(1.25); expect(at(1, 3)).toBe(0); // no BP-RP: typical colour, no E
    expect(at(2, 1)).toBe(0); // no A_G: no dust drawn
    expect(Math.abs(out.absG[0] - 6)).toBeLessThan(0.06); // as observed (bytes: 0.1 mag steps)
    expect(() => levelStarSink(index, starArrays(3), tables, null, { dust: false, camera: { typical: () => 1 } })).toThrow(/as observed/);
    expect(BYTE.missing).toBe(255);
  });
});
