// COS-V2-18: the statistical distances and the stars with a doubtful distance: the formula, the record, the words of the panel, the counts of the data (shown + taken out + left = all), the links by Gaia number.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namesOf } from './helpers-cos-v2-names.js';
import { ORIGIN, RAW_BYTES, distanceOf, readRaw, statisticalDistance, writeRaw } from '../src/cosmos-v2/engine/star-raw.js';
import { DERIVED, DOUBTFUL_WORDS, starModel } from '../src/cosmos-v2/app/star-bands.js';
import { createStarSource } from '../src/cosmos-v2/app/star-source.js';
import { countWords, heightInterval, sumCounts } from '../src/cosmos-v2/engine/diagram.js';
import { readDistances, readPriors } from '../tools/cosmos-v2/star-distances.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const json = (p) => JSON.parse(text(p));
const PRIOR = { alpha: 0.498830423827925, beta: 3.59605242241165, L: 10 }; // the first direction of the published list
/** The same integral in the plainest way: a very fine grid of log r. */
function plainly({ parallax, error, bias, alpha, beta, L }) {
  const n = 400000; const [a, b] = [Math.log(0.5), Math.log(1e5)]; const h = (b - a) / n; const lp = new Float64Array(n + 1); let most = -Infinity; for (let i = 0; i <= n; i += 1) { const x = a + i * h; const r = Math.exp(x); lp[i] = -0.5 * ((parallax - bias - 1000 / r) / error) ** 2 + (beta + 1) * x - (r / L) ** alpha; if (lp[i] > most) most = lp[i]; }
  let all = 0; const c = lp.map((v) => { all += Math.exp(v - most); return all; }); const q = (p) => { let i = 0; while (c[i] < p * all) i += 1; return Math.exp(a + i * h); }; return [q(0.158655), q(0.5), q(0.841345)];
}

describe('COS-V2-18 the statistical distance', () => {
  it('is the integral it says, for sharp and for poor parallaxes', () => {
    for (const [parallax, error] of [[768, 0.05], [10, 0.05], [5, 0.3], [3.4, 0.4], [3.4, 0.68], [12, 2.3]]) { const v = { parallax, error, bias: -0.05, ...PRIOR }; const s = statisticalDistance(v); const p = plainly(v); [s.dist16, s.dist50, s.dist84].forEach((d, i) => expect(Math.abs(d / p[i] - 1)).toBeLessThan(2e-3)); }
  });
  it('a sharp parallax gives 1000 / (parallax − bias); a poor one is farther, with a longer far side', () => {
    const near = statisticalDistance({ parallax: 100, error: 0.02, bias: -0.04, ...PRIOR }); expect(near.dist50).toBeCloseTo(1000 / 100.04, 3); const far = statisticalDistance({ parallax: 5, error: 0.8, bias: 0, ...PRIOR }); expect(far.dist50).toBeGreaterThan(200); expect(far.dist84 - far.dist50).toBeGreaterThan(far.dist50 - far.dist16);
  });
  it('the record gives back what was written; a star not from Gaia keeps 1000 / parallax', () => {
    const f = Math.fround; const v = new DataView(new ArrayBuffer(RAW_BYTES)); const r = { ra: 1.5, dec: -2.5, parallax: 4.2, parallaxError: 0.5, g: 19.5, bpRp: 2.5, rv: null, rvError: null, v1: 304172, origin: 2, prior: { bias: f(-0.05), alpha: f(PRIOR.alpha), beta: f(PRIOR.beta), L: 10 }, colourUnsure: true, doubtful: true }; writeRaw(v, 0, r); expect(readRaw(v)).toEqual(r);
    expect(distanceOf(r)).toMatchObject({ statistical: true, dist50: statisticalDistance({ parallax: 4.2, error: 0.5, ...r.prior }).dist50 }); const hip = { ...r, origin: 3, prior: null }; writeRaw(v, 0, hip); expect(readRaw(v)).toEqual(hip); expect(distanceOf(hip)).toEqual({ dist16: 1000 / 4.7, dist50: 1000 / 4.2, dist84: 1000 / 3.7 }); expect(distanceOf({ ...hip, parallax: null })).toBe(null);
    writeRaw(v, 0, { ...r, prior: { ...r.prior, bias: null } }); expect(readRaw(v).prior.bias).toBe(null);
  });
  it('the vertical interval of the diagram is that of the distance', () => { const d = { dist16: 90, dist50: 100, dist84: 115 }; const h = heightInterval(10, d); expect(h.faint).toBeCloseTo(15 - 5 * Math.log10(90), 12); expect(h.bright).toBeCloseTo(15 - 5 * Math.log10(115), 12); expect(heightInterval(10, null)).toBe(null); });
});

const meta = json('assets/cosmos/cosmos-meta.json'); const relations = { bpRp: meta.temperature.relation, bV: meta.temperature.relationBV, citation: meta.temperature.relation.citation };
const model = (over = {}, rest = {}) => { const raw = { ra: 10, dec: 20, parallax: 5, parallaxError: 0.4, g: 19, bpRp: 2.2, rv: null, rvError: null, v1: null, origin: 0, prior: { bias: -0.05, ...PRIOR }, colourUnsure: false, doubtful: false, ...over }; const pc = distanceOf(raw).dist50; return starModel({ facts: { position: [pc, 0, 0], distPc: pc, magnitudeKnown: true, dust: { ag: 0.1, flags: { colourUnknown: false, outsideLaw: false, doubtful: false, nearerThanMap: false, extraCapped: false, extra: 0 } } }, raw, rawMeta: { origins: ORIGIN, v1: { kinds: [], moved: [], sky: [], teffSources: [], encounters: [], escape: null } }, sourceId: '123456789012345678', entry: null, nonGaia: null, v1: null, spectrum: null, spectraMeta: null, missingSpectrum: 'WHY', relations, encounters: [], escape: null, incomplete: null, today: new Date('2026-12-28T12:00:00Z'), ...rest }); };
const words = (b) => b.lines.map((l) => `${l.strong ?? ''}${l.text}`).join('\n');
describe('COS-V2-18 the panel', () => {
  it('says how the distance was worked out, with the paper, and the light left by that distance', () => {
    const m = model(); const how = m.bands.flatMap((b) => b.lines).flatMap((l) => l.how ?? []); const d = how.find((h) => h.id === 'distanceStat'); expect(d.assumptions.join(' ')).toMatch(/2612\.23146/); expect(DERIVED.distanceStat.compute(Object.fromEntries(d.inputs.map((x) => [x.key, x.value])))).toBeCloseTo(m.distance.dist50, 4); expect(m.sources.join(' ')).toMatch(/Malhan & Bailer-Jones 2026/);
    expect(how.find((h) => h.id === 'age').inputs.find((x) => x.key === 'distance').value).toBe(m.distance.dist50); expect(m.raw.find((r) => r.key === 'parallax_bias')).toMatchObject({ value: -0.05, unit: 'mas' });
  });
  it('a star taken out: the words, the measured parallax with its error, no distance anywhere', () => {
    const m = model({ doubtful: true }, { doubtful: true }); const b = m.bands.find((x) => x.id === 'distance'); expect(DOUBTFUL_WORDS).toBe('Doubtful distance: more likely false than true'); expect(words(b)).toContain(DOUBTFUL_WORDS); expect(words(b)).toMatch(/Parallax 5 ± 0\.4 mas, Gaia DR4 gaia_source/); expect(words(b)).toMatch(/not certain: of the stars marked so, about a third may be good/);
    expect(m.distance).toBe(null); expect(m.doubtful).toBe(true); expect(m.bands.map(words).join('\n')).not.toMatch(/\d\.\d+ pc|light-years|68 %|NaN|undefined/); expect(m.bands.find((x) => x.id === 'age').certainty).toBe('missing');
  });
  it('an uncertain colour: said so, and no temperature given as sure', () => { const b = model({ colourUnsure: true }).bands.find((x) => x.id === 'light'); expect(b.heading).toBe('colour uncertain'); expect(b.kelvin).toBe(null); expect(words(b)).toMatch(/Colour uncertain/); expect(model().bands.find((x) => x.id === 'light').kelvin).toBeGreaterThan(1000); });
  it('the diagram says how many of its stars have an uncertain colour', () => { const c = sumCounts([{ total: 10, kinds: [8, 0, 2, 0, 0, 0], outside: 0, unsure: 3 }, { total: 5, kinds: [5, 0, 0, 0, 0, 0], outside: 0, unsure: 1 }]); expect(countWords(c).unsure).toMatch(/^4 of the stars shown have an uncertain colour/); });
});

const has = ['tmp/cos-v2-18/distances.json', 'tmp/cos-v2-18/before/06/index.json', 'tmp/cos-v2-13/star-raw/removed.bin'].every((p) => fs.existsSync(at(p)));
const big = (p, n) => { const b = fs.readFileSync(at(p)); return new BigInt64Array(b.buffer.slice(b.byteOffset, b.byteOffset + (n === undefined ? b.length : 8 * n))); };
describe.skipIf(!has)('COS-V2-18 on the local data', () => {
  const index = has ? json('tmp/cos-v2-06/index.json') : {}; const raw = has ? json('tmp/cos-v2-13/star-raw/star-raw.json') : {}; const dir = (p) => new URL(`file:///${at(p).replace(/\\/g, '/')}/`);
  const get = async (key, url, type, opt) => { const f = fileURLToPath(url); if (type === 'json') return JSON.parse(fs.readFileSync(f, 'utf8')); const m = /bytes=(\d+)-(\d+)/.exec(opt?.headers?.Range ?? ''); if (!m) { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } const n = m[2] - m[1] + 1; const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, Number(m[1])); fs.closeSync(fd); return b.buffer.slice(b.byteOffset, b.byteOffset + n); };
  const source = createStarSource({ get, namesOf, urls: { assets: dir('assets/cosmos'), starRaw: dir('tmp/cos-v2-13/star-raw'), spectra: dir('tmp/cos-v2-13/spectra-app'), gaiaIndex: dir('tmp/cos-v2-14/gaia-index') }, levelsBuiltAt: index.builtAt, nonGaiaAt: () => null, incompleteOf: () => null, today: () => new Date('2026-12-28T12:00:00Z'), matrix: index.matrixIcrsToGalactic });
  it('the rule was applied as it was written: the class under 5 % is not within 1 % in the middle, or too many stars move', () => { const r = json('tmp/cos-v2-18/report.json'); const all = r.compare.filter((c) => c.depth === 'all'); expect(all).toHaveLength(3); expect(all.every((c) => Math.abs(c.medianPercent) < 1 && c.withinQuarter >= 0.99)).toBe(false); expect(r.keepInverse).toBe(false); });
  it('every candidate is accounted for: shown + taken out as doubtful + beyond 300 pc; none of the marked is drawn (COS-V2-19: the 54 that waited are out too)', () => {
    const D = readDistances(); const n = index.counts.stars; const ids = big('tmp/cos-v2-06/tiles-check.bin', n); const removed = new Set(big('tmp/cos-v2-13/star-raw/removed-ids.bin')); expect(removed.size).toBe(raw.removed.count); let gaia = 0; let far = 0; let gone = 0; const mine = new Set(); for (const id of ids) { if (id === 0n) continue; gaia += 1; if (removed.has(id)) gone += 1; const i = D.find(id); if (i < 0) throw new Error(`${id}`); if (D.doubtful[i] === 1) mine.add(id); if (D.med[i] > 300.0001) far += 1; } expect(gone).toBe(0); expect(n - gaia).toBe(index.nonGaia.length); expect(far).toBe(0); expect(mine.size).toBe(0); expect(removed.size).toBe(183594);
    const was = json('tmp/cos-v2-18/before/06/index.json').counts.stars; const before = big('tmp/cos-v2-18/before/06/tiles-check.bin', was); const now = new Set(ids); let same = 0; let out = 0; let beyond = 0; let lost = 0; for (const id of before) { if (id === 0n) same += 1; else if (now.has(id)) same += 1; else if (removed.has(id)) out += 1; else if (D.med[D.find(id)] > 300) beyond += 1; else lost += 1; } expect(same + out + beyond + lost).toBe(was); expect(lost).toBeLessThan(5); const entered = n - same; expect(entered).toBeGreaterThan(0); expect(raw.count).toBe(n);
  }, 60_000);
  it('the distance of the record is that of the build, by Gaia number', () => {
    const D = readDistances(); const P = readPriors(); const n = index.counts.stars; const ids = big('tmp/cos-v2-06/tiles-check.bin', n); const fd = fs.openSync(at('tmp/cos-v2-13/star-raw/star-raw.bin'), 'r'); const b = Buffer.alloc(RAW_BYTES);
    for (let k = 0; k < n; k += 9973) { if (ids[k] === 0n) continue; fs.readSync(fd, b, 0, RAW_BYTES, k * RAW_BYTES); const r = readRaw(b.buffer.slice(b.byteOffset, b.byteOffset + RAW_BYTES)); const i = D.find(ids[k]); expect(r.parallax).toBe(D.plx[i]); expect(Math.abs(distanceOf(r).dist50 / D.med[i] - 1)).toBeLessThan(1e-5); expect(r.prior.beta).toBeCloseTo(P.of(ids[k]).beta, 5); expect(r.colourUnsure).toBe(D.colour[i] === 1); } fs.closeSync(fd);
  }, 60_000);
  it('the whole light seen from the Sun is that of before the lot within 0.01 %, for every set of depths, less the three stars without a magnitude that shone as G 0 until COS-V2-19', () => { const [a, b] = ['tmp/cos-v2-18/before/map-report.json', 'tmp/cos-v2-13/map-report.json'].map(json); const none = b.counterparts.filter((c) => c.noMagnitude); expect(none).toHaveLength(3); expect((a.total.flux - b.total.flux) / (3 * 10 ** (0.4 * b.zeroPoints.g))).toBeCloseTo(1, 6); expect(b.combos).toHaveLength(8); b.combos.forEach((c, i) => { expect(c.on).toEqual(a.combos[i].on); expect(Math.abs((1 + c.flux.error) / (1 + a.combos[i].flux.error) - 1)).toBeLessThan(1e-4); }); });
  it('a star taken out is still found by its number, with its measured parallax and no distance; a star of the depth as before', async () => {
    const removed = big('tmp/cos-v2-13/star-raw/removed-ids.bin'); const D = readDistances(); for (const place of [0, 777, removed.length - 1]) { const id = String(removed[place]); const [found] = await source.search(`Gaia DR4 ${id}`); expect(found).toMatchObject({ k: null, removed: place, matched: 'doubtful distance' }); expect(await source.removedOf(id)).toEqual({ removed: place, number: id }); expect(await source.find(id)).toBe(null); const m = await source.doubtful(place, id); expect(m.distance).toBe(null); expect(m.raw.find((r) => r.key === 'parallax').value).toBe(D.plx[D.find(removed[place])]); }
    const ids = big('tmp/cos-v2-06/tiles-check.bin', index.counts.stars); for (const k of [5, 123456, index.counts.stars - 7]) { if (ids[k] === 0n) continue; expect(await source.find(String(ids[k]))).toBe(k); expect(await source.removedOf(String(ids[k]))).toBe(null); }
  });
});
