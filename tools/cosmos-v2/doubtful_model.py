"""COS-V2-18: the criterion of a doubtful distance (COS-V2-17b, docs/cosmos-v2-doubtful-distances.md) in one place: fitted by survey-doubtful.py on the mirror, used by distances.py on the same stars and on those just beyond 300 pc."""
import numpy as np

NAMES = ['s5', 'ruwe', 'aen', 'gof', 'poe', 'vp', 'mp', 'ha', 'hg', 'g', 'ecl_lat']
sigma_c = lambda g: 0.0059898 + 8.817481e-12 * g ** 7.618399  # Riello et al. 2021, eq. 18
def raw_features(B):
    with np.errstate(divide='ignore', invalid='ignore'):
        return [np.log(np.clip(B['s5'], 0.01, 50)), np.log(np.clip(B['ruwe'], 0.5, 50)), np.log1p(np.clip(B['aen'], 0, 100)), np.sign(B['gof']) * np.log1p(np.abs(B['gof'])), np.log(np.clip(np.abs(B['poe']), 5, 1e3)), np.log(np.clip(B['vp'], 5, 200)), np.log1p(B['mp']), np.log(np.clip(B['ha'], 0.001, 10)), np.log1p(B['hg']), np.clip(B['g'], 12, 21.5), np.abs(B['ecl_lat']) / 90]
def design(z): n = z.shape[1]; return np.concatenate([np.ones((len(z), 1), np.float32), z] + [z[:, [i]] * z[:, i:] for i in range(n)], 1).astype(np.float64)
def half_of(ids): return (np.asarray(ids, np.int64) >> 47) % 2 == 0  # areas of 0.2 square degrees, one in two
def save(path, median, mean, dev, wa, wb): np.savez(path, median=median, mean=mean, dev=dev, wa=wa, wb=wb)
def load(path): return dict(np.load(path))
def odds_of(M, ids, B):
    """The odds that each source is false; NaN: not judged (not the ordinary astrometry, or no G); 0 brighter than G 17. Every star by the fit of the other half of the sky."""
    F = [np.where(np.isfinite(f), f, m) for f, m in zip(raw_features(B), M['median'])]; Z = np.stack([(f - a) / d for f, a, d in zip(F, M['mean'], M['dev'])], 1).astype(np.float32); O = np.full(len(ids), np.nan); g = B['g']; ordinary = B['origin'] == 1; h = half_of(ids)
    for rows, w in ((np.flatnonzero(ordinary & (g >= 17) & h), M['wb']), (np.flatnonzero(ordinary & (g >= 17) & ~h), M['wa'])):
        for a in range(0, len(rows), 200000): r = rows[a:a + 200000]; O[r] = np.exp(np.clip(design(Z[r]) @ w, -30, 30))
    O[ordinary & (g < 17)] = 0; return O
def colour_unsure(B):
    """The corrected excess factor over 5 sigma, or a signal to noise of BP under 5."""
    with np.errstate(invalid='ignore'): return (np.abs(B['cstar']) / sigma_c(np.clip(B['g'], 4, 21)) > 5) | (B['bpoe'] < 5)
