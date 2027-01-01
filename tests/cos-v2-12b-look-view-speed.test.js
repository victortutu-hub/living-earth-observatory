// COS-V2-12b: the cinematic look (glow from the bright pixels only, exposure, contrast, saturation; its label, its contrast), the dust
// after moves and loads (the probe too), ?light=legacy gone, the camera that goes back to see the whole sphere, the number of stars from
// the frame time. What the GPU gives is measured by tools/cosmos-v2/run-light.mjs and read here when present.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CINEMATIC, EXPOSURE, NEUTRAL, brightPart, cinematicLabel, contrastOf, lumaOf, srgbDecode, toScreen } from '../src/cosmos-v2/engine/light.js';
import { FLIGHT_MS, SHARE, distanceAt, largestOn, wholeDistance, wholeInView } from '../src/cosmos-v2/app/whole-sphere.js';
import { TIMING, createStarBudget } from '../src/cosmos-v2/engine/star-budget.js';
import { BUDGET, BUDGET_MIN } from '../src/cosmos-v2/app/config.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url))); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const TMP = 'tmp/cos-v2-12b'; const has = (...f) => f.every((x) => fs.existsSync(path.join(ROOT, TMP, x))); const json = (f) => JSON.parse(read(`${TMP}/${f}`));
const LENS = { fovDeg: 30, aspect: 16 / 9 };

describe('COS-V2-12b: the cinematic look (1)', () => {
  it('the glow comes only from pixels above the threshold, keeps their hue and never passes the cap', () => {
    expect(brightPart([3, 2, 1])).toEqual([0, 0, 0]); expect(brightPart([0, 0, 0])).toEqual([0, 0, 0]);
    const p = brightPart([6, 3, 1.5]); expect(p[1] / p[0]).toBeCloseTo(0.5, 12); expect(p[0]).toBeCloseTo(3 / 1.03, 12);
    expect(Math.max(...brightPart([1e6, 1e5, 10]))).toBeLessThan(CINEMATIC.glowCap); expect(CINEMATIC.glowWeights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
  it('contrast turns around the exposure key, more contrast than the physical image, hue kept before the saturation', () => {
    const only = { ...NEUTRAL, contrast: CINEMATIC.contrast }; const y = (l, look) => lumaOf(...toScreen([l, l, l], 1, look).map(srgbDecode));
    expect(y(EXPOSURE.key, only)).toBeCloseTo(y(EXPOSURE.key, NEUTRAL), 12); expect(y(0.01, only)).toBeLessThan(y(0.01, NEUTRAL)); expect(y(0.3, only)).toBeGreaterThan(y(0.3, NEUTRAL));
    expect(y(0.5, CINEMATIC) / y(0.01, CINEMATIC)).toBeGreaterThan(y(0.5, NEUTRAL) / y(0.01, NEUTRAL));
    const o = toScreen([0.2, 0.1, 0.05], 1, only).map(srgbDecode); expect(o[1] / o[0]).toBeCloseTo(0.5, 9); expect(o[2] / o[0]).toBeCloseTo(0.25, 9);
    expect(toScreen([1e-12, 0, 0], 1, CINEMATIC).every(Number.isFinite)).toBe(true); expect(toScreen([0, 0, 0], 1, CINEMATIC)).toEqual([0, 0, 0]);
  });
  it('the label is made from the values in use, and there is none when nothing is changed', () => {
    expect(cinematicLabel(NEUTRAL)).toBeNull(); expect(cinematicLabel(CINEMATIC)).toBe('CINEMATIC: contrast x1.35, exposure -0.7 EV, glow on the brightest stars, saturation x1.2');
    expect(cinematicLabel({ ...CINEMATIC, glow: 0, exposureEv: 0.5 })).toBe('CINEMATIC: contrast x1.35, exposure +0.5 EV, saturation x1.2');
    expect(read('src/cosmos-v2/app/main.js')).toMatch(/const used = r\.post\.setLook\(on \? CINEMATIC : NEUTRAL\); const text = cinematicLabel\(used\)/);
  });
  it('the contrast of an image is p99 / p10 of its luminance', () => {
    const px = new Float32Array(1000 * 4); for (let i = 0; i < 1000; i += 1) px.fill((i + 1) / 1000, i * 4, i * 4 + 3); const c = contrastOf(px);
    expect(c.p10).toBeCloseTo(srgbDecode(0.101), 6); expect(c.ratio).toBeCloseTo(srgbDecode(0.991) / srgbDecode(0.101), 3);
  });
  it.skipIf(!has('run/captures.json'))('measured: more contrast than the physical image in the 3 views', () => {
    const { shots } = json('run/captures.json'); for (const v of ['sun100', 'centre', 'start']) expect(shots[`${v}-cinematic`].contrast.ratio).toBeGreaterThan(1.5 * shots[`${v}-physical`].contrast.ratio);
  });
});

describe('COS-V2-12b: the dust after moves and loads (2)', () => {
  it('the ranges already uploaded are forgotten for every light, the probe too', () => { expect(read('src/cosmos-v2/engine/lod.js')).toMatch(/\n {6}for \(const attr of \[dustGpu\.gPos, dustGpu\.gDust\]\) attr\.clearUpdateRanges\(\);/); });
  it.skipIf(!has('revisit-after.json'))('measured in the probe: after 2, 4 and 6 moves with loads every star has the dust computed from nothing', () => {
    const { runs } = json('revisit-after.json'); expect(runs.map((x) => x.moves)).toEqual([2, 4, 6]);
    for (const { revisit: v } of runs) { expect(v.loaded).toBeGreaterThan(3e6); expect(v.staleSun).toBe(0); expect(v.staleDrawn).toBe(0); expect(v.worstAg).toBe(0); expect(v.cpuStars).toBeGreaterThan(1000); expect(v.cpuWorst).toBeLessThan(0.02); }
  });
  it.skipIf(!has('probe-after/results.json') || !fs.existsSync(path.join(ROOT, 'tmp/cos-v2-09c/results.json')))('the numbers of COS-V2-09c, each from one load, were not touched by the defect', () => {
    const walk = (o, p = '', out = {}) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], `${p}/${k}`, out); else if (/digest|transm|conserv|sunExact|light/i.test(p)) out[p] = o; return out; };
    const a = walk(JSON.parse(read('tmp/cos-v2-09c/results.json'))); const b = walk(json('probe-after/results.json')); expect(Object.keys(a).length).toBeGreaterThan(400); for (const k of Object.keys(a)) expect(b[k]).toEqual(a[k]);
  });
});

describe('COS-V2-12b: ?light=legacy is gone (3)', () => {
  it('no code, style or word of it is left; the probe keeps its own light under its own name', () => {
    for (const f of ['living-cosmos-v2.html', ...['app', 'engine'].flatMap((d) => fs.readdirSync(path.join(ROOT, 'src/cosmos-v2', d)).map((x) => `src/cosmos-v2/${d}/${x}`))]) expect(read(f)).not.toMatch(/legacy|cv2Fog|dustContrast|screenLightOfG/);
    for (const f of ['lod.js', 'session.js']) expect(read(`src/cosmos-v2/engine/${f}`)).toMatch(/light = 'compressed'/);
  });
});

describe('COS-V2-12b: the whole sphere in the view (4)', () => {
  it('the sphere fills SHARE of the smaller side, on a wide and on a tall screen', () => {
    for (const lens of [LENS, { fovDeg: 30, aspect: 390 / 844 }]) for (const pc of [100, 200, 300]) {
      const d = wholeDistance(pc, lens); const onScreen = Math.tan(Math.asin(pc / d)) / (Math.tan(Math.PI / 12) * Math.min(1, lens.aspect)); expect(onScreen).toBeCloseTo(SHARE, 9); expect(wholeInView(d, pc, lens)).toBe(true); expect(wholeInView(d * 0.8, pc, lens)).toBe(false);
    }
    expect(largestOn([true, false, true], [100, 200, 300])).toBe(300); expect(largestOn([false, false, false], [100, 200, 300])).toBeNull();
  });
  it('the way there is smooth: it starts and ends slowly, never turns back, arrives exactly', () => {
    let last = 450; const step = []; for (let k = 1; k <= 100; k += 1) { const d = distanceAt(450, 1351, k / 100); expect(d).toBeGreaterThanOrEqual(last); step.push(Math.log(d / last)); last = d; }
    expect(last).toBe(1351); expect(step[0]).toBeLessThan(step[50] / 50); expect(step[99]).toBeLessThan(step[50] / 50); expect(distanceAt(450, 1351, -1)).toBe(450); expect(FLIGHT_MS).toBeLessThan(3000);
  });
  it('the page has the button (COS-V2-21: in the menu "Explore") and follows prefers-reduced-motion', () => { expect(read('living-cosmos-v2.html')).toMatch(/id="cv2Whole"(?:(?!hidden)[^>])*>(?:<[^>]*>)*See it from outside</); expect(read('src/cosmos-v2/app/main.js')).toMatch(/prefers-reduced-motion: reduce/); });
  it.skipIf(!has('run/whole.json'))('in the browser: it goes back on its own, not after the visitor moved it, then only by the button; at once with reduced motion', () => {
    const w = json('run/whole.json'); for (const [k, pc] of [['100', 100], ['100-200', 200], ['100-200-300', 300]]) { expect(w.steps[k].dist).toBeCloseTo(wholeDistance(pc, LENS), 6); expect(w.steps[k].drawn.missing).toBe(0); }
    expect(w.steps['100-200-midway']).toBeGreaterThan(w.steps['100'].dist); expect(w.steps['100-200-midway']).toBeLessThan(w.steps['100-200'].dist);
    expect(w.moved.after.dist).toBe(w.moved.before.dist); expect(w.moved.before.wholeOffered).toBe(false); expect(w.moved.after.wholeOffered).toBe(true); expect(w.moved.clicked.dist).toBeCloseTo(wholeDistance(200, LENS), 6); expect(w.moved.clicked.wholeOffered).toBe(false);
    expect(w.reduced).toBeCloseTo(wholeDistance(200, LENS), 6);
  });
});

describe('COS-V2-12b: the number of stars from the frame time (5)', () => {
  const run = (b, msOf, n = 3000) => { const seen = [b.state.budget]; for (let k = 0; k < n && !b.settled; k += 1) { const x = b.sample(msOf(seen[seen.length - 1])); if (x !== null) seen.push(x); } return seen; };
  it('goes down in steps of 10 % until the frame is short enough, then stays', () => {
    const b = createStarBudget({ max: 1.5e6, min: 3e5 }); const seen = run(b, (n) => 8 + n / 150000); expect(b.settled).toBe(true);
    for (let i = 1; i < seen.length; i += 1) expect(seen[i] / seen[i - 1]).toBeCloseTo(0.9, 5); expect(8 + seen[seen.length - 1] / 150000).toBeLessThanOrEqual(TIMING.high); expect(b.sample(100)).toBeNull();
  });
  it('never under the least number nor over the most, and never up and down in one view', () => {
    const slow = createStarBudget({ max: 1.5e6, min: 3e5 }); expect(run(slow, () => 40).pop()).toBe(3e5); expect(slow.settled).toBe(true); slow.reset(); expect(slow.state.budget).toBe(3e5);
    const up = run(slow, () => 5); expect(up[up.length - 1]).toBe(1.5e6); expect(up.every((v, i) => !i || v > up[i - 1])).toBe(true);
    const cliff = createStarBudget({ max: 1.5e6, min: 3e5 }); const s = run(cliff, (n) => (n > 1e6 ? 20 : 5)); expect(cliff.settled).toBe(true); expect(s.filter((v, i) => i && v > s[i - 1])).toHaveLength(0);
  });
  it('does not go down where fewer stars would change nothing (the cubes cut by the edge of a tier are drawn whole)', () => { const b = createStarBudget({ max: 1.5e6, min: 3e5 }); for (let k = 0; k < 60; k += 1) expect(b.sample(30, false)).toBeNull(); expect(b.settled).toBe(true); expect(b.state.budget).toBe(1.5e6); });
  it('a lone slow frame changes nothing', () => { const b = createStarBudget({ max: 1.5e6, min: 3e5 }); let k = 0; expect(run(b, () => { k += 1; return k === 3 ? 90 : 12; })).toEqual([1.5e6]); });
  it.skipIf(!has('run/floor.json'))('measured: down to the least number the light stays within 0.2 % and no star within 25 pc is summed', () => {
    const v = json('run/floor.json').views.filter((x) => x.budget >= BUDGET_MIN && x.budget <= BUDGET); expect(v.length).toBeGreaterThanOrEqual(12); for (const x of v) { expect(Math.abs(x.error)).toBeLessThan(0.002); expect(x.near).toBe(0); expect(x.protectedSummed).toBe(0); }
  });
  it.skipIf(!has('run/steps.json'))('measured: no step can be seen (no pixel changes by more than 8 of 255)', () => { for (const s of json('run/steps.json').steps) { expect(s.above8).toBe(0); expect(s.mean).toBeLessThan(0.2); } });
  it.skipIf(!has('run/times.json'))('measured: p95 under 16.7 ms with the camera still, every combination of tiers, WebGPU', () => {
    const rows = json('run/times.json').rows.filter((x) => x.stars === 'adaptive'); expect(rows).toHaveLength(6); for (const x of rows) { expect(x.backend).toBe('webgpu'); expect(x.still.wall.p95).toBeLessThan(16.7); }
  });
  it('the new files stay out of the deploy archive', () => { for (const f of ['src/cosmos-v2/engine/star-budget.js', 'src/cosmos-v2/app/whole-sphere.js']) expect(isExcluded(f)).toBe(true); });
});
