# Living Cosmos v2: the physical light and the cinematic look (COS-V2-12)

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
no longer asked for in the physical light. The packs are unchanged; a hosted v2 without `?light=legacy` could drop them (8.5 MB less).

**Background.** From the flux columns already in the COS-V2-11 file; nothing was downloaded. A texel takes the cell of its centre: the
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
1.4 mag too much for one of the stars measured near the Sun. Fixed for the physical light. `?light=legacy` and the lab probe still have it, because both must
stay as they were.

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

No flux is adjusted. The dark edges of the page (`#cv2Fog`) are not drawn over the physical image.

## The cinematic look

Off at the start (button, or `?light=cinematic`). Made from the same HDR image; the data and the star panel do not change.

| What | Value |
| --- | --- |
| brightness compressed (power around the exposure key) | 0.7 |
| glow added (blur of 24 px) | +35 % |
| contrast of the dust of the 3D map (Sun to its edge) on the background | x1.5 |
| saturation | x1.35 |

The label is made from the values the renderer uses and stays while the look is on: `CINEMATIC: brightness compressed (power 0.7), glow added
(+35 %), background dust contrast x1.5, saturation x1.35`. If the dust map cannot be loaded its part is not applied and not named.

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

`?light=legacy`: outside the texts, no pixel differs from the captures of COS-V2-11 (start view, 100 pc and every tier). The lab probe: all
117 fingerprints and transmissions equal those of COS-V2-09c, and its captures are the same pixel by pixel.

## Saturated pixels (1920 x 1080, texts hidden)

Pixels with a channel at 254 or more (in brackets: all three).

| View | v1 | legacy | physical | cinematic |
| --- | --- | --- | --- | --- |
| near the Sun, 100 pc | 0.002 % (0) | 2.704 % (0.088) | 0.000 % (0) | 0.000 % (0) |
| towards the galactic centre, 100 pc | 0.003 % (0) | 3.488 % (0.227) | 0.000 % (0) | 0.000 % (0) |
| start view, every tier | - | 0.023 % (0.008) | 0.001 % (0) | 0.000 % (0) |

v1 has no counterpart of the start view of v2: its camera stops at 185 pc from the Sun (the v2 start is at 322 pc) and it has no stars
beyond 100 pc. The first row is v1's own start view.

## Frame times (ms, median / p95, 1920 x 1080, the desktop used so far)

| Backend | Tiers | Light | Still | Moving |
| --- | --- | --- | --- | --- |
| webgpu | 100 | physical | 9.0 / 10.5 | 10.0 / 11.9 |
| webgpu | 100 | cinematic | 9.4 / 10.7 | 9.8 / 11.2 |
| webgpu | 100 | legacy | 8.2 / 11.4 | 8.2 / 9.9 |
| webgpu | 100-200 | physical | 15.0 / 17.0 | 16.4 / 18.4 |
| webgpu | 100-200 | cinematic | 15.1 / 16.9 | 16.7 / 18.4 |
| webgpu | 100-200 | legacy | 13.6 / 15.2 | 14.1 / 16.3 |
| webgpu | 100-200-300 | physical | 19.6 / 21.6 | 22.1 / 24.4 |
| webgpu | 100-200-300 | cinematic | 20.2 / 22.3 | 22.3 / 24.2 |
| webgpu | 100-200-300 | legacy | 15.9 / 18.2 | 18.1 / 19.9 |
| webgl2 | 100 | physical | 7.6 / 8.9 | 7.3 / 7.9 |
| webgl2 | 100 | cinematic | 7.0 / 12.1 | 6.8 / 7.3 |
| webgl2 | 100 | legacy | 5.7 / 9.0 | 5.4 / 5.9 |
| webgl2 | 100-200 | physical | 9.9 / 10.4 | 9.7 / 10.2 |
| webgl2 | 100-200 | cinematic | 10.3 / 11.7 | 10.2 / 10.7 |
| webgl2 | 100-200 | legacy | 9.0 / 10.9 | 8.8 / 9.2 |
| webgl2 | 100-200-300 | physical | 13.3 / 14.0 | 13.4 / 13.9 |
| webgl2 | 100-200-300 | cinematic | 13.8 / 14.7 | 13.9 / 14.5 |
| webgl2 | 100-200-300 | legacy | 11.3 / 13.0 | 11.3 / 12.0 |

## Labels of the rings

Each label takes a free place next to its ring, or away from it with a thin line to the ring; never over another label, a control of the page, the edge
of the screen or the band of the Milky Way (8 degrees each side of the plane). Without such a place it is left out. Measured without an overlap at
1920 x 1080, 390 x 844 and 844 x 390, two views each.
