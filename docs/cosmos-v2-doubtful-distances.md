# Living Cosmos v2 — how sure are the distances of the faint stars (COS-V2-17b)

Local only. A survey: nothing of the page or of its data was changed by it; what was done with it later, in COS-V2-18, is at the end. Tools: `tools/cosmos-v2/fetch-quality.mjs` (Gaia DR4 and GCNS), `survey-doubtful.mjs`, `survey-doubtful.py`, `survey-pictures.py`; all results stay in `tmp/cos-v2-17b/`.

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

## Done in COS-V2-18

The proposal of the survey was accepted: the marked stars are out of the depth, the diagram and every count; their light is back in the background, at their place in the sky.

- **All 183,594 are out.** 183,540 went in COS-V2-18. The other 54 are marked too, but the Gaia Catalogue of Nearby Stars lists them; the owner decided and COS-V2-19 took them out by the same rule (52 were drawn, two are beyond 300 pc by their statistical distance). GCNS used the parallaxes of DR3; those of DR4 put 46 of the 54 farther than 120 pc. None of the marked stars has a name, planets, or a place in a constellation. Two were in the data of v1 (4733794623013414272 and 4655400921430762880, without a name).
- **They are still found by their Gaia number.** The panel says "Doubtful distance: more likely false than true", gives the measured parallax with its error, no distance and no "Fly to", and says that about a third of the marked stars may be good.
- "About this depth" says how many were taken out, how many false ones are probably left, and how many cannot be judged.
- **Uncertain colour:** the panel says so and gives no temperature as sure. The stars stay on the diagram, whose panel says how many they are.

The mirror test again, with the [statistical distances](cosmos-v2-distances.md) and the stars that came in from beyond 300 pc:

| Depth | Positive | Negative | Taken out | False left | Share left |
| --- | --- | --- | --- | --- | --- |
| 0–100 pc | 286,167 | 4,199 | 4,282 | 270 | 0.10 % |
| 100–200 pc | 1,755,487 | 41,253 | 43,377 | 10,954 | 0.64 % |
| 200–300 pc | 3,928,773 | 102,166 | 96,951 | 45,728 | 1.19 % |
| all | 5,970,427 | 147,618 | 144,610 | 56,952 | 0.98 % |

Here "taken out" counts the marked stars by their new distance; the other marked ones would be beyond 300 pc anyway. Before, 3.3 % of the stars were false ones.

GCNS again, for our stars with a parallax of 10 mas or more:

| | Before | Now |
| --- | --- | --- |
| our stars | 312,416 | 306,328 |
| in GCNS | 299,606 | 299,602 |
| looked at by GCNS and left out | 1,190 | 708 |
| of these, improbable (p < 0.38) | 687 | 205 |
| not known to GCNS | 11,620 | 6,018 |

Four stars of GCNS with such a parallax went with the 54 (COS-V2-19), and half of the stars GCNS does not have are gone.
