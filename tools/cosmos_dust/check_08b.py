"""COS-V2-08b: the checks of the corrections, on a synthetic map and made-up stars (the real-map table: check_continuity.py).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/check_08b.py [--sources tmp/cos01/source] [--tmp tmp/cos-v2-08b/check-08b] [--out <json>]

 1. continuity at r0 (the first radial cell centre): on a synthetic map with an inner layer (12 samples, nside 4), over 600 directions,
    E just below r0 (d / r0 of the value at r0) equals the map's own value just above r0 (dustmaps' interpolation, 1e-9 pc above) to
    1e-7 relative; E grows with d from the Sun (E(0) = 0) through r0; every star beyond r0 is read exactly as before (bit-equal to
    interp_exp at its own distance);
 2. the stars without BP-RP: for A0 > 0 and every M_G from -3 to 20, A_G is finite and > 0 (never 0 for a missing colour), it is the
    fixed point kG(X) A0 with X the typical colour at M_G - A_G (to 1e-9), and dCol bounds the change of A_G over the ends of the
    plausible colours at that M_G;
 3. the consistency flag: on a domain made up for the test (BP-RP 0.5 .. 1.5 for M_G 0 .. 10, undefined elsewhere), the cases
    inside -> outside (DOUBTFUL), inside -> inside (none), outside before (OUT_BEFORE, not tested), no domain (NO_DOMAIN), no colour
    (nothing).
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colour_domain  # noqa: E402
import extinction as ex  # noqa: E402
import gaia_law  # noqa: E402
import healpix_interp as hi  # noqa: E402
from check_integration import write_fits  # noqa: E402


def check_continuity(tmp):
    rng = np.random.default_rng(8)
    path = os.path.join(tmp, 'synthetic-08b.fits')
    write_fits(path, nside=4, n_samples=12, n_radii=40, with_inner=True, rng=rng)
    m = ex.SampleMap(path)
    r0 = float(m.radii[0])
    n = 600
    l = rng.uniform(0, 360, n)
    b = np.degrees(np.arcsin(rng.uniform(-1, 1, n)))
    steps = np.array([0.0, 1.0, 10.0, 30.0, 60.0, r0 * (1 - 1e-12), r0, r0 + 1e-9, r0 + 0.5, r0 + 3.0])
    worst_rel = 0.0
    monotonic = True
    origin_zero = True
    beyond_equal = True
    first_bad = None
    for s in range(m.n_samples):
        data_log = ex.integrated_log(m.density(s), m.coo_bounds, m.inner(s))
        e = np.stack([ex.map_e(data_log, m.radii, m.nside, m.nest, l, b, np.full(n, d), chunk=250) for d in steps])
        below, above = e[5] / (1 - 1e-12), e[7]
        worst_rel = max(worst_rel, float(np.max(np.abs(below - above) / above)))
        step_ok = np.diff(e, axis=0) >= -1e-12 * e[1:]  # float rounding only
        if not step_ok.all():
            bad = np.argwhere(~step_ok)[0]
            first_bad = first_bad or {'sample': s, 'from_pc': float(steps[bad[0]]), 'to_pc': float(steps[bad[0] + 1]), 'e': [float(e[bad[0], bad[1]]), float(e[bad[0] + 1, bad[1]])]}
        monotonic &= bool(step_ok.all())
        origin_zero &= bool(np.all(e[0] == 0.0))
        far = rng.uniform(r0 + 1e-3, float(m.radii[-1]) - 1, n)
        beyond_equal &= bool(np.array_equal(ex.map_e(data_log, m.radii, m.nside, m.nest, l, b, far, chunk=250),
                                            ex.interp_exp(data_log, m.radii, m.nside, m.nest, l, b, far, chunk=250)))
    m.close()
    ok = worst_rel < 1e-7 and monotonic and origin_zero and beyond_equal
    return {'directions': n, 'samples': 12, 'r0': r0, 'max_rel_below_vs_above': worst_rel, 'monotonic_from_the_sun': monotonic,
            'zero_at_the_sun': origin_zero, 'first_non_monotonic': first_bad, 'beyond_r0_bit_equal': beyond_equal, 'pass': bool(ok)}


def check_no_colour(sources):
    typical = colour_domain.TypicalColour(os.path.join(sources, 'mamajek-dwarfs.txt'))
    domain = colour_domain.Domain(os.path.join(sources, 'gcns-main.csv'))
    absg = np.repeat(np.linspace(-3, 20, 93), 6)
    a0 = np.tile([0.001, 0.02, 0.1, 0.5, 1.5, 4.0], 93)
    ag, x, d_col = gaia_law.ag_typical(a0, absg, typical, domain.at)
    finite_positive = bool(np.all(np.isfinite(ag)) and np.all(ag > 0))
    hrd = absg < gaia_law.HRDTOP_ABSG
    cg = gaia_law.coeffs_for(hrd, 'kG')
    # the fixed point: one more iteration does not move it
    x_again = typical(absg - ag)
    fixed = float(np.max(np.abs(gaia_law.k_ext(cg, x_again, a0, 'tangent') * a0 - ag)))
    lo, hi = domain.at(absg - ag)
    lo = np.where(np.isfinite(lo), lo, gaia_law.FALLBACK_RANGE[0]); hi = np.where(np.isfinite(hi), hi, gaia_law.FALLBACK_RANGE[1])
    span = np.maximum(np.abs(gaia_law.k_ext(cg, lo, a0, 'tangent') * a0 - ag), np.abs(gaia_law.k_ext(cg, hi, a0, 'tangent') * a0 - ag))
    bounds = bool(np.all(d_col >= span - 1e-12) and np.all(d_col >= 0))
    ok = finite_positive and fixed < 1e-9 and bounds
    return {'cases': int(ag.size), 'finite_and_positive': finite_positive, 'fixed_point_error': fixed, 'dcol_bounds_the_colour_range': bounds,
            'example': {'M_G': [float(v) for v in absg[::90]], 'A0': [float(v) for v in a0[::90]], 'A_G': [float(v) for v in ag[::90]],
                        'X': [float(v) for v in x[::90]], 'dCol': [float(v) for v in d_col[::90]]}, 'pass': bool(ok)}


class ToyDomain:
    def at(self, absg):
        absg = np.asarray(absg, dtype=np.float64)
        ok = (absg >= 0) & (absg < 10)
        return np.where(ok, 0.5, np.nan), np.where(ok, 1.5, np.nan)

    def inside(self, colour, absg):
        lo, hi = self.at(absg)
        defined = np.isfinite(lo) & np.isfinite(colour)
        return defined & (colour >= lo) & (colour <= hi), defined


def check_consistency():
    #               in->out  in->in  out-before  no-domain  no-colour
    bprp = np.array([1.0,    1.2,    2.0,        1.0,       np.nan])
    absg = np.array([5.0,    5.0,    5.0,        12.0,      5.0])
    x0 = np.array([0.3,      0.9,    1.8,        0.8,       0.9])
    ag = np.array([0.4,      0.2,    0.1,        0.1,       0.1])
    f = ex.consistency_flags(bprp, absg, x0, ag, ToyDomain())
    want = [ex.F2_DOUBTFUL, 0, ex.F2_OUT_BEFORE, ex.F2_NO_DOMAIN, 0]
    return {'flags': [int(v) for v in f], 'expected': want, 'pass': [int(v) for v in f] == want}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sources', default='tmp/cos01/source')
    ap.add_argument('--tmp', default='tmp/cos-v2-08b/check-08b')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()
    os.makedirs(a.tmp, exist_ok=True)
    hi.install_healpy_shim(hi.astropy_healpix_weights)
    report = {'continuity': check_continuity(a.tmp), 'noColour': check_no_colour(a.sources), 'consistency': check_consistency()}
    report['pass'] = all(v['pass'] for v in report.values())
    print(json.dumps(report, indent=1))
    if a.out:
        json.dump(report, open(a.out, 'w', encoding='utf-8'), indent=1)
    print('ALL', 'PASS' if report['pass'] else 'FAIL')
    return 0 if report['pass'] else 1


if __name__ == '__main__':
    sys.exit(main())
