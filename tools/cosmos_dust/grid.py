"""COS-V2-09: the dust of the Edenhofer et al. 2024 map (its posterior MEAN, mean_and_std_healpix.fits) as a Cartesian grid of the
extinction density A0 per parsec, centred on the Sun, for the probe (the extinction along any camera-star line). No rendering here.

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py build --sizes 128,192,256
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py reference      (A0 Sun-star through the map, every tiles star)
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py check --size 192 (known points of the map against the grid)

The density along a line of sight (one HEALPix pixel), the same integral dustmaps forms (extinction.integrated_log): the cumulative E at
the radial cell centres r_i is E_i = inner + sum_{j <= i} dens_j dvol_j (dens: the stored density, dvol: the radial cell widths). The
grid takes the density that, integrated from the Sun, gives exactly these E_i with E linear between the centres:
  - between r_{i-1} and r_i: dens_i dvol_i / (r_i - r_{i-1});
  - from the Sun to r0 = 68.81 pc: E_0 / r0 (the inner layer and the first cell spread evenly from the Sun: COS-V2-08b's rule);
  - beyond the last centre (1244.6 pc): 0 (outside the map; the cube's corners reach 520 pc only).
dustmaps interpolates log E linearly between the centres; linear E differs from it by far less than a radial cell (0.6 pc at 100 pc).
On the sky: the HEALPix pixel (nside 256, NEST) holding the point (no bilinear weights: the voxel average below is over many pixels).
Units: A0 = R(550 nm) E (gaia_law.R_550, as COS-V2-08a), so the grid is A0 per pc.

A voxel holds the AVERAGE of that density over s^3 points spread evenly inside it (s = SUBSAMPLES: about 1.2 pc apart at every size), so
the integral through the grid keeps the dust of the voxel rather than one sample of it.
The cube: [-300, 300] pc on each axis (Galactic heliocentric: x to l = 0, y to l = 90, z to the north galactic pole, as the tiles),
N voxels per axis, voxel i centred at -300 + (i + 0.5) 600 / N; stored x fastest (index x + N (y + N z)), float32 LE.
Encodings, written too (the error they add is measured in the integral by tools/cosmos-dust-grid-compare.mjs):
  u8sqrt  q = round(255 sqrt(v / vmax)), v = vmax (q / 255)^2       1 byte per voxel
  u8log   q = 0 for v < vmin, else 1 + round(254 log(v / vmin) / log(vmax / vmin))   1 byte per voxel
  f16     IEEE half float                                            2 bytes per voxel
"""
import argparse
import json
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gaia_law  # noqa: E402

HALF = 300.0
SUBSAMPLES = {128: 4, 192: 3, 256: 2}
U8LOG_VMIN = 1e-6
OUT = 'tmp/cos-v2-09'


def read_mean(path):
    """The mean density (radius, pixel) as native float32, the inner layer, the radial centres and boundaries."""
    from astropy.io import fits
    with fits.open(path, memmap=True) as h:
        dens = np.asarray(h['MEAN'].data, dtype='<f4')
        dens = np.array(dens, copy=True)
        inner = np.asarray(h['MEAN OF INTEGRATED INNER 68.8 PC'].data, dtype='<f8')
        radii = np.asarray(h['RADIAL PIXEL CENTERS'].data['radial pixel centers'], dtype='<f8')
        bounds = np.asarray(h['RADIAL PIXEL BOUNDARIES'].data['radial pixel boundaries'], dtype='<f8')
        nside = int(h['MEAN'].header['NSIDE'])
        nest = h['MEAN'].header['ORDERING'].lower().startswith('nest')
    return dens, inner, radii, bounds, nside, nest


def density_table(dens, inner, radii, bounds):
    """In place: dens[i] -> the density (E per pc) between r_{i-1} and r_i; row 0 -> E_0 / r0 (from the Sun to r0)."""
    dvol = np.diff(bounds).astype(np.float64)
    e0 = inner + dens[0].astype(np.float64) * dvol[0]
    gaps = np.diff(radii)
    for i in range(dens.shape[0] - 1, 0, -1):
        dens[i] *= np.float32(dvol[i] / gaps[i - 1])
    dens[0] = (e0 / radii[0]).astype(np.float32)
    return dens


def density_at(table, radii, nside, nest, x, y, z):
    """The density (E per pc) of the table at points (pc)."""
    from astropy_healpix.core import lonlat_to_healpix
    import astropy.units as u
    r = np.sqrt(x * x + y * y + z * z)
    lon = np.arctan2(y, x)
    lat = np.arcsin(np.clip(z / np.maximum(r, 1e-12), -1, 1))
    pix = lonlat_to_healpix(lon * u.rad, lat * u.rad, nside, order='nested' if nest else 'ring')
    cell = np.searchsorted(radii, r, side='left')  # r <= r0 -> 0; r_{i-1} < r <= r_i -> i
    out = np.zeros(r.shape, dtype=np.float64)
    ok = cell < radii.size
    out[ok] = table[cell[ok], pix[ok]]
    return out


def build(table, radii, nside, nest, n, s, chunk_points=1 << 22):
    """The grid (n^3 float32, x fastest): per voxel the mean of the density over s^3 points, times R(550)."""
    size = 2 * HALF / n
    chunk_voxels = max(1, chunk_points // s ** 3)
    grid = np.empty(n * n * n, dtype=np.float32)
    sub = (np.arange(s) + 0.5) / s - 0.5
    ox, oy, oz = [g.ravel() * size for g in np.meshgrid(sub, sub, sub, indexing='ij')]
    t0 = time.time()
    for a in range(0, grid.size, chunk_voxels):
        idx = np.arange(a, min(a + chunk_voxels, grid.size))
        ix = idx % n; iy = (idx // n) % n; iz = idx // (n * n)
        cx = -HALF + (ix + 0.5) * size; cy = -HALF + (iy + 0.5) * size; cz = -HALF + (iz + 0.5) * size
        x = (cx[:, None] + ox[None, :]).ravel(); y = (cy[:, None] + oy[None, :]).ravel(); z = (cz[:, None] + oz[None, :]).ravel()
        d = density_at(table, radii, nside, nest, x, y, z).reshape(idx.size, s ** 3)
        grid[idx] = (d.mean(axis=1) * gaia_law.R_550).astype(np.float32)
        if (a // chunk_voxels) % 32 == 0:
            print(f'  {n}^3: {min(a + chunk_voxels, grid.size) / grid.size * 100:.0f} % ({time.time() - t0:.0f} s)', flush=True)
    return grid


def encode(grid, kind):
    vmax = float(grid.max())
    if kind == 'u8sqrt':
        q = np.rint(255 * np.sqrt(np.maximum(grid, 0) / vmax)).astype(np.uint8)
        return q, {'vmax': vmax}
    if kind == 'u8log':
        v = np.maximum(grid, 0).astype(np.float64)
        q = np.where(v < U8LOG_VMIN, 0, 1 + np.rint(254 * np.log(np.maximum(v, U8LOG_VMIN) / U8LOG_VMIN) / np.log(vmax / U8LOG_VMIN))).astype(np.uint8)
        return q, {'vmax': vmax, 'vmin': U8LOG_VMIN}
    if kind == 'f16':
        return grid.astype('<f2'), {}
    raise ValueError(kind)


def cmd_build(a):
    dens, inner, radii, bounds, nside, nest = read_mean(a.map)
    print(f'map {a.map}: {dens.shape}, nside {nside}, nest {nest}, r0 {radii[0]:.4f} pc', flush=True)
    table = density_table(dens, inner, radii, bounds)
    os.makedirs(os.path.join(a.out, 'grid'), exist_ok=True)
    for n in [int(v) for v in a.sizes.split(',')]:
        s = SUBSAMPLES[n]
        t0 = time.time()
        grid = build(table, radii, nside, nest, n, s)
        base = os.path.join(a.out, 'grid', f'grid-{n}')
        grid.tofile(base + '.f32')
        meta = {'format': 'luminomorphism.cosmos-dust-grid/1', 'quantity': 'A0 per pc (R(550) x the E density of Edenhofer et al. 2024, ZGR23 units)',
                'source': 'Edenhofer et al. 2024, mean_and_std_healpix.fits (posterior mean), Zenodo 8187943', 'R550': gaia_law.R_550,
                'n': n, 'half': HALF, 'voxelPc': 2 * HALF / n, 'order': 'x fastest: index x + n (y + n z); voxel i centred at -half + (i + 0.5) voxelPc',
                'axes': 'Galactic heliocentric: x to l = 0, y to l = 90, z to the north galactic pole (pc)', 'subsamples': s,
                'inner': 'from the Sun to 68.81 pc: E(r0) / r0 (COS-V2-08b rule)', 'max': float(grid.max()), 'mean': float(grid.mean()),
                'seconds': round(time.time() - t0, 1), 'encodings': {}}
        for kind in ('u8sqrt', 'u8log', 'f16'):
            q, params = encode(grid, kind)
            q.tofile(f'{base}.{kind}.bin')
            meta['encodings'][kind] = {'file': os.path.basename(f'{base}.{kind}.bin'), 'bytes': int(q.nbytes), **params}
        json.dump(meta, open(base + '.json', 'w', encoding='utf-8'), indent=1)
        print(f'grid {n}^3 ({meta["voxelPc"]:.3f} pc, {s}^3 points per voxel): max {meta["max"]:.4g} A0/pc, {meta["seconds"]} s', flush=True)
    return 0


def cmd_reference(a):
    """A0 from the Sun to every star of a set through the MEAN map, by dustmaps' own steps (extinction.py: integrated_log, map_e with
    the COS-V2-08b near rule): what the grid is compared with."""
    import extinction
    import healpix_interp as hi
    hi.install_healpy_shim(hi.astropy_healpix_weights)
    st = extinction.read_set(a.input, a.set)
    m = extinction.SampleMap(a.map)
    dens = m.density(0).astype('<f4')
    data_log = extinction.integrated_log(dens, m.coo_bounds, m.inner(0).astype('<f4'))
    e = extinction.map_e(data_log, m.radii, m.nside, m.nest, st['l'], st['b'], st['dist'], 500000)
    m.close()
    a0 = gaia_law.a0_from_e(e)
    os.makedirs(os.path.join(a.out, 'reference'), exist_ok=True)
    path = os.path.join(a.out, 'reference', f'{a.set}-mean-a0.f32')
    a0.astype('<f4').tofile(path)
    json.dump({'set': a.set, 'count': int(a0.size), 'quantity': 'A0 Sun-star, mean map, dustmaps steps + COS-V2-08b near rule', 'order': 'the order of tmp/cos-v2-08/input/' + a.set + '.bin',
               'median': float(np.median(a0)), 'max': float(a0.max())}, open(path[:-4] + '.json', 'w', encoding='utf-8'), indent=1)
    print(f'reference {a.set}: {a0.size} stars, median A0 {np.median(a0):.4f}, max {a0.max():.3f} -> {path}', flush=True)
    return 0


def cmd_check(a):
    """Known points: (1) voxels recomputed from the map, one by one, equal the stored grid (the same average); (2) the map's density at
    random points (the HEALPix pixel and radial cell holding them) against the grid's trilinear value there: the resampling error."""
    dens, inner, radii, bounds, nside, nest = read_mean(a.map)
    table = density_table(dens, inner, radii, bounds)
    n = a.size; s = SUBSAMPLES[n]; size = 2 * HALF / n
    grid = np.fromfile(os.path.join(a.out, 'grid', f'grid-{n}.f32'), dtype='<f4')
    rng = np.random.default_rng(9)
    idx = rng.integers(0, grid.size, 2000)
    sub = (np.arange(s) + 0.5) / s - 0.5
    ox, oy, oz = [g.ravel() * size for g in np.meshgrid(sub, sub, sub, indexing='ij')]
    worst = 0.0
    for i in idx:
        ix, iy, iz = i % n, (i // n) % n, i // (n * n)
        c = [-HALF + (v + 0.5) * size for v in (ix, iy, iz)]
        v = density_at(table, radii, nside, nest, c[0] + ox, c[1] + oy, c[2] + oz).mean() * gaia_law.R_550
        worst = max(worst, abs(float(np.float32(v)) - float(grid[i])) / max(abs(float(v)), 1e-30))
    # the resampling error at random points inside the sphere of 300 pc
    p = rng.uniform(-HALF + size, HALF - size, (200000, 3))
    p = p[np.linalg.norm(p, axis=1) < HALF]
    truth = density_at(table, radii, nside, nest, p[:, 0], p[:, 1], p[:, 2]) * gaia_law.R_550
    g = grid.reshape(n, n, n)  # [z, y, x]
    f = (p + HALF) / size - 0.5
    i0 = np.floor(f).astype(int); t = f - i0
    val = np.zeros(len(p))
    for dz in (0, 1):
        for dy in (0, 1):
            for dx in (0, 1):
                w = (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2])
                val += w * g[i0[:, 2] + dz, i0[:, 1] + dy, i0[:, 0] + dx]
    diff = val - truth
    res = {'size': n, 'voxelsRecomputed': int(idx.size), 'voxelMaxRelDiff': worst, 'voxelPass': worst < 1e-6,
           'randomPoints': int(len(p)), 'pointTruthMean': float(truth.mean()), 'pointGridMean': float(val.mean()),
           'pointAbsDiff': {q: float(np.percentile(np.abs(diff), q)) for q in (50, 90, 99)},
           'pointRelDiffOfMeanPercent': float(100 * (val.mean() - truth.mean()) / truth.mean()),
           'note': 'a point of the map is one HEALPix pixel x one radial cell; the grid holds the average over its voxel: the point difference is the detail finer than a voxel, not an error of the average'}
    json.dump(res, open(os.path.join(a.out, f'check-grid-{n}.json'), 'w', encoding='utf-8'), indent=1)
    print(json.dumps(res, indent=1))
    return 0 if res['voxelPass'] else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['build', 'reference', 'check'])
    ap.add_argument('--map', default='tmp/cos-v2-08/map/mean_and_std_healpix.fits')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--sizes', default='128,192,256')
    ap.add_argument('--size', type=int, default=192)
    ap.add_argument('--input', default='tmp/cos-v2-08/input')
    ap.add_argument('--set', default='tiles')
    a = ap.parse_args()
    return {'build': cmd_build, 'reference': cmd_reference, 'check': cmd_check}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
