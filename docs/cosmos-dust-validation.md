# Living Cosmos v2: interstellar extinction from the Edenhofer et al. 2024 dust map (COS-V2-08a)

Computed on 2026-12-26. Data and validation only: nothing is rendered, the tiles and the app are not changed. The large files stay in
`tmp/cos-v2-08/` (not versioned). Tools: `tools/cosmos-dust-fetch.mjs`, `tools/cosmos-dust-gaia-ap.mjs`, `tools/cosmos-dust-input.mjs`,
`tools/cosmos_dust/*.py` (Python 3.12.10 in `tmp/cos-v2-08/venv`).

## Map and environment

- Map: Edenhofer et al. 2024, A&A 685, A82 (arXiv:2308.01295). Zenodo 10.5281/zenodo.8187943, v1.0. HEALPix nside 256, ordering NEST. The 516 radial cells run from 68.81 to 1244.60 pc (cell centres). There are 12 posterior samples, plus the integrated inner layer (≤ 68.8 pc).

| File | Bytes | md5 (= Zenodo) | sha256 |
|---|---:|---|---|
| mean_and_std_healpix.fits | 3,252,715,200 | 10c823a5fcf81b47b6e15530bcdf54dc | 7c36dd928afcd2a774ce746ccddba95a1d8490d7a034073fd622c57217c63ae6 |
| samples_healpix.fits | 19,516,121,280 | aa0aa435e013784fe18a5cb24e379b05 | d92bc7c87b8807f595ad6543e83d271c3b1c406d6950b2905e2609160e096c4d |

- Packages:

  | Package | Version |
  |---|---|
  | dustmaps | 1.0.14 (no-deps) |
  | numpy | 2.5.5 |
  | scipy | 1.18.1 |
  | astropy | 8.0.3 |
  | astropy-healpix | 2.0.1 |
  | astropy-iers-data | 0.2026.12.21.0.35.56 |
  | h5py | 3.16.0 |

- healpy has no Windows wheel, and its source build fails. Its `get_interp_weights` is therefore served by astropy-healpix through a shim (`healpix_interp.py`). dustmaps' own code runs unchanged.

## Proofs that the computation is dustmaps' method

- **`check_healpix.py`** (all pass):
  - **Transcription of healpy 1.20.1 `get_interpol`.** The line-by-line Python transcription reproduces healpy's test and docstring values. That covers `get_interp_weights`, `get_interp_val`, `ring2nest` and `nest2ring`.
  - **astropy-healpix against the transcription.** At nside 256, in ring and nested ordering, the two pick the same 4 cells. The weights differ by at most 1.8e-13. The directions were:
    - 1,000 random directions;
    - 20 directions towards known clouds;
    - 144 edge directions (poles, cap boundaries, l = 0/360).
  - **Points lying exactly on a ring.** healpy gives the next ring a weight of ~1e-14; astropy-healpix gives it 0.
  - **Through dustmaps' `_interp_hpxr2lbd` on the real map,** the largest relative difference is 3.7e-14.
- **`check_integration.py`** checks one sample at a time against `Edenhofer2023Query(load_samples=True, integrated=True)`, on a synthetic FITS with the structure of `samples_healpix.fits`.
  - The samples, the mean and the std are bit-identical, with and without the inner layer.
  - The positions must be the ones dustmaps actually uses: its `gal_to_shape` round-trips the distance through kpc. On the raw distances the difference is ≤ 2.2e-15.

## Units and conversion (published relations only)

1. **The map is in the unitless ZGR23 extinction E per pc** (FITS `CUNIT`; dustmaps docstring). Edenhofer et al. 2024, §3 footnote 1:
   > "The ZGR23 extinction is in arbitrary units but can be translated to an extinction at any given wavelength by using the extinction curve published at https://doi.org/10.5281/zenodo.7692680."

   They multiply by 2.8 for Johnson V at 540 nm.
2. **E → A0 at 550 nm.** Zhang, Green & Rix 2023, Zenodo 7692680 (record 7811871, v1.2). README:
   > "The extinction value (in mag) is given by multiplying the extinction curve and `E`"

   From `extinction_curve.txt`, R(542 nm) = 2.766111 and R(552 nm) = 2.658159. Interpolated linearly, R(550 nm) = 2.679749.
3. **A0 → A_G: the official Gaia EDR3 extinction law** (cosmos.esa.int/web/gaia/edr3-extinction-law; Fitzpatrick et al. 2019 curve).
   - **Formula:** k_G = a1 + a2 X + a3 X² + a4 X³ + a5 A0 + a6 A0² + a7 A0³ + a8 A0 X + a9 A0 X² + a10 X A0², with X = (BP−RP)0.
   - **Coefficients:** the BPRP rows of `Fitz19_EDR3_MainSequence.csv` / `Fitz19_EDR3_HRDTop.csv`. The zip's sha256 is 828ee1ce…abc3b.
   - **Which fit:** HRDTop for M_G < 5, MainSequence otherwise.
   - **Intrinsic colour:** solved per sample from X + A0 (k_BP − k_RP) = (BP−RP)obs, by bisection.
   - **Outside the law's range:** X outside −0.06…2.5 is evaluated at the edge and flagged. The law says "do not extrapolate".
   - **Coefficient check:** `check_gaia_law.py` finds the coefficients identical to the CSVs. The colour round trip is within 3e-12.
4. **Per star:** E for each of the 12 samples (the integrated line of sight, as dustmaps' default *with* the inner layer), then A0, then A_G. The result is the mean and the std (ddof 0) over the samples. The variant *without* the inner layer is written too. The paper calls that layer "likely spurious" but suggests adding it back for integrated extinction. The main variant was chosen before any comparison.
5. **Stars nearer than the first radial cell centre (68.81 pc)** get A = 0, flagged `UNDER_MAP`: the map starts there, and dustmaps returns NaN.

Output (`tmp/cos-v2-08/extinction/`), per set: `source_id`, then A_G, σ, A0, E, (BP−RP)0 and the no-inner variant, plus flags.

| Set | Stars | File | Size | sha256 |
|---|---:|---|---:|---|
| Tiles (`tmp/cos-v2-06`) | 6,352,076 | `tiles.bin` | 387.5 MB | 8c84d0e2…decc6 |
| App catalogue | 304,173 | `app.bin` | 18.6 MB | 8a7d34bd…0fbd |

The chunk format is unchanged.

## Validation against Gaia DR4 (same edition as the tiles)

The reference is `gaiadr4.ap_xp.ag_gspphot` (GSP-Phot, best library, BP/RP spectra), matched by `source_id`. It covers 5,761,710 tile stars. The difference is ours − Gaia; nothing is fitted or adjusted. σ is the robust spread, 1.4826 × the median absolute deviation.

| Distance | Compared | Median difference | σ (robust) | std | 16–84 % | Our median A_G | Gaia median A_G |
|---|---:|---:|---:|---:|---|---:|---:|
| 0–100 pc | 287,511 (94,271 set to 0) | −0.455 | 0.270 | 0.646 | −0.697 … −0.037 | 0.011 | 0.466 |
| 100–200 pc | 1,658,067 | −0.456 | 0.218 | 0.380 | −0.673 … −0.104 | 0.025 | 0.498 |
| 200–300 pc | 3,521,050 | −0.434 | 0.213 | 0.324 | −0.631 … −0.098 | 0.059 | 0.519 |

Only 3–10 % of the stars agree within the combined 1σ. Without the inner layer the medians are −0.465, −0.470 and −0.448.

**The difference is a function of colour**, the same at every distance:

| BP−RP | 0–100 pc | 100–200 pc | 200–300 pc |
|---|---:|---:|---:|
| < 0.5 | 0.000 | +0.101 | +0.128 |
| 0.5–1.0 (FGK) | −0.032 | −0.054 | −0.054 |
| 1.0–1.5 | −0.113 | −0.105 | −0.109 |
| 1.5–2.0 | −0.488 | −0.375 | −0.366 |
| 2.0–2.5 | −0.428 | −0.413 | −0.406 |
| 2.5–3.0 | −0.488 | −0.499 | −0.496 |
| > 3.0 | −0.548 | −0.654 | −0.611 |

Gaia's median A_G for stars within 100 pc is 0.47 mag. Inside the Local Bubble that is not physical. The large offset comes from GSP-Phot on cool stars, which are most of the sample (MARCS library: 5.42 M stars, median −0.44). For FGK stars the two agree to ~0.05 mag.

**Five large differences.** The first three show GSP-Phot's degeneracy: a hot star seen through heavy dust and a cool star with little dust have very similar BP/RP spectra.

1. **`165259178932295552`**, l 168.1° b −14.0°, 131 pc, BP−RP 3.51, M_G 8.6.
   - Gaia: A_G 7.41 mag; library OB, Teff 31,179 K. Ours: 0.059 ± 0.005.
   - An M dwarf fitted as a reddened O/B star.
   - It lies in front of the Taurus clouds (~140 pc), so little dust is expected.
2. **`2300460629216009856`**, l 118.9° b 22.7°, 51.7 pc, BP−RP 1.81.
   - Gaia: A_G 7.23; library OB, Teff 15,055 K. Ours: 0 (`UNDER_MAP`: set, not measured).
   - 7 mag at 52 pc is impossible: it is the same library error.
3. **`2931868787920010624`**, l 232.8° b −8.8°, 163 pc, BP−RP 1.21, M_G 7.9.
   - Gaia: A_G 7.12; library A, Teff 8,590 K. Ours: 0.016 ± 0.002.
   - A K dwarf fitted as a reddened A star (the A library shows the same degeneracy).
4. **`4061610628925980800`**, l 0.6° b 3.8° (Pipe / Ophiuchus), 265 pc, BP−RP 4.37.
   - Ours: 2.31 ± 0.04. Gaia: 0.03; library MARCS.
   - GSP-Phot's distance is 405 pc against 265 pc from the parallax. It traded extinction for distance.
   - With our A_G the intrinsic colour 2.83 is plausible: the star is behind the cloud.
5. **`4061669143575008256`**, l 0.6° b 4.0°, 160 pc, BP−RP 1.02, M_G 13.4.
   - Ours: 2.29 ± 0.15. Gaia: −0.08.
   - Our value implies an intrinsic colour of −0.12, which is implausible for this star, so here **the map is probably wrong for the star**.
   - The cloud front is near 150–160 pc in this direction. A star just in front of the front, within the map's radial smoothing and ~14′ cells, gets the extinction of the cloud.

## Effect on the stars

Main variant (with the inner layer).

| Distance | Stars | With A_G | Median A_G | p95 | Max | > 0.1 mag | > 0.5 mag | > 1 mag | Median σ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0–100 pc | 312,503 | 302,886 | 0.011 | 0.028 | 0.26 | 348 | 0 | 0 | 0.001 |
| 100–200 pc | 1,871,961 | 1,796,886 | 0.025 | 0.224 | 2.39 | 237,597 | 19,008 | 1,792 | 0.002 |
| 200–300 pc | 4,167,612 | 3,965,019 | 0.061 | 0.474 | 3.04 | 1,391,303 | 176,755 | 18,558 | 0.003 |

- **The app's catalogue (304,173 stars, ≤ 100 pc):** median 0.011, p95 0.028, 334 stars over 0.1 mag.
- **Without the inner layer:** the 0–100 pc median is 0.0003 mag, and 0.008 / 0.046 at 100–200 / 200–300 pc. Near the Sun the inner layer is almost all of the extinction.
- **Flags in the tiles:**

  | Flag | Stars | Meaning |
  |---|---:|---|
  | `NO_COLOUR` | 287,285 | no BP−RP, so no A_G (A0 is given) |
  | `X_CLAMPED` | 3,147,307 | (BP−RP)0 > 2.5, mostly M dwarfs; law evaluated at its edge |
  | `A0_BELOW_RANGE` | 43,910 | A0 < 0.01 |
  | `UNDER_MAP` | 105,133 | nearer than 68.81 pc, set to 0 |
  | `NOT_UNIQUE` | 0 | — |

## The ten dustiest sky regions

Method: stars at 200–300 pc with an A_G, grouped in HEALPix nside 16 cells (~3.7°). Only cells with ≥ 30 stars are kept, ranked by their median A_G. The best ten are taken at least 10° apart. Cloud positions are approximate.

| l | b | Median A_G | p95 | Stars | Known cloud |
|---:|---:|---:|---:|---:|---|
| 354.4 | +17.0 | 1.11 | 1.76 | 1,188 | ρ Ophiuchi (1.3°) |
| 19.7 | +4.8 | 1.03 | 1.50 | 1,824 | Aquila Rift (8.3°) |
| 343.1 | +7.2 | 0.96 | 1.51 | 1,506 | Lupus (8.8°) |
| 171.6 | −14.5 | 0.96 | 1.56 | 1,120 | Taurus (0.6°) |
| 16.9 | +17.0 | 0.94 | 1.29 | 1,506 | none within 10° (between Ophiuchus and the Aquila Rift) |
| 180.0 | −7.2 | 0.85 | 1.44 | 1,349 | none within 10° (Taurus 10.4°, Auriga 15°) |
| 5.6 | +17.0 | 0.82 | 1.29 | 1,450 | none within 10° (Ophiuchus L1688/L1689 at 11.3°) |
| 5.6 | +2.4 | 0.74 | 0.95 | 3,330 | Pipe (6.2°) |
| 180.0 | −22.0 | 0.72 | 1.09 | 1,263 | none within 10° (Taurus 11.1°; towards Perseus/Taurus) |
| 337.5 | +17.0 | 0.65 | 1.06 | 1,393 | Lupus (2.4°) |

## Format cost (not applied)

The 9 bytes per star of the tiles do not change. For A_G + σ, error is the absolute error after quantisation.

| Scheme | Bytes per star | A_G error, max / p99 | σ error, max | Clipped |
|---|---:|---|---|---|
| A: uint8 linear, 0.01 mag steps (σ 0.004 mag) | 2 | 0.50 / 0.005 mag | 0.002 | 27 A_G values above 2.54 mag |
| **B: uint8 square-root scale** (A_G = 6 (q/254)², σ = 1.5 (q/254)²; 255 = no value) | 2 | 0.016 / 0.006 mag | 0.002 | none |
| C: uint16 A_G (0.001 mag) + uint8 σ as in B | 3 | 0.0005 / 0.0005 mag | 0.002 | none |

- **Proposal: B.** It costs +2 bytes per star (9 → 11, +22 %), that is +12.7 MB for the 6,352,076 tiles. Its error is below σ_law (the Gaia law's own uncertainty is up to 3.5 %) for almost all stars.
- **σ may not be worth storing:** it is the spread of the map samples only (median 0.001–0.003 mag). It is far below the systematic uncertainty shown by the validation.

## Risks

- **The validation does not confirm the map's absolute level.** The comparison is dominated by a known weakness of GSP-Phot (cool stars, hot-library mis-fits, the extinction–distance trade). A fairer reference for the main sequence would be a sample of FGK stars, where the two agree to −0.05 ± 0.04 mag.
- **Half of the stars are redder than the Gaia law's range** ((BP−RP)0 > 2.5). Their A_G uses the law at its edge. 287,285 stars have no BP−RP and no A_G.
- **The inner layer jumps at 68.81 pc:** 0 just inside, ~0.01 mag just outside. Without it, the 0–100 pc values are ~0.
- **The map's resolution** (~14′, radial smoothing) gives cloud extinction to stars just in front of a cloud front (case 5).
- **σ is the map's sample spread only**; it does not include the law or the distance.

# COS-V2-08b: corrections, format and the probe

Data in `tmp/cos-v2-08b/` (not versioned). The script for each result is named next to it.

## 1. Stars nearer than the map (≤ 68.81 pc)

- **What dustmaps does:** `_interp_hpxr2lbd` finds the radius with `searchsorted` and gives NaN to every distance ≤ the first radius r0, including r0 itself. dustmaps has no rule for this case.
- **The rule used here:** the dust density is constant from the Sun to r0. So E(d) = E(r0⁺) · d / r0, where E(r0⁺) is the value of the map just above r0: `nextafter(float64(r0), +inf)`. r0 is stored as float32, and a float32 step would miss by 7.6·10⁻⁶ pc.
- **Why this rule:** Edenhofer et al. 2024, §2 and appendix (main.tex lines 509–512 and 922–935):
  - the inner ~69 pc are "effectively free of dust" (Leike et al. 2020);
  - the inner layer is the integral of the map up to r0, mostly spurious, but kept for consistency with ZGR23.
  
  Constant density spreads that integral evenly in distance. It is the least-assumption choice: no structure the map does not resolve.
- **Proof:**
  - `check_08b.py`, on a synthetic map, over 600 directions: the value just below r0 equals the value just above it to 4.8·10⁻¹⁰ relative. The result is monotonic, E(0) = 0, and beyond r0 it is bit-equal to dustmaps.
  - `check_continuity.py` gives A_G on the real map (12 samples, a star with BP−RP = 1.0 and M_G = 6):

| Direction (l, b) | 60 pc | 65 pc | 68 pc | 68.81 pc | 70 pc | 75 pc |
|---|---:|---:|---:|---:|---:|---:|
| ρ Oph (354, +17) | 0.0100 | 0.0108 | 0.0113 | 0.0115 | 0.0117 | 0.0130 |
| Taurus (171.6, −14.5) | 0.0135 | 0.0147 | 0.0153 | 0.0155 | 0.0156 | 0.0159 |
| High latitude (90, +60) | 0.0126 | 0.0136 | 0.0142 | 0.0144 | 0.0146 | 0.0151 |

- **Stars affected:** 105,133 tiles stars lie under r0. Their A_G was 0 in COS-V2-08a; now it is p50 0.009, p99 0.032, max 0.14 mag.

## 2. Stars without BP−RP (287,285)

- **Typical colour:** read from the Mamajek dwarf sequence ("A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence", columns Bp-Rp and M_G), inverted in M_G. 60 rows are used; 1 non-monotonic row is dropped.
- **Iteration:** the dust changes M_G and the typical colour depends on M_G0, so the solution iterates M_G0 = M_G − A_G(typical(M_G0)) to a fixed point. The tolerance is 10⁻¹²; the iteration stops with an error rather than give a value that has not converged.
- **Uncertainty (d_col):** the largest |A_G(colour) − A_G(typical)| over the plausible colours. Those are the GCNS 0.5–99.5 % range at M_G0, or −0.25…5.1 where GCNS has too few stars.
- **Results** (`analyse_08b.py`):
  - no star is left at 0;
  - 3 stars have no A_G, because they have no M_G either;
  - A_G: p50 0.070, p99 0.74, max 2.65 mag;
  - d_col: p50 0.031, p99 0.40, max 1.05 mag.
- **Flag:** "colour unknown".

## 3. Consistency of the intrinsic colour ("extinction doubtful")

- **Domain:** the Gaia Catalogue of Nearby Stars HR diagram (Smart et al. 2021, A&A 649, A6), with gcns_prob ≥ 0.38 and RUWE < 1.4 (269,969 stars).
  - For every 0.25 mag of M_G, the domain is the 0.5–99.5 % range of BP−RP.
  - A bin with fewer than 50 stars is widened.
  - These are stars within 100 pc, practically free of dust.
- **The flag:** set when the star is inside the domain as observed, and outside it after the dust is removed ((BP−RP)0 at M_G − A_G). The value is not changed.
  - A star already outside before the correction (240,870) is not tested: the doubt there is not about the dust.
  - Nor is a star at an M_G without a domain (1,841), or a star without colour.
- **Results:**
  - 15,467 doubtful stars out of 5,822,148 tested (0.27 %): 387 at 0–100 pc, 3,712 at 100–200 pc and 11,368 at 200–300 pc.
  - In the dark clouds the share is no higher than elsewhere: 0.33 % in ρ Ophiuchi (110 of 32,861) and 0.23 % in the Pipe (96 of 41,442).
  - The densest cells are along the Galactic plane towards the centre, e.g. (l, b) = (0.0, −4.8): 99 of 28,198.
  - **The COS-V2-08a case 5 star (Gaia DR3/DR4 4061669143575008256, A_G 2.29) is not flagged.** Its intrinsic colour (−0.12) stays inside the domain at its M_G0. The test therefore does not catch every star placed by the map's resolution in front of a cloud.

## 4. Redder than the Gaia law's range (variant 1, the user's choice)

- **Above (BP−RP)0 = 2.5:** the law is extended by its tangent at 2.5, in G, BP and RP. This becomes the main value, with the flag "outside the Gaia extinction-law range".
- **The fixed edge (COS-V2-08a):** used only for the uncertainty, d_ext = |tangent − edge|.
- **Results:**
  - 3,412,304 stars (3,177,734 with an observed colour, the rest from their typical colour);
  - d_ext: p50 0.002, p90 0.012, p99 0.048, p99.9 0.12, max 0.81 mag;
  - 12.4 % of them have d_ext ≥ 0.01 mag;
  - the edge value equals COS-V2-08a exactly;
  - the 2,841,404 other stars are unchanged against COS-V2-08a (maximum difference 0).
- **Checks:** `check_gaia_law.py` §5 covers continuity at 2.5, equality with the polynomial inside the range, and a round trip on 20,000 red stars.
- **Not done:** synthetic photometry for cool stars (a separate lot, COS-V2-08c).

## 5. Format (levels `/4`)

- **Record:** 11 bytes per star, the 9 of format `/2` plus 2 more:
  - **A_G byte:** A_G = 4 · (q/254)², with q = 255 meaning none.
  - **Flags byte:**
    - bit 0: colour unknown;
    - bit 1: outside the law's range (redder or bluer);
    - bit 2: extinction doubtful;
    - bit 3: nearer than the map;
    - bits 4–7: the extra uncertainty d_ext + d_col, as 1 · (c/15)², rounded up so that it is never understated. c = 15 means 1 mag or more.
- **σ:** not stored.
- **Summed light:** each cube's summed light is stored twice, as observed and with the dust removed.
- **Cost for 0–300 pc:** 81.2 MB, of which 69.9 MB is stars and 11.4 MB summed light, against 62.8 MB for format `/2`.
- **Quantisation of A_G:** median 0.0008, p99 0.0048, max 0.053 mag; the max is at the top of the scale, where A_G is 3.04 mag. Nothing is clipped.
- **Extra uncertainty:** 2 stars are above 1 mag (1.20 mag), and are stored as "1 mag or more".
- **Checks:** `--check` 3a, 3b and 3c all pass.

## 6. The probe (`?lod=1&format=levels`)

- **The tiles hold the observed M_G and BP−RP**, so they already contain the dust between the Sun and the star.
  - `dust=1` (default): the star as observed, which is the rendering before this lot.
  - `?dust=0`: the star with the dust taken away. Brightness is M_G0 = M_G − A_G, so m = M_G0 + 5 log10(d/10) and with dust m = M_G0 + 5 log10(d/10) + A_G. The colour is the intrinsic (BP−RP)0. Its inverse, the reddening, is E(BP−RP) = (k_BP − k_RP)(X0, A0) · A0, from the same Gaia law (tangent above 2.5). In the probe, X0 is solved from the stored bytes; for a star without colour it is the typical colour.
  - The summed light of the unresolved stars uses the matching half of the stored pair.
  - Away from the Sun, the dust applied is still that of the Sun–star line. The legend says so ("away from the Sun an approximation").
- **Light of the frame taken by the dust** (`run-probe.mjs --dust`, Edge 159, 3 repetitions):
  - near the Sun: 12.3 %;
  - 150 pc outside: 14.2 %;
  - outside the 300 pc sphere: 8.0 %.
- **Panel:**
  - "Interstellar dust: A_G = X mag (Edenhofer et al. 2024 3D map)";
  - for a star redder than the law's range: "…; the Gaia extinction law is extrapolated for a star this red (uncertain by up to Y mag)";
  - one plain line for each other flag.

## Risks (COS-V2-08b)

- **The inner-layer dust is probably spurious** (the authors' own words). It is kept for consistency only, at ≤ 0.14 mag.
- **The tangent extension is not a measured law.** For the reddest stars it can differ from the edge by up to 0.81 mag. That difference is the stored uncertainty, not an error bar of the law.
- **The doubtful flag catches only a star whose correction moves it out of the domain.** A star in front of a cloud whose colour stays plausible (case 5) is not caught.
- **In the probe, the intrinsic colour is solved from quantised bytes**, both the colour byte and the A_G byte. It is a display value, not a catalogue value.
- **The JS port of the law is pinned to Python values** by tests (`tests/cos-v2-08b-dust.test.js`).

# COS-V2-09: dust as a volume (camera–star absorption) in the probe

Everything here is in the lab probe (`src/lab/cosmos-probe/`). The data stays in `tmp/cos-v2-09/`; nothing is published.

## 1. The 3D grid (`tools/cosmos_dust/grid.py`)

- **Quantity:** A0 per parsec. This is R550 × the E density of the posterior mean of Edenhofer et al. 2024, with R550 = 2.6797 (the 08a conversion).
- **Density along a ray:**
  - Between radial centres r_{i−1} and r_i, the density is the map's `dens_i · dvol_i / (r_i − r_{i−1})`.
  - Inner layer (0–68.81 pc): the constant density E(r0)/r0. This is the 08b rule, E(d) = E(r0)·d/r0, written as a density.
- **Cartesian grid:**
  - Centred on the Sun, a cube of ±300 pc on Galactic heliocentric axes: x towards l = 0, y towards l = 90, z towards the north galactic pole. These are the axes of the tile positions.
  - Every voxel is the mean over s³ sub-points, spaced about 1.2 pc apart: s = 4, 3 and 2 for 128³, 192³ and 256³. On the sky, each sub-point takes the nearest HEALPix pixel (nside 256).
  - Outside the 300 pc sphere the grid is 0.
- **Checks (`grid.py check`):**
  - 2,000 voxels recomputed independently: identical (relative difference 0).
  - On 107,605 random points of the map against the grid (192³): the difference is |Δ| p50 5.5e-6, p90 9.9e-5 and p99 1.1e-3 A0/pc. The mean over these points differs by +0.14 %. A map point is a single pixel × radial cell, so this difference is detail smaller than a voxel.

### Resolutions (A_G Sun→star through the grid vs through the mean map, all 6,352,073 stars with A_G)

| Grid | Voxel | f16 | u8 (sqrt/log) | f32 | \|ΔA_G\| p50 | p90 | p99 | max | behind clouds (A_G ≥ 0.3, 504,621 stars) p50 / p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 128³ | 4.69 pc | 4.2 MB | 2.1 MB | 8.4 MB | 0.0028 | 0.0287 | 0.141 | 1.35 | 0.048 / 0.338 |
| **192³** | **3.13 pc** | **14.2 MB** | 7.1 MB | 28.3 MB | **0.0020** | **0.0200** | **0.106** | 1.10 | 0.035 / 0.262 |
| 256³ | 2.34 pc | 33.6 MB | 16.8 MB | 67.1 MB | 0.0015 | 0.0146 | 0.081 | 1.04 | 0.026 / 0.205 |

- **Encodings:** the error of the encoding is below what the grid itself loses.
  - f16 equals f32 to 4 decimals.
  - u8sqrt (sqrt scale, vmax = max) moves p50 by 0.0001 and p99 by under 0.0001.
  - u8log (log scale, vmin = 1e-6) changes the max by up to 0.01.
- **Reference:** the mean map itself against 08b (the mean of the 12 samples of A_G) gives p50 0.00002, p99 0.0003. The comparison above is therefore with the map, not with sample noise.
- **Choice: 192³ in f16.**
  - Against 128³, it removes a quarter of the p99 error.
  - 256³ gains a further 0.025 at p99, but costs 2.4× the bytes. For the same step error it also needs more steps (see §2).
  - Neither resolution reaches 0.02 mag near the Sun (§2). The extra cost does not buy that threshold.
  - f16 rather than u8: the shader filters the density itself linearly (R16F texture) and needs no decoding. A sqrt or log encoding would interpolate the transformed value. u8sqrt is the option to halve the download (7.1 MB) at no measurable loss in A_G.

## 2. Camera→star extinction

- **Shader (`probe-dust-gpu.js`):** per star, the camera→star segment is clipped to the cube and marched with **48 midpoints** through the 3D texture (trilinear, 0 outside). The Gaia law (the same JS port as 08b, tangent above 2.5) gives A_G (added to the magnitude) and the reddened colour. Stars are stored at M_G0 and their intrinsic colour.
- **Summed light (blobs):** on the CPU, A0 runs camera → each octant's centre. Each octant's light and colour are scaled by the same law (`diffuseAt(..., absorb)`).
- **Step error (192³ f16; p99 of |A_G(N steps) − A_G(fine, quarter-voxel parts)| on 200,000 stars):**

| Camera | 16 | 24 | 32 | **48** | 64 | 96 | 128 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sun | 0.137 | 0.063 | 0.031 | **0.011** | 0.006 | 0.003 | 0.001 |
| near (standard view) | 0.138 | 0.063 | 0.031 | **0.011** | 0.006 | 0.003 | 0.001 |
| 150 pc out | 0.173 | 0.091 | 0.051 | **0.019** | 0.010 | 0.004 | 0.003 |
| outside, 700 pc | 0.285 | 0.174 | 0.112 | **0.050** | 0.025 | 0.011 | 0.005 |
| outside → GC | 0.320 | 0.201 | 0.133 | **0.059** | 0.027 | 0.011 | 0.007 |
| outside → Taurus | 0.412 | 0.267 | 0.178 | **0.080** | 0.039 | 0.016 | 0.008 |
| ρ Oph from 150 pc | 0.195 | 0.101 | 0.055 | **0.021** | 0.012 | 0.004 | 0.003 |

  At 256³ and 48 steps the same errors are larger (outside 0.071, Taurus 0.109). A finer grid needs more steps.
- **Near the Sun, against 08b** (near camera, the same stars, all 6.35 M): |ΔA_G| p50 0.0023, **p99 0.115** with 48 steps. It is 0.118 with 32 steps and 0.114 with 64, so the steps are not the cause. The difference is the grid's smoothing of fine structure close to the Sun: a pixel of nside 256 is under 1 pc wide at 68 pc, while a voxel is 3.1 pc. At 256³ it is still 0.099.
  - **p99 is above 0.02 mag, so the legend keeps the mention:** "an approximation of the map". `CAMERA_PATH_APPROXIMATE = true` in `probe-dust-grid.js`.

## 3. Clouds only absorb (conservation)

Nothing luminous is added. A cloud shows only as the dimming of the stars and summed light behind it. The check, in `run-probe.mjs --volume` (Edge 159, 3 repetitions, identical every time):
- the GPU measures the frame's light with dust on and off, using the same scene and the uniform `uDustOn`;
- the CPU predicts both from the same attributes.

| View | GPU with / without | CPU with / without | difference | GPU/CPU light |
|---|---:|---:|---:|---:|
| near | 0.8748 | 0.8748 | −0.00 % | 1.000 |
| 150 pc out | 0.8855 | 0.8854 | 0.01 % | 1.001 |
| outside | 0.9060 | 0.9060 | −0.00 % | 1.000 |

The light with dust equals the light without dust × the transmission, within 0.01 %.

## 4. `?dustview=density`

- A separate mode, off by default. It is only valid with the camera path; any other combination is an error.
- The density is drawn as a faint green haze (0.15, 1.0, 0.35), a colour no star has. It is a box rendered from the inside, with 96 steps per pixel.
- It carries the visible label "VISUALISATION: dust density (Edenhofer et al. 2024), not light".
- It is the only mode that adds light. The frame light it measures includes the haze, so it is not used for conservation.

## 5. Comparison parameters

- `?dust=0`: no dust (intrinsic stars and summed light).
- `?dustpath=sun`: the 08b behaviour (the Sun→star dust stored in the tiles).
- Default with dust: the camera path.

## 6. Captures (`tmp/cos-v2-09/`)

- `outside-towards-galactic-centre-{dust,no-dust,density}.png`
- `outside-towards-taurus-{dust,no-dust,density}.png`
- `rho-ophiuchi-from-150pc-{dust,no-dust,density}.png`
- `near-{dust,no-dust,density}.png`

From outside the sphere, the dark lanes towards the galactic centre and Taurus appear only with dust. Their places match the haze of the density view.

From 150 pc towards ρ Oph the difference is small. The camera is about 200 pc from the cloud, and few stars of the sample lie behind it.

## 7. Frame times (Edge 159, 3 repetitions, median / p95 ms)

| View | camera path | no dust | density view | Sun path (08b) | dust cost |
|---|---|---|---|---|---:|
| near | 18.05 / 19.77 | 8.90 / 10.51 | 21.95 / 24.01 | 8.75 / 10.10 | +103 % |
| 150 pc out | 5.20 / 7.81 | 5.00 / 6.40 | 9.05 / 11.30 | 4.90 / 6.10 | +4 % |
| outside | 47.10 / 49.56 | 12.90 / 17.31 | 50.25 / 53.41 | 12.35 / 15.73 | +265 % |

Where the cost comes from:
- **near:** the CPU choice goes from 0.6 to 4.1 ms (the blob absorption) and the GPU from 4.4 to 8.9 ms (48 fetches per star);
- **outside:** the CPU goes from 1.7 to 20 ms and the GPU from 4.8 to 17.5 ms.

The cost is above 30 %. **Proposed reductions (not applied):**
1. Recompute the camera→star A_G only when the camera moves, in a compute pass into a buffer. A still frame would then cost the same as without dust.
2. Cache the absorption of each octant per camera position, and recompute it only after a displacement of more than a voxel. This removes most of the CPU part.
3. Use steps proportional to the length of the segment inside the cube (about one voxel per step, at most 48). Short rays near the Sun would use fewer.
4. Add a coarse mip (96³) for faint or distant stars, where a 0.05 mag error is invisible.

## Risks (COS-V2-09)

- **Outside the 300 pc cube the grid is 0.** A camera beyond it sees only the dust inside the cube, so dust beyond 300 pc is not counted (also true in 08b).
- **The grid smooths the map near clouds:** behind clouds the p99 is 0.26 mag at 192³. Near the Sun the p99 against 08b is 0.115 mag, which is why the legend keeps "an approximation of the map".
- **The summed light is absorbed per octant**, along the line to the octant's centre, not per star. The colour factor uses one reference colour per blob.
- **The per-frame cost** is high in the near and outside views (§7).
- **The density view adds light by design.** It is labelled and off by default, and never used for a measurement of light.

# COS-V2-09b: dust as a volume, faster, more exact, the same sphere as the stars

The probe only (`src/lab/cosmos-probe/`, `?lod=1&format=levels`). The public pages and the delivery archive are unchanged.
Evidence lives in `tmp/cos-v2-09b/`:
- `camera-compare.json`, `truth/`;
- `results.json` and `run-probe.log`, from `node tools/cosmos-probe/run-probe.mjs --volume-b --reps 3`;
- the captures.

## 1. The differential correction

The camera→star extinction is now:

`A_G = A_G(08b, Sun→star, exact) + [A_G(grid, camera→star) − A_G(grid, Sun→star)]`

The reddening E(BP−RP) uses the same rule. Both are evaluated at the star's intrinsic colour (`probe-dust-grid.js correctedDust`).
- With the camera at the Sun, the bracket is the same integral twice, so the result is 08b's exactly. This is checked by unit tests and on the GPU: across 1.72 M, 0.45 M and 2.12 M drawn stars, 0 values of A_G and 0 colours differ from 08b.
- The summed light (blobs) uses the same correction per octant. A brightened octant is held at its light with the dust removed (`blobsClipped`).

**Reference.** `grid.py truth` gives the truth for 50,000 stars, seed 9:
- A0 from each camera through the map, evaluated as dustmaps does (log E bilinear on the sky, linear in r, integrated as d/dr in parts of 0.1 pc), inside 300 pc;
- the dust beyond 300 pc, reported separately;
- a check against dustmaps from the Sun: p99 |ΔA0| = 0.001.

**p99 |A_G − truth| in mag, grid 192³** (09 grid). The step rule changes nothing in the 3rd decimal: 48 equal steps, one per voxel and half a voxel all agree.

| View | before (09: grid, camera→star) | after (09b, corrected) | 08b alone (Sun line) | the map beyond 300 pc (p99) |
|---|---:|---:|---:|---:|
| at the Sun | 0.106 | 0.0008 | 0.0008 | 0 |
| near (2.4 pc away) | 0.104 | 0.067 | 0.085 | 0 |
| 150 pc out | 0.080 | **0.136** | 0.880 | 0 |
| outside (705 pc) | 0.105 | **0.148** | 0.912 | 0.330 |
| outside, Taurus | 0.212 | **0.229** | 1.070 | 0.378 |

**Reading:**
- The correction removes the grid's error on the Sun's line, so the Sun and its surroundings improve.
- Far from the Sun the two grid lines (camera→star and Sun→star) cross different voxels, so their errors no longer cancel. They add up instead, and the result is worse than 09 at 150 pc and outside.
- The limit is the grid's resolution (3.1 pc), not the steps: parts of a quarter of a voxel give the same values.
- p99 is 0.067 near the Sun and 0.136 at 150 pc, both above the 0.02 mag threshold. **The legend keeps "an approximation of the map"**, and `CAMERA_PATH_APPROXIMATE` stays true.

**Density of the grid.** A grid built with dustmaps' interpolation (`grid.py build --density dustmaps`, `tmp/cos-v2-09b/grid/`) is not better: p99 near 0.0678, 150 pc 0.138. The probe keeps the 09 grid.

**Values below 0 before the clip** (all 6,352,073 stars with A_G; marked `CLIP` in the code, clipped to 0, never silently):

| Camera | A_G < 0 | share | size p50 / p99 / max (mag) |
|---|---:|---:|---|
| Sun, near | 47 | 0.001 % | 0.002 / 0.053 / 0.053 |
| 150 pc out | 13,688 | 0.22 % | 0.013 / 0.179 / 0.578 |
| outside | 215,251 | 3.39 % | 0.007 / 0.153 / 0.712 |
| outside, Taurus | 200,029 | 3.15 % | 0.012 / 0.183 / 0.693 |

The 47 at the Sun are already negative in 08b, not caused by the correction. They are very red stars (x0 > 11, outside the range of the Gaia law), where the law gives A_G ≈ −0.001 mag.

## 2. Computed only on a move

- **GPU (WebGPU compute).** Two passes write to buffers: the Sun line (once per set of stars) and the camera line.
- **When the passes run.** The camera pass runs only when:
  - the camera has moved more than **0.25 voxel = 0.78 pc** since the last pass (`MOVE_VOXELS`); or
  - the set of drawn stars changes (`createDustSchedule`).
- **Corrected in COS-V2-12b:** the Sun line was meant to be kept "once per set of stars". A second load of stars put it back to 0 for the stars of the first one (see the last section).
- **The stars' shader** only reads the stored values.
- **Steps:** one per voxel of the segment inside the cube, at most 48 (the same maximum as 09).
- **No coarse grid for the faint stars**, as asked.
- **Summed light on the CPU.**
  - The absorption of the octants is recomputed after the same 0.78 pc move.
  - The Sun→octant line is integrated once.
  - While the camera is exactly still, the light of each leaf (after the clip) is reused.

## 3. The density view is cut at the stars' sphere

- The volume is a sphere around the Sun. Its radius comes from the loaded tier (`index.tiles.radiusPc`, 300 pc now), so it grows with the tiers.
- The ray march is limited to the exact intersection of the sphere and the cube.
- From the outside view: 1,390 screen squares fall beyond the sphere, and 0 of them are lit.

## 4. Frame times (Edge 159, 3 repetitions, median / p95 ms)

| View | still | moving (5 pc orbit, 240 frames) | no dust | no dust, moving | density view |
|---|---|---|---|---|---|
| near | 9.30 / 10.96 (+4.5 %) | 10.30 / 17.46 (+17 %) | 8.90 / 10.50 | 8.80 / 10.10 | 14.05 / 16.00 |
| 150 pc out | 5.20 / 6.86 (+4.0 %) | 5.10 / 6.30 (+4.1 %) | 5.00 / 6.10 | 4.90 / 6.10 | 8.90 / 10.56 |
| outside | 14.00 / 16.58 (+9.8 %) | 18.10 / 48.01 (+31 %) | 12.75 / 16.51 | 13.80 / 15.46 | 17.00 / 20.62 |

**Where the time goes, outside** (median / p95 ms):

| | choice on the CPU | render() JavaScript | GPU drawing | GPU compute |
|---|---|---|---|---|
| still | 0.70 / 1.30 | 3.50 / 4.87 | 4.85 / 4.98 | 0 |
| moving | 4.00 / 31.73 | 3.40 / 4.20 | 5.05 / 5.11 | 0 / 9.24 |
| no dust | 1.70 / 2.46 | 2.50 / 3.65 | 4.75 / 4.92 | – |

**Moving.** The camera pass runs on 20 of 240 frames. On those frames:
- the CPU re-absorbs about 2,100 octants (p95 32 ms);
- the GPU compute pass takes 9 ms.

Between those frames the cost is close to a still frame. Spreading the octants over several frames would remove the spike (not done).

## 5. Captures (`tmp/cos-v2-09b/`) and the comparison with 09

Images captured:
- `outside-towards-galactic-centre-dust.png` and `near-dust.png`;
- `outside-towards-galactic-centre-density.png`;
- beside them, with `?dustpath=sun`: `outside-towards-galactic-centre-sunpath.png` and `near-sunpath.png`.

Pixel by pixel against 09:

| Capture | mean \|Δ\| (0–255) | pixels changed > 8 | brightness 09b / 09 |
|---|---:|---:|---:|
| outside, dust | 0.04 | 0.005 % | 1.0001 |
| near, dust | 0.13 | 0.056 % | 1.0017 |
| outside, density | 5.9 | 31.5 % | 0.789 |

- With the camera still, the dust image is the same as in 09; the correction is not visible at this scale.
- The density image changes on purpose: the haze beyond the 300 pc sphere is gone.

## Risks (COS-V2-09b)

- **The correction is worse than 09 far from the Sun** (p99 0.136 at 150 pc against 0.080). It was applied as specified. Options for later:
  - weight the bracket by how much the two lines share;
  - a finer grid.
- **Values below 0:** 3.4 % of the stars from outside, up to 0.71 mag, are clipped to 0. They are counted, not hidden.
- **Dust beyond 300 pc is not counted** for a camera outside (p99 0.33 to 0.38 mag on the reference). This is unchanged from 09.
- **The summed light reuses the clip decision** until a move of 0.78 pc. Between two passes, an octant can be held or released up to one threshold late.
- **A CPU spike while moving** (p95 32 ms outside) on the frames that recompute.
- **WebGPU only:** dust on the WebGL2 backend throws an error.

# COS-V2-09c: the dust method chosen by the camera's place, the WebGL2 fallback, no stutter

This lot changes the probe only (`src/lab/cosmos-probe/`). The evidence is in `tmp/cos-v2-09c/`:
- `method-sweep.json`, the reference for each camera place (`sweep-<k>/`, `sweep-<k>-fine/`);
- `results.json` (`run-probe.mjs --volume-c --reps 3`), `results-captures.json` and the captures.

## 1. Which method where (from measurements, not from a picture)

The reference is `grid.py truth --sweep k`: A0 from the camera to each star through the map, in parts of 0.1 pc, inside 300 pc. It uses the same 50,000 stars (seed 9) for 3 directions × 9 distances, plus the Sun, which makes 28 camera places. `tools/cosmos-dust-method-sweep.mjs` then gives the error of each method, p99 of |A_G − truth| in mag, with the probe's steps.

The two methods compared:
- **grid** (COS-V2-09): the camera line through the grid;
- **diff** (COS-V2-09b): 08b plus the change between the grid's camera line and its Sun line.

| Distance | dir. 1 (l 0°, b 0°) grid / diff | dir. 2 (l 120°, b +30°) grid / diff | dir. 3 (l 240°, b −30°) grid / diff | mean grid | mean diff | weight w | mean blend |
|---:|---|---|---|---:|---:|---:|---:|
| 0 (Sun) | 0.106 / 0.001 | – | – | 0.106 | 0.001 | 1.00 | 0.001 |
| 2.5 pc | 0.106 / 0.044 | 0.103 / 0.075 | 0.106 / 0.076 | 0.105 | 0.065 | 1.00 | 0.065 |
| 5 pc | 0.109 / 0.074 | 0.101 / 0.113 | 0.103 / 0.111 | 0.104 | 0.099 | 1.00 | 0.099 |
| 10 pc | 0.104 / 0.104 | 0.095 / 0.132 | 0.095 / 0.134 | 0.098 | 0.123 | 0.00 | 0.098 |
| 25 pc | 0.099 / 0.126 | 0.086 / 0.136 | 0.087 / 0.139 | 0.090 | 0.134 | 0.00 | 0.090 |
| 50 pc | 0.092 / 0.138 | 0.075 / 0.133 | 0.075 / 0.131 | 0.081 | 0.134 | 0.00 | 0.081 |
| 75 pc | 0.094 / 0.139 | 0.073 / 0.135 | 0.071 / 0.127 | 0.079 | 0.134 | 0.00 | 0.079 |
| 100 pc | 0.097 / 0.144 | 0.069 / 0.128 | 0.069 / 0.127 | 0.078 | 0.133 | 0.00 | 0.078 |
| 150 pc | 0.172 / 0.199 | 0.071 / 0.127 | 0.066 / 0.126 | 0.103 | 0.151 | 0.00 | 0.103 |
| 200 pc | 0.246 / 0.257 | 0.070 / 0.129 | 0.072 / 0.131 | 0.129 | 0.172 | 0.00 | 0.129 |

**The crossing** of the two mean curves is at **5.8 pc**. The correction is better only very near the Sun. Beyond 10 pc the grid is better in every direction, because the errors of the two grid lines add up instead of cancelling. In one direction the crossing is near 10 pc; in the other two it lies between 2.5 and 5 pc.

**The zone** lies between the two sweep distances around the crossing: `METHOD_NEAR_PC = 5` and `METHOD_FAR_PC = 10`.
- The weight of the correction is `w = 1 − smoothstep(5, 10, |camera|)`: 1 up to 5 pc, 0 from 10 pc, continuous, and flat at both ends.
- `A_G = w·A_G(08b) + [A_G(grid, camera) − w·A_G(grid, Sun)]`, and the same for E.
- At w = 1 this is exactly the correction (08b exactly at the Sun); at w = 0 it is exactly the grid of 09.
- The GPU passes and the CPU checks use the same formula.

**The summed light** combines the two methods per octant: w × (the correction on the observed light, with the clip) + (1 − w) × (the grid on the light with the dust taken away).

## 2. The four views (p99 |A_G − map|, mag)

| View | distance | w | grid | diff | **chosen (blend)** | median |
|---|---:|---:|---:|---:|---:|---:|
| near | 2.4 pc | 1 | 0.104 | 0.067 | **0.067** | 0.001 |
| 150 pc out | 150 pc | 0 | 0.080 | 0.136 | **0.080** | 0.001 |
| outside | 710 pc | 0 | 0.105 | 0.148 | **0.105** | 0.003 |
| outside, Taurus | 650 pc | 0 | 0.212 | 0.229 | **0.212** | 0.007 |

The p99 stays above 0.02 mag everywhere except at the Sun, so the legend keeps "an approximation of the map". It now adds, in words, the largest median and the largest p99 over every place measured: "typically within 0.01 mag, 1 star in 100 off by up to 0.25 mag".

**Values below 0, clipped to 0.** Over every star with A_G: near 47, 150 pc 39, outside 46, Taurus 39, i.e. 0.001 % in each view (it was 0.2–3.4 % in 09b). All of them are very red stars (x0 > 11, outside the range of the Gaia law), where the law itself gives a negative A_G: at 150 pc the smallest x0 among them is 11.04. Their size is p99 0.05–0.25 mag.

## 3. The WebGL2 fallback

`dustPlan`: with `?backend=webgl2` the dust is no longer an error.
- The stars are drawn with the Sun-star line of 08b: no grid, no compute passes, and no density view (when one is asked for, there is a note instead).
- The legend says "dust as seen from the Sun (WebGL2)".
- In the run, near, outside and "density asked" were all drawn, with no console error.
- The captures match the Sun line drawn on WebGPU (`?dustpath=sun`): above the legend box, 0.000 % of pixels changed by more than 8, and brightness 1.0000.

## 4. No stutter

**The summed light** (`createLineCache`):
- After a move, at most **64** camera→octant lines are integrated again per frame (`ABSORB_PER_FRAME`).
- The leaves take turns; the others keep the line of the camera's earlier place.
- A line never computed is done at once.
- Outside, while moving, up to 4,082 octants are stale at a time, and they converge once the camera stops.

**The camera pass on the GPU** runs in parts of at most **393,216 stars** per frame (`GPU_STARS_PER_FRAME`), continuing from where it stopped.
- A star not reached yet keeps its last values; a star that never had any shows 08b, which the Sun pass writes. **Corrected in COS-V2-12b:** this was not true after a second load of stars near the Sun (see the last section).
- The measurements, checks and captures complete the pass first (`flushDust(true)`).

**Frame times** (Edge 159, 3 repetitions, median / p95 ms):

| View | still | moving | no dust | no dust, moving |
|---|---|---|---|---|
| near | 9.70 / 11.60 (+7.8 %) | 11.00 / 19.67 | 9.00 / 11.00 | 8.90 / 10.71 |
| 150 pc out | 5.10 / 7.00 (+2.0 %) | 5.10 / 7.10 | 5.00 / 7.33 | 5.00 / 6.30 |
| outside | 14.30 / 16.96 (+14.9 %) | 18.05 / **23.24** | 12.45 / 15.81 | 13.80 / 15.31 |

**Outside while moving**, compared with 09b (median / p95):

| | 09b | 09c |
|---|---|---|
| frame | 18.10 / 48.01 | 18.05 / 23.24 |
| choice on the CPU | 4.00 / 31.73 | 3.90 / 5.96 |
| GPU compute | 0 / 9.24 | 1.47 / 1.90 |

The spikes are gone. **The target, p95 below 20 ms, is not met (23.2 ms).** What remains is a steady cost on every moving frame, against no dust:
- choice on the CPU +2.2 ms;
- render() JavaScript +0.9 ms;
- GPU compute +1.5 ms.

With the camera still, outside is +14.9 % (09b measured +9.8 %). The difference is in the JavaScript of render() (3.7 against 2.5 ms); the run-to-run spread is about ±2 ms.

## 5. Captures (`tmp/cos-v2-09c/`)

The captures are `outside-towards-galactic-centre-dust`, `-density`, `-sunpath` and `-webgl2`, plus `near-dust`, `near-sunpath` and `near-webgl2`. Pixel by pixel against 09b, above the legend box (the box is wider because its text is longer):

| Capture | pixels changed > 8 | brightness |
|---|---:|---:|
| near | 0.000 % | 1.0000 |
| outside, dust | 0.006 % | 0.9999 |
| outside, density | 0.005 % | 0.9999 |

Near is the same method; outside shows the change from the correction to the grid.

## Risks (COS-V2-09c)

- **The p95 target while moving is not met** (23.2 ms outside). Moving the absorption of the summed light to the GPU would remove most of the CPU part (not done).
- **The summed light lags while moving.** At 64 lines per frame, a full turn outside takes about 64 frames, so while the camera keeps moving the blobs show the absorption of a place up to a few pc behind. They converge once the camera stops.
- **The zone, 5 to 10 pc, rests on 3 directions.** The direction towards the Galactic centre crosses near 10 pc, the other two between 2.5 and 5 pc.
- **One run stuck at the WebGL2 outside view.** An earlier smoke run waited there and was stopped. The three full runs before and after it drew that view without error; the cause was not found.

# COS-V2-12b: the dust counted twice after a move, fixed in the probe too

COS-V2-12 found the defect and fixed it only for the light of the app. Now it is fixed for every light (`src/cosmos-v2/engine/lod.js`,
`flushDust`). Evidence: `tmp/cos-v2-12b/revisit-before.json`, `revisit-after.json`, `probe-after/`.

## The defect

- three.js uploads a new buffer whole, but keeps the upload ranges asked for it. When more stars arrive, those old ranges are uploaded again.
- They hold the place and the 08b dust of the stars, and **0 for the grid's Sun line**, which only the GPU had computed.
- Within 10 pc of the Sun the dust drawn is A_G(08b) + w (A_G(grid, camera) − A_G(grid, Sun)). With the Sun line at 0 the dust is counted twice.
- It needs **both** a second load of stars (a move) **and** a camera within 10 pc of the Sun, where w > 0.

## Measured in the probe (`?measure=1&revisit=n`)

The camera makes n moves, each with its loads. Then the dust kept on the GPU is compared, bit for bit, with the dust computed again from
nothing (`checkDustFresh`), and one star in 997 with the CPU's own integral.

| Moves | Camera | Stars drawn | Wrong before | Worst before | Wrong now | Worst now, against the CPU |
|---:|---|---:|---:|---:|---:|---:|
| 2 | 1.8 pc from the Sun | 1,694,208 | 251,488 | 0.197 mag | 0 | 0.001 mag |
| 4 | 710 pc (w = 0) | 2,115,593 | 0 | 0 | 0 | 0.005 mag |
| 6 | 2.4 pc, back near the Sun | 1,723,797 | **1,723,797** | **2.52 mag** | 0 | 0.002 mag |

Before, 1,723,797 stars loaded first had a Sun line of 0 in all three rows; now none has.

## What was affected

**No number and no picture of COS-V2-09, 09b or 09c changes.**

- COS-V2-09 had no compute passes: the dust was computed in the shader of the star.
- The runs of 09b and 09c open each view in a new page, with one load; their moving camera (a 5 pc orbit) loads nothing. The defect could not appear.
- Checked by running all of 09c again after the fix (3 repetitions): the 117 fingerprints and transmissions and the 465 numbers of light,
  conservation and `sunExact` are all identical. So the fingerprints are not updated: there is nothing to update.
- The 7 captures are the same pixel by pixel outside the text boxes, which show the times of the run.

**What was wrong:**

- Two sentences of this document, corrected in place (09b section 2, 09c section 4): the dust of a star does not simply keep its last value after a move.
- Anyone who moved the camera in the probe near the Sun saw dust that was too strong. No recorded check covered that; `revisit` does now.

The captures of the app were not affected either: those of COS-V2-10 are 322 pc from the Sun and those of COS-V2-11 158 pc, where w = 0.

# COS-V2-14: the camera pass with all the stars in one command (the app only)

The camera pass of the app now computes 262,144 stars per frame over the drawn parts and continues where it was. The formula, the steps and the
0.78 pc threshold are unchanged. The light of the image changes by 0.001 % at most (`tmp/cos-v2-14/run/samelight-*.json`; `docs/cosmos-v2-motion.md`).
