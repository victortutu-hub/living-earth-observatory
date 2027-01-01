// COS-V2-17, part 1: one rule for the colour of every star: BP-RP where Gaia's detectors do not saturate, else the B-V of Hipparcos; "temperature uncertain" where a
// colour does not tell it. The light in G stays as measured. v1 is not touched.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { temperatureOf } from '../src/cosmos-v2/app/star-bands.js';
import { COLOUR_RULE, DOUBT, colourChoice, temperatureDoubt } from '../src/cosmos-v2/engine/tiles.js';
import { STAR_COLOUR_FORMAT, colourBVOf } from '../tools/cosmos-v2/build-star-colour.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const read = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8')); const t = read('assets/cosmos/cosmos-meta.json').temperature; const relations = { bpRp: t.relation, bV: t.relationBV };
const made = at('tmp/cos-v2-17/star-colour.json'); const has = fs.existsSync(made);

describe('COS-V2-17 the rule of the colour', () => {
  it('BP-RP from G 4 on and inside the table; brighter or outside: B-V', () => {
    expect(colourChoice({ g: 4, bpRp: 0.3, bV: -0.2 })).toMatchObject({ from: 'bpRp', colour: 0.3, why: null }); expect(colourChoice({ g: 3.99, bpRp: 0.3, bV: -0.2 })).toMatchObject({ from: 'bV', colour: -0.2, why: 'bright', trusted: true });
    expect(colourChoice({ g: 8, bpRp: -0.3, bV: -0.25 })).toMatchObject({ from: 'bV', colour: -0.25, why: 'range' }); expect(colourChoice({ g: 1, bpRp: null, bV: 0.65 })).toMatchObject({ from: 'bV', trusted: true });
  });
  it('a red star keeps its BP-RP at any brightness: known by its B-V, or by a BP-RP no error could give a star that is not red', () => {
    expect(colourChoice({ g: 2, bpRp: 1.63, bV: 1.58 }).from).toBe('bpRp'); expect(colourChoice({ g: 3.1, bpRp: 3.58, bV: 1.24 }).from).toBe('bpRp'); expect(COLOUR_RULE.redBpRp - 0.5).toBeGreaterThanOrEqual(1.4);
  });
  it('without a B-V the colour stays and is said to be uncertain; nothing is made up', () => { expect(colourChoice({ g: 2, bpRp: 0.5, bV: null })).toMatchObject({ from: 'bpRp', trusted: false }); expect(colourChoice({})).toMatchObject({ from: null, colour: null }); });
  it('Saiph: no longer 7,900 K; its colour comes from B-V and no number is given as certain', () => {
    const r = temperatureOf({ raw: { g: 2.0561, bpRp: 0.2823, parallax: 3.693 }, dust: { ag: 0.115 }, absG: -5.107, entry: null, bV: -0.168, relations }); expect(r.from).toBe('bV'); expect(r.doubt).toBe('luminous'); expect(r.ordinary).toBeGreaterThan(15000);
  });
  it('the doubt: luminous, hot, too red for B-V, no distance; an ordinary star has none', () => {
    expect(temperatureDoubt({ from: 'bpRp', colour: 1, absG: DOUBT.luminousAbsG - 0.1 })).toBe('luminous'); expect(temperatureDoubt({ from: 'bV', colour: -0.1, absG: -0.7 })).toBe('hot'); expect(temperatureDoubt({ from: 'bV', colour: 1.6, absG: 1 })).toBe('red'); expect(temperatureDoubt({ from: 'bpRp', colour: 0.8, absG: null })).toBe('distance'); expect(temperatureDoubt({ from: 'bpRp', colour: 0.8, absG: 4.7 })).toBe(null);
  });
  it('the list of the build gives each star its cube and number', () => {
    const index = { builtAt: 'x', blocks: [{ count: 3 }, { count: 5 }] }; const s = { from: 'bV', bV: 0.1, hip: 7 }; expect(colourBVOf(index, { format: STAR_COLOUR_FORMAT, levelsBuiltAt: 'x', stars: [{ ...s, k: 2 }, { ...s, k: 3 }, { ...s, k: null }, { ...s, k: 1, from: 'bpRp' }] })).toEqual([[0, 2, 0.1, 7], [1, 0, 0.1, 7]]);
    expect(() => colourBVOf(index, { format: STAR_COLOUR_FORMAT, levelsBuiltAt: 'y', stars: [] })).toThrow();
  });
  it.runIf(has)('the built list: every star follows the rule, none is left with a colour that is not to be trusted but the two that are one of a pair', () => {
    const m = read('tmp/cos-v2-17/star-colour.json'); expect(m.rule).toEqual(JSON.parse(JSON.stringify(COLOUR_RULE))); for (const s of m.stars) expect(colourChoice(s).from).toBe(s.from); expect(m.counts.untrusted).toBe(0); expect(m.counts.brightWithoutHipparcos).toBe(2); expect(m.stars.find((s) => s.hip === 27366)).toMatchObject({ from: 'bV', why: 'bright' });
  });
  it('of v1 only what COS-V2-17b asks for changed since the last commit of COS-V2-16b: four modules and one new file; its page and its other data did not', () => {
    const diff = execFileSync('git', ['diff', '--name-only', 'd52322f', '--', 'src/cosmos', 'assets/cosmos'], { cwd: ROOT, encoding: 'utf8' }); /* COS-V2-26: the page of v1 has another name */ expect(execFileSync('git', ['show', 'd52322f:living-cosmos.html'], { cwd: ROOT, encoding: 'utf8' })).toBe(fs.readFileSync(path.join(ROOT, 'living-cosmos-v1.html'), 'utf8').replace(/\r\n/g, '\n')); expect(diff.trim().split('\n').filter((f) => f !== 'assets/cosmos/cosmos-star-colour.json')).toEqual(['src/cosmos/cosmos-app.js', 'src/cosmos/cosmos-colour.js', 'src/cosmos/cosmos-data.js', 'src/cosmos/cosmos-star.js']);
  });
});
