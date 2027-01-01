# Living Cosmos v2: the Milky Way background from the Gaia DR4 flux, without light counted twice (COS-V2-11)

> **Changed in COS-V2-12b.** The app now uses format `/2`, in `tmp/cos-v2-12b/background/`: the flux only. The columns of compressed light
> (l, l^1.5, l^2 turned into light on the screen) served only `?light=legacy`, which is gone. `faint.bin` went from 28.31 to 15.73 MB and
> `bright.bin` from 16.14 to 14.24 MB: **14.48 MB less**. The flux errors of the 8 combinations are the same. Below, the text of COS-V2-11
> as measured then: its "light" (the queries, the "Light error" column, the light scale of the drawing) no longer exists in the app.
>
> **Checked in COS-V2-12b.** The defect of the dust counted twice (`docs/cosmos-dust-validation.md`, last section) did not touch the captures
> compared with v1: they were taken 158 pc from the Sun, and it acts only within 10 pc. "Near the Sun" below means that place.

Computed on 2026-12-27. Local only: Living Cosmos v2 is not linked and not deployed, and the background files stay in
`tmp/cos-v2-11/background/` (not versioned). Tools: `tools/cosmos-flux-map.mjs` (the archive harvest),
`tools/cosmos-v2/build-background.mjs` (the map, the bright list, the per-tier sums), `tools/cosmos-v2/run-background.mjs` (the browser
evidence). Engine: `src/cosmos-v2/engine/background.js` (pure), `src/cosmos-v2/engine/lod.js` (the drawing). Tests:
`tests/cos-v2-11-background.test.js`.

Why not the ESA image: `assets/sky/milkyway-2020-*` is processed for display (stretched, coloured, with the bright stars in it). It is not
a flux, so the stars drawn one by one cannot be taken out of it.

## The archive and the queries

- Archive: ESA Gaia Archive TAP, `https://gea.esac.esa.int/tap-server/tap`, asynchronous jobs, anonymous. Release: **Gaia DR4**
  (`gaiadr4.gaia_source`), the same release as the tiles. The aggregate on DR4 is possible; the limits met: an anonymous job is aborted
  after about 60 s, `ROW_LIMIT` 50,000 per answer, no `GROUP BY` on an expression (hence the subquery with an alias). The sky is cut into
  35 `source_id` slices of 2·10^17 (0 … 7·10^18); a slice the archive aborts is halved. Every raw answer is kept in `tmp/cos-v2-11/raw/`.
- HEALPix level 8 (nside 256, NESTED, the cell of a source is `source_id >> 43`): 786,432 cells of 13.74′ (0.05246 deg²). Level 8 is the
  level of the 3D dust map (COS-V2-08); its answers stay under the row limit of a job (one slice holds at most a few tens of thousands
  of cells), and a finer level would make each job longer and the file four times larger. Level 7 (27.5′) is the sum of 4 children
  and gives the same total (relative difference 9·10^-15).

The faint part (G ≥ 7.06, and the sources with no G), summed by the archive, per slice `[a, b)`:

```sql
SELECT t.h, COUNT(*) AS n, COUNT(t.g) AS ng, SUM(t.fg) AS fg, SUM(t.fbp) AS fbp, SUM(t.frp) AS frp, SUM(t.l1) AS l1, SUM(t.l15) AS l15, SUM(t.l2) AS l2 FROM (SELECT GAIA_HEALPIX_INDEX(8, source_id) AS h, phot_g_mean_mag AS g, phot_g_mean_flux AS fg, phot_bp_mean_flux AS fbp, phot_rp_mean_flux AS frp, POWER(10, -0.26*(phot_g_mean_mag-5.2)) AS l1, POWER(10, -0.39*(phot_g_mean_mag-5.2)) AS l15, POWER(10, -0.52*(phot_g_mean_mag-5.2)) AS l2 FROM gaiadr4.gaia_source WHERE source_id >= <a> AND source_id < <b> AND (phot_g_mean_mag >= 7.06 OR phot_g_mean_mag IS NULL)) AS t GROUP BY t.h
```

`l1`, `l15`, `l2` are the powers 1, 1.5 and 2 of the app's light l = 10^(-0.26(G−5.2)): the light on screen of a faint star is
UNIT·(0.36 l + 1.2 l^1.5 + l²), exact for G ≥ 7.057, so the background is in the same light scale as the stars.

The stars brighter than G = 10 become points (see below). The rows with 7.06 ≤ G < 10, per slice:

```sql
SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_mag, phot_bp_mean_flux, phot_rp_mean_mag, phot_rp_mean_flux FROM gaiadr4.gaia_source WHERE source_id >= <a> AND source_id < <b> AND phot_g_mean_mag >= 7.06 AND phot_g_mean_mag < 10
```

The bright rows:

```sql
SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_mag, phot_bp_mean_flux, phot_rp_mean_mag, phot_rp_mean_flux FROM gaiadr4.gaia_source WHERE phot_g_mean_mag < 7.06
```

Around each of the 87 stars of the app that are not from Gaia (120″, G up to the star's G + 2):

```sql
SELECT source_id, ra, dec, parallax, phot_g_mean_mag, phot_g_mean_flux, phot_bp_mean_flux, phot_rp_mean_flux, DISTANCE(POINT('ICRS', ra, dec), POINT('ICRS', <ra>, <dec>))*3600 AS sep FROM gaiadr4.gaia_source WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', <ra>, <dec>, 0.03333333333333333)) AND phot_g_mean_mag < <gMax>
```

The Hipparcos stars brighter than Hp = 6:

```sql
SELECT hip, ra, dec, plx, pm_ra, pm_de, hp_mag, b_v, v_i FROM public.hipparcos_newreduction WHERE hp_mag < 6
```

The checks: one cell summed directly (here cell 691636), and the whole table counted:

```sql
SELECT COUNT(*) AS n, SUM(phot_g_mean_flux) AS fg, SUM(phot_bp_mean_flux) AS fbp, SUM(phot_rp_mean_flux) AS frp, SUM(POWER(10, -0.26*(phot_g_mean_mag-5.2))) AS l1 FROM gaiadr4.gaia_source WHERE source_id >= 6083694593507852288 AND source_id < 6083703389600874496 AND (phot_g_mean_mag >= 7.06 OR phot_g_mean_mag IS NULL)
SELECT COUNT(*) AS n FROM gaiadr4.gaia_source
```

| Part | Jobs | Time (s) | Result |
|---|---:|---:|---|
| faint aggregate | 35 | 372.7 (slowest job 75.0) | 1,999,558,537 sources in cells, all with G; no empty cell |
| rows 7.06 ≤ G < 10 | 35 slices, halved when aborted | — | 452,446 rows |
| bright rows G < 7.06 | 1 | 53.1 | 22,293 rows |
| cones around the 87 | 87 | 618.3 | 64 DR4 sources removed for 55 stars |
| Hipparcos Hp < 6 | 1 | 3.4 | 4,559 stars |
| COUNT(*) | 1 | 19.4 | 2,000,033,276 |

Sources summed: 2,000,010,983 (G ≥ 7.06) + 22,293 (G < 7.06) = **2,000,033,276 = COUNT(*) of `gaiadr4.gaia_source`**: every DR4 source
is counted once. Result files: `faint.bin` 28,311,552 bytes (9 Float32 columns × 786,432 cells), `bright.bin` 16,142,690 bytes
(474,785 points), `background.json` 1,683 bytes. Zero points measured on DR4 (median of mag + 2.5 log10 flux): G 25.6237, BP 25.3313,
RP 24.7747.

## Verification of the total

- No published value of the whole-sky integrated G flux of the Gaia stars was found. The nearest: GAMBONS (Masana et al. 2021,
  MNRAS 501, 5443, arXiv:2101.01500, on Gaia DR2) states that the Hipparcos stars give about 20 % of the integrated star light; here the
  G < 7.06 stars with the non-Gaia and the Hipparcos stars give 26.9 % (a different band and release, an order-of-magnitude agreement,
  not a test).
- The test used instead: five cells summed directly by the archive against the map, the densest (691636, 388,820 sources), the first (0),
  the last (786431), one across two slices (45474) and one in the middle (405561). The number of sources is identical in all five; the
  flux and the light differ by at most 3.3·10^-16 (the rounding of the sums).
- The sky total: G flux 9.9155·10^12 e-/s, an integrated G = −6.87. The points (G < 10) hold 49.4 % of it.

## The bright stars and the 87 stars not from Gaia

- Every star brighter than G = 10 is a point, not a part of a cell: 474,675 DR4 stars, the 87 stars of the app not from Gaia, and 23
  Hipparcos stars DR4 lacks. A point is drawn with the same material as the stars, 1000 pc from the camera along its direction
  (light from infinity). The rows with 7.06 ≤ G < 10 are subtracted from the cell they were summed in (by `source_id`); no cell became
  negative (0 in flux, 0 in light).
- The 87 stars not from Gaia (too bright for Gaia, or missing): every DR4 source within 15″ and |ΔG| < 2 of such a star is removed, from
  the bright list or from its cell (64 sources for 55 stars: some are binaries Gaia splits into 2 components; 2 corrections in faint
  cells), then the star is added once with the G of the app. So it is neither missing nor counted twice.
- Hipparcos: the 4,559 stars with Hp < 6, moved to 2016 by their proper motion, matched against the DR4 bright list (120″,
  |G − Hp| < 2): 4,507 matched, 29 of the 87 left aside (they are in the app already), 23 lacking. These 23 (Betelgeuse, Antares, Rigel,
  Deneb and others) are added with a G and BP−RP **reconstructed** from Hp and V−I (a quadratic fit on 4,175 pairs; rms 0.15 mag in G,
  0.11 in BP and RP); their provenance is `reconstructed`, not `observed`.

## The subtraction

For each cell: background = Gaia total − the flux of the stars of the tiers that are on. The flux subtracted is the measured G flux of
each star (it is the light seen from Earth, so the dust between the Sun and the star is already in it). The per-tier sums per cell are
computed once (6,352,076 stars of the level set: 6,190,263 faint, 161,726 bright points, 84 not from Gaia, 3 without G); switching a
tier on or off recomputes the texture (56–117 ms in the page). A bright point of a tier that is on gets weight 0.

| Tiers on | Drawn share | Flux error | Light error | Negative cells | Deficit / total |
|---|---:|---:|---:|---:|---:|
| none | 0 % | 0 | 0 | 0 | 0 |
| 100 | 13.8 % | −0.130 % | +0.003 % | 0 | 0 |
| 200 | 10.9 % | +0.002 % | +0.001 % | 0 | 0 |
| 100+200 | 24.7 % | −0.128 % | +0.004 % | 1 | 5.7·10^-11 |
| 300 | 8.0 % | −0.007 % | −0.001 % | 2 | 3.8·10^-8 |
| 100+300 | 21.7 % | −0.137 % | +0.002 % | 2 | 4.4·10^-8 |
| 200+300 | 18.9 % | −0.005 % | −0.000 % | 3 | 5.9·10^-8 |
| 100+200+300 | 32.7 % | −0.135 % | +0.003 % | 4 | 6.4·10^-8 |

All combinations are inside ±0.5 %. The −0.13 % comes from the bright stars of the 100 pc tier, whose G is stored in the tiles with a
step of 0.1 mag. Negative cells (the drawn stars of a cell bring more than the cell holds) are set to 0 and counted; there are at most 4
of 786,432, and the light missing is 6·10^-8 of the sky.

**COS-V2-18.** The level set changed (6,211,715 stars: 6,047,355 faint, 164,273 bright points, 84 not from Gaia, 3 without G) and the sums were made again. The light of the stars taken out is back in their cells. For each of the 8 sets of depths the whole light seen from the Sun is that of before within 0.003 %.

**COS-V2-19.** The 54 marked stars that had stayed are out too (6,211,663 stars) and the sums were made again. An error since COS-V2-11 was found and corrected: three stars of the page without a G magnitude (Mira, mu Ori B, gam02 Leo) stood in the background as points of G 0, three false bright stars. They held 0.54 % of the total. It is now 9.8622·10^12 e-/s, an integrated G = −6.86, 49.2 % of it in the points; the numbers above are those of before.

## Drawing

- The faint cells: a galactic equirectangular texture 2048×1024 (RGBA half float, linear filtering), on a sphere around the camera,
  added (no depth), in the same light scale as the stars: light per pixel = L_cell · (2 tan(fov/2)/H)² · cos³θ / Ω_cell.
- Colour: the star colour of the app (BP−RP, Mamajek) of the cell's total BP and RP flux. It is the colour of all the cell's stars, not
  of what is left after the subtraction (an approximation).
- Near the Sun the background is the sky seen from Earth; seen from far away it is the light from infinity (an approximation, said in
  the legend). Nothing else is added: no nebula, no diffuse light that is not in the data.

## Browser evidence (Edge 159, this desktop, GTX 1650; `node tools/cosmos-v2/run-background.mjs`)

- In the page, for the 8 combinations of tiers: (drawn + background) = total within 0.00001 % (the page subtracts the same quantised
  sums it draws); recompute 66–99 ms.
- Resize without loading again (the same page, `performance` shows one navigation): 1280×800, a phone 390×844 (the 300 pc tier is
  switched off, as on a narrow screen), the phone turned 844×390, 1920×1080; the canvas follows each size. The device pixel ratio stays
  the one of the load (known limit).
- Legend for the public (no address parameters, no technical words); the technical lines only with `?debug=1`.
- Frame times, ms, median / p95 of the wall time (GPU still in brackets), with the background and with it switched off (the bright points
  are still processed when it is off):

| Backend | Tiers | With background: still | moving | Without: still | moving |
|---|---|---:|---:|---:|---:|
| WebGPU | 100 | 8.00 / 9.76 (2.82) | 8.10 / 9.80 | 7.90 / 10.72 (2.69) | 7.70 / 9.00 |
| WebGPU | 100+200 | 13.80 / 15.66 (6.46) | 14.00 / 15.80 | 13.05 / 14.96 (5.83) | 13.40 / 15.20 |
| WebGPU | 100+200+300 | 16.35 / 18.06 (7.93) | 18.85 / 20.40 | 15.65 / 17.46 (7.41) | 18.00 / 19.70 |
| WebGL2 | 100 | 5.80 / 11.80 (3.31) | 5.60 / 5.96 | 5.70 / 10.90 (3.28) | 5.60 / 6.31 |
| WebGL2 | 100+200 | 9.20 / 11.15 (6.37) | 9.00 / 9.76 | 9.25 / 11.36 (6.33) | 9.00 / 9.65 |
| WebGL2 | 100+200+300 | 11.60 / 12.71 (7.60) | 11.50 / 12.40 | 11.50 / 13.06 (7.63) | 11.40 / 12.25 |

- v1 (`living-cosmos-v1.html`, only captured) against v2, from the camera of v1 near the Sun (100 pc) and turned towards the galactic
  centre: the band has the same place and orientation, the dark dust lanes are in the same places (in v2 they come from the data); the
  v2 Milky Way is much brighter and warmer than the dimmed ESA image of v1, close to saturation at the bulge; v2 has none of the v1
  controls (views, search, count).

## Known limits

- The colour of a cell is the colour of all its stars, not of the residual after the subtraction.
- From far from the Sun the background is light from infinity; the drawn stars use the dust seen from the camera, the background keeps
  the dust seen from Earth.
- The 23 Hipparcos stars lacking in DR4 have a reconstructed G (rms 0.15 mag).
- The device pixel ratio is fixed at load; a texture filtered linearly is an interpolation for display between cells of 13.7′.

## The smoothing for the display (COS-V2-13)

The app now uses format `/3`, in `tmp/cos-v2-13/background/`: beside the flux of a cell and of each tier in it, the sum of the squares of the
fluxes. Where few stars make the light of a cell, the map shows the chance of where they are: on the screen, a mosaic. How many stars a light
comes from is measured: `N = (sum f)^2 / sum f^2`, over the stars left after the ones drawn one by one are taken away. The noise of that light is
`1 / sqrt(N)`; a gaussian of variance `s2` (in areas of a cell) brings it to `1 / sqrt(4 pi s2 N)`. The radius is the one that brings it to
5 %; from 400 stars on, a cell is left as it is. Each cell gives its light to its neighbours by its own radius, so the total is kept
(`src/cosmos-v2/engine/smooth.js`). The widest radius on the real map is 1.29 degrees. It is a smoothing for the display, said in the legend; the files are not changed.
`?smooth=0` shows the map without it.

Contrast of the light on the real map, the three tiers on (root mean square of a cell against the 1 degree around it):

| Field | before | after |
| --- | --- | --- |
| centre, \|l\| < 10, \|b\| < 4 (dust clouds) | 22.2 % | 22.3 % |
| above the centre, b from 4 to 12 | 18.4 % | 21.0 % |
| poor field, l from 190 to 210, b from -70 to -50 | 55.2 % | 1.6 % |

The light of the whole sky changes by less than 1e-9 of itself in the map. Away from the plane the narrow dark lanes are a little softer than
before: there too the light of a cell comes from few stars, and a sharper edge would be noise. The captures: `tmp/cos-v2-13/background-*.png`.
