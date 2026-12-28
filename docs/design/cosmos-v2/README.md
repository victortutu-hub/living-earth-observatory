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
