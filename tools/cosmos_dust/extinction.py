"""COS-V2-08a: the integrated extinction from the Sun to every star, from the Edenhofer et al. 2024 dust map (no rendering).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/extinction.py --map tmp/cos-v2-08/map/samples_healpix.fits
        [--sets tiles,app] [--input tmp/cos-v2-08/input] [--out tmp/cos-v2-08b/extinction] [--chunk 500000] [--continuity]
        [--sources tmp/cos01/source]
COS-V2-18, the same numbers sooner (the page reads only the 'inner' variant): --inner-only leaves 'noinner' out (its columns are NaN); --reach <pc> reads
the map only as far as the stars go; --part <i>/<n> does the samples i, i + n, ... and keeps them in <out>/part-<i>.npz (one process each), and
--merge <n> puts the parts together. The mean and the std are made at the end from the samples of all parts, in their order, as in one run.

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
COS-V2-08b, the corrections:
- Stars nearer than the first radial cell centre r0 = 68.81 pc (dustmaps returns NaN there: it does not define the case). The map's
  value at r0 holds the whole released inner layer (the "integrated extinction out to 69 pc", Edenhofer et al. 2024 sect. 3.4 and
  appendix "Extinction within the innermost 69 pc": an integral with no radial resolution). Our rule: that extinction is spread evenly
  along the line of sight from the Sun to r0 (a constant density), E(d) = E(r0) d / r0 per sample, the E(r0) of the same interpolation
  (sky weights, log space) as every other star. The paper gives no profile inside 69 pc, so the constant density is the assumption with
  no added structure; it is continuous at r0 by construction (no jump at 68.81 pc) and goes to 0 at the Sun. The paper itself calls most
  of that inner extinction likely spurious (the region is "effectively free of dust", Leike et al. 2020): the stars there are flagged.
- The Gaia law above (BP-RP)0 = 2.5: the tangent (gaia_law.k_ext, red='tangent') is the main value; the edge (COS-V2-08a) is computed
  too, and |tangent - edge| (mean over the samples) is kept as an uncertainty (d_ext).
- Stars without BP-RP: A_G for a typical intrinsic colour (gaia_law.ag_typical: the Mamajek dwarf sequence at their intrinsic M_G),
  with d_col: the change of A_G over the plausible colours at that M_G (colour_domain.Domain, GCNS). Flag NO_COLOUR stays (now: "colour
  unknown, typical colour used").
- The consistency test (flag DOUBTFUL of flags2): the observed point (BP-RP, M_G) inside the GCNS domain, the corrected point
  ((BP-RP)0, M_G - A_G, means over the samples) outside it. A star already outside before the correction is not tested (OUT_BEFORE),
  nor one whose M_G has no domain (NO_DOMAIN). The value is not changed.
- --continuity adds a set 'continuity': 3 directions x distances 50 .. 90 pc (and exactly 60, 65, 68, 68.81, 70, 75), for the table.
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

import colour_domain  # noqa: E402

FLAG_UNDER_MAP = 64   # nearer than the first radial cell centre: the inner layer spread evenly from the Sun (COS-V2-08b)
# (a star beyond the last radial cell centre, 1244.6 pc, stops the run: it cannot happen within 300 pc)
# flags2 (COS-V2-08b)
F2_EXTRAPOLATED_RED = 1   # (BP-RP)0 > 2.5 in at least one sample: the tangent of the law used
F2_DOUBTFUL = 2           # the correction takes the star out of the GCNS domain of its M_G
F2_OUT_BEFORE = 4         # the observed point already outside the domain (not tested)
F2_NO_DOMAIN = 8          # no domain at its M_G (not tested)
F2_TYPICAL_COLOUR = 16    # no BP-RP: the typical colour of its M_G used
COLUMNS = ['ag_mean', 'ag_std', 'a0_mean', 'a0_std', 'e_mean', 'e_std', 'x0_mean',
           'ag_mean_noinner', 'ag_std_noinner', 'a0_mean_noinner', 'a0_std_noinner', 'e_mean_noinner', 'e_std_noinner',
           'ag_edge_mean', 'd_ext', 'd_col']
CONTINUITY_DIRECTIONS = [('rho Oph', 354.0, 17.0), ('Taurus', 171.6, -14.5), ('high latitude', 90.0, 60.0)]
CONTINUITY_DISTANCES = sorted(set([60.0, 65.0, 68.0, 68.81187438964844, 70.0, 75.0] + [50.0 + 0.5 * i for i in range(81)]))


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
        self.hdul = fits.open(path, memmap=True, mode='denywrite')  # COS-V2-18: read only, so the 19.5 GB of the file are not counted as memory of every process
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

    def cut(self, reach):
        """COS-V2-18: only the radial cells the stars nearer than `reach` pc need (what is beyond does not enter their sum)."""
        n = min(self.radii.size, int(np.searchsorted(self.radii, reach, side='right')) + 2)
        self.radii, self.coo_bounds = self.radii[:n], self.coo_bounds[:n + 1]

    def density(self, s):
        """The stored density of sample s (radius, pixel), as its own writable copy, float32 in the order of this machine (COS-V2-18: the same values, sooner)."""
        n = self.radii.size
        d = self.density_hdu.section[s, :n, :] if self.has_samples else self.density_hdu.section[:n, :]
        return np.array(d, dtype=d.dtype.newbyteorder('='), copy=True)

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


def near_rule(dist, r0):
    """COS-V2-08b, stars at d <= r0: where to read the map (dist_q: just above r0, the limit from above, where dustmaps' radial weights
    are 1 - 2e-16 on the first cell; dustmaps gives NaN at r0 itself) and the share of that value they get (d / r0: the constant density
    from the Sun). For d > r0: the star's own distance, share exactly 1."""
    r0 = np.float64(r0)  # the radii are float32 in the file: the next float64 after r0, not the next float32 (7.6e-6 pc on)
    under = dist <= r0
    return under, np.where(under, np.nextafter(r0, np.inf), dist), np.where(under, dist / r0, 1.0)


def map_e(data_log, radii, nside, nest, l, b, dist, chunk):
    """E of one sample at every star (the map, and near_rule under r0)."""
    _, dist_q, share = near_rule(dist, radii[0])
    e = interp_exp(data_log, radii, nside, nest, l, b, dist_q, chunk)
    e *= share
    return e


def consistency_flags(bprp, absg, x0, ag, domain):
    """flags2 bits OUT_BEFORE, NO_DOMAIN, DOUBTFUL (the test, on the means: the observed point (BP-RP, M_G) inside the domain, the
    corrected point ((BP-RP)0, M_G - A_G) outside it; a star without BP-RP is not tested)."""
    nocol = np.isnan(bprp)
    obs_in, obs_def = domain.inside(bprp, absg)
    cor_in, cor_def = domain.inside(x0, absg - ag)
    flags2 = np.zeros(bprp.shape, dtype=np.uint8)
    tested = (~nocol) & obs_def & cor_def
    flags2[(~nocol) & obs_def & ~obs_in] |= F2_OUT_BEFORE
    flags2[(~nocol) & ~(obs_def & cor_def)] |= F2_NO_DOMAIN
    flags2[tested & obs_in & ~cor_in] |= F2_DOUBTFUL
    return flags2


def continuity_set():
    rows = [(l, b, d) for _, l, b in CONTINUITY_DIRECTIONS for d in CONTINUITY_DISTANCES]
    n = len(rows)
    # a K dwarf: BP-RP 1.0, M_G 6 (the colour only sets k_G; the test is about E along the distance)
    return {'l': np.array([r[0] for r in rows]), 'b': np.array([r[1] for r in rows]), 'dist': np.array([r[2] for r in rows]),
            'bprp': np.full(n, 1.0), 'absg': np.full(n, 6.0), 'id': np.zeros(n, dtype='<i8'), 'meta': {'set': 'continuity'}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', required=True)
    ap.add_argument('--sets', default='tiles,app')
    ap.add_argument('--input', default='tmp/cos-v2-08/input')
    ap.add_argument('--out', default='tmp/cos-v2-08b/extinction')
    ap.add_argument('--sources', default='tmp/cos01/source')
    ap.add_argument('--chunk', type=int, default=500000)
    ap.add_argument('--samples', type=int, default=None, help='only the first n samples (tests)')
    ap.add_argument('--continuity', action='store_true')
    ap.add_argument('--inner-only', action='store_true')
    ap.add_argument('--reach', type=float, default=None)
    ap.add_argument('--part', default=None)
    ap.add_argument('--merge', type=int, default=None)
    a = ap.parse_args()
    variants = ('inner',) if a.inner_only else ('inner', 'noinner')
    hi.install_healpy_shim(hi.astropy_healpix_weights)
    import dustmaps
    import astropy_healpix

    names = [n for n in a.sets.split(',') if n]
    sets = {n: read_set(a.input, n) for n in names}
    if a.continuity:
        names.append('continuity')
        sets['continuity'] = continuity_set()
    typical = colour_domain.TypicalColour(os.path.join(a.sources, 'mamajek-dwarfs.txt'))
    domain = colour_domain.Domain(os.path.join(a.sources, 'gcns-main.csv'))
    l = np.concatenate([sets[n]['l'] for n in names])
    b = np.concatenate([sets[n]['b'] for n in names])
    dist = np.concatenate([sets[n]['dist'] for n in names])
    bprp = np.concatenate([sets[n]['bprp'] for n in names])
    absg = np.concatenate([sets[n]['absg'] for n in names])
    m = SampleMap(a.map)
    if a.reach is not None:
        m.cut(a.reach)
    radii = m.radii
    # dustmaps' interpolation gives NaN at d <= r0 (searchsorted: r0 itself has no cell below it): near_rule
    under = near_rule(dist, radii[0])[0]
    beyond = dist >= radii[-1]
    if beyond.any():
        raise ValueError(f'{int(beyond.sum())} stars at or beyond the last radial cell centre ({radii[-1]:.1f} pc)')
    inside = ~under
    nocol = np.isnan(bprp)
    ns = m.n_samples if a.samples is None else min(a.samples, m.n_samples)
    print(f'map {a.map}: nside {m.nside}, nest {m.nest}, {radii.size} radii {radii[0]:.3f}..{radii[-1]:.3f} pc, {m.n_samples} samples (using {ns});'
          f' stars {l.size} ({inside.sum()} inside, {under.sum()} under the first radius, {beyond.sum()} beyond)', flush=True)

    # the per-sample values are kept (float64, stars x samples: in dustmaps the samples of a star are contiguous in memory, and numpy's
    # sum order depends on it), so that the mean and std are numpy's over the last axis, as dustmaps' mode='mean' / 'std'
    per = {v: {'e': np.empty((l.size, ns)), 'ag': np.empty((l.size, ns))} for v in variants}
    x0_sum = np.zeros(l.size)
    edge_sum = np.zeros(l.size); d_ext_sum = np.zeros(l.size); d_col_sum = np.zeros(l.size)
    red_any = np.zeros(l.size, dtype=bool)
    flags_all = None
    t0 = time.time()
    todo = list(range(ns)) if a.part is None else list(range(int(a.part.split('/')[0]), ns, int(a.part.split('/')[1])))
    if a.merge is not None:
        todo = []
        for i in range(a.merge):
            z = np.load(os.path.join(a.out, f'part-{i}.npz'))
            if not np.array_equal(z['ids'], np.concatenate([sets[n]['id'] for n in names])) or not np.array_equal(z['dist'], dist):
                raise ValueError(f'part-{i}.npz: other stars')
            for v in variants:
                per[v]['e'][:, z['samples']] = z[f'e_{v}']; per[v]['ag'][:, z['samples']] = z[f'ag_{v}']
            todo += list(z['samples']); x0_sum += z['x0']; edge_sum += z['edge']; d_ext_sum += z['d_ext']; d_col_sum += z['d_col']; red_any |= z['red']
            flags_all = z['flags'] if flags_all is None else (flags_all | z['flags'])
        if sorted(todo) != list(range(ns)):
            raise ValueError(f'the parts hold the samples {sorted(todo)}')
        todo = []
    for s in todo:
        raw = m.density(s)
        inner = m.inner(s)
        for variant in variants:
            dens = raw.copy() if variant == 'inner' and len(variants) > 1 else raw
            data_log = integrated_log(dens, m.coo_bounds, inner if variant == 'inner' else None)
            e = map_e(data_log, radii, m.nside, m.nest, l, b, dist, a.chunk)
            del data_log, dens
            a0 = gaia_law.a0_from_e(e)
            ag, flags, x0 = gaia_law.ag_from_a0(a0, bprp, absg, red='tangent')
            ag_t, x_t, d_col = gaia_law.ag_typical(a0[nocol], absg[nocol], typical, domain.at)
            ag[nocol] = ag_t
            per[variant]['e'][:, s] = e
            per[variant]['ag'][:, s] = ag
            if variant == 'inner':
                x0 = np.where(nocol, 0.0, x0)
                x0[nocol] = x_t
                x0_sum += x0
                d_col_sum[nocol] += d_col
                red = (~nocol) & (x0 > gaia_law.X_MAX)
                red_any |= red | (nocol & (x0 > gaia_law.X_MAX))
                ag_e = ag.copy()
                if red.any():
                    ag_e[red] = gaia_law.ag_from_a0(a0[red], bprp[red], absg[red], red='edge')[0]
                ag_e[nocol] = gaia_law.ag_typical(a0[nocol], absg[nocol], typical, domain.at, red='edge')[0]
                edge_sum += ag_e
                d_ext_sum += np.abs(ag - ag_e)
                flags_all = flags if flags_all is None else (flags_all | flags)
        print(f'  sample {s + 1}/{ns} done, {time.time() - t0:.0f} s', flush=True)
    m.close()
    if a.part is not None:
        os.makedirs(a.out, exist_ok=True)
        np.savez(os.path.join(a.out, f"part-{int(a.part.split('/')[0])}.npz"), ids=np.concatenate([sets[n]['id'] for n in names]), dist=dist, samples=np.array(todo), x0=x0_sum, edge=edge_sum, d_ext=d_ext_sum,
                 d_col=d_col_sum, red=red_any, flags=flags_all, **{f'{c}_{v}': per[v][c][:, todo] for v in variants for c in ('e', 'ag')})
        print(f'part {a.part}: samples {todo}', flush=True)
        return 0

    res = {}
    for variant in ('inner', 'noinner'):
        sfx = '' if variant == 'inner' else '_noinner'
        if variant not in variants:
            for c in ('e', 'a0', 'ag'):
                res[f'{c}_mean{sfx}'] = res[f'{c}_std{sfx}'] = np.full(l.size, np.nan)
            continue
        e_s = per[variant]['e']
        a0_s = gaia_law.a0_from_e(e_s)
        res['e_mean' + sfx], res['e_std' + sfx] = e_s.mean(axis=-1), e_s.std(axis=-1)
        res['a0_mean' + sfx], res['a0_std' + sfx] = a0_s.mean(axis=-1), a0_s.std(axis=-1)
        res['ag_mean' + sfx], res['ag_std' + sfx] = per[variant]['ag'].mean(axis=-1), per[variant]['ag'].std(axis=-1)
        del a0_s
    del per
    res['x0_mean'] = x0_sum / ns
    res['ag_edge_mean'] = edge_sum / ns
    res['d_ext'] = d_ext_sum / ns
    res['d_col'] = d_col_sum / ns
    flags_all = flags_all.astype(np.uint8)
    flags_all[under] |= FLAG_UNDER_MAP
    # the consistency test, on the means: observed point inside the domain, corrected point outside
    flags2 = consistency_flags(bprp, absg, res['x0_mean'], res['ag_mean'], domain)
    flags2[red_any] |= F2_EXTRAPOLATED_RED
    flags2[nocol] |= F2_TYPICAL_COLOUR

    os.makedirs(a.out, exist_ok=True)
    start = 0
    for n in names:
        cnt = sets[n]['l'].size
        sl = slice(start, start + cnt)
        start += cnt
        parts = [sets[n]['id'].astype('<i8').tobytes()]
        parts += [res[c][sl].astype('<f4').tobytes() for c in COLUMNS]
        parts.append(flags_all[sl].tobytes())
        parts.append(flags2[sl].tobytes())
        with open(os.path.join(a.out, f'{n}.bin'), 'wb') as f:
            for p in parts:
                f.write(p)
        meta = {
            'set': n, 'count': int(cnt), 'layout': ['source_id (int64)'] + [f'{c} (float32)' for c in COLUMNS] + ['flags (uint8)', 'flags2 (uint8)'],
            'columns': COLUMNS, 'main': {'A_G': 'ag_mean', 'sigma': 'ag_std', 'variant': 'inner (dustmaps default)'},
            'flags': {'NO_COLOUR': gaia_law.FLAG_NO_COLOUR, 'X_CLAMPED': gaia_law.FLAG_X_CLAMPED, 'A0_BELOW_RANGE': gaia_law.FLAG_A0_BELOW_RANGE,
                      'A0_ABOVE_RANGE': gaia_law.FLAG_A0_ABOVE_RANGE, 'HRDTOP': gaia_law.FLAG_HRDTOP, 'NO_ABSG': gaia_law.FLAG_NO_ABSG,
                      'UNDER_MAP': FLAG_UNDER_MAP, 'NOT_UNIQUE': gaia_law.FLAG_NOT_UNIQUE},
            'flags2': {'EXTRAPOLATED_RED': F2_EXTRAPOLATED_RED, 'DOUBTFUL': F2_DOUBTFUL, 'OUT_BEFORE': F2_OUT_BEFORE, 'NO_DOMAIN': F2_NO_DOMAIN,
                       'TYPICAL_COLOUR': F2_TYPICAL_COLOUR},
            'flagNotes': {'X_CLAMPED': 'the intrinsic colour, in any sample, outside -0.06..2.5 (outside the Gaia extinction-law range): the tangent above 2.5, the edge below -0.06',
                          'A0_BELOW_RANGE': 'A0 < 0.01 in any sample: the law evaluated as it is (A_G < 0.01 mag)',
                          'UNDER_MAP': 'nearer than 68.81 pc: the inner layer spread evenly from the Sun, E(d) = E(r0) d / r0',
                          'NO_COLOUR': 'no BP-RP: A_G for the typical colour of its M_G (x0_mean holds it), d_col its uncertainty from the colour',
                          'd_ext': 'mean over the samples of |A_G(tangent) - A_G(edge)|; 0 where the law is not extrapolated'},
            'domain': domain.describe(), 'typicalColour': {'source': 'Mamajek dwarf sequence (mamajek-dwarfs.txt), Bp-Rp and M_G', 'rows': int(typical.bprp.size), 'droppedNotMonotonic': typical.dropped},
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
