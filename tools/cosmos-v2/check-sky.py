"""COS-V2-19: checks the sky seen from another star against values worked out here from scratch (astropy, numpy; nothing of the page's code). Local only, explicitly invoked.
Reads tmp/cos-v2-19/run/numbers.json (node tools/cosmos-v2/run-sky.mjs --part numbers) and, for the list and the picture, the raw values of the build and a capture.
  tmp/cos-v2-08/venv/Scripts/python tools/cosmos-v2/check-sky.py
Published places (ICRS, J2016 for Proxima; epoch differences are under 0.01 deg) and parallaxes: Proxima, Gaia DR3 (768.0665 mas); alpha Cen A, Akeson et al. 2021 (750.81 mas); Sirius and Vega,
Hipparcos, van Leeuwen 2007 (379.21 and 130.23 mas). The Sun: M_G 4.665 (Casagrande et al. 2021)."""
import json, math, os, sys
import numpy as np
from astropy.coordinates import SkyCoord, get_constellation
import astropy.units as u
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); T = os.path.join(ROOT, 'tmp'); SUN = 4.665
KNOWN = {'Rigil Kentaurus': (219.8739, -60.8322, 750.81), 'Proxima Centauri': (217.3923, -62.6761, 768.0665), 'Sirius': (101.28716, -16.71612, 379.21), 'Vega': (279.23474, 38.78369, 130.23)}
run = json.load(open(os.path.join(T, 'cos-v2-19', 'run', 'numbers.json'), encoding='utf-8'))['stars']; out = {'sun': {}, 'list': {}}; bad = []
def xyz(ra, dec, pc): c = SkyCoord(ra * u.deg, dec * u.deg, frame='icrs').galactic.cartesian; return np.stack([c.x.value, c.y.value, c.z.value], -1) * np.expand_dims(pc, -1)
def mag(absg, d): return absg + 5 * np.log10(d / 10)
for name, (ra, dec, plx) in KNOWN.items():
    if name not in run: continue
    s = run[name]; d = 1000 / plx; g = float(mag(SUN, d)); back = SkyCoord((ra + 180) % 360 * u.deg, -dec * u.deg); con = str(get_constellation(back))
    f = np.array(s['view']['forward']); look = SkyCoord(l=math.degrees(math.atan2(f[1], f[0])) * u.deg, b=math.degrees(math.asin(f[2])) * u.deg, frame='galactic').icrs; off = look.separation(back).deg
    row = {'distancePc': d, 'pageDistancePc': float(np.linalg.norm(s['view']['position'])), 'sunG': g, 'pageSunG': s['state']['sun'], 'sunAt': back.to_string('hmsdms', precision=0), 'offsetDeg': off, 'constellation': con, 'page': s['state']['sunIn']}; out['sun'][name] = row; print(name, json.dumps(row))
    if abs(g - row['pageSunG']) > 0.02 or off > 0.05 or con != row['page']: bad.append(name)
# Sirius from Proxima, from the published places: G -1.39 as the page has it from the Earth
a, b = [xyz(np.array(KNOWN[n][0]), np.array(KNOWN[n][1]), np.array(1000 / KNOWN[n][2])) for n in ('Sirius', 'Proxima Centauri')]; e = next(x for x in run['Proxima Centauri']['state']['list'] if x['name'] == 'Sirius'); far = float(np.linalg.norm(a - b)); g = e['earth'] + 5 * math.log10(far / (1000 / KNOWN['Sirius'][2]))
out['siriusFromProxima'] = {'g': g, 'page': e['g'], 'apartPc': far}; print('Sirius from Proxima', out['siriusFromProxima']); bad += ['Sirius from Proxima'] if abs(g - e['g']) > 0.02 else []
# ---- The list, by looking at every star: the raw places and magnitudes of the build, its distances, and the bright stars beyond with those of the data of the sky
raw = os.path.join(T, 'cos-v2-13', 'star-raw'); meta = json.load(open(os.path.join(raw, 'star-raw.json'))); step = meta['recordBytes']; r = np.fromfile(os.path.join(raw, 'star-raw.bin'), np.uint8).reshape(-1, step); col = lambda o, t, n: r[:, o:o + n].copy().view(t)[:, 0]
RA, DEC, G = (col(0, '<f8', 8), col(8, '<f8', 8), col(28, '<f4', 4)); pc = np.fromfile(os.path.join(raw, 'distance.bin'), '<f4').reshape(len(r), -1)[:, 0]
near = np.isfinite(RA) & np.isfinite(G) & (pc > 0) & (pc <= 100); k = np.flatnonzero(near); P = xyz(RA[k], DEC[k], pc[k]); M = G[k] - 5 * np.log10(pc[k] / 10)
for name, s in run.items():
    at = np.array(s['view']['position']); d = np.linalg.norm(P - at, axis=1); g = np.where(d > 0.02, mag(M, np.maximum(d, 1e-9)), 99); rows = [(float(g[i]), int(k[i])) for i in np.argsort(g)[:14]]
    for x in s['placed']: q = np.array(x['at']); rows.append((float(x['g'] - 5 * math.log10(np.linalg.norm(q) / 10) + 5 * math.log10(np.linalg.norm(q - at) / 10)), x['name']))
    rows.append((float(mag(SUN, np.linalg.norm(at))), 'the Sun')); top = sorted(rows, key=lambda x: x[0])[:10]; page = [x['g'] for x in s['state']['list']]; worst = max(abs(a[0] - b) for a, b in zip(top, page)); out['list'][name] = {'worst': worst, 'mine': top, 'page': [(x['name'], x['g']) for x in s['state']['list']]}
    print('list from', name, 'largest difference', round(worst, 3)); bad += [f'list {name}'] if worst > 0.05 else []
    if worst > 0.05: print(top, out['list'][name]['page'])
# ---- The picture: north up, east on the left, not a mirror. The light at the pixels where the brightest stars must be, against the mirrored pixels
import shutil, subprocess
for name, file in (('Rigil Kentaurus', 'sky-rigil-kentaurus.png'), ('Vega', 'sky-vega.png')):
    if name not in run: continue
    s = run[name]; at = np.array(s['view']['position']); png = os.path.join(T, 'cos-v2-19', 'captures', file); w, h = 1920, 1080
    subprocess.run([shutil.which('python'), '-c', 'import sys; from PIL import Image; open(sys.argv[2], "wb").write(Image.open(sys.argv[1]).convert("L").tobytes())', png, png + '.gray'], check=True)  # the Python with Pillow
    im = np.fromfile(png + '.gray', np.uint8).reshape(h, w).astype(float); os.remove(png + '.gray')
    back = SkyCoord((KNOWN[name][0] + 180) % 360 * u.deg, -KNOWN[name][1] * u.deg); ra0, dec0 = back.ra.rad, back.dec.rad; scale = (h / 2) / math.tan(math.radians(30))
    d = np.linalg.norm(P - at, axis=1); g = np.where(d > 0.02, mag(M, np.maximum(d, 1e-9)), 99); o = np.argsort(g)[:400]; V = P[o] - at; true = []; mirrored = []
    c = SkyCoord(l=np.arctan2(V[:, 1], V[:, 0]) * u.rad, b=np.arcsin(V[:, 2] / np.linalg.norm(V, axis=1)) * u.rad, frame='galactic').icrs; ra, dec = c.spherical.lon.rad, c.spherical.lat.rad; z = np.sin(dec0) * np.sin(dec) + np.cos(dec0) * np.cos(dec) * np.cos(ra - ra0); X = -np.cos(dec) * np.sin(ra - ra0) / z * scale; Y = -(np.cos(dec0) * np.sin(dec) - np.sin(dec0) * np.cos(dec) * np.cos(ra - ra0)) / z * scale
    for i in range(len(o)):
        for sign, l in ((1, true), (-1, mirrored)):
            x, y = w / 2 + sign * X[i], h / 2 + Y[i]
            if z[i] > 0 and 420 < x < w - 420 and 150 < y < h - 150 and 420 < w - x < w - 420: l.append(im[int(y) - 2:int(y) + 3, int(x) - 2:int(x) + 3].max())
    row = {'stars': len(true), 'light': float(np.median(true)), 'mirrored': float(np.median(mirrored))}; out['picture ' + name] = row; print('picture', name, row); bad += [f'picture {name}'] if len(true) < 10 or row['light'] < 1.5 * row['mirrored'] else []
json.dump(out, open(os.path.join(T, 'cos-v2-19', 'check-sky.json'), 'w'), indent=1); print('FAILED: ' + ', '.join(bad) if bad else 'all as worked out here'); sys.exit(1 if bad else 0)
