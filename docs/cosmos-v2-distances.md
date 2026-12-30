# Living Cosmos v2 — the distances of the stars (COS-V2-18)

Local only, not deployed. Tools: `tools/cosmos-v2/fetch-distances.mjs` (archive), `distance-input.mjs`, `distances.py` (all stars), `star-distances.mjs` (for the builders), `check-links.mjs`. Page: `statisticalDistance` in `src/cosmos-v2/engine/star-raw.js`. The data stay in `tmp/cos-v2-18/`.

## Why not 1 / parallax

Two things push it away from the truth. The parallaxes of Gaia have a small known bias (they come out too small, by 0.055 mas in the middle of our stars). And when the error is large, there are many more far stars that look near than near ones that look far, because there is more space farther out.

## The method

P(r) ∝ exp(−(ϖ − bias − 1000/r)² / (2σ²)) × r^β × exp(−(r/L)^α). The distance is the middle of P (50 %), the interval goes from 16 to 84 %. This is the geometric distance of Bailer-Jones et al. 2021 ([arXiv:2012.05220](https://arxiv.org/abs/2012.05220)), with our own code, in Python for all the stars and in JavaScript for the panel; the two agree to 1 part in 10¹⁴ (3,621 stars).

- **How the stars are spread (α, β, L).** Malhan & Bailer-Jones 2026 ([arXiv:2612.23146](https://arxiv.org/abs/2612.23146)), one fit for each of 12,288 directions, from [their page](https://www.mpia.de/home/bailer-jones/gdr4_mock.html). Only this list was downloaded (2.4 MB), not the simulated catalogue. The paper is CC BY 4.0. **The page names no licence for the file itself**; we keep three numbers of it for each star, with the citation. To be asked before a launch.
- **The bias.** `tentative_parallax_bias` of Gaia DR4 ([arXiv:2612.30241](https://arxiv.org/html/2612.30241)), subtracted from the parallax, as DR4 recommends. Before this lot it was not applied. For 23,369 of the 7,060,159 candidates DR4 gives none: their parallax is used as it is.
- No catalogue of such distances exists for DR4 yet (checked on 28 December 2026); that of Bailer-Jones is for EDR3.
- Not changed: the stars from Hipparcos and those with a value from a paper. The velocities, the encounters with the Sun and v1 were worked out with 1000 / parallax and stay so; the panel says it.

## Checked against published distances

`gaiadr4.gbms` ("Gaia DR4: The bottom of the main sequence", [arXiv:2612.03434](https://arxiv.org/abs/2612.03434)) has geometric distances for DR4. For the 418,661 common stars:

| Error / parallax | Stars | Middle difference | 16 to 84 % | Within a quarter of the interval |
| --- | --- | --- | --- | --- |
| under 5 % | 314,738 | +0.0004 % | −0.26 to +0.26 % | 99.8 % |
| 5–10 % | 62,508 | −0.008 % | −1.1 to +1.1 % | 99.6 % |
| 10–20 % | 41,415 | +0.03 % | −3.0 to +2.8 % | 98.0 % |

With 1 / parallax the middle differences are +0.97, −0.34 and −5.3 %.

## The rule, written before the result

Keep 1 / parallax only if, in every class of error, the middle difference is under 1 % and 99 % of the stars move by less than a quarter of their own interval. Statistical minus 1 / parallax, stars not marked doubtful:

| Error / parallax | Stars | Middle difference | 16 to 84 % | Move by less than a quarter |
| --- | --- | --- | --- | --- |
| under 5 % | 5,083,470 | −1.08 % | −1.49 to −0.63 % | 24.0 % |
| 5–10 % | 614,596 | +0.40 % | −0.27 to +1.39 % | 100 % |
| 10–20 % | 488,115 | +5.60 % | +2.92 to +11.03 % | 91.7 % |

By depth, the middle differences:

| Depth | under 5 % | 5–10 % | 10–20 % |
| --- | --- | --- | --- |
| 0–100 pc | −0.42 % | +1.30 % | +13.2 % |
| 100–200 pc | −0.83 % | +0.78 % | +5.33 % |
| 200–300 pc | −1.30 % | +0.30 % | +5.61 % |

**So the statistical distance is used**, everywhere: in space, in the diagram, in the panel, for the light, the dust and the age of the light. For the sharp parallaxes the change is that of the bias; for the poor ones that of the spread of the stars.

## What moved

| From (1 / parallax) | to 0–100 pc | to 100–200 pc | to 200–300 pc | beyond 300 pc | taken out as doubtful |
| --- | --- | --- | --- | --- | --- |
| 0–100 pc | 306,056 | 276 | 0 | 0 | 6,084 |
| 100–200 pc | 4,677 | 1,787,967 | 21,449 | 0 | 57,868 |
| 200–300 pc | 0 | 50,149 | 3,866,294 | 131,581 | 119,588 |
| beyond 300 pc | 0 | 0 | 174,760 | — | — |

With the 87 stars not from Gaia: **310,820 / 1,838,391 / 4,062,504, together 6,211,715** (before 312,503 / 1,871,961 / 4,167,612, together 6,352,076). COS-V2-19 took out the 52 marked ones that were still drawn: 310,818 / 1,838,355 / 4,062,490, together 6,211,663, and `check-links.mjs` found again every link on the same star. None of the stars that came in or left has a name, planets, or a place in a constellation; the 131,581 that left had 9 of the Gaia Catalogue of Nearby Stars (parallax about 3.4 mas now).

The rules of the selection (parallax at least 5 times its error) are still read on the published parallax. The candidates between 3.2 and 3.333 mas were asked from the archive, so that those the correction brings inside 300 pc are not missing.

## What stayed the same

- **The links.** The order of the stars changed, so `check-links.mjs` compared everything that uses it, by Gaia number or by HIP: the published values of the 6,036,955 stars that stayed and their numbers in v1, 2,526 names (with the planets), 1,755 colours from Hipparcos, 697 stars of the constellations, 6,395,168 numbers of the search, the 480 computed colours of the diagram. None points at another star.
- **The light from the Sun:** within 0.003 % for every set of depths. In the opening view, 158 pc from the Sun, 0.025 % more: the stars stand elsewhere, so they are nearer to or farther from the camera.
- **The start:** 10.01 MB in 105 requests (before 10.02), phone 9.86 MB.
- **Frames in flight** (Edge, GTX 1650, 1920 × 1080), 95 % within: WebGPU 6.0 to 11.5 ms, WebGL2 6.0 to 20.1 ms. Held to the screen at 60 Hz, WebGPU gives 16.8 ms, the time between two pictures of the screen. The longest single frame was 440 ms, in the flight through the depths, without the rhythm of the screen; with it, 33 ms.
- **The films by their link.** The moments checked of `?flight=` (opening, tiers, lookback, back, star) and of `?view=hr` have the same camera, and the diagram the same frame and the same place of the Sun, to the last digit. `?constellation=Ori` moved by 0.05 pc and 0.09° of view: its framing follows the distances of its stars.

## Known limits

- The error used is the published one. For faint stars the real one can be larger.
- 60,243 stars have half an interval above 20 % of their distance; the level set keeps it in a byte that ends at 20 %, so they are drawn as soft as 20 %. The panel gives the true interval.
- The stars are supposed to be spread as the simulated Milky Way of the paper. For a sharp parallax this does not matter.
