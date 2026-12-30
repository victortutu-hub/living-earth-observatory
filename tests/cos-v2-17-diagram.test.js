// COS-V2-17, parts 2 and 3: every star is on the diagram or counted among those missing; the Sun at its place; the ends of the flight exact; there and back the same way.
import { distanceOf } from '../src/cosmos-v2/engine/star-raw.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { colourAtTemperature, createDiagramData, depthsSaid, rarityOf } from '../src/cosmos-v2/app/hr-mode.js';
import { DIAGRAM_FORMAT, FLIGHT, HAND, KIND, LARGEST, MAP, WAY_MS, absGOf, boxOf, closerFrame, computedBpRp, countWords, createWay, equalPeak, firstFrame, heightInterval, inside, movedFrame, onTheWay, standsAt, sumCounts, wayLook, wayOf } from '../src/cosmos-v2/engine/diagram.js';
import { HOME, flightDelay, flightProgress, toData, toScreen } from '../src/cosmos/cosmos-hr.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const json = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8')); const text = (p) => fs.readFileSync(at(p), 'utf8');
const DIR = 'tmp/cos-v2-17/data'; const has = fs.existsSync(at(`${DIR}/files.json`)); const file = (name) => gunzipSync(fs.readFileSync(at(`${DIR}/${json(`${DIR}/files.json`).files[name].file}`))); const cosmosMeta = json('assets/cosmos/cosmos-meta.json'); const { sun } = cosmosMeta;

describe('COS-V2-17 where a star stands', () => {
  it('the Sun: Casagrande et al. 2021, inside the first frame, where the axes say', () => {
    expect([sun.bpRp, sun.absG]).toEqual([0.815, 4.665]); const rect = { left: 470, top: 150, width: 1390, height: 746 }; const p = toScreen(sun.bpRp, sun.absG, firstFrame(), rect); expect(p.x).toBeCloseTo(470 + (1.815 / 7) * 1390, 9); expect(p.y).toBeCloseTo(150 + (7.665 / 23) * 746, 9); const q = toData(p.x, p.y, firstFrame(), rect); expect(q.bpRp).toBeCloseTo(sun.bpRp, 9); expect(q.absG).toBeCloseTo(sun.absG, 9);
  });
  it('measured, computed, or missing with its reason', () => {
    expect(standsAt({ g: 10, bpRp: 1.2, absG: 6 })).toEqual({ kind: KIND.measured, x: 1.2, y: 6 }); expect(standsAt({ g: 2, bpRp: 0.28, bV: -0.17, vI: -0.14, absG: -5.1 })).toMatchObject({ kind: KIND.computed, y: -5.1 }); expect(standsAt({ g: 2, bpRp: 0.28, absG: 1 }).kind).toBe(KIND.tooBright); expect(standsAt({ g: 12, bpRp: null, absG: 9 }).kind).toBe(KIND.noColour); expect(standsAt({ g: null, bpRp: 1, absG: null }).kind).toBe(KIND.noMagnitude);
  });
  it('a colour is computed only where the published relation holds (-0.3 < V-I < 4)', () => { for (const v of [null, undefined, -0.3, 4, 4.7]) expect(computedBpRp(v)).toBe(null); expect(computedBpRp(-0.14)).toBeCloseTo(-0.197, 3); expect(computedBpRp(0)).toBeCloseTo(-0.0274, 4); expect(computedBpRp(1)).toBeGreaterThan(computedBpRp(0.5)); });
  it('the distance interval becomes a vertical one; with an error as large as the parallax it has no upper end', () => {
    const d = (parallax, parallaxError) => distanceOf({ parallax, parallaxError, prior: null }); const h = heightInterval(5, d(10, 1)); expect(h.faint).toBeCloseTo(absGOf(5, 1000 / 11), 12); expect(h.bright).toBeCloseTo(absGOf(5, 1000 / 9), 12); expect(h.bright).toBeLessThan(0); expect(heightInterval(5, d(10, 10)).bright).toBe(null); expect(heightInterval(5, d(10, null))).toBe(null);
  });
  it('the frame: a drag moves it by what it drags, the wheel keeps the place under the pointer, neither leaves the largest frame', () => {
    const r = { left: 0, top: 0, width: 700, height: 460 }; const f = movedFrame(firstFrame(), 100, 0, r); expect(f.x).toEqual([-2, 5]); const z = closerFrame(firstFrame(), 0.5, 200, 100, r); const [a, b] = [toData(200, 100, firstFrame(), r), toData(200, 100, z, r)]; expect(a.bpRp).toBeCloseTo(b.bpRp, 12); expect(a.absG).toBeCloseTo(b.absG, 12);
    const far = closerFrame(firstFrame(), 100, 200, 100, r); expect([far.x, far.y]).toEqual([[...LARGEST.x], [...LARGEST.y]]); expect(firstFrame([-7.2]).y).toEqual([-8, 20]); expect(firstFrame().y).toEqual([...HOME.y]);
  });
  it('the temperatures of the scale come from the relation of the page and only from inside it', () => { const p = cosmosMeta.temperature.relation.points; expect(colourAtTemperature(p, 5772)).toBeCloseTo(0.82, 1); expect(colourAtTemperature(p, 30000)).toBe(null); });
});

describe('COS-V2-17 the way there and back', () => {
  const eye = [3, -2, -40]; const to = { x: 0.31, y: -0.62 }; const [fx, fy] = [1.36, 2.41];
  it('its ends are exact: at 0 the place in the sky, at 1 the place on the diagram, for a star before or behind the camera', () => {
    expect(onTheWay(eye, to, wayOf(0, 7), fx, fy)).toEqual({ x: (3 * fx) / 40, y: (-2 * fy) / 40 }); for (const e of [eye, [5, 5, 30]]) { const p = onTheWay(e, to, wayOf(1, 7), fx, fy); expect(p.x).toBeCloseTo(to.x, 12); expect(p.y).toBeCloseTo(to.y, 12); } expect(onTheWay([5, 5, 30], to, 0, fx, fy)).toBe(null);
  });
  it('6 to 8 seconds; the brightest leave first, as in v1; the background is out before the axes come; every star has moved little when it is handed over', () => {
    expect(WAY_MS).toBeGreaterThanOrEqual(6000); expect(WAY_MS).toBeLessThanOrEqual(8000); for (const [t, m] of [[0.2, 4], [0.5, 9], [0.9, 16]]) expect(wayOf(t, m)).toBe(flightProgress(t, m)); expect(wayOf(0.3, 4)).toBeGreaterThan(wayOf(0.3, 12)); expect(flightDelay(4)).toBe(0); expect(wayLook(FLIGHT.fade).field).toBe(0); expect(wayLook(FLIGHT.axesFrom).axes).toBe(0); expect(wayLook(0)).toEqual({ hand: 0, field: 1, axes: 0, map: 0 }); expect(wayLook(1)).toEqual({ hand: 1, field: 0, axes: 1, map: 1 }); expect(wayOf(HAND, 0)).toBeLessThan(0.005);
  });
  it('the clock takes the same way back and ends exactly at 0 and 1; Stop rests where it is; a long pause makes no jump', () => {
    const w = createWay(); w.to(1); const go = []; for (let now = 0; w.moving; now += 16) { w.frame(now); go.push(w.t); } expect(w.t).toBe(1); expect(go.length * 16).toBeGreaterThan(WAY_MS - 40); expect(go.length * 16).toBeLessThan(WAY_MS + 60); w.to(0); for (let now = 0; w.moving; now += 16) w.frame(now); expect(w.t).toBe(0);
    w.to(1); w.frame(0); w.frame(16); w.stop(); const { t } = w; expect(w.moving).toBe(false); expect(w.frame(500)).toBe(false); expect(w.t).toBe(t); w.to(1); w.frame(1000); w.frame(9000); expect(w.t - t).toBeLessThanOrEqual(FLIGHT.maxStepMs / WAY_MS + 1e-12);
  });
  it('the way back leaves the camera alone: the page neither moves it nor lets the exposure go on while the diagram is on', () => {
    const mode = text('src/cosmos-v2/app/hr-mode.js'); for (const w of ['setCamera', 'setOrbit', 'setView']) expect(mode).not.toContain(w); expect(mode).toContain('r.post.hold(exposure)'); expect(text('src/cosmos-v2/app/main.js')).toMatch(/hr\?\.on \|\| light\?\.on \? false : r\.post\.step/);
  });
  it('the equal light: fainter with more stars, stronger closer, never without a limit', () => { const f = firstFrame(); expect(equalPeak(6e6, f)).toBeLessThan(equalPeak(3e5, f)); expect(equalPeak(3e5, { x: [0, 1], y: [0, 3] })).toBeGreaterThan(equalPeak(3e5, f)); expect(equalPeak(1, { x: [0, 0.3], y: [0, 1] })).toBe(2.5); });
});

describe('COS-V2-17 the counts', () => {
  it('the words: shown and missing with every reason, one star in the singular', () => {
    const c = sumCounts([{ total: 20, kinds: [10, 2, 5, 1, 2, 0], outside: 3, unsure: 0 }]); expect(c.shown + c.missing).toBe(c.total); const w = countWords(c); expect(w.shown).toBe('12 of 20 stars are on it, 2 with a computed colour.'); expect(w.missing).toBe('8 are missing: 5 have no BP−RP colour we can use; 1 is too bright for Gaia’s colour and has no other we can convert; 2 have no brightness in the data.'); expect(w.outside).toContain('3 of them'); expect([depthsSaid([true, false, false]), depthsSaid([true, true, true]), depthsSaid([false, true, false])]).toEqual(['Within 100 pc', 'Within 300 pc', '100 to 200 pc']);
  });
  it('a figure is said to be of rare stars only when most of its stars are', () => { const sorted = Float32Array.from({ length: 1000 }, (_, i) => i / 100); expect(rarityOf([-3, -2, -1], sorted)).toMatchObject({ stars: 3, rare: 3, median: -2 }); expect(rarityOf([4, 5, -1, 6], sorted)).toMatchObject({ rare: 1, median: 4.5 }); });
  it.runIf(has)('of the data: in every depth shown + missing = all its stars; the stars and the map hold exactly those shown', () => {
    const meta = JSON.parse(file('diagram.json')); expect(meta.format).toBe(DIAGRAM_FORMAT); for (const d of meta.depths) expect(d.kinds.reduce((a, v) => a + v, 0)).toBe(d.total); const index = json('tmp/cos-v2-06/index.json'); expect(meta.levelsBuiltAt).toBe(index.builtAt); expect(meta.depths.reduce((a, d) => a + d.total, 0)).toBe(index.counts.stars);
    const [near, ...far] = meta.depths; expect(meta.stars).toBe(near.kinds[0] + near.kinds[1]); expect(meta.blocks.reduce((a, [, n]) => a + n, 0)).toBe(meta.stars); expect(meta.computed.length).toBe(sumCounts(meta.depths).kinds[KIND.computed]); expect(file('diagram-stars.bin').length).toBe(meta.bits + 15 * meta.stars);
    const map = file('diagram-map.bin'); const u = new Uint16Array(map.buffer.slice(map.byteOffset, map.byteOffset + map.length)); expect(u.length).toBe(4 * MAP.w * MAP.h); const sums = [0, 0, 0, 0]; u.forEach((v, i) => { sums[i % 4] += v; }); far.forEach((d, i) => { expect(sums[i]).toBe(d.kinds[0] + d.kinds[1]); expect(sums[i + 2]).toBe(sums[i]); });
  });
  it.runIf(has)('read as the page reads it: the counted number outside the first frame, the heights in order of the axes, Orion mostly rare', async () => {
    const index = json('tmp/cos-v2-06/index.json'); const load = createDiagramData({ base: new URL('http://x/'), read: async (url) => { const name = url.pathname.slice(1); const b = fs.readFileSync(at(`${DIR}/${name}`)); return name === 'files.json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, levelsBuiltAt: index.builtAt, index, colours: { colourOf: () => [1, 1, 1], colourOfBV: () => [0, 0, 1] }, bVOf: () => null }); const { meta, stars } = await load();
    let out = 0; let far = 0; const heights = []; for (let i = 0; i < stars.count; i += 1) { const [x, y] = [stars.place[4 * i], stars.place[4 * i + 1]]; if (!inside(x, y)) out += 1; heights.push(y); if (Math.hypot(stars.position[3 * i], stars.position[3 * i + 1], stars.position[3 * i + 2]) > 100.1) far += 1; if (i && stars.k[i] <= stars.k[i - 1]) throw new Error('not in order'); } expect(Math.abs(out - meta.depths[0].outside)).toBeLessThan(5); expect(far).toBe(0);
    const files = json('tmp/cos-v2-16/data/files.json').files; const cons = JSON.parse(gunzipSync(fs.readFileSync(at(`tmp/cos-v2-16/data/${files['constellations.json'].file}`)))); const ori = cons.constellations.find((c) => c.abbr === 'Ori'); const own = [...new Set(ori.lines.flat())].map((i) => meta.figures[i]).filter((f) => f.length > 2).map((f) => f[2]); const r = rarityOf(own, Float32Array.from(heights).sort()); expect(r.rare).toBeGreaterThan(r.stars / 2);
    const v = meta.fainter.find((f) => f.pc === 25); expect(v.fainter / (v.stars - v.noMagnitude)).toBeGreaterThan(0.9); expect(meta.fainter.at(-1).stars).toBeLessThanOrEqual(index.counts.stars);
  });
  it('a box of the map: the corners belong to it, beyond the largest frame there is none', () => { expect(boxOf(LARGEST.x[0], LARGEST.y[0])).toBe(0); expect(boxOf(LARGEST.x[1], 0)).toBe(-1); expect(boxOf(0, LARGEST.y[1] - 1e-6)).toBeGreaterThan((MAP.h - 1) * MAP.w - 1); });
});

describe('COS-V2-17 the page', () => {
  it('reads the diagram only when it is asked for, is not deployed, and says its light is not physical', () => {
    const main = text('src/cosmos-v2/app/main.js'); expect(main).toContain("import('./hr-mode.js')"); expect(main).not.toMatch(/^import .*(hr-mode|diagram)/m); const html = text('living-cosmos-v2.html'); expect(html).not.toMatch(/modulepreload[^>]*(hr-mode|diagram|cosmos-hr)/); expect(html).toContain('id="cv2Sort"'); expect(text('src/cosmos-v2/app/hr-mode.js')).toContain("'In the diagram every star has the same light'");
    for (const f of ['src/cosmos-v2/app/hr-mode.js', 'src/cosmos-v2/engine/diagram.js', 'src/cosmos-v2/engine/diagram-stars.js']) expect(isExcluded(f)).toBeTruthy();
  });
});
