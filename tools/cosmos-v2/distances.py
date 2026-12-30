"""COS-V2-18: the distance of every Gaia star that can be in the depth, from its parallax and what is known of the distances of stars in its direction. Local only, explicitly invoked.

Method (Malhan & Bailer-Jones 2026, arXiv:2612.23146, eq. 2, for the distribution; Bailer-Jones et al. 2021, AJ 161, 147, sect. 2, for the way to use it): the probability of a distance r is
  P(r) ~ exp(-(plx - bias - 1/r)^2 / (2 err^2)) x r^beta exp(-(r/L)^alpha)
with alpha, beta, L of the star's cell of the sky (HEALPix level 5; distance_priors_in_pc.csv) and the bias of the parallax that the archive gives for the source (tentative_parallax_bias, Lindegren et al.
2026; where it gives none the parallax stays as it is). The distance is the median, its interval 16 to 84 %. Here the integral is made on a grid (no random numbers). Our own code.

THE RULE, written before the results were seen: our distances today are 1/parallax. Compared on the stars now in the depth that are not marked doubtful, by the classes of err/plx under 5 %, 5-10 %, 10-20 %:
1/parallax stays if in EVERY class the median of the difference is under 1 % AND 99 % of the stars move by less than a quarter of their own interval (r84 - r16). Otherwise the statistical distance is used
everywhere.

  <venv python> -I tools/cosmos-v2/distances.py        reads tmp/cos-v2-18/input (distance-input.mjs); writes tmp/cos-v2-18/distances.{bin,json} and report.json"""
import json, os, sys, glob, time
import numpy as np
from scipy.special import gammaincinv
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import doubtful_model  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); D = os.path.join(ROOT, 'tmp', 'cos-v2-18'); t0 = time.time(); R = {}
def say(*a): print(f'[{time.time() - t0:.0f} s]', *a, flush=True)
def table(name):
    m = json.load(open(os.path.join(D, 'input', name + '.json'))); n = m['count']; b = np.fromfile(os.path.join(D, 'input', name + '.bin'), np.uint8); return b[:8 * n].view('<i8'), {c: b[8 * n * (i + 1):8 * n * (i + 2)].view('<f8') for i, c in enumerate(m['columns'])}
PRIORS = os.path.join(D, 'papers', 'distance_priors_in_pc.csv'); names = open(PRIORS, encoding='utf-8').readline().strip().split(','); P = dict(zip(names, np.genfromtxt(PRIORS, delimiter=',', skip_header=1).T))  # the first column has no name: the number of the line
assert np.array_equal(P['healpix_id'], np.arange(12288))
# the columns mean what we take them for: their own medians come out of alpha, beta, L
_med = P['ggd_L'] * gammaincinv((P['ggd_beta'] + 1) / P['ggd_alpha'], 0.5) ** (1 / P['ggd_alpha']); assert np.nanmax(np.abs(_med / P['r_ggd_50'] - 1)) < 1e-3, np.nanmax(np.abs(_med / P['r_ggd_50'] - 1))
def posterior(ids, plx, err, chunk=100000):
    """r16, r50, r84 (pc) of every star; plx already without its bias (mas). The grid: even steps of parallax around the measured one, and where the tail of small parallaxes counts, even steps of log r out to 100 kpc."""
    out = np.empty((3, len(plx))); near = np.linspace(7, -7, 141); far = plx / err < 11
    for sel, tail in ((np.flatnonzero(~far), 0), (np.flatnonzero(far), 160)):
        for a in range(0, len(sel), chunk):
            s = sel[a:a + chunk]; p, e = plx[s][:, None], err[s][:, None]; cell = (ids[s] >> 49); al, be, L = (P[c][cell][:, None] for c in ('ggd_alpha', 'ggd_beta', 'ggd_L'))
            if tail:
                k = np.linspace(7, 0, 141) ; low = np.maximum(p - 7 * e, 0.15 * p); u = p + 7 * e + (low - p - 7 * e) * np.linspace(0, 1, 181); r = 1000 / u; r = np.concatenate([r, r[:, -1:] * (1e5 / r[:, -1:]) ** np.linspace(0, 1, tail + 1)[1:]], 1)
            else: r = 1000 / (p + e * near)
            f = -0.5 * ((p - 1000 / r) / e) ** 2 + be * np.log(r) - (r / L) ** al; f = np.exp(f - f.max(1, keepdims=True)); dr = np.diff(r, axis=1)
            c = np.concatenate([np.zeros((len(s), 1)), np.cumsum((f[:, 1:] + f[:, :-1]) / 2 * dr, 1)], 1); c /= c[:, -1:]
            for n, q in enumerate((0.158655, 0.5, 0.841345)):
                i = np.clip((c < q).sum(1) - 1, 0, c.shape[1] - 2); j = np.arange(len(s)); h = dr[j, i]; f0, f1 = f[j, i], f[j, i + 1]
                part = (q - c[j, i]) / np.maximum(c[j, i + 1] - c[j, i], 1e-300) * (f0 + f1) / 2; k = (f1 - f0) / 2  # the density between two points is a straight line: f0 x + k x^2 = part
                x = 2 * part / (f0 + np.sqrt(np.maximum(f0 ** 2 + 4 * k * part, 0)) + 1e-300); out[n, s] = r[j, i] + np.clip(x, 0, 1) * h
    return out

if __name__ == '__main__':
    ids, S = table('stars'); say(f'{len(ids)} stars'); bias = np.where(np.isfinite(S['bias']), S['bias'], 0.0); assert np.nanmin(S['bias']) > -(1000 / 300 - 3.2), 'a bias larger than the edge'
    R['bias'] = {'none': int((~np.isfinite(S['bias'])).sum()), 'min': float(np.nanmin(S['bias'])), 'median': float(np.nanmedian(S['bias'])), 'max': float(np.nanmax(S['bias']))}; say('bias', R['bias'])
    lo, med, hi = posterior(ids, S['plx'] - bias, S['err']); say('distances'); inv = 1000 / S['plx']; noprior = 1000 / (S['plx'] - bias)
    # ---- which are doubtful (the criterion of COS-V2-17b, fitted there), which have an unsure colour
    qid, Q = table('quality'); o = doubtful_model.odds_of(doubtful_model.load(os.path.join(ROOT, 'tmp', 'cos-v2-17b', 'survey', 'model.npz')), qid, Q); unsure = doubtful_model.colour_unsure(Q)
    order = np.argsort(qid); pos = np.clip(np.searchsorted(qid[order], ids), 0, len(qid) - 1); at = order[pos]; have = (qid[at] == ids) & (S['origin'] == 0); od = np.where(have, o[at], np.nan)
    doubt = np.where(np.isnan(od), 255, (od > 0.5)).astype(np.uint8); col = np.where(np.isnan(S['bp_rp']) | ~have, 255, unsure[at]).astype(np.uint8)
    # ---- against 1/parallax, by depth and class of error
    now = inv <= 300; use = now & (doubt != 1); w = hi - lo; rel = S['err'] / S['plx']; R['compare'] = []; keep = True
    for dn, da, db in [('all', 0, 300), ('0-100 pc', 0, 100), ('100-200 pc', 100, 200), ('200-300 pc', 200, 300)]:
        for cn, a, b in [('under 5 %', 0, .05), ('5-10 %', .05, .1), ('10-20 %', .1, .2001)]:
            m = use & (inv > da) & (inv <= db) & (rel >= a) & (rel < b); x = med[m] / inv[m] - 1; y = np.abs(med[m] - inv[m]) / w[m]; z = med[m] / noprior[m] - 1; zp = noprior[m] / inv[m] - 1
            row = {'depth': dn, 'class': cn, 'stars': int(m.sum()), 'medianPercent': 100 * float(np.median(x)), 'spreadPercent': [100 * float(v) for v in np.percentile(x, [1, 16, 84, 99])], 'withinQuarter': float((y < .25).mean()), 'fromBiasPercent': 100 * float(np.median(zp)), 'fromPriorPercent': 100 * float(np.median(z)), 'beyond300': int((med[m] > 300).sum()), 'beyond1000': int((med[m] > 1000).sum())}
            R['compare'].append(row); say(row)
            if dn == 'all' and not (abs(row['medianPercent']) < 1 and row['withinQuarter'] >= .99): keep = False
    R['keepInverse'] = keep; say('THE RULE:', 'keep 1/parallax' if keep else 'use the statistical distance')
    tier = lambda d: np.digitize(d, [100, 200, 300], right=True); a, b = tier(inv), tier(med)
    for name, m in (('notDoubtful', doubt != 1), ('doubtful', doubt == 1)): R['moves_' + name] = [[int((m & (a == i) & (b == j)).sum()) for j in range(4)] for i in range(4)]; say(name, 'from tier (row) to tier (column), the last: beyond 300 pc', R['moves_' + name])
    # ---- against the published geometric distances (gaiadr4.gbms)
    G = [np.loadtxt(f, delimiter=',', skiprows=1, dtype=[('id', 'i8'), ('lo', 'f8'), ('med', 'f8'), ('hi', 'f8')], ndmin=1) for f in glob.glob(os.path.join(D, 'raw', 'gbms-*.csv'))]; G = np.concatenate(G); si = np.argsort(ids); k = np.clip(np.searchsorted(ids[si], G['id']), 0, len(ids) - 1); k = si[k]; ok = ids[k] == G['id']; G, k = G[ok], k[ok]; R['gbms'] = {'common': int(ok.sum()), 'classes': []}
    unit = 1.0 if np.median(G['med']) > 5 else 1000.0
    for cn, a_, b_ in [('all', 0, 1), ('under 5 %', 0, .05), ('5-10 %', .05, .1), ('10-20 %', .1, .2001)]:
        m = (rel[k] >= a_) & (rel[k] < b_); x = med[k][m] / (G['med'][m] * unit) - 1; y = (med[k][m] - G['med'][m] * unit) / w[k][m]; i = inv[k][m] / (G['med'][m] * unit) - 1; ww = w[k][m] / ((G['hi'] - G['lo'])[m] * unit); row = {'class': cn, 'stars': int(m.sum()), 'medianPercent': 100 * float(np.median(x)), 'percentiles1_16_84_99': [100 * float(v) for v in np.percentile(x, [1, 16, 84, 99])], 'withinQuarter': float((np.abs(y) < .25).mean()), 'withinTenth': float((np.abs(y) < .1).mean()), 'widthRatio': float(np.median(ww)), 'inverseMedianPercent': 100 * float(np.median(i))}; R['gbms']['classes'].append(row); say('gbms', row)
    # ---- the mirror on the new list: a source with a negative parallax, taken as if it were positive
    neg = Q['plx'] < 0; mo = neg & (Q['origin'] == 1); b0 = np.where(np.isfinite(Q['bias']), Q['bias'], 0.0); mp = -(Q['plx'][mo] - b0[mo]); me = np.abs(Q['plx'][mo] / Q['poe'][mo]); mr = posterior(qid[mo], mp, me)[1]; mod = o[mo]; mg = Q['g'][mo]
    pos_ = have & (np.where(have, Q['origin'][at], 0) == 1); pg = S['g']; R['mirror'] = []
    for dn, da, db in [('0-100 pc', 0, 100), ('100-200 pc', 100, 200), ('200-300 pc', 200, 300), ('all', 0, 300)]:
        p_ = pos_ & (med > da) & (med <= db); n_ = (mr > da) & (mr <= db); row = {'depth': dn, 'positive': int(p_.sum()), 'negative': int(n_.sum()), 'marked': int((p_ & (doubt == 1)).sum()), 'negativeMarked': int((n_ & (mod > .5)).sum()), 'kept': int((p_ & (doubt != 1)).sum()), 'falseLeft': int((n_ & ~(mod > .5)).sum())}; row['shareLeft'] = row['falseLeft'] / row['kept']; row['byG'] = [[g0, g1, int((p_ & (doubt != 1) & (pg >= g0) & (pg < g1)).sum()), int((n_ & ~(mod > .5) & (mg >= g0) & (mg < g1)).sum())] for g0, g1 in [(0, 18), (18, 19), (19, 19.5), (19.5, 20), (20, 20.5), (20.5, 23)]]; R['mirror'].append(row); say('mirror', row)
    R['counts'] = {'candidates': len(ids), 'inDepth': int((med <= 300).sum()), 'doubtfulBefore': int((now & (doubt == 1)).sum()), 'doubtfulInDepth': int(((med <= 300) & (doubt == 1)).sum()), 'notJudgedInDepth': int(((med <= 300) & (doubt == 255)).sum()), 'colourUnsureInDepth': int(((med <= 300) & (doubt != 1) & (col == 1)).sum()), 'edge': int((~now).sum()), 'enter': int((~now & (med <= 300)).sum()), 'leave': int((now & (med > 300)).sum())}; say(R['counts'])
    si = np.argsort(ids); n = len(ids); cols = [med, lo, hi, S['plx'], S['err'], bias]
    with open(os.path.join(D, 'distances.bin'), 'wb') as f: f.write(ids[si].astype('<i8').tobytes()); [f.write(c[si].astype('<f8').tobytes()) for c in cols]; f.write(doubt[si].tobytes()); f.write(col[si].tobytes()); f.write(np.isfinite(S['bias'])[si].astype(np.uint8).tobytes())
    json.dump({'format': 'luminomorphism.cosmos-v2-distances/1', 'count': n, 'columns': ['med', 'lo', 'hi', 'plx', 'err', 'bias'], 'bytes': ['doubtful (0 no, 1 yes, 255 not judged)', 'colour (0 sure, 1 unsure, 255 none or not judged)', 'bias given by the archive'], 'statistical': not keep}, open(os.path.join(D, 'distances.json'), 'w'), indent=1); json.dump(R, open(os.path.join(D, 'report.json'), 'w'), indent=1); say('written')
