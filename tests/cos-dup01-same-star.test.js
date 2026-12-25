// COS-DUP-01: a bright star of the GCNS missing list (Hipparcos) and a Gaia DR4 star that are one star, with parallaxes more than
// 20 % apart (brightMissing keeps both). The second criterion by place (1 arcsec at epoch 2000, G within 1.5 mag), the rule that
// keeps one record (Gaia if RUWE <= 1.4 and a smaller relative error, otherwise Hipparcos), the mark "distance disputed" (over
// 3 sigma in a known multiple), and the rebuilt data: 304 173 stars.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAME_STAR, sameStars } from '../tools/build-cosmos.mjs';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { disputedDistance, starFacts } from '../src/cosmos/cosmos-star.js';

const asset = (name) => fs.readFileSync(new URL(`../assets/cosmos/${name}`, import.meta.url));
const meta = JSON.parse(asset('cosmos-meta.json'));
const names = JSON.parse(asset('cosmos-names.json'));

const RAD = Math.PI / 180;
/** A Gaia star at J2017.5 whose place at J2000 is (ra, dec), with its proper motion (mas/yr). */
const gaia = (id, ra, dec, more = {}) => {
  const pmra = more.pmra ?? 40; const pmdec = more.pmdec ?? -30;
  const dec17 = dec + (17.5 * pmdec) / 3.6e6;
  return { id, ra: ra + (17.5 * pmra) / 3.6e6 / Math.cos(dec17 * RAD), dec: dec17, pmra, pmdec, gMag: 5, parallax: 14, error: 0.3, relErr: 0.3 / 14, ruwe: 1.0, ...more };
};
const hip = (mainId, ra, dec, more = {}) => ({ mainId, hip: '1', ra, dec, gMag: 5.1, parallax: 11, error: 1, relErr: 1 / 11, source: 2, ...more });
const single = new Map(); const double = new Map([['1', { HIP: '1', MultFlag: 'C', CCDM: '00000+0000', Ncomp: '2' }]]);

describe('COS-DUP-01: the second criterion by place', () => {
  it('finds a pair at 1 arcsec and G within 1.5 mag, at the same epoch, whatever the parallaxes', () => {
    const p = sameStars([hip('* a', 30, 20)], [gaia('9', 30, 20 + 0.5 / 3600)], single);
    expect(p).toHaveLength(1); expect(p[0].separationArcsec).toBeCloseTo(0.5, 3); expect(p[0].gaiaDr4).toBe('9');
  });
  it('keeps apart a farther or much fainter neighbour, and a star without a proper motion', () => {
    expect(sameStars([hip('* a', 30, 20)], [gaia('9', 30, 20 + 1.2 / 3600)], single)).toEqual([]);
    expect(sameStars([hip('* a', 30, 20)], [gaia('9', 30, 20, { gMag: 6.7 })], single)).toEqual([]);
    expect(sameStars([hip('* a', 30, 20)], [{ ...gaia('9', 30, 20), pmra: null }], single)).toEqual([]);
  });
  it('without a Hipparcos G, takes only a Gaia star brighter than G 7.5', () => {
    expect(sameStars([hip('* a', 30, 20, { gMag: null })], [gaia('9', 30, 20, { gMag: 7.4 })], single)).toHaveLength(1);
    expect(sameStars([hip('* a', 30, 20, { gMag: null })], [gaia('9', 30, 20, { gMag: 7.6 })], single)).toEqual([]);
  });
});

describe('COS-DUP-01: one record per star, by the rule', () => {
  const one = (g, h = {}, mult = single) => sameStars([hip('* a', 30, 20, h)], [gaia('9', 30, 20, g)], mult)[0];
  it('keeps Gaia when its RUWE <= 1.4 and its relative error is smaller', () => {
    expect(SAME_STAR).toMatchObject({ arcsec: 1, maxDeltaG: 1.5, maxRuwe: 1.4, disputedSigma: 3 });
    expect(one({ ruwe: 1.4 }).keep).toBe('gaia');
  });
  it('keeps Hipparcos otherwise: RUWE over 1.4, no RUWE (binary solutions), or a larger relative error', () => {
    expect(one({ ruwe: 1.41 }).keep).toBe('hipparcos');
    expect(one({ ruwe: null }).keep).toBe('hipparcos');
    expect(one({ error: 2, relErr: 2 / 14 }).keep).toBe('hipparcos');
  });
  it('marks "distance disputed" only over 3 sigma in a known double, whichever record is kept', () => {
    const far = { parallax: 20, error: 0.3, relErr: 0.3 / 20 }; // (20 - 11) / hypot(0.3, 1) = 8.6 sigma
    expect(one(far, {}, double)).toMatchObject({ keep: 'gaia', knownDouble: true, distanceDisputed: true });
    expect(one(far, {}, single)).toMatchObject({ keep: 'gaia', knownDouble: false, distanceDisputed: false });
    expect(one({ ...far, ruwe: 5 }, {}, double)).toMatchObject({ keep: 'hipparcos', distanceDisputed: true });
    expect(one({ parallax: 12, error: 0.3 }, {}, double)).toMatchObject({ distanceDisputed: false }); // 1 / hypot(0.3, 1) < 3
  });
  it('cannot choose without a Hipparcos parallax error', () => {
    expect(one({}, { error: null, relErr: null, hip: null })).toMatchObject({ keep: null, sigma: null, distanceDisputed: false });
  });
});

describe('COS-DUP-01: the rebuilt catalogue', () => {
  it('has the three pairs and nothing else, each kept by the rule', () => {
    const pairs = meta.sameStar.pairs.map((p) => [p.name, p.gaiaDr4, p.keep, p.distanceDisputed]);
    expect(pairs).toEqual([
      ['* 14 Ari', '106209872601324672', 'hipparcos', false], // RUWE 7.17
      ['* tet01 Eri', '5044368071870093312', 'gaia', false], // RUWE 0.60, 0.3 % against 2.7 %; 1.1 sigma
      ['* zet Sge', '1824681297718628480', 'hipparcos', true], // RUWE 4.32; 4.0 sigma, WDS/Hipparcos multiple
    ]);
    for (const p of meta.sameStar.pairs) expect(p.keep === 'gaia').toBe(p.gaia.ruwe <= 1.4 && p.gaia.relErr < p.hipparcos.relErr);
  });
  it('counts 304 173 stars, 304 086 of them from Gaia, and the dropped records are gone', () => {
    expect(meta.counts.total).toBe(304173); expect(meta.counts.byRadiusPc['100']).toBe(304173);
    expect(meta.counts.bySource).toEqual({ 'Gaia DR4': 304086, 'GCNS missing list': 2, 'Hipparcos (van Leeuwen 2007)': 83, 'Kervella et al. 2016': 2 });
    const ids = new BigInt64Array(asset('cosmos-ids.bin').buffer.slice(0)); const set = new Set(ids);
    expect(set.has(106209872601324672n)).toBe(false); expect(set.has(1824681297718628480n)).toBe(false); expect(set.has(5044368071870093312n)).toBe(true);
    expect(names.entries.some((e) => e.name === 'tet01 Eri')).toBe(false);
    expect(names.entries.find((e) => e.name === 'Acamar')).toMatchObject({ aliases: ['tet01 Eri'], gaiaDr4: '5044368071870093312' });
  });
  it('marks zeta Sagittae as "distance disputed" and the panel says so', () => {
    const z = names.entries.find((e) => e.name === 'zet Sge');
    expect(z.distanceDisputed.other).toMatchObject({ source: 'Gaia DR4', gaiaDr4: '1824681297718628480' });
    expect(meta.sameStar.distanceDisputed.map((d) => d.i)).toEqual([z.i]);
    const text = disputedDistance(z);
    expect(text).toMatch(/^Distance disputed: Gaia DR4 gives 99\.0 pc \(parallax 10\.10 ± 0\.11 mas, RUWE 4\.3\), 4\.0 σ/);
    const full = createCosmosData(meta, asset('stars-100pc.bin'), names);
    const facts = starFacts(full.starAt(z.i), z, z.i, meta.temperature.relation.points);
    expect(facts.distanceDisputed).toBe(text);
    expect(disputedDistance(names.entries.find((e) => e.name === '14 Ari'))).toBeNull(); expect(disputedDistance(null)).toBeNull();
  });
});
