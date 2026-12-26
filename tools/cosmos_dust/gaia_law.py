"""COS-V2-08a: from the unitless ZGR23 extinction E of the Edenhofer et al. 2024 map to the extinction in the Gaia G band.

Only published relations, no invented constant factor:

1. E -> A0 (monochromatic extinction at 550 nm, the A0 of the Gaia law below).
   Edenhofer et al. 2024 (A&A 685, A82; arXiv:2308.01295, main.tex l. 255, footnote 1 of sect. 3): "The ZGR23 extinction is in
   arbitrary units but can be translated to an extinction at any given wavelength by using the extinction curve published at
   https://doi.org/10.5281/zenodo.7692680." (l. 589-591: they multiply by 2.8 for Johnson V, lambda = 540 nm.)
   Zhang, Green & Rix 2023, Zenodo 7692680 (record 7811871, v1.2), README.md l. 36: "The extinction value (in mag) is given by
   multiplying the extinction curve and `E`"; extinction_curve.txt (sha256 975e85a0...ca58) gives R(542 nm) = 2.766111135482788 and
   R(552 nm) = 2.658158779144287. R(550 nm) is their linear interpolation (the curve is tabulated every 10 nm): 2.679748664.
2. A0 -> A_G with the official Gaia EDR3 extinction law (https://www.cosmos.esa.int/web/gaia/edr3-extinction-law; Fitzpatrick et al.
   2019 extinction curve; Riello et al. 2021): k_m = A_m / A0 = a1 + a2 X + a3 X^2 + a4 X^3 + a5 A0 + a6 A0^2 + a7 A0^3 + a8 A0 X
   + a9 A0 X^2 + a10 X A0^2, with X = (BP-RP)0, the intrinsic colour. Coefficients: Fitz19_EDR3_extinctionlawcoefficients.zip
   (sha256 828ee1ce022ea7fa55c1a804389ea4e4a34522eb18064cf06915d41463eabc3b), files Fitz19_EDR3_MainSequence.csv and
   Fitz19_EDR3_HRDTop.csv, rows Xname = "BPRP", Kname = kG / kBP / kRP. Validity stated there: -0.06 < (BP-RP)0 < 2.5 and
   0.01 < A0 < 20 ("do not extrapolate").
   - The fit: HRDTop ("giants and the top of the main sequence, up to M_G ~ 5 mag") when the observed M_G < 5, else MainSequence.
   - The intrinsic colour: the X with X + A0 (k_BP(X, A0) - k_RP(X, A0)) = (BP-RP)obs, solved by bisection (a fixed-point iteration
     oscillates for red stars and large A0), on a bracket checked at both ends; the slope of the left side at the solution is
     checked to be positive (one solution), else the star is flagged.
   - X outside [-0.06, 2.5]: the star is flagged (FLAG_X_CLAMPED: "outside the Gaia extinction-law range"). With red='edge' the
     polynomial is evaluated at the nearest edge (COS-V2-08a). COS-V2-08b, red='tangent' (the main value from then on, the user's
     choice after the comparison of the two): above X = 2.5 every k (kG, kBP, kRP alike, so the intrinsic colour too) follows the
     straight line that touches the polynomial at X = 2.5 (its value and its slope in X there, at the star's A0); below -0.06 the edge.
     The edge on the red side overestimates A_G for the reddest stars (kG falls with X: the G band moves to longer wavelengths, where
     the dust absorbs less); the tangent keeps that trend going. The difference between the two is kept as an uncertainty.
   - A0 < 0.01: the polynomial is evaluated as it is (A_G < 0.01 mag there; the A0 terms vanish) and the star is flagged.
   - No BP-RP: ag_from_a0 gives no A_G (NaN), flagged; COS-V2-08b: ag_typical gives one for a typical colour (colour_domain.py).
"""
import numpy as np

R_542 = 2.766111135482788
R_552 = 2.658158779144287
R_550 = R_542 + (550.0 - 542.0) / (552.0 - 542.0) * (R_552 - R_542)

X_MIN, X_MAX = -0.06, 2.5
A0_MIN, A0_MAX = 0.01, 20.0
HRDTOP_ABSG = 5.0

# Columns: Intercept, X, X2, X3, A, A2, A3, XA, AX2, XA2 (rows Xname = "BPRP")
COEFFS = {
    'MainSequence': {
        'kG': [0.995969721536602, -0.159726460302015, 0.0122380738156057, 0.00090726555099859, -0.0377160263914123,
               0.00151347495244888, -2.52364537395142e-05, 0.0114522658102451, -0.000936914989014318, -0.000260296774134201],
        'kBP': [1.15363197483424, -0.0814012991657388, -0.036013023976704, 0.0192143585568966, -0.022397548243016,
                0.000840562680547171, -1.31018008013549e-05, 0.00660124080271006, -0.000882247501989453, -0.000111215755291684],
        'kRP': [0.66320787941067, -0.0179847164933981, 0.000493769449961458, -0.00267994405695751, -0.00651422146709376,
                3.30179903473159e-05, 1.57894227641527e-06, -7.9800898337247e-05, 0.000255679812110045, 1.10476584967393e-05],
    },
    'HRDTop': {
        'kG': [0.996727636184546, -0.161532912039159, 0.0121894634053956, 0.00108655443373807, -0.0378418720324357,
               0.00150218619071414, -2.43558666819941e-05, 0.0119452762544019, -0.000900410348061063, -0.000285148019567325],
        'kBP': [1.15477509956089, -0.0860151175561996, -0.0302071198654238, 0.0140420820336445, -0.0223968266786066,
                0.000823544766886717, -1.20366204386921e-05, 0.00699684361199003, -0.000499920649896623, -0.000148686538559682],
        'kRP': [0.662595389120923, -0.0167121614962357, -0.00144198404916194, -0.00133749382473256, -0.00655783097133718,
                3.36125225635362e-05, 1.61356747065676e-06, 2.20748538619438e-05, 0.000178453487002225, 1.0336186431516e-05],
    },
}

FLAG_NO_COLOUR = 1
FLAG_X_CLAMPED = 2
FLAG_A0_BELOW_RANGE = 4
FLAG_A0_ABOVE_RANGE = 8
FLAG_HRDTOP = 16
FLAG_NO_ABSG = 32
FLAG_NOT_UNIQUE = 128  # the colour equation's slope is not positive at the solution (another solution may exist)


def k_poly(c, x, a0):
    """k = A_m / A0 for the coefficient row c (10 values), at X = x and A0 = a0 (arrays)."""
    return (c[0] + c[1] * x + c[2] * x ** 2 + c[3] * x ** 3 + c[4] * a0 + c[5] * a0 ** 2 + c[6] * a0 ** 3
            + c[7] * a0 * x + c[8] * a0 * x ** 2 + c[9] * x * a0 ** 2)


def k_slope(c, x, a0):
    """d k / d X of k_poly."""
    return c[1] + 2 * c[2] * x + 3 * c[3] * x ** 2 + c[7] * a0 + 2 * c[8] * a0 * x + c[9] * a0 ** 2


def k_ext(c, x, a0, red='edge'):
    """k_poly inside [X_MIN, X_MAX]; the edge below X_MIN; above X_MAX the edge (red='edge') or the tangent at X_MAX (red='tangent')."""
    xc = np.clip(x, X_MIN, X_MAX)
    k = k_poly(c, xc, a0)
    if red == 'tangent':
        k = k + k_slope(c, X_MAX, a0) * np.maximum(x - X_MAX, 0.0)
    elif red != 'edge':
        raise ValueError(red)
    return k


def a0_from_e(e):
    return R_550 * np.asarray(e, dtype=np.float64)


def ag_from_a0(a0, bprp_obs, absg, tol=1e-11, red='edge'):
    """(A_G, flags, X0) for arrays a0, observed BP-RP (NaN: none) and observed M_G (NaN: none; MainSequence fit then). red: k_ext."""
    a0 = np.asarray(a0, dtype=np.float64)
    bprp_obs = np.broadcast_to(np.asarray(bprp_obs, dtype=np.float64), a0.shape)
    absg = np.broadcast_to(np.asarray(absg, dtype=np.float64), a0.shape)
    flags = np.zeros(a0.shape, dtype=np.uint8)
    hrd = absg < HRDTOP_ABSG
    flags[hrd] |= FLAG_HRDTOP
    flags[np.isnan(absg)] |= FLAG_NO_ABSG
    nocol = np.isnan(bprp_obs)
    flags[nocol] |= FLAG_NO_COLOUR
    flags[a0 < A0_MIN] |= FLAG_A0_BELOW_RANGE
    flags[a0 > A0_MAX] |= FLAG_A0_ABOVE_RANGE

    cg, cbp, crp = coeffs_for(hrd, 'kG'), coeffs_for(hrd, 'kBP'), coeffs_for(hrd, 'kRP')
    obs = np.where(nocol, 0.0, bprp_obs)

    def lhs(x):
        return x + a0 * (k_ext(cbp, x, a0, red) - k_ext(crp, x, a0, red))
    lo = obs - 2.0 * a0 - 1.0
    hi = obs + 1.0
    if not ((lhs(lo) < obs).all() and (lhs(hi) > obs).all()):
        raise RuntimeError('the intrinsic colour is not bracketed')
    while True:
        mid = 0.5 * (lo + hi)
        below = lhs(mid) < obs
        lo = np.where(below, mid, lo)
        hi = np.where(below, hi, mid)
        if float(np.max(hi - lo)) < tol:
            break
    x = 0.5 * (lo + hi)
    slope = (lhs(x + 1e-6) - lhs(x - 1e-6)) / 2e-6
    flags[(~nocol) & (slope <= 0)] |= FLAG_NOT_UNIQUE
    clamped = (~nocol) & ((x < X_MIN) | (x > X_MAX))
    flags[clamped] |= FLAG_X_CLAMPED
    ag = k_ext(cg, x, a0, red) * a0
    ag = np.where(nocol, np.nan, ag)
    return ag, flags, np.where(nocol, np.nan, x)


def coeffs_for(hrd, name):
    """The coefficient rows (10, *shape): HRDTop where hrd, else MainSequence."""
    ms = np.array(COEFFS['MainSequence'][name])
    top = np.array(COEFFS['HRDTop'][name])
    return np.where(hrd[None, ...], top.reshape((10,) + (1,) * hrd.ndim), ms.reshape((10,) + (1,) * hrd.ndim))


def ag_typical(a0, absg, typical, domain_at, red='tangent', tol=1e-12, max_iterations=200):
    """COS-V2-08b, a star without BP-RP: (A_G, X, dCol). X: the typical intrinsic colour (typical: M_G -> BP-RP, colour_domain.py)
    at the star's intrinsic M_G (M_G - A_G: iterated from the observed one until A_G moves by less than tol; it converges, the
    change of A_G per iteration being about A0 |dkG/dX| |dX/dM_G| < 1 over the range; not converging stops the run); A_G = kG(X, A0) A0 (k_ext). dCol: the largest
    change of A_G when X goes to either end of the plausible colours at that M_G (domain_at: M_G -> (lo, hi), NaN where undefined:
    then FALLBACK_RANGE); kG is monotonic in X over the range, so the ends bound it. The fit (HRDTop / MainSequence) by the observed
    M_G, as ag_from_a0."""
    a0 = np.asarray(a0, dtype=np.float64)
    absg = np.broadcast_to(np.asarray(absg, dtype=np.float64), a0.shape)
    hrd = absg < HRDTOP_ABSG
    cg = coeffs_for(hrd, 'kG')
    ag = np.zeros(a0.shape)
    for _ in range(max_iterations):
        x = typical(absg - ag)
        nxt = k_ext(cg, x, a0, red) * a0
        moved = np.abs(nxt - ag)
        ag = nxt
        if not np.any(moved > tol):
            break
    else:
        raise RuntimeError(f'ag_typical: no fixed point after {max_iterations} iterations (largest step {float(np.nanmax(moved)):.3g})')
    x = typical(absg - ag)
    lo, hi = domain_at(absg - ag)
    lo = np.where(np.isfinite(lo), lo, FALLBACK_RANGE[0])
    hi = np.where(np.isfinite(hi), hi, FALLBACK_RANGE[1])
    d_col = np.maximum(np.abs(k_ext(cg, lo, a0, red) * a0 - ag), np.abs(k_ext(cg, hi, a0, red) * a0 - ag))
    return ag, x, d_col


# the colours of the whole nearby HR diagram (GCNS, the 0.5 .. 99.5 percentiles over every M_G bin, rounded outwards): the range used
# for dCol where the domain of the M_G is undefined
FALLBACK_RANGE = (-0.25, 5.1)
