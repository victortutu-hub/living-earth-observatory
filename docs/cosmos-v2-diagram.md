# Living Cosmos v2 — the diagram of colour and brightness (COS-V2-17)

Local only, not deployed. "Sort the stars by colour and brightness": the stars leave their place in the sky and fly to their place on the Hertzsprung–Russell diagram. Numbers and words: `src/cosmos-v2/engine/diagram.js`; light:
`engine/diagram-stars.js`; page: `app/hr-mode.js`; data: `tools/cosmos-v2/build-diagram.mjs`. The axes, the first frame, the zoom and the delays of the flight are v1's `src/cosmos/cosmos-hr.js`, imported, not changed.

## Axes

- Across: BP−RP as measured. Up: M_G from the magnitude and the distance, luminous stars at the top. The temperatures on top are those of ordinary stars, approximate.
- **As measured / Dust removed.** With our A_G (Edenhofer et al. 2024) and the colour it takes away. The 3D sky seen from the Sun uses the measured values, so the diagram starts with them. The colour in which a star is drawn stays.
- **Computed colour** (a diamond): for stars too bright for Gaia's colour ([the rule](cosmos-v2-colour.md)) or missing from it, BP−RP from the V−I of Hipparcos with the relations of the DR4 documentation, table 5.3, only for −0.3 < V−I < 4.
- The regions (giants, main sequence, red dwarfs, white dwarfs) are conventions, dashed. They classify no star.
- The Sun: BP−RP 0.815 ± 0.018, M_G 4.665 ± 0.006 (Casagrande et al. 2021, MNRAS 507, 2684).
- Stars redder or bluer than our table of colours are drawn with the colour of its end ([the ends](cosmos-v2-colour.md)). How sure the distances of the faint ones are: [the survey](cosmos-v2-doubtful-distances.md).

## Every star is counted

| Depth | All | Measured | Computed | No colour | Too bright | No magnitude | Beyond the largest frame | Outside the first frame |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0–100 pc | 310,820 | 301,701 | 381 | 8,734 | 1 | 3 | 0 | 779 |
| 100–200 pc | 1,838,391 | 1,781,145 | 77 | 57,160 | 0 | 0 | 9 | 3,032 |
| 200–300 pc | 4,062,504 | 3,920,893 | 22 | 141,550 | 0 | 0 | 39 | 4,215 |

Counted again in COS-V2-18, with the [statistical distances](cosmos-v2-distances.md) and without the stars of [doubtful distance](cosmos-v2-doubtful-distances.md). An uncertain colour: 36,243, 242,194 and 617,244 of the stars shown; they stay, and the panel says how many they are.

Within 100 pc every star is drawn by itself. Beyond, the stars are a density: how many of them, counted from all, fall in each small box (1,320 × 880), with the light that many stars would have. They fade out of the sky and appear at the end; only those within 100 pc fly.

The stars are those with a parallax of at least 5 times its error, so faint stars are missing far away. The share fainter than the Sun is given for 25 pc only: 5,063 of 5,346 (95 %). Some of the faintest are missing even there; the share at 300 pc (94.1 %) is not shown, because it is that of the selection.

## Light

In the sky a star has its physical light. On the diagram all have the same, so that their number shows; the page says so all the time. In between the light goes in even steps of magnitude, from the light the star has in the picture of the sky. A star the sky does not draw (the Sun, with the camera at the Sun) starts from nothing; one outside the picture starts from at most the equal light. So on the way no star has more light than the greater of the two (COS-V2-17b; checked with `tools/cosmos-v2/run-way.mjs`). The exposure is held from the start to the return.

## The flight

7 s, the brightest first. Each star keeps its depth and comes straight to its place; those behind the camera come past it. The Milky Way fades in the first 30 %, the axes come in the last 14 %. The way back is the same, backwards; the camera never moves. Stop, Esc, a drag or the slider hold it.
With `prefers-reduced-motion` the picture dissolves. `?view=hr` opens it, `&t=0..1` is exactly that moment, `&removed=1` without the dust, `&constellation=Ori` with the stars of a figure, `&tiers=`, `&light=cinematic`.

The chosen star keeps its mark; the interval of its distance is a vertical one there. The error of its colour is not in our data, and the page says so. A click opens the panel, which has "See it in the diagram". From a constellation, "See these stars in the diagram": 17 of the 21 stars of Orion's figure are more luminous than 999 of 1,000 stars within
100 pc. The sentence "made mostly of rare, very luminous stars" appears only when more than half of the figure's stars are.

## Measured (Edge, the owner's desktop, 1920 × 1080)

- Frames in flight, 95 % within: WebGPU 5.2–6.2 ms, WebGL2 6.2–11.3 ms; with 300 pc 7.9–9.1 ms. The longest single frame of a flight was 16–334 ms on WebGPU (once in a flight, 0.4 % or less of the frames above 16.7 ms); on WebGL2 4–5 % of the frames are above 16.7 ms, none above 24 ms but one (107 ms). These are the numbers of COS-V2-17; what the long ones came from, and what is left of them after COS-V2-17b: `cosmos-v2-motion.md`, “The long frames”.
- The place the GPU draws a star at and the one the page computes: within 0.05 px (15 checks, on the way and at the end).
- There and back with a fixed number of stars, WebGPU: the same view and exposure, none of 8,294,400 numbers of light differs. WebGL2: the same view; 2 % of the numbers differ, against 27 % between two readings without a flight, with the same total.
- Data read at the first opening: 4.05 MB, and 4 modules. Nothing of it at the start: 10.02 MB against 10.01 MB before. First picture and complete, both versions served the same way: desktop at 50 Mbps 1,594 and 5,460 ms (before 1,665 and 5,574), phone at 20 Mbps 2,112 and 7,509 ms (before 2,096 and 7,492).

## Known limits

- A figure or chosen star deeper than 100 pc leaves a fading trace in the sky during the first 30 % of the flight.
- One star beyond 100 pc shows as a small flat dash, the shape of its box.
- On a phone the 300 pc depth is not offered, as in the sky.
