# Living Cosmos v2 — how sure are the distances of the faint stars (COS-V2-17b)

Local only. A survey: **nothing of the page or of its data was changed by it.** Tools: `tools/cosmos-v2/fetch-quality.mjs` (Gaia DR4 and GCNS), `survey-doubtful.mjs`, `survey-doubtful.py`, `survey-pictures.py`; all results stay in `tmp/cos-v2-17b/`.

## The question

Between the white dwarfs and the red dwarfs of the diagram (M_G 15 to 17, BP−RP 1.5 to 4) lies a strip of sources where few real stars are expected. The Gaia Catalogue of Nearby Stars (Smart et al. 2021, [arXiv:2012.02061](https://arxiv.org/abs/2012.02061)) found the same strip in EDR3 and took it for contamination by faint objects.

## The mirror test

No real star has a clearly negative parallax. So the sources with parallax ≤ −3.33 mas and parallax / error ≤ −5, taken by the same filters as our stars, count the false ones among the positive.

| Depth | Positive | Negative (= false, expected) | Share |
| --- | --- | --- | --- |
| 0–100 pc | 283,932 | 5,987 | 2.1 % |
| 100–200 pc | 1,749,348 | 57,431 | 3.3 % |
| 200–300 pc | 3,946,846 | 135,719 | 3.4 % |
| all | 5,980,126 | 199,137 | 3.3 % |

| G | 0–100 pc | 100–200 pc | 200–300 pc |
| --- | --- | --- | --- |
| under 18 | 0.004 % | 0.05 % | 0.12 % |
| 18–19 | 0.25 % | 0.9 % | 1.0 % |
| 19–19.5 | 3.0 % | 4.6 % | 3.4 % |
| 19.5–20 | 8.8 % | 8.7 % | 7.5 % |
| 20–20.5 | 24 % | 15 % | 13 % |
| over 20.5 | 68 % | 38 % | 25 % |

In the strip: 3,684 negative against 5,905 positive within 100 pc (62 %), 5,916 against 9,999 at 100–200 pc (59 %).

**Limits.** It counts, it does not say which star is false. It assumes that errors go both ways alike. It says nothing of the 371,960 stars it has no mirror for (solutions of double stars, which the archive keeps only when positive, and stars with a value missing).

## The criterion

Fitted on half of the sky and checked on the other half: the odds that a source of the same astrometric quality is false (sigma5d_max, RUWE, excess noise, goodness of fit, parallax / error, visibility periods, multiple peaks, harmonic amplitude, G, ecliptic latitude). Colour, M_G, distance and place in the Galaxy are not used. A star is *doubtful* when it is more likely false than true (odds over 0.5).

| Criterion | False caught | Good stars lost |
| --- | --- | --- |
| **odds over 0.5** | 59.6 % (0–100 pc: 94.1 %) | 1.1 % (0.16 %) |
| odds over 0.25 | 89.1 % | 2.4 % |
| RUWE ≥ 1.4 | 46.1 % | 8.3 % |
| parallax / error < 10 | 95.3 % | 8.2 % |
| the acceptance rules of DR3 not met | 3.4 % | 0.1 % |

It marks 183,594 of our 6,352,076 stars: 6,088 / 57,906 / 119,600 by depth. About 118,750 of them are false. Some 80,400 false ones stay unmarked (1.4 % of the rest).

Two checks that were not used to make it:

- GCNS, within 100 pc: of 298,956 of our stars with a parallax of 10 mas or more, 286,196 are in it; 1,185 it left out, 687 of them as improbable (p < 0.38); 11,575 it does not have. The criterion marks 4 of the first, 482 of the 687, and 5,602 of the 11,575. Of the improbable ones 473, of the unknown ones 3,863 lie in the strip.
- In depth the marked ones form fans that point at the Sun, towards the plane of the Galaxy and the Magellanic Clouds: crowded fields of far sources (`captures/survey/depth-300pc.png`).

## Good distance, unsure colour

Of 5,573,905 stars with a good distance and a BP−RP: |C*| over 5 sigma (corrected excess factor, Riello et al. 2021, [arXiv:2012.01916](https://arxiv.org/abs/2012.01916)) for 459,260; signal to noise of BP under 5 for 563,248; one or the other for 972,746 (17.5 %; by depth 13.1, 15.5, 18.7 %). In the strip 4,448 of the 5,257 that stay.

## Proposal, not done

Take the 183,594 out of the depth and give their light back to the background, with "doubtful distance" in the panel. Together they have 0.001 % of the light of our stars seen from the Sun (the brightest is G 17.0, half are fainter than 20.4), so the sky stays the same; the diagram and the counts become truer. The other choices: only marked, or left as they are.
