// COS-V2-16: "How was this computed?": what the panel explains is what it shows. The inputs are taken as they are WRITTEN in the panel, the value is worked out
// again from them, and it must be the value written, to its last figure. Measured values say so, with their source.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namesOf } from './helpers-cos-v2-names.js';
import { DERIVED, MEASURED, PC_PER_YEAR, inputWords, readInput, starModel } from '../src/cosmos-v2/app/star-bands.js';
import { createStarSource } from '../src/cosmos-v2/app/star-source.js';
import { ORIGIN } from '../src/cosmos-v2/engine/star-raw.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const json = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8')); const meta = json('assets/cosmos/cosmos-meta.json');
const relations = { bpRp: meta.temperature.relation, bV: meta.temperature.relationBV, citation: meta.temperature.relation.citation }; const TODAY = new Date('2026-12-28T12:00:00Z');
const V1 = { kinds: ['Gaia DR4', 'no radial velocity measured', 'Hipparcos proper motion, XHIP radial velocity'], moved: [0, 2], sky: [1], teffSources: ['none', 'Gaia DR4 teff'], encounters: [], escape: null }; const NO = { colourUnknown: false, outsideLaw: false, doubtful: false, nearerThanMap: false, extraCapped: false, extra: 0 };
const M = [[-0.0548755604162154, -0.873437090234885, -0.4838350155487132], [0.4941094278755837, -0.4448296299600112, 0.7469822444972189], [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]];
const model = ({ raw = {}, ...over } = {}) => starModel({ facts: { position: [12, -9, 13.2], distPc: Math.hypot(12, -9, 13.2), magnitudeKnown: true, dust: { ag: 0.1342, flags: NO } }, rawMeta: { origins: ORIGIN, v1: V1 }, sourceId: '1', entry: { i: 7, name: 'T', aliases: [], nameSource: 'S', planets: [] }, nonGaia: null, v1: { velocity: [3.25, -4.5, 12.125], speedError: 0.2, teff: null, kind: 0, teffSource: 0, teffConflict: false }, spectrum: null, spectraMeta: null, missingSpectrum: 'x', relations, encounters: [], escape: null, incomplete: null, today: TODAY, matrix: M, sun: meta.sun, ...over, raw: { ra: 10, dec: 20, parallax: 49.8765, parallaxError: 0.4321, g: 10.123, bpRp: 1.2345, rv: null, rvError: null, v1: 7, origin: 0, ...raw } });
const line = (l) => `${l.strong ?? ''}${l.text}`; const explained = (m) => m.bands.flatMap((b) => b.lines.flatMap((l) => (l.how ?? []).map((h) => ({ band: b.id, line: line(l), h }))));
/** Works the value out again from the inputs as they are written, and compares the words. */
function check(m) {
  const all = explained(m);
  for (const { line: shown, h } of all) {
    const again = DERIVED[h.id].compute(Object.fromEntries(h.inputs.map((x) => [x.key, readInput(inputWords(x.value))]))); const a = [again].flat(); [h.value].flat().forEach((v, i) => { if (v === null) expect(a[i]).toBeNull(); else expect(Math.abs(a[i] - v)).toBeLessThanOrEqual(Math.max(1e-6, 1e-7 * Math.abs(v))); });
    const words = ['distance', 'distanceStat'].includes(h.id) ? again.toFixed((h.text.split('.')[1] ?? '').replace(/\D/g, '').length).concat(' pc') : DERIVED[h.id].format(again); expect(words).toBe(h.text); // what the explanation says ...
    const core = h.id === 'interval' ? h.text.replace(/ pc$/, '') : h.id === 'encounter' ? h.text.split(' pc')[0] : h.text; expect(shown).toContain(core); // ... is what the line shows
    for (const x of h.inputs) { expect(Number.isFinite(x.value)).toBe(true); expect(x.source.length).toBeGreaterThan(3); expect(x.label.length).toBeGreaterThan(3); } expect(h.formula.length).toBeGreaterThan(5); expect(h.assumptions.length).toBeGreaterThan(0); expect(JSON.stringify(h)).not.toMatch(/undefined|NaN/);
  }
  return [...new Set(all.map((x) => x.h.id))].sort();
}
describe('COS-V2-16 how it was computed', () => {
  it('every computed value of the panel, worked out again from the inputs it shows, is the value it shows', () => {
    const e = { i: 7, key: 'x', label: 'X', pc: 9, years: 9, sampled: { draws: 20000, pc: [1, 2, 3], years: [1, 2, 3] }, published: null };
    expect(check(model({ encounters: [e] }))).toEqual(['age', 'distance', 'dust', 'encounter', 'interval', 'radial', 'speed', 'sun', 'temperature']);
    expect(check(model({ v1: { velocity: [0, 3, 4], speedError: 0.1, teff: null, kind: 1, teffSource: 0, teffConflict: false } }))).toContain('skySpeed');
    expect(check(model({ raw: { bpRp: null }, nonGaia: { sourceName: 'Hipparcos (van Leeuwen 2007)', bV: 0.65 } }))).toEqual(expect.arrayContaining(['dustKept', 'temperature'])); expect(check(model({ raw: { parallax: 0.12, parallaxError: 14.62 } }))).toEqual(expect.arrayContaining(['age', 'interval']));
    for (const [p, err, c, ag] of [[768.0238494578335, 0.0102, 3.8098, 0.000248], [3.3, 0.6, 0.02, 1.9], [130.23, 0.36, 2.71, 0.4], [10, 0.01, 0.817, 0]]) check(model({ raw: { parallax: p, parallaxError: err, bpRp: c }, facts: { position: [1, 0, 0], distPc: 1, magnitudeKnown: true, dust: { ag, flags: NO } } }));
  });
  it('a measured value says so, with its source, and has no explanation', () => {
    const m = model({ raw: { rv: -12.34, rvError: 0.4 } }); const lines = m.bands.flatMap((b) => b.lines); const p = lines.find((l) => /^Parallax/.test(l.text)); expect(p).toMatchObject({ measured: MEASURED }); expect(p.how).toBeUndefined(); expect(p.text).toMatch(/Gaia DR4 gaia_source/); const r = lines.find((l) => /Coming nearer/.test(l.strong ?? '')); expect(r.measured).toMatch(/measured, not computed/); expect(r.text).toMatch(/measured by Gaia/); expect(r.how.map((h) => h.id)).toEqual(['speed']);
  });
  it('the interval of an approach is said as it was made: 5 % to 95 % of the draws', () => {
    expect(fs.readFileSync(at('tools/build-cosmos.mjs'), 'utf8')).toMatch(/pc: \[q\(d, 0\.05\), q\(d, 0\.5\), q\(d, 0\.95\)\]/); const e = { i: 7, key: 'x', label: 'X', pc: 9, years: 9, sampled: { draws: 20000, pc: [1, 2, 3], years: [1, 2, 3] }, published: null }; const t = model({ encounters: [e] }).bands.find((b) => b.id === 'motion').lines.map(line).join(' '); expect(t).toMatch(/90 % interval: 1\.000–3\.000 pc/); expect(t).not.toMatch(/68 %/);
  });
  it('the unit of the motion is that of the build', () => { expect(PC_PER_YEAR / (31557600 / ((648000 / Math.PI) * 149597870.7))).toBeCloseTo(1, 10); });
  it('the panel only draws them: no formula of its own', () => { const p = fs.readFileSync(at('src/cosmos-v2/app/star-panel.js'), 'utf8'); expect(p).toContain('How was this computed?'); expect(p).not.toMatch(/relationTeff|intrinsicOf|DERIVED/); });
});
const has = ['tmp/cos-v2-13/star-raw/star-raw.json', 'tmp/cos-v2-13/spectra-app/spectra.json', 'tmp/cos-v2-06/index.json'].every((p) => fs.existsSync(at(p)));
describe.skipIf(!has)('COS-V2-16 on the local data', () => {
  const dir = (p) => new URL(`file:///${at(p).replace(/\\/g, '/')}/`); const get = async (key, url, type, opt) => { const f = fileURLToPath(url); if (type === 'json') return JSON.parse(fs.readFileSync(f, 'utf8')); const m = /bytes=(\d+)-(\d+)/.exec(opt?.headers?.Range ?? ''); const n = m[2] - m[1] + 1; const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, Number(m[1])); fs.closeSync(fd); return b.buffer.slice(b.byteOffset, b.byteOffset + n); };
  const index = has ? json('tmp/cos-v2-06/index.json') : {}; const source = createStarSource({ get, namesOf, urls: { assets: dir('assets/cosmos'), starRaw: dir('tmp/cos-v2-13/star-raw'), spectra: dir('tmp/cos-v2-13/spectra-app') }, levelsBuiltAt: index.builtAt, nonGaiaAt: () => null, incompleteOf: () => null, today: () => TODAY, matrix: index.matrixIcrsToGalactic });
  it.each([['Proxima Centauri', 'alphaCentauri'], ['Gliese 710', 'gliese710'], ['Vega', null], ['Barnard\'s Star', null]])('%s: every explanation gives the value of its panel, the approach that of the build', async (name, key) => {
    const k = await source.find(name); const m = await source.model(k, { position: [1, 0, 0], distPc: 1, magnitudeKnown: true, dust: { ag: 0.01, flags: NO } }, null); check(m); if (!key) return; const { rawMeta } = await source.ready(); const e = rawMeta.v1.encounters.find((x) => x.key === key); const h = explained(m).find((x) => x.h.id === 'encounter').h; expect(h.value[0] / e.pc).toBeCloseTo(1, 5); expect(h.value[1] / e.years).toBeCloseTo(1, 5);
  });
});
