# Living Cosmos v2: the physical light and the cinematic look (COS-V2-12, 12b)

Measured on 2026-12-27. Local only: Living Cosmos v2 is not linked and not deployed. Engine: `src/cosmos-v2/engine/light.js` (pure: every
formula below), `star-flux.js` (the shader of a star), `hdr.js` (the HDR image and its conversion), `lod.js`, `background.js`. Tools:
`tools/cosmos-v2/build-flux-light.mjs`, `tools/cosmos-v2/run-light.mjs` (the evidence, one part at a time). Tests:
`tests/cos-v2-12-light.test.js`. Data and evidence: `tmp/cos-v2-12/` (not versioned).

## The light

Until COS-V2-11 a star's light was l = 10^(-0.26 (G - 5.2)) = flux^0.65, compressed star by star and then added. Sums of compressed values
are not light: a star of G 18 was drawn about 60 times too bright against one of G 5.2. Now:

- A star gives **flux = 10^(-0.4 (G - 5.2))**, G its apparent magnitude at the camera with its dust. Stars, summed light and background are
  added linearly in one HDR image; the screen values are computed once, from the finished image.
- Colours are scaled to luminance 1 (Rec. 709 weights), so the luminance of the image adds up to the G flux. Luminance stands for the G
  band: an approximation.
- Share of the background from the Sun with 100 pc on: 86.2 % of the light in the image, as in the data (COS-V2-11: 86 % of the flux, 95 %
  of the light on the screen).

**Summed light of the cubes.** The packs hold only sums of l, l^1.5 and l^2, from which the sum of the fluxes cannot be had. It is made
from the same stars into one file, `flux-light.bin`: **2.84 MB**, loaded whole. The compressed sums in the packs (11.35 MB of 81.2 MB) are
no longer asked for in the physical light. The packs are unchanged: the lab probe still draws those sums.

**Background.** From the flux of the COS-V2-11 harvest; nothing was downloaded. A texel takes the cell of its centre: the
map of the whole sky holds the flux of its cells within 0.004 %.

**HDR format.** Half floats. Stored as they are, they lose faint light: a lone star of G 20 kept 48 % of its light, G 18 93 %. The numbers
are therefore stored times a power of 2 near 4 x the exposure (`storeScale`), divided out wherever the image is read: G 18 keeps 99.8 %,
G 19 99.6 %, G 20 98.3 %. `?hdr=float` uses 32 bits (G 20: 100.1 %) at about twice the frame time with every tier on. Half floats end at
65,504: at a scale of 256 the core of a star brighter than G -2.3 at the camera is cut in the HDR image (it is white on the screen long before).

## The dust

Until COS-V2-11 the dust was weakened by the same exponent: transmission 10^(-0.26 A_G). Now it is 10^(-0.4 A_G) for the stars and the
summed light. The compute pass stores A_G itself, so it needed no change.

| A_G | before | now |
| --- | --- | --- |
| 0.5 mag | 74.1 % | 63.1 % |
| 1 mag | 55.0 % | 39.8 % |
| 2 mag | 30.2 % | 15.8 % |

**A defect found on the way (COS-V2-09b to 11).** three.js uploads a new buffer whole but keeps the upload ranges asked for it. When more
stars arrived (after the first move of the camera), the ranges of the first load were written again with the grid's Sun line at 0, which
only the GPU had computed. About 1.9 million stars then got the dust of the camera's line on top of the dust already in their magnitude:
1.4 mag too much for one of the stars measured near the Sun. Fixed for the physical light, and in COS-V2-12b for the
lab probe too (`docs/cosmos-dust-validation.md`, last section: what it touched).

## The profile of a star

The Moffat function: I(r) = (β - 1)/(π α²) [1 + (r/α)²]^-β, FWHM = 2 α √(2^(1/β) - 1).

- Moffat, A. F. J., 1969, A&A 3, 455 (the function).
- Trujillo, Aguerri, Cepa, Gutiérrez, 2001, MNRAS 328, 977 (astro-ph/0109067): eq. 1 (the form used), β = 2.5 as the default of IRAF,
  2.5 < β < 4 typical of real images (they cite Saglia et al. 1993).

β = 2.5: a telescope's image through air, with the widest wings of the usual range. There is no cap, no drawn halo and no minimum light:
the glow of a bright star is the wings. Approximations: the FWHM is a choice of the display (1.8 CSS px), not an angle on the sky; the
profile is the same in every colour, without diffraction spikes; it is cut where it falls below 3e-4 of white (2 to 256 px), lowered
by its value there and scaled to hold exactly the flux. Sampled on pixels the sum is within 0.6 %. An uncertain distance widens
the profile and keeps its flux.

## The exposure and the curve

Reinhard, Stark, Shirley, Ferwerda, 2002, *Photographic Tone Reproduction for Digital Images* (SIGGRAPH; UUCS-02-001):

- **Adaptive**: exposure = 0.045 x 2^EV / (log-average luminance of the view). 0.045 is their value for the darkest scenes. After a change
  of view the exposure arrives with a time constant of 0.7 s. The slider sets EV from -4 to +4.
- **Curve**: L/(1 + L) on the largest channel, the other two scaled by the same factor: the hue stays and no channel is cut. Then sRGB.

No flux is adjusted. Nothing darkens the edges of the image.

## The cinematic look (COS-V2-12b)

Off at the start (button, or `?light=cinematic`). Made from the same HDR image, on the light already exposed; the star data and the star
panel do not change. The first version (COS-V2-12: brightness compressed, a blur of the whole image, more contrast in the dust) flattened
the image and is gone. In this order:

| Step | Value |
| --- | --- |
| 1. glow, only from pixels above a threshold | threshold 3 (1 = the light the curve shows as half white); 3 gaussians of sigma 6, 20 and 56 px on a screen 1080 px high, scaled with its height; weights 0.5 / 0.3 / 0.2; strength 0.5 |
| 2. exposure | -0.7 EV |
| 3. contrast around the exposure key (0.045) | L' = L (L / 0.045)^0.35, the same factor on every channel |
| 4. saturation | x1.2 |
| 5. curve | that of the physical image |

One value was added to those asked for: **a pixel gives at most 100 to the glow**, reached softly. An 8-bit capture, on which the values
were chosen, cannot hold more than about 250, while the HDR core of a star like Antares holds far more. Without the limit there is still no disc, but the halo of Antares is
nearly twice as wide (luminance 0.33 instead of 0.19 at 10 px, 0.06 instead of 0.03 at 20 px).

The label comes from the values in use: `CINEMATIC: contrast x1.35, exposure -0.7 EV, glow on the brightest stars, saturation x1.2`.

**Contrast of the finished image** (luminance p99 / p10, 1920 x 1080, the texts not counted):

| View | physical | cinematic |
| --- | --- | --- |
| start view of v1 (158 pc from the Sun), 100 pc | 19.8 | **59.3** |
| towards the galactic centre (158 pc from the Sun), 100 pc | 17.4 | **50.4** |
| start view, every tier | 15.5 | **42.7** |

**No disc around Antares**: its luminance falls steadily (0.55 in the middle, 0.46 at 5 px, 0.19 at 10 px, 0.03 at 20 px, then the sky), without a flat part and an edge.

## Checks on the HDR image, before the exposure and the curve

| Check | WebGPU | WebGL2 |
| --- | --- | --- |
| (a) ratio of two lone stars against the ratio of their fluxes, G 2 to 19, worst pair | 0.81 % | 0.81 % |
| (a) with G 20 | 2.1 % (32 bits: 0.73 %) | 2.2 % |
| (b) background / stars against the data, 7 combinations of tiers, worst | 0.96 % | 0.97 % |
| (c) light of the whole sky from the Sun, 8 combinations, worst change | 0.18 % | 0.18 % |
| (d) level of detail on against off (4 views, up to 6.35 million stars), worst | 0.08 % | 0.09 % |
| (d) the same with only 300,000 stars one by one, worst | 0.10 % | 0.12 % |

The 0.96 % of (b) is 100 pc alone and comes from the star data, not from the drawing: the stars drawn give the sum of their own magnitudes within
0.04 %, but the tiles keep M_G in steps of 0.1 mag and a few very bright stars weigh most.

The rows above were measured again on the code of COS-V2-12b (`tmp/cos-v2-12b/run/`), with the same results within 0.02 %, except (d): its start view is now
farther away (below), so its worst is 0.15 % (WebGPU) and 0.16 % (WebGL2), and 0.18 % and 0.21 % with 300,000 stars.

## `?light=legacy` is gone (COS-V2-12b)

Removed with it: its styles and `#cv2Fog`, the compressed columns of the background (14.48 MB, `docs/cosmos-v2-background.md`), the functions of
that light in `background.js`, the dust column of the old cinematic look. The compressed sums **in the packs of the tiers stay** (11.35 MB of 81.2 MB): the lab probe still draws
them (its light is now called `compressed` in the code). So nothing is saved in the packs until the probe is retired.

## The view when a tier is switched on (COS-V2-12b)

- The camera goes back in 1.4 s until the whole sphere of the largest tier fits, its edge at 85 % of the half height (of the half width on a tall screen): 450, 901 and 1351 pc from the Sun on a 16:9 screen. The page starts in the same way (450 pc; until now 322 pc, which cut the sphere above and below).
- If the visitor has moved the camera it stays, and the button "See the whole sphere" (since COS-V2-23 "See it from outside", in the menu "Explore") is offered. With `prefers-reduced-motion` the camera is there at once.

**Can the sphere be seen against the background?** Measured on the captures, inside the circle against a ring just outside it:

| Tiers | Mean luminance (physical / cinematic) | Points of light per 10,000 px, inside / outside (physical) | To the eye |
| --- | --- | --- | --- |
| 100 | x1.29 / x1.38 | 206 / 67 | a denser patch, its edge is lost in the background |
| 100+200 | x1.61 / x1.83 | 275 / 54 | a ball, soft edge |
| 100+200+300 | x1.89 / x2.26 | 395 / 47 | a clear ball with an edge |

The edge is weak because the stars thin out towards it and the background is as bright as they are. A way out that invents no light (**not applied**): a thin outline of
the sphere, drawn as an annotation like the distance rings, named in the legend. Or a button that dims only the background, with a label that says so, like the cinematic one.

## The number of stars follows the frame time (COS-V2-12b)

`engine/star-budget.js`. The frames of a still view are timed, 12 at a time. If the slow ones pass 15.2 ms, 10 % fewer stars are drawn one by one; under 11 ms, 10 % more. After going
down it does not go up again in the same view, so it cannot pump. One step changes no pixel by more than 3 of 255. The rest of the stars are drawn as summed light.

**The least number: 300,000.** In the view of every tier the light differs by 0.18 % from every star drawn one by one, and no star within 25 pc is summed. Most of that is the reference: with 32-bit numbers the difference is 0.02 %, because in half floats 6.35 million very faint
stars lose a little light one by one. On WebGL2 the same comparison gives 0.21 % at 300,000 (0.20 % at 600,000).

WebGPU, 1920 x 1080, median / p95 in ms. "COS-V2-12" was measured from the old, nearer start view; "fixed" is 1.5 million stars in the new view.

| Tiers | Light | COS-V2-12, still | fixed, still | **adaptive, still** | adaptive, moving | Stars one by one |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | physical | 9.0 / 10.5 | 8.9 / 10.5 | 8.6 / 10.1 | 9.0 / 10.5 | 943,186 |
| 100 | cinematic | 9.4 / 10.7 | 9.1 / 11.6 | 8.9 / 10.6 | 9.2 / 10.9 | 943,186 |
| 100-200 | physical | 15.0 / 17.0 | 13.9 / 16.0 | 13.9 / 15.7 | 15.6 / 17.7 | 3,075,662 |
| 100-200 | cinematic | 15.1 / 16.9 | 14.2 / 16.4 | 14.3 / 16.2 | 15.8 / 18.2 | 3,075,662 |
| 100-200-300 | physical | 19.6 / 21.6 | 17.2 / 19.5 | 13.9 / 15.8 | 18.0 / 20.0 | 300,000 |
| 100-200-300 | cinematic | 20.2 / 22.3 | 17.8 / 19.5 | 14.0 / 15.8 | 17.9 / 19.3 | 300,000 |

- **p95 under 16.7 ms with the camera still: met** for every combination. While the camera moves with every tier on it is not (about 20 ms).
  *Since COS-V2-15:* met on WebGPU while the camera moves at 300 pc too, with fewer stars drawn one by one as long as it moves: `docs/cosmos-v2-loading.md`.
- 100+200 cannot shrink: the cubes cut by the edge at 200 pc must be drawn whole (3.08 million stars). It fits, without room to spare.
- Part of the gain: the GPU timers of three.js were always on; now only with `?times=1`. With them, every tier: 21.3 / 24.6 (fixed).

**Where the time goes** (every tier, adaptive, physical, timers on; a part is what the frame gains without it):

| Part | Frame | of it on the GPU |
| --- | --- | --- |
| stars and summed light | about 9 ms | 2.5 ms |
| the background (map and 474,785 bright points) | about 4 ms | 1.1 ms |
| conversion for the screen | about 1 ms (cinematic, with the glow: about 2 ms) | 0.3 ms (at 100 and 100+200 pc) |
| dust, camera still | not measurable (below 1 ms) | 0 |

The stars cost mostly in JavaScript and in the browser, not on the GPU: every cube is a draw of its own. That is why 5 times fewer stars save only 3 ms. Drawing all
cubes in one call would give more than any further cut in the number of stars (not done).

WebGL2, adaptive:

| Tiers | Light | Still | Moving | Stars one by one |
| --- | --- | --- | --- | --- |
| 100 | physical | 6.0 / 6.6 | 5.9 / 6.4 | 943,186 |
| 100 | cinematic | 6.7 / 7.3 | 6.7 / 7.8 | 943,186 |
| 100-200 | physical | 9.9 / 10.7 | 9.8 / 10.5 | 3,075,662 |
| 100-200 | cinematic | 10.6 / 11.5 | 10.5 / 11.3 | 3,075,662 |
| 100-200-300 | physical | 10.3 / 11.2 | 10.6 / 11.7 | 1,093,500 |
| 100-200-300 | cinematic | 10.6 / 11.4 | 10.9 / 12.3 | 984,150 |

## Labels of the rings

Each label takes a free place next to its ring, or away from it with a thin line to the ring; never over another label, a control of the page, the edge
of the screen or the band of the Milky Way (8 degrees each side of the plane). Without such a place it is left out. Measured without an overlap at
1920 x 1080, 390 x 844 and 844 x 390, two views each.
