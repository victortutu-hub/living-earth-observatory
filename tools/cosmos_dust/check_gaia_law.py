"""COS-V2-08a: checks of gaia_law.py against its published sources (the files downloaded into tmp/cos-v2-08/sources).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/check_gaia_law.py [--sources tmp/cos-v2-08/sources] [--out <json>]

 1. the coefficients written in gaia_law.py are those of Fitz19_EDR3_MainSequence.csv / Fitz19_EDR3_HRDTop.csv (rows BPRP: kG, kBP, kRP);
 2. R(542 nm) and R(552 nm) are those of the ZGR23 extinction_curve.txt, and R(550 nm) lies between them;
 3. the intrinsic colour: for stars made with a known (BP-RP)0 and A0, the observed colour (BP-RP)0 + A0 (k_BP - k_RP) is turned back
    into the same (BP-RP)0 and the same A_G = k_G A0 (to 1e-9 mag);
 4. the flags: no colour -> A_G NaN; (BP-RP)0 outside -0.06..2.5 -> flagged; M_G < 5 -> HRDTop;
 5. COS-V2-08b: the tangent above 2.5 is continuous at the edge, equal to the polynomial inside, and its intrinsic colour round-trips.
"""
import argparse
import csv
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gaia_law as gl  # noqa: E402

COLS = ['Intercept', 'X', 'X2', 'X3', 'A', 'A2', 'A3', 'XA', 'AX2', 'XA2']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sources', default='tmp/cos-v2-08/sources')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()
    ok = True
    report = {}
    # 1
    rows = []
    for fit, fname in (('MainSequence', 'Fitz19_EDR3_MainSequence.csv'), ('HRDTop', 'Fitz19_EDR3_HRDTop.csv')):
        with open(os.path.join(a.sources, 'gaia', fname), newline='', encoding='utf-8') as f:
            for r in csv.DictReader(f):
                if r['Xname'] == 'BPRP' and r['Kname'] in ('kG', 'kBP', 'kRP'):
                    file_c = [float(r[c]) for c in COLS]
                    same = file_c == gl.COEFFS[fit][r['Kname']]
                    rows.append({'fit': fit, 'k': r['Kname'], 'identical': same})
                    ok &= same
    ok &= len(rows) == 6
    report['coefficients'] = rows
    # 2
    curve = {}
    with open(os.path.join(a.sources, 'zgr23', 'extinction_curve.txt'), encoding='utf-8') as f:
        next(f)
        for line in f:
            w, v = line.split()
            curve[float(w)] = float(v)
    c2 = curve.get(542.0) == gl.R_542 and curve.get(552.0) == gl.R_552 and gl.R_552 < gl.R_550 < gl.R_542
    report['curve'] = {'R542_file': curve.get(542.0), 'R552_file': curve.get(552.0), 'R550': gl.R_550, 'pass': c2}
    ok &= c2
    # 3
    rng = np.random.default_rng(3)
    n = 20000
    x0 = rng.uniform(-0.05, 2.45, n)
    a0 = rng.uniform(0.0, 5.0, n)
    absg = rng.uniform(-2.0, 14.0, n)
    hrd = absg < 5

    def k(name, x, a0_):
        ms = gl.k_poly(np.array(gl.COEFFS['MainSequence'][name])[:, None], x, a0_)
        top = gl.k_poly(np.array(gl.COEFFS['HRDTop'][name])[:, None], x, a0_)
        return np.where(hrd, top, ms)
    obs = x0 + a0 * (k('kBP', x0, a0) - k('kRP', x0, a0))
    ag_true = k('kG', x0, a0) * a0
    ag, flags, x_back = gl.ag_from_a0(a0, obs, absg)
    d_x = float(np.max(np.abs(x_back - x0)))
    d_ag = float(np.max(np.abs(ag - ag_true)))
    c3 = d_x < 1e-9 and d_ag < 1e-9
    report['round_trip'] = {'stars': n, 'max_abs_x0_error': d_x, 'max_abs_A_G_error': d_ag, 'pass': c3}
    ok &= c3
    # 4
    ag4, f4, _ = gl.ag_from_a0(np.array([0.5, 0.5, 0.5, 0.5, 0.005]), np.array([np.nan, 3.5, 1.0, 1.0, 1.0]), np.array([10.0, 12.0, 3.0, 8.0, 8.0]))
    c4 = (np.isnan(ag4[0]) and (f4[0] & gl.FLAG_NO_COLOUR) and (f4[1] & gl.FLAG_X_CLAMPED) and (f4[2] & gl.FLAG_HRDTOP)
          and not (f4[3] & gl.FLAG_HRDTOP) and (f4[4] & gl.FLAG_A0_BELOW_RANGE) and np.isfinite(ag4[1:]).all())
    report['flags'] = {'A_G': [None if np.isnan(v) else float(v) for v in ag4], 'flags': [int(v) for v in f4], 'pass': bool(c4)}
    ok &= bool(c4)
    # 5 (COS-V2-08b): the tangent above X = 2.5. Continuous at the edge (value and slope), the same as the polynomial inside, and the
    # intrinsic colour of red stars made with the tangent law found again (to 1e-9).
    e = 1e-7
    cont = []
    for name in ('kG', 'kBP', 'kRP'):
        for fit in ('MainSequence', 'HRDTop'):
            c = np.array(gl.COEFFS[fit][name])
            for a0v in (0.0, 0.5, 3.0):
                below = gl.k_ext(c, gl.X_MAX - e, a0v, 'tangent'); above = gl.k_ext(c, gl.X_MAX + e, a0v, 'tangent')
                cont.append(abs(above - below))
    x_in = rng.uniform(-0.05, 2.45, 1000); a_in = rng.uniform(0, 5, 1000); c_g = np.array(gl.COEFFS['MainSequence']['kG'])[:, None]
    same_inside = float(np.max(np.abs(gl.k_ext(c_g, x_in, a_in, 'tangent') - gl.k_poly(c_g, x_in, a_in))))
    x5 = rng.uniform(2.55, 5.0, n)

    def kt(name, x, a0_):
        ms = gl.k_ext(np.array(gl.COEFFS['MainSequence'][name])[:, None], x, a0_, 'tangent')
        top = gl.k_ext(np.array(gl.COEFFS['HRDTop'][name])[:, None], x, a0_, 'tangent')
        return np.where(hrd, top, ms)
    a5 = rng.uniform(0.0, 1.5, n)
    obs5 = x5 + a5 * (kt('kBP', x5, a5) - kt('kRP', x5, a5))
    ag5, f5, xb5 = gl.ag_from_a0(a5, obs5, absg, red='tangent')
    d_x5 = float(np.max(np.abs(xb5 - x5))); d_ag5 = float(np.max(np.abs(ag5 - kt('kG', x5, a5) * a5)))
    c5 = max(cont) < 1e-6 and same_inside == 0.0 and d_x5 < 1e-9 and d_ag5 < 1e-9 and bool(np.all(f5 & gl.FLAG_X_CLAMPED))
    report['tangent'] = {'jump_at_2_5_max': float(max(cont)), 'inside_equal_max_diff': same_inside, 'round_trip_red_stars': n,
                         'max_abs_x0_error': d_x5, 'max_abs_A_G_error': d_ag5, 'pass': bool(c5)}
    ok &= bool(c5)
    report['pass'] = bool(ok)
    print(json.dumps(report, indent=1))
    if a.out:
        json.dump(report, open(a.out, 'w', encoding='utf-8'), indent=1)
    print('ALL', 'PASS' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
