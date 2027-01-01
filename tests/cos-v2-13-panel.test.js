// COS-V2-13: the panel "the star as a prism": every value comes from the data given, each band has its certainty, a band without data says
// why; the raw values and the JSON; the spectrum and its colours. On synthetic data always; on the local data (tmp/) when they are built.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namesOf } from './helpers-cos-v2-names.js';
import { distanceOf, encounterOf, lightAge, rawJson, starModel } from '../src/cosmos-v2/app/star-bands.js';
import { createStarSource } from '../src/cosmos-v2/app/star-source.js';
import { ORIGIN, RAW_BYTES, V1_BYTES, readRaw, readV1, writeRaw, writeV1 } from '../src/cosmos-v2/engine/star-raw.js';
import { blackBodyCurve, gridOf, matching, planck, readSpectrum, regionOf, wavelengthColour } from '../src/cosmos-v2/engine/spectrum.js';
import { blackBodyXy } from '../src/cosmos/cosmos-colour.js';
import { relationTeff } from '../src/cosmos/cosmos-data.js';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const json = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8'));
const meta = json('assets/cosmos/cosmos-meta.json'); const relations = { bpRp: meta.temperature.relation, bV: meta.temperature.relationBV, citation: meta.temperature.relation.citation };
const V1 = { kinds: ['Gaia DR4', 'Gaia DR4 proper motion only', 'Hipparcos proper motion, XHIP radial velocity', 'none'], moved: [0, 2], sky: [1], teffSources: ['none', 'Gaia DR4 teff'], encounters: [], escape: null };
const spectraMeta = { release: 'Gaia DR4', units: 'W m^-2 nm^-1', citation: 'C', calibration: 'cal', nm: { from: 336, step: 1, count: 685 } };
const NO_FLAGS = { colourUnknown: false, outsideLaw: false, doubtful: false, nearerThanMap: false, extraCapped: false, extra: 0 };
const TODAY = new Date('2026-12-27T12:00:00Z');
function input(over = {}) {
  const raw = { ra: 10, dec: 20, parallax: 50, parallaxError: 0.5, g: 10, bpRp: 1.2, rv: -12.34, rvError: 0.4, v1: 7, origin: 0, ...over.raw };
  return { facts: { position: [20, 0, 0], distPc: 20, magnitudeKnown: raw.g !== null, dust: { ag: 0.1, flags: NO_FLAGS }, ...over.facts }, rawMeta: { origins: ORIGIN, v1: V1 }, sourceId: '123456789012345678', entry: { i: 7, name: 'Test A', kind: 'host', aliases: ['HIP 4242'], nameSource: 'S', hostMatch: 'gaiaDr4', planets: [{ name: 'Test A b', method: 'Transit', year: 2019, periodDays: 3.21, radiusEarth: 1.5, massEarth: null, massKind: null }] },
    nonGaia: null, v1: { velocity: [3, 4, 12], speedError: 0.2, teff: 5011, kind: 0, teffSource: 1, teffConflict: false }, spectrum: null, spectraMeta, missingSpectrum: 'WHY NOT', relations, encounters: [], escape: null, incomplete: null, today: TODAY, ...over.rest, raw };
}
const band = (m, id) => m.bands.find((b) => b.id === id); const text = (b) => b.lines.map((l) => `${l.strong ?? ''}${l.text}`).join('\n');

describe('COS-V2-13 the bands', () => {
  it('there are always six, in the same order, each with a certainty and at least one sentence, even with no data at all', () => {
    const none = starModel(input({ raw: { parallax: null, parallaxError: null, g: null, bpRp: null, rv: null, rvError: null, v1: null, origin: 0 }, facts: { dust: null }, rest: { entry: null, v1: null, sourceId: null } }));
    for (const m of [starModel(input()), none]) { expect(m.bands.map((b) => b.id)).toEqual(['light', 'distance', 'age', 'dust', 'motion', 'planets']); for (const b of m.bands) { expect(['measured', 'computed', 'predicted', 'reported', 'missing']).toContain(b.certainty); expect(b.lines.length).toBeGreaterThan(0); expect(text(b)).not.toMatch(/undefined|NaN|null/); } }
    for (const b of none.bands) expect([b.id, b.certainty]).toEqual([b.id, 'missing']);
    expect(text(band(none, 'light'))).toMatch(/no colour of this star is in the data/); expect(text(band(none, 'motion'))).toMatch(/do not know whether it is coming nearer or moving away/); expect(text(band(none, 'planets'))).toMatch(/reach 100 pc; this star is farther/);
  });
  it('the values follow the data: another number in, another number out', () => {
    const a = starModel(input()); const b = starModel(input({ raw: { parallax: 25, parallaxError: 0.25, bpRp: 2, rv: 55.5 }, facts: { dust: { ag: 0.3, flags: NO_FLAGS } } }));
    expect(text(band(a, 'distance'))).toMatch(/^20\.\d* pc \(68 % interval: 19\.8\d*–20\.2\d* pc\) · 65\.23 light-years\nParallax 50 ± 0\.5 mas, Gaia DR4 gaia_source\.$/); expect(text(band(b, 'distance'))).toMatch(/^40\.\d* pc/);
    expect(text(band(a, 'motion'))).toMatch(/Coming nearer at 12\.3 km\/s \(± 0\.40, measured by Gaia\)\. Through space, relative to the Sun: 13\.0 km\/s/); expect(text(band(b, 'motion'))).toMatch(/Moving away at 55\.5 km\/s/);
    expect(text(band(a, 'dust'))).toMatch(/A_G = 0\.10 mag/); expect(text(band(b, 'dust'))).toMatch(/A_G = 0\.30 mag/); expect(text(band(a, 'planets'))).toMatch(/Test A b · Transit · 2019 · 3\.21 days/);
    for (const [m, id] of [[a, 'light'], [b, 'light']]) { const t = m.temperature; expect(t.kelvin).toBe(relationTeff(relations.bpRp.points, t.corrected)); expect(text(band(m, id))).toContain(`${(Math.round(t.kelvin / 10) * 10).toLocaleString('en-US')} K`); }
  });
  it('the colour behind the temperature is corrected for the dust and the panel says so; the estimate of Gaia is labelled, and unreliable for a cool star', () => {
    const m = starModel(input()); expect(m.temperature.corrected).toBeLessThan(m.temperature.colour); expect(text(band(m, 'light'))).toMatch(/BP−RP 1\.200, 1\.1\d\d once the dust is taken away/); expect(text(band(m, 'light'))).toMatch(/Gaia’s own estimate: 5,011 K\./);
    const cool = starModel(input({ raw: { bpRp: 3.2 } })); expect(cool.temperature.kelvin).toBeLessThan(4000); expect(text(band(cool, 'light'))).toMatch(/Gaia’s own estimate: 5,011 K \(unreliable for a star this cool\)/);
    expect(text(band(starModel(input({ facts: { dust: null } })), 'light'))).toMatch(/not corrected for dust/);
  });
  it('light: measured only with a measured spectrum; without one it is computed and says why', () => {
    const no = band(starModel(input()), 'light'); expect(no.certainty).toBe('computed'); expect(text(no)).toMatch(/No measured spectrum here: WHY NOT\./); expect(no.spectrum).toBeNull();
    const yes = band(starModel(input({ rest: { spectrum: { flux: new Float32Array(685).fill(1), error: new Float32Array(685).fill(0.1) } } })), 'light'); expect(yes.certainty).toBe('measured'); expect(text(yes)).toMatch(/measured by Gaia \(Gaia DR4\).*black body at .* computed, with the same total light/);
  });
  it('the age of the light: from the date of today, with an interval only when it is wider than a year', () => {
    const near = lightAge(distanceOf({ parallax: 768.0238, parallaxError: 0.01 }), TODAY); expect(near).toMatchObject({ year: 2022, from: null, to: null }); expect(lightAge(distanceOf({ parallax: 768.0238, parallaxError: 0.01 }), new Date('2031-06-01')).year).toBe(2027);
    const far = lightAge(distanceOf({ parallax: 10.91, parallaxError: 1.22 }), TODAY); expect(far.from).toBeLessThan(far.year); expect(far.to).toBeGreaterThan(far.year);
  });
  it('motion: predicted for a star with a computed encounter; without a radial velocity it says so', () => {
    const e = { i: 7, key: 'x', label: 'X', pc: 0.05, years: 1.3e6, sampled: { pc: [0.04, 0.05, 0.06] }, published: null }; const m = band(starModel(input({ rest: { encounters: [e] } })), 'motion'); expect(m.certainty).toBe('predicted'); expect(text(m)).toMatch(/Within 0\.050 pc of the Sun in about 1\.30 million years/);
    expect(encounterOf({ i: 1, name: 'alf Cen A' }, [{ ...e, i: 99, key: 'alphaCentauri' }])).toMatchObject({ own: false });
    const still = band(starModel(input({ raw: { rv: null, rvError: null }, rest: { v1: { velocity: [0, 3, 4], speedError: 0.1, teff: null, kind: 1, teffSource: 0, teffConflict: false } } })), 'motion'); expect(text(still)).toMatch(/do not know whether it is coming nearer or moving away/); expect(text(still)).toMatch(/Across the sky it moves at 5\.0 km\/s/);
  });
  it('raw data: every value with its unit, error and source, a missing one as null; the JSON is the same data', () => {
    const m = starModel(input()); const by = Object.fromEntries(m.raw.map((r) => [r.key, r])); expect(by.parallax).toMatchObject({ value: 50, error: 0.5, unit: 'mas', source: 'Gaia DR4 gaia_source' }); expect(by.source_id.value).toBe('123456789012345678'); expect(by.hip.value).toBe(4242); expect(by.v.value).toBeNull(); expect(by.radial_velocity).toMatchObject({ value: -12.34, error: 0.4, unit: 'km/s' });
    for (const r of m.raw) { expect(typeof r.source).toBe('string'); expect(r.source.length).toBeGreaterThan(0); }
    const j = JSON.parse(rawJson(m, { today: TODAY })); expect(j.readOn).toBe('2026-12-27'); for (const r of m.raw) expect(j.values[r.key]).toEqual({ value: r.value, error: r.error, unit: r.unit, source: r.source }); expect(j.planets).toEqual(m.planets); expect(j.spectrum).toBeNull();
  });
  it('no figure of a star is written in the code of the panel', () => { for (const f of ['star-bands', 'star-panel', 'star-source']) expect(fs.readFileSync(at(`src/cosmos-v2/app/${f}.js`), 'utf8')).not.toMatch(/Proxima|Sirius|768\.0|1\.302|2,?837|2900 K/); });
});

describe('COS-V2-13 the records', () => {
  it('come back as written, a value not published as null', () => {
    const v = new DataView(new ArrayBuffer(RAW_BYTES * 2)); const r = { ra: 217.38888872823364, dec: -62.67575450923386, parallax: 768.0238494578335, parallaxError: 0.5, g: 9.5, bpRp: null, rv: null, rvError: null, v1: 0, origin: 3, prior: null, colourUnsure: false, doubtful: false }; writeRaw(v, RAW_BYTES, r); expect(readRaw(v, RAW_BYTES)).toEqual(r); writeRaw(v, 0, { ...r, v1: null, origin: 0 }); expect(readRaw(v, 0)).toEqual({ ...r, v1: null, origin: 0 });
    const w = new DataView(new ArrayBuffer(V1_BYTES)); const q = { velocity: [1, -2, 3.5], speedError: null, teff: null, kind: 4, teffSource: 2, teffConflict: true }; writeV1(w, 0, q); expect(readV1(w)).toEqual(q);
  });
});

describe('COS-V2-13 the spectrum', () => {
  it('no colour outside the visible light: null, with its region named; inside it the known order', () => {
    for (const l of [336, 379, 781, 1020]) expect(wavelengthColour(l)).toBeNull(); expect([336, 550, 1020].map(regionOf)).toEqual(['ultraviolet', 'visible', 'near-infrared']);
    const [b, g, r] = [450, 530, 630].map(wavelengthColour); expect(Math.max(...b)).toBe(b[2]); expect(Math.max(...g)).toBe(g[1]); expect(Math.max(...r)).toBe(r[0]); expect(Math.max(...wavelengthColour(770))).toBeLessThan(20);
  });
  it('the colour functions are those of the stars: the same colour of a black body as cosmos-colour.js', () => {
    for (const t of [3000, 5772, 10000]) { let X = 0; let Y = 0; let Z = 0; for (let l = 380; l <= 780; l += 1) { const p = planck(l, t); const [x, y, z] = matching(l); X += p * x; Y += p * y; Z += p * z; } const s = X + Y + Z; const xy = blackBodyXy(t); const [x, y] = Array.isArray(xy) ? xy : [xy.x, xy.y]; expect(X / s).toBeCloseTo(x, 3); expect(Y / s).toBeCloseTo(y, 3); }
  });
  it('the black body: its peak by the law of Wien, and as much light as the measured spectrum', () => {
    const nm = gridOf(spectraMeta.nm); const c = blackBodyCurve(nm, 5000); expect(nm[c.indexOf(Math.max(...c))]).toBeCloseTo(2.897771955e6 / 5000, -0.5); const flux = nm.map((l) => 1e-15 * (1 + Math.sin(l / 40))); const s = blackBodyCurve(nm, 5000, flux); const sum = (a) => a.reduce((x, y) => x + y, 0); expect(sum(s) / sum(flux)).toBeCloseTo(1, 9);
    const buf = Float32Array.from([1, 2, 3, 0.1, 0.2, 0.3]).buffer; expect(Array.from(readSpectrum(buf, 3).flux)).toEqual([1, 2, 3]); expect(() => readSpectrum(buf, 4)).toThrow(/bytes/);
  });
});

const has = ['tmp/cos-v2-13/star-raw/star-raw.json', 'tmp/cos-v2-13/spectra-app/spectra.json', 'tmp/cos-v2-06/index.json'].every((p) => fs.existsSync(at(p)));
describe.skipIf(!has)('COS-V2-13 on the local data', () => {
  const dir = (p) => new URL(`file:///${at(p).replace(/\\/g, '/')}/`);
  const get = async (key, url, type, opt) => { const f = fileURLToPath(url); if (type === 'json') return JSON.parse(fs.readFileSync(f, 'utf8')); const m = /bytes=(\d+)-(\d+)/.exec(opt?.headers?.Range ?? ''); if (!m) { const all = fs.readFileSync(f); return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength); } const n = m[2] - m[1] + 1; const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, Number(m[1])); fs.closeSync(fd); return b.buffer.slice(b.byteOffset, b.byteOffset + n); };
  const source = createStarSource({ get, namesOf, urls: { assets: dir('assets/cosmos'), starRaw: dir('tmp/cos-v2-13/star-raw'), spectra: dir('tmp/cos-v2-13/spectra-app'), gaiaIndex: dir('tmp/cos-v2-14/gaia-index') }, levelsBuiltAt: has ? json('tmp/cos-v2-06/index.json').builtAt : '', nonGaiaAt: () => null, incompleteOf: () => null, today: () => TODAY });
  it('Proxima: its values are those of the assets of v1, its spectrum is there, its encounter and its planets too', async () => {
    const k = await source.find('Proxima Centauri'); expect(k).toBe(await source.find('Gaia DR4 5853498713190525696')); const m = await source.model(k, { position: [1, 0, 0], distPc: 1, magnitudeKnown: true, dust: { ag: 0, flags: NO_FLAGS } }, '5853498713190525696');
    const names = json('assets/cosmos/cosmos-names.json'); const e = [...names.entries, ...names.supplement.entries].find((x) => (x.name === 'Proxima Centauri') || (x.aliases ?? []).includes('Proxima Centauri') || x.gaiaDr4 === '5853498713190525696'); expect(m.planets).toEqual(e.planets);
    expect(m.bands.map((b) => b.certainty)).toEqual(['measured', 'measured', 'computed', 'computed', 'predicted', 'reported']); expect(m.spectrum.flux).toHaveLength(685); const [p, bias] = ['parallax', 'parallax_bias'].map((key) => m.raw.find((r) => r.key === key).value); expect(m.distance.statistical).toBe(true); expect(m.distance.dist50).toBeCloseTo(1000 / (p - (bias ?? 0)), 5); // COS-V2-18: so sharp a parallax leaves only its bias to correct
  });
  it('a star that is not there is not found; the spectra asked and not published are counted', async () => { expect(await source.find('Nobody')).toBeNull(); const s = json('tmp/cos-v2-13/spectra-app/spectra.json'); expect(s.asked.length).toBeLessThanOrEqual(2500); expect(Object.keys(s.stars).length).toBe(s.count); expect(fs.statSync(at('tmp/cos-v2-13/spectra-app/spectra.bin')).size).toBe(s.count * s.recordBytes); });
});
describe('COS-V2-13 shipped since COS-V2-24', () => { it('the new files are in the deploy archive', () => { for (const f of ['app/opening.js', 'app/star-bands.js', 'app/star-panel.js', 'app/star-source.js', 'app/tier-sheet.js', 'data/tier-facts.json', 'engine/smooth.js', 'engine/spectrum.js', 'engine/star-raw.js']) expect(isExcluded(`src/cosmos-v2/${f}`)).toBe(false); }); });
