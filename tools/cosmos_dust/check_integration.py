"""COS-V2-08a: proof that extinction.py (one posterior sample at a time) gives what dustmaps' own loader gives.

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/check_integration.py --work tmp/cos-v2-08/check-integration [--out <json>]

A synthetic FITS with the structure of samples_healpix.fits (PRIMARY; SAMPLES (12, radius, pixel) float32 with NSIDE / ORDERING NEST;
the radial pixel centres and boundaries; the integrated inner layer (12, pixel)) but small (nside 4, 40 radii), random positive
densities. For 3000 random positions inside the radial range:
  dustmaps: Edenhofer2023Query(map_fname, load_samples=True, integrated=True).query(SkyCoord, mode='samples' / 'mean' / 'std')
  ours:     SampleMap + integrated_log + interp_exp of extinction.py, sample by sample, then numpy mean / std over the samples
must be equal bit for bit (the same float32 operations in the same order) when given the positions dustmaps itself uses: its query()
goes through map_base.gal_to_shape, which turns the distance into kpc and query() back into pc, so the last bit of a distance can
change; ours is then run on those same positions (taken with gal_to_shape itself). The difference on the raw distances is reported
too (it is that rounding of the input, not of the method). The same without the inner layer (a second FITS without it).
Both use the same healpy shim (astropy-healpix), installed before dustmaps is imported.
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import healpix_interp as hi  # noqa: E402

hi.install_healpy_shim(hi.astropy_healpix_weights)
import extinction as ex  # noqa: E402


def write_fits(path, nside, n_samples, n_radii, with_inner, rng):
    from astropy.io import fits
    npix = 12 * nside * nside
    bounds = np.geomspace(68.61873, 1248.1001, n_radii + 1).astype(np.float32)
    centres = np.sqrt(bounds[:-1] * bounds[1:]).astype(np.float32)
    dens = rng.lognormal(-9.0, 1.5, (n_samples, n_radii, npix)).astype(np.float32)
    hdus = [fits.PrimaryHDU()]
    h = fits.ImageHDU(dens, name='SAMPLES')
    h.header['NSIDE'] = nside
    h.header['ORDERING'] = 'NEST'
    h.header['CUNIT'] = 'E of Zhang, Green, and Rix (2023)'
    hdus.append(h)
    hdus.append(fits.BinTableHDU.from_columns([fits.Column(name='radial pixel centers', format='E', array=centres)], name='RADIAL PIXEL CENTERS'))
    hdus.append(fits.BinTableHDU.from_columns([fits.Column(name='radial pixel boundaries', format='E', array=bounds)], name='RADIAL PIXEL BOUNDARIES'))
    if with_inner:
        inner = rng.lognormal(-5.0, 1.0, (n_samples, npix)).astype(np.float32)
        hi_ = fits.ImageHDU(inner, name='INTEGRATED INNER 68.8 PC')
        hi_.header['NSIDE'] = nside
        hi_.header['ORDERING'] = 'NEST'
        hi_.header['CTYPE'] = 'inner density integrated within 68.8 pc'
        hdus.append(hi_)
    fits.HDUList(hdus).writeto(path, overwrite=True)
    return centres


def ours(path, l, b, d):
    m = ex.SampleMap(path)
    per = np.empty((l.size, m.n_samples))  # stars x samples, as extinction.py
    for s in range(m.n_samples):
        data_log = ex.integrated_log(m.density(s), m.coo_bounds, m.inner(s))
        per[:, s] = ex.interp_exp(data_log, m.radii, m.nside, m.nest, l, b, d, chunk=700)  # several chunks on purpose
    m.close()
    return per


def theirs(path, l, b, d):
    import astropy.units as u
    from astropy.coordinates import SkyCoord
    from dustmaps.edenhofer2023 import Edenhofer2023Query
    q = Edenhofer2023Query(map_fname=path, load_samples=True, integrated=True)
    c = SkyCoord(l=l * u.deg, b=b * u.deg, distance=d * u.pc, frame='galactic')
    return q.query(c, mode='samples'), q.query(c, mode='mean'), q.query(c, mode='std')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', default='tmp/cos-v2-08/check-integration')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()
    os.makedirs(a.work, exist_ok=True)
    rng = np.random.default_rng(42)
    n = 3000
    l = rng.uniform(0, 360, n)
    b = np.degrees(np.arcsin(rng.uniform(-1, 1, n)))
    report = {}
    ok = True
    for with_inner in (True, False):
        path = os.path.join(a.work, f'synthetic-{"inner" if with_inner else "noinner"}.fits')
        centres = write_fits(path, 4, 12, 40, with_inner, rng)
        d = rng.uniform(float(centres[0]) + 1e-3, float(centres[-1]) - 1e-3, n)
        import astropy.units as u
        from astropy.coordinates import SkyCoord
        from dustmaps.map_base import gal_to_shape
        g = gal_to_shape(SkyCoord(l=l * u.deg, b=b * u.deg, distance=d * u.pc, frame='galactic'), (n,))
        lq, bq, dq = g.l.deg, g.b.deg, g.distance.to('pc').value  # what Edenhofer2023Query.query passes to _interp_hpxr2lbd
        mine = ours(path, lq, bq, dq)
        mine_raw = ours(path, l, b, d)
        samples, mean, std = theirs(path, l, b, d)
        r = {
            'stars': n, 'samples': int(mine.shape[1]),
            'positions_changed_by_dustmaps_input_round_trip': {'l': int(np.sum(lq != l)), 'b': int(np.sum(bq != b)), 'dist': int(np.sum(dq != d)),
                                                                'max_rel_dist_change': float(np.max(np.abs(dq / d - 1)))},
            'raw_positions_max_abs_diff_samples': float(np.max(np.abs(mine_raw - samples))),
            'raw_positions_max_rel_diff_samples': float(np.max(np.abs(mine_raw / samples - 1))),
            'max_abs_diff_samples': float(np.max(np.abs(mine - samples))),
            'max_abs_diff_mean': float(np.max(np.abs(mine.mean(axis=-1) - mean))),
            'max_abs_diff_std': float(np.max(np.abs(mine.std(axis=-1) - std))),
            'bit_equal_samples': bool(np.array_equal(mine, samples)),
            'bit_equal_mean': bool(np.array_equal(mine.mean(axis=-1), mean)),
            'bit_equal_std': bool(np.array_equal(mine.std(axis=-1), std)),
            'finite': bool(np.isfinite(mine).all()),
        }
        r['pass'] = r['bit_equal_samples'] and r['bit_equal_mean'] and r['bit_equal_std'] and r['finite']
        ok &= r['pass']
        report['inner' if with_inner else 'noinner'] = r
        print('inner layer' if with_inner else 'no inner layer', 'PASS' if r['pass'] else 'FAIL', r)
    report['pass'] = bool(ok)
    if a.out:
        json.dump(report, open(a.out, 'w', encoding='utf-8'), indent=1)
    print('ALL', 'PASS' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
