"""COS-V2-09: the dust of the Edenhofer et al. 2024 map (its posterior MEAN, mean_and_std_healpix.fits) as a Cartesian grid of the
extinction density A0 per parsec, centred on the Sun, for the probe (the extinction along any camera-star line). No rendering here.

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py build --sizes 128,192,256
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py reference      (A0 Sun-star through the map, every tiles star)
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py check --size 192 (known points of the map against the grid)
    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/grid.py truth            (COS-V2-09b: camera -> star through the map)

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


def build(dens_of, n, s, chunk_points=1 << 22):
    """The grid (n^3 float32, x fastest): per voxel the mean of the density dens_of(x, y, z) (E per pc) over s^3 points, times R(550)."""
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
        d = dens_of(x, y, z).reshape(idx.size, s ** 3)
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
    """--density nearest (COS-V2-09: the pixel holding the point, E linear between the radial centres) or dustmaps (COS-V2-09b:
    density_dustmaps, the radial derivative of the E dustmaps interpolates: bilinear on the sky, log E linear between the centres)."""
    if a.density == 'dustmaps':
        import extinction
        m = extinction.SampleMap(a.map)
        data_log = extinction.integrated_log(m.density(0).astype('<f4'), m.coo_bounds, m.inner(0).astype('<f4'))
        radii = np.asarray(m.radii, dtype=np.float64); nside, nest = m.nside, m.nest
        m.close()
        dens_of = lambda x, y, z: density_dustmaps(data_log, radii, nside, nest, x, y, z)  # noqa: E731
        how = 'dustmaps: the radial derivative of the E dustmaps interpolates (bilinear HEALPix weights, log E linear between the radial centres)'
    else:
        dens, inner, radii, bounds, nside, nest = read_mean(a.map)
        print(f'map {a.map}: {dens.shape}, nside {nside}, nest {nest}, r0 {radii[0]:.4f} pc', flush=True)
        table = density_table(dens, inner, radii, bounds)
        dens_of = lambda x, y, z: density_at(table, radii, nside, nest, x, y, z)  # noqa: E731
        how = 'nearest: the HEALPix pixel holding the point, E linear between the radial centres'
    os.makedirs(os.path.join(a.out, 'grid'), exist_ok=True)
    for n in [int(v) for v in a.sizes.split(',')]:
        s = SUBSAMPLES[n]
        t0 = time.time()
        grid = build(dens_of, n, s)
        base = os.path.join(a.out, 'grid', f'grid-{n}')
        grid.tofile(base + '.f32')
        meta = {'format': 'luminomorphism.cosmos-dust-grid/1', 'quantity': 'A0 per pc (R(550) x the E density of Edenhofer et al. 2024, ZGR23 units)',
                'source': 'Edenhofer et al. 2024, mean_and_std_healpix.fits (posterior mean), Zenodo 8187943', 'R550': gaia_law.R_550,
                'n': n, 'half': HALF, 'voxelPc': 2 * HALF / n, 'order': 'x fastest: index x + n (y + n z); voxel i centred at -half + (i + 0.5) voxelPc',
                'axes': 'Galactic heliocentric: x to l = 0, y to l = 90, z to the north galactic pole (pc)', 'subsamples': s,
                'inner': 'from the Sun to 68.81 pc: E(r0) / r0 (COS-V2-08b rule)', 'density': how, 'max': float(grid.max()), 'mean': float(grid.mean()),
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


def _dir(l, b):
    r = np.pi / 180
    return np.array([np.cos(b * r) * np.cos(l * r), np.cos(b * r) * np.sin(l * r), np.sin(b * r)])


# COS-V2-09b: the cameras of the comparison (probe-lod-app.js LOD_VIEWS, engine/dust-grid.js DUST_VIEWS), pc, Galactic heliocentric.
CAMERAS = {
    'sun': np.zeros(3),
    'near': np.array([-1.2, -2.0, 0.5]),
    'out150': np.array([106.07, 106.07, 0.0]),
    'outside': np.array([0.0, -700.0, 120.0]),
    'outsideTaurus': -650 * _dir(172, -15),
}

# COS-V2-09c: the camera positions of the sweep (which method where): 7 distances from the Sun x 3 fixed directions (Galactic l, b):
# towards the Galactic centre in the plane, and two out of the plane. The Sun itself is the camera 'sun' above.
SWEEP_DISTANCES = (10, 25, 50, 75, 100, 150, 200)
SWEEP_DIRECTIONS = ((0, 0), (120, 30), (240, -30))


def sweep_cameras(direction, distances=SWEEP_DISTANCES):
    l, b = SWEEP_DIRECTIONS[direction]
    return {f'd{d:g}-{direction}': d * _dir(l, b) for d in distances}


def density_dustmaps(data_log, radii, nside, nest, x, y, z):
    """COS-V2-09b: the density of the map AS DUSTMAPS EVALUATES IT (E per pc): dustmaps (_interp_hpxr2lbd) gives log E at (l, b, r) as
    the bilinear HEALPix weights on the sky (4 pixels) x linear weights between the radial centres; the density is the radial
    derivative of that E: E (l, b, r) x d(log E)/dr = E x sum_p w_p (logE[i, p] - logE[i-1, p]) / (r_i - r_{i-1}). From the Sun to r0
    the 08b rule E (l, b, r0) r / r0: the density E (l, b, r0) / r0. Beyond the last centre: 0. Integrated along a ray from the Sun this
    gives exactly dustmaps' E at the star (08b's A0); from any other place it is the same map."""
    import healpix_interp as hi
    r = np.sqrt(x * x + y * y + z * z)
    lon = np.degrees(np.arctan2(y, x)) % 360.0  # the weights want l in [0, 360): NaN for a negative longitude
    lat = np.degrees(np.arcsin(np.clip(z / np.maximum(r, 1e-12), -1, 1)))
    pix, w = hi.astropy_healpix_weights(nside, lon, lat, nest)  # (4, N)
    idx_r = np.searchsorted(radii, r)
    inner = idx_r == 0
    out = np.zeros(r.shape, dtype=np.float64)
    ok = (~inner) & (idx_r < radii.size)
    i1 = idx_r[ok]; i0 = i1 - 1; p = pix[:, ok]; ww = w[:, ok]
    f = (r[ok] - radii[i0]) / (radii[i1] - radii[i0])
    l0 = (data_log[i0[None, :], p] * ww).sum(axis=0); l1 = (data_log[i1[None, :], p] * ww).sum(axis=0)
    out[ok] = np.exp(l0 + f * (l1 - l0)) * (l1 - l0) / (radii[i1] - radii[i0])
    if inner.any():
        pi = pix[:, inner]; wi = w[:, inner]
        out[inner] = np.exp((data_log[np.zeros_like(pi), pi] * wi).sum(axis=0)) / radii[0]
    return out


def cmd_truth(a):
    """COS-V2-09b: the reference of the camera-star extinction, through the MAP itself (not the grid): for a fixed random sample of the
    tiles stars, from every camera, A0 = the integral of the map's density (density_dustmaps: the map as dustmaps evaluates it, the
    08b inner rule) along the segment camera -> star, in parts of at most --step pc, the density in the middle of each.
    Two parts are kept apart: the dust within the sphere of the grid (r <= 300 pc from the Sun) and beyond it (the map reaches 1.25 kpc;
    the grid holds nothing there). From the Sun the same integral is compared with dustmaps' own (grid.py reference): the check of
    the method. Writes tmp/cos-v2-09b/truth/: sample.u32 (star indices, the order of tmp/cos-v2-08/input/tiles.bin) and
    <camera>.f32 (2 x n: A0 inside, A0 beyond)."""
    import extinction
    m = extinction.SampleMap(a.map)
    data_log = extinction.integrated_log(m.density(0).astype('<f4'), m.coo_bounds, m.inner(0).astype('<f4'))  # as grid.py reference
    radii = np.asarray(m.radii, dtype=np.float64); nside, nest = m.nside, m.nest
    m.close()
    st = extinction.read_set(a.input, a.set)
    n_all = st['l'].size
    rng = np.random.default_rng(a.seed)
    sample = np.sort(rng.choice(n_all, size=min(a.sample, n_all), replace=False)).astype(np.uint32)
    r = np.pi / 180
    l = st['l'][sample] * r; b = st['b'][sample] * r; d = st['dist'][sample]
    stars = np.stack([d * np.cos(b) * np.cos(l), d * np.cos(b) * np.sin(l), d * np.sin(b)], axis=1)
    out = os.path.join(a.out, 'truth'); os.makedirs(out, exist_ok=True)
    sample.tofile(os.path.join(out, 'sample.u32'))
    cameras = CAMERAS if a.sweep is None else sweep_cameras(a.sweep, tuple(float(v) for v in a.distances.split(',')) if a.distances else SWEEP_DISTANCES)
    meta = {'sample': int(sample.size), 'seed': a.seed, 'stepPc': a.step, 'cameras': {k: v.tolist() for k, v in cameras.items()},
            'quantity': 'A0 camera -> star through the mean map (density_at, R(550)), midpoints of parts <= stepPc; [inside r <= 300 pc, beyond]'}
    for name, cam in cameras.items():
        t0 = time.time()
        seg = stars - cam[None, :]
        length = np.linalg.norm(seg, axis=1)
        steps = np.maximum(1, np.ceil(length / a.step)).astype(np.int64)
        inside = np.zeros(sample.size); beyond = np.zeros(sample.size)
        start = 0
        while start < sample.size:
            # a chunk of stars of at most ~4 M points
            cum = np.cumsum(steps[start:])
            stop = start + max(1, int(np.searchsorted(cum, 1 << 22, side='right')))
            idx = np.arange(start, stop); ns = steps[idx]; total = int(ns.sum())
            owner = np.repeat(np.arange(idx.size), ns)
            k = np.arange(total) - np.repeat(np.cumsum(ns) - ns, ns)
            t = (k + 0.5) / ns[owner]
            p = cam[None, :] + seg[idx][owner] * t[:, None]
            rad = np.linalg.norm(p, axis=1)
            v = density_dustmaps(data_log, radii, nside, nest, p[:, 0], p[:, 1], p[:, 2]) * gaia_law.R_550 * (length[idx] / ns)[owner]
            inside[idx] = np.bincount(owner, weights=np.where(rad <= HALF, v, 0.0), minlength=idx.size)
            beyond[idx] = np.bincount(owner, weights=np.where(rad > HALF, v, 0.0), minlength=idx.size)
            start = stop
        np.stack([inside, beyond]).astype('<f4').tofile(os.path.join(out, f'{name}.f32'))
        meta['cameras'][name] = {'position': cam.tolist(), 'seconds': round(time.time() - t0, 1), 'medianInside': float(np.median(inside)),
                                 'medianBeyond': float(np.median(beyond)), 'p99Beyond': float(np.percentile(beyond, 99))}
        print(f'truth {name}: {sample.size} stars, median A0 inside {np.median(inside):.4f}, beyond {np.median(beyond):.4f} (p99 {np.percentile(beyond, 99):.4f}), {time.time() - t0:.0f} s', flush=True)
    ref_path = os.path.join(OUT, 'reference', f'{a.set}-mean-a0.f32')
    if os.path.exists(ref_path) and 'sun' in cameras:
        ref = np.fromfile(ref_path, dtype='<f4')[sample]
        sun = np.fromfile(os.path.join(out, 'sun.f32'), dtype='<f4')[:sample.size]
        diff = np.abs(sun - ref)
        meta['sunVsDustmaps'] = {q: float(np.percentile(diff, q)) for q in (50, 90, 99)}
        meta['sunVsDustmaps']['max'] = float(diff.max())
        print(f'check: from the Sun, this integral vs dustmaps (grid.py reference): |dA0| p50 {np.percentile(diff, 50):.5f}, p99 {np.percentile(diff, 99):.5f}, max {diff.max():.4f}', flush=True)
    json.dump(meta, open(os.path.join(out, 'truth.json'), 'w', encoding='utf-8'), indent=1)
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['build', 'reference', 'check', 'truth'])
    ap.add_argument('--map', default='tmp/cos-v2-08/map/mean_and_std_healpix.fits')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--sizes', default='128,192,256')
    ap.add_argument('--size', type=int, default=192)
    ap.add_argument('--input', default='tmp/cos-v2-08/input')
    ap.add_argument('--set', default='tiles')
    ap.add_argument('--sample', type=int, default=100000)
    ap.add_argument('--seed', type=int, default=9)
    ap.add_argument('--step', type=float, default=0.25)
    ap.add_argument('--density', choices=['nearest', 'dustmaps'], default='nearest')
    ap.add_argument('--sweep', type=int, choices=[0, 1, 2], default=None, help='truth: the sweep cameras of one direction (COS-V2-09c)')
    ap.add_argument('--distances', default=None, help='truth --sweep: other distances (pc, comma separated) than SWEEP_DISTANCES')
    a = ap.parse_args()
    if a.cmd == 'truth' and a.out == OUT:
        a.out = 'tmp/cos-v2-09b'
    return {'build': cmd_build, 'reference': cmd_reference, 'check': cmd_check, 'truth': cmd_truth}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
