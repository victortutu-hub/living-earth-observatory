# Living Cosmos v2: hosting estimate for the depth tiers (100–1000 pc)

Computed on 2026-12-25 by `node tools/cosmos-hosting-estimate.mjs` (COS-V2-05). Estimate only: nothing is downloaded from the Gaia archive and the application is not changed.

**Inputs.**
- The star counts of COS-V2-01 (`tmp/cosmos-tiers-survey.json`, summarised in `docs/cosmos-tiers-survey.md`).
- The real probe tiles of 0–300 pc at poe ≥ 5 (`tmp/cos-v2-03`, as rebuilt by COS-DUP-01).
- The parameters of `tools/cosmos-tiles-build.mjs`: at most 65,536 stars per cube, octree depth at most 10, the stars nearer than 25 pc in a block of their own, 9 bytes per star (padded to 4 per cube).
- The summed light of the probe (`probe-lod-math.js`): 416 sums per level of a cube. Stored as Float32, with the brightest star and the level size, that is 1672 bytes per level. The levels of a cube are 0, 16, 32, … doubling, then its count.
- What a visitor downloads: the levels the probe's chooseLevels draws, with a budget of 1,500,000 stars in a 1080-pixel frame of aspect 16:9.
  - The **first view** is the probe's view "near", at the Sun.
  - The **exploration** is the probe's approach of `?path=1`: 60 steps from 700 pc out to 2.4 pc, counting every cube or range once.
- MB means 10^6 bytes. The near block and `tiles.json` are counted in every download.

## Size and files

| poe | Tier (pc) | Places | Stars | Cubes | Star data | Metadata | Summed light | **Total** | Files, one per cube | Files, packs | Largest pack |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ≥ 20 | 100 | tiles | 304,173 | 9 | 2.7 MB | 0.03 MB | 0.2 MB | **3.0 MB** | 10 | 3 | 2.9 MB |
| ≥ 20 | 200 | tiles | 1,962,938 | 93 | 17.7 MB | 0.04 MB | 1.9 MB | **19.6 MB** | 94 | 10 | 2.7 MB |
| ≥ 20 | 300 | tiles | 5,072,297 | 289 | 45.7 MB | 0.07 MB | 5.9 MB | **51.7 MB** | 290 | 10 | 7.2 MB |
| ≥ 20 | 500 | A | 13,124,501 | 658 | 118.1 MB | 0.12 MB | 13.6 MB | **131.8 MB** | 659 | 38 | 15.4 MB |
| ≥ 20 | 500 | B | 13,124,501 | 686 | 118.1 MB | 0.12 MB | 14.1 MB | **132.3 MB** | 687 | 38 | 15.3 MB |
| ≥ 20 | 750 | A | 23,411,856 | 1,200 | 210.7 MB | 0.18 MB | 24.7 MB | **235.6 MB** | 1,201 | 66 | 15.0 MB |
| ≥ 20 | 750 | B | 23,411,856 | 1,218 | 210.7 MB | 0.19 MB | 25.3 MB | **236.2 MB** | 1,219 | 66 | 14.9 MB |
| ≥ 20 | 1000 | A | 33,562,930 | 1,942 | 302.1 MB | 0.28 MB | 39.8 MB | **342.1 MB** | 1,943 | 122 | 9.3 MB |
| ≥ 20 | 1000 | B | 33,562,930 | 1,862 | 302.1 MB | 0.27 MB | 38.3 MB | **340.6 MB** | 1,863 | 122 | 12.2 MB |
| ≥ 5 | 100 | tiles | 312,504 | 9 | 2.8 MB | 0.03 MB | 0.2 MB | **3.0 MB** | 10 | 3 | 3.0 MB |
| ≥ 5 | 200 | tiles | 2,184,464 | 128 | 19.7 MB | 0.05 MB | 2.5 MB | **22.3 MB** | 129 | 10 | 3.1 MB |
| ≥ 5 | 300 | tiles | 6,352,076 | 294 | 57.2 MB | 0.07 MB | 6.2 MB | **63.5 MB** | 295 | 10 | 9.0 MB |
| ≥ 5 | 500 | A | 20,899,504 | 1,389 | 188.1 MB | 0.21 MB | 28.0 MB | **216.3 MB** | 1,390 | 66 | 9.5 MB |
| ≥ 5 | 500 | B | 20,899,504 | 1,410 | 188.1 MB | 0.21 MB | 28.4 MB | **216.7 MB** | 1,411 | 66 | 9.5 MB |
| ≥ 5 | 750 | A | 43,709,198 | 2,285 | 393.4 MB | 0.32 MB | 47.3 MB | **441.0 MB** | 2,286 | 122 | 15.0 MB |
| ≥ 5 | 750 | B | 43,709,198 | 2,033 | 393.4 MB | 0.29 MB | 42.5 MB | **436.2 MB** | 2,034 | 129 | 14.8 MB |
| ≥ 5 | 1000 | A | 66,164,258 | 3,454 | 595.5 MB | 0.47 MB | 71.6 MB | **667.6 MB** | 3,455 | 150 | 15.6 MB |
| ≥ 5 | 1000 | B | 66,164,258 | 3,558 | 595.5 MB | 0.48 MB | 73.3 MB | **669.2 MB** | 3,559 | 185 | 16.7 MB |

- **Places.** "tiles" means the counts per 50 pc shell and the directions are those of the real tiles. At poe ≥ 20 they are scaled per 100 pc shell by the survey's ratio.
  - **A** takes the survey's counts beyond 300 pc, with the directions of the real stars of 250–300 pc.
  - **B** is the same, made flatter by a disc of scale height 300 pc beyond 275 pc.
  - The two bracket the unknown shape of the sky beyond the tiles.
- **Cubes** are the cubes of the octree plus the near block.
- **Metadata** is `tiles.json` without its build reports (checks, duplicates, quantisation), which a server does not need.
- **Summed light** is the bytes it would take if stored. Today the probe computes it when it loads, which needs every star.
- **Files, one per cube** counts every cube and `tiles.json`.
- **Files, packs** counts the packs, the near block and `tiles.json` (see "The proposed grouping").

## What a visitor downloads

| poe | Tier (pc) | Places | First view, one file per cube | First view, level packs | Exploration, one file per cube | Exploration, level packs | Cubes seen (first / exploration) |
|---|---:|---|---:|---:|---:|---:|---:|
| ≥ 20 | 100 | tiles | 3.0 MB | 3.0 MB | 3.0 MB | 3.0 MB | 8 / 8 |
| ≥ 20 | 200 | tiles | 9.2 MB | 9.2 MB | 19.6 MB | 19.6 MB | 44 / 92 |
| ≥ 20 | 300 | tiles | 18.8 MB | 16.6 MB | 51.7 MB | 46.8 MB | 82 / 288 |
| ≥ 20 | 500 | A | 43.5 MB | 22.2 MB | 131.3 MB | 71.4 MB | 220 / 653 |
| ≥ 20 | 500 | B | 44.8 MB | 22.4 MB | 131.9 MB | 72.2 MB | 241 / 681 |
| ≥ 20 | 750 | A | 69.0 MB | 21.9 MB | 212.9 MB | 77.7 MB | 314 / 1,045 |
| ≥ 20 | 750 | B | 77.2 MB | 21.5 MB | 213.7 MB | 77.4 MB | 330 / 1,050 |
| ≥ 20 | 1000 | A | 94.7 MB | 24.8 MB | 258.5 MB | 83.7 MB | 500 / 1,383 |
| ≥ 20 | 1000 | B | 108.7 MB | 26.2 MB | 267.0 MB | 83.7 MB | 578 / 1,406 |
| ≥ 5 | 100 | tiles | 3.0 MB | 3.0 MB | 3.0 MB | 3.0 MB | 8 / 8 |
| ≥ 5 | 200 | tiles | 8.7 MB | 8.7 MB | 22.3 MB | 22.2 MB | 58 / 127 |
| ≥ 5 | 300 | tiles | 22.3 MB | 17.7 MB | 63.5 MB | 50.2 MB | 83 / 293 |
| ≥ 5 | 500 | A | 58.2 MB | 23.7 MB | 214.7 MB | 86.8 MB | 373 / 1,370 |
| ≥ 5 | 500 | B | 60.7 MB | 24.0 MB | 215.4 MB | 87.5 MB | 387 / 1,391 |
| ≥ 5 | 750 | A | 118.0 MB | 25.0 MB | 360.2 MB | 90.3 MB | 529 / 1,731 |
| ≥ 5 | 750 | B | 131.7 MB | 25.4 MB | 368.9 MB | 89.6 MB | 582 / 1,637 |
| ≥ 5 | 1000 | A | 168.6 MB | 30.4 MB | 475.7 MB | 102.8 MB | 837 / 2,431 |
| ≥ 5 | 1000 | B | 198.1 MB | 32.7 MB | 491.7 MB | 104.4 MB | 1,059 / 2,585 |

- **One file per cube:** a cube is used only whole, so every cube in view is downloaded with all its stars and its light.
- **Level packs:** only the prefix of a cube's stars up to the level drawn is fetched, plus the light of those levels, with one HTTP range per cube.
- The budget fixes how many stars are drawn, so with level packs the first view grows only slowly with the tier. With one file per cube it grows with the number of cubes in view.
- The exploration passes through the outside view of the whole tier. With one file per cube that view alone fetches nearly every cube.

## Check on the real tiles (0–300 pc, poe ≥ 5)

The same estimate, run on the tier the real tiles cover, against the real tiles:

| Quantity | Estimate | Real | Deviation |
|---|---:|---:|---:|
| Stars | 6,352,076 | 6,352,076 | +0 (+0 %) |
| Blocks (cubes + the near block) | 294 | 294 | +0 (+0 %) |
| Star data, bytes (tiles.bin) | 57,168,684 | 57,169,120 | -436 (-0.0008 %) |
| Star data from the real cube counts, bytes | 57,169,120 | 57,169,120 | +0 (+0 %) |
| Summed light, bytes (not stored today: computed from the real cube counts) | 6,219,840 | 6,216,496 | +3,344 (+0.05 %) |
| Packs of ≤ 16 MiB | 8 | 8 | +0 (+0 %) |
| Largest pack, bytes | 8,988,404 | 8,985,740 | +2,664 (+0.03 %) |
| First view, one file per cube, bytes | 22,270,286 | 22,292,726 | -22,440 (-0.10 %) |
| First view, level packs, bytes | 17,719,130 | 17,279,299 | +439,831 (+2.55 %) |
| Exploration, one file per cube, bytes | 63,458,222 | 63,455,314 | +2,908 (+0.0046 %) |
| Exploration, level packs, bytes | 50,220,190 | 50,246,728 | -26,538 (-0.05 %) |

- **The file.** `tiles.bin` is 57,169,120 bytes. The 6,352,076 stars × 9 bytes, each cube padded to 4, give exactly that.
  - The COS-V2-04 file, before COS-DUP-01 removed 3 duplicate records, had 6,352,079 stars and 57,169,144 bytes.
  - The star-data deviation in the table comes from the simulated cubes padding to 4 differently.
- **Cube counts.** The tree on simulated places gave 293, 293, 293, 293, 293, 293, 293, 293 cubes (thinning k = 1, 2, 4, 8, two seeds each).
  - The real places thinned by k = 2, 4, 8 gave 293, 293, 293.
  - The real tiles have 293 cubes, so the thinning used for the large tiers does not change the cube count here.
- **Level choice.** Beyond the real tiles the level per cube is chosen without the probe's floor of faint stars, because that floor needs every star. On the real tiles this choice differs from chooseLevels in 0 cubes (view near), 0 cubes (view out150), 0 cubes (view outside).
- **Metadata.** The hosted `tiles.json` is measured on the real file, so it is not an independent check.
  - The real file is 83,692 bytes with its build reports.
  - Without them it is 32,380 bytes fixed plus about 127 bytes per cube.

## The proposed grouping

**Region packs, stored level by level.** A pack is the largest subtree of the octree whose cubes together take at most 16 MiB (stars and light).
- Inside a pack each cube is written level by level: its brightest 16 stars, then up to 32, and so on, each level followed by its light.
- A visitor fetches, per cube in view, one HTTP range: the prefix up to the level drawn.
- `tiles.json` gives each cube its pack, its offset and the offset of each level.

Why:
- **Fewer files.** One file per cube means up to 3,559 files at 1000 pc; packs mean 122–185. The upload goes through cPanel / WinSCP, and the account counts files too.
- **Regions keep neighbours together.** The cubes a view sees are neighbours in space, so they fall in a few packs, and a pack can be cached as one object.
- **Levels make the first view small.** A far cube needs only its brightest stars.
  At 1000 pc (poe ≥ 5) the first view fetches 30.4 MB / 32.7 MB (models A / B) instead of 168.6 MB / 198.1 MB with whole cubes.
- **Why not one pack per level of the whole sky.** The deep levels hold nearly all the stars, so such a pack would be nearly the whole tier, and a view would still need ranges inside it.

What it needs:
- the tiles tool to write the cubes level by level. The stars of a cube are already sorted brightest first, so a level is a prefix, but today each cube is stored as six planes (x, y, z, colour, brightness, error) over all its stars, and a prefix of the cube is not a prefix of the bytes;
- the light to be stored;
- the server to answer HTTP Range requests for these files.

## Against the account quota

The cPanel account has 2,000 MB, of which 406 MB were used on 2026-12-17 (docs/audit-2026-12.md, addendum). That leaves 1,594 MB.

| Tier (pc) | Largest total, poe ≥ 20 | Of the free space | Largest total, poe ≥ 5 | Of the free space |
|---:|---:|---:|---:|---:|
| 100 | 3.0 MB | 0 % | 3.0 MB | 0 % |
| 200 | 19.6 MB | 1 % | 22.3 MB | 1 % |
| 300 | 51.7 MB | 3 % | 63.5 MB | 4 % |
| 500 | 132.3 MB | 8 % | 216.7 MB | 14 % |
| 750 | 236.2 MB | 15 % | 441.0 MB | 28 % |
| 1000 | 342.1 MB | 21 % | 669.2 MB | 42 % |

The proxy cache shares the same account; its caps add up to about 900 MB (docs/audit-2026-12.md).

## Limits of the estimate

- **Places beyond 300 pc.** They are not known, so models A and B bracket them.
  - The directions are those of the 250–300 pc shell. The longitude anisotropy seen there (about ±18 %) is carried outward unchanged.
  - The cube counts of A and B differ by up to 11 %, not always in the same direction: the octree splits by eight, and the counts move with the seed. The totals differ by at most 1.1 %, because the star data does not depend on the places.
  - Per tier, two seeds gave: 500/20/A 657–650; 500/20/B 685–685; 750/20/A 1199–1199; 750/20/B 1217–1217; 1000/20/A 1941–1920; 1000/20/B 1861–1861; 500/5/A 1388–1374; 500/5/B 1409–1395; 750/5/A 2284–2305; 750/5/B 2032–2053; 1000/5/A 3453–3488; 1000/5/B 3557–3543 (tier pc / poe / model).
- **Star counts beyond 100 pc** follow the survey with the rule of the tiles: a source with an environment or crowded-field solution is not taken.
  - Within 100 pc the counts follow the rejections of the real builds: 312,420 Gaia stars at poe ≥ 5 and 304,086 at poe ≥ 20, the latter equal to the application.
  - The 87 stars not from Gaia are added everywhere.
  - Their Gaia counterparts are known only at poe ≥ 5 (3 within 100 pc, 6 beyond); at poe ≥ 20 they are taken as 0.
- **Summed light** is not stored today. Its bytes are for the format proposed here.
- **Downloads** are for the probe's budget and views. A visitor who turns around at every step fetches more. The browser cache and HTTP compression are not counted; the 9-byte planes compress little.
- **Range requests on the hosting** are not checked here (no deploy). Without them a pack is fetched whole, and the first view grows towards the whole packs in view.

