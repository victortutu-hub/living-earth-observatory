"""COS-V2-08a: validation of the dust-map extinction against Gaia's own, effect figures, dustiest sky regions, format cost.

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/analyse.py --ext tmp/cos-v2-08/extinction --out tmp/cos-v2-08/analysis.json

Inputs (tmp/, not versioned): the stars (cosmos-dust-input.mjs), their extinction (extinction.py), Gaia DR4 astrophysical parameters
(cosmos-dust-gaia-ap.mjs: gaiadr4.ap_xp.ag_gspphot with its 16 % / 84 % levels). Nothing is fitted or adjusted: the comparison is
ours minus Gaia's, as they are.
"""
import argparse
import csv
import glob
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extinction as ex  # noqa: E402
import gaia_law  # noqa: E402

BINS = [(0.0, 100.0), (100.0, 200.0), (200.0, 300.0)]
# Approximate sky positions (galactic l, b in deg) of well-known nearby clouds, for naming the dustiest regions only.
KNOWN_CLOUDS = [
    ('Taurus', 172.0, -14.0), ('Perseus', 159.0, -20.0), ('California', 161.0, -9.0), ('Auriga', 165.0, -8.0),
    ('Orion A', 210.0, -19.0), ('Orion B', 206.0, -16.0), ('Lambda Orionis', 195.0, -12.0), ('Mon R2', 214.0, -13.0),
    ('Ophiuchus (rho Oph)', 353.0, 17.0), ('Ophiuchus (L1688 / L1689)', 354.0, 15.0), ('Lupus', 339.0, 15.0),
    ('Corona Australis', 0.0, -19.0), ('Pipe', 0.0, 5.0), ('Coalsack', 301.0, -1.0), ('Musca', 301.0, -9.0),
    ('Chamaeleon I', 297.0, -16.0), ('Chamaeleon II', 303.0, -14.0), ('Chamaeleon III', 303.0, -17.0),
    ('Aquila Rift', 28.0, 4.0), ('Serpens', 31.0, 5.0), ('Cepheus Flare', 110.0, 15.0), ('Polaris Flare', 123.0, 25.0),
    ('MBM 12', 159.0, -34.0), ('Vela', 263.0, -7.0), ('Ursa Major', 143.0, 38.0), ('Draco', 90.0, 38.0),
    ('Pegasus (MBM 53-55)', 90.0, -36.0), ('Lacerta / Cepheus', 105.0, -5.0), ('Cygnus Rift', 75.0, 0.0),
]
FLAGS = {'NO_COLOUR': gaia_law.FLAG_NO_COLOUR, 'X_CLAMPED': gaia_law.FLAG_X_CLAMPED, 'A0_BELOW_RANGE': gaia_law.FLAG_A0_BELOW_RANGE,
         'A0_ABOVE_RANGE': gaia_law.FLAG_A0_ABOVE_RANGE, 'HRDTOP': gaia_law.FLAG_HRDTOP, 'UNDER_MAP': ex.FLAG_UNDER_MAP, 'NOT_UNIQUE': gaia_law.FLAG_NOT_UNIQUE,
         'NO_ABSG': gaia_law.FLAG_NO_ABSG}


def read_ext(ext_dir, name):
    meta = json.load(open(os.path.join(ext_dir, f'{name}.json'), encoding='utf-8'))
    n = meta['count']
    raw = np.fromfile(os.path.join(ext_dir, f'{name}.bin'), dtype=np.uint8)
    cols = meta['columns']
    if raw.size != n * (8 + 4 * len(cols) + 1):
        raise ValueError(f'{name}.bin: {raw.size} bytes')
    out = {'id': raw[: n * 8].view('<i8')}
    off = n * 8
    for c in cols:
        out[c] = raw[off: off + 4 * n].view('<f4').astype(np.float64)
        off += 4 * n
    out['flags'] = raw[off: off + n]
    out['meta'] = meta
    return out


def read_ap(ap_dir):
    num = ['ag_gspphot', 'ag_gspphot_lower', 'ag_gspphot_upper', 'azero_gspphot', 'teff_gspphot', 'logg_gspphot', 'distance_gspphot', 'ag', 'ebpminrp']
    ids, vals, lib, origin, files = [], {k: [] for k in num}, [], [], 0
    for path in sorted(glob.glob(os.path.join(ap_dir, '*.csv'))):
        files += 1
        with open(path, newline='', encoding='utf-8') as f:
            r = csv.DictReader(f)
            for row in r:
                ids.append(int(row['source_id']))
                for k in num:
                    v = row[k]
                    vals[k].append(float(v) if v not in ('', 'null') else np.nan)
                lib.append(row['libname_gspphot'])
                origin.append(row['ap_origin'])
    ids = np.array(ids, dtype=np.int64)
    order = np.argsort(ids, kind='stable')
    ids = ids[order]
    keep = np.ones(ids.size, dtype=bool)
    keep[1:] = ids[1:] != ids[:-1]  # the NSS answers can repeat a source
    sel = order[keep]
    out = {'id': ids[keep]}
    for k in num:
        out[k] = np.array(vals[k])[sel]
    out['lib'] = np.array(lib, dtype=object)[sel]
    out['ap_origin'] = np.array(origin, dtype=object)[sel]
    return out, files


def match(ids, ap_ids):
    pos = np.searchsorted(ap_ids, ids)
    pos = np.clip(pos, 0, ap_ids.size - 1)
    found = (ap_ids[pos] == ids) & (ids != 0)
    return pos, found


def robust(x):
    if x.size == 0:
        return {}
    med = float(np.median(x))
    return {'median': med, 'mad_sigma': float(1.4826 * np.median(np.abs(x - med))), 'std': float(np.std(x)),
            'p16': float(np.percentile(x, 16)), 'p84': float(np.percentile(x, 84)), 'p2.5': float(np.percentile(x, 2.5)), 'p97.5': float(np.percentile(x, 97.5))}


def validation(stars, ext, ap, variant=''):
    pos, found = match(ext['id'], ap['id'])
    ours = ext['ag_mean' + variant]
    sig = ext['ag_std' + variant]
    gaia = np.where(found, ap['ag_gspphot'][pos], np.nan)
    lo = np.where(found, ap['ag_gspphot_lower'][pos], np.nan)
    hi = np.where(found, ap['ag_gspphot_upper'][pos], np.nan)
    both = found & np.isfinite(ours) & np.isfinite(gaia)
    rows = []
    for a, b in BINS:
        inb = (stars['dist'] >= a) & ((stars['dist'] < b) if b < 300 else (stars['dist'] <= b))
        m = both & inb
        diff = ours[m] - gaia[m]
        gaia_sig = (hi[m] - lo[m]) / 2
        comb = np.sqrt(sig[m] ** 2 + gaia_sig ** 2)
        within = np.abs(diff) <= comb
        rows.append({
            'bin_pc': [a, b], 'stars_in_bin': int(inb.sum()), 'with_gaia_ag': int((found & inb).sum()), 'compared': int(m.sum()),
            'under_map_set_to_0': int((m & ((ext['flags'] & ex.FLAG_UNDER_MAP) > 0)).sum()),
            'diff_ours_minus_gaia': robust(diff), 'ours': robust(ours[m]), 'gaia': robust(gaia[m]),
            'gaia_half_width_16_84': robust(gaia_sig),
            'fraction_within_combined_1sigma': float(within.mean()) if m.any() else None,
        })
    return rows, both, gaia, lo, hi, pos, found


def effect(stars, ext):
    rows = []
    ag = ext['ag_mean']
    for a, b in BINS:
        inb = (stars['dist'] >= a) & ((stars['dist'] < b) if b < 300 else (stars['dist'] <= b))
        fin = inb & np.isfinite(ag)
        x = ag[fin]
        rows.append({
            'bin_pc': [a, b], 'stars': int(inb.sum()), 'with_A_G': int(fin.sum()), 'no_colour': int((inb & ~np.isfinite(ag)).sum()),
            'under_map_set_to_0': int((inb & ((ext['flags'] & ex.FLAG_UNDER_MAP) > 0)).sum()),
            'median': float(np.median(x)) if x.size else None, 'p95': float(np.percentile(x, 95)) if x.size else None,
            'max': float(np.max(x)) if x.size else None,
            'over_0.1': int((x > 0.1).sum()), 'over_0.5': int((x > 0.5).sum()), 'over_1': int((x > 1.0).sum()),
            'median_sigma': float(np.median(ext['ag_std'][fin])) if x.size else None,
            'median_noinner': float(np.nanmedian(ext['ag_mean_noinner'][fin])) if x.size else None,
            'p95_noinner': float(np.nanpercentile(ext['ag_mean_noinner'][fin], 95)) if x.size else None,
        })
    flags = {k: int(((ext['flags'] & v) > 0).sum()) for k, v in FLAGS.items()}
    return rows, flags


def sep_deg(l1, b1, l2, b2):
    l1, b1, l2, b2 = map(np.radians, (l1, b1, l2, b2))
    c = np.sin(b1) * np.sin(b2) + np.cos(b1) * np.cos(b2) * np.cos(l1 - l2)
    return np.degrees(np.arccos(np.clip(c, -1, 1)))


def regions(stars, ext, nside=16, min_stars=30, min_sep=10.0, top=10, dmin=200.0, dmax=300.0):
    import astropy.units as u
    from astropy_healpix import HEALPix
    hp = HEALPix(nside=nside, order='nested')
    ag = ext['ag_mean']
    sel = (stars['dist'] >= dmin) & (stars['dist'] <= dmax) & np.isfinite(ag)
    pix = hp.lonlat_to_healpix(stars['l'][sel] * u.deg, stars['b'][sel] * u.deg)
    x = ag[sel]
    order = np.argsort(pix, kind='stable')
    pix, x = pix[order], x[order]
    uniq, start, count = np.unique(pix, return_index=True, return_counts=True)
    cells = []
    for p, s, c in zip(uniq, start, count):
        if c < min_stars:
            continue
        v = x[s: s + c]
        lon, lat = hp.healpix_to_lonlat(np.array([p]))
        cells.append((float(np.median(v)), int(p), int(c), float(np.percentile(v, 95)), float(lon.deg[0]), float(lat.deg[0])))
    cells.sort(reverse=True)
    picked = []
    for med, p, c, p95, lon, lat in cells:
        if all(sep_deg(lon, lat, q['l'], q['b']) >= min_sep for q in picked):
            near = sorted(((float(sep_deg(lon, lat, cl, cb)), name) for name, cl, cb in KNOWN_CLOUDS))
            picked.append({'l': round(lon, 2), 'b': round(lat, 2), 'median_A_G': med, 'p95_A_G': p95, 'stars': c, 'healpix_nside16_nested': p,
                           'known_clouds_within_10deg': [{'name': nm, 'sep_deg': round(sd, 1)} for sd, nm in near if sd <= 10.0],
                           'nearest_known_cloud': {'name': near[0][1], 'sep_deg': round(near[0][0], 1)}})
        if len(picked) >= top:
            break
    return {'method': f'stars at {dmin:.0f}-{dmax:.0f} pc with A_G, grouped in HEALPix cells nside {nside} (~{58.6 / nside * 1.0:.1f} deg),'
                      f' cells with >= {min_stars} stars ranked by the median A_G, then the best 10 at least {min_sep} deg apart',
            'cells_considered': len(cells), 'regions': picked}


def quantisation(ext):
    ag = ext['ag_mean'][np.isfinite(ext['ag_mean'])]
    sg = ext['ag_std'][np.isfinite(ext['ag_std'])]
    out = {'A_G': {'max': float(ag.max()), 'p99.9': float(np.percentile(ag, 99.9)), 'p99.99': float(np.percentile(ag, 99.99))},
           'sigma': {'max': float(sg.max()), 'p99.9': float(np.percentile(sg, 99.9)), 'p99.99': float(np.percentile(sg, 99.99))},
           'schemes': []}

    def linear(x, step, codes=254):
        q = np.minimum(np.round(x / step), codes)
        return q * step, int((x > codes * step + step / 2).sum())

    def sqrt_scale(x, top, codes=254):
        q = np.minimum(np.round(np.sqrt(np.maximum(x, 0) / top) * codes), codes)
        return (q / codes) ** 2 * top, int((x > top).sum())

    def err(x, y):
        e = np.abs(x - y)
        return {'max': float(e.max()), 'rms': float(np.sqrt(np.mean(e ** 2))), 'p99': float(np.percentile(e, 99))}

    for name, fa, fs, nbytes, desc in [
        ('A: 2 bytes, linear', lambda x: linear(x, 0.01), lambda x: linear(x, 0.004), 2,
         'A_G uint8 step 0.01 mag (0..2.54, 255 = none / clipped); sigma uint8 step 0.004 mag (0..1.016)'),
        ('B: 2 bytes, square-root scale', lambda x: sqrt_scale(x, 6.0), lambda x: sqrt_scale(x, 1.5), 2,
         'A_G uint8, A = 6 (q/254)^2 mag (finer near 0: step 0.0001 at 0, 0.047 at 6); sigma uint8, 1.5 (q/254)^2 mag; 255 = none'),
        ('C: 3 bytes', lambda x: linear(x, 0.001, 65534), lambda x: sqrt_scale(x, 1.5), 3,
         'A_G uint16 step 0.001 mag (0..65.5); sigma uint8 square-root scale as B'),
    ]:
        qa, ca = fa(ag)
        qs, cs = fs(sg)
        out['schemes'].append({'name': name, 'description': desc, 'bytes_per_star': nbytes,
                               'A_G_error': err(ag, qa), 'A_G_clipped': ca, 'sigma_error': err(sg, qs), 'sigma_clipped': cs})
    return out


def breakdown(stars, ext, ap, gaia, pos, both):
    """The difference ours - Gaia split by Gaia's GSP-Phot library and by the observed BP-RP (description only, nothing is changed)."""
    diff = ext['ag_mean'] - gaia
    lib = np.where(both, ap['lib'][pos], '')
    out = {'by_gspphot_library': {}, 'by_bp_rp': [], 'by_bin_and_library': []}
    names = sorted(set(lib[both]))
    for name in names:
        m = both & (lib == name)
        out['by_gspphot_library'][name] = {'compared': int(m.sum()), 'diff': robust(diff[m]), 'gaia_median': float(np.median(gaia[m])),
                                           'ours_median': float(np.median(ext['ag_mean'][m]))}
    edges = [-1.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 9.0]
    for a, b in zip(edges[:-1], edges[1:]):
        m = both & (stars['bprp'] >= a) & (stars['bprp'] < b)
        out['by_bp_rp'].append({'bp_rp': [a, b], 'compared': int(m.sum()), 'diff': robust(diff[m]),
                                'share_gspphot_OB': float((lib[m] == 'OB').mean()) if m.any() else None})
    out['by_bin_and_bp_rp'] = []
    for a, b in BINS:
        inb = (stars['dist'] >= a) & ((stars['dist'] < b) if b < 300 else (stars['dist'] <= b))
        for c1, c2 in zip(edges[:-1], edges[1:]):
            m = both & inb & (stars['bprp'] >= c1) & (stars['bprp'] < c2)
            out['by_bin_and_bp_rp'].append({'bin_pc': [a, b], 'bp_rp': [c1, c2], 'compared': int(m.sum()), 'diff': robust(diff[m]),
                                            'ours_median': float(np.median(ext['ag_mean'][m])) if m.any() else None,
                                            'gaia_median': float(np.median(gaia[m])) if m.any() else None})
    for a, b in BINS:
        inb = (stars['dist'] >= a) & ((stars['dist'] < b) if b < 300 else (stars['dist'] <= b))
        for name in names:
            m = both & inb & (lib == name)
            out['by_bin_and_library'].append({'bin_pc': [a, b], 'library': name, 'compared': int(m.sum()), 'diff': robust(diff[m])})
    return out


def large_cases(stars, ext, ap, gaia, lo, hi, pos, both, k=10):
    """The largest differences in a few groups, so that the cases to explain are not all of one kind."""
    diff = np.where(both, ext['ag_mean'] - gaia, np.nan)
    lib = np.where(both, ap['lib'][pos], '')
    absd = np.abs(np.nan_to_num(diff, nan=0.0))
    groups = {
        'largest |difference|': np.argsort(-absd)[:k],
        'largest where ours > Gaia': np.argsort(-np.nan_to_num(diff, nan=-np.inf))[:k],
        'largest |difference| with a GSP-Phot library other than OB': np.argsort(-np.where(lib != 'OB', absd, 0.0))[:k],
        'largest |difference| at 200-300 pc, BP-RP <= 2.5, library other than OB':
            np.argsort(-np.where((lib != 'OB') & (stars['bprp'] <= 2.5) & (stars['dist'] >= 200), absd, 0.0))[:k],
    }
    return {g: [one_case(i, stars, ext, ap, gaia, lo, hi, pos, diff) for i in idx] for g, idx in groups.items()}


def one_case(i, stars, ext, ap, gaia, lo, hi, pos, diff):
    p = pos[i]
    return {
        'source_id': str(ext['id'][i]), 'l': round(float(stars['l'][i]), 3), 'b': round(float(stars['b'][i]), 3),
        'dist_pc': round(float(stars['dist'][i]), 2), 'bp_rp': float(stars['bprp'][i]), 'abs_g': round(float(stars['absg'][i]), 3),
        'ours_A_G': round(float(ext['ag_mean'][i]), 4), 'ours_sigma': round(float(ext['ag_std'][i]), 4),
        'ours_A_G_noinner': round(float(ext['ag_mean_noinner'][i]), 4), 'ours_x0': round(float(ext['x0_mean'][i]), 3),
        'gaia_ag_gspphot': float(gaia[i]), 'gaia_16': float(lo[i]), 'gaia_84': float(hi[i]),
        'gaia_azero': float(ap['azero_gspphot'][p]), 'gaia_teff': float(ap['teff_gspphot'][p]), 'gaia_logg': float(ap['logg_gspphot'][p]),
        'gaia_distance_gspphot': float(ap['distance_gspphot'][p]), 'gaia_lib': str(ap['lib'][p]),
        'gaia_source_ag': float(ap['ag'][p]), 'gaia_source_ap_origin': str(ap['ap_origin'][p]),
        'diff': round(float(diff[i]), 4), 'flags': int(ext['flags'][i]),
        'nearest_known_cloud': min(((float(sep_deg(stars['l'][i], stars['b'][i], cl, cb)), nm) for nm, cl, cb in KNOWN_CLOUDS)),
    }


def main():
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--ext', required=True)
    ap_.add_argument('--input', default='tmp/cos-v2-08/input')
    ap_.add_argument('--ap', default='tmp/cos-v2-08/gaia-ap')
    ap_.add_argument('--out', required=True)
    a = ap_.parse_args()
    report = {'ext': a.ext}
    tiles = ex.read_set(a.input, 'tiles')
    app = ex.read_set(a.input, 'app')
    et = read_ext(a.ext, 'tiles')
    ea = read_ext(a.ext, 'app')
    if not (np.array_equal(et['id'], tiles['id']) and np.array_equal(ea['id'], app['id'])):
        raise ValueError('the extinction files are not in the order of the inputs')
    ap, files = read_ap(a.ap)
    report['gaia_ap'] = {'files': files, 'sources': int(ap['id'].size), 'with_ag_gspphot': int(np.isfinite(ap['ag_gspphot']).sum()),
                         'table': 'gaiadr4.ap_xp (ag_gspphot, ag_gspphot_lower / _upper)'}
    rows, both, gaia, lo, hi, pos, found = validation(tiles, et, ap)
    report['validation_tiles'] = rows
    report['validation_tiles_noinner'] = validation(tiles, et, ap, '_noinner')[0]
    report['validation_app'] = validation(app, ea, ap)[0]
    report['tiles_matched_to_gaia_ap'] = int(found.sum())
    report['large_cases'] = large_cases(tiles, et, ap, gaia, lo, hi, pos, both)
    report['breakdown_tiles'] = breakdown(tiles, et, ap, gaia, pos, both)
    report['effect_tiles'], report['flags_tiles'] = effect(tiles, et)
    report['effect_app'], report['flags_app'] = effect(app, ea)
    report['regions'] = regions(tiles, et)
    report['quantisation'] = quantisation(et)
    report['meta'] = et['meta']
    json.dump(report, open(a.out, 'w', encoding='utf-8'), indent=1)
    print(json.dumps({k: report[k] for k in ('gaia_ap', 'validation_tiles', 'effect_tiles', 'flags_tiles')}, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
