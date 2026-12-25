// COS-01b: the bright stars completed from Hipparcos, and the stars without a colour.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCosmosData, relationTeff } from '../src/cosmos/cosmos-data.js';
import { addHipparcos, gFromV, hipCandidates, readVizier } from '../tools/build-cosmos.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const asset = (name) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', name));
const meta = JSON.parse(asset('cosmos-meta.json'));
const names = JSON.parse(asset('cosmos-names.json'));
const full = createCosmosData(meta, asset('stars-100pc.bin'), names);
const stars = Array.from({ length: full.starCount() }, (_, i) => full.starAt(i));
const LEEUWEN = 'Hipparcos (van Leeuwen 2007)';
const KERVELLA = 'Kervella et al. 2016';

describe('COS-01b: the 92 bright stars', () => {
  it('each one has parallax, magnitude, colour and a Hipparcos source, or is reported with the reason', () => {
    const h = meta.hipparcos;
    const placed = stars.map((s, i) => ({ ...s, i })).filter((s) => s.source !== 'Gaia DR4');
    expect(h.stars).toBe(92);
    // COS-DUP-01: a star of the list that is one star with a Gaia star whose record is kept (theta1 Eri) is not placed as Hipparcos.
    const asGaia = meta.sameStar.pairs.filter((p) => p.keep === 'gaia').length; expect(asGaia).toBe(1);
    expect(placed.length + h.excluded.length + asGaia).toBe(92);
    const whole = placed.filter((s) => s.source !== 'GCNS missing list' && s.gMag !== null && s.dist16 !== null && s.dist84 !== null && s.colorSource === 'bV');
    expect(whole.length).toBe(h.complete);
    expect(h.complete + h.excluded.length + h.incomplete.length + asGaia).toBe(92);
    for (const x of h.excluded) { expect(x.parallaxMas).toBeLessThan(10); expect(x.reason).toContain('beyond 100 pc'); expect(full.byName(x.name.slice(2))).toBeNull(); }
    for (const x of h.incomplete) { expect(x.missing.length).toBeGreaterThan(0); expect(x.reason.length).toBeGreaterThan(20); expect(full.byName(x.name.slice(2))).not.toBeNull(); }
    expect(h.parallaxEqualToTheList).toBe(76); // every star whose list parallax cites van Leeuwen 2007 has that very value under its HIP number
  });

  it('Sirius is the brightest star of the set seen from the Sun', () => {
    const order = stars.map((s, i) => [s.gMag, i]).filter(([g]) => g !== null).sort((a, b) => a[0] - b[0]);
    expect(order[0][1]).toBe(full.byName('Sirius'));
    expect(order[1][1]).toBe(full.byName('Canopus'));
  });

  it('the control stars have the Hipparcos values', () => {
    // [parallax mas, error, V, B-V, V-I], read from VizieR I/311 and I/239 on 2026-12-20; the parallax of Alpha Centauri from Kervella et al. 2016.
    const control = { Sirius: [379.21, 1.58, -1.44, 0.009, -0.02, LEEUWEN], Vega: [130.23, 0.36, 0.03, -0.001, -0.01, LEEUWEN], Arcturus: [88.83, 0.54, -0.05, 1.239, 1.22, LEEUWEN], Canopus: [10.55, 0.56, -0.62, 0.164, 0.23, LEEUWEN], 'Rigil Kentaurus': [747.17, 0.61, -0.01, 0.71, 0.69, KERVELLA], Toliman: [747.17, 0.61, 1.35, 0.9, 0.88, KERVELLA] };
    for (const [name, [plx, e, v, bV, vI, source]] of Object.entries(control)) {
      const i = full.byName(name); const s = stars[i]; const entry = names.entries.find((x) => x.i === i);
      expect(entry, name).toMatchObject({ vMag: v, bV, vI });
      expect(s).toMatchObject({ source, colorSource: 'bV', bpRp: null, teffConflict: false });
      expect(Math.abs((s.dist50 * plx) / 1000 - 1)).toBeLessThan(1e-6);
      expect(Math.abs((1 / s.dist16 - 1 / s.dist84) / ((2 * e) / 1000) - 1)).toBeLessThan(0.02); // the error is stored within 2 %
      expect(Math.abs(s.gMag - gFromV(v, vI))).toBeLessThan(0.0006);
      expect(Math.abs(s.colorTeff - relationTeff(meta.temperature.relationBV.points, bV))).toBeLessThan(0.6); // stored to 1 K
    }
  });

  it('Alpha Centauri A and B are at the distance of Kervella et al. 2016 (within its published error), farther than Proxima', () => {
    const [a, b, p] = ['Rigil Kentaurus', 'Toliman', 'Proxima Centauri'].map((n) => stars[full.byName(n)]);
    for (const s of [a, b]) { expect(Math.abs(1000 / s.dist50 - 747.17)).toBeLessThan(0.61); expect(s.source).toBe(KERVELLA); expect(s.dist50).toBeGreaterThan(p.dist50); }
    expect(a.dist50).toBe(b.dist50);
    expect(meta.hipparcos.failedSolutions.stars.map((s) => [s.hip, s.newReduction.F2])).toEqual([['71683', 99], ['71681', 99]]);
  });
});

describe('COS-01b: colour', () => {
  it('a star with colorSource none or outside-relation has no colour; every other one has', () => {
    const count = { none: 0, bpRp: 0, bV: 0, 'outside-relation': 0 };
    const [lo, hi] = meta.temperature.relation.rangeBpRp; let bad = 0;
    for (const s of stars) {
      count[s.colorSource] += 1;
      if ((s.colorTeff === null) !== ['none', 'outside-relation'].includes(s.colorSource)) bad += 1;
      if (s.source === 'Gaia DR4' && (s.colorSource === 'bpRp') !== (s.bpRp !== null && s.bpRp >= lo && s.bpRp <= hi)) bad += 1;
    }
    expect(bad).toBe(0);
    expect(count).toEqual(meta.counts.colorSource);
  });

  it('the colour comes from the colour index, not from the Gaia temperature (61 Cyg A)', () => {
    const s = stars[full.byName('61 Cyg A')];
    expect(s.teffConflict).toBe(true);
    expect(s.teff).toBeGreaterThan(6000);
    expect(s.colorTeff).toBeGreaterThan(4300);
    expect(s.colorTeff).toBeLessThan(4600);
  });

  it('a relation gives nothing outside its rows', () => {
    const rows = [[0, 9000], [1, 5000]];
    expect([relationTeff(rows, 0.5), relationTeff(rows, 0), relationTeff(rows, 1), relationTeff(rows, -0.01), relationTeff(rows, 1.01), relationTeff(rows, null)]).toEqual([7000, 9000, 5000, null, null, null]);
  });

  it('G from V and V-I uses the DR4 coefficients, only inside the published range', () => {
    expect(gFromV(5, 1)).toBeCloseTo(5 - 0.00408 - 0.01065 - 0.29455 + 0.06793 - 0.00799, 10);
    expect([gFromV(5, -0.31), gFromV(5, 4.01), gFromV(6.47, 5.71)]).toEqual([null, null, null]);
  });
});

describe('COS-01b: matching', () => {
  const index = [['1', 'alf', '9', 'CMa'], ['2', 'alf01', '', 'Cru'], ['', 'alf02', '', 'Cru'], ['3', 'the', '', 'Sco'], ['4', 'alf', '', 'Cen'], ['5', 'alf', '', 'Cen'], ['6', 'mu.', '61', 'Ori'], ['', 'gam02', '41', 'Leo']].map(([HIP, Bayer, Fl, Cst]) => ({ HIP, Bayer, Fl, Cst }));
  const star = (mainId, parallax, bibcode = 'x') => ({ mainId, parallax, bibcode });
  const row = (HIP, Plx, F2 = '1.00') => ({ HIP, Plx, e_Plx: '0.50', F2 });
  const cat = (HIP, AstroRef = '', VI = '0.50') => ({ HIP, AstroRef, Vmag: '2.00', 'B-V': '0.600', 'V-I': VI, CombMag: '', Plx: '40.00', e_Plx: '0.40' });

  it('a name gives its HIP numbers through the index only', () => {
    expect(['* alf CMa', '*   9 CMa', '* alf Cru', '* tet Sco', '* alf Cen A', '* gam02 Leo', '* bet CMa', 'HD 1'].map((n) => hipCandidates(index, n))).toEqual([['1'], ['1'], ['2'], ['3'], ['4', '5'], [], [], []]);
  });

  it('components are told apart by the catalogue; failed, far and companion stars are reported; a different parallax stops the build', () => {
    const data = { index, newReduction: [row('1', '50.00'), row('2', '5.00'), row('3', '20.00'), row('4', '60.00', '99.00'), row('5', '70.00', '99.00'), row('6', '30.00')], main: [cat('1'), cat('2'), cat('3', '', '5.71'), cat('4', 'A'), cat('5', 'B'), cat('6', 'A')], published: { 4: { parallaxMas: 40, errorMas: 0.4, source: 3 }, 5: { parallaxMas: 40, errorMas: 0.4, source: 3 } } };
    const r = addHipparcos([star('* alf CMa', 50, '2007A&A...474..653V'), star('* alf Cru', 10), star('* tet Sco', 20), star('* alf Cen A', 743), star('* alf Cen B', 743), star('* mu. Ori B', 21), star('* gam02 Leo', 25)], data);
    expect(r.kept.map((s) => [s.mainId, s.hip ?? null, s.parallax])).toEqual([['* alf CMa', '1', 50], ['* tet Sco', '3', 20], ['* alf Cen A', '4', 40], ['* alf Cen B', '5', 40], ['* mu. Ori B', null, 21], ['* gam02 Leo', null, 25]]);
    expect(r.excluded.map((s) => s.name)).toEqual(['* alf Cru']);
    expect(r.incomplete.map((s) => [s.name, s.missing])).toEqual([['* tet Sco', 'G'], ['* mu. Ori B', 'all the Hipparcos values'], ['* gam02 Leo', 'all the Hipparcos values']]);
    expect(r.confirmed).toBe(1);
    expect(() => addHipparcos([star('* alf Cen A', 743)], { ...data, published: {} })).toThrow(/no valid solution for HIP 4/);
    expect(() => addHipparcos([star('* alf CMa', 51, '2007A&A...474..653V')], data)).toThrow(/HIP 1 has 50/);
  });

  it('reads the tables of VizieR', () => {
    expect(readVizier('#Title\n\nHIP\tPlx\n \tmas\n---\t---\n  1\t 2.50\n')).toEqual([{ HIP: '1', Plx: '2.50' }]);
  });
});

describe('COS-01b: files', () => {
  it('the sets stay under the gzip targets, and the schema version is 3', () => {
    expect(zlib.gzipSync(asset('stars-100pc.bin')).length).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(zlib.gzipSync(asset('stars-25pc.bin')).length).toBeLessThanOrEqual(300 * 1024);
    expect(meta.format).toBe('luminomorphism.cosmos/3');
    expect(() => createCosmosData({ ...meta, format: 'luminomorphism.cosmos/2' }, asset('stars-100pc.bin'), names)).toThrow(/needs luminomorphism\.cosmos\/3/);
  });

  it('the notices name Hipparcos, the star names and the dwarf table', () => {
    const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
    for (const text of ['ESA SP-1200', '“Credit: ESA”', 'doi:10.1051/0004-6361:20078357', 'IAU Catalog of Star Names (IAU-CSN)', 'Creative Commons Attribution', 'version 2022.04.16', 'Pecaut, M. J. & Mamajek, E. E. 2013, ApJS']) expect(notice).toContain(text);
    expect(meta.credits.hipparcos).toMatchObject({ credit: 'Credit: ESA', license: 'CC BY-NC 3.0 IGO' });
  });
});
