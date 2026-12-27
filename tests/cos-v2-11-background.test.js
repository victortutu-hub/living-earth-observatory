// COS-V2-11: the background of the sky from the Gaia DR4 fluxes, with the stars drawn one by one taken away. The HEALPix cells, the
// light of a cell in the light of the stars, the subtraction and its negative cells, the conservation of the flux for every combination
// of tiers (on synthetic data always; on the real map when tools/cosmos-v2/build-background.mjs and the runner have run), the words of
// the legend for the public and with ?debug=1, the resize without loading again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BACKGROUND_FORMAT, BRIGHT_G, SKY_STAR_PC, UNIT, ang2pixNest, brightInBackground, cellOfRaDec, cellOfSourceId, cellSolidAngle, createBackground, faintLight, galacticToIcrs, lightOfG, raDecToGalactic, screenLightOfG, skyAbsG, subtract, texelCells, toHalf } from '../src/cosmos-v2/engine/background.js';
import { UNRESOLVED_LIGHT, faintScreenLight, screenLightOf } from '../src/cosmos-v2/engine/lod-math.js';
import { PUBLIC, legendTexts } from '../src/cosmos-v2/app/legend.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const M = [[-0.0548755604162154, -0.873437090234885, -0.4838350155487132], [0.4941094278755837, -0.4448296299600112, 0.746982244497219], [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]];
const fromHalf = (h) => { const s = h & 0x8000 ? -1 : 1; const e = (h >> 10) & 0x1f; const m = h & 0x3ff; return e === 0 ? s * 2 ** -14 * (m / 1024) : s * 2 ** (e - 15) * (1 + m / 1024); };

describe('COS-V2-11 HEALPix cells', () => {
  it('puts the poles and the equator in the right base cells (nside 1) and the Gaia source_id gives the cell', () => {
    expect(ang2pixNest(1, 0.999, 0.1)).toBe(0); expect(ang2pixNest(1, 0.999, Math.PI / 2 + 0.1)).toBe(1);
    expect(ang2pixNest(1, 0, 0.01)).toBe(4); expect(ang2pixNest(1, -0.999, 0.1)).toBe(8);
    expect(cellOfSourceId('34359738368', 12)).toBe(1); // one level-12 cell is 2^35 ids
    expect(cellOfSourceId(String(2n ** 43n * 5n + 7n), 8)).toBe(5);
  });
  it('fills every cell about equally from directions uniform on the sphere (nested numbering, nside 4)', () => {
    const counts = new Array(192).fill(0); let seed = 12345; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32
    for (let k = 0; k < 192000; k += 1) counts[ang2pixNest(4, 2 * rnd() - 1, 2 * Math.PI * rnd())] += 1;
    expect(Math.min(...counts)).toBeGreaterThan(850); expect(Math.max(...counts)).toBeLessThan(1150);
  });
  it('the four children of a cell are the cell at the next level (nested)', () => {
    for (let k = 0; k < 2000; k += 1) {
      const z = Math.cos(k * 0.7) * 0.999; const phi = (k * 2.39996) % (2 * Math.PI);
      expect(ang2pixNest(256, z, phi) >> 2).toBe(ang2pixNest(128, z, phi));
    }
  });
  it('the galactic frame goes back to ICRS (the transpose) and the galactic centre is at RA 266.4, Dec -28.9', () => {
    const g = raDecToGalactic(M, 266.405, -28.936); expect(g[0]).toBeGreaterThan(0.9999);
    const e = galacticToIcrs(M, g); const back = [Math.cos(-28.936 * Math.PI / 180) * Math.cos(266.405 * Math.PI / 180), Math.cos(-28.936 * Math.PI / 180) * Math.sin(266.405 * Math.PI / 180), Math.sin(-28.936 * Math.PI / 180)];
    for (let i = 0; i < 3; i += 1) expect(e[i]).toBeCloseTo(back[i], 10);
  });
  it('agrees with the cell the archive encodes in source_id for the DR4 bright stars (when kept)', () => {
    const file = path.join(ROOT, 'tmp/cos-v2-11/raw', `bright-G${BRIGHT_G}.json`); if (!fs.existsSync(file)) return;
    const rows = JSON.parse(fs.readFileSync(file, 'utf8')).rows; let same = 0;
    for (const r of rows) if (cellOfRaDec(256, Number(r.ra), Number(r.dec)) === cellOfSourceId(r.source_id, 8)) same += 1;
    expect(same / rows.length).toBeGreaterThan(0.995); // a star near a cell's edge may sit in the next one (its place of 2016 vs the id)
  });
});

describe('COS-V2-11 the light of a cell is the light of its stars drawn one by one', () => {
  it('a faint star: UNIT (0.36 l + 1.2 l^1.5 + l^2) = faintScreenLight = screenLightOf', () => {
    for (const g of [7.1, 9, 12, 15, 20]) {
      const l = lightOfG(g); expect(faintLight(l, l ** 1.5, l * l)).toBeCloseTo(faintScreenLight(l, 1), 10); expect(screenLightOfG(g)).toBeCloseTo(faintScreenLight(l, 1), 10);
    }
    expect(lightOfG(BRIGHT_G)).toBeLessThanOrEqual(UNRESOLVED_LIGHT * 1.001); expect(UNIT).toBeGreaterThan(0);
  });
  it('a bright star at SKY_STAR_PC has the light of its G (the M_G given to the point)', () => {
    for (const g of [-1.4, 0, 3, 7]) { const m = skyAbsG(g) + 5 * Math.log10(SKY_STAR_PC / 10); expect(m).toBeCloseTo(g, 10); expect(screenLightOfG(g)).toBeCloseTo(screenLightOf(lightOfG(g), 1), 10); }
  });
  it('half floats: relative error below 1e-3 over the range of the cells', () => {
    for (const v of [1e-4, 3.3e-3, 0.0712, 1, 17.5, 950]) expect(Math.abs(fromHalf(toHalf(v)) - v) / v).toBeLessThan(1e-3);
  });
});

describe('COS-V2-11 the subtraction', () => {
  it('drawn + background = total exactly when no cell goes below zero; a negative cell is set to 0 and counted', () => {
    const total = Float64Array.from([10, 5, 0, 2]); const t0 = Float64Array.from([1, 1, 0, 0]); const t1 = Float64Array.from([2, 0, 0, 3]);
    const a = subtract(total, [t0, t1], [true, false]); expect(a.negative).toBe(0); expect(a.drawn + a.sum).toBeCloseTo(a.total, 12);
    const b = subtract(total, [t0, t1], [true, true]); expect(b.negative).toBe(1); expect(b.deficit).toBeCloseTo(1, 12); expect(b.worst).toBeCloseTo(0.5, 12);
    expect(Array.from(b.background)).toEqual([7, 4, 0, 0]); expect(b.drawn + b.sum - b.deficit).toBeCloseTo(b.total, 12);
  });
  it('a bright star is in the background when it is never drawn (tier 255) or its tier is off', () => {
    expect(brightInBackground(255, [true, true, true])).toBe(true); expect(brightInBackground(1, [true, false, true])).toBe(true); expect(brightInBackground(1, [false, true, false])).toBe(false);
  });
  it('a synthetic background keeps the flux for every combination of tiers, and the texture holds the light of the cells', () => {
    const nside = 2; const cells = 48; const nt = 3; const cols = 3 + 2 * nt; const faint = new Float32Array(cols * cells);
    for (let c = 0; c < cells; c += 1) { faint[c] = 10 + c; faint[cells + c] = 100 + c; faint[2 * cells + c] = 0.8; for (let t = 0; t < nt; t += 1) { faint[(3 + t) * cells + c] = (t + 1) * 0.5; faint[(3 + nt + t) * cells + c] = (t + 1) * 5; } }
    const N = 4; const brightBuf = new ArrayBuffer(N * 32 + N * 2); const f = new Float32Array(brightBuf, 0, N * 8); const u8 = new Uint8Array(brightBuf, N * 32, N * 2);
    for (let i = 0; i < N; i += 1) { f.set([1, 0, 0, 2 + i, 0.5, Number.NaN, 1000 * (i + 1), 50], i * 8); u8[i * 2] = [0, 1, 2, 255][i]; }
    const meta = { format: BACKGROUND_FORMAT, cells, nside, tiersPc: [100, 200, 300], bright: { count: N } };
    const bg = createBackground(meta, faint.buffer, brightBuf, { matrix: M, colourOf: () => [1, 0.5, 0.25], colourOfBV: () => [1, 1, 1], texW: 64, texH: 32 });
    for (let m = 0; m < 8; m += 1) {
      const on = [0, 1, 2].map((i) => Boolean(m & (1 << i))); const s = bg.recompute(on);
      expect(Math.abs(s.flux.error)).toBeLessThan(1e-12); expect(s.negative.cells).toBe(0);
      expect(s.brightInBackground).toBe(1 + [0, 1, 2].filter((i) => !on[i]).length);
      expect(Array.from(bg.stars.weight)).toEqual([0, 1, 2, 255].map((t) => (brightInBackground(t, on) ? 1 : 0)));
    }
    bg.recompute([false, false, false]);
    const cellsOfTexels = texelCells(64, 32, nside, M); const t = 100; const c = cellsOfTexels[t];
    expect(fromHalf(bg.texture.data[t * 4])).toBeCloseTo(10 + c, 1); expect(fromHalf(bg.texture.data[t * 4 + 1])).toBeCloseTo((10 + c) * 0.5, 1);
    expect(bg.texture.cellSr).toBeCloseTo(cellSolidAngle(2), 12); expect(bg.texture.cellSr * cells).toBeCloseTo(4 * Math.PI, 10);
  });
});

describe('COS-V2-11 the real map (when built)', () => {
  const report = exists('tmp/cos-v2-11/map-report.json') ? JSON.parse(read('tmp/cos-v2-11/map-report.json')) : null;
  it('keeps the flux to 0.5 % for every combination of tiers, the negative cells counted', () => {
    if (!report) return;
    expect(report.combos.length).toBe(8);
    for (const c of report.combos) { expect(Math.abs(c.flux.error)).toBeLessThanOrEqual(0.005); expect(Math.abs(c.light.error)).toBeLessThanOrEqual(0.005); expect(c.negative.cells).toBeGreaterThanOrEqual(0); expect(c.negative.deficitShare).toBeLessThan(0.005); }
    expect(report.combos[0].on).toEqual([]); expect(report.combos[0].flux.drawn).toBe(0);
    expect(report.faint.level7SameTotal).toBeLessThan(1e-9);
  });
  it('the page kept the flux too, for every combination (the runner)', () => {
    if (!exists('tmp/cos-v2-11/run/results.json')) return;
    const r = JSON.parse(read('tmp/cos-v2-11/run/results.json'));
    expect(r.conservation.length).toBe(8);
    for (const c of r.conservation) expect(Math.abs(c.flux.error)).toBeLessThanOrEqual(0.005);
  });
});

describe('COS-V2-11 the legend for the public and with ?debug=1', () => {
  const technical = /\?|dustpath|dust=0|grid|HEALPix|flux kept|tiers on \(/;
  it('says no query parameter and no machinery to the public, and says the background is an approximation away from the Sun', () => {
    for (const mode of ['camera', 'sun', 'sunWebgl2', 'off']) {
      const t = legendTexts({ dustMode: mode, background: { level: 8 } });
      for (const s of [...t.rows.map((r) => r.text), ...t.notes]) expect(s).not.toMatch(technical);
    }
    expect(PUBLIC.background).toMatch(/approximation/); expect(PUBLIC.background).toMatch(/infinitely far/);
    expect(legendTexts({ dustMode: 'camera', background: null }).notes.join(' ')).not.toMatch(/Milky Way/);
  });
  it('keeps the technical lines with ?debug=1', () => {
    const meta = { level: 8, brightG: 7.06, tiersPc: [100, 200, 300], bright: { count: 22000 } };
    const stats = { on: [true, false, false], flux: { error: 1e-6 }, negative: { cells: 3 } };
    const t = legendTexts({ dustMode: 'camera', debug: true, background: meta, stats }).notes.join('\n');
    expect(t).toMatch(/\?dustpath=sun/); expect(t).toMatch(/\?dust=0/); expect(t).toMatch(/grid/); expect(t).toMatch(/HEALPix level 8/); expect(t).toMatch(/tiers on \(100\)/);
  });
  it('the page writes its legend from legendTexts (no technical text left in main.js)', () => {
    const main = read('src/cosmos-v2/app/main.js');
    expect(main).toMatch(/legendTexts\(\{ dustMode, debug/); expect(main).not.toMatch(/LEGEND\.|dustLegend\(/);
  });
});

describe('COS-V2-11 the size of the window', () => {
  it('the renderer, the picking layer and the page follow a resize and a turn of the phone, without a new renderer', () => {
    const lod = read('src/cosmos-v2/engine/lod.js'); const main = read('src/cosmos-v2/app/main.js'); const picking = read('src/cosmos-v2/engine/picking.js');
    expect(lod).toMatch(/resize\(w, h\) \{/); expect(lod).toMatch(/uViewport\.value\.set\(bufferW, bufferH\)/);
    expect(main).toMatch(/addEventListener\('resize'/); expect(main).toMatch(/orientation\?\.addEventListener\?\.\('change'/); expect(main).toMatch(/r\.resize\(w, h\); sizeRingCanvas\(\); picking\.resize\(w, h\)/);
    expect(picking).toMatch(/resize\(w, h\) \{/);
  });
  it('in the browser: the canvas follows each size and the page is not loaded again (the runner)', () => {
    if (!exists('tmp/cos-v2-11/run/results.json')) return;
    const r = JSON.parse(read('tmp/cos-v2-11/run/results.json'));
    for (const [, v] of Object.entries(r.resize)) {
      expect(v.marker).toBe(1); // the DPR is the one of the load (a known limit): the canvas follows the new CSS size at that DPR
      expect(v.size.dpr).toBeGreaterThan(0); expect(v.canvas[0]).toBe(Math.round(v.inner[0] * v.size.dpr)); expect(v.canvas[1]).toBe(Math.round(v.inner[1] * v.size.dpr));
    }
    expect(r.resize['phone-390x844'].tiers).not.toContain(300);
  });
});

describe('COS-V2-11 stays local', () => {
  it('the background engine and the legend are out of the deploy archive; the data are in tmp/', () => {
    for (const p of ['src/cosmos-v2/engine/background.js', 'src/cosmos-v2/app/legend.js']) expect(isExcluded(p)).toBe(true);
    expect(read('src/cosmos-v2/app/config.js')).toMatch(/tmp\/cos-v2-11\/background\//);
  });
});
