// COS-V2-12: the physical light of Living Cosmos v2. Flux added linearly (stars, summed light, background), the dust at its full strength,
// the profile that holds the flux, one conversion for the screen, the cinematic look and its label, ?light=legacy as it was, the
// labels apart. The checks on the GPU's image are measured by tools/cosmos-v2/run-light.mjs; its answers are read here when present.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CINEMATIC, EXPOSURE, FLUX_PER_LEVEL, LUMA, NEUTRAL, PSF, STORE_MAX, adapt, cinematicLabel, decodeFluxLight, diffuseFluxAt, exposureFor, fluxOfG, fluxScale, lumaOf, psfAt, psfRadius, storeScale, summariseFlux, toScreen, transmission } from '../src/cosmos-v2/engine/light.js';
import { dimming, levelsOf } from '../src/cosmos-v2/engine/lod-math.js';
import { BACKGROUND_FORMAT, cellSolidAngle, createBackground, texelCells, texelSolidAngles } from '../src/cosmos-v2/engine/background.js';
import { inBand, placeLabels } from '../src/cosmos-v2/app/rings.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url))); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RUN = path.join(ROOT, 'tmp', 'cos-v2-12', 'run'); const run = (n) => JSON.parse(fs.readFileSync(path.join(RUN, `${n}.json`), 'utf8')); const has = (...n) => n.every((x) => fs.existsSync(path.join(RUN, `${x}.json`)));
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
function randomStars(n, seed = 7) {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const stars = { position: new Float32Array(n * 3), colour: new Uint8Array(n * 4), absG: new Float32Array(n) };
  for (let i = 0; i < n; i += 1) { for (let k = 0; k < 3; k += 1) stars.position[i * 3 + k] = 100 + 10 * (2 * rnd() - 1); stars.absG[i] = 4 + (10 * i) / n; stars.colour.set([255, 150 + 100 * rnd(), 80 + 170 * rnd(), 0], i * 4); }
  return stars;
}

describe('COS-V2-12: linear light (1)', () => {
  it('a star gives light in proportion to its flux', () => {
    expect(fluxOfG(5.2)).toBe(1); expect(fluxOfG(5) / fluxOfG(10)).toBeCloseTo(100, 9);
    expect(fluxScale(3) / 50 ** 2).toBeCloseTo(fluxOfG(3 + 5 * Math.log10(5)), 12);
    // the old light kept a star of G 18 about 60 times too bright against one of G 5.2
    expect((10 ** (-0.26 * 12.8)) / fluxOfG(18)).toBeGreaterThan(50);
  });
  it('the profile holds the flux at any place between the pixels, for faint and bright stars', () => {
    for (const flux of [1e-6, 1e-3, 1, 100]) {
      const R = psfRadius(flux, 100); let lo = Infinity; let hi = 0;
      for (let k = 0; k < 9; k += 1) { const ox = (k % 3) / 3; const oy = Math.floor(k / 3) / 3; let s = 0; const n = Math.ceil(R) + 1; for (let y = -n; y <= n; y += 1) for (let x = -n; x <= n; x += 1) s += psfAt(Math.hypot(x - ox, y - oy), R); lo = Math.min(lo, s); hi = Math.max(hi, s); }
      expect(lo).toBeGreaterThan(0.99); expect(hi).toBeLessThan(1.01);
    }
    expect(psfRadius(1e-12)).toBe(PSF.minRadius); expect(psfRadius(1000, 100)).toBeGreaterThan(psfRadius(1, 100));
  });
  it('the summed light of a cube is the sum of the fluxes, at every level and through the fade', () => {
    const n = 1000; const stars = randomStars(n); const levels = levelsOf(n); const center = [100, 100, 100]; const sums = summariseFlux(stars, 0, levels, center);
    const cam = [-20, 5, 0]; const exact = (from) => { let s = 0; for (let k = from; k < n; k += 1) s += fluxScale(stars.absG[k]) / ((stars.position[k * 3] - cam[0]) ** 2 + (stars.position[k * 3 + 1] - cam[1]) ** 2 + (stars.position[k * 3 + 2] - cam[2]) ** 2); return s; };
    const light = (j, w = 1, dpr = 1) => { const o = diffuseFluxAt({ sums, center }, j, cam, dpr, undefined, w); let s = 0; for (let k = 0; k < 8; k += 1) s += lumaOf(o[k * 7], o[k * 7 + 1], o[k * 7 + 2]); return s; };
    for (const j of [0, 1, 3, 5]) expect(light(j) / exact(levels[j])).toBeCloseTo(1, 4);
    expect((light(2, 0.3) + light(3, 0.7)) / (0.3 * exact(levels[2]) + 0.7 * exact(levels[3]))).toBeCloseTo(1, 4); expect(light(0, 1, 2)).toBeCloseTo(4 * light(0), 9); expect(light(levels.length - 1)).toBe(0);
  });
  it('the file of the sums decodes to them; a protected level is never read as light', () => {
    const buf = new Float32Array(4 * FLUX_PER_LEVEL).map((_, i) => i).buffer; const at = { offset: 0, from: 1, stored: 2 };
    const a = decodeFluxLight(buf, at, 4, 'observed'); expect(a[0]).toBeNaN(); expect(a[FLUX_PER_LEVEL]).toBe(0); expect(a[3 * FLUX_PER_LEVEL]).toBe(0);
    expect(decodeFluxLight(buf, at, 4, 'dustRemoved')[FLUX_PER_LEVEL]).toBe(2 * FLUX_PER_LEVEL);
  });
  it('the background holds the flux of its cells, in the units of the stars', () => {
    const nside = 2; const cells = 48; const faint = new Float32Array(9 * cells); for (let c = 0; c < cells; c += 1) { faint[c] = 10; faint[cells + c] = 1000 + c; faint[2 * cells + c] = 0.8; }
    const meta = { format: BACKGROUND_FORMAT, cells, nside, tiersPc: [100, 200, 300], bright: { count: 0 }, zeroPoints: { g: 25.7 } };
    const make = (light) => createBackground(meta, faint.buffer, new ArrayBuffer(0), { matrix: I3, colourOf: () => [1, 0.5, 0.25], colourOfBV: () => [1, 1, 1], texW: 256, texH: 128, ...(light ? { light } : {}) });
    const bg = make('physical'); bg.recompute([false, false, false]); const half = (h) => { const e = (h >> 10) & 31; const m = h & 1023; return e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -24 * m; };
    const sr = texelSolidAngles(256, 128, texelCells(256, 128, nside, I3), cells); expect(sr.reduce((a, b) => a + b, 0)).toBeCloseTo(4 * Math.PI, 9);
    const at = texelCells(256, 128, nside, I3)[5000]; const px = [0, 1, 2].map((k) => half(bg.texture.data[5000 * 4 + k]));
    expect(lumaOf(...px) / ((1000 + at) * 10 ** (-0.4 * (25.7 - 5.2)))).toBeCloseTo(1, 2);
    let sum = 0; for (let c = 0; c < cells; c += 1) sum += ((1000 + c) * sr[c]) / cellSolidAngle(nside); expect(sum / (48 * 1000 + (47 * 48) / 2)).toBeCloseTo(1, 3);
    // without the option: the texture of COS-V2-11
    const old = make(); old.recompute([false, false, false]); expect(half(old.texture.data[5000 * 4])).toBeCloseTo(10, 2);
  });
  it('the scale of the stored half floats is a power of 2, keeps a star of G 19 above their last step and Sirius below their end', () => {
    const s = storeScale(Math.log(5e-4)); expect(Math.log2(s) % 1).toBe(0); expect(psfAt(0, 2) * fluxOfG(19) * s).toBeGreaterThan(100 * 2 ** -24); expect(psfAt(0, 200) * fluxOfG(-1.4) * s).toBeLessThan(STORE_MAX);
  });
  it('the stars, the summed light and the sky are added in the HDR image, converted once', () => {
    const lod = read('src/cosmos-v2/engine/lod.js'); const update = lod.slice(lod.indexOf('function update('), lod.indexOf('function refresh('));
    expect(update).not.toMatch(/diffuseAt\(/); expect(update).toMatch(/diffuse\(/);
    const star = read('src/cosmos-v2/engine/star-flux.js'); expect(star).not.toMatch(/DISC_LIGHT|HALO|0\.65/); expect(star).toMatch(/blendSrc = THREE\.OneFactor; m\.blendDst = THREE\.OneFactor/);
    expect(read('src/cosmos-v2/engine/hdr.js').match(/1 \/ 2\.4/g)).toHaveLength(1);
  });
});

describe('COS-V2-12: the dust (3)', () => {
  it('its transmission is 10^(-0.4 A_G); the light of COS-V2-11 weakened it', () => {
    expect(transmission(1)).toBeCloseTo(0.3981, 4); expect(transmission(2.5)).toBeCloseTo(0.1, 12); expect(dimming(1)).toBeCloseTo(0.5495, 4); expect(dimming(1)).toBeCloseTo(transmission(0.65), 12);
  });
  it('dims the summed light by the same factor, its colour scaled back', () => {
    const stars = randomStars(100); const levels = levelsOf(100); const sum = { sums: summariseFlux(stars, 0, levels, [100, 100, 100]), center: [100, 100, 100] };
    const l = (absorb) => { const o = diffuseFluxAt(sum, 0, [0, 0, 0], 1, undefined, 1, absorb); let s = 0; for (let k = 0; k < 8; k += 1) s += lumaOf(o[k * 7], o[k * 7 + 1], o[k * 7 + 2]); return s; };
    expect(l(() => ({ tau: transmission(1), f: [1, 0.7, 0.4] })) / l(null)).toBeCloseTo(transmission(1), 10);
  });
  it('the shader adds A_G to the magnitude under -0.4; the renderer picks the full transmission for the physical light', () => {
    expect(read('src/cosmos-v2/engine/star-flux.js')).toMatch(/absG\.add\(ag\)\.sub\(G_ZERO \+ 5\)\.mul\(-0\.4 \* LOG2_10\)/); expect(read('src/cosmos-v2/engine/lod.js')).toMatch(/dim = physical \? transmission : dimming/);
  });
  it('stars already on the GPU are not written again with their Sun line at 0', () => { expect(read('src/cosmos-v2/engine/lod.js')).toMatch(/if \(physical\) for \(const attr of \[dustGpu\.gPos, dustGpu\.gDust\]\) attr\.clearUpdateRanges\(\)/); });
});

describe('COS-V2-12: the conversion for the screen (5)', () => {
  it('the exposure puts the log-average at the key; the slider moves it by powers of 2; it arrives', () => {
    expect(exposureFor(Math.log(0.001)) * 0.001).toBeCloseTo(EXPOSURE.key, 12); expect(exposureFor(0, 1) / exposureFor(0, 0)).toBeCloseTo(2, 12);
    let e = 1; let last = 1; for (let k = 0; k < 600; k += 1) { e = adapt(e, 10, 1 / 60); expect(e).toBeGreaterThanOrEqual(last); expect(e).toBeLessThanOrEqual(10); last = e; } expect(e).toBe(10);
  });
  it('the curve keeps the hue and cuts no channel', () => {
    const decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    for (const k of [0.01, 1, 50]) { const o = toScreen([0.9 * k, 0.5 * k, 0.2 * k], 1).map(decode); expect(Math.max(...o)).toBeLessThan(1); expect(o[1] / o[0]).toBeCloseTo(5 / 9, 6); expect(o[2] / o[0]).toBeCloseTo(2 / 9, 6); }
    expect(LUMA.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
});

describe('COS-V2-12: the cinematic look (6)', () => {
  it('the label is made from the values in use, and there is none when nothing is changed', () => {
    expect(cinematicLabel(NEUTRAL)).toBeNull(); expect(cinematicLabel(CINEMATIC)).toBe('CINEMATIC: brightness compressed (power 0.7), glow added (+35 %), background dust contrast x1.5, saturation x1.35');
    expect(cinematicLabel({ ...CINEMATIC, dustContrast: 1, glow: 0.2 })).toBe('CINEMATIC: brightness compressed (power 0.7), glow added (+20 %), saturation x1.35');
  });
  it('is off at the start, has a button, its label comes from what the renderer uses, and it touches no data', () => {
    const html = read('living-cosmos-v2.html'); const main = read('src/cosmos-v2/app/main.js');
    expect(html).toMatch(/id="cv2Cinematic"[^>]*aria-pressed="false"/); expect(html).toMatch(/id="cv2Look" role="status" hidden/); expect(html).toMatch(/id="cv2Exposure" type="range"/);
    expect(main).toMatch(/const used = r\.setLook\(on \? CINEMATIC : NEUTRAL/); expect(main).toMatch(/cinematicLabel\(used\)/); expect(main).toMatch(/await setCinematic\(q\.get\('light'\) === 'cinematic'\)/);
    for (const f of ['select.js', 'levels.js', 'tiles.js']) expect(read(`src/cosmos-v2/engine/${f}`)).not.toMatch(/light\.js|hdr\.js|CINEMATIC/);
  });
});

describe('COS-V2-12: ?light=legacy and the probe (7)', () => {
  it('legacy is a choice of the app; the renderer, the session and the background are legacy unless asked, and the probe never asks', () => {
    expect(read('src/cosmos-v2/app/main.js')).toMatch(/const physical = q\.get\('light'\) !== 'legacy'/);
    for (const f of ['lod.js', 'session.js']) expect(read(`src/cosmos-v2/engine/${f}`)).toMatch(/light = 'legacy', hdr = 'auto'/);
    expect(read('src/cosmos-v2/engine/background.js')).toMatch(/light: lightMode = 'legacy'/);
    for (const f of fs.readdirSync(path.join(ROOT, 'src/lab/cosmos-probe'))) expect(read(`src/lab/cosmos-probe/${f}`)).not.toMatch(/light: 'physical'|star-flux|hdr\.js/);
  });
  it.skipIf(!fs.existsSync(path.join(ROOT, 'tmp/cos-v2-12/probe-after/results.json')))('the probe gives the fingerprints and the transmissions of COS-V2-09c', () => {
    const walk = (o, p = '', out = {}) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], `${p}/${k}`, out); else if (/digest|transm/i.test(p)) out[p] = o; return out; };
    const a = walk(JSON.parse(read('tmp/cos-v2-09c/results.json'))); const b = walk(JSON.parse(read('tmp/cos-v2-12/probe-after/results.json'))); expect(Object.keys(a).length).toBeGreaterThan(50); for (const k of Object.keys(a)) expect(b[k]).toEqual(a[k]);
  });
  it('the new files stay out of the deploy archive', () => { for (const f of ['src/cosmos-v2/engine/light.js', 'src/cosmos-v2/engine/hdr.js', 'src/cosmos-v2/engine/star-flux.js', 'living-cosmos-v2.html']) expect(isExcluded(f)).toBe(true); });
});

describe('COS-V2-12: measured on the HDR image (8)', () => {
  it.skipIf(!has('stars', 'stars-webgl2'))('(a) the ratio of two stars is the ratio of their fluxes within 1 %, G 2 to 19', () => {
    for (const n of ['stars', 'stars-webgl2']) { const r = run(n).stars.filter((s) => s.g < 19.5).map((s) => s.measured / s.expected); expect(r.length).toBeGreaterThan(15); expect(Math.max(...r) / Math.min(...r) - 1).toBeLessThan(0.01); }
  });
  it.skipIf(!has('tiers', 'tiers-webgl2'))('(b, c) background / stars is the ratio of the data, and the light of the whole sky stays, for every combination of tiers', () => {
    for (const n of ['tiers', 'tiers-webgl2']) { const c = run(n).combos; expect(c).toHaveLength(8); for (const x of c) { expect(x.bad).toBe(0); expect(Math.abs(x.all / c[0].all - 1)).toBeLessThan(0.01); if (x.on.length) expect(Math.abs(x.ratioError)).toBeLessThan(0.01); } }
  });
  it.skipIf(!has('lod', 'lod-webgl2-a', 'lod-webgl2-b', 'lod-webgl2-c'))('(d) level of detail on and off give the same light within 1 %', () => {
    const v = ['lod', 'lod-webgl2-a', 'lod-webgl2-b', 'lod-webgl2-c'].flatMap((n) => run(n).views); expect(v).toHaveLength(8);
    for (const x of v) { expect(x.off.blobs).toBe(0); expect(x.few.blobs).toBeGreaterThan(0); for (const k of ['on', 'few']) expect(Math.abs(x[k].flux / x.off.flux - 1)).toBeLessThan(0.01); }
  });
});

describe('COS-V2-12: the labels of the rings (9)', () => {
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const ring = (pc, rx, ry, w, h) => ({ pc, points: Array.from({ length: 161 }, (_, s) => ({ x: w / 2 + rx * Math.cos((2 * Math.PI * s) / 160), y: h / 2 + ry * Math.sin((2 * Math.PI * s) / 160) })) });
  it('do not cover each other, the controls, the edges or the band, on a desktop and on a turned phone', () => {
    for (const [w, h] of [[1920, 1080], [844, 390], [390, 844]]) {
      const rings = [10, 25, 50, 100, 200].map((pc) => ring(pc, pc * 2, pc * 0.2, w, h)); const button = { x: w - 90, y: 20, w: 70, h: 44 }; const band = (x, y) => Math.abs(y - h / 2) < 30;
      const got = placeLabels({ rings, size: () => ({ w: 178, h: 20 }), obstacles: [button], width: w, height: h, band }).filter(Boolean); expect(got.length).toBeGreaterThanOrEqual(4);
      got.forEach((a, i) => { expect(hit(a.box, button)).toBe(false); expect(a.box.x).toBeGreaterThanOrEqual(0); expect(a.box.x + a.box.w).toBeLessThanOrEqual(w); expect(band(a.box.x, a.box.y) || band(a.box.x, a.box.y + a.box.h)).toBe(false); for (const b of got.slice(i + 1)) expect(hit(a.box, b.box)).toBe(false); });
    }
  });
  it('a label without a free place is left out', () => { expect(placeLabels({ rings: [ring(10, 50, 20, 400, 300)], size: () => ({ w: 100, h: 20 }), width: 400, height: 300, band: () => true })).toEqual([null]); });
  it('the band is found on the screen from the view', () => {
    const v = { forward: [1, 0, 0], fovDeg: 45 }; expect(inBand(960, 540, v, 1920, 1080)).toBe(true); expect(inBand(100, 540, v, 1920, 1080)).toBe(true); expect(inBand(960, 100, v, 1920, 1080)).toBe(false);
    expect(inBand(960, 540, { forward: [0, 0, 1], fovDeg: 45 }, 1920, 1080)).toBe(false);
  });
});
