// COS-V2-20: "Light as time" (a function of time), "Pick a year", and the sky as the eye sees it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PACE, STOP, STOP_RULE, chooseStops, createLightTime, edgeOf, edgeWords, errorWords, radiusAt, radiusOfYear, starsOfYear, stillAt, wayOf, yearError } from '../src/cosmos-v2/app/light-time.js';
import { LY_PER_PC, lightLeftYear } from '../src/cosmos-v2/app/rings.js';
import { EYE_NOTES, NAKED_EYE, eyeWords, skyWords } from '../src/cosmos-v2/app/sky.js';
import { EYE, eyeKeep } from '../src/cosmos-v2/engine/light.js';
import { shareReached } from '../src/cosmos-v2/engine/lod-math.js';
import { DEPLOY_ROOTS, isExcluded } from '../tools/build-deploy.mjs';
import { hasNames, namesData } from './helpers-cos-v2-names.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const NOW = new Date('2026-12-30T00:00:00Z'); const rows = hasNames ? namesData().stars : [];
const run = (f) => { const p = at(`tmp/cos-v2-20/run/${f}.json`); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const stopsAt = [2.6, 11.3, 42.8, 94.8].map((pc) => ({ pc })); const scene = createLightTime({ maxPc: 100, stops: stopsAt }); const plainScene = createLightTime({ maxPc: 100 }); const moments = Array.from({ length: 2001 }, (_, i) => i / 2000);

describe('COS-V2-20 the scene as a function of time', () => {
  it('the pace of the mockup: from its second 3.05 the sphere takes 4.5 s, as u^1.45, and 9.6 s is the end', () => { expect(plainScene.ms).toBeCloseTo(7600, 6); expect(PACE.power).toBe(1.45); for (const u of [0.1, 0.35, 0.8]) expect(plainScene.at((PACE.grow + PACE.growS * u) / 7.6).radius).toBeCloseTo(100 * u ** 1.45, 6); expect(radiusAt(wayOf(37, 200), 200)).toBeCloseTo(37, 9); });
  it('dark first, then the Sun alone, then the sphere', () => { expect(scene.at(0)).toMatchObject({ sun: 0, R: 0, behind: 0, words: 0 }); const s = scene.at((PACE.grow * 1000 * 0.9) / scene.ms); expect(s).toMatchObject({ sun: 1, R: 0, behind: 0 }); });
  it('the end is the opening view: every star, the whole background, no words, no names', () => { for (const s of [scene, plainScene]) { const e = s.at(1); expect([e.sun, e.R, e.behind, e.words]).toEqual([1, Infinity, 1, 0]); expect(e.stops.every((x) => x.alpha === 0)).toBe(true); } });
  it('it only grows, with the slowings too, and never jumps', () => { let before = { radius: 0, behind: 0, sun: 0 }; for (const t of moments) { const s = scene.at(t); for (const k of ['radius', 'behind', 'sun']) expect(s[k]).toBeGreaterThanOrEqual(before[k] - 1e-9); expect(s.radius - before.radius).toBeLessThan(0.4); before = s; } });
  it('a star is lit if and only if its distance is within the sphere', () => { let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; for (let i = 0; i < 400; i += 1) { const pc = 0.5 + 99 * rnd(); const t = rnd(); const lit = pc <= scene.at(t).R; if (Math.abs(t - scene.whenAt(pc)) > 1e-6) expect(lit, `${pc} pc at ${t}`).toBe(t > scene.whenAt(pc)); } });
  it('it slows at each stop, whose name comes only once the star is lit', () => {
    expect(scene.ms - plainScene.ms).toBeGreaterThan(3000); expect(scene.ms - plainScene.ms).toBeLessThanOrEqual(1000 * STOP.extraS * 4); const speed = (t) => (wayOf(scene.at(t + 5e-4).radius, 100) - wayOf(scene.at(t - 5e-4).radius, 100)) / 1e-3; const usual = (scene.ms / 1000) / PACE.growS;
    stopsAt.forEach((stop, i) => { const t = scene.whenAt(stop.pc); expect(speed(t)).toBeLessThan(0.3 * usual); expect(scene.at(t - 1e-4).stops[i].alpha).toBe(0); expect(scene.at(t + (1000 * (STOP.inS + 0.5)) / scene.ms).stops[i].alpha).toBe(1); });
  });
  it('the slider: all of it at the edge, the background only over the last part', () => { expect(stillAt(100, 100)).toMatchObject({ R: Infinity, behind: 1, words: 0 }); expect(stillAt(60, 100)).toMatchObject({ R: 60, behind: 0, words: 1 }); });
  it('the summed light of the cubes comes in by the share reached: from 0 to 1, never falling, without jumps', () => { const d = Array.from({ length: 216 }, (_, i) => 40 + 20 * Math.sqrt(i / 215)); let last = 0; expect(shareReached(d, 40)).toBe(0); expect(shareReached(d, 60)).toBe(1); expect(shareReached(d, Infinity)).toBe(1); for (let R = 39; R <= 61; R += 0.01) { const v = shareReached(d, R); expect(v).toBeGreaterThanOrEqual(last); expect(v - last).toBeLessThan(0.01); last = v; } });
  it('pure: neither a page, a clock nor a request in light-time.js', () => { expect(text('src/cosmos-v2/app/light-time.js').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')).not.toMatch(/document|window|fetch|performance|Date\.now|new Date|three/); });
});

describe('COS-V2-20 the years', () => {
  it('right at both ends: this year at the Sun, the distance in light-years ago at the edge', () => { expect(edgeOf(0, NOW)).toEqual({ year: 2026, ly: 0 }); for (const [pc, y] of [[100, 1700], [200, 1374], [300, 1048]]) { expect(edgeOf(pc, NOW).year).toBe(y); expect(lightLeftYear(pc, NOW)).toBe(y); expect(edgeOf(pc, NOW).ly).toBeCloseTo(pc * 3.26156, 6); } expect(edgeWords(100, NOW)).toEqual({ year: '1700', text: '326 light-years' }); });
  it('the sphere of a year holds exactly the stars whose light left in it or later', () => { for (const y of [2020, 1969, 1800]) { const R = radiusOfYear(y, NOW); for (let pc = 0.5; pc < 100; pc += 0.37) expect(pc <= R, `${pc} pc, ${y}`).toBe(lightLeftYear(pc, NOW) >= y); } expect(radiusOfYear(2100, NOW)).toBe(0); });
  it('the error is half the 68 % interval, in light-years', () => { expect(yearError([9, 10, 12])).toBeCloseTo(1.5 * LY_PER_PC, 9); expect([errorWords(0.001), errorWords(0.04), errorWords(0.24), errorWords(12.4)]).toEqual(['± 0.01 years', '± 0.04 years', '± 0.2 years', '± 12 years']); });
  const row = (title, g, pc, more = {}) => ({ k: 1, i: null, title, names: [title], named: 1, iau: 1, g, d: [pc * 0.99, pc, pc * 1.01], ...more });
  it('the stars with a name of a year, brightest first; none: the nearest in time; a year too old is said', () => { const l = [row('a', 3, 17.5), row('b', 1, 17.6), row('no name', 0, 17.55, { named: 0 }), row('far', 1, 60)]; const y = starsOfYear(l, 1969, { now: NOW, maxPc: 100 }); expect(y.stars.map((x) => x.row.title)).toEqual(['b', 'a']); expect(y.nearest).toBe(null); const n = starsOfYear(l, 1972, { now: NOW, maxPc: 100 }); expect(n.stars).toEqual([]); expect(n.nearest.row.title).toBe('a'); expect(starsOfYear(l, 1500, { now: NOW, maxPc: 100 }).beyond).toBe(true); });
  it.skipIf(!hasNames)('in the data: 1969, 1985, 2000, and a year without one', () => {
    const of = (y) => starsOfYear(rows, y, { now: NOW, maxPc: 100 }); const said = (y) => of(y).stars.map((x) => `${x.row.title} ${errorWords(x.error)}`); expect(said(1969)).toHaveLength(9); expect(said(1969)).toContain('Chi Eridani ± 0.2 years'); expect(said(1985)).toEqual(['Copernicus ± 0.01 years']); expect(said(2000)).toEqual(['Tabit ± 0.02 years', 'Ross 318 ± 0.01 years', 'Mu Herculis C ± 0.01 years']); expect(of(1959).stars).toEqual([]); expect(of(1959).nearest.year).toBe(1960);
    for (const y of [1969, 1985, 2000]) for (const x of of(y).stars) { expect(lightLeftYear(x.row.d[1], NOW)).toBe(y); expect(x.error).toBeCloseTo(((x.row.d[2] - x.row.d[0]) / 2) * LY_PER_PC, 9); }
  });
  it('the rule of the stops: an IAU name, in the picture, the brightest first, apart, at most four', () => {
    const l = [row('too near a', 0.5, 11), row('a', 0, 10), row('no IAU', -1, 30, { iau: undefined }), row('b', 1, 40), row('out', -2, 70), row('c', 2, 95), row('d', 2.5, 25), row('e', 3, 60), row('beyond', -3, 120)]; const place = (r) => (r.title === 'out' ? null : { x: 100 * l.indexOf(r), y: 0 }); const s = chooseStops(l, { maxPc: 100, inFrame: place }); expect(s.map((x) => x.row.title)).toEqual(['a', 'd', 'b', 'c']); const u = s.map((x) => wayOf(x.pc, 100)); u.slice(1).forEach((v, i) => expect(v - u[i]).toBeGreaterThanOrEqual(STOP_RULE.apart)); expect(chooseStops(l, { maxPc: 100, inFrame: () => ({ x: 0, y: 0 }) })).toHaveLength(1);
  });
});

describe('COS-V2-20 as the eye sees it', () => {
  it('to 6.5 all the light, soft from there, nothing from 7 on', () => { expect([EYE.full, EYE.gone]).toEqual([6.5, 7]); expect([eyeKeep(-1), eyeKeep(6.5), eyeKeep(7), eyeKeep(12)]).toEqual([1, 1, 0, 0]); expect(eyeKeep(6.75)).toBeCloseTo(0.5, 12); let b = 1; for (let g = 6.4; g < 7.1; g += 0.01) { expect(eyeKeep(g)).toBeLessThanOrEqual(b); b = eyeKeep(g); } });
  it('the label says what was done, with the factor; "More" the source and that G is not V', () => { const w = eyeWords(true, 11849); expect(w).toMatch(/under a dark sky: stars brighter than magnitude 6\.5 keep the light worked out for them, fainter ones fade out and are gone at 7; the glow of the Milky Way ×0\.2, the exposure −1\.5 EV\. 11,849 stars/); expect(eyeWords(false)).toMatch(/also the ones too faint for the eye/); const n = EYE_NOTES.join(' '); expect(n).toMatch(/Bright Star Catalogue \(Hoffleit & Warren 1991\)/); expect(n).toMatch(/dark sky/); expect(n).toMatch(/G, those of Gaia, not V/); });
  it('the Sun under the limit is marked, and said not to be seen', () => { const sun = (g) => skyWords({ host: { name: 'Canopus', distPc: 94.8, error: 0.05 }, sunG: g, sunIn: 'Leo', placed: 1, stay: 0, depthPc: 100, webgpu: true }).map((x) => x.text).join(' '); expect(NAKED_EYE).toBe(6.5); expect(sun(9.56)).toMatch(/G 9\.6 from here: too faint to be seen with the naked eye\. It is only marked\./); expect(sun(4.1)).not.toMatch(/too faint/); });
  it('"The sky from Earth" has a class of its own, which hides the menu, and no slider', () => { const html = text('living-cosmos-v2.html'); const m = text('src/cosmos-v2/app/sky-mode.js'); expect(m).toContain("'cv2-sky-on'"); expect(m).not.toContain("'cv2-figure-on'"); expect(html).toMatch(/:is\(\.cv2-figure-on, \.cv2-sky-on\)[^{]*#cv2Bar[^{]*\{ display: none/); const e = run('eye-eye'); if (!e) return; expect(e.earth.menu.slice(0, 2)).toEqual([0, 0]); expect(e.earth.slider.slice(0, 2)).toEqual([0, 0]); expect(e.after.menu[0]).toBeGreaterThan(0); expect(e.Vega.slider[0]).toBeGreaterThan(0); expect(e.earth.eye.on).toBe(true); });
});

describe('COS-V2-20 the page', () => {
  it('loaded only when it is opened; in the archive since COS-V2-24', () => { const main = text('src/cosmos-v2/app/main.js'); for (const f of ['light-mode', 'light-time']) { expect(main).not.toMatch(new RegExp(`^import[^\\n]*/${f}\\.js`, 'm')); expect(text('living-cosmos-v2.html')).not.toContain(`app/${f}.js`); expect(isExcluded(`src/cosmos-v2/app/${f}.js`)).toBe(false); } expect(DEPLOY_ROOTS.filter((x) => x.startsWith('tmp'))).toEqual([]); expect(main).toMatch(/import\('\.\/light-mode\.js'\)/); });
  it('the words: the light left the stars then; nothing about stars lighting up or a Sun of long ago', () => { const m = text('src/cosmos-v2/app/light-mode.js'); expect(m).toContain('The light reaching the Sun today left these stars in this year.'); expect(m).toContain('Staged: light in time'); expect(text('living-cosmos-v2.html')).toContain('Light as time'); });
  for (const f of ['light', 'light-webgl2', 'light-300']) it.skipIf(!run(f)?.endPercent && run(f)?.endPercent !== 0)(`measured in the browser (${f}): the light only grows, one exposure, and ends as the opening view`, () => { const r = run(f); expect(Math.abs(r.endPercent)).toBeLessThan(0.1); expect(r.falls).toBe(0); expect(r.exposures).toHaveLength(1); expect(r.rows[0].flux).toBe(0); expect(r.rows.length).toBeGreaterThan(30); });
});
