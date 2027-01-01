// COS-V2-14: the motion: the flights (exact ends, a pure function of time, the speed), their player (late data, interruption, reduced motion), the
// levels that glide (no star at once), the cubes drawn by one command (the same stars at the same weights), the search, the spectra of Hubble.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namesOf } from './helpers-cos-v2-names.js';
import { CLOUD_MS, HURRY_MS, OPENING_MS, SLOWER, STOP_MS, backFlight, cloudFlight, createClock, filmExposure, filmMoments, lookBackFlight, openingFlight, orbitFromPose, speedAt, speedWords, starFlight, throughPoints, tiersFlight, timesLight, turn } from '../src/cosmos-v2/app/flights.js';
import { createFlightPlayer } from '../src/cosmos-v2/app/flight-player.js';
import { OPENING, OPENING_POSITION, cameraOf } from '../src/cosmos-v2/app/opening.js';
import { wholeDistance } from '../src/cosmos-v2/app/whole-sphere.js';
import { createStarSource, gaiaNumberOf } from '../src/cosmos-v2/app/star-source.js';
import { DEEP_RED } from '../src/cosmos-v2/app/star-panel.js';
import { LEVELS_PER_S, STEP_S, SUDDEN, glide, loadedLevel, suddenStars } from '../src/cosmos-v2/engine/glide.js';
import { CHUNK, chunksFor, fillTable, instanceOf, paddedStars } from '../src/cosmos-v2/engine/star-groups.js';
import { exposureFor } from '../src/cosmos-v2/engine/light.js';
import { arrivalDistance, travelMs } from '../src/cosmos/cosmos-travel.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const json = (p) => JSON.parse(text(p));
const lens = { fovDeg: 45, aspect: 16 / 9 }; const fovDeg = 45; const from = { ...cameraOf(OPENING), fovDeg }; const free = { left: -1, right: 0.7, bottom: -0.6, top: 0.6 };
const star = starFlight({ from, star: { at: [120, -150, 60], absG: 5, name: 'A' }, neighbours: [{ at: [121, -150, 60], weight: 1 }], free, fovDeg });
const whole = [100, 200, 300].map((pc) => wholeDistance(pc, lens)); const end = { az: Math.PI, el: 0.6, dist: whole[2], at: [0, 0, 0] };
const flights = { star, back: backFlight({ from: star.pose(1), fovDeg }), lookback: lookBackFlight({ from: star.pose(1), fovDeg }), opening: openingFlight({ fovDeg }), tiers: tiersFlight({ whole, depths: [100, 200, 300], end, fovDeg }), cloud: cloudFlight({ path: json('src/cosmos-v2/data/dark-cloud.json'), tiers: [100, 200, 300], fovDeg }) };
const near = (a, b, digits = 9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits)); const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

describe('COS-V2-14 the flights', () => {
  for (const [name, f] of Object.entries(flights)) {
    it(`${name}: ends exactly at the view the visitor then has, without a jump, and the same moment gives the same camera`, () => {
      const last = f.pose(1); expect(last.position).toEqual(cameraOf(f.end).position); expect(last.forward).toEqual(cameraOf(f.end).forward); expect(last.fovDeg).toBe(fovDeg);
      const before = f.pose(1 - 1e-7); near(before.position, last.position, 3); near(before.forward, last.forward, 5);
      for (const u of [0, 0.13, 0.5, 0.87]) expect(f.pose(u)).toEqual(f.pose(u));
      for (let i = 0; i <= 400; i += 1) { const p = f.pose(i / 400); expect(p.position.every(Number.isFinite)).toBe(true); expect(Math.hypot(...p.forward)).toBeCloseTo(1, 9); }
    });
    it(`${name}: the camera moves without a jump of its place or its look`, () => {
      let most = 0; for (let i = 0; i < 2000; i += 1) most = Math.max(most, gap(f.pose(i / 2000).forward, f.pose((i + 1) / 2000).forward)); expect(most).toBeLessThan(0.02);
      const steps = Array.from({ length: 2000 }, (_, i) => gap(f.pose(i / 2000).position, f.pose((i + 1) / 2000).position)); for (let i = 1; i < steps.length; i += 1) expect(Math.abs(steps[i] - steps[i - 1])).toBeLessThan(0.05);
    });
  }
  it('to a star: from where the camera is, 3 to 5 s, to the distance of v1, also beyond the 185 pc its own camera keeps to', () => {
    near(star.pose(0).position, from.position); near(star.pose(0).forward, from.forward); expect(star.ms).toBe(travelMs(gap(from.position, [120, -150, 60]))); expect(star.ms).toBeGreaterThanOrEqual(3000); expect(star.ms).toBeLessThanOrEqual(5000);
    expect(star.end.at).toEqual([120, -150, 60]); expect(gap(star.pose(1).position, [120, -150, 60])).toBeCloseTo(arrivalDistance(5), 9);
  });
  it('back to the Sun, and the opening, end at the very numbers of the opening', () => { for (const f of [flights.back, flights.opening]) { expect(f.pose(1).position).toEqual(cameraOf(OPENING).position); near(f.pose(1).position, OPENING_POSITION, 5); } expect(flights.opening.ms).toBe(OPENING_MS); expect(flights.opening.finishes).toBe(true); });
  it('looking back: the camera stays where it is and ends looking at the Sun', () => { const p = star.pose(1).position; for (const u of [0, 0.4, 0.9]) expect(flights.lookback.pose(u).position).toEqual(p); const e = flights.lookback.pose(1); near(e.position, p, 9); near(e.forward, p.map((v) => -v / Math.hypot(...p)), 9); });
  it('the depths: always away from the Sun, whole at each depth, the rings one after the other', () => {
    const f = flights.tiers; let r = 0; for (let i = 0; i <= 500; i += 1) { const now = Math.hypot(...f.pose(i / 500).position); expect(now).toBeGreaterThanOrEqual(r - 1e-9); r = now; } expect(Math.hypot(...f.pose(0.42).position)).toBeCloseTo(whole[0], 6); expect(Math.hypot(...f.pose(0.72).position)).toBeCloseTo(whole[1], 6);
    const seen = [10, 25, 50, 100, 200, 300].map((pc) => { for (let i = 0; i <= 1000; i += 1) if (f.rings(i / 1000)(pc) > 0.5) return i; return null; }); expect(seen.every((v) => v !== null)).toBe(true); for (let i = 1; i < seen.length; i += 1) expect(seen[i]).toBeGreaterThan(seen[i - 1]); expect(f.rings(0)(10)).toBe(0); expect([10, 100, 300].map((pc) => f.rings(1)(pc))).toEqual([1, 1, 1]);
    const phone = tiersFlight({ whole: whole.slice(0, 2), depths: [100, 200], end: { ...end, dist: whole[1] }, fovDeg, narrow: true }); expect(phone.tiers).toEqual([100, 200]); expect(phone.ms).toBeLessThan(f.ms); expect(phone.title).toBe('From the Sun to 652 light-years');
  });
  it('the cloud: a straight way through the cloud found in the dust grid, slower inside it', () => {
    const c = json('src/cosmos-v2/data/dark-cloud.json'); const f = flights.cloud; expect(f.ms).toBe(CLOUD_MS); const d = c.to.map((v, i) => v - c.from[i]); const l = Math.hypot(...d); expect(l).toBeCloseTo(c.lengthPc, 2);
    const off = c.cloud.at.map((v, i) => v - c.from[i]); const along = off.reduce((s, v, i) => s + (v * d[i]) / l, 0); expect(Math.sqrt(Math.max(0, off.reduce((s, v) => s + v * v, 0) - along ** 2))).toBeLessThan(2 * c.grid.voxelPc); expect(along).toBeGreaterThan(30); expect(along).toBeLessThan(100);
    expect(speedAt(f, 0.5)).toBeLessThan(speedAt(f, 0.15)); expect(c.aG.way).toBeGreaterThan(2);
  });
  it('the speed is that of the drawn way: its sum is the length, and 1 pc/s is 102.9 million times the speed of light', () => {
    expect(timesLight(1)).toBeCloseTo((3.0856775814913673e13) / 299792.458, -4); const f = flights.cloud; let sum = 0; const n = 4000; for (let i = 0; i < n; i += 1) sum += speedAt(f, (i + 0.5) / n) * (f.ms / 1000 / n); expect(sum).toBeCloseTo(130, 0);
    expect(speedAt(f, 0.5, 1 / SLOWER)).toBeCloseTo(speedAt(f, 0.5) / SLOWER, 12); expect(speedWords(0)).toBe('at rest'); expect(speedWords(1)).toBe('100 million times the speed of light'); expect(speedWords(25)).toBe('2.6 billion times the speed of light');
  });
  it('the ways between two looks and through points never go past them', () => { near(turn([1, 0, 0], [-1, 0, 0], 0.5).map(Math.abs), [0, 1, 0], 9); const f = throughPoints([0, 0.4, 1], [0, 3, 10]); let last = 0; for (let i = 0; i <= 200; i += 1) { const v = f(i / 200); expect(v).toBeGreaterThanOrEqual(last - 1e-12); last = v; } expect(f(0.4)).toBeCloseTo(3, 12); expect(last).toBe(10); });
  it('a view left in the middle of a flight is an orbit with exactly that camera', () => { const p = flights.cloud.pose(0.37); const c = cameraOf(orbitFromPose(p, 40)); near(c.position, p.position, 9); near(c.forward, p.forward, 9); });
  it('a filmed frame: the seconds before it, and the adaptation played over them', () => { const m = filmMoments(flights.cloud, 0.5); expect(m).toHaveLength(15); expect(m.at(-1)).toBe(0.5); expect(m[0]).toBeCloseTo(0.5 - 2100 / CLOUD_MS, 12); expect(filmMoments(flights.cloud, 0).every((v) => v === 0)).toBe(true); const e = exposureFor(-9); expect(filmExposure([e, e, e])).toBe(e); const moving = filmExposure([1, 2, 2]); expect(moving).toBeGreaterThan(1); expect(moving).toBeLessThan(2); });
});

describe('COS-V2-14 the clock and the player', () => {
  const run = (clock, ms, step = 10, t0 = 0) => { let u = 0; for (let t = 0; t <= ms; t += step) u = clock.frame(t0 + t); return u; };
  it('the clock: its time, a stall that slows it, slower when the data are late, its own speed again when they come', () => {
    expect(run(createClock(1000), 500)).toBeCloseTo(0.5, 9); const c = createClock(1000); c.frame(0); expect(c.frame(5000)).toBeCloseTo(0.1, 9); expect(run(createClock(1000, { rate: 1 / SLOWER }), 800)).toBeCloseTo(0.5, 9); const late = createClock(1e5, { rate: 1 / SLOWER }); late.full(); run(late, 3000); expect(late.rate).toBe(1);
  });
  it('stopped: it slows to rest and moves no more; the opening skipped: softly to its end, never back', () => {
    const c = createClock(4000); const u0 = run(c, 1000); c.stop(); let u = u0; let step = 1; for (let t = 1010; t <= 1010 + STOP_MS; t += 10) { const v = c.frame(t); expect(v).toBeGreaterThanOrEqual(u); expect(v - u).toBeLessThanOrEqual(step + 1e-12); step = v - u; u = v; } expect(c.stopped).toBe(true); expect(c.frame(3000)).toBeCloseTo(u, 6);
    const h = createClock(6000); let v = run(h, 2000); const v0 = v; h.hurry(); expect(h.frame(2010) - v0).toBeLessThan(0.004); v = h.frame(2010); for (let t = 2020; t <= 2010 + HURRY_MS; t += 10) { const w = h.frame(t); expect(w).toBeGreaterThanOrEqual(v); v = w; } expect(v).toBe(1);
  });
  function stage({ reduced = false, ahead = () => Promise.resolve() } = {}) { const log = []; let late = null; const player = createFlightPlayer({ reduced: () => reduced, begin: (f) => log.push(`begin ${f.name}`), cut: async () => log.push('cut'), ahead: (p) => { log.push(`ahead ${p.length}`); return ahead(); }, reveal: async () => log.push('reveal'), place: (p, u) => { late = { p, u }; }, arrive: () => log.push('arrive'), release: (f, p) => log.push(['release', p]), end: () => log.push('end') }, { wait: () => new Promise((r) => { setTimeout(r, 80); }) }); return { log, player, last: () => late }; }
  it('plays a flight: the data asked for before the start, the last frame exactly at its end', async () => { const s = stage(); expect(await s.player.start(flights.star)).toBe('started'); let t = 0; while (s.player.active) { s.player.frame(t); t += 16; } expect(s.log).toEqual(['begin star', 'ahead 40', 'arrive', 'end']); expect(s.last().p).toEqual(flights.star.pose(1)); });
  it('the data late: it starts all the same, slower', async () => { const s = stage({ ahead: () => new Promise(() => {}) }); expect(await s.player.start(flights.star)).toBe('started late'); s.player.frame(0); s.player.frame(100); expect(s.last().u).toBeCloseTo(100 / SLOWER / flights.star.ms, 9); });
  it('interrupted: at once where it is, or at rest after STOP_MS; before the start: it does not start', async () => {
    const s = stage(); await s.player.start(flights.star); for (let t = 0; t <= 1000; t += 50) s.player.frame(t); const { p } = s.last(); s.player.stop({ atOnce: true }); expect(s.player.active).toBeNull(); expect(s.log.at(-2)).toEqual(['release', p]);
    const e = stage(); await e.player.start(flights.star); for (let t = 0; t <= 1000; t += 50) e.player.frame(t); e.player.stop(); expect(e.player.active).not.toBeNull(); for (let t = 1050; t <= 1050 + STOP_MS; t += 50) e.player.frame(t); expect(e.player.active).toBeNull(); expect(e.log).not.toContain('arrive');
    const d = stage({ ahead: () => new Promise((r) => { setTimeout(r, 2); }) }); const p2 = d.player.start(flights.star); d.player.stop(); expect(await p2).toBe('interrupted'); expect(d.player.active).toBeNull();
  });
  it('the opening interrupted still ends at the opening; a new flight replaces the one before', async () => { const s = stage(); await s.player.start({ ...flights.opening, cut: false }); for (let t = 0; t <= 2000; t += 20) s.player.frame(t); s.player.stop({ atOnce: true }); for (let t = 2020; s.player.active; t += 20) s.player.frame(t); expect(s.log).toContain('arrive'); expect(s.last().p).toEqual(flights.opening.pose(1)); const r = stage({ ahead: () => new Promise((x) => { setTimeout(x, 3); }) }); const first = r.player.start(flights.star); const second = r.player.start(flights.back); expect(await first).toBe('replaced'); expect(await second).toBe('started'); });
  it('prefers-reduced-motion: no way at all: the held picture dissolves into the end', async () => { const s = stage({ reduced: true }); expect(await s.player.start(flights.star)).toBe('jumped'); expect(s.log).toEqual(['begin star', 'cut', 'ahead 1', 'reveal', 'arrive', 'end']); expect(s.last()).toBeNull(); });
});

describe('COS-V2-14 no star at once', () => {
  const levels = [0, 16, 32, 64, 128]; const leaf = (loaded = 128) => ({ count: 128, whole: false, block: { loaded }, summary: { levels } }); const pick = (p) => ({ j: Math.floor(p), f: p - Math.floor(p), visible: true, c: 0 }); const summable = () => true;
  const part = (c) => ({ first: 0, count: c.f > 0 ? levels[c.j + 1] : levels[c.j], kFull: levels[c.j], fade: c.f });
  it('a level jumps in the choice and glides in the picture; every step is under what is counted as sudden, a stall included', () => {
    expect(LEVELS_PER_S * STEP_S).toBeLessThan(SUDDEN); const shown = Float64Array.of(Number.NaN); glide({ shown, choice: [pick(0.5)], leaves: [leaf()], summable, seconds: 0.016 }); expect(shown[0]).toBe(0.5); let before = [part(pick(0.5))]; let frames = 0; let g;
    do { g = glide({ shown, choice: [pick(4)], leaves: [leaf()], summable, seconds: frames % 3 ? 0.016 : 0.5 }); const now = [part(g.choice[0])]; expect(suddenStars(before, now)).toBe(0); before = now; frames += 1; } while (g.gliding && frames < 500); expect(shown[0]).toBe(4); expect(frames).toBeGreaterThan(20);
    expect(suddenStars([part(pick(0.5))], [part(pick(4))])).toBe(128); // the same change at once is counted
  });
  it('a cube whose stars are on their way is drawn with those it holds, the rest in its summed light; a still picture is drawn at once', () => { expect(loadedLevel(levels, 40)).toBe(2); const shown = Float64Array.of(Number.NaN); const g = glide({ shown, choice: [pick(4)], leaves: [leaf(40)], summable, seconds: 0.016 }); expect(g.choice[0]).toMatchObject({ j: 2, f: 0 }); const s = glide({ shown, choice: [pick(4)], leaves: [leaf()], summable, seconds: 0.016, snap: true }); expect(s.choice[0].j).toBe(4); expect(s.gliding).toBe(false); });
});

describe('COS-V2-14 every cube in one command', () => {
  it('the same stars at the same weights as one command per cube, no other', () => {
    const parts = [{ first: 0, count: 700, kFull: 700, fade: 1 }, { first: 5000, count: 1300, kFull: 1100, fade: 0.25 }, { first: 9000, count: CHUNK, kFull: 0, fade: 0.5 }, { first: 20000, count: 1, kFull: 1, fade: 0 }]; const table = new Uint32Array(chunksFor(30000, 4) * 4); const rows = fillTable(table, parts); const drawn = new Map();
    for (let i = 0; i < rows * CHUNK; i += 1) { const { star: k, weight } = instanceOf(table, i); if (weight > 0) { expect(drawn.has(k)).toBe(false); drawn.set(k, weight); } }
    const want = new Map(); for (const p of parts) for (let i = 0; i < p.count; i += 1) want.set(p.first + i, i < p.kFull ? 1 : p.fade); expect(drawn.size).toBe(want.size); for (const [k, w] of want) expect(drawn.get(k)).toBe(w); expect(paddedStars(16385)).toBe(32768);
  });
});

describe('COS-V2-14 the search and the spectra', () => {
  it('a Gaia number is read with or without its catalogue, nothing else is one', () => { expect(gaiaNumberOf('Gaia DR4 5853498713190525696')).toBe('5853498713190525696'); expect(gaiaNumberOf(' 5853498713190525696 ')).toBe('5853498713190525696'); for (const v of ['Vega', 'HIP 91262', '61', '', 'Gaia DR3 5853498713190525696', '00000000']) expect(gaiaNumberOf(v)).toBeNull(); });
  it('the note of the deep red', () => { expect(DEEP_RED).toEqual({ from: 700, to: 780, note: 'measured, barely visible to the eye' }); });
  const has = ['tmp/cos-v2-14/gaia-index/gaia-index.json', 'tmp/cos-v2-14/calspec-app/calspec.json', 'tmp/cos-v2-13/star-raw/star-raw.json'].every((p) => fs.existsSync(at(p)));
  it.skipIf(!has)('on the local data: names, synonyms, HIP, a star without a name by its number; one small range each; Sirius and Vega have the spectrum of Hubble', async () => {
    const dir = (p) => new URL(`file:///${at(p).replace(/\\/g, '/')}/`); const read = [];
    const get = async (key, url, type, opt) => { const f = fileURLToPath(url); if (type === 'json') return JSON.parse(fs.readFileSync(f, 'utf8')); const m = /bytes=(\d+)-(\d+)/.exec(opt?.headers?.Range ?? ''); if (!m) { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } const n = m[2] - m[1] + 1; read.push([path.basename(f), n]); const b = Buffer.alloc(n); const fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, n, Number(m[1])); fs.closeSync(fd); return b.buffer.slice(b.byteOffset, b.byteOffset + n); };
    const s = createStarSource({ get, namesOf, urls: { assets: dir('assets/cosmos'), starRaw: dir('tmp/cos-v2-13/star-raw'), spectra: dir('tmp/cos-v2-13/spectra-app'), calspec: dir('tmp/cos-v2-14/calspec-app'), gaiaIndex: dir('tmp/cos-v2-14/gaia-index') }, levelsBuiltAt: json('tmp/cos-v2-06/index.json').builtAt, nonGaiaAt: () => ({ key: 'HIP' }), incompleteOf: () => null, today: () => new Date('2026-12-27') });
    const sirius = (await s.search('sirius'))[0]; expect(sirius.title).toBe('Sirius'); for (const q of ['Alpha Canis Majoris', 'alf CMa', 'HIP 32349']) expect((await s.search(q))[0].k).toBe(sirius.k); expect(await s.search('zzzz')).toEqual([]);
    const fd = fs.openSync(at('tmp/cos-v2-14/gaia-index/gaia-index.bin'), 'r'); const meta = json('tmp/cos-v2-14/gaia-index/gaia-index.json'); for (const i of [0, 1023, 1024, 3000000, meta.count - 1]) { const b = Buffer.alloc(12); fs.readSync(fd, b, 0, 12, i * 12); read.length = 0; expect(await s.kOfGaia(b.readBigUInt64LE(0).toString())).toBe(b.readUInt32LE(8)); expect(read).toHaveLength(1); expect(read[0][1]).toBeLessThanOrEqual(12288); expect(await s.kOfGaia((b.readBigUInt64LE(0) + 1n).toString())).toBeNull(); } fs.closeSync(fd);
    const facts = { position: [1, 0, 0], distPc: 2.6, magnitudeKnown: true, dust: { ag: 0, flags: { colourUnknown: false, outsideLaw: false, doubtful: false, nearerThanMap: false, extraCapped: false, extra: 0 } } };
    for (const name of ['Sirius', 'Vega']) { read.length = 0; const m = await s.model((await s.search(name))[0].k, facts, null); expect(m.spectrum.flux).toHaveLength(685); expect(m.sources.join(' ')).toMatch(/CALSPEC/); expect(read.filter(([f]) => f === 'calspec.bin')).toEqual([['calspec.bin', 685 * 8]]); }
  });
});

describe('COS-V2-14 shipped since COS-V2-24, and v1 as it was', () => {
  it('the new files are in the deploy archive; the page here is not indexed (the package takes the line out)', () => { for (const f of ['app/flights.js', 'app/flight-player.js', 'app/search.js', 'data/dark-cloud.json', 'engine/glide.js', 'engine/star-groups.js']) expect(isExcluded(`src/cosmos-v2/${f}`)).toBe(false); expect(isExcluded('living-cosmos-v2.html')).toBe(false); expect(text('living-cosmos-v2.html')).toContain('content="noindex"'); });
  it('v1 knows nothing of v2: v2 imports its modules, never the other way', () => { for (const f of fs.readdirSync(at('src/cosmos')).filter((x) => x.endsWith('.js'))) expect(text(`src/cosmos/${f}`)).not.toMatch(/cosmos-v2/); expect(text('living-cosmos.html')).not.toMatch(/cosmos-v2/); expect(text('src/cosmos-v2/app/flights.js')).toMatch(/from '\.\.\/\.\.\/cosmos\/cosmos-travel\.js'/); });
  it('the words on the screen', () => { const m = text('src/cosmos-v2/app/main.js'); expect(text('living-cosmos-v2.html')).toContain('Real stars, staged camera'); expect(m).toMatch(/createFlightPlayer/); expect(text('living-cosmos-v2.html')).toContain('Look back at the Sun'); });
});
