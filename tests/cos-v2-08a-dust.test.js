// COS-V2-08a: the JavaScript tools of the dust-map lot (data only, nothing rendered). The download pins the Zenodo files of
// Edenhofer et al. 2024; the Gaia DR4 query covers every source_id range once and asks GSP-Phot's extinction; the inputs use the
// galactic axes of the app. The numerical proofs (healpy, dustmaps' loader, the Gaia law) are Python, in tools/cosmos_dust/check_*.py.
import { describe, expect, it } from 'vitest';
import { DUST_FILES, RECORD } from '../tools/cosmos-dust-fetch.mjs';
import { AP_COLS, MIN_PARALLAX, MIN_POE, ROW_LIMIT, SKY, apQueries } from '../tools/cosmos-dust-gaia-ap.mjs';
import { INNER_FILES, lonLat } from '../tools/cosmos-dust-input.mjs';
import { icrsToGalactic } from '../tools/build-cosmos.mjs';
import { TILES } from '../tools/cosmos-tiles-build.mjs';

describe('COS-V2-08a: the dust map files', () => {
  it('pins the two files of Zenodo record 8187943 with their published size and md5', () => {
    expect(RECORD).toBe('https://zenodo.org/api/records/8187943');
    expect(DUST_FILES.map((f) => f.file)).toEqual(['mean_and_std_healpix.fits', 'samples_healpix.fits']);
    expect(DUST_FILES.reduce((s, f) => s + f.bytes, 0)).toBe(22768836480);
    for (const f of DUST_FILES) expect(f.md5).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.isFrozen(DUST_FILES) && DUST_FILES.every((f) => Object.isFrozen(f))).toBe(true);
  });
});

describe('COS-V2-08a: the Gaia DR4 extinction query', () => {
  it('covers source_id 0 .. 7e18 once per kind, without gaps or overlaps', () => {
    for (const ranges of Object.values(SKY)) {
      expect(ranges[0][0]).toBe(0n);
      expect(ranges.at(-1)[1]).toBe(7000000000000000000n);
      for (let i = 1; i < ranges.length; i += 1) expect(ranges[i][0]).toBe(ranges[i - 1][1]);
    }
    expect(Object.keys(SKY)).toEqual(Object.keys(apQueries()));
  });
  it('asks GSP-Phot A_G with its 16/84 % levels, wider than the tiles (parallax and its significance)', () => {
    expect(AP_COLS).toMatch(/x\.ag_gspphot, x\.ag_gspphot_lower, x\.ag_gspphot_upper/);
    expect(MIN_PARALLAX).toBeLessThan(1000 / TILES.radiusPc);
    expect(MIN_POE).toBeLessThanOrEqual(TILES.minPoe);
    expect(ROW_LIMIT).toBe(50000);
    const q = apQueries([5n, 9n]);
    expect(q.gaia).toMatch(/FROM gaiadr4\.ap_xp AS x JOIN gaiadr4\.gaia_source AS g ON g\.source_id = x\.source_id WHERE x\.source_id >= 5 AND x\.source_id < 9 AND g\.parallax >= 3\.3/);
    expect(q.nssAcceleration).toMatch(/JOIN gaiadr4\.nss_acceleration_astro AS n .* g\.parallax IS NULL AND n\.parallax >= 3\.3 AND n\.parallax\/n\.parallax_error >= 5/);
    expect(q.nssOrbit).toMatch(/JOIN gaiadr4\.nss_two_body_orbit AS n/);
  });
});

describe('COS-V2-08a: the inputs', () => {
  it('reads the rows of the tiles in the order of the build (its inner groups)', () => {
    expect(INNER_FILES).toEqual(['dr4-selection.csv', 'dr4-nss-acceleration.csv', 'dr4-nss-orbit.csv', 'dr4-nearest-rows.csv']);
  });
  it('gives galactic longitude and latitude in the app\'s axes', () => {
    const close = (a, b, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);
    expect(lonLat(1, 0, 0)).toEqual([0, 0]);
    const [l90] = lonLat(0, 2, 0); close(l90, 90);
    const [l270] = lonLat(0, -1, 0); close(l270, 270);
    const [, bp] = lonLat(0, 0, 5); close(bp, 90);
    // the north galactic pole (ICRS 192.85948, +27.12825) and the galactic centre (266.40500, -28.93617)
    const [, bNgp] = lonLat(...icrsToGalactic(192.85948, 27.12825)); close(bNgp, 90, 1e-4);
    const [lGc, bGc] = lonLat(...icrsToGalactic(266.405, -28.93617));
    close(Math.min(lGc, 360 - lGc), 0, 1e-3); close(bGc, 0, 1e-3);
  });
});
