# Living Cosmos v2: the entrance from the first page (COS-V2-22, corrected in COS-V2-23)

Local only: not linked, not deployed. One enters Living Earth through a gate; one steps back into Living Cosmos: the gates get smaller, the Earth becomes a point, only the Sun is left, then the stars light up in the order of their distance.
The approved pictures: `docs/design/cosmos-v2/entry-living-cosmos-2026-12-30.jpg` (its last one shows the interface from before COS-V2-21). The retreat is staged; the stars, their places and their years are the data of the page.

## The phases (`src/cosmos-v2/entry/entry-path.js`, pure functions of time)

| Seconds | What is seen | Who draws it |
| --- | --- | --- |
| 0–2.45 | the names, the lines and the light behind the gates are gone at 0.3; the gates shrink towards the middle from 0.25 on; Protein is gone at 1.25; the Earth stays last, a point | the first page (`step-back.js`) |
| 2.0–3.05 | the Sun alone, "You are here" | the Cosmos page, on a black cover, with the mark it always uses (`app/sun-mark.js`) |
| 3.05–7.55 | "Light as time" without its stops, with the year and "Staged: light in time" | the Cosmos page (`app/light-mode.js`, `app/light-time.js`) |
| 7.85–9.1 | the Milky Way, the opening view; the commands from 9.1 to 9.5 | the Cosmos page |
| 9.6 | the end; then the hint of a first visit | the Cosmos page as always |

No phase was moved by more than 0.2 s from the approved ones.

**The handover** is made on black. The frame (`living-cosmos-v2.html?embedded=atlas&entry=<mode>`) lies over the first page and comes in from second 2. Under its cover the real scene is drawn for the same moment; once it is on the screen the cover goes.

**The time stands still** at 3.05 s until every file the scene needs has come: a thin line under "You are here" shows how much. After 10 s it says how many MB have come and offers "Go straight in". A late frame or a hidden tab counts as 0.1 s at most, so the time never jumps.

**Loading.** With the first page come `entry.css`, `portal-entry.js` and `place-button.js` (5 KB). Pointing at the button or focusing it brings eight small modules (19 KB). The Cosmos page and its data are asked for at the press, never before.

## Which entrance

| | |
| --- | --- |
| first of the session | the whole one, 9.6 s |
| the next ones | the same path in 2 s, plus the start of the page (session key `living-cosmos:entry-seen`; a storage that refuses: the whole one) |
| `prefers-reduced-motion` | no motion: the light goes down, the page comes up |
| Skip, Esc | the opening view at once, from any moment. COS-V2-25: "Skip" is there from 0.3 s (the first page is dark) to 8.8 s and never over another button: the commands of the page wait until it is gone. Esc works to the end |
| a direct link to `living-cosmos-v2.html` | no entrance; nothing of `entry/` is read |

**Return** ("← Orbital Atlas", or Back): the page frees the graphics card and says so, the frame goes, the gates are whole, the focus is on the button.

**What fails** ends in the page: a module or data that do not come, a lost graphics device (loaded once more, with WebGL2), no frames for a while. A page that does not answer for 10 s: a message, "Open its page" and "Go back". Without `step-back.js` the button opens the page.

**Messages** between the two pages (same origin only, `{ type: 'living-cosmos', step }`): from the Cosmos page `here`, `open`, `seen`, `done`, `return`, `left`, `lost`, `filmed`; to it `sun`, `skip`, `leave`.

## The probe page

`node tools/cosmos-v2/build-entry-page.mjs` writes `cosmos-entry-probe.html`: `index.html` as it is now, with three insertions. It stands in the root, because the addresses and the `#` links of `index.html` are relative to it; git ignores it and the deploy archive takes only the pages it names.

`?entry=1&t=<seconds>` draws one moment, 0 to 9.6; `?entryMode=full|short|light` chooses the entrance. On the Cosmos page alone `?entry=1&t=` works from the Sun on.

## Measured (30 December 2026, Edge, 60 Hz, this machine)

| | |
| --- | --- |
| whole entrance, data in the cache | 9.8 s, no waiting; 95 % of the frames within 16.8 ms (1920 × 1080 WebGPU and WebGL2, 390 × 844) |
| longest frame, 1920 × 1080 WebGPU / WebGL2 / 390 × 844 | 367 / 661 / 533 ms, once, between 1.2 and 1.9 s, while the browser makes the Cosmos page on the same thread. The gates move on the compositor and do not wait for it |
| longest frame from 3.05 s on | 84 ms once (1920 × 1080 WebGPU, about 8.3 s; see below); 21 ms WebGL2; 17 ms 390 × 844 |
| waiting, empty cache, 50 Mb/s | 3.8 s (13.6 s in all) |
| waiting, empty cache, 10 Mb/s | 7.8 s (17.9 s in all) |
| short entrance | 3.2–3.4 s: 2 s of path and the start of the page |
| cover against the scene, same moment | 12 pixels, at most 12 of 255 (390 × 844: 36 pixels, at most 2) |
| end of the entrance against the opening view | at most 1 of 255 (rounding); two plain openings differ as much |
| five times in and out, memory of the graphics card | 460 MB before; 300, 299, 284, 283, 283 MB after |
| the page at its start | 10.03 MB, as before |

Measured again in COS-V2-23 (1 January 2027), one run each: 95 % of the frames within 16.9 ms at all three; longest 517 / 733 / 500 ms, at the same moment as before (1.5 to 1.8 s, while the browser makes the Cosmos page); the page at its start 10.04 MB.

The 84 ms frame is of the first page: its large textures for the gates go to the graphics card some 10 s after it was loaded, so it is there only when the button is pressed soon after that.

**No dark discs (COS-V2-23).** Until then the lines and the light of the first page were still there while the gates got smaller, so each gate left its shape behind it, dark, and on a phone passed over its own name. Now all of that is dark at 0.3 s, when the gates are still at 99 % of their size. Nothing has to be painted over the places they leave, and the patches that did it are gone.

**The button on a phone (COS-V2-23)** has a place of its own (`place-button.js`): where the gates stand one under the other it goes, in a narrow form, to the side of the first name, in the corner the two circles leave free, at least 16 px from every name, round button and bar. Measured: 35 px from the nearest at 390 × 844 ("Living Earth"; "Living Protein" 266), 20 px at 360 × 640. On a 1366 × 768 screen it stands between the two descriptions with 1 px on each side, as in COS-V2-22.

## The launch, step by step

Done on the branch `launch-cosmos` (COS-V2-24); what is uploaded and when: `docs/cosmos-v2-launch.md`. On `main` the page keeps its name and its data in `tmp/`; the public name, the public place of the data and the robots line are put in by the package (`tools/cosmos-v2/launch-files.mjs`).

1. **`index.html`**: the three insertions of `INSERTIONS` in `tools/cosmos-v2/build-entry-page.mjs`:
   - before `</head>`: `<link rel="stylesheet" href="./src/cosmos-v2/entry/entry.css">`
   - before `<a href="#manifesto" class="scroll-cue"`: the button `#cosmosEnter`
   - before `</body>`: `<script type="module" src="./src/cosmos-v2/entry/portal-entry.js"></script>`
2. **`src/config/observatory-registry.js`**, `living-cosmos`: it is a `futureObservatory` with `status: 'research'`. It becomes an observatory with its status, `route`, sources and a description of what there is. The card of the Atlas then opens the page by a link; no change in `src/atlas/` or `src/gateway/` is needed for the entrance.
3. **`tools/build-deploy.mjs`**: the page goes into `DEPLOY_ROOTS`; out of `DEPLOY_EXCLUDE` go `src/cosmos-v2/`, `living-cosmos-v2.html` and `lib/three@0.185.1/build/three.webgpu.js`.
4. **The data** leave `tmp/` for their public place: `PUBLISHED` in `src/cosmos-v2/app/config.js`, the only place that says it, with the headers of `docs/cosmos-v2-loading.md`.
5. **If the page gets another name**: `PAGE` in `portal-entry.js`, and the tests that name it.
6. **Tests that hold the opposite today**: `cos-v2-10-app` ("linked from nowhere"), `cos-v2-15-loading` ("it stays local"), `cos-v2-22-entry` (`index.html` without `cosmos-v2`), `cos01`, `cos02`.
7. Afterwards `build-entry-page.mjs` and the probe page have no more use (the tool would refuse nothing, but would insert twice).

**Worth doing then, in `src/gateway/portal-renderer.js`**: `assets.scheduleDeferredLoads()` (line 291) should not upload textures while the renderer is suspended. That takes away the 84 ms frame.

## Tools

`tools/cosmos-v2/run-entry.mjs --part <button | frames | handover | live | play | profile | wait | skip | return | ends | broken | hidden> --size <width>x<height> [--mode full|short|light] [--mbps 10] [--backend webgl2] --vsync`; pictures and numbers in `tmp/cos-v2-22/` (`--out <folder>`; `--only <size>` for the button). Tests: `tests/cos-v2-22-entry.test.js`, `tests/cos-v2-23-clearer.test.js`. On a real phone: `docs/cosmos-v2-phone-test.md`.
