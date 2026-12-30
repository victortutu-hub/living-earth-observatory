# Living Cosmos v2: the constellations in depth, and "How was this computed?" (COS-V2-16, COS-V2-16b)

Local only: not linked, not deployed, the data in `tmp/`. The lines are a human convention; the distances are measured, each with its interval.

## The lines

Marc van der Sluys, ConstellationLines, CC BY 4.0, [10.5281/zenodo.10401591](https://doi.org/10.5281/zenodo.10401591). Only `ConstellationLines.dat` is used (88
constellations, 90 lines, 697 stars, by Bright Star number); not the `.csv`, no code. Adapted by us: matched to Hipparcos and Gaia, given distances. Named with both links in Sources.

- Repository [MarcvdSluys/ConstellationLines](https://github.com/MarcvdSluys/ConstellationLines) (the author's own, not a fork), commit `158ea7c588dd78a295dc977326e72ad29004d8eb` of 7 October 2026.
- SHA-256: `ConstellationLines.dat` `8115433215be8cff8f5edec763d808ce21bad9704bcd5202be19b205d09cb4f1`; `LICENSE` `631f47b6144cc028e1440488e5562efefbf28b267063fce37b51292a85dad4e0`;
  `CITATION.cff` `22de1e536810f34cf2e32f39caa9229ac251a36d98c68f0936849a1b0dda8d0e`. Kept in `tmp/cos-v2-16/lines/158ea7c/`; the build stops if the `.dat` differs.
- **Why a commit and not the v1.3 archive.** In the v1.3 archive (MD5 `6e29078e9ebbc78a6199b670635ae90a`, as Zenodo gives it; its `.dat` SHA-256 `aaccfda40b91a87a9fb7a456997bf869dea4c16dc3e91352800a8cfefa8f3f0d`)
  the header of the `.dat` said CC BY-SA, while the licence file and Zenodo said CC BY 4.0. On 7 October 2026 the author corrected the header to CC BY 4.0. The two files differ only
  in that line and in the years of the copyright: the lines are the same.

## Which star is which

`match-constellations.mjs`, by published catalogues; the place in the sky is only a check.

| Step | Catalogue | Stars |
|---|---|---|
| Bright Star number to Hipparcos | Kostjuk 2002 (IV/27A) | 679, all confirmed by the second road |
| | Bright Star Catalogue (V/50) to HD, then Hipparcos (I/239) | 8 |
| | HD to CCDM (Dommanget 2002, I/274), the other star of a pair | 9 |
| no Hipparcos number | HD to Tycho-2 (Fabricius 2002, IV/25), then Gaia: Gamma1 Velorum | 1 |
| Hipparcos to Gaia DR4 | the archive's own cross-match, else Kervella et al. 2022 | 607 |

All 697 identified: 0 ambiguous, 0 where the two roads differ, 0 without a distance. 612 are on the page already.

## The distances

- A star of the page keeps exactly the value of the page. Another takes Gaia DR4 or Hipparcos (van Leeuwen 2007), the one with the smaller relative error, and says which. In use: 581 Gaia DR4, 115 Hipparcos, 1 Kervella et al. 2016.
- The distance is 1000 / parallax; the 68 % interval comes from the parallax plus and minus its error. No prior, no correction of the zero point.
- Above 20 % error the panel says "distance poorly known": Alnilam (1.65 ± 0.45 mas) and Beta Phoenicis (0.12 ± 14.62 mas). For the second there is no far end: the interval stays
  open, is drawn dotted, and the words are "at least 68 pc". The figure draws it at that near end.
- 40 stars have 1000 / parallax over 300 pc; one of them is Beta Phoenicis, whose number means nothing.
- **Gaia and Hipparcos differ by more than 3 sigma for 172 of the 600 stars that have both** (list below). With honest errors about 2 were expected. It is not a wrong match: the median is 1.8 sigma
  and the excess is among the stars brighter than G = 5 (169 of 584; 3 of 16 for the fainter), so the published errors are too small for stars this bright. The intervals drawn are the published ones, hence too narrow for many of them.
- `gaiadr4.bright_source_astrometry` holds 49 of the 51 brightest, but without a published identification: compared, not used; it would change nothing.

**COS-V2-16b: the disagreements are said.** Where the two catalogues are more than 3 sigma apart, the panel gives both parallaxes with their errors and says "The two catalogues disagree; the real uncertainty is larger than the
interval drawn." No combined interval is made up. The card of the constellation counts and names these stars, a small amber `//` marks them from the side, and "How was this computed?" of the interval says it too. In the six: Orion 4 (Saiph, Mintaka,
Chi2 Orionis, 11 Orionis), Ursa Major 4 (Phecda, Taiyangshou, Tania Australis, Muscida), Cassiopeia 1 (Ruchbah), Cygnus 2 (Eta Cygni, Aljanah), Scorpius 3 (Alniyat, Eta Scorpii, Iota1 Scorpii), Crux 0.
The comparison exists only for the 697 stars of the constellations; for any other star the panel says nothing about it.

**Other published distances** (`OTHER_DISTANCES` in `app/away-star.js`), only where the paper was read; the distance drawn does not change:

| Star | Paper | Distance, pc | What it is |
|---|---|---|---|
| Betelgeuse | Harper et al. 2017, [arXiv:1706.06020](https://arxiv.org/abs/1706.06020) | 222 (188 to 270) | parallax 4.51 ± 0.80 mas, radio and Hipparcos |
| | Joyce et al. 2020, [arXiv:2006.09837](https://arxiv.org/abs/2006.09837) | 168 (153 to 195) | from models of the star. The paper prints its parallax as 5.95 in the abstract and 6.06 in the text, so only the distance is shown |
| Polaris | Bond et al. 2018, [arXiv:1712.08139](https://arxiv.org/abs/1712.08139) | 158 (152 to 164) | parallax 6.26 ± 0.24 mas of its companion Polaris B, Hubble |
| Deneb | Schiller & Przybilla 2008, [arXiv:0712.0040](https://arxiv.org/abs/0712.0040) | 802 (736 to 868) | the distance of the association Cyg OB7, adopted, not measured on Deneb |

## The six proposed

| | Stars | Nearest, pc | Farthest, pc | Beyond 300 pc |
|---|---|---|---|---|
| Orion | 21 | Tabit, 8.036 (8.031 to 8.040) | Chi2 Orionis, 2,160 (1,952 to 2,418) | 5 |
| Ursa Major | 19 | Alula Australis, 9.6 (9.4 to 9.8) | Alula Borealis, 126 (125 to 127) | 0 |
| Cassiopeia | 5 | Caph, 16.6 (16.6 to 16.7) | Gamma Cassiopeiae, 168 (165 to 172) | 0 |
| Cygnus | 8 | Aljanah, 27.0 (26.3 to 27.8) | Sadr, 560 (502 to 633) | 2 |
| Scorpius | 15 | Larawag, 19.5 (19.5 to 19.6) | Iota1 Scorpii, 592 (543 to 649) | 1 |
| Crux | 4 | Gacrux, 27.2 (27.0 to 27.3) | Imai, 104 (101 to 106) | 0 |

The two Alulas of Ursa Major look like neighbours and are 116 pc apart along the line of sight.

## Ursa Major: who moves together

COS-V2-18: the distances of the stars from Gaia are now [statistical](cosmos-v2-distances.md); the velocities below still use the published parallax, whose error is far smaller than theirs here.

Velocities through space from the parallax, the proper motion and the radial velocity (XHIP, Anderson & Francis 2012), with their errors, against the nucleus of the Ursa Major group:
(U, V, W) = (15.0, 2.8, -8.1) ± (0.4, 0.7, 1.0) km/s, spread 1.1 km/s (Mamajek et al. 2010, AJ 139, 919, [arXiv:0911.5028](https://arxiv.org/abs/0911.5028); members King et al. 2003, AJ 125, 1980).
Together: chi-square below 14.16 (three axes, 99.73 %).

| Star | Away from the nucleus, km/s | chi-square | |
|---|---|---|---|
| Phecda | 0.5 | 0.2 | together |
| Merak | 1.1 | 0.8 | together |
| Mizar | 2.4 | 2.8 | together |
| Alioth | 3.0 | 4.3 | together |
| Megrez | 4.3 | 8.2 | together |
| 23 Ursae Majoris | 9.2 | 39 | apart |
| Alkaid | 34 | 784 | apart |
| Dubhe | 36 | 796 | apart |
| 10 others | 27 to 83 | above 400 | apart |
| Alula Australis | - | - | not known: no proper motion in the sources used |

So the data support it: five of the seven stars of the Plough travel together, and its two ends, Dubhe and Alkaid, only look near them. The panel says this.
**Doubt:** for two stars the radial velocities disagree: Megrez -15.3 ± 0.5 (XHIP) and -3.7 ± 0.4 (Gaia), 23 Ursae Majoris -10.4 and +0.3. XHIP is used for all. Megrez is a published member (King et al. 2003).

## The image

- **From Earth.** The camera at the Sun, north up, the whole figure in the picture. Not mirrored: compared with the charts of Orion and Crux by the IAU and Sky & Telescope
  ([Orion](https://commons.wikimedia.org/wiki/File:Orion_IAU.svg), [Crux](https://commons.wikimedia.org/wiki/File:Crux_IAU.svg)); a test holds the places of their stars on those charts and refuses the mirror image.
- **The rule of the side**, the same for all 88 (`app/constellations.js`): the figure has a long and a short axis across the line of sight. The camera leaves along the short one, toward celestial east, and goes round
  by 90 degrees. The depth is then seen at full length along the longer side of the screen, and the stars hide each other least. The picture reaches to 3 times the median distance
  of the figure, or 25 times its nearest star if that is more; the stars beyond are left out and named.
- The flight takes 7 s; the slider "Earth - side" follows the same path, by hand, and ends at the same numbers. Lines: dashed, as every convention on the page, since COS-V2-16b 2 px wide and bright; from the Sun to each star: thin and very faint; amber: the interval of the distance.
- A line whose other star is outside the picture ends at the edge with a small arrow and the name of that star (Chi2 Orionis in Orion).
- **The framing was looked at again in COS-V2-16b and kept.** The best other rule found, 2 times the median or 25 times the nearest, changes only Orion, Canis Major and Eridanus. Orion's main group becomes about 60 % larger, but Alnilam, the middle star of the belt, leaves the picture;
  so do Nganurganity, Pi Ceti and Tau8 Eridani. Orion fills mostly the right half because its stars do lie at 8 to 606 pc: that is the depth the view is for.
- At most 8 names at a time, none over another. No depth of field and no flare: here soft means an unsure distance.
- The Milky Way behind stays the one seen from the Sun; the card says so once the camera is more than 1 pc away.
- `?constellation=<IAU letters>` opens one; with `&t=<0..1>` it draws exactly the picture at that moment (two readings are identical, byte by byte). `?star=Betelgeuse` works for these stars too.

## The other stars, dimmed (COS-V2-16b)

While a constellation is open, everything that is not its stars is divided by 10. The card says "Other stars dimmed ×10", written from the value applied, and has a button to stop it; then the picture is the physical one.

- **Why 10.** Measured on all 88, from Earth and from the side: the smallest factor for which, from Earth, in at least 9 of 10 constellations no more than two other stars outshine the middle star of the figure (27 % without dimming, 91 % at 10).
  From the side the median number of such stars goes from 277 to 10. The sky does not become black.
- **The figure gets no extra light.** Its stars are drawn a second time alone (`engine/hdr.js`, `focus`), and the picture is sky x keep + figure x (1 - keep). The light of the figure differs by at most 3e-7 (relative) with and without it.
- **The exposure is measured before the dimming**, so it cannot undo it; it is the same with the dimming on and off.
- Closing gives back the picture of before: none of its 8,294,400 numbers differ.

## The light

A star of a figure that lies beyond the active depth is a point of the background, at infinity. While its constellation is open it is taken out of the background and drawn at its distance, in 0.9 s, and
put back the same way. The light seen from the Sun, whole sky, against the constellation closed:

| | Stars moved | All moved | Half way | Put back |
|---|---|---|---|---|
| Orion | 15 | +0.0077 % | +0.0042 % | -0.0004 % |
| Ursa Major | 2 | 0 | 0 | -0.0008 % |
| Cassiopeia | 2 | -0.0009 % | -0.0007 % | 0 |
| Cygnus | 3 | -0.0006 % | -0.0001 % | 0 |
| Scorpius | 11 | -0.0020 % | -0.0011 % | 0 |
| Crux | 1 | +0.0002 % | +0.0003 % | +0.0001 % |

The largest is 0.008 %; the limit was 0.1 %. Dust beyond our grid is not computed, and the panel of such a star says so.

## Speed and weight

- Flight, WebGPU, 1920 x 1080, GTX 1650, p95 in ms: Orion 5.2, Ursa Major 5.1, Cassiopeia 4.7, Cygnus 6.9, Scorpius 5.2, Crux 4.4 (longest frame 17.2). The limit was 16.7.
- WebGL2 in COS-V2-16: Cygnus 7.6 and 8.3, Orion 10.1; single frames up to 92 ms (repaired in COS-V2-16b, below). Run together with another browser it stalled (p95 15 to 18, stops up to 1.3 s). On a real phone it was not measured.
- Read only when a constellation is opened or a star is searched: 72,528 bytes of data and at most 40 KB of code. The limit was 200 KB.
- The start is that of COS-V2-15: 10.00 MB on a desktop and 9.85 on a phone (9.99 and 9.84), the first picture after 1.46 MB (1.45). Times measured in turns with the committed COS-V2-15 on the same day, medians in ms, first picture / complete:

  | | COS-V2-15 | now | starts of each |
  |---|---|---|---|
  | desktop, 50 Mbps | 1,679 / 5,571 | 1,665 / 5,529 | 6 |
  | desktop, 20 Mbps | 1,993 / 7,779 | 1,987 / 7,761 | 12 |
  | phone, 50 Mbps | 1,547 / 5,350 | 1,498 / 5,341 | 12 |
  | phone, 20 Mbps | 2,026 / 7,429 | 2,028 / 7,383 | 6 |

  Two of them were measured again with 12 starts, because the first 6 said +4.6 % and +2.6 % for the first picture: single starts scatter by 100 ms and more, so 2 % is at the edge of what can be measured.
- The explanations were first a file of their own; that one small request more delayed the first picture by about 50 ms at 50 Mbps, so they are in `star-bands.js`.

### COS-V2-16b

- Flight, same screen and card, alone, p95 / longest frame in ms:

  | | Orion | Ursa Major | Cassiopeia | Cygnus | Scorpius | Crux |
  |---|---|---|---|---|---|---|
  | WebGPU | 5.1 / 15.9 | 4.7 / 14.1 | 4.3 / 13.7 | 5.7 / 24.1 | 4.8 / 173.5 | 4.8 / 12.3 |
  | WebGL2 | 6.8 / 23.6 | 6.7 / 25.5 | 5.9 / 22.4 | 6.1 / 22.0 | 5.7 / 21.9 | 6.5 / 23.8 |

  The single frame of 173.5 ms did not come back in three more flights to Scorpius (longest 17.1, 13.9, 14.8); its cause is not known. An earlier run of the same day had one of 125.5 ms at Ursa Major on WebGL2, also not repeated.
- **The long frames on WebGL2.** The exposure is read back from the GPU, and that call (`getBufferSubData`) holds the page until the GPU has finished all it was given: 6 to 81 ms, 200 to 300 times in a flight. The page also gave it more frames
  than it could finish, and compiled the material of the figure at each opening. Now it is read only when the GPU is quiet and at most 8 times a second, at most 6 frames are under way, and the material is made once, ahead.
- At opening all 474,785 weights of the background were written again; now only those of the figure. Before a flight starts one pause of about 30 to 105 ms remains on WebGL2 (some 50 ms of it also with nothing written); its cause was not found.
- The start: 10.01 MB on a desktop (10.00 in COS-V2-16), 9.85 on a phone (the same), the first picture after 1.46 MB (the same). Medians in ms, first picture / complete, in turns with the committed COS-V2-16:

  | | COS-V2-16 | now | starts of each |
  |---|---|---|---|
  | desktop, 50 Mbps | 1,692 / 5,965 | 1,571 / 5,547 | 6 |
  | desktop, 20 Mbps | 2,043 / 7,863 | 2,056 / 7,950 | 15 |
  | phone, 50 Mbps | 1,797 / 5,842 | 1,628 / 5,577 | 6 |
  | phone, 20 Mbps | 2,053 / 7,433 | 2,055 / 7,522 | 6 |

  The first 6 starts at 20 Mbps on a desktop said +9 % for the complete picture; 9 more said +0.2 %. The gains at 50 Mbps are scatter too, not an improvement.
- Read when a constellation is opened: the same 72,528 bytes of data and now 43 KB of code (it was at most 40).

## "How was this computed?"

`DERIVED` in `app/star-bands.js` is the one place: each derived value of the panel (distance, interval, age of the light, temperature, dust, speeds, nearest approach, the Sun seen from there) has a function and its list of inputs. The panel shows the
result of that function; the explanation shows the formula, the same inputs with their sources, and what is assumed. The test reads the inputs back as displayed, computes again, and finds the displayed result within its rounding.
Measured values say "measured, not computed", with the source.

**An error found on the way and corrected:** the panel called the interval of the nearest approach to the Sun "68 %". The data hold the 5 % and 95 % ends (`tools/build-cosmos.mjs`), so it is a 90 % interval. v1 already said 90 %.

## Tools

`match-constellations.mjs`, then `build-constellations.mjs` (data and tables), `run-constellations.mjs --part <look | light | dim | other | flight | ui | panels | phone | reduced | links> [--out cos-v2-16b]`: captures in `tmp/cos-v2-16/captures/`, numbers in `tmp/cos-v2-16/run/`.


## Nearest and farthest star of all 88

Distances in pc with the 68 % interval; "> 300" counts stars whose 1000 / parallax is over 300 pc.

| | Constellation | Stars | Nearest | Farthest | > 300 | Distance poorly known |
|---|---|---|---|---|---|---|
| And | Andromeda | 14 | lam And, 26.1 (26.1 to 26.1) | omi And, 174 (160 to 190) |  |  |
| Ant | Antlia | 4 | iot Ant, 63.2 (63.0 to 63.3) | eps Ant, 213 (211 to 214) |  |  |
| Aps | Apus | 4 | gam Aps, 46.4 (46.3 to 46.5) | del01 Aps, 210 (208 to 212) |  |  |
| Aqr | Aquarius | 11 | Sadachbia, 39.7 (39.3 to 40.2) | Sadalsuud, 179 (176 to 182) |  |  |
| Aql | Aquila | 9 | Altair, 5.1 (5.1 to 5.1) | eta Aql, 285 (280 to 291) |  |  |
| Ara | Ara | 8 | del Ara, 55.6 (54.7 to 56.5) | gam Ara, 341 (331 to 353) | 2 |  |
| Ari | Aries | 6 | Sheratan, 18.0 (17.8 to 18.2) | eps Ari, 121 (120 to 121) |  |  |
| Aur | Auriga | 8 | Capella, 13.1 (13.0 to 13.2) | Almaaz, 1,393 (1,375 to 1,412) | 1 |  |
| Boo | Boötes | 9 | Arcturus, 11.3 (11.2 to 11.3) | Nekkar, 72.1 (71.9 to 72.4) |  |  |
| Cae | Caelum | 3 | alf Cae, 20.3 (20.3 to 20.3) | del Cae, 212 (211 to 213) |  |  |
| Cam | Camelopardalis | 7 | 7 Cam, 108 (107 to 109) | alf Cam, 1,248 (1,174 to 1,333) | 3 |  |
| Cnc | Cancer | 5 | Asellus Australis, 41.4 (41.3 to 41.5) | iot Cnc, 104 (103 to 105) |  |  |
| CVn | Canes Venatici | 2 | Chara, 8.5 (8.5 to 8.5) | Cor Caroli, 32.7 (32.6 to 32.9) |  |  |
| CMa | Canis Major | 12 | Sirius, 2.6 (2.6 to 2.6) | omi02 CMa, 1,056 (971 to 1,157) | 6 |  |
| CMi | Canis Minor | 2 | Procyon, 3.5 (3.5 to 3.5) | Gomeisa, 51.2 (50.7 to 51.8) |  |  |
| Cap | Capricornus | 9 | Deneb Algedi, 11.8 (11.8 to 11.8) | ome Cap, 191 (187 to 196) |  |  |
| Car | Carina | 11 | Miaplacidus, 34.7 (34.6 to 34.8) | ups Car, 407 (394 to 421) | 1 |  |
| Cas | Cassiopeia | 5 | Caph, 16.6 (16.6 to 16.7) | gam Cas, 168 (165 to 172) |  |  |
| Cen | Centaurus | 19 | Rigil Kentaurus, 1.3 (1.3 to 1.3) | lam Cen, 143 (140 to 146) |  |  |
| Cep | Cepheus | 5 | Errai, 13.7 (13.7 to 13.8) | zet Cep, 318 (313 to 324) | 1 |  |
| Cet | Cetus | 13 | Kaffaljidhma, 24.6 (24.5 to 24.7) | del Cet, 225 (222 to 228) |  |  |
| Cha | Chamaeleon | 5 | alf Cha, 19.4 (19.4 to 19.4) | gam Cha, 132 (131 to 133) |  |  |
| Cir | Circinus | 3 | alf Cir, 16.5 (16.5 to 16.5) | gam Cir, 149 (147 to 151) |  |  |
| Col | Columba | 7 | Wazn, 27.2 (27.2 to 27.3) | gam Col, 300 (297 to 303) |  |  |
| Com | Coma Berenices | 3 | bet Com, 9.2 (9.2 to 9.2) | gam Com, 51.2 (51.1 to 51.3) |  |  |
| CrA | Corona Australis | 6 | gam CrA, 17.1 (17.1 to 17.2) | bet CrA, 184 (182 to 186) |  |  |
| CrB | Corona Borealis | 7 | Alphecca, 22.8 (22.6 to 22.9) | tet CrB, 126 (125 to 127) |  |  |
| Crv | Corvus | 5 | Alchiba, 15.0 (15.0 to 15.0) | eps Crv, 95.8 (95.1 to 96.6) |  |  |
| Crt | Crater | 8 | gam Crt, 26.6 (26.6 to 26.6) | eps Crt, 118 (117 to 118) |  |  |
| Cru | Crux | 4 | Gacrux, 27.2 (27.0 to 27.3) | Imai, 104 (101 to 106) |  |  |
| Cyg | Cygnus | 8 | Aljanah, 27.0 (26.3 to 27.8) | Sadr, 560 (502 to 633) | 2 |  |
| Del | Delphinus | 5 | Rotanev, 30.9 (30.5 to 31.4) | Aldulfin, 110 (110 to 111) |  |  |
| Dor | Dorado | 6 | zet Dor, 11.7 (11.7 to 11.7) | bet Dor, 338 (333 to 342) | 1 |  |
| Dra | Draco | 16 | chi Dra, 8.3 (8.2 to 8.4) | HR 3751, 286 (284 to 288) |  |  |
| Equ | Equuleus | 4 | del Equ, 18.5 (18.3 to 18.7) | bet Equ, 98.6 (98.2 to 98.9) |  |  |
| Eri | Eridanus | 31 | Ran, 3.2 (3.2 to 3.2) | nu Eri, 240 (236 to 243) |  |  |
| For | Fornax | 3 | Dalim, 14.0 (14.0 to 14.0) | nu For, 105 (104 to 106) |  |  |
| Gem | Gemini | 18 | Pollux, 10.4 (10.3 to 10.4) | Mekbuda, 376 (369 to 383) | 1 |  |
| Gru | Grus | 9 | Alnair, 31.0 (30.8 to 31.2) | del01 Gru, 104 (103 to 104) |  |  |
| Her | Hercules | 13 | mu Her, 8.3 (8.3 to 8.3) | tet Her, 241 (238 to 243) |  |  |
| Hor | Horologium | 8 | iot Hor, 17.4 (17.4 to 17.4) | HR 868, 256 (251 to 261) |  |  |
| Hya | Hydra | 17 | pi Hya, 32.0 (32.0 to 32.1) | eta Hya, 152 (151 to 153) |  |  |
| Hyi | Hydrus | 4 | bet Hyi, 7.5 (7.5 to 7.5) | gam Hyi, 67.0 (66.6 to 67.4) |  |  |
| Ind | Indus | 6 | eps Ind, 3.6 (3.6 to 3.6) | bet Ind, 180 (178 to 181) |  |  |
| Lac | Lacerta | 9 | alf Lac, 32.0 (31.9 to 32.0) | 4 Lac, 804 (783 to 826) | 3 |  |
| Leo | Leo | 12 | Denebola, 11.0 (10.9 to 11.1) | eta Leo, 484 (470 to 499) | 1 |  |
| LMi | Leo Minor | 3 | 21 LMi, 27.4 (27.3 to 27.4) | bet LMi, 47.2 (46.1 to 48.3) |  |  |
| Lep | Lepus | 6 | eta Lep, 14.9 (14.9 to 14.9) | Arneb, 476 (444 to 511) | 1 |  |
| Lib | Libra | 7 | Zubenelgenubi, 23.2 (23.1 to 23.4) | tau Lib, 124 (120 to 128) |  |  |
| Lup | Lupus | 11 | zet Lup, 34.9 (34.9 to 35.0) | tet Lup, 164 (156 to 173) |  |  |
| Lyn | Lynx | 8 | HR 3579, 16.1 (15.9 to 16.2) | HR 3612, 217 (215 to 218) |  |  |
| Lyr | Lyra | 5 | Vega, 7.7 (7.7 to 7.7) | Sheliak, 296 (292 to 301) |  |  |
| Men | Mensa | 4 | alf Men, 10.2 (10.2 to 10.2) | bet Men, 207 (206 to 208) |  |  |
| Mic | Microscopium | 4 | tet01 Mic, 51.8 (49.7 to 54.0) | gam Mic, 126 (117 to 136) |  |  |
| Mon | Monoceros | 8 | eps Mon, 40.0 (39.7 to 40.3) | 13 Mon, 803 (773 to 836) | 1 |  |
| Mus | Musca | 6 | del Mus, 27.9 (27.6 to 28.2) | gam Mus, 122 (120 to 123) |  |  |
| Nor | Norma | 3 | gam02 Nor, 42.5 (42.4 to 42.6) | eps Nor, 192 (189 to 194) |  |  |
| Oct | Octans | 3 | nu Oct, 22.2 (21.7 to 22.7) | del Oct, 91.0 (90.8 to 91.3) |  |  |
| Oph | Ophiuchus | 8 | Rasalhague, 14.9 (14.7 to 15.1) | zet Oph, 128 (125 to 131) |  |  |
| Ori | Orion | 21 | Tabit, 8.0 (8.0 to 8.0) | chi02 Ori, 2,160 (1,952 to 2,418) | 5 | Alnilam |
| Pav | Pavo | 10 | del Pav, 6.1 (6.1 to 6.1) | lam Pav, 384 (376 to 392) | 1 |  |
| Peg | Pegasus | 9 | Biham, 28.2 (28.1 to 28.4) | Enif, 211 (204 to 219) |  |  |
| Per | Perseus | 8 | Algol, 27.6 (26.5 to 28.7) | Menkib, 332 (321 to 344) | 2 |  |
| Phe | Phoenix | 7 | Ankaa, 24.5 (24.0 to 25.1) | Wurren, 86.8 (85.9 to 87.6) |  | bet Phe |
| Pic | Pictor | 3 | bet Pic, 19.5 (19.5 to 19.5) | gam Pic, 54.9 (54.7 to 55.0) |  |  |
| Psc | Pisces | 17 | iot Psc, 13.6 (13.6 to 13.7) | 19 Psc, 247 (245 to 249) |  |  |
| PsA | Piscis Austrinus | 10 | Fomalhaut, 7.7 (7.7 to 7.7) | eta PsA, 263 (261 to 264) |  |  |
| Pup | Puppis | 9 | Tureis, 19.7 (19.7 to 19.8) | Azmidi, 383 (375 to 391) | 2 |  |
| Pyx | Pyxis | 3 | gam Pyx, 65.2 (65.0 to 65.4) | alf Pyx, 263 (259 to 266) |  |  |
| Ret | Reticulum | 5 | eps Ret, 18.4 (18.4 to 18.4) | del Ret, 164 (164 to 165) |  |  |
| Sge | Sagitta | 4 | gam Sge, 87.7 (87.7 to 87.8) | del Sge, 192 (183 to 202) |  |  |
| Sgr | Sagittarius | 21 | Kaus Borealis, 23.4 (23.3 to 23.4) | ups Sgr, 745 (698 to 800) | 1 |  |
| Sco | Scorpius | 15 | Larawag, 19.5 (19.5 to 19.6) | iot01 Sco, 592 (543 to 649) | 1 |  |
| Scl | Sculptor | 4 | del Scl, 44.2 (44.1 to 44.3) | alf Scl, 220 (218 to 223) |  |  |
| Sct | Scutum | 4 | alf Sct, 57.7 (57.5 to 58.0) | bet Sct, 215 (205 to 227) |  |  |
| Ser | Serpens | 12 | gam Ser, 11.2 (11.2 to 11.2) | Gudja, 112 (111 to 112) |  |  |
| Sex | Sextans | 3 | gam Sex, 85.1 (80.8 to 89.9) | bet Sex, 114 (114 to 115) |  |  |
| Tau | Taurus | 8 | Aldebaran, 20.4 (20.1 to 20.8) | Tianguan, 150 (145 to 155) |  |  |
| Tel | Telescopium | 3 | zet Tel, 37.8 (37.8 to 37.9) | eps Tel, 128 (125 to 130) |  |  |
| Tri | Triangulum | 3 | Mothallah, 19.8 (19.8 to 19.8) | bet Tri, 40.6 (40.4 to 40.9) |  |  |
| TrA | Triangulum Australe | 4 | bet TrA, 12.5 (12.4 to 12.5) | Atria, 120 (118 to 122) |  |  |
| Tuc | Tucana | 6 | zet Tuc, 8.6 (8.6 to 8.6) | eps Tuc, 111 (111 to 111) |  |  |
| UMa | Ursa Major | 19 | Alula Australis, 9.6 (9.4 to 9.8) | Alula Borealis, 126 (125 to 127) |  |  |
| UMi | Ursa Minor | 7 | eta UMi, 29.8 (29.8 to 29.8) | Pherkad, 162 (157 to 167) |  |  |
| Vel | Vela | 11 | psi Vel, 18.4 (18.3 to 18.4) | HR 3426, 607 (594 to 620) | 3 |  |
| Vir | Virgo | 5 | Porrima, 12.0 (11.9 to 12.0) | tet Vir, 114 (113 to 116) |  |  |
| Vol | Volans | 6 | bet Vol, 33.3 (33.2 to 33.3) | del Vol, 212 (211 to 214) |  |  |
| Vul | Vulpecula | 3 | Anser, 91.0 (90.7 to 91.2) | 1 Vul, 231 (229 to 234) |  |  |

## Gaia and Hipparcos more than 3 sigma apart: 172 stars

The difference in units of the two errors combined; parallaxes in mas, the one used in bold.

| Star | HIP | Gaia DR4 | Hipparcos | sigma |
|---|---|---|---|---|
| Iot Gem (HR 2821) | 36046 | **24.34 ± 0.07** | 27.10 ± 0.20 | 13.1 |
| Zet Gru (HR 8747) | 113638 | **19.30 ± 0.41** | 29.96 ± 0.83 | 11.5 |
| gam Mus (HR 4773) | 61199 | **8.23 ± 0.09** | 10.04 ± 0.13 | 11.3 |
| gam Crt (HR 4405) | 55705 | **37.61 ± 0.05** | 39.62 ± 0.20 | 9.8 |
| gam Mic (HR 8039) | 103738 | **7.96 ± 0.60** | 14.24 ± 0.26 | 9.6 |
| Chi Lup (HR 5883) | 77634 | **12.90 ± 0.31** | 16.71 ± 0.27 | 9.3 |
| Zet Lep (HR 1998) | 27288 | **44.72 ± 0.05** | 46.28 ± 0.16 | 9.3 |
| Iot Cep (HR 8694) | 112724 | **27.28 ± 0.05** | 28.29 ± 0.10 | 9.1 |
| The Psc (HR 8916) | 115830 | **19.73 ± 0.03** | 21.96 ± 0.25 | 8.8 |
| gam02 Nor (HR 6072) | 80000 | **23.54 ± 0.05** | 25.33 ± 0.20 | 8.7 |
| Alp Lyn (HR 3705) | 45860 | **14.42 ± 0.09** | 16.06 ± 0.17 | 8.5 |
| Zet Hya (HR 3547) | 43813 | **21.14 ± 0.08** | 19.51 ± 0.18 | 8.3 |
| LMi (HR 4247) | 53229 | **32.52 ± 0.08** | 34.38 ± 0.21 | 8.3 |
| Eps Her (HR 6324) | 83207 | **19.90 ± 0.04** | 21.04 ± 0.14 | 7.9 |
| Chi UMa (HR 4518) | 57399 | **16.45 ± 0.04** | 17.76 ± 0.16 | 7.9 |
| Aljanah (HR 7949) | 102488 | **37.00 ± 1.00** | 44.86 ± 0.12 | 7.8 |
| Gam Mon (HR 2227) | 29651 | **5.03 ± 0.05** | 6.55 ± 0.19 | 7.7 |
| Kap Cen (HR 5576) | 73334 | 2.70 ± 0.54 | **8.51 ± 0.54** | 7.6 |
| bet LMi (HR 4100) | 51233 | -74.41 ± 12.61 | **21.19 ± 0.50** | 7.6 |
| Nu 2CMa (HR 2429) | 31592 | **48.87 ± 0.04** | 50.63 ± 0.23 | 7.5 |
| Del Lup (HR 5695) | 75141 | **8.48 ± 0.34** | 3.69 ± 0.54 | 7.5 |
| Del UMi (HR 6789) | 85822 | **17.88 ± 0.03** | 18.95 ± 0.14 | 7.5 |
| Bet1Tuc (HR 126) | 2484 | **22.64 ± 0.03** | 24.15 ± 0.20 | 7.4 |
| Rho Hya (HR 3492) | 43234 | **10.82 ± 0.06** | 9.21 ± 0.21 | 7.4 |
| Gam Aql (HR 7525) | 97278 | **6.70 ± 0.13** | 8.26 ± 0.17 | 7.2 |
| The Aql (HR 7710) | 99473 | **13.20 ± 0.08** | 11.39 ± 0.24 | 7.1 |
| Iot Sgr (HR 7581) | 98032 | **16.09 ± 0.16** | 17.94 ± 0.21 | 7.1 |
| iot Ant (HR 4273) | 53502 | **15.83 ± 0.03** | 17.16 ± 0.19 | 6.9 |
| gam Sge (HR 7635) | 98337 | **11.40 ± 0.01** | 12.62 ± 0.18 | 6.8 |
| zet Cep (HR 8465) | 109492 | **3.14 ± 0.05** | 3.90 ± 0.10 | 6.7 |
| Kap Oph (HR 6299) | 83000 | **37.09 ± 0.08** | 35.66 ± 0.20 | 6.6 |
| Omi Ser (HR 6581) | 86565 | **20.51 ± 0.05** | 18.83 ± 0.25 | 6.6 |
| Kap Gem (HR 2985) | 37740 | **21.39 ± 0.13** | 23.07 ± 0.22 | 6.6 |
| The Dra (HR 5986) | 78527 | **46.73 ± 0.04** | 47.54 ± 0.12 | 6.5 |
| Del PsA (HR 8720) | 113246 | **19.03 ± 0.05** | 21.16 ± 0.33 | 6.4 |
| The Cap (HR 8075) | 104139 | **22.20 ± 0.17** | 20.11 ± 0.28 | 6.3 |
| Bet Scl (HR 8937) | 116231 | **17.77 ± 0.04** | 18.74 ± 0.15 | 6.2 |
| The Ara (HR 6743) | 88714 | **3.01 ± 0.06** | 4.01 ± 0.15 | 6.2 |
| pi Hya (HR 5287) | 68895 | **31.22 ± 0.07** | 32.30 ± 0.16 | 6.2 |
| Iot CrB (HR 5971) | 78493 | **8.99 ± 0.04** | 10.46 ± 0.24 | 6.1 |
| HR 4050 (HR 4050) | 50371 | **4.32 ± 0.06** | 4.96 ± 0.09 | 6.0 |
| 21 LMi (HR 3974) | 49593 | **36.53 ± 0.05** | 35.41 ± 0.18 | 6.0 |
| Ome Psc (HR 9072) | 118268 | **30.32 ± 0.06** | 31.26 ± 0.15 | 5.8 |
| Tau Gem (HR 2697) | 34693 | **8.68 ± 0.04** | 10.16 ± 0.25 | 5.8 |
| Zet And (HR 215) | 3693 | **18.79 ± 0.07** | 17.24 ± 0.26 | 5.8 |
| Alp Aps (HR 5470) | 72370 | **6.53 ± 0.04** | 7.30 ± 0.13 | 5.7 |
| bet CrA (HR 7259) | 94160 | **5.43 ± 0.05** | 6.88 ± 0.25 | 5.7 |
| Nu And (HR 226) | 3881 | **6.16 ± 0.04** | 5.28 ± 0.15 | 5.6 |
| Alp2Cap (HR 7754) | 100064 | **29.72 ± 0.06** | 30.82 ± 0.19 | 5.5 |
| Zet Vol (HR 3024) | 37504 | **22.44 ± 0.04** | 23.13 ± 0.12 | 5.5 |
| Lam Mus (HR 4520) | 57363 | **23.19 ± 0.30** | 25.65 ± 0.34 | 5.5 |
| Pi Pav (HR 6745) | 88866 | **24.13 ± 0.05** | 25.09 ± 0.17 | 5.5 |
| Kaus Borealis (HR 6913) | 90496 | **42.74 ± 0.10** | 41.72 ± 0.16 | 5.5 |
| Phi Cen (HR 5248) | 68245 | **7.20 ± 0.07** | 6.21 ± 0.17 | 5.5 |
| Sgr (HR 7440) | 96465 | **18.47 ± 0.05** | 17.20 ± 0.23 | 5.4 |
| Bet Her (HR 6148) | 80816 | **19.00 ± 0.58** | 23.44 ± 0.58 | 5.4 |
| Pi 2Peg (HR 8454) | 109410 | **11.45 ± 0.04** | 12.40 ± 0.17 | 5.4 |
| Eta Her (HR 6220) | 81833 | **29.38 ± 0.04** | 30.02 ± 0.11 | 5.4 |
| Del Ind (HR 8368) | 108431 | **21.95 ± 0.73** | 17.34 ± 0.48 | 5.3 |
| Eps Mic (HR 8135) | 105140 | **19.31 ± 0.14** | 17.90 ± 0.23 | 5.3 |
| Eps Mus (HR 4671) | 59929 | **9.83 ± 0.08** | 10.82 ± 0.17 | 5.2 |
| Wazn (HR 2040) | 27628 | **36.71 ± 0.06** | 37.41 ± 0.12 | 5.2 |
| Xi Ser (HR 6561) | 86263 | **32.07 ± 0.09** | 30.98 ± 0.19 | 5.2 |
| Eps CrB (HR 5947) | 78159 | **13.63 ± 0.03** | 14.73 ± 0.21 | 5.2 |
| Lam Dra (HR 4434) | 56211 | **8.97 ± 0.05** | 9.79 ± 0.15 | 5.2 |
| Bet Crv (HR 4786) | 61359 | **21.26 ± 0.13** | 22.39 ± 0.18 | 5.1 |
| Ups Cet (HR 585) | 9347 | **10.16 ± 0.07** | 11.14 ± 0.18 | 5.1 |
| zet Lup (HR 5649) | 74395 | **28.63 ± 0.07** | 27.80 ± 0.15 | 5.1 |
| Iot Car (HR 3699) | 45556 | 3.04 ± 0.22 | **4.26 ± 0.10** | 5.1 |
| Gam Tau (HR 1346) | 20205 | **21.80 ± 0.05** | 20.19 ± 0.32 | 5.0 |
| eps Ind (HR 8387) | 108870 | **274.66 ± 0.03** | 276.06 ± 0.28 | 4.9 |
| del Scl (HR 9016) | 117452 | **22.63 ± 0.05** | 23.73 ± 0.22 | 4.9 |
| Sadachbia (HR 8518) | 110395 | **25.18 ± 0.29** | 19.92 ± 1.04 | 4.9 |
| Sig Leo (HR 4386) | 55434 | **13.62 ± 0.06** | 14.82 ± 0.24 | 4.8 |
| Omi Sgr (HR 7217) | 93683 | **24.14 ± 0.06** | 22.96 ± 0.24 | 4.8 |
| chi02 Ori (HR 2135) | 28716 | **0.46 ± 0.05** | 1.81 ± 0.28 | 4.7 |
| Bet Hya (HR 4552) | 57936 | 7.64 ± 0.11 | **10.53 ± 0.60** | 4.7 |
| Errai (HR 8974) | 116727 | **72.81 ± 0.09** | 70.91 ± 0.40 | 4.6 |
| Eps TrA (HR 5771) | 76440 | **15.32 ± 0.03** | 16.17 ± 0.18 | 4.6 |
| Zet Per (HR 1203) | 18246 | **3.29 ± 0.13** | 4.34 ± 0.19 | 4.6 |
| Bet Cir (HR 5670) | 74824 | **33.61 ± 0.04** | 32.73 ± 0.19 | 4.5 |
| Sig And (HR 68) | 1473 | **23.23 ± 0.04** | 24.20 ± 0.21 | 4.5 |
| Ome Car (HR 4037) | 50099 | **9.08 ± 0.05** | 9.54 ± 0.09 | 4.4 |
| Eta Ser (HR 6869) | 89962 | **53.03 ± 0.09** | 53.93 ± 0.18 | 4.4 |
| Bet Hor (HR 909) | 13884 | **10.21 ± 0.05** | 11.07 ± 0.19 | 4.4 |
| Iot Aqr (HR 8418) | 109139 | **17.53 ± 0.12** | 18.62 ± 0.22 | 4.4 |
| Psc (HR 8878) | 115227 | **9.29 ± 0.03** | 7.54 ± 0.40 | 4.4 |
| Eta Cyg (HR 7615) | 98110 | **23.50 ± 0.03** | 24.17 ± 0.15 | 4.4 |
| Nu Hya (HR 4232) | 52943 | **23.75 ± 0.08** | 22.69 ± 0.23 | 4.4 |
| Mothallah (HR 544) | 8796 | **50.45 ± 0.07** | 51.50 ± 0.23 | 4.3 |
| Del Vir (HR 4910) | 63090 | **17.52 ± 0.11** | 16.44 ± 0.22 | 4.3 |
| Mu Ind (HR 8055) | 104085 | **7.70 ± 0.02** | 8.92 ± 0.28 | 4.3 |
| Xi Gem (HR 2484) | 32362 | **54.67 ± 0.08** | 55.56 ± 0.19 | 4.3 |
| Bet Pyx (HR 3438) | 42515 | **8.66 ± 0.04** | 7.84 ± 0.19 | 4.2 |
| gam Aps (HR 6102) | 81065 | **21.56 ± 0.04** | 20.87 ± 0.16 | 4.2 |
| Gam Tri (HR 664) | 10670 | **27.96 ± 0.06** | 29.04 ± 0.25 | 4.2 |
| Nekkar (HR 5602) | 73555 | **13.86 ± 0.05** | 14.48 ± 0.14 | 4.2 |
| Iot Eri (HR 794) | 12486 | **22.41 ± 0.04** | 21.65 ± 0.18 | 4.2 |
| Eps CrA (HR 7152) | 93174 | **31.76 ± 0.04** | 33.13 ± 0.33 | 4.1 |
| iot01 Sco (HR 6615) | 87073 | 0.97 ± 0.09 | **1.69 ± 0.15** | 4.1 |
| eta Hya (HR 3454) | 42799 | **6.56 ± 0.05** | 5.56 ± 0.24 | 4.1 |
| alf Sct (HR 6973) | 91117 | **17.32 ± 0.06** | 16.38 ± 0.22 | 4.1 |
| Iot PsA (HR 8305) | 107380 | **15.25 ± 0.05** | 15.97 ± 0.17 | 4.1 |
| Mu Hya (HR 4094) | 51069 | **13.16 ± 0.05** | 13.93 ± 0.18 | 4.1 |
| Sig Sco (HR 6084) | 80112 | **7.48 ± 0.33** | 4.68 ± 0.60 | 4.1 |
| Mu Cen (HR 5193) | 67472 | **7.16 ± 0.07** | 6.45 ± 0.16 | 4.1 |
| Del Sgr (HR 6859) | 89931 | **8.65 ± 0.01** | 9.38 ± 0.18 | 4.1 |
| Bet Lib (HR 5685) | 74785 | 15.11 ± 0.60 | **17.62 ± 0.16** | 4.0 |
| Omi Tau (HR 1030) | 15900 | **15.02 ± 0.37** | 11.21 ± 0.87 | 4.0 |
| alf Lac (HR 8585) | 111169 | **31.28 ± 0.04** | 31.79 ± 0.12 | 4.0 |
| Eps Lup (HR 5708) | 75264 | 2.75 ± 0.57 | **6.37 ± 0.70** | 4.0 |
| Del Dra (HR 7310) | 94376 | **33.02 ± 0.06** | 33.48 ± 0.10 | 4.0 |
| zet Oph (HR 6175) | 81377 | **7.81 ± 0.19** | 8.91 ± 0.20 | 4.0 |
| del01 Gru (HR 8556) | 110997 | **9.65 ± 0.05** | 10.54 ± 0.22 | 4.0 |
| Alp Hor (HR 1326) | 19747 | **27.86 ± 0.04** | 28.36 ± 0.12 | 4.0 |
| Del Eri (HR 1136) | 17378 | **109.71 ± 0.06** | 110.61 ± 0.22 | 3.9 |
| Omi Leo (HR 3852) | 47508 | **24.11 ± 0.08** | 25.03 ± 0.22 | 3.9 |
| Alp Dra (HR 5291) | 68756 | **11.57 ± 0.12** | 10.76 ± 0.17 | 3.9 |
| The Crt (HR 4468) | 56633 | **9.95 ± 0.37** | 11.63 ± 0.23 | 3.9 |
| The Car (HR 4199) | 52419 | **5.47 ± 0.38** | 7.16 ± 0.21 | 3.9 |
| Zet Leo (HR 4031) | 50335 | **12.80 ± 0.14** | 11.90 ± 0.18 | 3.9 |
| Gam Men (HR 1953) | 25918 | **28.56 ± 0.34** | 31.89 ± 0.81 | 3.8 |
| Eta Cet (HR 334) | 5364 | **26.93 ± 0.08** | 26.32 ± 0.14 | 3.8 |
| Tau Her (HR 6092) | 79992 | **10.17 ± 0.04** | 10.61 ± 0.11 | 3.8 |
| Aldulfin (HR 7852) | 101421 | **9.05 ± 0.05** | 9.87 ± 0.21 | 3.8 |
| Alp Ser (HR 5854) | 77070 | **44.99 ± 0.14** | 44.10 ± 0.19 | 3.8 |
| Zet CrA (HR 7188) | 93542 | **17.95 ± 0.05** | 16.89 ± 0.28 | 3.7 |
| Ome Eri (HR 1560) | 22701 | **14.80 ± 0.05** | 13.88 ± 0.24 | 3.7 |
| Omi UMa (HR 3323) | 41704 | **17.58 ± 0.06** | 18.21 ± 0.16 | 3.7 |
| Ori (HR 1638) | 23607 | **8.02 ± 0.05** | 8.93 ± 0.24 | 3.7 |
| Kap Ori (HR 2004) | 27366 | **3.69 ± 0.29** | 5.04 ± 0.22 | 3.7 |
| The1Sgr (HR 7623) | 98412 | **5.49 ± 0.05** | 6.29 ± 0.21 | 3.7 |
| Alp Mus (HR 4798) | 61585 | 9.65 ± 0.15 | **10.34 ± 0.11** | 3.7 |
| Del Aql (HR 7377) | 95501 | 77.39 ± 3.40 | **64.41 ± 1.00** | 3.7 |
| Tau5Eri (HR 1088) | 16611 | **10.34 ± 0.04** | 11.12 ± 0.21 | 3.7 |
| Zet Peg (HR 8634) | 112029 | **15.22 ± 0.07** | 15.96 ± 0.19 | 3.7 |
| Gam Phe (HR 429) | 6867 | **12.51 ± 0.21** | 13.96 ± 0.34 | 3.6 |
| Tureis (HR 3185) | 39757 | **50.70 ± 0.08** | 51.33 ± 0.15 | 3.6 |
| del Cet (HR 779) | 12387 | **4.44 ± 0.06** | 5.02 ± 0.15 | 3.6 |
| Zet Cap (HR 8204) | 105881 | **7.38 ± 0.22** | 8.46 ± 0.21 | 3.6 |
| Bet Cnc (HR 3249) | 40526 | **10.02 ± 0.07** | 10.75 ± 0.19 | 3.6 |
| Eta Nor (HR 5962) | 78639 | **13.96 ± 0.04** | 14.86 ± 0.25 | 3.6 |
| Del Mon (HR 2714) | 34769 | **7.86 ± 0.06** | 8.49 ± 0.17 | 3.5 |
| Del Cas (HR 403) | 6686 | **33.47 ± 0.13** | 32.81 ± 0.14 | 3.5 |
| Gam Cnc (HR 3449) | 42806 | **18.75 ± 0.05** | 18.00 ± 0.21 | 3.5 |
| Gam UMa (HR 4554) | 58001 | **37.55 ± 0.26** | 39.21 ± 0.40 | 3.5 |
| Del Ori (HR 1852) | 25930 | 12.97 ± 2.30 | **4.71 ± 0.58** | 3.5 |
| del Ara (HR 6500) | 85727 | **18.00 ± 0.28** | 16.48 ± 0.34 | 3.4 |
| Gam Cam (HR 1148) | 17959 | **8.46 ± 0.03** | 9.09 ± 0.18 | 3.4 |
| Eta Dra (HR 6132) | 80331 | **35.86 ± 0.09** | 35.42 ± 0.09 | 3.4 |
| Phi Psc (HR 360) | 5742 | **8.33 ± 0.04** | 7.31 ± 0.30 | 3.4 |
| Del Per (HR 1122) | 17358 | **8.06 ± 0.22** | 6.32 ± 0.47 | 3.4 |
| Aql (HR 7193) | 93429 | **21.88 ± 0.04** | 22.66 ± 0.23 | 3.3 |
| Asellus Australis (HR 3461) | 42911 | **24.16 ± 0.06** | 24.98 ± 0.24 | 3.3 |
| nu Eri (HR 1463) | 21444 | **4.17 ± 0.06** | 4.83 ± 0.19 | 3.3 |
| HR 2554 (HR 2554) | 32761 | **5.34 ± 0.08** | 5.99 ± 0.18 | 3.3 |
| Mu Cet (HR 813) | 12828 | **35.46 ± 0.97** | 38.80 ± 0.32 | 3.3 |
| Kap Psc (HR 8911) | 115738 | **20.29 ± 0.04** | 21.25 ± 0.29 | 3.3 |
| eps Nor (HR 6115) | 80582 | **5.21 ± 0.06** | 6.15 ± 0.28 | 3.3 |
| bet Men (HR 1677) | 23467 | **4.83 ± 0.02** | 4.11 ± 0.22 | 3.3 |
| Mu UMa (HR 4069) | 50801 | **12.18 ± 0.28** | 14.16 ± 0.54 | 3.2 |
| Eps Hyi (HR 806) | 12394 | **21.17 ± 0.03** | 21.48 ± 0.09 | 3.2 |
| Bet PsA (HR 8576) | 111188 | **22.14 ± 0.06** | 22.84 ± 0.21 | 3.2 |
| HR 2102 (HR 2102) | 27890 | **36.22 ± 0.07** | 38.10 ± 0.58 | 3.2 |
| Eps Leo (HR 3873) | 47908 | **13.79 ± 0.10** | 13.22 ± 0.15 | 3.2 |
| bet Hyi (HR 98) | 2021 | **133.66 ± 0.07** | 134.07 ± 0.11 | 3.2 |
| Eta Sco (HR 6380) | 84143 | **44.93 ± 0.06** | 44.39 ± 0.16 | 3.2 |
| tet Lup (HR 5987) | 78918 | **6.09 ± 0.32** | 7.87 ± 0.47 | 3.1 |
| Arneb (HR 1865) | 25985 | **2.10 ± 0.15** | 1.47 ± 0.14 | 3.1 |
| Lac (HR 8523) | 110351 | **5.43 ± 0.03** | 5.88 ± 0.14 | 3.1 |
| Kap Col (HR 2256) | 29807 | **17.37 ± 0.03** | 17.87 ± 0.16 | 3.1 |
| iot Hor (HR 810) | 12653 | **57.58 ± 0.02** | 58.25 ± 0.22 | 3.1 |

## Double and multiple stars: 206

Marked by Hipparcos (more than one component, or a flag C, G, O, V or X). The parallax of such a star can be off by more than its error.

Alp And (HR 15), Eps Phe (HR 25), Gam Peg (HR 39), Ankaa (HR 99), Eta Phe (HR 191), Mu And (HR 269), Bet Phe (HR 322), Wurren (HR 338), Gam Phe (HR 429), Eta Psc (HR 437), Alp Eri (HR 472), Zet Cet (HR 539), Gam2Ari (HR 546), Sheratan (HR 553), Chi Eri (HR 566), Alp Hyi (HR 591), Alp Psc (HR 596, pair), Gam1And (HR 603), bet Tri (HR 622), Xi 2Cet (HR 718), Eta Hor (HR 778), HR 789 (HR 789), Kaffaljidhma (HR 804), Tau1Eri (HR 818), HR 868 (HR 868), eps Ari (HR 888, pair), The2Eri (HR 898, pair), Gam Per (HR 915), Algol (HR 936), Dalim (HR 963), Tau4Eri (HR 1003), Omi Tau (HR 1030), HR 1035 (HR 1035), HR 1106 (HR 1106), Del Per (HR 1122), Bet Ret (HR 1175), HR 1190 (HR 1190, pair), Del Hor (HR 1302), Alp Dor (HR 1465), 7 Cam (HR 1568), Almaaz (HR 1605), Zet Aur (HR 1612), Ori (HR 1676), Capella (HR 1708), Del Ori (HR 1852), Lam Ori (HR 1879), Tianguan (HR 1910), bet Dor (HR 1922), Zet Ori (HR 1948), Gam Men (HR 1953), Alp Ori (HR 2061), Bet Aur (HR 2088), HR 2102 (HR 2102), Mu Ori (HR 2124), Gem (HR 2134), Eta Gem (HR 2216), Lyn (HR 2238), Del Col (HR 2296), eps Mon (HR 2298), Bet Mon (HR 2356), Gam Gem (HR 2421), Sirius (HR 2491), Mon (HR 2506), Alp Pic (HR 2550), Tau Pup (HR 2553), HR 2554 (HR 2554), Gam2Vol (HR 2736), Pi Pup (HR 2773), Del Gem (HR 2777), Sig Pup (HR 2878), Alp Gem (HR 2890, pair), Ups Gem (HR 2905), HR 2922 (HR 2922), Procyon (HR 2943), HR 2948 (HR 2948), Chi Car (HR 3117), Eps Vol (HR 3223), Bet Cnc (HR 3249), Eps Car (HR 3307), iot Cnc (HR 3475), Eps Hya (HR 3482), Del Vel (HR 3485), Alp Cnc (HR 3572), HR 3579 (HR 3579), Kap UMa (HR 3594), The Hya (HR 3665), Lyn (HR 3690), psi Vel (HR 3786), The Ant (HR 3871), ups Car (HR 3890), gam Sex (HR 3909), Alp Sex (HR 3981), Lam Hya (HR 3994), Lam UMa (HR 4033), Gam2Leo (HR 4058, pair), bet LMi (HR 4100), HR 4167 (HR 4167), The Car (HR 4199), Mu Vel (HR 4216), Del1Cha (HR 4231), Alp UMa (HR 4301), Bet Crt (HR 4343), Pi Cen (HR 4390), Iot Leo (HR 4399), Zet Crt (HR 4514), Lam Mus (HR 4520), Bet Hya (HR 4552), Del Cen (HR 4621), Rho Cen (HR 4638), Alp1Cru (HR 4730), Gam Cen (HR 4819), Porrima (HR 4826, pair), Bet Mus (HR 4844), Bet Cru (HR 4853), Cor Caroli (HR 4915), del Mus (HR 4923), tet Vir (HR 4963), Alp Com (HR 4968), Zet UMa (HR 5054), Eps Cen (HR 5132), Bet Cen (HR 5267), Alp Dra (HR 5291), Kap2Boo (HR 5329), Arcturus (HR 5340), Rigil Kentaurus (HR 5459), Eps Boo (HR 5506, pair), Kap Cen (HR 5576), Kap1Lup (HR 5646), Del Lup (HR 5695), gam Cir (HR 5704), Eps Lup (HR 5708), Bet CrB (HR 5747), Gam Lup (HR 5776), tet CrB (HR 5778), Del Ser (HR 5788), Alphecca (HR 5793), tau Lib (HR 5812), Gam CrB (HR 5849), Mu Ser (HR 5881), Del Sco (HR 5953), Bet2Sco (HR 5985), tet Lup (HR 5987), Sig Sco (HR 6084), Alp Sco (HR 6134), Bet Her (HR 6148), Lam Oph (HR 6149), Zet Her (HR 6212), Mu 1Sco (HR 6247), Eps UMi (HR 6322), Eta Oph (HR 6378), Zet Dra (HR 6396), del Ara (HR 6500), The Sco (HR 6553), Rasalhague (HR 6556), Psi1Dra (HR 6636), Xi Pav (HR 6855), Zet Sct (HR 6884), chi Dra (HR 6927), bet Sct (HR 7063), The2Ser (HR 7142), Xi 2Sgr (HR 7150), Zet Sgr (HR 7194), gam CrA (HR 7226), Tau Sgr (HR 7234), Bet1Sgr (HR 7337), Del Aql (HR 7377), Bet1Cyg (HR 7417), Del Cyg (HR 7528), del Sge (HR 7536), Eps Dra (HR 7582), Vul (HR 7592), The Aql (HR 7710), Bet Cap (HR 7776), Rotanev (HR 7882), Alp Del (HR 7906), Gam2Del (HR 7948), Gam Equ (HR 8097), Zet Cyg (HR 8115), del Equ (HR 8123), The Ind (HR 8140), tet01 Mic (HR 8151), nu Oct (HR 8254), Gam Cap (HR 8278), Gam Gru (HR 8353), Del Ind (HR 8368), eta PsA (HR 8386), Mu PsA (HR 8431), Biham (HR 8450), HR 8485 (HR 8485), Alp Tuc (HR 8502), Sadachbia (HR 8518), Del Tuc (HR 8540), Eps PsA (HR 8628), Bet Oct (HR 8630), Eta Peg (HR 8650), Gam PsA (HR 8695), Lam Aqr (HR 8698), Del Aqr (HR 8709), Fomalhaut (HR 8728), Zet Gru (HR 8747), omi And (HR 8762), The Gru (HR 8787), Iot Gru (HR 8820), Phi Aqr (HR 8834), Gam Tuc (HR 8848), Errai (HR 8974).

## Without a Gaia DR4 number in the published lists: 90

Alp And (HR 15), Bet Cet (HR 188), gam Cas (HR 264), Bet Phe (HR 322), Bet And (HR 337), Alp UMi (HR 424), Alp Eri (HR 472), Sheratan (HR 553), Alp Psc (HR 596), Gam1And (HR 603), Alp Ari (HR 617), Alp Cet (HR 911), Algol (HR 936), Alp Per (HR 1017), HR 1190 (HR 1190), Aldebaran (HR 1457), Capella (HR 1708), Bet Ori (HR 1713), Gam Ori (HR 1790), Bet Tau (HR 1791), Bet Lep (HR 1829), Eps Ori (HR 1903), Zet Ori (HR 1948), Alp Ori (HR 2061), Bet Aur (HR 2088), The Aur (HR 2095), Mu Ori (HR 2124), Gem (HR 2134), Bet CMa (HR 2294), Alp Car (HR 2326), Gam Gem (HR 2421), Sirius (HR 2491), Eps CMa (HR 2618), Del CMa (HR 2693), Alp Gem (HR 2890), Procyon (HR 2943), Pollux (HR 2990), Eps Car (HR 3307), Eps Hya (HR 3482), Del Vel (HR 3485), Lam Vel (HR 3634), Miaplacidus (HR 3685), Alp Hya (HR 3748), gam Sex (HR 3909), Alp Sex (HR 3981), Alp Leo (HR 3982), Gam2Leo (HR 4058), HR 4167 (HR 4167), Alp UMa (HR 4301), Iot Leo (HR 4399), Denebola (HR 4534), Gam Crv (HR 4662), Alp1Cru (HR 4730), Gacrux (HR 4763), Bet Cru (HR 4853), Alp Com (HR 4968), Alp Vir (HR 5056), Eps Cen (HR 5132), Zet Cen (HR 5231), Bet Cen (HR 5267), The Cen (HR 5288), Arcturus (HR 5340), Eta Cen (HR 5440), Rigil Kentaurus (HR 5459), Bet UMi (HR 5563), Gam Lup (HR 5776), Mu Ser (HR 5881), Del Sco (HR 5953), Alp Sco (HR 6134), Lam Oph (HR 6149), Zet Her (HR 6212), Atria (HR 6217), Ups Sco (HR 6508), Lam Sco (HR 6527), The Sco (HR 6553), Gam Dra (HR 6705), Eps Sgr (HR 6879), Vega (HR 7001), Sig Sgr (HR 7121), Zet Sgr (HR 7194), Altair (HR 7557), Alp Pav (HR 7790), Rotanev (HR 7882), Alp Cyg (HR 7924), Enif (HR 8308), The PsA (HR 8326), Alnair (HR 8425), Bet Gru (HR 8636), Fomalhaut (HR 8728), Bet Peg (HR 8775).

## Matched by place, for the light only: 22

These stars have no published link to Gaia. To move their light out of the background the page has to know which of its bright points they are. That was found by place and brightness, and is used for nothing else: no distance comes from it.

Alp And (HR 15, 0.08"), Gam Cas (HR 264, 0.02"), Bet Phe (HR 322, 1.16"), Alp UMi (HR 424, 0.13"), Alp Per (HR 1017, 0.03"),  (HR 1190, 0.09"), Bet Lep (HR 1829, 0.03"), Bet CMa (HR 2294, 0.03"), Del CMa (HR 2693, 0.01"), Del Vel (HR 3485, 0.68"), Gam Sex (HR 3909, 0.16"),  (HR 4167, 0.46"), Eps Cen (HR 5132, 0.37"), Zet Cen (HR 5231, 0.02"), Gam Lup (HR 5776, 0.87"), Mu Ser (HR 5881, 0.49"), Lam Oph (HR 6149, 0.11"), Zet Her (HR 6212, 1.65"), Alp TrA (HR 6217, 0.03"), Ups Sco (HR 6508, 0.06"), Sig Sgr (HR 7121, 0.04"), Eps Peg (HR 8308, 0.04").
