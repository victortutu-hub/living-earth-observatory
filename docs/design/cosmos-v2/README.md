# Living Cosmos v2 — design mockups (reference)

Approved by Mihai Victor on 24 December 2026. Copied from the design canvas
"Living Cosmos v2 — machete" (version 1798264337-1b34) on 26 December 2026.

These files are a visual reference for building the v2 interface. They are static
HTML mockups, not code to reuse: build the real interface in the app's own code,
following their layout, hierarchy and text, with real data in place of the sample values.

| File | Screen | What it shows |
| --- | --- | --- |
| `Main.dc.html` | Main view, desktop | The sky around the Sun, distance rings labelled with the year the light left (10 pc 1993, 25 pc 1944, 50 pc 1863, 100 pc 1700), legend, depth strip with the tiers. |
| `Prism.dc.html` | Selected star | "The star as a prism": the star's spectrum (Proxima, 2,900 K, Planck curve, linear intensity, gamma 1/2.2), measurement bands, sources. |
| `Tier.dc.html` | Tier sheet | The 200 pc tier (Pleiades example): what it contains, quality, risks, cost, sources. Values marked [from data] must come from the real tier data. |
| `Mobile.dc.html` | Phone, 390 × 844 | The light version for the phone. |
| `interface-simplified-2026-12-30.jpg` | The simplified interface, desktop and phone | Approved by Mihai Victor on 30 December 2026, built in COS-V2-21. It gives the structure, the order and the words; the colours, the font and the pills stay those of v2. The labels drawn in its background are not asked for. |
| `entry-living-cosmos-2026-12-30.jpg` | The entrance from the first page, eight moments | Approved by Mihai Victor on 30 December 2026, built in COS-V2-22 (0, 0.6, 0.95, 1.6, 2.1, 5.6, 7.6, 8.4 s). Its last picture shows the old interface: the one of COS-V2-21 holds. |
| `interface-clearer-2026-12-31.jpg` | The clearer interface, desktop and phone | Approved by Mihai Victor on 31 December 2026, built in COS-V2-23. It gives the structure and the words; the style stays that of v2. |

## Decisions taken after the mockups (they override the mockups)

1. **Uncertainty streaks only on request** (25 December 2026). The main mockup shows a
   streak on every star; that was replaced: by default an uncertain star is drawn soft
   and diffuse (sharp below 5 % distance error, growing diffusion to 20 %, max spread
   2.5×), with the same total light. The streak along the Earth–star line appears only
   for a selected star, with the explanation text. Implemented in the lab probe
   (COS-V2-07, 07b).
2. **Ring = a measurement is missing** (click to see which), drawn as an annotation,
   not as light. Stars with no known magnitude get no invented light (COS-V2-07c, 07d).
3. **Interstellar dust** from the Edenhofer et al. 2024 3D map: extinction and
   reddening on the camera–star path, dark clouds by absorption only; `?dust=0` to
   compare; density view clearly labelled as a visualisation (COS-V2-08a…09c).
4. **Physical light** instead of the stylised halo (linear HDR accumulation + point-source
   profile), and **uncertainty that grows with time** in time mode — both decided in the
   vision document, not yet built.
   *Status, COS-V2-16 (28 December 2026):* the physical light is built, since COS-V2-12
   (`docs/cosmos-v2-light.md`). The uncertainty that grows with time is not built; it
   comes with time mode.
   *COS-V2-17 (28 December 2026):* the diagram of colour and brightness and the flight to it
   (`docs/cosmos-v2-diagram.md`); the colour of the brightest stars (`docs/cosmos-v2-colour.md`).
   *COS-V2-17b (28 December 2026):* a survey of the distances that may be false
   (`docs/cosmos-v2-doubtful-distances.md`); nothing is taken out yet.
5. No accent colour rule from the mockups stays in force.
6. **The simplified interface** (COS-V2-21, 30 December 2026) replaces the legend and the depth strip of `Main.dc.html` and the start of `Mobile.dc.html`:
   a few commands at the start, everything else one press away. COS-V2-23 (31 December 2026) gave them names anyone understands. Where each command went:

   | Before COS-V2-21 | COS-V2-21 | Now |
   | --- | --- | --- |
   | Find a star | top right | top right |
   | Cinematic, Exposure | View | Display |
   | the legend, "More" | View, "How to read the stars" | Help, "How to read the stars"; sharp and soft once, beside the first star opened |
   | Sources | View | Help |
   | Light as time, Sort the stars, From the Sun to 300 pc | Journeys | Watch ("Stars become a diagram"; "From the Sun to 978 light-years") |
   | the flight of a constellation | its own bar; Orion also Journeys | its own bar; Orion also Watch, "Orion in depth" |
   | Constellations, The sky from Earth, Stars with planets | Explore | Explore, each with a line that says what it is |
   | See the whole sphere | Explore, "The whole sphere" | Explore, "See it from outside" |
   | 100 / 200 / 300 pc, their words and MB, About this depth | the button of the depth | How far: 326 / 652 / 978 light-years, the parsecs small |
   | Back to the Sun, Look back at the Sun | above the bottom bar, only away from the Sun | the same |

7. **A ring is never used for anything but a missing measurement** (COS-V2-21): what the page points at has four corners.
