"""COS-V2-08a: the HEALPix interpolation weights dustmaps uses for the Edenhofer et al. 2024 map, without healpy.

dustmaps (edenhofer2023.py, _interp_hpxr2lbd) calls healpy.pixelfunc.get_interp_weights(nside, lon, lat, nest=nest,
lonlat=True). healpy has no Windows wheel, so two implementations are kept here:

- healpy_reference_weights: a line-by-line transcription of what that call runs in healpy 1.20.1 (sdist sha256
  000203dafd09f6cb864147b8308661b405a0f8a9dba10bc0842b7ddfb40717fe):
    lib/healpy/pixelfunc.py  get_interp_weights -> lonlat2thetaphi: theta = pi/2 - radians(lat), phi = radians(lon)
    src/_healpy_pixel_lib.cc ufunc_get_interpol: pointing(theta, phi).normalize(), then Healpix_Base2::get_interpol
    cxxsupport/pointing.cc   normalize: theta = fmodulo(theta, 2pi) (> pi: phi += pi, theta = 2pi - theta); phi = fmodulo(phi, 2pi)
    Healpix_cxx/healpix_base.cc get_interpol (l. 1234-1300), ring_above (l. 50), get_ring_info2 (l. 1150), ring2nest
  It is the reference for the comparison; it is checked against the expected values of healpy's own tests and docstring.
- astropy_healpix_weights: astropy-healpix's bilinear_interpolation_weights (the replacement used for the computation).

install_healpy_shim() puts a minimal `healpy.pixelfunc` module (get_interp_weights only) in sys.modules, so that dustmaps'
own _interp_hpxr2lbd runs unchanged.
"""
import sys
import types

import numpy as np

TWOPI = 2.0 * np.pi
TWOTHIRD = 2.0 / 3.0


def _fmodulo(v1, v2):
    v1 = np.asarray(v1, dtype=np.float64)
    pos = np.where(v1 < v2, v1, np.fmod(v1, v2))
    tmp = np.fmod(v1, v2) + v2
    neg = np.where(tmp == v2, 0.0, tmp)
    return np.where(v1 >= 0, pos, neg)


def _normalize(theta, phi):
    theta = _fmodulo(theta, TWOPI)
    flip = theta > np.pi
    phi = np.where(flip, phi + np.pi, phi)
    theta = np.where(flip, TWOPI - theta, theta)
    return theta, _fmodulo(phi, TWOPI)


def _trunc_int(x):
    # C++ I(x) for a double: truncation toward zero
    return np.trunc(x).astype(np.int64)


def _ring_above(nside, z):
    az = np.abs(z)
    eq = _trunc_int(nside * (2 - 1.5 * z))
    iring = _trunc_int(nside * np.sqrt(3 * (1 - az)))
    polar = np.where(z > 0, iring, 4 * nside - iring - 1)
    return np.where(az <= TWOTHIRD, eq, polar)


def _ring_info2(nside, ring):
    npface = nside * nside
    ncap = (npface - nside) << 1
    npix = 12 * npface
    fact2 = 4.0 / npix
    fact1 = (nside << 1) * fact2
    ring = np.asarray(ring, dtype=np.int64)
    northring = np.where(ring > 2 * nside, 4 * nside - ring, ring)
    cap = northring < nside
    tmp = northring * northring * fact2
    theta_cap = np.arctan2(np.sqrt(np.maximum(tmp * (2 - tmp), 0.0)), 1 - tmp)
    theta_eq = np.arccos(np.clip((2 * nside - northring) * fact1, -1.0, 1.0))
    theta = np.where(cap, theta_cap, theta_eq)
    ringpix = np.where(cap, 4 * northring, 4 * nside)
    shifted = np.where(cap, True, ((northring - nside) & 1) == 0)
    startpix = np.where(cap, 2 * northring * (northring - 1), ncap + (northring - nside) * (4 * nside))
    south = northring != ring
    theta = np.where(south, np.pi - theta, theta)
    startpix = np.where(south, npix - startpix - ringpix, startpix)
    return startpix, ringpix, theta, shifted


def _ring_pair(nside, ring, phi):
    sp, nr, theta, shift = _ring_info2(nside, ring)
    dphi = TWOPI / nr
    tmp = phi / dphi - 0.5 * shift
    i1 = np.where(tmp < 0, _trunc_int(tmp) - 1, _trunc_int(tmp))
    w1 = (phi - (i1 + 0.5 * shift) * dphi) / dphi
    i2 = i1 + 1
    i1 = np.where(i1 < 0, i1 + nr, i1)
    i2 = np.where(i2 >= nr, i2 - nr, i2)
    return sp + i1, sp + i2, 1 - w1, w1, theta


def healpy_reference_weights(nside, lon, lat, nest):
    """(pix (4, N), wgt (4, N)) as healpy.pixelfunc.get_interp_weights(nside, lon, lat, nest=nest, lonlat=True)."""
    lon = np.atleast_1d(np.asarray(lon, dtype=np.float64))
    lat = np.atleast_1d(np.asarray(lat, dtype=np.float64))
    return healpy_reference_weights_thetaphi(nside, np.pi / 2.0 - np.radians(lat), np.radians(lon), nest)


def healpy_reference_weights_thetaphi(nside, theta, phi, nest):
    """(pix (4, N), wgt (4, N)) as healpy.pixelfunc.get_interp_weights(nside, theta, phi, nest=nest) (radians)."""
    from astropy_healpix.core import ring_to_nested
    theta = np.atleast_1d(np.asarray(theta, dtype=np.float64))
    phi = np.atleast_1d(np.asarray(phi, dtype=np.float64))
    theta, phi = _normalize(theta, phi)
    npix = 12 * nside * nside
    z = np.cos(theta)
    ir1 = _ring_above(nside, z)
    ir2 = ir1 + 1
    p0, p1, w0, w1, theta1 = _ring_pair(nside, np.maximum(ir1, 1), phi)
    p2, p3, w2, w3, theta2 = _ring_pair(nside, np.minimum(ir2, 4 * nside - 1), phi)
    north = ir1 == 0
    south = ir2 == 4 * nside
    mid = ~(north | south)
    pix = np.stack([p0, p1, p2, p3]).astype(np.int64)
    wgt = np.stack([w0, w1, w2, w3]).astype(np.float64)
    # mid: bilinear between the two rings
    wt = (theta - theta1) / (theta2 - theta1)
    # north cap (ir1 == 0): rings 2/3 from the first ring, 0/1 from the opposite pixels of that ring
    wtn = theta / theta2
    facn = (1 - wtn) * 0.25
    # south cap (ir2 == 4 nside)
    wts = (theta - theta1) / (np.pi - theta1)
    facs = wts * 0.25
    out_w = np.empty_like(wgt)
    out_p = pix.copy()
    out_w[0] = np.where(mid, wgt[0] * (1 - wt), np.where(north, facn, wgt[0] * (1 - wts) + facs))
    out_w[1] = np.where(mid, wgt[1] * (1 - wt), np.where(north, facn, wgt[1] * (1 - wts) + facs))
    out_w[2] = np.where(mid, wgt[2] * wt, np.where(north, wgt[2] * wtn + facn, facs))
    out_w[3] = np.where(mid, wgt[3] * wt, np.where(north, wgt[3] * wtn + facn, facs))
    out_p[0] = np.where(north, (pix[2] + 2) & 3, pix[0])
    out_p[1] = np.where(north, (pix[3] + 2) & 3, pix[1])
    out_p[2] = np.where(south, ((pix[0] + 2) & 3) + npix - 4, pix[2])
    out_p[3] = np.where(south, ((pix[1] + 2) & 3) + npix - 4, pix[3])
    if nest:
        out_p = ring_to_nested(out_p, nside).astype(np.int64)
    return out_p, out_w


def astropy_healpix_weights(nside, lon, lat, nest):
    """(pix (4, N), wgt (4, N)) from astropy-healpix (the replacement)."""
    import astropy.units as u
    from astropy_healpix import bilinear_interpolation_weights
    lon = np.atleast_1d(np.asarray(lon, dtype=np.float64))
    lat = np.atleast_1d(np.asarray(lat, dtype=np.float64))
    pix, wgt = bilinear_interpolation_weights(lon * u.deg, lat * u.deg, nside, order='nested' if nest else 'ring')
    return np.asarray(pix, dtype=np.int64), np.asarray(wgt, dtype=np.float64)


def install_healpy_shim(weights=astropy_healpix_weights):
    """A minimal healpy.pixelfunc (get_interp_weights with lonlat=True only) for dustmaps' _interp_hpxr2lbd."""
    def get_interp_weights(nside, theta, phi=None, nest=False, lonlat=False):
        if phi is None or not lonlat:
            raise NotImplementedError('the shim implements get_interp_weights(nside, lon, lat, nest=..., lonlat=True) only')
        return weights(nside, theta, phi, nest)
    healpy = types.ModuleType('healpy')
    pixelfunc = types.ModuleType('healpy.pixelfunc')
    pixelfunc.get_interp_weights = get_interp_weights
    pixelfunc.__shim__ = weights.__name__
    healpy.pixelfunc = pixelfunc
    sys.modules['healpy'] = healpy
    sys.modules['healpy.pixelfunc'] = pixelfunc
    return pixelfunc
