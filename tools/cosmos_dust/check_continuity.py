"""COS-V2-08b: A_G is continuous in distance across r0 = 68.81 pc (the start of the map).

    tmp/cos-v2-08/venv/Scripts/python.exe -I tools/cosmos_dust/check_continuity.py [--ext tmp/cos-v2-08b/extinction] [--out <json>]

Reads the set 'continuity' of extinction.py --continuity (3 directions x 50 .. 90 pc every 0.5 pc, and 60, 65, 68, 68.81, 70, 75 pc):
the table of A_G at 60, 65, 68, 68.81, 70, 75 pc per direction, and the test: the step of A_G between the two points around r0
(68.5 -> 68.81) per pc is no steeper than the steepest step between neighbouring points elsewhere on the same line (to float32 rounding:
1 % + 1e-6 mag/pc), i.e. no jump at r0. A_G grows with the distance (never falls: the integral of a positive density).
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extinction  # noqa: E402

TABLE = [60.0, 65.0, 68.0, 68.81187438964844, 70.0, 75.0]


def read_ext(path_bin, path_json):
    meta = json.load(open(path_json, encoding='utf-8'))
    n = meta['count']
    cols = meta['columns']
    raw = np.fromfile(path_bin, dtype=np.uint8)
    f = raw[n * 8: n * 8 + len(cols) * n * 4].view('<f4').reshape(len(cols), n)
    return {c: f[i].astype(np.float64) for i, c in enumerate(cols)}, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ext', default='tmp/cos-v2-08b/extinction')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()
    ext, meta = read_ext(os.path.join(a.ext, 'continuity.bin'), os.path.join(a.ext, 'continuity.json'))
    pts = extinction.continuity_set()
    r0 = TABLE[3]
    report = {'r0': r0, 'samples': meta['map']['samples'], 'directions': []}
    ok = True
    for name, l, b in extinction.CONTINUITY_DIRECTIONS:
        sel = (pts['l'] == l) & (pts['b'] == b)
        d = pts['dist'][sel]
        ag = ext['ag_mean'][sel]
        e = ext['e_mean'][sel]
        order = np.argsort(d)
        d, ag, e = d[order], ag[order], e[order]
        row = {'name': name, 'l': l, 'b': b, 'A_G': {f'{t:.2f}': float(ag[np.argmin(np.abs(d - t))]) for t in TABLE}}
        # per-pc slope between neighbours
        slope = np.diff(ag) / np.diff(d)
        i0 = int(np.argmin(np.abs(d - r0)))
        around = [float(slope[i0 - 1]), float(slope[i0])]  # into r0 and out of it
        elsewhere = np.delete(slope, [i0 - 1, i0])
        row['slopeIntoR0'], row['slopeOutOfR0'] = around
        row['slopeElsewhereMax'] = float(np.max(np.abs(elsewhere)))
        # what COS-V2-08a had there: A_G 0 just below r0, the map's value at r0: a jump of the whole value
        row['jumpBefore08b'] = float(ag[i0])
        row['monotonic'] = bool(np.all(np.diff(ag) >= -1e-7))
        # the slope into r0 no steeper than anywhere else on the line (1 % and 1e-6 mag/pc: float32 rounding of the stored values;
        # inside r0 the density is constant, so the slopes there are equal up to it); a jump like 08a's is hundreds of times steeper
        row['pass'] = bool(row['monotonic'] and abs(around[0]) <= 1.01 * row['slopeElsewhereMax'] + 1e-6)
        ok &= row['pass']
        row['series'] = [[float(x), float(y)] for x, y in zip(d, ag)]
        report['directions'].append(row)
    report['pass'] = bool(ok)
    print(f"{'direction':<15}" + ''.join(f'{t:>9.2f}' for t in TABLE) + '   slope in/out of r0 | max elsewhere (mag/pc)')
    for row in report['directions']:
        print(f"{row['name']:<15}" + ''.join(f"{row['A_G'][f'{t:.2f}']:>9.4f}" for t in TABLE)
              + f"   {row['slopeIntoR0']:.5f} / {row['slopeOutOfR0']:.5f} | {row['slopeElsewhereMax']:.5f}  {'PASS' if row['pass'] else 'FAIL'}")
    if a.out:
        json.dump(report, open(a.out, 'w', encoding='utf-8'), indent=1)
    print('ALL', 'PASS' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
