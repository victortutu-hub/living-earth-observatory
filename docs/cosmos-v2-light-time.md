# Living Cosmos v2 — light as time (COS-V2-20)

Local only, not linked, not deployed. Code: `src/cosmos-v2/app/light-time.js` (calculations: a function of time, no page, no clock, no request; the entrance from the portal will use it too), `light-mode.js` (the page), additions to `engine/lod.js`. Names: `tools/cosmos-v2/build-names.mjs`. Checks: `run-light-time.mjs`, `tests/cos-v2-20-light-time.test.js`, `tests/cos-v2-20-names.test.js`.

## What it shows

From the opening view: dark, the Sun alone, then a sphere grows from the Sun, and a star is lit when the sphere reaches its distance. On the edge stands a year: today minus the distance in light-years. At the end the Milky Way comes in and the picture is the opening view again.

The words are "The light reaching the Sun today left these stars in this year", with the label "Staged: light in time". It does not say that the stars lit up then, nor that the Sun of long ago is seen.

## The rules of the picture

- **A star is lit if and only if its best distance is at most the radius.** It gets the light it always has, and nothing more when it lights up.
- **The exposure is that of the finished view, held.** The light of the picture grows with the stars.
- **Stars not drawn one by one** are summed in the octants of the cubes. Such an octant comes in by the share of its volume inside the sphere (216 places spread evenly in it), which grows with the radius and does not jump. It takes the stars as spread evenly inside the octant.
- **The sphere goes as far as the depths switched on:** 100, 200 or 300 pc.
- **The pace** is that of the approved mockup from its second 3 on: u^1.45 over 4.5 s, the background, the end; with one second of dark and Sun before it. 7.6 s without slowings, 11.95 s with four.

## The slowings

The rule (`chooseStops`): a name given by the IAU; in the picture; then from the brightest seen from the Earth on, each star at least 0.12 of the way and 90 px on the screen from those taken before; at most four. Each adds up to 1.1 s.

| Sphere | Stops |
| --- | --- |
| 100 pc, desktop | Sirius 2018, Arcturus 1990, Achernar 1887, Canopus 1717 |
| 300 pc, desktop | Sirius 2018, Canopus 1717, Hassaleh 1590, Saiph 1141 |
| 100 pc, phone | Sirius 2018, Gacrux 1938, Achernar 1887, Spica 1777 |

Vega and Aldebaran are not among them because the rule leaves them out, not by hand. `&stops=0` films the scene without slowings.

## Now — the oldest year, and "Pick a year"

The slider and the field go to a year: exactly the stars whose light left in it or later are lit. The card names the stars with a name whose light left in that year by the best estimate of their distance, brightest first, with ± half the 68 % interval of the distance in light-years. Without such a star it says so and gives the nearest in time. A year before the edge says that, and goes to the edge.

Since COS-V2-21 the camera goes nearer or farther so that the sphere of the year takes 65 % of the free part of the screen (`docs/cosmos-v2-motion.md`). The exposure stays the held one, so from nearer the stars look brighter, as they would. The stars named have four corners, not a ring. On a phone the list of the stars starts folded, with their number.

With the date of 30 December 2026: 1969 has nine (Chi Eridani ± 0.2 years, Xi Ophiuchi ± 0.05 …), 1985 one (Copernicus ± 0.01), 2000 three (Tabit ± 0.02, Ross 318 ± 0.01, Mu Herculis C ± 0.01), 1959 none (nearest: Sigma² Ursae Majoris, 1960). "With a name" means a name of the IAU, a letter or number in a constellation, or a common catalogue name; 2,858 stars.

## Measured

| | 100 pc | 300 pc | 100 pc, WebGL2 |
| --- | --- | --- | --- |
| Light at the end against the opening view | 0 % | 0.0000007 % | 0 % |
| Moments where the light falls (of 39) | 0 | 0 | 0 |
| Exposures used | 1 | 1 | 1 |

Frames of the scene, 100 pc, 1920 × 1080. As fast as the page can on WebGPU: 95 % within 8.0 to 10.6 ms. With a 60 Hz screen: 95 % within 16.8 ms, the interval of the screen itself (16.7); up to two late frames in a run (the worst 133 ms) on WebGPU, at no fixed place, none in the third run; none on WebGL2.

The start: 10.02 MB in 106 requests (before 10.01 in 105). The names (203 kB) and the two modules come when the scene, the search or a link is first used.

## Filming

`?light=<0..1>` draws exactly that moment, with everything loaded; `&look=cinematic`, `&tiers=100,200,300`, `&stops=0`. `?light=cinematic` is still the cinematic look.

## Limits

- At 200 and 300 pc not every star is drawn one by one (1.5 million at most); the others are in the summed light.
- The year is that of the best estimate. A star with a poor distance may belong to another year; its ± says by how much.
- The motion of the stars since then is not shown: they stand where the catalogues have them.
- With reduced motion nothing plays: the finished view opens, with the slider.
