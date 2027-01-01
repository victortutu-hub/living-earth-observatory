# Living Cosmos v2 — the colour of the brightest stars (COS-V2-17)

Local only, not deployed. Code: `COLOUR_RULE`, `colourChoice`, `temperatureDoubt` in `src/cosmos/cosmos-colour.js`, one rule for v1 and v2 (COS-V2-17b); the list of the stars: `tools/cosmos-v2/build-star-colour.mjs`.

## What was wrong

The panel of Saiph (HIP 27366, B0.5 Ia) said 7,900 K. Its row in Gaia DR4 (3011968416163350272) has G 2.056, G_BP 2.618, G_RP 2.336: BP−RP 0.282. Its V−I of Hipparcos
gives −0.197. The star is a blue one with a yellow-white colour: the light of the brightest stars saturates Gaia's detectors, and BP−RP comes out too red.

It is not only Saiph. For the Hipparcos stars of Gaia DR4, BP−RP was compared with the one expected from the V−I of Hipparcos (relation of the DR4 documentation,
table 5.3; what is left at G 4.5 to 7 as a trend with colour is taken off). Blue stars (expected BP−RP below 0.6):

| G | stars | BP−RP too red by | scatter |
| --- | --- | --- | --- |
| 2.00–2.25 | 15 | 0.486 | 0.040 |
| 2.25–2.50 | 11 | 0.494 | 0.073 |
| 2.50–2.75 | 19 | 0.397 | 0.091 |
| 2.75–3.00 | 28 | 0.260 | 0.102 |
| 3.0–3.2 | 14 | 0.212 | 0.077 |
| 3.2–3.4 | 23 | 0.164 | 0.040 |
| 3.4–3.6 | 32 | 0.084 | 0.037 |
| 3.6–3.8 | 42 | 0.054 | 0.038 |
| 3.8–4.0 | 54 | 0.004 | 0.033 |
| 4.0–4.25 | 78 | −0.005 | 0.018 |
| 5–6 | 1,576 | −0.007 | 0.024 |

From G 4 on the stars are as the fainter ones. (Red stars err the other way, by up to 0.25 at G 2; their BP−RP still gives a better temperature than their B−V.) The temperatures from BP−RP and from B−V against G (5,837 stars with G < 6): `tmp/cos-v2-17/captures/temperature-difference.png`.

## The published correction

Riello et al. 2021 ([arXiv:2012.01916](https://arxiv.org/abs/2012.01916), appendix C.1) gives corrections for 2.0 < G < 3.94 and 2.0 < G_RP < 3.45. The DR4 documentation
describes no such correction and the effect is still in the DR4 values, so it is not applied already. On the 448 stars where both equations hold it helps by about half:
scatter 0.139 → 0.080, 90 % of the stars within 0.421 → 0.226; at G 2–2.5 the median is still 0.198 too red. That is not enough for a temperature, so it is **not used**.

## The rule, the same for every star

1. BP−RP, if G ≥ 4 and it lies inside the table of colours (−0.12 to 5.1). A red star keeps it at any brightness: B−V ≥ 1.4, where B−V hardly changes with the temperature any more
   and BP−RP is still the better of the two (one star in six is off by more than 4–10 %, against 10–25 %), or BP−RP ≥ 2, which an error of at most 0.5 cannot give to a star that is not red.
2. Else the B−V of Hipparcos, and the panel names it.
3. "Temperature uncertain" where no colour tells it: M_G below −2 (supergiants), M_G below 0 and hot, B−V ≥ 1.5, or no distance. The number of an ordinary star of that colour is still given, with how
   far such numbers are off.

The colour drawn follows the same rule. The light in G is as measured: nothing in it changes.

**The link to Hipparcos.** The list of the archive lacks many of the brightest stars: with it alone 177 stars with G < 4 kept a wrong colour. The link of Kervella et al. 2022 (HIP to EDR3, taken on to DR4)
adds most of them; 39 more are found by their place (one Hipparcos star within 20″, and not much brighter). Two are left, Mizar B and Algieba B: Hipparcos has the colour of the pair only.

| Against published temperatures (PASTEL, Soubiran et al., version 2020-01-30) | stars | median off | one in six off by | off by more than 15 % |
| --- | --- | --- | --- | --- |
| no doubt, all | 6,425 | 1.6 % | 3.9 % | 1.3 % (before 1.6 %) |
| no doubt, G < 4 | 298 | 1.7 % (before 2.4) | 3.8 % (before 8.5) | 1.3 % (before 7.8) |
| "uncertain": hot | 891 | 9.9 % | 24.7 % | 35.9 % |
| "uncertain": luminous | 780 | 14.1 % | 44.6 % | 47.6 % |

Changed in v2: 1,599 of the 24,290 linked stars down to G 10 (473 too bright, 1,112 bluer than the table, 14 without a BP−RP), 834 of them among the stars drawn in depth; and 23 stars of the sky that Gaia lacks.

**v1 (`living-cosmos-v1.html`) follows the same rule since COS-V2-17b** (`assets/cosmos/cosmos-star-colour.json`, built by `tools/cosmos-v2/build-v1-colour.mjs`; it names the data it belongs to by their sha256, and without it v1 shows its old colours). 312 of its stars change: 294 too bright (the temperature differs by more than 5 % for 105, by more than 10 % for 55), 16 drawn grey, 2 without BP−RP.

## Beyond the ends of the table (COS-V2-17b, v2)

A star redder than 5.1 or bluer than −0.12 is drawn with the colour of that end, in the sky and on the diagram. The panel says "Redder than our table" or "Bluer than our table" and gives no temperature. Grey is left for the stars without a colour.
Redder: 2,927 / 10,343 / 14,018 stars by depth; most are faint ones whose BP is noise. Bluer: 895 / 4,343 / 8,343, of them 12,870 of 13,581 white dwarfs by their M_G (over 8).

No published table joins ours well. Blue: Deng & Sun 2020 ([arXiv:2003.06770](https://arxiv.org/abs/2003.06770)) give BP−RP = 2.442 exp(−2.048 Teff / 10⁴) − 0.318 for B to A dwarfs; at −0.12 it says about 12,270 K where ours says 10,700 K, and it is not made for white dwarfs.
Red: we found none for L dwarfs; Gaia itself takes their temperature from the RP spectra ([arXiv:2211.03641](https://arxiv.org/abs/2211.03641)).

## Twenty stars

Published: the median of the values in PASTEL, with one of the papers.

| Star | Type | Before (K) | Now (K) | Published (K) | Paper |
| --- | --- | --- | --- | --- | --- |
| Naos | O5f | 8,170 | uncertain | 39,000 | Bouret 2012A&A...544A..67B |
| ζ Oph | O9.5V | 8,890 | uncertain | 29,240 | Levenhagen 2006MNRAS.371..252L |
| Saiph | B0.5Ia | 7,900 | uncertain | 26,500 | Zorec 2009A&A...501..297Z |
| Alnilam | B0Ia | 17,450 | uncertain | 25,840 | Zorec 2009A&A...501..297Z |
| Alkaid | B3V | 7,800 | uncertain | 17,540 | Zorec 2009A&A...501..297Z |
| Rigel | B8Ia | 10,120 | uncertain | 12,120 | Firnstein 2012A&A...543A..80F |
| Alphecca | A0V+G5V | 6,700 | 9,330 | 9,860 | Zorec 2012A&A...537A.120Z |
| Vega | A0Va | 9,710 | 9,710 | 9,510 | Royer 2014A&A...562A..84R |
| Merak | A1V | 6,960 | 9,320 | 9,550 | Royer 2014A&A...562A..84R |
| Deneb | A2Ia | 8,650 | uncertain | 8,710 | Luck 2014AJ....147..137L |
| Aspidiske | A8Ib | 6,680 | uncertain | 7,300 | Luck 1992ApJS...79..303L |
| α Hyi | F0V | 6,700 | 7,260 | 7,170 | Zorec 2012A&A...537A.120Z |
| Mirfak | F5Ib | 6,000 | uncertain | 6,330 | Luck 2014AJ....147..137L |
| Tabit | F6V | 5,890 | 6,360 | 6,440 | Chavero 2019MNRAS.487.3162C |
| β Hyi | G2IV | 5,190 | 5,870 | 5,830 | Heiter 2015A&A...582A..49H |
| Arcturus | K1.5III | 4,300 | 4,300 | 4,300 | Lomaeva 2019A&A...625A.141L |
| ε Eri | K2V | 5,040 | 5,110 | 5,080 | Chavero 2019MNRAS.487.3162C |
| Enif | K2Ib | 4,470 | uncertain | 4,240 | Luck 2014AJ....147..137L |
| Yed Prior | M0.5III | 4,190 | 4,190 | 3,830 | Dyck 1998AJ....116..981V |
| Betelgeuse | M1-2Ia-Iab | 3,590 | uncertain | 3,540 | Ramirez 2000ApJ...537..205R |

## Build

`build-star-colour.mjs`, then `build-flux-light.mjs`, `pack-loading.mjs`, `build-diagram.mjs`. All results stay in `tmp/`.
