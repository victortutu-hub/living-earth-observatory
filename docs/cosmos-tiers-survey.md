# Living Cosmos v2: survey of the depth tiers in Gaia DR4

Measured on 2026-12-24 (UTC, archive answers from 2026-12-24T14:51 to 2026-12-24T16:41) by `node tools/cosmos-tiers-survey.mjs` (COS-V2-01). Data and report only: the application is not changed.

**Archive:** ESA Gaia Archive, TAP https://gea.esac.esa.int/tap-server/tap (async jobs, anonymous), the same archive as build-cosmos.
- Table `gaiadr4.gaia_source` of Gaia **Data Release 4** (2,000,033,276 rows, by the archive's own tap_schema).
- The service declares ADQL 2.0 and 2.1. It gives no other version number.

**Method.**
- Every number is an aggregate the archive computes (`COUNT` over groups); no star is downloaded.
- The medians and percentiles are read from those histograms, interpolated inside a bin.
- The relative error is binned at 50 steps per factor 4 of parallax_over_error (resolution about 2.8 %). Both thresholds, 5 and 20, fall on a bin edge.
- M_G is binned in steps of 0.1 mag.

**Shells and exclusions.**
- A shell is cut by parallax: distance = 1000 / parallax, with no prior, as in build-cosmos.
- Each query groups by the 50 pc bin FLOOR(20 / parallax). Every tier edge is a multiple of 50 pc.
- The exclusions are those of today that the archive can apply:
  - `unreliable_astrometry` not true;
  - plus the sources whose parallax is missing from gaia_source, taken from `nss_acceleration_astro` (JerkColour) and `nss_two_body_orbit` (OrbitalPoorlyConstrained, AstroSpectroSB2), as ESA tells and as build-cosmos does.
- The rule of today for `gaia_source_environment` and `crowded_field_source` cannot be applied beyond 100 pc. Such a source is taken only if GCNS confirms it, and GCNS stops at 100 pc. Their number is therefore given apart, as "env./crowded".

## The tiers

| Shell (pc) | Parallax (mas) | Sources in shell (all) | Not flagged unreliable | **poe ≥ 20 (today)** | poe ≥ 5 (wider) | of which env./crowded (≥ 20 / ≥ 5) |
|---|---|---:|---:|---:|---:|---:|
| 0–100 | 10.000–∞ | 8,670,689 | 1,490,929 | **315,323** | 330,163 | 16,860 / 23,369 |
| 100–200 | 5.000–10.000 | 16,741,574 | 3,421,711 | **1,723,469** | 1,969,412 | 64,704 / 97,446 |
| 200–300 | 3.333–5.000 | 23,316,495 | 5,592,371 | **3,237,607** | 4,383,813 | 128,248 / 216,201 |
| 300–500 | 2.000–3.333 | 59,160,543 | 22,259,557 | **8,412,222** | 15,315,230 | 360,018 / 767,802 |
| 500–750 | 1.333–2.000 | 84,445,238 | 47,492,605 | **10,732,569** | 24,055,981 | 445,214 / 1,246,287 |
| 750–1000 | 1.000–1.333 | 85,636,299 | 59,470,561 | **10,543,077** | 23,722,217 | 392,003 / 1,267,157 |

- "poe" is parallax_over_error.
- Columns "poe ≥ 20" and "poe ≥ 5" count gaia_source stars not flagged unreliable, plus the NSS recoveries.
- "Sources in shell (all)" means any parallax in the range, whatever its error or flag.

### What each threshold loses

| Shell (pc) | Lost by poe ≥ 5 | Lost by poe ≥ 20 | ≥ 20 against ≥ 5 | Flagged unreliable and dropped (≥ 20 / ≥ 5) |
|---|---:|---:|---:|---:|
| 0–100 | 1,168,609 (78.4 %) | 1,183,447 (79.4 %) | 14,838 (4.6 %) | 999,348 / 3,313,079 |
| 100–200 | 1,504,657 (44.0 %) | 1,750,592 (51.2 %) | 245,935 (12.8 %) | 830,850 / 2,739,929 |
| 200–300 | 1,319,607 (23.6 %) | 2,465,787 (44.1 %) | 1,146,180 (26.8 %) | 481,792 / 1,995,164 |
| 300–500 | 7,302,552 (32.8 %) | 14,205,430 (63.8 %) | 6,902,878 (46.2 %) | 489,542 / 2,247,920 |
| 500–750 | 24,031,305 (50.6 %) | 37,354,052 (78.7 %) | 13,322,747 (56.8 %) | 267,059 / 1,324,192 |
| 750–1000 | 36,379,207 (61.2 %) | 49,556,289 (83.3 %) | 13,177,082 (57.1 %) | 122,323 / 678,145 |

The losses are counted against the sources of the shell not flagged unreliable, whatever their parallax error. Many of the sources lost are faint, and their parallax is compatible with a larger or smaller distance. The loss of stars truly in the shell is not the same as these numbers.

### Data quality

| Shell (pc) | Distance error, median (≥ 20 / ≥ 5) | Distance error, 90th pct (≥ 20 / ≥ 5) | With radial velocity (≥ 20 / ≥ 5) | Faintest seen: M_G, 99th pct (≥ 20 / ≥ 5) | Limit from G = 20.7 at the outer edge |
|---|---:|---:|---:|---:|---:|
| 0–100 | 0.19 % / 0.20 % | 1.23 % / 1.96 % | 60.8 % / 58.0 % | 16.3 / 17.6 | 15.7 |
| 100–200 | 0.63 % / 0.79 % | 2.61 % / 6.66 % | 44.6 % / 39.0 % | 14.2 / 15.1 | 14.2 |
| 200–300 | 1.27 % / 2.05 % | 3.65 % / 12.58 % | 40.4 % / 29.8 % | 12.7 / 14.0 | 13.3 |
| 300–500 | 1.69 % / 4.40 % | 4.18 % / 15.60 % | 47.6 % / 25.9 % | 11.4 / 12.9 | 12.2 |
| 500–750 | 1.73 % / 6.34 % | 4.21 % / 16.86 % | 61.5 % / 27.0 % | 9.7 / 11.5 | 11.3 |
| 750–1000 | 2.09 % / 6.39 % | 4.25 % / 17.07 % | 67.9 % / 29.9 % | 8.2 / 10.3 | 10.7 |

- The distance error is parallax_error / parallax, the relative error of 1000 / parallax to first order.
- The radial-velocity share counts gaia_source stars (not the NSS recoveries).
- M_G = G + 5 log10(parallax / 100 mas), without extinction. Stars without G are not counted (0 at ≥ 20, all shells).
- "Limit" is the M_G of a star with G = 20.7 at the outer edge of the shell.

### File size, in the binary format of today

Measured on assets/cosmos (read only):
- **20 bytes per star** in the stars file (stars-100pc.bin; columns dist50, dirU, dirV, relErr, gMag, bpRp, teff, flags, nameIndex).
- 14 more for the motion (cosmos-motion.bin) and 8 for the identifiers (cosmos-ids.bin): 42 bytes per star in all.
- gzip -9 on stars-100pc.bin keeps 55.0 % of it. For the farther shells that is only an estimate, if the file is served compressed.

| Shell (pc) | Stars file, poe ≥ 20 | gzip est. | Stars + motion + ids, poe ≥ 20 | Stars file, poe ≥ 5 | Stars + motion + ids, poe ≥ 5 |
|---|---:|---:|---:|---:|---:|
| 0–100 | 6.3 MB | 3.5 MB | 13.2 MB | 6.6 MB | 13.9 MB |
| 100–200 | 34.5 MB | 19.0 MB | 72.4 MB | 39.4 MB | 82.7 MB |
| 200–300 | 64.8 MB | 35.6 MB | 136.0 MB | 87.7 MB | 184.1 MB |
| 300–500 | 168.2 MB | 92.5 MB | 353.3 MB | 306.3 MB | 643.2 MB |
| 500–750 | 214.7 MB | 118.1 MB | 450.8 MB | 481.1 MB | 1010.4 MB |
| 750–1000 | 210.9 MB | 116.0 MB | 442.8 MB | 474.4 MB | 996.3 MB |

Cumulative tiers (everything within the radius):

| Tier | Stars, poe ≥ 20 | Stars file | Stars + motion + ids | Stars, poe ≥ 5 | Stars file | Stars + motion + ids |
|---|---:|---:|---:|---:|---:|---:|
| 100 pc | 315,323 | 6.3 MB | 13.2 MB | 330,163 | 6.6 MB | 13.9 MB |
| 200 pc | 2,038,792 | 40.8 MB | 85.6 MB | 2,299,575 | 46.0 MB | 96.6 MB |
| 300 pc | 5,276,399 | 105.5 MB | 221.6 MB | 6,683,388 | 133.7 MB | 280.7 MB |
| 500 pc | 13,688,621 | 273.8 MB | 574.9 MB | 21,998,618 | 440.0 MB | 923.9 MB |
| 750 pc | 24,421,190 | 488.4 MB | 1025.7 MB | 46,054,599 | 921.1 MB | 1934.3 MB |
| 1000 pc | 34,964,267 | 699.3 MB | 1468.5 MB | 69,776,816 | 1395.5 MB | 2930.6 MB |

## Comparison with the application (0–100 pc, poe ≥ 20)

The archive gives **315,323** stars:
- 307,482 gaia_source sources not flagged unreliable;
- 7,841 recovered from the NSS tables (the application has 7,841).

The application has **304,176** stars, 304,088 of them from Gaia DR4. The steps from one number to the other come from cosmos-meta.json:

| Step | Stars |
|---|---:|
| Archive (this survey) | 315,323 |
| − environment solutions not confirmed by GCNS | −11,267 |
| − within 10 pc, confirmed neither by the DPAC sample nor by GCNS | −1 |
| + flagged unreliable but in gaiadr4.nearest_stars_dynamics | +33 |
| − duplicates closer than 120 mas | −0 |
| = Gaia DR4 stars expected | 304,088 |
| Gaia DR4 stars in the application | 304,088 |
| + Hipparcos, GCNS missing list, Kervella et al. (bright stars Gaia lacks) | +88 |
| = application | 304,176 |

The two counts agree exactly.

## How the archive was asked

- 205 jobs in all, at most 3 at a time, 10493 s of archive time in total.
- Every query was cut into 35 source_id ranges of 0.2e18, as in build-cosmos. The NSS joins were cut too: asked whole, the archive stopped them.
- A range the archive stopped was halved: 46 times (the ranges are listed in the json).
- No answer reached the 50,000-row cut of the archive (an answer that long would be refused).

## Exact queries

Every query is run for each source_id range [`<a>`, `<b>`), and the answers are added up.

**totals**

```sql
SELECT t.d, t.u, COUNT(*) AS n FROM (SELECT FLOOR(20/parallax) AS d, unreliable_astrometry AS u FROM gaiadr4.gaia_source WHERE source_id >= <a> AND source_id < <b> AND parallax >= 1) AS t GROUP BY t.d, t.u
```

**quality**

```sql
SELECT t.d, t.u, t.o, t.b, COUNT(*) AS n, COUNT(t.rv) AS nrv FROM (SELECT FLOOR(20/parallax) AS d, unreliable_astrometry AS u, astrometry_origin AS o, FLOOR(50*LOG10((parallax_over_error)/5)/LOG10(4)) AS b, radial_velocity AS rv FROM gaiadr4.gaia_source WHERE source_id >= <a> AND source_id < <b> AND parallax >= 1 AND parallax_over_error >= 5) AS t GROUP BY t.d, t.u, t.o, t.b
```

**absMag**

```sql
SELECT t.d, t.m, t.c, COUNT(*) AS n FROM (SELECT FLOOR(20/parallax) AS d, FLOOR((phot_g_mean_mag + 5*LOG10(parallax) - 10)/0.1) AS m, FLOOR(LOG10(parallax_over_error/5)/LOG10(4)) AS c FROM gaiadr4.gaia_source WHERE source_id >= <a> AND source_id < <b> AND parallax >= 1 AND parallax_over_error >= 5 AND (unreliable_astrometry = 'false' OR unreliable_astrometry IS NULL)) AS t GROUP BY t.d, t.m, t.c
```

**nssAcceleration**

```sql
SELECT t.d, t.c, COUNT(*) AS n FROM (SELECT FLOOR(20/a.parallax) AS d, FLOOR(50*LOG10((a.parallax/a.parallax_error)/5)/LOG10(4)) AS c FROM gaiadr4.nss_acceleration_astro AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.source_id >= <a> AND a.source_id < <b> AND a.parallax >= 1 AND a.parallax/a.parallax_error >= 5 AND a.solution_type IN ('JerkColour') AND g.astrometry_origin = 'nss_acceleration_astro' AND g.parallax IS NULL) AS t GROUP BY t.d, t.c
```

**nssOrbit**

```sql
SELECT t.d, t.c, COUNT(*) AS n FROM (SELECT FLOOR(20/a.parallax) AS d, FLOOR(50*LOG10((a.parallax/a.parallax_error)/5)/LOG10(4)) AS c FROM gaiadr4.nss_two_body_orbit AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.source_id >= <a> AND a.source_id < <b> AND a.parallax >= 1 AND a.parallax/a.parallax_error >= 5 AND a.solution_type IN ('OrbitalPoorlyConstrained', 'AstroSpectroSB2') AND g.astrometry_origin = 'nss_two_body_orbit' AND g.parallax IS NULL) AS t GROUP BY t.d, t.c
```

The same numbers are in tmp/cosmos-tiers-survey.json. That file is not versioned; this report is.
