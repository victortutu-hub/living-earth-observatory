# Living Cosmos v2 — the sky from another star, and the stars with planets (COS-V2-19)

Local only, not linked, not deployed. Code: `src/cosmos-v2/app/sky.js` and `planets.js` (calculations, no page), `sky-mode.js` and `planets-mode.js` (the page), a few additions to `engine/lod.js`. Data: `tools/cosmos-v2/build-sky.mjs`. Checks: `run-sky.mjs`, `check-sky.py`, `tests/cos-v2-19-sky.test.js`.

## What it is

"See the sky from here", in the panel of a star, flies to the star and stays there: the camera only turns and zooms (30 to 120 degrees). It starts looking at the Sun, which is marked and named with its magnitude from there. "The sky from Earth", in the menu "Explore", is the same view with the Sun as the host. The magnitudes, the limits of the look and the ways of writing are those of v1 (`src/cosmos/cosmos-sky-view.js`), imported and not changed.

It is the sky seen from space, beside the star. No planet, landscape or atmosphere is drawn, because there are no data for them, and the panel says so.

| What is seen | Where it stands |
| --- | --- |
| Stars of the depths switched on | at their distance, with their own light and, on WebGPU, the dust of the line from the camera |
| Stars of G under 6.5 beyond those depths, distance error under 20 % | at their distance |
| Stars of G under 6.5 with a poorer distance | at infinity, as from the Earth; counted in the panel |
| Fainter stars beyond the depths, and the Milky Way | as seen from the Sun; the panel says so, with the shift of a star 500 pc away |

Of the 11,895 stars of G under 6.5 in the background, 11,876 have a distance good enough and 19 do not: 13 with a poor one (Alnilam, 29 %; tau CMa, 83 %) and 6 with none. With 100 pc on, 8,473 of them are beyond the depth and stand at their distance and 18 stay at infinity. The distances are those of Gaia DR4, by the statistical method of `cosmos-v2-distances.md`, or of Hipparcos where Gaia has none or a worse one (`cosmos-v2-constellations.md`).

A star that moves from infinity to its distance keeps the light it has from the Sun: M = m − 5 log10(d / 10 pc), so it gives back m at the Sun. Measured in the picture, looking at Orion, Crux, Ursa Major and Cassiopeia: within 0.009 %.

**The slider "Earth — star"** keeps the direction of the look and moves the camera on the line between the two. Its ends are exactly the Sun and the star. As the camera comes near the Sun or the host, that star goes out between G −5 and −8; else its light would hide the sky.

**Beside the host.** Two stars of one system are nearer to each other than their distances are known. From Rigil Kentaurus the catalogues put Toliman a few millionths of a parsec away, which is not a measurement; its light filled the picture and stopped the page. So nothing nearer to the host than three times the error of the two distances (between 0.001 and 0.1 pc) is drawn, the panel gives that limit, and the list names such a star without a magnitude.

**The host** may be any star of the depths that are on. When its distance error is over 5 %, the panel warns and gives the error.

**The list of the ten brightest** looks at every star that could be in it: a cube of stars that is not loaded far enough is loaded when its brightest star could enter the list from there. The magnitudes are worked out from the published ones, not from the rounded ones of the level set.

**In which constellation the Sun is:** the borders of Roman 1987 ([VizieR VI/42](https://cdsarc.cds.unistra.fr/viz-bin/cat/VI/42)), equinox B1875, with the precession of IAU 1976. Said only when the Sun is brighter than 6.5.

## Our constellations from there

The lines are those of the page (CC BY 4.0, see `cosmos-v2-constellations.md`), between the stars where they stand in that sky. How much a figure changes is the mean angle between its stars and the figure seen from the Earth, turned to fit best (Horn 1987), so a figure only shifted as a whole has not changed. A figure is compared when at least 3 of its stars, and 70 %, have a good distance: 86 of 88.

| From | Least changed | Most changed |
| --- | --- | --- |
| Proxima Centauri, 1.30 pc | Sextans 0.06°, Camelopardalis 0.07°, Lupus 0.11° | Centaurus 5.8°, Indus 5.0°, Canis Major 4.1° |
| Vega, 7.68 pc | Lyra 0.10°, Sextans 0.33°, Sagitta 0.39° | Aquila 20.1°, Coma Berenices 13.6°, Indus 12.3° |
| TRAPPIST-1, 12.5 pc | Sextans 0.7°, Sagitta 1.0°, Antlia 1.3° | Indus 25.4°, Aquila 25.0°, Capricornus 22.0° |

From Vega, Lyra is without Vega itself: the other stars lie far behind it.

## Checked against values worked out apart

`check-sky.py` uses astropy, the published places and parallaxes, and none of the code of the page.

| | Page | Worked out apart |
| --- | --- | --- |
| Sun from Rigil Kentaurus | G 0.299, Cassiopeia | 0.287, Cassiopeia |
| Sun from Proxima | G 0.239, Cassiopeia | 0.238, Cassiopeia |
| Sun from Sirius | G 1.771, Hercules | 1.771, Hercules |
| Sun from Vega | G 4.094, Columba | 4.091, Columba |
| Sirius from Proxima | G −1.262 | −1.262 |

- For Rigil Kentaurus the page has the parallax of Hipparcos (747.17 mas), the check that of Akeson et al. 2021 (750.81 mas).
- The Sun stands at the opposite point of the sky (from Rigil Kentaurus 02h39m30s +60°50′) within 0.02 degrees.
- The ten brightest, found again by looking at every star of the build: the same within 0.015 mag.
- Not a mirror: the light of the picture at the pixels where the brightest stars must be, north up and east on the left, is twice that at the mirrored pixels.
- From the Sun, the places are those of "From Earth" of the constellations within 10 arcseconds (a pixel is 200) and the light the same within 0.001 %.

## Stars with planets

"Stars with planets" keeps their light and dims the rest ten times, with the factor written, as for the constellations. 1,085 stars within 100 pc with 1,608 planets, from the [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) (table `pscomppars`), list of 20 December 2026. The archive has 1,101 such hosts; those left out have no star in the page. "Confirmed" means only that the archive lists it so; 35 planets it marks as controversial, and the page says it. The list has a search and two orders, by distance and by the number of planets. Nothing is said of life or of planets like the Earth.

## As the eye sees it (COS-V2-20)

On by default each time a sky is opened, with a button to switch it off. Stars brighter than magnitude 6.5 there keep the light worked out for them; fainter ones fade out and are gone at 7. The glow of the Milky Way, and the summed light of the stars not drawn one by one, is ×0.2, and the exposure 1.5 EV lower, since the automatic one would bring that glow back. The label says all of it.

6.5 is the limit of the [Bright Star Catalogue](https://cdsarc.cds.unistra.fr/viz-bin/cat/V/50) (Hoffleit & Warren 1991), under a dark sky. The magnitudes here are G and not V: a red star is brighter in G than to the eye, so there are more stars here than the roughly 9,100 of that catalogue.

| From | Stars brighter than 6.5 |
| --- | --- |
| Earth | 11,888 |
| Rigil Kentaurus | 11,849 |
| Vega | 11,638 |
| Canopus | 8,263 (too few: see Limits) |

The Sun stays marked under the limit (from Canopus, G 9.6), and the panel then says that the naked eye would not see it.

## Names, and the brightest stars (COS-V2-20)

- `app/names.js` writes every designation in full ("mu. Her Aa" is Mu Herculis A, "eps Eri" Epsilon Eridani) and reads every way of typing one ("Alpha Centauri", "Alpha Cen", "α Cen"), by one rule for all of them.
- The level set keeps M_G in one byte, from −5 on, so Canopus was drawn 0.53 mag too faint and two more stars 0.11 and 0.15. The index now has the exact M_G of the 50 stars that are of G under 2 or more luminous than the byte can say (`tools/cosmos-v2/bright-mag.mjs`). Against the published G: at most 0.525 mag off before, 0.000005 after. The packs are unchanged.

## Speed and weight

With the screen (60 Hz, 1920 × 1080), as a visitor has it: the flight, the slider, turning, and both with the lines of all the constellations, for Proxima and Vega: median 16.7 ms, 95 % within 16.8 ms (17.0 on the slider with the lines, Vega), which is the interval of the screen itself. One to three frames missed in a flight and in the first run of the slider (33 to 67 ms). WebGL2: the same, up to six frames missed on the slider.

As fast as the page can on WebGPU, Vega: the slider 7.8 ms, turning 4.8, turning with the lines 7.9, the slider with the lines 10.2 (95 % of the frames). In the flight 95 % take up to 18.1 ms there, because the page gives out frames faster than the GPU ends them (see `cosmos-v2-motion.md`).

The start is as before: 10.01 MB in 105 requests. The data (278 kB) and the modules come only when the sky or the stars with planets are opened.

## Filming

`?sky=<name or Gaia number>&t=<0..1>`: the frame of the slider; `earth` is the Sun. Without `t` the page flies there.

## Limits

- From a star far from the Sun the count of the stars the eye would see is too low: those beyond the depths and fainter than 6.5 from the Earth are not at their distance, though some would be brighter there.
- On WebGL2 the dust is that of the line from the Sun; the panel says so.
- Bright stars beyond the depths keep the dust of the line from the Sun, on WebGPU too.
- The motion of the stars is not followed: the places are those of the catalogues.
