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
