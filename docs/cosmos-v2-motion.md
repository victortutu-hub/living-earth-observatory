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
| tiers | 20 s (phone: 14 s, to 652 light-years, 200 pc) | the whole sphere |
| cloud | 16 s, WebGPU only | behind the cloud |

- The data of 40 places of the way are asked for before leaving. After 1.5 s without them the flight leaves 1.6 times slower, and takes its normal speed back when they arrive.
- Since COS-V2-15 anything that fails or does not answer in 12 s ends the flight, gives the camera back and says why.
- Stop, Esc, a drag or a touch ends any flight, also while it still waits for its data. `prefers-reduced-motion`: no opening flight; the others are a jump with a dissolve.
- The speed is computed from the path, in times the speed of light. "Real stars, staged camera" is always beside it.
- The opening starts when its first picture is ready. `?opening=0` leaves it out.

## Through the dark cloud

Since COS-V2-15 it is not in a menu; the code and `?flight=cloud` are kept.

## The menus and the flights (COS-V2-21, renamed in COS-V2-23)

The page starts with "Find a star", "Help" and "Display" above, and "Watch", "Explore" and "How far" below (`app/menus.js`; the pictures that were approved are in `docs/design/cosmos-v2/`). The names of COS-V2-21 were Journeys (Watch), Depth (How far), View (Display and Help), The whole sphere (See it from outside). The links to be filmed did not change.

- **Distances are in light-years first**, computed from the parsecs (`app/rings.js`, `lyOf`, 3.26156): 326, 652, 978. The parsecs stand small beside them; "About this depth" and "How was this computed?" keep parsecs.
- **"How far" gives the real download** of each choice, counted from the lists of the data when the menu opens; nothing once it is here. COS-V2-25: a choice is every star out to there (978 light-years brings 326–652 too). Nothing changes on the screen until the background made for it and all its stars are here; until then the button keeps the old distance. If something cannot be loaded, the message names what is missing and the sky stays as it was. Checked by `tools/cosmos-v2/run-far.mjs`.
- **"Every star here, as one sphere"** is true while the depths on follow each other from the Sun. With one between them off the line says "Every star of the depths that are on, seen from outside" (`sphereWords`).

- **One menu at a time.** It closes with Esc, with a press outside (which then chooses no star), when the focus goes on to another control, and when something is chosen. The focus goes back to the button that opened it. The look and the exposure leave Display open: they are set, not chosen.
- **"Watch"** starts the four scenes: "Light as time", Orion (its opening, then its flight to the side, one after the other), the diagram, and the flight to the last depth (978 light-years; 652 on a phone). Its pictures are captures of the page itself, without interface or labels (`run-interface.mjs --part images`), read when the menu is first opened. A card says how many MB its scene still brings, from the lists of the data and the ranges of the packs its way needs; nothing once they are here.
- **In a flight or a scene the bottom bar goes**, and only the commands of the scene stay. "Stars with planets" is not a scene: the bar stays.
- **"Pick a year" moves the camera** (`app/light-time.js`, `yearDistance`, `followed`): the sphere of the year takes 65 % of the smaller side of what the card and the controls leave free, the Sun in the middle of the screen. The camera follows its goal in the logarithm of the distance, critically damped: it keeps its speed when the slider moves the goal, so it does not jump. It arrives in 1.3 to 1.7 s. A camera moved by hand stays where it is until another year is chosen. "Close" goes back to the view of before. The scene itself keeps its own view and its times.

`tools/cosmos-v2/find-cloud-path.mjs` searches the dust grid for the way with the most dust towards Ophiuchus and writes `src/cosmos-v2/data/dark-cloud.json`: 149.3 pc from the Sun, l 353.1, b 16.4,
a way of 130 pc, A0 3.66, A_G 2.8 mag. Share of the light of the stars that gets through, in the six filmed frames: 73, 68, 48, 37, 66, 82 %; red over blue 1.25, 1.15, 1.25, 1.88, 1.62, 1.45.

The effect on the screen is weaker than the numbers: the exposure adapts to the darker view, and the glow of the far Milky Way is the one seen from the Sun, so the cloud does not dim it. The panel says so.
WebGL2 draws the dust of the Sun's line only, so the flight is not offered there.

## The entrance from the first page (COS-V2-22)

`docs/cosmos-v2-entry.md`. It is a pure function of time too: `entry/entry-path.js`. From second 2 on it is the scene "Light as time" without its stops, so nothing is drawn twice; its last frame is the opening view.

- **The frame of the focus** shows only after a key was pressed (`.cv2-keys`), and goes with a press of the mouse or of a finger. Before, a browser drew it when the page itself moved the focus and nothing had been pressed yet.
- **On a small screen** the marks name 33 and 326 light-years (10 and 100 pc) only, stand still, cover neither a ring nor the name of the Sun, and go while a menu is open.
- **The card "From the Sun outwards"** shows the first 100 pc from outside, without the background of the sky (`depthCard` in `run-interface.mjs`).

## Filming

`?flight=<opening | star | lookback | back | tiers | cloud>&t=<0..1>` (`&target=<name>` for star, lookback and back) draws that moment with every datum loaded, the dust of that exact place and the exposure
the eye would have after the 2.1 s before it. Every moment starts from one fixed exposure, so a frame does not depend on the frame filmed before it: filmed again after other frames, `tiers` and `star`
gave the same picture byte for byte; `cloud` the same light to 9 digits, but not every byte of the picture.

## The search

By name, by the synonyms of v1, by HIP number and by Gaia DR4 number. The names cover the stars within 100 pc; farther stars are found by their Gaia number. A pick opens the panel; only its button moves the camera.

## The long frames (COS-V2-17b)

Thirty flights recorded in Edge (`run-trace.mjs`: a performance trace and the profile of the processor), WebGPU, 1920 × 1080, frames not held to the screen; every frame above 33 ms tied to what ran in it.

| Cause | Frames over 33 ms, before | Over 50 ms, before | Longest | What was done |
| --- | --- | --- | --- | --- |
| Stars that arrive: the law of the dust turned around for each new colour | 35 | 15 | 156 ms | the same root in some 7 steps instead of 40 (ten times faster, the same numbers); several answers in one frame are read one after the other |
| The rings of stars with a measurement missing, looked for among a million | 19 | 15 | 174 ms | known as the stars arrive (`stars.lacking`) |
| The diagram prepared at its first opening | 6 | 6 | 296 ms | in slices of 5 ms (`engine/turns.js`) |
| The weights of the background at a change of depths | 1 | 1 | 76 ms | a plain loop |
| The browser and the GPU: waiting for the next picture of the screen, shaders, layout | 16 | 4 | 101 ms | not ours |
| Clearing of memory, and other | 6 | 1 | 53 ms | — |

After: 12 frames over 33 ms and 2 over 50 (55 and 52 ms), both waiting for the GPU or in the browser itself, without work of ours.

**With the screen (60 Hz), as a visitor has it** (`run-frames.mjs --vsync`, 8 kinds of flight): every frame in time, but for one in some runs (33 ms, on the way back to the sky). Before: up to 100 ms at the first opening of the diagram.

**As fast as the page can**, 95 % of the frames within 5–12 ms on WebGPU. Single ones of 50 to 330 ms are left there: the page gives out frames faster than the GPU ends them, the queue fills up and the browser holds the page. A limit of 12 frames under way took them away (none above 60 ms), but the browser then leaves
out whole intervals and 95 % rise to 21 ms with 300 pc on; so it is not built in. On WebGL2 such a limit is there since COS-V2-16b: 6–20 ms. Not measured: screens of 120 Hz and more.

## Tools

`run-interface.mjs --part <images | menus | years | flight | scenes | behave | links | commands | touch> --size <width>x<height> --vsync` (COS-V2-21): the captures and the checks of the interface, in `tmp/cos-v2-21/`.

`run-motion.mjs --part <times | profile | writes | samelight | flights | film | look | ui | opening | phone>`: captures in `tmp/cos-v2-14/`, numbers in `tmp/cos-v2-14/run/`. `build-gaia-index.py` builds the index of
the Gaia numbers, `build-calspec.py` the two spectra of CALSPEC.

## Every depth at once: what it costs (COS-V2-25)

`run-far.mjs --part frames --vsync` (`--phone978 --size 390x844` for the phone), GTX 1650, 1 January 2027, the camera round the whole sphere. Times in ms; the frame is the time from one picture to the next. Without `--vsync` the medians are within 3 ms of these.

| Size | To | Stars drawn one by one | Blocks drawn as one light | Budget | Graphics card | Frame, still (median / 95 %) | Frame, turning (median / 95 %) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1920 × 1080 | 652 ly | 3,017,985 | 256 | 1,500,000 | 5.8 | 9.3 / 11.0 | 11.0 / 12.8 |
| 1920 × 1080 | 978 ly | 1,350,000 | 2,127 | 1,350,000 | 6.4 | 10.1 / 11.8 | 12.9 / 14.7 |
| 390 × 844 at 2x | 652 ly | 3,017,825 | 256 | 1,500,000 | 8.5 | 11.8 / 13.5 | 20.8 / 25.1 |
| 390 × 844 at 2x, not offered | 978 ly | 300,000 | 2,169 | 300,000 | 3.7 | 7.5 / 11.3 | 28.5 / 32.3 |

The phone is emulated on the same computer, so a real one is slower. At 978 light-years it falls to the least number of stars (`BUDGET_MIN`) and still takes 28.5 ms while turning, with the graphics card at 3.7 ms: the stars are not what is slow there, and what is was not looked for. 978 stays "desktop only" there, and the menu says so.
