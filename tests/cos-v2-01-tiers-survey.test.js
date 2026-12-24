// COS-V2-01: the arithmetic of tools/cosmos-tiers-survey.mjs (no network): the shells and their 50 pc distance bins, the bin
// edges of the two quality thresholds, percentiles read from a histogram, the faint limit, and queries the ADQL of the Gaia
// Archive accepts (no CASE, no GROUP BY on an expression).
import { describe, expect, it } from 'vitest';
import { BIN_PER_FACTOR4, SHELLS, SKY, binOf, classOf, distanceBins, faintLimit, parallaxRange, percentile, queries, relErrRange, rowsOfShell, summarise } from '../tools/cosmos-tiers-survey.mjs';

describe('COS-V2-01: depth-tier survey arithmetic', () => {
  it('cuts the six shells by parallax and by 50 pc distance bins, without gaps or overlaps', () => {
    expect(SHELLS.map((s) => s[1])).toEqual([100, 200, 300, 500, 750, 1000]);
    expect(parallaxRange([0, 100])).toEqual([10, null]);
    expect(parallaxRange([750, 1000])[0]).toBe(1);
    const bins = SHELLS.flatMap(distanceBins);
    expect(bins).toEqual(Array.from({ length: 21 }, (_, i) => i)); // d = FLOOR(20 / parallax) for parallax >= 1: 0..20
    expect(distanceBins([0, 100])).toEqual([0, 1]);
    expect(distanceBins([750, 1000])).toEqual([15, 16, 17, 18, 19, 20]);
    expect(rowsOfShell([{ d: '1.0' }, { d: '2.0' }, { d: '20.0' }], [100, 200])).toEqual([{ d: '2.0' }]);
  });

  it('covers the sky with the source_id ranges of build-cosmos', () => {
    expect(SKY).toHaveLength(35);
    expect(SKY[0][0]).toBe(0n);
    expect(SKY[34][1]).toBeGreaterThan(6920000000000000000n);
  });

  it('puts both thresholds on a bin edge, and a bin maps to its range of relative error', () => {
    expect(binOf(5)).toBe(0); expect(binOf(20)).toBe(BIN_PER_FACTOR4);
    expect(classOf(5)).toBe(0); expect(classOf(20)).toBe(1);
    const [lo, hi] = relErrRange(binOf(20));
    expect(hi).toBeCloseTo(0.05, 12); // poe = 20 is the top of the bin's error range
    expect(lo).toBeLessThan(hi);
    expect(relErrRange(-1)[0]).toBeCloseTo(0.2, 12);
  });

  it('reads percentiles from a histogram, spreading each bin evenly', () => {
    const bins = [{ lo: 0, hi: 1, n: 50 }, { lo: 1, hi: 2, n: 50 }];
    expect(percentile(bins, 0.5)).toBe(1);
    expect(percentile(bins, 0.25)).toBe(0.5);
    expect(percentile(bins, 0.99)).toBeCloseTo(1.98, 12);
    expect(percentile([], 0.5)).toBeNull();
  });

  it('gives the absolute magnitude of a G = 20.7 star at the edge of a shell', () => {
    expect(faintLimit(100)).toBeCloseTo(15.7, 12);
    expect(faintLimit(1000)).toBeCloseTo(10.7, 12);
  });

  it('writes queries without CASE or GROUP BY on an expression, sliced by source_id', () => {
    const q = queries([0n, 200000000000000000n]);
    for (const t of [...Object.values(q.sliced), ...Object.values(q.whole)]) {
      expect(t).not.toMatch(/\bCASE\b/);
      expect(t).not.toMatch(/GROUP BY [^,]*\(/);
      expect(t).toContain('gaiadr4.');
      expect(t).toContain('FLOOR(20/');
    }
    expect(Object.keys(q.sliced)).toEqual(['totals', 'quality', 'absMag', 'nssAcceleration', 'nssOrbit']);
    for (const t of Object.values(q.sliced)) expect(t).toMatch(/source_id >= 0 AND (a\.)?source_id < 200000000000000000 AND (a\.)?parallax >= 1\b/);
    expect(q.sliced.absMag).toContain("unreliable_astrometry = 'false' OR unreliable_astrometry IS NULL");
  });

  it('summarises a shell: thresholds, losses, NSS recoveries and sizes', () => {
    const k20 = binOf(20);
    const s = summarise([100, 200], {
      totals: [{ u: 'true', n: '100' }, { u: 'false', n: '60' }, { u: '', n: '40' }],
      quality: [
        { u: 'false', o: 'all_source_astrometry', b: String(k20), n: '30', nrv: '3' },
        { u: 'false', o: 'gaia_source_environment', b: String(k20 + 5), n: '10', nrv: '0' },
        { u: 'false', o: 'all_source_astrometry', b: '0', n: '20', nrv: '0' },
        { u: 'true', o: 'all_source_astrometry', b: '0', n: '7', nrv: '0' },
      ],
      absMag: [{ m: '100', c: '1', n: '40' }, { m: '120', c: '0', n: '20' }, { m: '', c: '0', n: '1' }],
      nssAcceleration: [{ c: String(k20), n: '2' }, { c: '0', n: '1' }],
      nssOrbit: [],
    }, { perStar: { stars: 20, motion: 14, ids: 8, all: 42 }, gzipRatio: 0.5 });
    expect(s.reliableAnyQuality).toBe(100);
    expect(s.now.reliable).toBe(40); expect(s.wide.reliable).toBe(60);
    expect(s.now.stars).toBe(42); expect(s.wide.stars).toBe(63);
    expect(s.now.environmentOrCrowded).toBe(10); expect(s.now.starsWithoutEnvironment).toBe(32);
    expect(s.loss.now.lost).toBe(60); expect(s.loss.wide.lost).toBe(40); expect(s.loss.nowAgainstWide.lost).toBe(20);
    expect(s.now.unreliableTrueDropped).toBe(0); expect(s.wide.unreliableTrueDropped).toBe(7);
    expect(s.now.radialVelocity.fraction).toBeCloseTo(3 / 40, 12);
    expect(s.now.absMagG.counted).toBe(40); expect(s.wide.absMagG.counted).toBe(60); expect(s.wide.absMagG.noG).toBe(1);
    expect(s.now.absMagG.p99).toBeCloseTo(10.099, 9);
    expect(s.now.size.stars).toBe(42 * 20); expect(s.now.size.all).toBe(42 * 42); expect(s.now.sizeGzipEstimate).toBe(420);
  });
});
