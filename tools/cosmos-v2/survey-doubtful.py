"""COS-V2-17b: how many false distances are among the stars of the depth, and what a criterion of quality would do (reads tmp/cos-v2-17b/survey, made by survey-doubtful.mjs).
The mirror test: no real star has a clearly negative parallax, so the sources with parallaxes just as large but negative, taken by the same filters, count the false ones among the positive.
The limits of a criterion are set on the mirror and on the errors of the astrometry, never by the look of the diagram: half of the sky sets them, the other half checks them.
Changes nothing of the page. Writes tmp/cos-v2-17b/survey/result.json and doubtful.u8 (of every star of the level set: 0 good, 1 doubtful distance, 255 not judged)."""
import json, os, numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); D = os.path.join(ROOT, 'tmp', 'cos-v2-17b', 'survey')
info = json.load(open(os.path.join(D, 'survey.json')))
def table(kind):
    c = info[kind]['columns']; a = np.fromfile(os.path.join(D, kind + '.f64')).reshape(-1, len(c)); return {k: a[:, i] for i, k in enumerate(c)}
B = table('both'); X = table('dropped'); where = np.fromfile(os.path.join(D, 'stars.i32'), dtype=np.int32); gcns = np.fromfile(os.path.join(D, 'gcns.f64')).reshape(-1, 4)
TIERS = [('0-100 pc', 10, 1e9), ('100-200 pc', 5, 10), ('200-300 pc', 1000 / 300, 5)]; GS = [0, 14, 16, 17, 18, 19, 19.5, 20, 20.5, 23]
sigma_c = lambda g: 0.0059898 + 8.817481e-12 * g ** 7.618399  # Riello et al. 2021, eq. 18
R = {}
def out(*a): print(*a, flush=True)

ap = np.abs(B['plx']); neg = B['plx'] < 0; g = B['g']; absG = g + 5 + 5 * np.log10(ap / 1000); br = B['bp_rp']
mirror = B['origin'] == 1  # only the ordinary astrometry has a mirror: the solutions of doubles are kept by the archive only when positive
tier = np.digitize(-ap, [-10.0, -5.0]);  # 0: >= 10 mas, 1: 5..10, 2: less
# ---- 1. The mirror, by depth and magnitude
out('origins (name index: positive, negative):', {int(o): (int(((B['origin'] == o) & ~neg).sum()), int(((B['origin'] == o) & neg).sum())) for o in np.unique(B['origin'])})
R['mirror'] = []
for t, (name, *_) in enumerate(TIERS):
    m = mirror & (tier == t); p, q = int((m & ~neg).sum()), int((m & neg).sum()); row = {'tier': name, 'positive': p, 'negative': q, 'share': q / p, 'byG': []}
    out(f'{name}: {p} positive, {q} negative: {100 * q / p:.2f} %')
    for a, b in zip(GS, GS[1:]):
        k = m & (g >= a) & (g < b); P, Q = int((k & ~neg).sum()), int((k & neg).sum()); row['byG'].append([a, b, P, Q]); out(f'   G {a:>4}-{b:<4} {P:>9} {Q:>7} {100 * Q / max(P, 1):6.2f} %')
    R['mirror'].append(row)
# ---- by the ratio parallax / error
for a, b in [(5, 6), (6, 7), (7, 8), (8, 10), (10, 15), (15, 20), (20, 1e9)]:
    k = mirror & (np.abs(B['poe']) >= a) & (np.abs(B['poe']) < b); out(f'   |plx/err| {a}-{b:g}: {int((k & ~neg).sum())} positive, {int((k & neg).sum())} negative')
# ---- 2. Where the mirror falls on the diagram (its M_G from the size of its parallax)
strip = (absG >= 15) & (absG < 17) & (br >= 1.5) & (br < 4)
for t, (name, *_) in enumerate(TIERS):
    k = mirror & strip & (tier == t); out(f'strip M_G 15-17, BP-RP 1.5-4, {name}: {int((k & ~neg).sum())} positive, {int((k & neg).sum())} negative')
R['strip'] = [[int((mirror & strip & (tier == t) & ~neg).sum()), int((mirror & strip & (tier == t) & neg).sum())] for t in range(3)]
for x0 in np.arange(0, 5, 0.5):
    line = [];
    for y0 in range(8, 19):
        k = mirror & (br >= x0) & (br < x0 + 0.5) & (absG >= y0) & (absG < y0 + 1); P, Q = int((k & ~neg).sum()), int((k & neg).sum()); line.append(f'{Q}/{P}')
    out(f'   BP-RP {x0:.1f}: M_G 8..18  ' + '  '.join(line))
out('without BP-RP:', int((mirror & np.isnan(br) & ~neg).sum()), int((mirror & np.isnan(br) & neg).sum()))
# ---- 3. The indicators, positive against mirror (10 / 50 / 90 %), G > 19
for c in ['s5', 'gof', 'aen', 'ruwe', 'vp', 'mp', 'ha', 'hg', 'poe', 'cstar', 'bpoe']:
    v = np.abs(B[c]) if c == 'poe' else B[c]; k = mirror & (g >= 19); out(f'   {c:6} positive', np.round(np.nanpercentile(v[k & ~neg], [10, 50, 90]), 3), ' negative', np.round(np.nanpercentile(v[k & neg], [10, 50, 90]), 3))
# ---- 4. A criterion. Its odds are fitted (logistic, squares and products) on half of the sky: negative against positive, from the quality of the astrometry alone (no colour, no M_G, no
# distance, no place). Of the positive stars with the same quality, the share that is false is negative / positive = the odds. Doubtful: more likely false than true (odds over 0.5).
half = (np.floor(B['source_id'] / 2 ** 47).astype(np.int64) % 2) == 0  # areas of 0.2 square degrees, one in two
with np.errstate(divide='ignore', invalid='ignore'):
    F = [np.log(np.clip(B['s5'], 0.01, 50)), np.log(np.clip(B['ruwe'], 0.5, 50)), np.log1p(np.clip(B['aen'], 0, 100)), np.sign(B['gof']) * np.log1p(np.abs(B['gof'])), np.log(np.clip(np.abs(B['poe']), 5, 1e3)), np.log(np.clip(B['vp'], 5, 200)), np.log1p(B['mp']), np.log(np.clip(B['ha'], 0.001, 10)), np.log1p(B['hg']), np.clip(g, 12, 21.5), np.abs(B['ecl_lat']) / 90]
F = [np.where(np.isfinite(f), f, np.nanmedian(f)) for f in F]; use = mirror & (g >= 17) & np.isfinite(g)
mean = [f[use].mean() for f in F]; dev = [f[use].std() for f in F]; Z = np.stack([((f - a) / d) for f, a, d in zip(F, mean, dev)], 1).astype(np.float32)
def design(z): n = z.shape[1]; return np.concatenate([np.ones((len(z), 1), np.float32), z] + [z[:, [i]] * z[:, i:] for i in range(n)], 1).astype(np.float64)
def fit(rows):
    y = neg[rows].astype(float); w = np.zeros(1 + Z.shape[1] + Z.shape[1] * (Z.shape[1] + 1) // 2)
    for step in range(25):
        H = np.eye(len(w)) * 1.0; G = -w * 1.0
        for a in range(0, len(rows), 200000):
            r = rows[a:a + 200000]; A = design(Z[r]); q = 1 / (1 + np.exp(-np.clip(A @ w, -30, 30))); H += (A * (q * (1 - q))[:, None]).T @ A; G += A.T @ (y[a:a + 200000] - q)
        d = np.linalg.solve(H, G); w += d
        if np.abs(d).max() < 1e-4: break
    return w
def odds(w, rows):
    o = np.zeros(len(rows));
    for a in range(0, len(rows), 200000): o[a:a + 200000] = np.exp(np.clip(design(Z[rows[a:a + 200000]]) @ w, -30, 30))
    return o
rows = np.flatnonzero(use); a, b = rows[half[rows]], rows[~half[rows]]; wa, wb = fit(a), fit(b); O = np.zeros(len(g)); O[b] = odds(wa, b); O[a] = odds(wb, a)  # every star is judged by the fit of the other half
O[~use] = np.nan; brighter = mirror & (g < 17); O[brighter] = 0
out('calibration (odds: negative / positive as counted):', [(lo, hi, round(float((use & neg & (O >= lo) & (O < hi)).sum() / max(1, (use & ~neg & (O >= lo) & (O < hi)).sum())), 3)) for lo, hi in [(0, .01), (.01, .05), (.05, .1), (.1, .25), (.25, .5), (.5, .75), (.75, 1), (1, 2), (2, 1e9)]])
gam = np.maximum(1, 10 ** (0.2 * (g - 18))); doubt = O > 0.5
criteria = {
    'RUWE >= 1.4': B['ruwe'] >= 1.4,
    'Gaia DR3 acceptance not met (sigma5d_max >= 1.2 gamma(G), fewer than 9 periods, or G > 21)': (B['s5'] >= 1.2 * gam) | (B['vp'] < 9) | (g > 21),
    'parallax / error < 10': np.abs(B['poe']) < 10,
    'odds over 0.25': O > 0.25, 'odds over 0.5 (more likely false than true)': doubt, 'odds over 1': O > 1}
R['criteria'] = []
for name, c in criteria.items():
    for t, tn in [(None, 'all')] + [(i, x[0]) for i, x in enumerate(TIERS)]:
        k = mirror if t is None else mirror & (tier == t); P, Q = int((k & ~neg).sum()), int((k & neg).sum()); p1, q1 = int((k & ~neg & c).sum()), int((k & neg & c).sum()); good = P - Q
        r = {'criterion': name, 'tier': tn, 'flagged': p1, 'falseCaught': q1, 'falseAll': Q, 'goodLost': p1 - q1, 'goodAll': good, 'falseLeft': Q - q1}; R['criteria'].append(r)
        out(f'{name} | {tn}: marks {p1}; false caught {q1} of {Q} ({100 * q1 / Q:.1f} %); good lost {p1 - q1} of {good} ({100 * (p1 - q1) / good:.2f} %); false left {Q - q1} ({100 * (Q - q1) / (P - p1):.2f} % of what stays)')
    k = mirror & strip & (tier < 2); out(f'     in the strip within 200 pc: positive {int((k & ~neg).sum())} -> {int((k & ~neg & ~c).sum())}, negative {int((k & neg).sum())} -> {int((k & neg & ~c).sum())}')
s_doubt = np.full(len(where), 255, np.uint8); have = where >= 0; v = O[where[have]]; s_doubt[have] = np.where(np.isnan(v), 255, (v > 0.5).astype(np.uint8)); s_doubt.tofile(os.path.join(D, 'doubtful.u8')); out('of our stars: good', int((s_doubt == 0).sum()), 'doubtful', int((s_doubt == 1).sum()), 'not judged', int((s_doubt == 255).sum()))
# ---- 5. GCNS, within 100 pc by our parallax
near = have & (np.where(have, B['plx'][np.maximum(where, 0)], 0) >= 10); w = where[near]; q = gcns[near]; inn = q[:, 3] == 0; rej = q[:, 3] == 1; gone = np.isnan(q[:, 3]); d = s_doubt[near]; G_, Y_, C_ = g[w], absG[w], br[w]
out(f'GCNS: {len(w)} of ours with parallax >= 10 mas: {inn.sum()} in the catalogue, {rej.sum()} left out by it, {gone.sum()} it does not know'); R['gcns'] = {'ours': len(w), 'in': int(inn.sum()), 'rejected': int(rej.sum()), 'unknown': int(gone.sum())}
pr = q[:, 0]; out('   probability of those left out: under 0.1:', int((rej & (pr < 0.1)).sum()), ' 0.1-0.38:', int((rej & (pr >= .1) & (pr < 0.38)).sum()), ' 0.38 or more (left out for the distance):', int((rej & (pr >= .38)).sum()), ' in the catalogue under 0.5:', int((inn & (pr < 0.5)).sum()))
low = rej & (pr < 0.38)
for n, m in [('in the catalogue', inn), ('left out, low probability', low), ('left out, else', rej & ~low), ('not known to it', gone)]:
    S = (Y_ >= 15) & (Y_ < 17) & (C_ >= 1.5) & (C_ < 4); out(f'   {n}: {m.sum()}; doubtful by us {int((m & (d == 1)).sum())}; in the strip {int((m & S).sum())}; without BP-RP {int((m & np.isnan(C_)).sum())}; G median {np.nanmedian(G_[m]):.1f}; M_G 10/50/90', np.round(np.nanpercentile(Y_[m], [10, 50, 90]), 1), 'BP-RP', np.round(np.nanpercentile(C_[m], [10, 50, 90]), 1)); R['gcns'][n] = [int(m.sum()), int((m & (d == 1)).sum()), int((m & S).sum()), int((m & np.isnan(C_)).sum())]
# ---- 6. Colours that are not sure, of stars whose distance is good
cs = np.abs(B['cstar']) / sigma_c(np.clip(g, 4, 21)); ok = ~neg & (O <= 0.5) & ~np.isnan(br); R['colour'] = []
for t, tn in [(None, 'all')] + [(i, x[0]) for i, x in enumerate(TIERS)]:
    k = ok if t is None else ok & (tier == t); a3, a5, f, n5 = [int((k & m).sum()) for m in (cs > 3, cs > 5, B['fb'] < 1, B['bpoe'] < 5)]; u = int((k & ((cs > 5) | (B['bpoe'] < 5))).sum()); out(f'colours, {tn}: {int(k.sum())} good distances; |C*| > 3 sigma {a3}, > 5 sigma {a5}; BP flux under 1 e/s {f}; BP signal/noise under 5 {n5}; > 5 sigma or under 5: {u} ({100 * u / k.sum():.1f} %)'); R['colour'].append([tn, int(k.sum()), a3, a5, f, n5, u])
    ks = k & strip; out(f'     in the strip {int(ks.sum())}, not sure {int((ks & ((cs > 5) | (B["bpoe"] < 5))).sum())}')
s_col = np.full(len(where), 255, np.uint8); bad = (cs > 5) | (B['bpoe'] < 5); s_col[have] = np.where(np.isnan(br[where[have]]), 255, bad[where[have]]); s_col.tofile(os.path.join(D, 'colour.u8'))
# ---- 7. Beyond the ends of the table of colours (ours, all astrometry)
R['ends'] = {n: [int((~neg & m & (tier == t)).sum()) for t in range(3)] for n, m in [('redder than 5.1', br > 5.1), ('bluer than -0.12', br < -0.12), ('bluer, M_G over 8 (white dwarfs)', (br < -0.12) & (absG > 8))]}; out('table ends by depth:', R['ends'])
json.dump(R, open(os.path.join(D, 'result.json'), 'w'), indent=1)
