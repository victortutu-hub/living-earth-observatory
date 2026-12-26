"""COS-V2-08b: what colour a star of a given M_G can have, from published tables only.

1. The typical intrinsic colour for an M_G (stars without BP-RP): the mean dwarf sequence of E. Mamajek (EEM_dwarf_UBVIJHK_colors_Teff.txt,
   version 2022.04.16; Pecaut & Mamajek 2013, ApJS 208, 9), columns Bp-Rp and M_G, read as tools/build-cosmos.mjs readDwarfTable reads it
   (the relation the app already uses for its colours: rows in order, stopping where Bp-Rp turns back after M8.5V), inverted: M_G -> Bp-Rp,
   linear between the rows, held at the end rows outside the table.
2. The plausible colours for an M_G (the domain): the HR diagram of the Gaia Catalogue of Nearby Stars (Gaia Collaboration, Smart et al.
   2021, A&A 649, A6; tmp/cos01/source/gcns-main.csv, the file the app is built from), stars within 100 pc, where the extinction is small
   (COS-V2-08a: median A_G 0.011 mag): gcns_prob >= 0.38 (the paper's threshold for the catalogue), ruwe < 1.4, G, BP and RP measured,
   M_G = G + 5 log10(parallax / 100). Per bin of DOMAIN_STEP mag in M_G, the DOMAIN_LOW .. DOMAIN_HIGH percentiles of BP-RP; a bin with
   fewer than DOMAIN_MIN_STARS stars is widened (its neighbours added, both sides) until it has them; outside the covered M_G range the
   domain is undefined (no test there).
"""
import csv
import math

import numpy as np

DOMAIN_STEP = 0.25
DOMAIN_LOW, DOMAIN_HIGH = 0.5, 99.5
DOMAIN_MIN_STARS = 50
GCNS_MIN_PROB = 0.38
GCNS_MAX_RUWE = 1.4


def dwarf_sequence(path):
    """[(bpRp, absG)] of the Mamajek table, as readDwarfTable (build-cosmos.mjs)."""
    lines = open(path, encoding='utf-8', errors='replace').read().splitlines()
    head = next(l for l in lines if l.startswith('#SpT') and 'Teff' in l)[1:].split()
    rows = []
    for line in lines:
        if not line[:1] in 'OBAFGKMLTY' or len(line) < 2 or not line[1].isdigit():
            continue
        cells = line.split()

        def value(k):
            i = head.index(k)
            v = cells[i] if i < len(cells) else '...'
            try:
                return float(v.rstrip(':'))
            except ValueError:
                return math.nan
        teff, bprp, absg = value('Teff'), value('Bp-Rp'), value('M_G')
        if not (math.isfinite(teff) and math.isfinite(bprp) and math.isfinite(absg)):
            continue
        if rows and bprp <= rows[-1][0]:
            break
        rows.append((bprp, absg))
    return rows


class TypicalColour:
    """M_G -> the dwarf Bp-Rp (linear between the rows; held at the ends). M_G must grow with Bp-Rp along the table (checked)."""

    def __init__(self, path):
        rows = dwarf_sequence(path)
        self.bprp = np.array([r[0] for r in rows])
        self.absg = np.array([r[1] for r in rows])
        if not np.all(np.diff(self.absg) > 0):
            # keep the rows where M_G grows (the table is monotonic in M_G over the dwarfs; report otherwise)
            keep = np.concatenate([[True], np.diff(np.maximum.accumulate(self.absg)) > 0])
            self.dropped = int((~keep).sum())
            self.bprp, self.absg = self.bprp[keep], self.absg[keep]
        else:
            self.dropped = 0

    def __call__(self, absg):
        return np.interp(absg, self.absg, self.bprp)


class Domain:
    """The BP-RP range of the GCNS HR diagram at an M_G (NaN, NaN where undefined)."""

    def __init__(self, path):
        g, bp, rp, plx = [], [], [], []
        with open(path, encoding='utf-8', newline='') as f:
            for r in csv.DictReader(f):
                try:
                    vals = [float(r['phot_g_mean_mag']), float(r['phot_bp_mean_mag']), float(r['phot_rp_mean_mag']), float(r['parallax']),
                            float(r['gcns_prob']), float(r['ruwe'])]
                except ValueError:
                    continue
                if vals[4] < GCNS_MIN_PROB or not (vals[5] < GCNS_MAX_RUWE) or not (vals[3] > 0):
                    continue
                g.append(vals[0]); bp.append(vals[1]); rp.append(vals[2]); plx.append(vals[3])
        g, bp, rp, plx = map(np.array, (g, bp, rp, plx))
        self.stars = int(g.size)
        absg = g + 5 * np.log10(plx / 100.0)
        colour = bp - rp
        lo_m = math.floor(absg.min() / DOMAIN_STEP) * DOMAIN_STEP
        n_bins = int(math.ceil((absg.max() - lo_m) / DOMAIN_STEP)) + 1
        idx = np.floor((absg - lo_m) / DOMAIN_STEP).astype(int)
        by_bin = [colour[idx == i] for i in range(n_bins)]
        counts = np.array([b.size for b in by_bin])
        self.start = lo_m
        self.lo = np.full(n_bins, np.nan)
        self.hi = np.full(n_bins, np.nan)
        self.widened = np.zeros(n_bins, dtype=int)
        total = counts.sum()
        for i in range(n_bins):
            if counts[i] == 0:
                continue  # an empty bin stays undefined (no star of the nearby sample has this M_G)
            w = 0
            while counts[max(0, i - w): i + w + 1].sum() < DOMAIN_MIN_STARS and counts[max(0, i - w): i + w + 1].sum() < total:
                w += 1
            sel = np.concatenate(by_bin[max(0, i - w): i + w + 1])
            self.lo[i], self.hi[i] = np.percentile(sel, [DOMAIN_LOW, DOMAIN_HIGH])
            self.widened[i] = w
        # the covered range: the first and last non-empty bins (undefined outside, and in empty bins inside)
        self.n_bins = n_bins

    def at(self, absg):
        absg = np.asarray(absg, dtype=np.float64)
        i = np.floor((absg - self.start) / DOMAIN_STEP)
        ok = np.isfinite(i) & (i >= 0) & (i < self.n_bins)
        ii = np.where(ok, i, 0).astype(int)
        lo = np.where(ok, self.lo[ii], np.nan)
        hi = np.where(ok, self.hi[ii], np.nan)
        return lo, hi

    def inside(self, colour, absg):
        """True / False where the domain is defined; `defined` says where."""
        lo, hi = self.at(absg)
        defined = np.isfinite(lo) & np.isfinite(colour)
        return defined & (colour >= lo) & (colour <= hi), defined

    def describe(self):
        return {'source': 'GCNS (Gaia Collaboration, Smart et al. 2021, A&A 649, A6), gcns-main.csv', 'stars': self.stars,
                'cuts': {'gcns_prob_min': GCNS_MIN_PROB, 'ruwe_max': GCNS_MAX_RUWE}, 'binMag': DOMAIN_STEP,
                'percentiles': [DOMAIN_LOW, DOMAIN_HIGH], 'minStarsPerBin': DOMAIN_MIN_STARS,
                'absGRange': [self.start, self.start + self.n_bins * DOMAIN_STEP],
                'bins': [[round(self.start + i * DOMAIN_STEP, 3), None if math.isnan(self.lo[i]) else round(float(self.lo[i]), 4),
                          None if math.isnan(self.hi[i]) else round(float(self.hi[i]), 4), int(self.widened[i])] for i in range(self.n_bins)]}
