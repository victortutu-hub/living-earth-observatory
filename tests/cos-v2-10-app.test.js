// COS-V2-10: the v2 app skeleton. Out of the deploy archive (and the import graph stops a shipped page that would reach it), the tiers
// switched on and off (the cubes hidden / whole, the strip), the year the light left on the rings (from the date), and the probe after its
// engine moved to src/cosmos-v2/engine/ (one copy only; the same digest and dust numbers as COS-V2-09c, when the runner has run).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEPLOY_EXCLUDE, DEPLOY_ROOTS, checkImportGraph, isExcluded, splitExcluded } from '../tools/build-deploy.mjs';
import { TIERS_PC, allOn, cubeDistances, cubeState, tierOfDistance, tiersOfCube } from '../src/cosmos-v2/engine/tiers.js';
import { cameraFrame, chooseLevels, levelsOf } from '../src/cosmos-v2/engine/lod-math.js';
import { DEFAULT_ON, DESKTOP_ONLY, chooseReach, forScreen, layerWords, reachOf, stripCaption, tierButtons } from '../src/cosmos-v2/app/tier-strip.js';
import { BASE_RINGS_PC, LY_PER_PC, decimalYear, lightLeftYear, ringLabel, ringsFor, ringsOnScreen, yearWords } from '../src/cosmos-v2/app/rings.js';
import { DATA } from '../src/cosmos-v2/app/config.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('COS-V2-10 the app stays out of the deploy archive', () => {
  it('excludes the app page and everything under src/cosmos-v2/ (engine and app), with reasons', () => {
    for (const p of ['living-cosmos-v2.html', 'src/cosmos-v2/app/main.js', 'src/cosmos-v2/app/config.js', 'src/cosmos-v2/engine/lod.js', 'src/cosmos-v2/engine/session.js']) expect(isExcluded(p)).toBe(true);
    for (const p of ['living-cosmos.html', 'src/cosmos/cosmos-app.js', 'src/cosmos-v2.js', 'living-cosmos-v2.html.bak']) expect(isExcluded(p)).toBe(false);
    for (const m of ['src/cosmos-v2/', 'living-cosmos-v2.html']) expect(DEPLOY_EXCLUDE.find((e) => e.match === m)?.reason.length).toBeGreaterThan(10);
    expect(DEPLOY_ROOTS).not.toContain('living-cosmos-v2.html');
  });

  it('stops the build when a shipped page reaches the app or its engine (import, dynamic import, import map)', () => {
    const files = (extra = {}) => new Map(Object.entries({ 'index.html': '<script type="module" src="./src/main.js"></script>', 'src/main.js': "import './a.js';", 'src/a.js': '', ...extra }).map(([k, v]) => [k, Buffer.from(v)]));
    expect(checkImportGraph(files(), ['index.html']).errors).toEqual([]);
    expect(checkImportGraph(files({ 'src/a.js': "import { TIERS_PC } from './cosmos-v2/engine/tiers.js';" }), ['index.html']).errors[0])
      .toMatch(/src\/cosmos-v2\/engine\/tiers\.js is excluded from the archive \(DEPLOY_EXCLUDE\) but a shipped page depends on it \(index\.html\)/);
    expect(checkImportGraph(files({ 'src/a.js': "const go = () => import('./cosmos-v2/app/main.js');" }), ['index.html']).errors[0]).toMatch(/src\/cosmos-v2\/app\/main\.js is excluded/);
    const mapped = files({ 'index.html': '<script type="importmap">{"imports":{"cosmos2":"./src/cosmos-v2/app/main.js"}}</script><script type="module" src="./src/main.js"></script>' });
    expect(checkImportGraph(mapped, ['index.html']).errors[0]).toMatch(/import map cosmos2 -> \.\/src\/cosmos-v2\/app\/main\.js is excluded/);
  });

  it('the working tree: no deployed page reaches src/cosmos-v2/ or the app page', () => {
    const files = new Map(); const text = /\.(m?js|html|json|css)$/;
    const walk = (rel) => {
      const abs = path.join(ROOT, rel); if (!fs.existsSync(abs)) return;
      if (fs.statSync(abs).isDirectory()) { for (const n of fs.readdirSync(abs)) walk(`${rel}/${n}`); return; }
      if (text.test(rel)) files.set(rel, fs.readFileSync(abs));
    };
    for (const r of DEPLOY_ROOTS) walk(r);
    const { kept, excluded } = splitExcluded([...files].map(([p, data]) => ({ path: p, data })));
    expect(excluded.some((e) => e.path.startsWith('src/cosmos-v2/'))).toBe(true);
    expect(checkImportGraph(new Map(kept.map((e) => [e.path, e.data]))).errors).toEqual([]);
  });

  it('the page is linked from nowhere', () => {
    const pages = fs.readdirSync(ROOT).filter((n) => n.endsWith('.html') && n !== 'living-cosmos-v2.html' && n !== 'cosmos-entry-probe.html'); // COS-V2-22: the probe page is made on this machine and ignored by git
    for (const p of pages) expect(read(p)).not.toMatch(/living-cosmos-v2|cosmos-v2\//);
    expect(read('sw.js')).not.toMatch(/cosmos-v2/);
  });
});

describe('COS-V2-10 the tiers as shells, each on or off', () => {
  it('a distance belongs to one tier; the last is open', () => {
    expect(TIERS_PC).toEqual([100, 200, 300]);
    expect([0, 99.9, 100, 199.9, 200, 299, 450].map((d) => tierOfDistance(d))).toEqual([0, 0, 1, 1, 2, 2, 2]);
  });

  it('a cube is hidden in tiers off, normal in tiers on, whole when an edge between on and off crosses it', () => {
    expect(cubeDistances([0, 0, 0], 25)).toEqual([0, Math.sqrt(3 * 625)]);
    expect(tiersOfCube([37.5, 37.5, 37.5], 37.5)).toEqual([0, 1]); // 0 .. 130 pc
    expect(tiersOfCube([187.5, 37.5, 37.5], 37.5)).toEqual([1, 2]); // 150 .. 249 pc
    expect(tiersOfCube([262.5, 37.5, 37.5], 37.5)).toEqual([2]); // 225 .. 308 pc
    const inner = [37.5, 37.5, 37.5]; const far = [262.5, 262.5, 262.5];
    expect(cubeState(inner, 37.5, [true, false, false])).toBe('whole');
    expect(cubeState(inner, 37.5, [true, true, false])).toBe('normal');
    expect(cubeState(inner, 37.5, [false, false, true])).toBe('hidden');
    expect(cubeState(far, 37.5, [true, false, false])).toBe('hidden');
    expect(cubeState(far, 37.5, [false, false, true])).toBe('normal');
    expect(cubeState([0, 0, 0], 25, [true, false, false])).toBe('normal'); // the near block (25 pc) is all in the first tier
    expect(allOn([true, true, true])).toBe(true); expect(allOn([true, false, true])).toBe(false);
  });

  it('the choice never picks a hidden cube and draws a whole one with every star (no summed light); unmarked cubes as before', () => {
    const leaf = (c, count, extra = {}) => { const levels = levelsOf(count); return { half: 37.5, count, summary: { center: c, levels, brightest: new Float64Array(levels.length) }, ...extra }; };
    const frame = cameraFrame({ position: [-150, 0, 80], forward: [1, 0, -0.5], fovDeg: 60 }, 16 / 9, 1080);
    const plain = [leaf([37.5, 0, 0], 50000), leaf([37.5, 75, 0], 50000), leaf([112.5, 0, 0], 50000)];
    const before = chooseLevels(plain, frame, { budget: 30000 });
    const again = chooseLevels(plain.map((l) => ({ ...l, hidden: false, whole: false })), frame, { budget: 30000 });
    expect(again).toEqual(before); // the probe's choice is untouched by the new marks
    const marked = [{ ...plain[0], whole: true }, { ...plain[1], hidden: true }, plain[2]];
    const c = chooseLevels(marked, frame, { budget: 30000 });
    expect(c.choice[0]).toMatchObject({ visible: true, c: 50000, j: levelsOf(50000).length - 1, f: 0 });
    expect(c.choice[1].visible).toBe(false);
    expect(c.mandatory).toBeGreaterThanOrEqual(50000); expect(c.overBudget).toBe(true);
  });

  it('the strip: 100 pc on at the start; a choice is every star out to there; 300 pc only on a wide screen, and the button says why', () => {
    expect(DEFAULT_ON).toEqual([true, false, false]);
    expect(tierButtons(DEFAULT_ON).map((b) => [b.label, b.on, b.available])).toEqual([['326 light-years', true, true], ['652 light-years', false, true], ['978 light-years', false, true]]);
    // COS-V2-25: from any state, the same choice gives the same depths, and never a gap
    for (const from of [DEFAULT_ON, [true, true, false], [true, true, true], [true, false, true], [false, true, false]]) {
      expect(chooseReach(from, 2).on).toEqual([true, true, true]); expect(chooseReach(from, 1).on).toEqual([true, true, false]); expect(chooseReach(from, 0).on).toEqual([true, false, false]);
    }
    expect([[true, false, false], [true, true, true], [true, false, true], [false, false, false]].map(reachOf)).toEqual([0, 2, -1, -1]);
    expect(tierButtons([true, true, true]).map((b) => b.chosen)).toEqual([false, false, true]); expect(tierButtons([true, false, true]).some((b) => b.chosen)).toBe(false);
    expect(tierButtons(DEFAULT_ON, { wanted: [true, true, true] }).map((b) => [b.chosen, b.pending])).toEqual([[true, false], [false, false], [false, true]]);
    expect(layerWords([false, true, true])).toBe('between 326 and 652 light-years and between 652 and 978 light-years'); expect(layerWords([true, false, false])).toBe('within 326 light-years');
    const narrow = tierButtons([true, true, true], { narrow: true });
    expect(narrow[2]).toMatchObject({ on: false, available: false, note: 'desktop only', reason: DESKTOP_ONLY[2] });
    expect(narrow[2].reason).toMatch(/desktop/);
    const refused = chooseReach([true, false, false], 2, { narrow: true });
    expect(refused.on).toEqual([true, false, false]); expect(refused.refused).toBe(DESKTOP_ONLY[2]);
    expect(forScreen([true, true, true], { narrow: true })).toEqual([true, true, false]);
    expect(forScreen([true, true, true])).toEqual([true, true, true]);
  });

  it('the line under the strip says where the stars stop and which tier is off', () => {
    // COS-V2-11: beyond the tiers on, the glow of the background (no longer "no stars")
    expect(stripCaption([true, false, false])).toBe('Beyond 326 light-years (100 pc) the stars are not drawn one by one: their light is the glow of the background.');
    expect(stripCaption([true, true, false])).toMatch(/^Beyond 652 light-years \(200 pc\) the stars are not drawn one by one/);
    expect(stripCaption([true, false, true])).toMatch(/ Between 326 and 652 light-years too: that depth is off\.$/);
    expect(stripCaption([false, true, false])).toMatch(/ Within 326 light-years too: that depth is off\.$/);
    expect(stripCaption([false, false, false])).toMatch(/No depth is on/);
  });

  it('on the real index (tmp/cos-v2-06, when built): 100 pc alone hides the far cubes and draws those across 100 pc whole', () => {
    const file = path.join(ROOT, 'tmp/cos-v2-06/index.json'); if (!fs.existsSync(file)) return;
    const index = JSON.parse(fs.readFileSync(file, 'utf8')); const leaves = index.blocks.filter((b) => b.kind === 'leaf');
    const count = (on) => { const s = { hidden: 0, normal: 0, whole: 0, wholeStars: 0 }; for (const b of leaves) { const k = cubeState(b.center, b.half, on); s[k] += 1; if (k === 'whole') s.wholeStars += b.count; } return s; };
    const only100 = count([true, false, false]);
    expect(only100.normal).toBe(0); expect(only100.whole).toBe(32); expect(only100.whole + only100.hidden).toBe(leaves.length);
    expect(only100.wholeStars).toBeLessThan(1_000_000); // within the budget of 1.5 M stars drawn
    expect(count([true, true, true])).toMatchObject({ hidden: 0, whole: 0, normal: leaves.length }); // all on: the probe's drawing
    expect(count([true, true, false]).whole).toBe(128); // the cubes across 200 pc
  });
});

describe('COS-V2-10 the rings: the year the light left, from the date', () => {
  it('computes the year from the date, not fixed', () => {
    expect(LY_PER_PC).toBe(3.26156);
    expect(decimalYear(new Date(Date.UTC(2026, 0, 1)))).toBe(2026);
    const d = new Date(Date.UTC(2026, 11, 26));
    expect(BASE_RINGS_PC.map((pc) => lightLeftYear(pc, d))).toEqual([1994, 1945, 1863, 1700]);
    expect([200, 300].map((pc) => lightLeftYear(pc, d))).toEqual([1374, 1048]);
    expect(lightLeftYear(10, new Date(Date.UTC(2026, 0, 1)))).toBe(1993); // the mockup's value: now = 2026.0
    expect(lightLeftYear(10, new Date(Date.UTC(2031, 6, 1)))).toBe(1998); // a later day, a later year
    expect(yearWords(1700)).toBe('1700'); expect(yearWords(0)).toBe('1 BCE'); expect(yearWords(-314)).toBe('315 BCE');
    expect(ringLabel(100, d)).toEqual({ far: '326 light-years', pc: ' (100 pc)', text: 'light that left in 1700' }); expect(ringLabel(100, d, { short: true })).toMatchObject({ far: '326 ly', pc: '' });
  });

  it('the rings follow the tiers on', () => {
    expect(ringsFor([true, false, false])).toEqual([10, 25, 50, 100]);
    expect(ringsFor([true, true, false])).toEqual([10, 25, 50, 100, 200]);
    expect(ringsFor([true, true, true])).toEqual([10, 25, 50, 100, 200, 300]);
    expect(ringsFor([false, false, true])).toEqual([10, 25, 50, 100, 300]);
    expect(ringsFor([false, false, false])).toEqual([]);
  });

  it('projects a ring in the galactic plane and places its label on it, up and to the right', () => {
    // an orthographic look straight down (x right, y up on the screen, 1 pc = 1 unit of clip space / 200)
    const s = 1 / 200; const vp = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
    const [ring] = ringsOnScreen(vp, 1000, 1000, [100], 8);
    expect(ring.points[0]).toEqual({ x: 750, y: 500 });
    expect(ring.points[2].x).toBeCloseTo(500); expect(ring.points[2].y).toBeCloseTo(250);
    expect(ring.label.x).toBeGreaterThan(500); expect(ring.label.y).toBeLessThan(500);
  });
});

describe('COS-V2-10 the engine once, the probe on it', () => {
  it('the probe keeps only its own files; the engine modules live in src/cosmos-v2/engine/ and are not defined twice', () => {
    expect(fs.readdirSync(path.join(ROOT, 'src/lab/cosmos-probe')).sort()).toEqual(['probe-app.js', 'probe-lod-app.js']);
    for (const n of ['dust-gpu', 'dust-grid', 'dust', 'levels', 'lod-math', 'lod', 'math', 'select', 'streaks', 'tiles', 'session', 'picking', 'tiers']) expect(fs.existsSync(path.join(ROOT, `src/cosmos-v2/engine/${n}.js`))).toBe(true);
    const probe = read('src/lab/cosmos-probe/probe-lod-app.js') + read('src/lab/cosmos-probe/probe-app.js');
    for (const fn of ['openLevels', 'dustPlan', 'dustLegend', 'frameTimes', 'orbitView', 'coloursOf', 'drawnParts', 'createLodRenderer', 'chooseLevels', 'createPicking', 'streakMaterial'])
      expect(probe).not.toMatch(new RegExp(`function ${fn}\\b|const ${fn} =`));
    expect(probe).toMatch(/from '\.\.\/\.\.\/cosmos-v2\/engine\/session\.js'/);
    const app = read('src/cosmos-v2/app/main.js');
    expect(app).toMatch(/from '\.\.\/engine\/session\.js'/); expect(app).not.toMatch(/function (openLevels|createLodRenderer|chooseLevels)\b/);
  });

  it('one configuration file holds the places of the data (tmp/ today)', () => {
    expect(DATA.levels.pathname).toMatch(/\/tmp\/cos-v2-06\/$/); expect(DATA.dustGrid.pathname).toMatch(/\/tmp\/cos-v2-09\/grid\/$/);
    for (const f of fs.readdirSync(path.join(ROOT, 'src/cosmos-v2/app')).filter((n) => n !== 'config.js')) expect(read(`src/cosmos-v2/app/${f}`)).not.toMatch(/tmp\/cos-v2-0[69]/);
  });

  it('the probe after the move gives the digests and dust numbers of COS-V2-09c (when run-probe.mjs --volume-c --out tmp/cos-v2-10/probe-after-move has run)', () => {
    const after = path.join(ROOT, 'tmp/cos-v2-10/probe-after-move/results.json'); const before = path.join(ROOT, 'tmp/cos-v2-09c/results.json');
    if (!fs.existsSync(after) || !fs.existsSync(before)) return;
    const runs = (f) => { const m = new Map(); for (const x of JSON.parse(fs.readFileSync(f, 'utf8')).browsers.edge.runs) { const k = x.label.replace(/^rep \d+ /, ''); if (x.measure && !m.has(k)) m.set(k, x.measure); } return m; };
    const a = runs(before); const b = runs(after);
    expect(b.get('camera near').digest.digest).toBe('2d7fa994');
    for (const [k, m] of b) {
      const o = a.get(k); if (!o) continue;
      expect(m.digest).toEqual(o.digest);
      if (o.sunExact) expect(m.sunExact).toEqual(o.sunExact);
      if (o.conservation) { expect(m.conservation.gpuTransmission).toBe(o.conservation.gpuTransmission); expect(m.conservation.cpuTransmission).toBe(o.conservation.cpuTransmission); }
      if (o.densityOutside) expect(m.densityOutside).toEqual(o.densityOutside);
    }
  });
});
