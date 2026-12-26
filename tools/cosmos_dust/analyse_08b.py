"""COS-V2-08b: the numbers of the corrections, on the tiles (0-300 pc).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/analyse_08b.py [--ext tmp/cos-v2-08b/extinction] [--before tmp/cos-v2-08/extinction]
        [--input tmp/cos-v2-08/input] [--out tmp/cos-v2-08b/analysis-08b.json]

- the stars nearer than r0: how many, their A_G now (it was 0);
- the stars without BP-RP: their A_G (none is 0 for lack of colour) and the uncertainty from the colour (d_col);
- the extrapolated red stars: |tangent - edge| (d_ext) by percentile, and A_G now against COS-V2-08a (the edge);
- the consistency flag: how many stars, the regions where they are (named boxes and the densest HEALPix cells), and the stars of
  the 08a report (case 5, Pipe);
- every other star: A_G unchanged against COS-V2-08a (the same computation).
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extinction as ex  # noqa: E402

BOXES = {  # galactic (l from, l to (may wrap), b from, b to), degrees
    'rho Ophiuchi': (350.0, 5.0, 12.0, 25.0),
    'Pipe nebula': (355.0, 8.0, 2.0, 10.0),
    'Lupus': (335.0, 345.0, 5.0, 20.0),
    'Aquila Rift': (15.0, 35.0, 0.0, 12.0),
    'Taurus': (165.0, 180.0, -22.0, -8.0),
    'Perseus / California': (155.0, 165.0, -25.0, -10.0),
    'Chamaeleon': (295.0, 305.0, -20.0, -12.0),
    'Orion (beyond 300 pc: foreground only)': (200.0, 215.0, -25.0, -10.0),
}
CASES_08A = ['4061669143575008256']


def in_box(l, b, box):
    l0, l1, b0, b1 = box
    lin = (l >= l0) & (l <= l1) if l0 <= l1 else (l >= l0) | (l <= l1)
    return lin & (b >= b0) & (b <= b1)


def read(path_dir, name):
    meta = json.load(open(os.path.join(path_dir, f'{name}.json'), encoding='utf-8'))
    n = meta['count']; cols = meta['columns']
    raw = np.fromfile(os.path.join(path_dir, f'{name}.bin'), dtype=np.uint8)
    ids = raw[: n * 8].view('<i8')
    f = raw[n * 8: n * 8 + len(cols) * n * 4].view('<f4').reshape(len(cols), n)
    at = n * 8 + len(cols) * n * 4
    out = {c: f[i].astype(np.float64) for i, c in enumerate(cols)}
    out['id'] = ids; out['flags'] = raw[at: at + n]
    out['flags2'] = raw[at + n: at + 2 * n] if 'flags2 (uint8)' in meta['layout'] else None
    return out, meta


def pct(x, qs=(50, 90, 95, 99, 99.9, 100)):
    x = x[np.isfinite(x)]
    return {str(q): float(np.percentile(x, q)) for q in qs} if x.size else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ext', default='tmp/cos-v2-08b/extinction')
    ap.add_argument('--before', default='tmp/cos-v2-08/extinction')
    ap.add_argument('--input', default='tmp/cos-v2-08/input')
    ap.add_argument('--out', default='tmp/cos-v2-08b/analysis-08b.json')
    a = ap.parse_args()
    s = ex.read_set(a.input, 'tiles')
    e, meta = read(a.ext, 'tiles')
    old, _ = read(a.before, 'tiles')
    if not (np.array_equal(e['id'], s['id']) and np.array_equal(old['id'], s['id'])):
        raise ValueError('the sets are not in the same order')
    l, b, dist, bprp = s['l'], s['b'], s['dist'], s['bprp']
    f, f2 = e['flags'].astype(int), e['flags2'].astype(int)
    ag = e['ag_mean']
    nocol = np.isnan(bprp)
    under = (f & ex.FLAG_UNDER_MAP) > 0
    red = (f2 & ex.F2_EXTRAPOLATED_RED) > 0
    doubt = (f2 & ex.F2_DOUBTFUL) > 0
    rep = {'stars': int(ag.size)}
    rep['under'] = {'count': int(under.sum()), 'A_G_now': pct(ag[under]), 'A_G_08a_max': float(np.nanmax(old['ag_mean'][under & ~nocol]))}
    rep['noColour'] = {'count': int(nocol.sum()), 'A_G_nan': int(np.isnan(ag[nocol]).sum()), 'A_G_zero': int((ag[nocol] == 0).sum()),
                       'A_G': pct(ag[nocol]), 'd_col': pct(e['d_col'][nocol]), 'typicalColourOver2_5': int((nocol & red).sum()),
                       'noAbsG': int(np.isnan(s['absg'][nocol]).sum())}
    red_col = red & ~nocol
    rep['extrapolatedRed'] = {'count': int(red.sum()), 'withColour': int(red_col.sum()), 'd_ext': pct(e['d_ext'][red_col]),
                              'tangentMinusEdge': pct(ag[red_col] - e['ag_edge_mean'][red_col], (0.1, 1, 50, 99, 100)),
                              'edgeEquals08a_maxAbs': float(np.nanmax(np.abs(e['ag_edge_mean'][red_col & ~under] - old['ag_mean'][red_col & ~under]))),
                              'fracDextOver0_01': float((e['d_ext'][red_col] >= 0.01).mean())}
    other = ~nocol & ~red & ~under
    rep['othersUnchanged'] = {'count': int(other.sum()), 'maxAbsDiffAgainst08a': float(np.nanmax(np.abs(ag[other] - old['ag_mean'][other])))}
    # the consistency flag
    tested = ~nocol & ((f2 & (ex.F2_NO_DOMAIN | ex.F2_OUT_BEFORE)) == 0)
    rep['doubtful'] = {'count': int(doubt.sum()), 'tested': int(tested.sum()), 'outBefore': int(((f2 & ex.F2_OUT_BEFORE) > 0).sum()),
                       'noDomain': int((((f2 & ex.F2_NO_DOMAIN) > 0) & ~nocol).sum()), 'A_G_of_doubtful': pct(ag[doubt]),
                       'byDistance': {k: int((doubt & (dist >= lo) & (dist < hi)).sum()) for k, (lo, hi) in {'0-100': (0, 100), '100-200': (100, 200), '200-300': (200, 301)}.items()}}
    boxes = {}
    for name, box in BOXES.items():
        m = in_box(l, b, box)
        boxes[name] = {'stars': int(m.sum()), 'doubtful': int((m & doubt).sum()), 'shareOfStarsPercent': float(100 * (m & doubt).sum() / max(1, m.sum())),
                       'shareOfAllDoubtfulPercent': float(100 * (m & doubt).sum() / max(1, doubt.sum())), 'medianAG': float(np.nanmedian(ag[m])) if m.any() else None}
    rep['doubtful']['boxes'] = boxes
    # the densest cells (HEALPix nside 8, about 7 degrees)
    from astropy_healpix import HEALPix
    import astropy.units as u
    hp = HEALPix(nside=8, order='nested')
    pix = hp.lonlat_to_healpix(l[doubt] * u.deg, b[doubt] * u.deg)
    cnt = np.bincount(pix, minlength=hp.npix)
    top = np.argsort(cnt)[::-1][:12]
    allpix = hp.lonlat_to_healpix(l * u.deg, b * u.deg)
    allcnt = np.bincount(allpix, minlength=hp.npix)
    cells = []
    for p in top:
        if cnt[p] == 0:
            break
        lon, lat = hp.healpix_to_lonlat(p)
        cells.append({'l': round(float(lon.to(u.deg).value), 1), 'b': round(float(lat.to(u.deg).value), 1), 'doubtful': int(cnt[p]), 'stars': int(allcnt[p]),
                      'sharePercent': round(100 * float(cnt[p]) / max(1, int(allcnt[p])), 2)})
    rep['doubtful']['densestCells'] = cells
    ids = s['id'].astype(str)
    rep['cases08a'] = []
    for cid in CASES_08A:
        k = np.nonzero(ids == cid)[0]
        if k.size:
            k = int(k[0])
            rep['cases08a'].append({'source_id': cid, 'l': float(l[k]), 'b': float(b[k]), 'dist': float(dist[k]), 'bprp': float(bprp[k]), 'A_G': float(ag[k]),
                                    'x0': float(e['x0_mean'][k]), 'doubtful': bool(doubt[k]), 'flags2': int(f2[k])})
    json.dump(rep, open(a.out, 'w', encoding='utf-8'), indent=1)
    print(json.dumps(rep, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
