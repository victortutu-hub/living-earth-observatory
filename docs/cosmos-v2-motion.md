# Living Cosmos v2: motion (COS-V2-14)

Local only: not linked, not deployed, the data in `tmp/`. Measured on a desktop (GTX 1650, Edge 159, 1920 x 1080), files read from the same computer.

## One command for all the stars

`src/cosmos-v2/engine/star-groups.js`: the 293 cubes of the level set and the block near the Sun are drawn by one command instead of up to 294, on
WebGPU and WebGL2. Each frame names the parts to draw (a table of ranges); the stars stay where they are. The dust of the camera's place is computed for
262,144 stars a frame and continues where it was. `?grouped=0` draws as before, to compare.

**Same light.** Largest change of the light of the image: 0.001 % on both backends; the single stars checked are identical.

**Frame times**, camera moving, the whole sphere in view, one frame at a time with the wait for the GPU (median / p95 ms):

| Tiers | WebGPU before | WebGPU after | WebGL2 before | WebGL2 after |
|---|---|---|---|---|
| 100 pc | 9.9 / 12.2 | 7.6 / 9.9 | 6.2 / 6.9 | 4.8 / 5.4 |
| 200 pc | 16.5 / 18.9 | 12.2 / 14.1 | 10.2 / 11.4 | 8.0 / 8.8 |
| 300 pc | 19.9 / 22.7 | 14.2 to 15.9 / 16.4 to 18.1 | 11.8 / 13.1 | 9.5 / 10.2 |

At 300 pc on WebGPU the "before" drew 300,000 stars one by one, the "after" 1,500,000. **The target (p95 under 16.7 ms) is not reliably met there**: one run
of five was under it (COS-V2-15 meets it with fewer stars while the camera moves: `docs/cosmos-v2-loading.md`). The time goes to: GPU about 7 ms, choosing stars and summed light on the CPU 3.3 to 4.3, dust 1.3, commands 0.6 to 1, the rest waiting. Nothing was cut to reach it.

## Summed light into stars, without a jump

`engine/glide.js`: how many stars of a cube are drawn one by one follows its goal at a limited rate (`LEVELS_PER_S`), and a late frame counts as 0.04 s at most. What
is not drawn as a star stays in the summed light. A star counts as sudden when it takes more than a quarter of its light in one frame. Sudden stars in the measured flights: 0, on both backends.

## The flights

`app/flights.js` is pure: the pose is a function of the moment u (0 to 1); `app/flight-player.js` plays it. The arrival at a star and the path of the opening come from v1
(`src/cosmos/cosmos-travel.js`, `cosmos-opening.js`), imported, not changed.

| Flight | Lasts | Ends |
|---|---|---|
| opening | 6 s, once per session | exactly the opening view |
| star | 3 to 5 s | the star and its neighbours in the frame |
| lookback | 2.2 s | the Sun, at the magnitude computed from there |
| back | 3 to 5 s | exactly the opening view |
| tiers | 20 s (phone: 14 s, to 200 pc) | the whole sphere |
| cloud | 16 s, WebGPU only | behind the cloud |

- The data of 40 places of the way are asked for before leaving. After 1.5 s without them the flight leaves 1.6 times slower, and takes its normal speed back when they arrive.
- Since COS-V2-15 anything that fails or does not answer in 12 s ends the flight, gives the camera back and says why.
- Stop, Esc, a drag or a touch ends any flight, also while it still waits for its data. `prefers-reduced-motion`: no opening flight; the others are a jump with a dissolve.
- The speed is computed from the path, in times the speed of light. "Real stars, staged camera" is always beside it.
- The opening starts when its first picture is ready. `?opening=0` leaves it out.

## Through the dark cloud

Since COS-V2-15 it is not in the Journeys menu; the code and `?flight=cloud` are kept.

`tools/cosmos-v2/find-cloud-path.mjs` searches the dust grid for the way with the most dust towards Ophiuchus and writes `src/cosmos-v2/data/dark-cloud.json`: 149.3 pc from the Sun, l 353.1, b 16.4,
a way of 130 pc, A0 3.66, A_G 2.8 mag. Share of the light of the stars that gets through, in the six filmed frames: 73, 68, 48, 37, 66, 82 %; red over blue 1.25, 1.15, 1.25, 1.88, 1.62, 1.45.

The effect on the screen is weaker than the numbers: the exposure adapts to the darker view, and the glow of the far Milky Way is the one seen from the Sun, so the cloud does not dim it. The panel says so.
WebGL2 draws the dust of the Sun's line only, so the flight is not offered there.

## Filming

`?flight=<opening | star | lookback | back | tiers | cloud>&t=<0..1>` (`&target=<name>` for star, lookback and back) draws that moment with every datum loaded, the dust of that exact place and the exposure
the eye would have after the 2.1 s before it. Every moment starts from one fixed exposure, so a frame does not depend on the frame filmed before it: filmed again after other frames, `tiers` and `star`
gave the same picture byte for byte; `cloud` the same light to 9 digits, but not every byte of the picture.

## The search

By name, by the synonyms of v1, by HIP number and by Gaia DR4 number. The names cover the stars within 100 pc; farther stars are found by their Gaia number. A pick opens the panel; only its button moves the camera.

## Tools

`run-motion.mjs --part <times | profile | writes | samelight | flights | film | look | ui | opening | phone>`: captures in `tmp/cos-v2-14/`, numbers in `tmp/cos-v2-14/run/`. `build-gaia-index.py` builds the index of
the Gaia numbers, `build-calspec.py` the two spectra of CALSPEC.
