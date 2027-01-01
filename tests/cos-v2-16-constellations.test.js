// COS-V2-16: the constellations in depth: seen from the Sun as on a published chart (not mirrored), the light the same when its stars leave the background,
// intervals without a far end, the ends of the flight and the slider exact, the names never over each other, the data small and read only when asked for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CONSTELLATIONS_FORMAT, CONVENTION, MOST_LABELS, PROPOSED, absGAt, axesOf, depthPath, distanceWords, figureOf, figureWords, freeArea, intervalOf, labelOrder, levelled, movedPoints, nameEntry, placeNames, poseBetween, segmentOnScreen, tiltedOrbit } from '../src/cosmos-v2/app/constellations.js';
import { awayInput } from '../src/cosmos-v2/app/away-star.js';
import { OPENING, cameraOf } from '../src/cosmos-v2/app/opening.js';
import { backFlight } from '../src/cosmos-v2/app/flights.js';
import { cameraFrame } from '../src/cosmos-v2/engine/lod-math.js';
import { fluxScale } from '../src/cosmos-v2/engine/light.js';
import { ORIGIN } from '../src/cosmos-v2/engine/star-raw.js';
import { starModel } from '../src/cosmos-v2/app/star-bands.js';
import { createStarSearch } from '../src/cosmos/cosmos-names.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8');
// ICRS -> galactic (Hipparcos, ESA 1997, vol. 1, 1.5.11): as the build uses it
const M = [[-0.0548755604162154, -0.873437090234885, -0.4838350155487132], [0.4941094278755837, -0.4448296299600112, 0.7469822444972189], [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]]; const NORTH = M.map((r) => r[2]);
const DESK = { free: freeArea({ x0: 440, x1: 1790, y0: 160, y1: 930 }, 1920, 1080), wide: true, w: 1920, h: 1080 }; const PHONE = { free: freeArea({ x0: 44, x1: 346, y0: 290, y1: 650 }, 390, 844), wide: false, w: 390, h: 844 };
const star = (name, ra, dec, plx, e, more = {}) => ({ hr: 1, hip: 1, name, iau: 1, also: [], k: null, p: [], ra, dec, plx, e, src: 0, g: 2, how: 'reconstructed', bpRp: null, bV: 0.5, v: 2, rv: null, gaia: null, other: null, pair: 0, ...more });
/** Six stars of Orion and the four of the Cross with rounded published places: the test needs no local data. */
const SMALL = { format: CONSTELLATIONS_FORMAT, reconstructedRms: 0.15, sources: ['Hipparcos (van Leeuwen 2007)'], stars: [star('Betelgeuse', 88.793, 7.407, 6.55, 0.83, { g: -0.48, p: [0], bV: 1.5, rv: [21.91, 0.51] }), star('Bellatrix', 81.283, 6.35, 12.92, 0.52, { p: [1] }), star('Rigel', 78.634, -8.202, 3.78, 0.34, { p: [2] }), star('Saiph', 86.939, -9.67, 5.04, 0.22, { p: [3] }), star('Alnilam', 84.053, -1.202, 1.65, 0.45, { p: [4] }), star('Tabit', 72.46, 6.961, 124.4, 0.1, { p: [5], k: 7 }),
  star('Gacrux', 187.791, -57.113, 36.8, 0.2), star('Mimosa', 191.93, -59.689, 11.7, 1), star('Acrux', 186.65, -63.099, 10.1, 0.5), star('Imai', 183.786, -58.749, 9.64, 0.2)], constellations: [{ abbr: 'Ori', name: 'Orion', english: 'Hunter', lines: [[0, 1, 4, 0], [4, 2, 3], [1, 5]] }, { abbr: 'Cru', name: 'Crux', english: 'Southern Cross', lines: [[6, 8], [7, 9]] }] };
const file = at('tmp/cos-v2-16/data/files.json'); const has = fs.existsSync(file); const packed = has ? JSON.parse(fs.readFileSync(file, 'utf8')).files['constellations.json'] : null; const DATA = has ? JSON.parse(gunzipSync(fs.readFileSync(path.join(path.dirname(file), packed.file))).toString()) : null;
const project = (pose, p, w, h) => { const { r, u, f } = axesOf(pose); const d = p.map((v, i) => v - pose.position[i]); const s = (x) => d.reduce((t, v, i) => t + v * x[i], 0); const k = h / 2 / Math.tan((pose.fovDeg * Math.PI) / 360) / s(f); return s(f) > 0 ? { x: w / 2 + s(r) * k, y: h / 2 - s(u) * k } : null; };
const pathOf = (f, s) => depthPath(f, { north: NORTH, free: s.free, wide: s.wide, fovDeg: s.wide ? 45 : 60 });

/** Places (px, y down) read on the charts of the IAU and Sky & Telescope (iau.org/public/themes/constellations, CC BY 4.0; Orion and Crux). */
const CHART = { Ori: { Betelgeuse: [252, 345], Bellatrix: [339, 358], Rigel: [370, 527], Saiph: [272, 544], Alnilam: [306, 446], Tabit: [441, 350] }, Cru: { Gacrux: [323, 237], Mimosa: [290, 278], Acrux: [331, 330], Imai: [355, 263] } };
describe('COS-V2-16 seen from the Earth', () => {
  it.each(['Ori', 'Cru'])('%s lies as on the published chart: turned and scaled at most, never mirrored', (abbr) => {
    const f = figureOf(SMALL, SMALL.constellations.find((c) => c.abbr === abbr), M); const e = pathOf(f, DESK).earth; expect(e.position).toEqual([0, 0, 0]); const pairs = f.stars.map((s) => [project(e, s.dir, 1920, 1080), CHART[abbr][s.name]]); const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    const a = pairs.map(([p]) => [p.x - mean(pairs.map(([q]) => q.x)), p.y - mean(pairs.map(([q]) => q.y))]); const b = pairs.map(([, c]) => [c[0] - mean(pairs.map(([, d]) => d[0])), c[1] - mean(pairs.map(([, d]) => d[1]))]);
    const fit = (list) => { let c = 0; let s = 0; let n = 0; let m = 0; list.forEach(([x, y], i) => { const [u, v] = b[i]; c += x * u + y * v; s += x * v - y * u; n += x * x + y * y; m += u * u + v * v; }); return { left: 1 - (c * c + s * s) / (n * m), turn: (Math.atan2(s, c) * 180) / Math.PI }; }; // what a turn and a scale leave (0: the same figure)
    const right = fit(a); const mirrored = fit(a.map(([x, y]) => [-x, y])); expect(right.left).toBeLessThan(0.01); expect(Math.abs(right.turn)).toBeLessThan(12); expect(mirrored.left).toBeGreaterThan(0.1);
  });
  it('celestial north is up and east on the left, for the camera the engine makes of it too', () => {
    const f = figureOf(SMALL, SMALL.constellations[0], M); const e = pathOf(f, DESK).earth; const c = cameraFrame(e, 16 / 9, 1080); const dot = (p, q) => p.reduce((s, v, i) => s + v * q[i], 0); expect(dot(c.u, NORTH)).toBeGreaterThan(0.95); const { r, u } = axesOf(e); c.r.forEach((v, i) => expect(v).toBeCloseTo(r[i], 12)); c.u.forEach((v, i) => expect(v).toBeCloseTo(u[i], 12));
    const east = figureOf(SMALL, { lines: [[0]] }, M).stars[0]; const west = figureOf(SMALL, { lines: [[5]] }, M).stars[0]; expect(project(e, east.dir, 1920, 1080).x).toBeLessThan(project(e, west.dir, 1920, 1080).x);
  });
  it('a view without its own up is framed as before', () => { const v = { position: [1, 2, 3], forward: [0.3, -0.5, 0.2], fovDeg: 45 }; expect(cameraFrame({ ...v, up: null }, 1.5, 900)).toEqual(cameraFrame(v, 1.5, 900)); const z = cameraFrame({ ...v, up: [0, 0, 1] }, 1.5, 900); cameraFrame(v, 1.5, 900).r.forEach((x, i) => expect(z.r[i]).toBeCloseTo(x, 14)); });
});

describe('COS-V2-16 the light', () => {
  it('a star taken from infinity to its distance has the same light seen from the Sun', () => {
    for (const d of [8, 27.2, 153, 606, 2160]) for (const g of [-0.5, 2, 6.4]) { const stored = g - 10; const there = fluxScale(absGAt(stored, d)) / d ** 2; const before = fluxScale(g + 5 - 5 * Math.log10(100)) / 100 ** 2; expect(there / before).toBeCloseTo(1, 9); }
  });
  it('only the points of the background that are lit now are moved, each once: the others are already drawn at their place by their depth', () => {
    const f = figureOf(SMALL, SMALL.constellations[0], M); const w = Float32Array.from([1, 1, 1, 0, 1, 0]); const m = movedPoints(f, w); expect(m.map((x) => x.p).sort()).toEqual([0, 1, 2, 4]); expect(new Set(m.map((x) => x.p)).size).toBe(m.length); for (const { s, p } of m) expect(s.star.p).toContain(p);
  });
  it('the page takes out of the background exactly what it draws at its place', () => {
    const main = text('src/cosmos-v2/app/main.js'); expect(main).toMatch(/now\.has\(p\) \? \[p, 0, 0\] : \[p, before\[p\], after\[p\]\]/); expect(main).toMatch(/new Set\(\[\.\.\.was, \.\.\.now\]\)/); const lod = text('src/cosmos-v2/engine/lod.js'); expect(lod).toMatch(/weight: select\(inf, float\(1\)\.sub\(share\), share\)/);
  });
});

describe('COS-V2-16 the intervals', () => {
  it('without a far end when the error is not below the parallax: nothing invented', () => {
    expect(intervalOf({ plx: 10, e: 1 })).toMatchObject({ dist50: 100, open: false }); const i = intervalOf({ plx: 0.12, e: 14.62 }); expect(i).toMatchObject({ dist84: null, open: true }); expect(i.dist16).toBeCloseTo(67.84, 1); expect(intervalOf({ plx: 2, e: 2 }).open).toBe(true);
    const data = { ...SMALL, stars: [...SMALL.stars.slice(0, 3), star('Open', 85, 0, 0.12, 14.62)], constellations: [{ abbr: 'X', name: 'X', english: 'X', lines: [[0, 1, 2, 3]] }] }; const f = figureOf(data, data.constellations[0], M); const s = f.stars[3]; expect(distanceWords(s)).toBe('at least 221 light-years (67.8 pc)'); expect(s.distPc).toBeCloseTo(67.84, 1); expect(f.farthest.name).toBe('Rigel'); expect(f.nearest.name).toBe('Bellatrix');
    expect(figureWords(f, data).map((x) => x.text).join(' ')).toMatch(/Open: distance poorly known, at least 221 light-years \(67\.8 pc\)/); expect(text('src/cosmos-v2/app/constellation-mode.js')).toMatch(/if \(noEnd\) \{ ctx\.setLineDash/);
  });
  it('the card says that the lines are a convention, the nearest and the farthest star, and which distance is poorly known', () => {
    const w = figureWords(figureOf(SMALL, SMALL.constellations[0], M), SMALL).map((x) => x.text); expect(w[0]).toBe(CONVENTION); expect(CONVENTION).toBe('The lines are a human convention. The distances are measured.'); expect(w[1]).toMatch(/^Nearest: Tabit, 26\.2 light-years \(8\.04 pc; /); expect(w[2]).toMatch(/^Farthest: Alnilam, 1,977 light-years \(606 pc; 476–833 pc\)\.$/); expect(w.join(' ')).toMatch(/Alnilam: distance poorly known, 1,55\d–2,71\d light-years \(476–833 pc\)/);
  });
  const common = { rawMeta: { origins: ORIGIN, v1: { kinds: [], moved: [], sky: [], teffSources: [], encounters: [], escape: null } }, relations: null, sun: { absG: 4.665 }, today: new Date('2026-12-28T12:00:00Z'), matrix: M, encounters: [], escape: null }; const meta = JSON.parse(text('assets/cosmos/cosmos-meta.json')); common.relations = { bpRp: meta.temperature.relation, bV: meta.temperature.relationBV, citation: meta.temperature.relation.citation };
  it('the panel of a star outside the page says what it has and what is missing; the dust beyond the grid is not worked out', () => {
    const words = (d, i) => Object.fromEntries(starModel(awayInput(d, i, common)).bands.map((b) => [b.id, b.lines.map((l) => `${l.strong ?? ''}${l.text}`).join('\n')])); const b = words(SMALL, 0); expect(b.distance).toMatch(/^152\.7 pc \(68 % interval: 135\.5–174\.8 pc\)/); expect(b.motion).toMatch(/Moving away at 21\.9 km\/s \(± 0\.51\), Anderson & Francis 2012, XHIP/); expect(b.dust).toMatch(/this star is not one of them/); expect(b.light).toMatch(/Too bright for Gaia: its G magnitude is estimated from its V magnitude/);
    const a = words(SMALL, 4); expect(a.dust).toMatch(/our dust map ends 300 pc from the Sun, and this star is farther/); expect(a.distance).toMatch(/Distance poorly known: the error of its parallax is 27 % of it/); const open = { ...SMALL, stars: [star('Open', 85, 0, 0.12, 14.62)] }; const o = words(open, 0); expect(o.distance).toMatch(/^At least 67\.8 pc \(68 % interval: from 67\.8 pc, no far end\)/); expect(o.distance).not.toMatch(/8,?333|From there the Sun/); expect(o.age).toMatch(/left in 1805 or before/); for (const w of [b, a, o]) expect(Object.values(w).join(' ')).not.toMatch(/undefined|NaN|null/);
  });
});

describe('COS-V2-16 the way to the side', () => {
  const f = figureOf(SMALL, SMALL.constellations[0], M);
  it.each([['a desktop', DESK], ['a phone', PHONE]])('on %s its ends are exactly the two views, and what lies between them has no jump', (_, s) => {
    const p = pathOf(f, s); expect(p.at(0)).toBe(p.earth); expect(p.at(1)).toBe(p.side); let last = p.at(0); for (let i = 1; i <= 200; i += 1) { const c = p.at(i / 200); const turn = (Math.acos(Math.min(1, axesOf(c).f.reduce((q, v, n) => q + v * axesOf(last).f[n], 0))) * 180) / Math.PI; expect(turn).toBeLessThan(6); last = c; }
    for (const u of [0.3, 0.7]) expect(p.at(u)).toEqual(p.at(u)); // the slider: the same place, the same picture, whatever was before
    for (const q of f.stars.filter((x) => !f.outside.includes(x))) { const e = project(p.side, q.at, s.w, s.h); expect(e.x).toBeGreaterThan(0); expect(e.x).toBeLessThan(s.w); expect(e.y).toBeGreaterThan(0); expect(e.y).toBeLessThan(s.h); }
  });
  it('from the side the depth is seen across: square to the line of sight, along the longer side of the screen', () => {
    for (const [s, axis] of [[DESK, 'x'], [PHONE, 'y']]) { const p = pathOf(f, s); expect(Math.abs(axesOf(p.side).f.reduce((q, v, i) => q + v * p.way.a[i], 0))).toBeLessThan(1e-9); const o = project(p.side, [0, 0, 0], s.w, s.h); const far = project(p.side, p.way.a.map((v) => 300 * v), s.w, s.h); const [dx, dy] = [Math.abs(far.x - o.x), Math.abs(far.y - o.y)]; expect(axis === 'x' ? dx > 20 * dy : dy > 20 * dx).toBe(true); }
  });
  it('the orbit left in hand is exactly the camera; turned by hand it starts from there', () => {
    const { side } = pathOf(f, DESK); const o = tiltedOrbit(side, 300); expect(cameraOf(o)).toEqual({ position: side.position, forward: side.forward, up: side.up }); const c = cameraOf({ ...o, pose: null }); c.position.forEach((v, i) => expect(v).toBeCloseTo(side.position[i], 8)); c.forward.forEach((v, i) => expect(v).toBeCloseTo(axesOf(side).f[i], 12)); c.up.forEach((v, i) => expect(v).toBeCloseTo(axesOf(side).u[i], 12));
    expect(cameraOf(OPENING).up).toBeUndefined(); // every other view as before
  });
  it('closing goes back to the opening, level again at the end and starting from the very camera', () => {
    const { side } = pathOf(f, DESK); const back = levelled(backFlight({ from: side, fovDeg: 45 }), side); const a = back.pose(0); a.position.forEach((v, i) => expect(v).toBeCloseTo(side.position[i], 9)); axesOf(a).u.forEach((v, i) => expect(v).toBeCloseTo(axesOf(side).u[i], 9)); const z = back.pose(1); expect(z.up).toBeUndefined(); expect(z.position).toEqual(cameraOf(OPENING).position); expect(z.fovDeg).toBe(45);
    expect(poseBetween(a, z, 0)).toBe(a); expect(poseBetween(a, z, 1)).toBe(z);
  });
});

describe('COS-V2-16 the names', () => {
  it('at most eight, never over each other, a control or another star; the nearest and the farthest first', () => {
    const f = figureOf(SMALL, SMALL.constellations[0], M); const order = labelOrder(f); expect(order.slice(0, 2)).toEqual([f.nearest, f.farthest]); expect(MOST_LABELS).toBe(8);
    const points = Array.from({ length: 20 }, (_, i) => ({ x: 200 + 37 * (i % 5), y: 200 + 31 * Math.floor(i / 5) })); const box = { x: 380, y: 180, w: 300, h: 300 }; const l = placeNames({ items: points.map((p, i) => ({ key: i, ...p, w: 90, h: 20 })), points, obstacles: [box], width: 800, height: 600 }); expect(l.length).toBeGreaterThan(1); expect(l.length).toBeLessThanOrEqual(8);
    const cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; l.forEach((a, i) => { expect(cross(a.box, box)).toBe(false); l.slice(i + 1).forEach((b) => expect(cross(a.box, b.box)).toBe(false)); points.forEach((p, n) => { if (n !== a.key) expect(p.x > a.box.x && p.x < a.box.x + a.box.w && p.y > a.box.y && p.y < a.box.y + a.box.h).toBe(false); }); });
  });
  it('a line that passes behind the camera is cut, not thrown across the screen', () => { const vp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0]; expect(segmentOnScreen(vp, [0, 0, 5], [0, 0, 6], 100, 100)).toBeNull(); const s = segmentOnScreen(vp, [0, 0, 5], [0.5, 0, -1], 100, 100); expect(s).toHaveLength(4); expect(s.every(Number.isFinite)).toBe(true); });
  it('the stars are found by their IAU names', () => { const find = createStarSearch(SMALL.stars.map((s, i) => nameEntry(s, i))); for (const n of ['Betelgeuse', 'rigel', 'ALNILAM']) expect(find(n)[0]).toMatchObject({ rank: 0 }); });
});

describe('COS-V2-16 the start of the page', () => {
  it('neither the code nor the data of the constellations are asked for at the start', () => {
    const html = text('living-cosmos.html'); expect(html).not.toMatch(/constellation-mode\.js|constellations\.js|away-star\.js|tmp\/cos-v2-16/); for (const f of ['main', 'start-data', 'star-source', 'star-panel', 'star-bands']) expect(text(`src/cosmos-v2/app/${f}.js`)).not.toMatch(/^import .*(constellation|away-star)/m); expect(text('src/cosmos-v2/app/main.js')).toMatch(/import\('\.\/constellation-mode\.js'\)/);
  });
  it('the lines are credited with their licence, and that we adapted them', () => { const m = text('src/cosmos-v2/app/main.js'); for (const s of ['Constellation lines: Marc van der Sluys', 'https://doi.org/10.5281/zenodo.10401591', 'https://creativecommons.org/licenses/by/4.0/', 'Adapted by us: matched with Gaia and Hipparcos']) expect(m).toContain(s); });
  it('ships since COS-V2-24; v1 knows nothing of it', () => { for (const f of ['constellation-mode', 'constellations', 'away-star']) expect(isExcluded(`src/cosmos-v2/app/${f}.js`)).toBe(false); for (const f of ['src/cosmos/cosmos-app.js', 'living-cosmos-v1.html']) expect(text(f)).not.toMatch(/constellation-mode|cosmos-v2/); });
});

describe.skipIf(!has)('COS-V2-16 on the local data', () => {
  it('88 constellations, under 200 KB, every star with a distance of its own source; the six proposed are there', () => {
    expect(packed.bytes).toBeLessThan(200_000); expect(DATA.format).toBe(CONSTELLATIONS_FORMAT); expect(DATA.constellations).toHaveLength(88); expect(new Set(DATA.constellations.map((c) => c.abbr)).size).toBe(88); for (const a of PROPOSED) expect(DATA.constellations.some((c) => c.abbr === a)).toBe(true); expect(DATA.stars).toHaveLength(697);
    const used = new Set(); for (const s of DATA.stars) { expect(s.plx).toBeGreaterThan(0); expect(s.e).toBeGreaterThan(0); expect(DATA.sources[s.src]).toBeTruthy(); expect(s.p.length).toBeGreaterThan(0); for (const p of s.p) { expect(used.has(p)).toBe(false); used.add(p); } }
  });
  it('every figure fits its screen from the Earth and from the side, on a desktop and on a phone', () => {
    for (const s of [DESK, PHONE]) for (const c of DATA.constellations) { const f = figureOf(DATA, c, M); const p = pathOf(f, s); const bad = []; for (const x of f.stars) { const e = project(p.earth, x.dir, s.w, s.h); if (!e || e.x < 0 || e.x > s.w || e.y < 0 || e.y > s.h) bad.push(`${c.abbr} ${x.name} earth`); if (f.outside.includes(x)) continue; const q = project(p.side, x.at, s.w, s.h); if (!q || q.x < 0 || q.x > s.w || q.y < 0 || q.y > s.h) bad.push(`${c.abbr} ${x.name} side`); } expect(bad).toEqual([]); }
  });
  it('Betelgeuse, Rigel, Deneb, Antares and Polaris are found; Ursa Major says which move together', () => {
    const find = createStarSearch(DATA.stars.map((s, i) => nameEntry(s, i))); for (const n of ['Betelgeuse', 'Rigel', 'Deneb', 'Antares', 'Polaris']) expect(find(n)[0]).toMatchObject({ title: n, rank: 0 });
    const c = DATA.constellations.find((x) => x.abbr === 'UMa'); const w = figureWords(figureOf(DATA, c, M), DATA).map((x) => x.text).join(' '); expect(w).toMatch(/Mizar, Alioth, Megrez, Phecda and Merak move together through space/); expect(w).toMatch(/Mamajek et al\. 2010/); expect(w).toMatch(/Dubhe/); expect(w).toMatch(/For Alula Australis the sources used here do not say/);
  });
});
