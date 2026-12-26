"""COS-V2-08a: the integrated extinction from the Sun to every star, from the Edenhofer et al. 2024 dust map (no rendering).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/extinction.py --map tmp/cos-v2-08/map/samples_healpix.fits
        [--sets tiles,app] [--input tmp/cos-v2-08/input] [--out tmp/cos-v2-08/extinction] [--chunk 500000]

What dustmaps 1.0.14 does for Edenhofer2023Query(load_samples=True, integrated=True).query(..., mode='samples'), done one posterior
sample at a time (the 12 samples together, 19.5 GB plus the in-place sum, do not fit in this machine's memory):
  density (float32, as stored) x diff(radial pixel boundaries) -> + the integrated inner layer (<= 68.8 pc) on the first radial cell
  -> cumulative sum along the distance -> log -> dustmaps' own _interp_hpxr2lbd (HEALPix bilinear weights on the sky, linear between
  radial cell centres, in log space) -> exp. The equality with dustmaps' loader is checked by check_integration.py on a synthetic FITS.
The HEALPix weights come from astropy-healpix through the shim of healpix_interp.py (healpy has no Windows wheel); its equality with
healpy is checked by check_healpix.py.

Two variants, both written: 'inner' (dustmaps' default: the inner layer added, as Edenhofer et al. suggest "to correct integrated LOS
predictions" and to be consistent with ZGR23) and 'noinner' (the map alone; the article calls the inner layer "likely spurious").
The main result is 'inner' (decided before any comparison).

Per star and sample: E (ZGR23, unitless) -> A0 = R(550 nm) E -> A_G by the Gaia EDR3 law (gaia_law.py). Then the mean and the standard
deviation (ddof 0, as dustmaps' mode='std') over the 12 samples, of E, A0 and A_G.
Stars nearer than the first radial cell centre (68.81 pc; the map starts there and dustmaps returns NaN): A = 0, flagged UNDER_MAP.
Output per set: <out>/<set>.bin (n x int64 source_id, then float32 arrays in the order of <set>.json 'columns') and <set>.json.
"""
import argparse
import json
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gaia_law  # noqa: E402
import healpix_interp as hi  # noqa: E402

FLAG_UNDER_MAP = 64   # nearer than the first radial cell centre: extinction 0 (set, not measured)
# (a star beyond the last radial cell centre, 1244.6 pc, stops the run: it cannot happen within 300 pc)
COLUMNS = ['ag_mean', 'ag_std', 'a0_mean', 'a0_std', 'e_mean', 'e_std', 'x0_mean',
           'ag_mean_noinner', 'ag_std_noinner', 'a0_mean_noinner', 'a0_std_noinner', 'e_mean_noinner', 'e_std_noinner']


def read_set(input_dir, name):
    meta = json.load(open(os.path.join(input_dir, f'{name}.json'), encoding='utf-8'))
    n = meta['count']
    raw = np.fromfile(os.path.join(input_dir, f'{name}.bin'), dtype=np.uint8)
    if raw.size != n * 8 * 6:
        raise ValueError(f'{name}.bin: {raw.size} bytes, expected {n * 48}')
    f = raw[: n * 40].view('<f8').reshape(5, n)
    ids = raw[n * 40:].view('<i8')
    return {'l': f[0], 'b': f[1], 'dist': f[2], 'bprp': f[3], 'absg': f[4], 'id': ids, 'meta': meta}


class SampleMap:
    """The map file, read one sample at a time (or the single 'mean' cube for a file without samples)."""

    def __init__(self, path):
        from astropy.io import fits
        self.path = path
        self.hdul = fits.open(path, memmap=True)
        self.density_hdu = None
        self.inner_hdu = None
        for hdu in self.hdul:
            nm = hdu.name.lower()
            if nm in ('mean', 'samples', 'healpix times distance'):
                self.density_hdu = hdu
                self.nside = int(hdu.header['NSIDE'])
                self.nest = hdu.header['ORDERING'].lower().startswith('nest')
            elif isinstance(hdu, fits.BinTableHDU):
                if hdu.data.names == ['radial pixel centers']:
                    self.radii = np.asarray(hdu.data['radial pixel centers'])
                elif hdu.data.names == ['radial pixel boundaries']:
                    self.coo_bounds = np.asarray(hdu.data['radial pixel boundaries'])
            elif nm.startswith('mean of integrated inner') or nm.startswith('integrated inner') or nm.startswith('samples of integrated inner'):
                self.inner_hdu = hdu
        shape = self.density_hdu.shape
        self.n_samples = shape[0] if len(shape) == 3 else 1
        self.has_samples = len(shape) == 3

    def density(self, s):
        """The stored density of sample s (radius, pixel), as its own writable copy with the stored dtype."""
        d = self.density_hdu.section[s] if self.has_samples else self.density_hdu.section[:, :]
        return np.array(d, copy=True)

    def inner(self, s):
        if self.inner_hdu is None:
            return None
        d = self.inner_hdu.section[s] if (self.has_samples and len(self.inner_hdu.shape) == 2) else self.inner_hdu.section[:]
        return np.array(d, copy=True)

    def close(self):
        self.hdul.close()


def integrated_log(density, coo_bounds, inner):
    """dustmaps' integrated=True steps on one sample (in place on `density`, same dtype and order of operations)."""
    dvol = np.diff(coo_bounds)
    np.multiply(dvol[:, np.newaxis], density, out=density)
    if inner is not None:
        density[..., 0, :] += inner
    np.cumsum(density, axis=-2, out=density)
    np.log(density, out=density)
    return density


def interp_exp(data_log, radii, nside, nest, l, b, dist, chunk):
    """dustmaps' _interp_hpxr2lbd in chunks of stars (memory), then one np.exp over all of them: numpy's vectorised exp and its
    scalar path for the last elements of an array can differ by one unit in the last place, so exp per chunk would not be
    bit-identical to dustmaps' single exp (found by check_integration.py: <= 2.2e-15)."""
    from dustmaps.edenhofer2023 import _interp_hpxr2lbd
    out = np.empty(l.size, dtype=np.float64)
    for a in range(0, l.size, chunk):
        sl = slice(a, min(a + chunk, l.size))
        out[sl] = _interp_hpxr2lbd(data_log, radii, nside, nest, l[sl], b[sl], dist[sl])
    return np.exp(out, out=out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', required=True)
    ap.add_argument('--sets', default='tiles,app')
    ap.add_argument('--input', default='tmp/cos-v2-08/input')
    ap.add_argument('--out', default='tmp/cos-v2-08/extinction')
    ap.add_argument('--chunk', type=int, default=500000)
    ap.add_argument('--samples', type=int, default=None, help='only the first n samples (tests)')
    a = ap.parse_args()
    hi.install_healpy_shim(hi.astropy_healpix_weights)
    import dustmaps
    import astropy_healpix

    names = a.sets.split(',')
    sets = {n: read_set(a.input, n) for n in names}
    l = np.concatenate([sets[n]['l'] for n in names])
    b = np.concatenate([sets[n]['b'] for n in names])
    dist = np.concatenate([sets[n]['dist'] for n in names])
    bprp = np.concatenate([sets[n]['bprp'] for n in names])
    absg = np.concatenate([sets[n]['absg'] for n in names])
    m = SampleMap(a.map)
    radii = m.radii
    under = dist < radii[0]
    beyond = dist >= radii[-1]
    if beyond.any():
        raise ValueError(f'{int(beyond.sum())} stars at or beyond the last radial cell centre ({radii[-1]:.1f} pc)')
    inside = ~under
    li, bi, di = l[inside], b[inside], dist[inside]
    ns = m.n_samples if a.samples is None else min(a.samples, m.n_samples)
    print(f'map {a.map}: nside {m.nside}, nest {m.nest}, {radii.size} radii {radii[0]:.3f}..{radii[-1]:.3f} pc, {m.n_samples} samples (using {ns});'
          f' stars {l.size} ({inside.sum()} inside, {under.sum()} under the first radius, {beyond.sum()} beyond)', flush=True)

    # the per-sample values are kept (float64, stars x samples: in dustmaps the samples of a star are contiguous in memory, and numpy's
    # sum order depends on it), so that the mean and std are numpy's over the last axis, as dustmaps' mode='mean' / 'std'
    per = {v: {'e': np.empty((l.size, ns)), 'ag': np.empty((l.size, ns))} for v in ('inner', 'noinner')}
    x0_sum = np.zeros(l.size)
    flags_all = None
    t0 = time.time()
    for s in range(ns):
        raw = m.density(s)
        inner = m.inner(s)
        for variant in ('inner', 'noinner'):
            dens = raw.copy() if variant == 'inner' else raw
            data_log = integrated_log(dens, m.coo_bounds, inner if variant == 'inner' else None)
            e = np.zeros(l.size)
            e[inside] = interp_exp(data_log, radii, m.nside, m.nest, li, bi, di, a.chunk)
            del data_log, dens
            a0 = gaia_law.a0_from_e(e)
            ag, flags, x0 = gaia_law.ag_from_a0(a0, bprp, absg)
            ag = np.where(inside, ag, np.where(np.isnan(bprp), np.nan, 0.0))
            per[variant]['e'][:, s] = e
            per[variant]['ag'][:, s] = ag
            if variant == 'inner':
                x0_sum += np.where(np.isnan(x0), 0.0, x0)
                flags_all = flags if flags_all is None else (flags_all | flags)
        print(f'  sample {s + 1}/{ns} done, {time.time() - t0:.0f} s', flush=True)
    m.close()

    res = {}
    for variant in ('inner', 'noinner'):
        sfx = '' if variant == 'inner' else '_noinner'
        e_s = per[variant]['e']
        a0_s = gaia_law.a0_from_e(e_s)
        res['e_mean' + sfx], res['e_std' + sfx] = e_s.mean(axis=-1), e_s.std(axis=-1)
        res['a0_mean' + sfx], res['a0_std' + sfx] = a0_s.mean(axis=-1), a0_s.std(axis=-1)
        res['ag_mean' + sfx], res['ag_std' + sfx] = per[variant]['ag'].mean(axis=-1), per[variant]['ag'].std(axis=-1)
        del a0_s
    del per
    res['x0_mean'] = np.where(np.isnan(bprp), np.nan, x0_sum / ns)
    flags_all = flags_all.astype(np.uint8)
    flags_all[under] |= FLAG_UNDER_MAP
    # under the map the colour and range flags of the law do not apply (A is 0, set)
    flags_all[under] &= np.uint8(FLAG_UNDER_MAP | gaia_law.FLAG_NO_COLOUR | gaia_law.FLAG_HRDTOP | gaia_law.FLAG_NO_ABSG)

    os.makedirs(a.out, exist_ok=True)
    start = 0
    for n in names:
        cnt = sets[n]['l'].size
        sl = slice(start, start + cnt)
        start += cnt
        parts = [sets[n]['id'].astype('<i8').tobytes()]
        parts += [res[c][sl].astype('<f4').tobytes() for c in COLUMNS]
        parts.append(flags_all[sl].tobytes())
        with open(os.path.join(a.out, f'{n}.bin'), 'wb') as f:
            for p in parts:
                f.write(p)
        meta = {
            'set': n, 'count': int(cnt), 'layout': ['source_id (int64)'] + [f'{c} (float32)' for c in COLUMNS] + ['flags (uint8)'],
            'columns': COLUMNS, 'main': {'A_G': 'ag_mean', 'sigma': 'ag_std', 'variant': 'inner (dustmaps default)'},
            'flags': {'NO_COLOUR': gaia_law.FLAG_NO_COLOUR, 'X_CLAMPED': gaia_law.FLAG_X_CLAMPED, 'A0_BELOW_RANGE': gaia_law.FLAG_A0_BELOW_RANGE,
                      'A0_ABOVE_RANGE': gaia_law.FLAG_A0_ABOVE_RANGE, 'HRDTOP': gaia_law.FLAG_HRDTOP, 'NO_ABSG': gaia_law.FLAG_NO_ABSG,
                      'UNDER_MAP': FLAG_UNDER_MAP, 'NOT_UNIQUE': gaia_law.FLAG_NOT_UNIQUE},
            'flagNotes': {'X_CLAMPED': 'the intrinsic colour, in any sample, outside -0.06..2.5: the law evaluated at the edge',
                          'A0_BELOW_RANGE': 'A0 < 0.01 in any sample: the law evaluated as it is (A_G < 0.01 mag)',
                          'UNDER_MAP': 'nearer than the first radial cell centre of the map: A = 0, set (not measured)',
                          'NO_COLOUR': 'no BP-RP: A_G NaN; A0 and E are given'},
            'map': {'file': os.path.basename(a.map), 'nside': m.nside, 'nest': bool(m.nest), 'radii': [float(radii[0]), float(radii[-1])],
                    'samples': ns, 'R550': gaia_law.R_550},
            'versions': {'numpy': np.__version__, 'dustmaps': getattr(dustmaps, '__version__', 'unknown'), 'astropy_healpix': astropy_healpix.__version__},
            'stdDdof': 0,
        }
        json.dump(meta, open(os.path.join(a.out, f'{n}.json'), 'w', encoding='utf-8'), indent=1)
        print(f'{n}: {cnt} stars -> {os.path.join(a.out, n + ".bin")}', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
