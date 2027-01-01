// COS-V2-19: the sky seen from another star (the slider, the look, the place of the Sun, the figures, the list, the light when the bright points move) and the stars with planets.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { apparentMagnitude } from '../src/cosmos/cosmos-sky-view.js';
import { absGAt, axesOf } from '../src/cosmos-v2/app/constellations.js';
import { findHosts, hostLine, hostsOf, planetsWords } from '../src/cosmos-v2/app/planets.js';
import { FADE_G, SKY_DATA_FORMAT, TO_B1875, besidePc, besideWords, brightest, constellationAt, cubeBound, directionOf, figuresFrom, hostError, keepNear, lookOf, mostShift, placeOn, poseOf, rankFigures, shapeChange, skyWords, toGalactic, toIcrs, tooNear } from '../src/cosmos-v2/app/sky.js';
import { extinctionFor } from '../tools/cosmos-tiles-build.mjs';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const RAD = Math.PI / 180;
/** ICRS -> galactic (the Hipparcos catalogue, vol. 1, 1.5.11). */
const M = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];
const star = (ra, dec, plx) => toGalactic(M, directionOf(ra * RAD, dec * RAD)).map((v) => (v * 1000) / plx); const PROXIMA = star(217.3923, -62.6761, 768.0665); const RIGIL = star(219.8739, -60.8322, 747.17); const SIRIUS = star(101.28716, -16.71612, 379.21); const VEGA = star(279.23474, 38.78369, 130.23);
const files = ['tmp/cos-v2-19/data/files.json']; const has = files.every((p) => fs.existsSync(at(p))); const data = has ? JSON.parse(zlib.gunzipSync(fs.readFileSync(at(`tmp/cos-v2-19/data/${JSON.parse(text(files[0])).files['sky.json'].file}`)))) : null;

describe('COS-V2-19 the place and the look', () => {
  it('the ends of the slider are exactly the Sun and the star', () => { expect(placeOn(VEGA, 0)).toEqual([0, 0, 0]); expect(placeOn(VEGA, 1)).toEqual(VEGA); expect(placeOn(VEGA, 1)).not.toBe(VEGA); expect(Math.hypot(...placeOn(VEGA, 0.25))).toBeCloseTo(Math.hypot(...VEGA) / 4, 12); });
  it('the look does not change on the slider, only the place', () => { const l = { az: 1.2, el: -0.3, fovDeg: 60 }; const [a, b] = [0, 0.7].map((u) => poseOf(M, l, placeOn(VEGA, u))); expect(a.forward).toEqual(b.forward); expect(a.up).toEqual(b.up); expect(a.position).not.toEqual(b.position); });
  it('north is up and east on the left: not a mirror', () => {
    const l = { ...lookOf(M, toGalactic(M, directionOf(0.5, 0.2))), fovDeg: 60 }; expect(l.az).toBeCloseTo(0.5, 9); expect(l.el).toBeCloseTo(0.2, 9); const p = poseOf(M, l, [0, 0, 0]); const { f, u } = axesOf({ forward: p.forward, up: p.up }); const right = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]]; const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
    expect(dot(right, toGalactic(M, directionOf(0.6, 0.2)))).toBeLessThan(-0.05); expect(dot(u, toGalactic(M, directionOf(0.5, 0.3)))).toBeGreaterThan(0.05);
  });
  it('the magnitude of the Sun, and of Sirius from Proxima', () => { expect(apparentMagnitude(4.665, Math.hypot(...PROXIMA))).toBeCloseTo(0.238, 3); expect(apparentMagnitude(4.665, Math.hypot(...SIRIUS))).toBeCloseTo(1.771, 3); const d = Math.hypot(...SIRIUS.map((v, i) => v - PROXIMA[i])); expect(d).toBeCloseTo(2.8675, 3); });
});

describe('COS-V2-19 in which constellation', () => {
  it('the precession to B1875 is a rotation, and is that of astropy', () => { const P = TO_B1875; for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) expect(P[i][0] * P[j][0] + P[i][1] * P[j][1] + P[i][2] * P[j][2]).toBeCloseTo(i === j ? 1 : 0, 12); const pole = P.map((r) => r[2]); expect(Math.acos(pole[2]) / RAD).toBeCloseTo((2004.3109 * 1.25) / 3600, 2); });
  it.skipIf(!has)('the Sun from alpha Centauri, Proxima, Sirius and Vega (the names of astropy: tools/cosmos-v2/check-sky.py)', () => { const name = (p) => data.names[constellationAt(toIcrs(M, p.map((v) => -v)), data.borders)]; expect([RIGIL, PROXIMA, SIRIUS, VEGA].map(name)).toEqual(['Cassiopeia', 'Cassiopeia', 'Hercules', 'Columba']); });
  it.skipIf(!has)('every direction is in one of the 88', () => { const seen = new Set(); for (let i = 0; i < 20000; i += 1) { const z = 1 - (2 * i + 1) / 20000; const a = i * 2.399963229728653; const s = Math.sqrt(1 - z * z); const c = constellationAt([s * Math.cos(a), s * Math.sin(a), z], data.borders); expect(c).not.toBe(null); seen.add(c); } expect(seen.size).toBe(88); });
});

describe('COS-V2-19 the light near the camera', () => {
  it('a star goes out smoothly as the camera comes to it', () => { expect(keepNear(FADE_G[0])).toBe(1); expect(keepNear(3)).toBe(1); expect(keepNear(FADE_G[1])).toBe(0); expect(keepNear(-20)).toBe(0); expect(keepNear(-6.5)).toBeCloseTo(0.5, 9); });
  it('what is nearer to the host than its distance is known is not drawn, and is named', () => { expect(besidePc(2.637, 0.0042)).toBeCloseTo(0.047, 3); expect(besidePc(1.3, 1e-6)).toBe(1e-3); expect(besidePc(90, 0.05)).toBe(0.1); expect(tooNear(0.0105, { pc: 2.637, error: 0.0042 }, { pc: 2.64, error: 0.001 })).toBe(true); expect(tooNear(0.0596, { pc: 1.302, error: 1.3e-5 }, { pc: 1.3387, error: 8e-4 })).toBe(false); expect(besideWords([], 'Vega')).toBe(''); expect(besideWords(['Sirius B'], 'Sirius')).toMatch(/Sirius B stands beside Sirius: how bright it is from here cannot be said/); });
  it('a bright star put at its distance gives from the Sun the light it gave at infinity', () => { for (const [g, pc] of [[0.12, 264], [6.4, 1834.2], [2.1, 101]]) { const stored = g - 10; expect(apparentMagnitude(absGAt(stored, pc), pc)).toBeCloseTo(g, 10); } });
});

describe('COS-V2-19 the figures from there', () => {
  const dirs = [[0.1, 0], [0.2, 0.1], [0.3, -0.1], [0.15, 0.2]].map(([a, d]) => directionOf(a, d));
  it('a figure only turned has not changed; one with a star out of place has', () => { const c = Math.cos(1); const s = Math.sin(1); const turned = dirs.map(([x, y, z]) => [c * x - s * y, s * x + c * y, z]); expect(shapeChange(dirs, turned)).toBeLessThan(1e-9); const moved = turned.slice(); moved[0] = directionOf(1.3, 0.1); expect(shapeChange(dirs, moved)).toBeGreaterThan(1); expect(shapeChange(dirs.slice(0, 2), dirs.slice(0, 2))).toBe(null); });
  it('stars without a good distance stay where they are and are not counted; the host is not drawn', () => {
    const f = [{ abbr: 'A', name: 'A', stars: dirs.map((d) => ({ dir: d, at: d.map((v) => v * 1e6) })) }, { abbr: 'B', name: 'B', stars: dirs.map((d, i) => ({ dir: d, at: d.map((v) => v * (5 + 20 * i)) })) }, { abbr: 'C', name: 'C', stars: dirs.map((d, i) => ({ dir: d, at: i ? null : d, host: i === 3 })) }]; const r = figuresFrom(f, [0, 2, 0]); expect(r[0].change).toBeLessThan(1e-3); expect(r[1].change).toBeGreaterThan(1); expect(r[2].change).toBe(null); expect(r[2].dirs[1]).toBe(dirs[1]); expect(r[2].dirs[3]).toBe(null);
    const k = rankFigures(r, 1); expect([k.steady[0].abbr, k.broken[0].abbr, k.ranked, k.not]).toEqual(['A', 'B', 2, 1]); const quick = figuresFrom(f, [0, 2, 0], { compare: false }); expect(quick.map((x) => x.dirs)).toEqual(r.map((x) => x.dirs)); expect(quick.every((x) => x.change === null)).toBe(true); expect(figuresFrom(f, [0, 0, 0])[1].change).toBeLessThan(1e-9);
  });
  it('the stars of the figures are loaded before they are placed', () => { const m = text('src/cosmos-v2/app/sky-mode.js'); expect(m.indexOf('await lv.loadStars(')).toBeGreaterThan(0); expect(m.indexOf('await lv.loadStars(')).toBeLessThan(m.indexOf('figs = all')); });
});

describe('COS-V2-19 the list and the words', () => {
  it('the ten brightest, brightest first, without those not known', () => { const rows = Array.from({ length: 30 }, (_, i) => ({ g: ((i * 7) % 30) - 5 })); rows.push({ g: null }, { g: NaN }); const l = brightest(rows); expect(l.map((x) => x.g)).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]); });
  it('a cube that is left out cannot hold a brighter star', () => { let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const center = [30, -20, 5]; for (let i = 0; i < 2000; i += 1) { const p = center.map((c) => c + 10 * (2 * rnd() - 1)); const from = [60 * rnd(), 60 * rnd(), 60 * rnd()]; const m = 2 + 5 * rnd(); expect(apparentMagnitude(m, Math.hypot(...p.map((v, k) => v - from[k])))).toBeGreaterThanOrEqual(cubeBound(from, center, 10, 2) - 1e-9); } expect(cubeBound([31, -20, 5], center, 10, 2)).toBe(-Infinity); });
  it('the words: from space, no planets drawn; the Sun; an uncertain host with its number; the Milky Way; the dust', () => {
    const all = (o) => skyWords({ placed: 8473, stay: 18, depthPc: 100, webgpu: true, ...o }).map((x) => x.text).join('\n'); const host = { name: 'Vega', distPc: 7.68, error: 0.003 }; const t = all({ host, sunG: 4.09, sunIn: 'Columba' });
    expect(t).toMatch(/seen from space, beside Vega\. No planets, landscapes or atmosphere are shown: we have no data for them/); expect(t).toMatch(/The Sun is a star of magnitude G 4\.1 from here, in our constellation Columba/); expect(t).toMatch(/8,473 bright stars .* 18 stay where the Earth sees them/); expect(t).toMatch(/500 pc away would be shifted by at most 0\.88°/); expect(t).not.toMatch(/uncertain/);
    expect(all({ host: { ...host, error: 0.12 }, sunG: 4 })).toMatch(/known only to ±12 %: the sky from there is uncertain/); expect(all({ host, sunG: 8.7, sunIn: 'Leo' })).not.toMatch(/Leo/); expect(all({ host, webgpu: false })).toMatch(/Without WebGPU the dust is that of the lines from the Sun/); expect(all({ host: null })).not.toMatch(/Milky Way|The Sun is/); expect(all({ host, u: 0.5, sunG: 2 })).toMatch(/seen from space, from a place 12\.5 light-years \(3\.84 pc\) from the Sun, on the way to Vega/);
    expect(mostShift(7.68)).toBeCloseTo(0.88, 2); expect(mostShift(600)).toBe(null); expect(hostError([0.95, 1.07])).toBeCloseTo(0.06, 12);
  });
});

describe('COS-V2-19 the stars with planets', () => {
  const hosts = hostsOf([[1, 'TRAPPIST-1', 12.47, 7, 0], [2, "Barnard's Star", 1.83, 4, 0], [3, 'HD 219134', 6.54, 6, 1], [4, 'eps Eri', 3.22, 1, 0], [5, 'HD 10180', 38.9, 6, 0]]);
  it('ordered by distance and by the number of planets', () => { expect(findHosts(hosts).map((h) => h.k)).toEqual([2, 4, 3, 1, 5]); expect(findHosts(hosts, '', 'planets').map((h) => h.k)).toEqual([1, 3, 5, 2, 4]); expect(hosts.map((h) => h.k)).toEqual([1, 2, 3, 4, 5]); });
  it('the search: the start of a word, written together too', () => { expect(findHosts(hosts, 'trap').map((h) => h.k)).toEqual([1]); expect(findHosts(hosts, 'hd').map((h) => h.k)).toEqual([3, 5]); expect(findHosts(hosts, 'HD219').map((h) => h.k)).toEqual([3]); expect(findHosts(hosts, 'eri').map((h) => h.k)).toEqual([4]); expect(findHosts(hosts, 'zzz')).toEqual([]); });
  it('says how many, the source and the date, and nothing more', () => { const w = planetsWords({ hosts, source: 'NASA Exoplanet Archive', date: '2026-12-20' }); expect(w).toEqual({ count: '5 stars within 326 light-years (100 pc) with 24 planets.', source: 'Confirmed planets, as listed by the NASA Exoplanet Archive on 20 December 2026.', note: 'The archive marks 1 of them as controversial.' }); expect(hostLine(hosts[3])).toBe('10.5 light-years · 1 planet'); for (const f of ['planets.js', 'planets-mode.js', 'sky.js', 'sky-mode.js']) expect(text(`src/cosmos-v2/app/${f}`)).not.toMatch(/habitable|earth-like|Earth-like|alien/i); });
});

describe('COS-V2-19 the data and the page', () => {
  it('the dust of the stars that stay is taken by their number when others have gone; an unknown star is an error', () => {
    const ext = { n: 5, ids: BigInt64Array.from([10n, 0n, 12n, 0n, 14n]), col: { ag: Float32Array.from([1, 2, 3, 4, 5]) }, flags: Uint8Array.from([1, 2, 3, 4, 5]), flags2: new Uint8Array(5) }; expect(extinctionFor(ext, ext.ids)).toBe(ext); const keys = { was: ['a', 'b'], now: ['a', 'b'] };
    const r = extinctionFor(ext, BigInt64Array.from([14n, 0n, 10n, 0n]), keys); expect([r.n, [...r.col.ag], [...r.flags]]).toEqual([4, [5, 2, 1, 4], [5, 2, 1, 4]]); expect(() => extinctionFor(ext, BigInt64Array.from([99n, 0n, 0n]), keys)).toThrow(/run extinction\.py again/); expect(() => extinctionFor(ext, BigInt64Array.from([10n, 0n, 0n]), { was: ['a', 'b'], now: ['b', 'a'] })).toThrow(/same order/);
  });
  it.skipIf(!has)('the data: every bright point of the background once, its distance when the error is under 20 %', () => {
    expect(data.format).toBe(SKY_DATA_FORMAT); const s = data.stars; expect(new Set(s.p).size).toBe(s.p.length); let placed = 0; s.d50.forEach((d, i) => { if (d === null) return; placed += 1; if ((s.d84[i] - s.d16[i]) / (2 * d) >= 0.2) throw new Error(`${s.name[i]}: ${s.d16[i]} ${d} ${s.d84[i]}`); }); expect(placed).toBe(11877); /* 11,876 of G < 6.5 and one fainter star of a figure */ expect(s.p.length - placed).toBe(19); expect(data.borders).toHaveLength(357);
    expect(data.planets.stars).toHaveLength(1085); expect(data.planets.stars.reduce((n, x) => n + x[3], 0)).toBe(1608); expect(data.planets.date).toBe('2026-12-20'); expect(data.levelsBuiltAt).toBe(JSON.parse(text('tmp/cos-v2-06/index.json')).builtAt);
  });
  it('loaded only when it is opened: neither the start nor main.js imports it at the top; both are in the archive since COS-V2-24', () => { const main = text('src/cosmos-v2/app/main.js'); for (const f of ['sky-mode', 'planets-mode', 'sky', 'planets']) { expect(main).not.toMatch(new RegExp(`^import[^\\n]*/${f}\\.js`, 'm')); expect(text('living-cosmos-v2.html')).not.toContain(`app/${f}.js`); expect(isExcluded(`src/cosmos-v2/app/${f}.js`)).toBe(false); } expect(main).toMatch(/import\('\.\/sky-mode\.js'\)/); expect(main).toMatch(/import\('\.\/planets-mode\.js'\)/); });
  it('the held list is gone', () => { expect(fs.existsSync(at('tools/cosmos-v2/doubtful-held.json'))).toBe(false); });
});
