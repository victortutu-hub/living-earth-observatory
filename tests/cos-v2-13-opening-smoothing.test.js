// COS-V2-13: the opening (its camera, the links before it, "Back to the Sun") and the adaptive smoothing of the background (the total light
// kept, the radius from the number of stars, a dense place left as it is). What a browser showed is read from tmp/cos-v2-13/run when it is there.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BULGE_DEG, FOV_DEG, OPENING, OPENING_POSITION, askedView, cameraOf, ease, fovFor, orbitBetween, orbitOfStar, sameOrbit } from '../src/cosmos-v2/app/opening.js';
import { NOISE, SIDES, createSmoother, starsBehind, varianceFor } from '../src/cosmos-v2/engine/smooth.js';
import { BACKGROUND_FORMAT, createBackground, encodeSquares } from '../src/cosmos-v2/engine/background.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const has = (n) => fs.existsSync(at(`tmp/cos-v2-13/run/${n}.json`)); const run = (n) => JSON.parse(fs.readFileSync(at(`tmp/cos-v2-13/run/${n}.json`), 'utf8'));
const q = (s) => new URLSearchParams(s); const sum = (a) => a.reduce((x, y) => x + y, 0);

describe('COS-V2-13 the opening', () => {
  it('the camera is the one chosen: beside the Sun, looking at it and at the galactic centre behind it', () => {
    const c = cameraOf(OPENING); c.position.forEach((v, i) => expect(v).toBeCloseTo(OPENING_POSITION[i], 4)); expect(c.forward[0]).toBeGreaterThan(0.999); expect(Math.abs(c.forward[1])).toBeLessThan(1e-6);
  });
  it('the bulge fits on every shape of screen', () => {
    expect(fovFor(1920 / 1080)).toBe(FOV_DEG); expect(fovFor(844 / 390)).toBe(FOV_DEG); expect(fovFor(390 / 844)).toBeGreaterThan(FOV_DEG);
    for (const a of [16 / 9, 844 / 390, 390 / 844, 360 / 800]) { const v = fovFor(a); const half = (Math.atan(Math.tan((v * Math.PI) / 360) * a) * 180) / Math.PI; expect(half).toBeGreaterThan(BULGE_DEG.l); expect(v / 2).toBeGreaterThan(BULGE_DEG.b); }
  });
  it('a link goes first: a star, then a view; a wrong view opens as usual and is told', () => {
    expect(askedView(q(''))).toMatchObject({ kind: 'opening', bad: null }); expect(sameOrbit(askedView(q('')).orbit, OPENING)).toBe(true); expect(askedView(q('star=Sirius&view=1,2,3'))).toMatchObject({ kind: 'star', star: 'Sirius' });
    const v = askedView(q('view=90,30,60')); expect(v.kind).toBe('view'); const f = cameraOf(v.orbit).forward; expect((Math.atan2(f[1], f[0]) * 180) / Math.PI).toBeCloseTo(90, 9); expect(v.orbit.dist).toBe(60);
    for (const bad of ['1,2', 'a,b,c', '0,89,60', '0,0,1', '']) expect(askedView(q(`view=${bad}`))).toMatchObject({ kind: 'opening', bad });
  });
  it('the way back ends exactly at the opening, by the shorter turn, without a jump', () => {
    const from = { az: OPENING.az + 6, el: 0.7, dist: 900, at: [5, 6, 7] }; expect(orbitBetween(from, OPENING, 1)).toEqual({ ...OPENING }); const near = orbitBetween(from, OPENING, 1 - 1e-9); expect(Math.abs(near.az - from.az)).toBeLessThan(Math.PI); expect(near.dist).toBeCloseTo(OPENING.dist, 4); expect([ease(-1), ease(0), ease(0.5), ease(1), ease(2)]).toEqual([0, 0, 0.5, 1, 1]);
  });
  it('a star of a link is looked at, from the side of the Sun', () => { const p = [10, -4, 3]; const o = orbitOfStar(p); expect(o.at).toEqual(p); const c = cameraOf(o); expect(Math.hypot(...c.position)).toBeLessThan(Math.hypot(...p)); });
  it.skipIf(!has('opening'))('in the browser: the bulge whole and uncovered on the three screens, the Sun labelled, back exactly', () => {
    const r = run('opening'); expect(Object.keys(r.screens)).toHaveLength(6); for (const s of Object.values(r.screens)) { expect(s.cover).toMatchObject({ inside: true, over: [], sun: ['Sun'], outOfPage: [] }); expect(s.opening.link).toBe('opening'); }
    expect(r.trip.exact).toBe(true); expect(r.trip.whole).toMatchObject({ wholeOffered: false, backOffered: true }); expect(r.trip.back).toMatchObject({ wholeOffered: true, backOffered: false });
  });
  it.skipIf(!has('links'))('in the browser: the links', () => { const r = run('links').rows; expect(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.link]))).toMatchObject({ none: 'opening', view: 'view', star: 'star', both: 'star', wrong: 'opening' }); expect(r.wrong.notes).toHaveLength(1); });
  it.skipIf(!has('first'))('in the browser: after the first picture the light of the screen stays within 3 %', () => { for (const x of run('first').runs) { const lit = x.light.map(([, v]) => v).filter((v) => v > 80); expect(lit.length).toBeGreaterThan(5); expect(Math.max(...lit) / Math.min(...lit)).toBeLessThan(1.03); } });
});

describe('COS-V2-13 the smoothing', () => {
  const nside = 32; const n = 12 * nside * nside; let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  it('the radius comes from the number of stars alone: none from 400, more as they are fewer', () => {
    expect(starsBehind(10, 10)).toBe(10); expect(starsBehind(0, 0)).toBe(0); expect(varianceFor(1 / NOISE ** 2)).toBe(0); expect(varianceFor(1e6)).toBe(0); expect(varianceFor(4)).toBeCloseTo(10 * varianceFor(40), 9); expect(1 / Math.sqrt(4 * Math.PI * varianceFor(9) * 9)).toBeCloseTo(NOISE, 9);
  });
  it('the 48 sides of the sky are glued in pairs', () => { SIDES.forEach((o, k) => { const back = SIDES[o.face * 4 + o.side]; expect([back.face * 4 + back.side, back.back]).toEqual([k, o.back]); }); });
  it('the total is kept, whatever the light and the radii; a cell with radius 0 gives nothing away', () => {
    const s = createSmoother(nside); const map = Float64Array.from({ length: n }, () => rnd() ** 6 * 1000); const s2 = Float32Array.from({ length: n }, () => (rnd() < 0.3 ? 0 : rnd() ** 3 * s.most)); const [out] = s.smooth([map], s2); expect(Math.abs(sum(out) / sum(map) - 1)).toBeLessThan(1e-6); expect(Math.min(...out)).toBeGreaterThanOrEqual(0);
    const [same] = s.smooth([map], new Float32Array(n)); expect(Array.from(same)).toEqual(Array.from(map));
  });
  it('the noise of a poor sky falls to about its aim; the spread has the variance asked', () => {
    const s = createSmoother(nside); const N = 16; const map = Float64Array.from({ length: n }, () => { let k = 0; for (let i = 0; i < N * 4; i += 1) if (rnd() < 0.25) k += 1; return k; }); const [out] = s.smooth([map], new Float32Array(n).fill(varianceFor(N))); const rms = (a) => { const m = sum(a) / n; return Math.sqrt(sum(a.map((v) => (v / m - 1) ** 2)) / n); }; expect(rms(map)).toBeGreaterThan(0.2); expect(rms(out)).toBeLessThan(1.3 * NOISE); expect(rms(out)).toBeGreaterThan(0.4 * NOISE);
  });
  it('the background: every combination of tiers keeps the light within 0.1 %, and a dense dark cloud keeps its edge', () => {
    const cells = n; const buf = new ArrayBuffer(cells * (5 * 4 + 4 * 2)); const f = new Float32Array(buf, 0, 5 * cells); const u = new Uint16Array(buf, 5 * 4 * cells); const dense = (c) => c < cells / 2;
    for (let c = 0; c < cells; c += 1) { const stars = dense(c) ? 5000 : 6; const each = dense(c) && c % 16 < 4 ? 1 : 10; f[c] = stars * each; f[cells + c] = 0.8; u[c] = encodeSquares(stars * each * each); f[2 * cells + c] = 0.2 * f[c]; u[cells + c] = encodeSquares(0.2 * stars * each * each); }
    const meta = { format: BACKGROUND_FORMAT, cells, nside, tiersPc: [100, 200, 300], bright: { count: 0 }, zeroPoints: { g: 5.2 } }; const make = (smooth) => createBackground(meta, buf, new ArrayBuffer(0), { matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], colourOf: () => [1, 0.8, 0.6], colourOfBV: () => [1, 1, 1], texW: 64, texH: 32, smooth });
    const bg = make(true); for (const on of [[false, false, false], [true, false, false]]) { const r = bg.recompute(on); expect(Math.abs(r.smoothing.fluxChange)).toBeLessThan(1e-3); expect(r.smoothing.cellsSpread).toBe(cells / 2); }
    const flat = make(false); flat.recompute([true, false, false]); expect(flat.recompute([true, false, false]).smoothing).toBeNull(); let kept = 0; let all = 0; for (let c = 0; c < cells / 2; c += 1) { all += 1; if (Math.abs(bg.cellLight[0][c] / flat.cellLight[0][c] - 1) < 1e-3) kept += 1; } expect(kept / all).toBeGreaterThan(0.9);
  });
  it.skipIf(!has('background'))('in the browser, on the real map: the light of the whole sky changes by less than 0.1 %', () => { const v = run('background').views; for (const k of ['centre-after', 'poor-field-after', 'corner-after']) { expect(Math.abs(v[k].smoothing.fluxChange)).toBeLessThan(1e-3); expect(Math.abs(v[k].flux / v[k.replace('after', 'before')].flux - 1)).toBeLessThan(1e-3); } });
  it.skipIf(!has('paneltimes'))('the frames are not slower by more than 5 % with the panel open', () => { const c = run('paneltimes').change; expect(c.still.percent).toBeLessThan(5); expect(c.moving.percent).toBeLessThan(5); });
});
