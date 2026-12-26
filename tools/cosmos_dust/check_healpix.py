"""COS-V2-08a: proof that the astropy-healpix replacement reproduces dustmaps' healpy interpolation.

Run with the lot's isolated environment:
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/check_healpix.py [--map <mean_and_std_healpix.fits>] [--out <json>]

Steps (each prints PASS/FAIL; the exit code is 1 if any step fails):
 1. the healpy transcription (healpix_interp.healpy_reference_weights) gives the expected values of healpy's own
    test_pixelfunc.py (test_get_interp_weights*) and of the get_interp_weights docstring;
 2. for nside 256, ring and nested, on 1000 random directions (uniform on the sphere, fixed seed), 20 directions
    towards known clouds and a set of edge directions (poles, cap boundaries, l = 0/360), astropy-healpix gives the same
    4 cells with the same weights as the transcription (cells compared as sets, because the order of the 4 corners may differ);
 3. dustmaps' own _interp_hpxr2lbd (unchanged) gives the same value with either shim, on a synthetic map
    (random positive values) and, with --map, on the real Edenhofer map (the mean, in log space as dustmaps stores it).
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import healpix_interp as hi  # noqa: E402

# Approximate galactic coordinates (deg) of well-known nearby clouds; only used as test directions.
CLOUDS = [
    ('Taurus', 173.0, -15.0), ('Perseus', 159.0, -20.0), ('California', 161.0, -9.0), ('Orion A', 209.0, -19.0),
    ('Orion B', 206.0, -16.0), ('Lambda Ori ring', 195.0, -12.0), ('rho Ophiuchi', 353.0, 17.0), ('Lupus', 339.0, 16.0),
    ('Corona Australis', 0.0, -19.0), ('Pipe', 0.0, 5.0), ('Coalsack', 301.0, -1.0), ('Musca', 301.0, -9.0),
    ('Chamaeleon I', 297.0, -16.0), ('Chamaeleon II', 303.0, -14.5), ('Aquila Rift', 28.0, 3.0), ('Serpens', 31.0, 5.0),
    ('Cepheus Flare', 110.0, 15.0), ('Polaris Flare', 123.0, 25.0), ('MBM 12', 159.0, -34.0), ('Vela', 263.0, -7.0),
]


def edge_directions(nside):
    lon = [0.0, 360.0, -0.0, 359.9999999, 1e-12, 180.0, 45.0, 90.0, 270.0]
    lat = [90.0, -90.0, 89.9999, -89.9999, 0.0, 1e-12, -1e-12]
    zc = 2.0 / 3.0
    bcap = np.degrees(np.arcsin(zc))
    lat += [bcap, -bcap, bcap + 1e-9, bcap - 1e-9, -bcap + 1e-9, -bcap - 1e-9]
    # the first and last ring latitudes
    th1 = np.arccos(1 - 1.0 / (3 * nside * nside))
    lat += [90 - np.degrees(th1), -(90 - np.degrees(th1)), 90 - np.degrees(th1) * 0.5]
    L, B = np.meshgrid(np.array(lon), np.array(lat))
    return L.ravel(), B.ravel()


def as_sets(pix, wgt):
    """Per direction: {cell: summed weight}, dropping zero weights (a zero-weight corner is not used)."""
    out = []
    for j in range(pix.shape[1]):
        d = {}
        for k in range(pix.shape[0]):
            w = float(wgt[k, j])
            if w != 0.0:
                d[int(pix[k, j])] = d.get(int(pix[k, j]), 0.0) + w
        out.append(d)
    return out


WEIGHT_TOL = 1e-12


def compare_sets(a, b):
    """Strict: the cells with a non-zero weight are the same. Tolerant: the same after dropping weights below WEIGHT_TOL
    (a point lying exactly on a HEALPix ring gets ~1e-14 on the neighbouring ring in one code and exactly 0 in the other).
    The weight difference is taken over all cells of both, so a dropped cell still counts in max_dw."""
    strict = 0
    same_cells = 0
    max_dw = 0.0
    bad = []
    for j, (da, db) in enumerate(zip(a, b)):
        if set(da) == set(db):
            strict += 1
        ka = {k for k, v in da.items() if abs(v) > WEIGHT_TOL}
        kb = {k for k, v in db.items() if abs(v) > WEIGHT_TOL}
        if ka == kb:
            same_cells += 1
        else:
            bad.append(j)
        for k in set(da) | set(db):
            max_dw = max(max_dw, abs(da.get(k, 0.0) - db.get(k, 0.0)))
    return strict, same_cells, max_dw, bad


def step1():
    ok = True
    msgs = []
    # test_pixelfunc.py: get_interp_weights(1, 0, 0) -> pix [1,2,3,0], w 0.25 each (theta=0: north pole)
    p, w = hi.healpy_reference_weights_thetaphi(1, 0.0, 0.0, False)
    c = np.array_equal(p[:, 0], [1, 2, 3, 0]) and np.allclose(w[:, 0], 0.25, atol=1e-14, rtol=0)
    msgs.append(('theta=0, phi=0 (nside 1, ring)', p[:, 0].tolist(), w[:, 0].tolist(), c))
    ok &= c
    # get_interp_weights(1, 0, 90, lonlat=True) -> same
    p, w = hi.healpy_reference_weights(1, 0.0, 90.0, False)
    c = np.array_equal(p[:, 0], [1, 2, 3, 0]) and np.allclose(w[:, 0], 0.25, atol=1e-14, rtol=0)
    msgs.append(('lon=0, lat=90 (nside 1, ring)', p[:, 0].tolist(), w[:, 0].tolist(), c))
    ok &= c
    # get_interp_weights(1, [0, pi/2 + 1e-15], 0) -> pix [[1,4],[2,5],[3,11],[0,8]], w [[.25,1],[.25,0],[.25,0],[.25,0]]
    p, w = hi.healpy_reference_weights_thetaphi(1, np.array([0.0, np.pi / 2 + 1e-15]), np.array([0.0, 0.0]), False)
    ep = np.array([[1, 4], [2, 5], [3, 11], [0, 8]])
    ew = np.array([[0.25, 1.0], [0.25, 0.0], [0.25, 0.0], [0.25, 0.0]])
    c = np.array_equal(p, ep) and np.allclose(w, ew, atol=1e-14, rtol=0)
    msgs.append(('theta=[0, pi/2+1e-15], phi=0 (nside 1, ring)', p.tolist(), w.tolist(), c))
    ok &= c
    # get_interp_val docstring (healpy 1.20.1 pixelfunc.py l. 1395-1406): map = arange(12), nside 1, ring
    m = np.arange(12.0)

    def val(theta, phi):
        p, w = hi.healpy_reference_weights_thetaphi(1, theta, phi, False)
        return (m[p] * w).sum(axis=0)
    cases = [
        ('get_interp_val(arange(12), pi/2, 0) = 4.0', val(np.pi / 2, 0.0), [4.0]),
        ('get_interp_val(arange(12), pi/2, pi/2) = 5.0', val(np.pi / 2, np.pi / 2), [5.0]),
        ('get_interp_val(arange(12), pi/2, pi/2 + 2 pi) = 5.0', val(np.pi / 2, np.pi / 2 + 2 * np.pi), [5.0]),
        ('get_interp_val(arange(12), linspace(0, pi, 10), 0)', val(np.linspace(0, np.pi, 10), np.zeros(10)),
         [1.5, 1.5, 1.5, 2.20618428, 3.40206143, 5.31546486, 7.94639458, 9.5, 9.5, 9.5]),
    ]
    p, w = hi.healpy_reference_weights(1, np.zeros(10), np.linspace(90, -90, 10), False)
    cases.append(('get_interp_val(arange(12), 0, linspace(90, -90, 10), lonlat=True)', (m[p] * w).sum(axis=0),
                  [1.5, 1.5, 1.5, 2.20618428, 3.40206143, 5.31546486, 7.94639458, 9.5, 9.5, 9.5]))
    for name, got, exp in cases:
        c = np.allclose(got, exp, atol=5e-9, rtol=0)  # the docstring prints 8 decimals
        msgs.append((name, None, [round(float(v), 8) for v in np.atleast_1d(got)], c))
        ok &= c
    # ring2nest / nest2ring docstring (pixelfunc.py l. 831-838, 866-873): the ordering used for nest=True
    from astropy_healpix.core import ring_to_nested, nested_to_ring
    r2n = [('ring2nest(16, 1504) = 1130', ring_to_nested(np.array([1504]), 16), [1130]),
           ('ring2nest(2, arange(10))', ring_to_nested(np.arange(10), 2), [3, 7, 11, 15, 2, 1, 6, 5, 10, 9]),
           ('ring2nest([1, 2, 4, 8], 11)', [int(ring_to_nested(np.array([11]), n)[0]) for n in (1, 2, 4, 8)], [11, 13, 61, 253]),
           ('nest2ring(16, 1130) = 1504', nested_to_ring(np.array([1130]), 16), [1504]),
           ('nest2ring(2, arange(10))', nested_to_ring(np.arange(10), 2), [13, 5, 4, 0, 15, 7, 6, 1, 17, 9]),
           ('nest2ring([1, 2, 4, 8], 11)', [int(nested_to_ring(np.array([11]), n)[0]) for n in (1, 2, 4, 8)], [11, 2, 12, 211])]
    for name, got, exp in r2n:
        c = np.array_equal(np.asarray(got, dtype=np.int64), np.asarray(exp, dtype=np.int64))
        msgs.append((name, [int(v) for v in np.atleast_1d(got)], None, c))
        ok &= c
    # nside 256: ring -> nested -> ring is the identity on every cell
    allpix = np.arange(12 * 256 * 256)
    c = np.array_equal(nested_to_ring(ring_to_nested(allpix, 256), 256), allpix)
    msgs.append(('nside 256: nest2ring(ring2nest(p)) = p for all 786 432 cells', None, None, c))
    ok &= c
    # weights always sum to 1
    rng = np.random.default_rng(1)
    th = np.arccos(rng.uniform(-1, 1, 5000))
    ph = rng.uniform(0, 2 * np.pi, 5000)
    for nside in (1, 2, 4, 256):
        p, w = hi.healpy_reference_weights_thetaphi(nside, th, ph, False)
        s = float(np.max(np.abs(w.sum(axis=0) - 1)))
        c = s < 1e-12 and (p >= 0).all() and (p < 12 * nside * nside).all() and (w >= -1e-15).all()
        msgs.append((f'nside {nside}: weights sum to 1 (max |sum-1| = {s:.2e}), cells in range, weights >= 0', None, None, c))
        ok &= c
    return ok, msgs


def directions(nside):
    rng = np.random.default_rng(20261226)
    n = 1000
    lon = rng.uniform(0.0, 360.0, n)
    lat = np.degrees(np.arcsin(rng.uniform(-1.0, 1.0, n)))
    cl = np.array([c[1] for c in CLOUDS])
    cb = np.array([c[2] for c in CLOUDS])
    el, eb = edge_directions(nside)
    return {
        'random': (lon, lat),
        'clouds': (cl, cb),
        'edges': (el, eb),
    }


def step2(nside=256):
    ok = True
    rows = []
    for nest in (False, True):
        for name, (lon, lat) in directions(nside).items():
            pr, wr = hi.healpy_reference_weights(nside, lon, lat, nest)
            pa, wa = hi.astropy_healpix_weights(nside, lon, lat, nest)
            strict, same, dw, bad = compare_sets(as_sets(pr, wr), as_sets(pa, wa))
            c = same == lon.size and dw < WEIGHT_TOL
            ok &= c
            rows.append({'order': 'nested' if nest else 'ring', 'set': name, 'n': int(lon.size), 'same_cells_strict': strict, 'same_cells': same,
                         'max_weight_diff': dw, 'pass': bool(c),
                         'mismatch_examples': [(float(lon[j]), float(lat[j])) for j in bad[:5]]})
    return ok, rows


def interp_both(data, radii, nside, nest, lon, lat, dist):
    from dustmaps.edenhofer2023 import _interp_hpxr2lbd
    hi.install_healpy_shim(hi.healpy_reference_weights)
    ref = _interp_hpxr2lbd(data, radii, nside, nest, lon, lat, dist)
    hi.install_healpy_shim(hi.astropy_healpix_weights)
    alt = _interp_hpxr2lbd(data, radii, nside, nest, lon, lat, dist)
    return ref, alt


def step3_synthetic(nside=256):
    ok = True
    rows = []
    rng = np.random.default_rng(7)
    radii = np.array([70.0, 100.0, 200.0, 300.0])
    data = np.log(rng.uniform(0.001, 1.0, (radii.size, 12 * nside * nside)))
    for nest in (False, True):
        for name, (lon, lat) in directions(nside).items():
            dist = rng.uniform(70.0, 300.0, lon.size)
            ref, alt = interp_both(data, radii, nside, nest, lon, lat, dist)
            d = float(np.max(np.abs(ref - alt)))
            rel = float(np.max(np.abs(np.exp(ref) - np.exp(alt)) / np.exp(ref)))
            c = np.isfinite(ref).all() and d < 1e-12
            ok &= c
            rows.append({'order': 'nested' if nest else 'ring', 'set': name, 'n': int(lon.size),
                         'max_abs_diff_log': d, 'max_rel_diff_value': rel, 'pass': bool(c)})
    return ok, rows


def step3_real(path, nside_expected=256):
    from dustmaps.edenhofer2023 import _get_sphere
    rec = _get_sphere(path)
    out = {'nside': int(rec.nside), 'nest': bool(rec.nest), 'data_shape': list(rec.data.shape),
           'radii_first_last': [float(rec.radii[0]), float(rec.radii[-1])], 'n_radii': int(rec.radii.size)}
    ok = rec.nside == nside_expected
    data = np.log(rec.data)  # dustmaps interpolates the density in log space (integrated=False)
    rows = []
    rng = np.random.default_rng(11)
    for name, (lon, lat) in directions(rec.nside).items():
        dist = rng.uniform(rec.radii[0] + 1e-6, rec.radii[-1] - 1e-6, lon.size)
        ref, alt = interp_both(data, rec.radii, rec.nside, rec.nest, lon, lat, dist)
        fin = np.isfinite(ref) & np.isfinite(alt)
        d = float(np.max(np.abs(ref[fin] - alt[fin]))) if fin.any() else float('nan')
        rel = float(np.max(np.abs(np.exp(ref[fin]) - np.exp(alt[fin])) / np.exp(ref[fin]))) if fin.any() else float('nan')
        same_nan = bool(np.array_equal(np.isnan(ref), np.isnan(alt)))
        c = same_nan and fin.any() and d < 1e-12
        ok &= c
        rows.append({'set': name, 'n': int(lon.size), 'finite': int(fin.sum()), 'same_nan_pattern': same_nan,
                     'max_abs_diff_log': d, 'max_rel_diff_value': rel, 'pass': bool(c)})
    out['rows'] = rows
    return ok, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', default=None)
    ap.add_argument('--out', default=None)
    a = ap.parse_args()
    # dustmaps.map_base imports healpy at module level (used only by other maps); the shim must be in place first
    hi.install_healpy_shim(hi.healpy_reference_weights)
    import astropy_healpix
    import dustmaps
    report = {'numpy': np.__version__, 'astropy_healpix': astropy_healpix.__version__,
              'dustmaps': getattr(dustmaps, '__version__', 'unknown'), 'clouds': CLOUDS}
    all_ok = True

    ok, msgs = step1()
    all_ok &= ok
    print('step 1: healpy transcription vs healpy test/docstring values:', 'PASS' if ok else 'FAIL')
    for m in msgs:
        print('  ', 'PASS' if m[3] else 'FAIL', m[0], '' if m[1] is None else f'pix={m[1]} w={m[2]}')
    report['step1'] = [{'case': m[0], 'pix': m[1], 'w': m[2], 'pass': bool(m[3])} for m in msgs]

    ok, rows = step2()
    all_ok &= ok
    print('step 2: astropy-healpix vs transcription, nside 256 (cells as sets, weights):', 'PASS' if ok else 'FAIL')
    for r in rows:
        print('  ', 'PASS' if r['pass'] else 'FAIL', r['order'], r['set'], f"n={r['n']} same(strict)={r['same_cells_strict']} same(w>1e-12)={r['same_cells']}",
              f"max|dw|={r['max_weight_diff']:.3e}", r['mismatch_examples'] or '')
    report['step2'] = rows

    ok, rows = step3_synthetic()
    all_ok &= ok
    print("step 3a: dustmaps' _interp_hpxr2lbd with both shims, synthetic map:", 'PASS' if ok else 'FAIL')
    for r in rows:
        print('  ', 'PASS' if r['pass'] else 'FAIL', r['order'], r['set'], f"n={r['n']}",
              f"max|d log|={r['max_abs_diff_log']:.3e} max rel={r['max_rel_diff_value']:.3e}")
    report['step3_synthetic'] = rows

    if a.map:
        ok, out = step3_real(a.map)
        all_ok &= ok
        print("step 3b: dustmaps' _interp_hpxr2lbd with both shims, real map:", 'PASS' if ok else 'FAIL',
              {k: v for k, v in out.items() if k != 'rows'})
        for r in out['rows']:
            print('  ', 'PASS' if r['pass'] else 'FAIL', r['set'], f"n={r['n']} finite={r['finite']}",
                  f"nan-pattern-same={r['same_nan_pattern']}",
                  f"max|d log|={r['max_abs_diff_log']:.3e} max rel={r['max_rel_diff_value']:.3e}")
        report['step3_real'] = out
    else:
        print('step 3b: skipped (no --map)')

    report['pass'] = bool(all_ok)
    if a.out:
        with open(a.out, 'w', encoding='utf-8') as f:
            json.dump(report, f, indent=1)
    print('ALL', 'PASS' if all_ok else 'FAIL')
    return 0 if all_ok else 1


if __name__ == '__main__':
    sys.exit(main())
