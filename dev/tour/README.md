# dev/tour: the manifest tour (development only)

A directed tour through the live observatories, rendered live in the browser on the owner's original score, and
recorded as a 16:9 clip (main); the 9:16 clip is a second run. **Development only:**

- `dev/` is not in the deploy archive (the DEPLOY §0b paths are `src styles index.html earth-eonet-relief.html
  living-protein.html living-himalaya.html sw.js assets/himalaya assets/sky assets/moon assets/earth assets/fonts lib`).
- The observatory pages load the tour code only through `src/core/tour-gate.js`: a loopback or private-network host
  (`localhost`, `127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) **and** `?tour=1`. On
  luminomorphism.ro (or any public host) nothing from `dev/` is requested; there is no tour button in production.
- `tools/check-import-urls.mjs` declares the single import into `dev/` (the gate's dynamic import); any other import
  into `dev/` fails `npm run check:imports`. `tests/tour-lot58.test.js` checks the gate and the guards.

## Structure

| Path | What |
| --- | --- |
| `tour.html` | LOT 59: the director page (16:9 stage, pre-flight, Play; Space pauses / resumes). |
| `probe.html` | LOT 58: the contract probe (mount one observatory with `?tour=1`, send commands, read the replies). |
| `scenario.json` | The tour as data; `scenario.js` is its schema and validator. |
| `director.js` | Timing rules on the score clock: prepare, crossfade / dip / card, missed beats, captions, timing log. |
| `audio-clock.js` | The clock: the score position in an AudioContext. |
| `tour-origins.js`, `isolated-module.js` | LOT 65: the accepted pair of local origins; the slot of a module on the other one. |
| `slots.js` | Observatory slots on the platform module host and the Atlas adapters (`?tour=1` routes). |
| `stage-ui.js` | The caption (lower third) and card layers above the iframes. |
| `captions.js` | Caption text from the scenario and each cited source's frame state; the closing credits. |
| `preflight.js` | The pass before Play: every preset, every cited source, the EONET event, the warmed images. |
| `readiness.js` | TOUR-FIX-02: when a run may start, whether its clip may be used, and the report inside the `.webm`. |
| `tour-times.js` | Scene times from the run (not the perf dates). |
| `tour-messages.js` | The `lumi:tour/*` message contract and its validator. |
| `tour-presets.js` | The presets a tour may ask for: the existing `?perf=1` scenarios and the tour's own. |
| `tour-child.js` | The observatory side (loaded by the gate): commands, confirmations, `ready` after the first frame drawn. |
| `tour-client.js` | The director side for one observatory iframe. |
| `frame-state.js` | What an observatory reports about the frame on screen (runtime, sources with provenance and status, scene). |
| `recorder.js`, `export-clip.mjs` | LOT 63: the recording of a run (WebM) and its MP4 at constant 30 fps. |
| `public-status.js` | LOT 63: source statuses in plain words, for the tour only. |
| `dev-sources.js` | LOT 66: sources of the tour only (the Moon patch); production registry first, then this one. The site does not import it. |
| `tools/build-moon-patch.mjs` | LOT 66: builds `assets/moon/` from the PDS products (Range reads; stops on HTTP 429). |
| `assets/moon/` | LOT 66: the Schickard patch (albedo JPEG, relief, `manifest.json` with bbox, products, SHA-256). |
| `moon.html`, `moon/` | LOT 67: the Moon module (ephemeris, camera, shaders, scene); `adapters/moon-tour-adapter.js`. |
| `simulated-time.js` | LOT 67: `?at=` (development): the label, the file name and the marker; the export's refusal. |
| `tools/build-moon-region.mjs` | LOT 67: builds `assets/moon/region*` from the local CGI Moon Kit files. |
| `adapters/` | One adapter per observatory, on the page's existing `perfApi()`; `*-helpers.js` are their pure parts. |
| `audio/` | The score. |

## Style (owner, LOTs 59-63)

An observational documentary, not an advertisement. Main format 16:9 (1920x1080), 9:16 (1080x1920) as a second run.
On-screen text in English, as field notes: date, UTC time, place, source, provenance. No slogans, no sales adjectives,
no calls to action (`FORBIDDEN_WORDS` in `scenario.js`, enforced by the validator). Closing line: "Observed, not
invented.", then "luminomorphism.ro" as a quiet signature. Constellation: counts from the registry
("3 observed · 8 in research · 1 planned"). Credits: the sources the recording actually cited (registry titles), the
score, the recording date.

## Director rules (LOT 59)

- Clock: `ctx.currentTime - start` of the score in an AudioContext (not an audio element, not a frame count).
- Desktop: the next module starts hidden 4 s before its cut (or the beat's `leadSec`: 13 s for Himalaya), crossfades in over 1.6 s, then the old one is
  destroyed; at most 2 observatory iframes, and 2 only around a crossfade. Same module, other preset: a dip.
- Phone (or `mode=card`): no overlap; a neutral card covers the cut while the next module starts.
- A module not ready at its cut: a neutral card says "loading", the music goes on, the beat is logged missed (late
  when it arrives). A preset that cannot be shown: an "unavailable" card with the reason.
- Captions: one line per cited source, with its declared provenance and its own status. Living Earth publishes LIVE
  ("core-signals-ok") while EONET or the GIBS surface is still pending inside its grace (30 s / 60 s,
  `src/earth/earth-runtime-state.js`); the tour shows such a source as "loading (not yet received)", never LIVE.
- Clean frame (LOT 60): every observatory beat is shown with `chrome: { mode: 'none' }` (perfApi `setChrome`; goTo carries
  it): the page's interface is hidden, so every source on screen is cited by the caption. `labels: true` keeps the scene
  labels (Himalaya summits). The caption sits on a band; its contrast is checked (>= 4.5 on white).
- Earth presets of the tour (LOT 60): `terminator`, `living-earth` (sunlit disc), `eonet-event` (transition `move`: the
  camera flies on screen to the event pinned by the pre-flight, centred).
- `cue` (LOT 61): the director sends the beat's time on the score clock to the module (at the reveal, then every second).
- `everest-observed` (LOT 62, replaces the computed sunrise): the Sentinel-2 L2A image as captured on GLO-30, never relit;
  the acquisition date and hour are on screen. Ready only with the 20 m image on screen: a late image gives the loading card,
  an error or no clear pass the unavailable card. The pre-flight waits for it: the pass selection (session storage) is then
  reused; the pixels are read again by the page, so the beat has `leadSec: 13`.
- `everest-observed` (LOT 71): an orbit of 110 degrees about 12 km high (`adapters/everest-path.js`), on the score clock. The
  pre-flight (`tourWarm=1` on the Himalaya route) composes the 10 m bands of the same pass in a worker and keeps that one image in
  Cache Storage (`lumi-tour-everest-10m`, 12 requests, about 53 MB); the run reads it there, or keeps 20 m, and the caption says
  which. The two routes and the camps (`adapters/everest-overlay.js`) lie on the relief on screen; the labels are placed once for the
  whole beat. Data: `assets/everest/` (OpenStreetMap, ODbL: `LICENSE-ODbL.md`, `manifest.json`), built by
  `tools/build-everest-routes.mjs`. No sky is in the frame, so the caption does not name one.
- `preroll` and `still` (LOT 71): while Everest is on screen no module starts or ends in this page (each stalls the GPU process).
  Living Protein starts before the music and is parked (`display: none`) until 0.7 s before its cut; Living Earth, faded out and
  parked, is destroyed at the first card. At most 3 slots exist (phone: still 1).
- `p53-confidence` (LOT 62): the model's confident core, a turn of 1.5 degrees per second on the score clock; the colours
  change once (44 s), pLDDT to PAE relative to the DNA-binding domain, named in the caption; PDBe facts in its source line.
- `constellation.js` (LOT 62): the drawing of the card, only from the registry and taxonomy: families as rows, physical
  scales as columns, conceptual / network scales right of a divider; live lit and named, the others dim and unnamed.
- `himalaya-descent` (LOT 61): down to the minimum distance (3.1) with the regional Blue Marble and Terrarium tiles warmed
  by the pre-flight; live time in daylight, else the latest past 06:15 UTC. EONET markers are small, without the large glow.
- GIBS and Sentinel-2: the pages do not write them in the source-status store (its initial GIBS record is the gateway's
  FALLBACK), so the adapters report them from the page's own signals (`sourceStatus`). The GIBS surface is a static Blue
  Marble composite and the clouds a static image: neither is the Earth at the time of the run.
- Scene times are taken from the run (`tour-times.js`), never the fixed `?perf=1` dates.
- The WAV and `scenario.json` are read with `fetch` by the dev page: local development assets, not data feeds (the
  documented exception to the shared request runtime).

## Recording and export (LOT 63)

- The score is 55.833 s; `tailSec` (4.167 s) holds the end card still in silence: 60 s in all.
- Statuses on screen are in plain words (`public-status.js`): LIVE -> "retrieved <date>" (a physical model: "computed <date>"),
  LOCAL ASSET -> "bundled dataset", FALLBACK / OFFLINE -> "not available — <reason>". Provenance labels are unchanged, and so
  is the site.
- Record: open `dev/tour/tour.html?mode=crossfade` (local host), the stage at 1920x1080 device pixels, run Pre-flight, press
  Record and choose this tab. The picture is the stage (Region Capture), the sound the score from the AudioContext; WebM,
  VP9 + Opus, up to 30 fps (variable: the browser sends a frame when the picture changes). The file is downloaded with the
  UTC recording time in its name; keep it in `dev/tour/exports/` (ignored by git).
- 9:16: a second run with `?format=9x16` (1080x1920), not a crop: a 9:16 crop of the 16:9 picture keeps 607 of 1920 columns
  and cuts the captions. Data, times and the event are then those of that run, as its captions say.
- MP4 for Instagram / Facebook (H.264 High, AAC 48 kHz, constant 30 fps, 60 s, first frame = first instant of the score):
  `node dev/tour/export-clip.mjs dev/tour/exports/<clip>.webm`. It finds the score in the recorded sound (correlation) and
  runs FFmpeg on PATH; the command it prints, with the offset found, is:

```
ffmpeg -y -i clip.webm -filter_complex "[0:v]trim=start=OFFSET,setpts=PTS-OFFSET/TB,fps=30:start_time=0,tpad=stop_mode=clone:stop_duration=3,scale=1920:1080:flags=lanczos,setsar=1[v];[0:a]aresample=48000:async=1:first_pts=0,atrim=start=OFFSET,asetpts=PTS-STARTPTS,apad[a]" -map "[v]" -map "[a]" -t 60 -fps_mode cfr -r 30 -c:v libx264 -preset slow -crf 18 -profile:v high -pix_fmt yuv420p -g 60 -c:a aac -b:a 256k -ar 48000 -movflags +faststart clip-30cfr.mp4
```

- "Convert last clip" posts the WebM to the local proxy's `/convert-h264` (`?proxyBase=`, default `http://127.0.0.1:8787`; needs
  `H264_ENABLED=1` and the page's origin allowed). Its MP4 keeps the variable frame times and the lead before the score: for
  publication use the command above on the WebM (one encode less).

### Recording by hand, on the real GPU (LOT 64)

Windows, Microsoft Edge, a 1920x1080 screen. About 2 minutes; the pages request their real sources.

1. Close or minimise what may cover the window or pop up (turn on Do not disturb); mains power, "best performance". Nothing
   may lie over Edge during the run: a covered or hidden tab is drawn less often, or not at all.
2. Serve the repository root on this computer (any static server on a loopback address) and open
   `http://127.0.0.1:<port>/dev/tour/tour.html?mode=crossfade`. One tab, DevTools closed.
3. Check the GPU in `edge://gpu` (GL_RENDERER: the discrete card, not "SwiftShader" or "Microsoft Basic Render"). If needed:
   Windows Settings > Display > Graphics > Microsoft Edge > High performance, then restart Edge.
4. F11 (full screen). Page zoom: 80 % with Windows scaling at 125 % (150 %: 67 %, 100 %: 100 %).
5. Press **Pre-flight**; wait for "pre-flight report" with `ok: true` and `missing: []` (LOT 75), otherwise run it again. It is valid for
   30 minutes; Record refuses without it.
6. Press **Record**; in Edge's dialog allow this tab (a window or a screen is refused). Edge's bar appears: leave it.
7. Press the large **Start** (TOUR-FIX-01). The page goes to element full screen, the bar goes away, and the size is checked: the stage and
   the captured picture must be exactly 1920x1080 for 1 s. If they are not within 10 s nothing is recorded, and the screen says the size
   found and what to do. After the preroll the page inside every module is checked too; a wrong one is refused by its name.
   Then (TOUR-FIX-02) the screen lists the four modules, ready or waiting and for how many seconds. **The music and the recording start by
   themselves when all of them are ready** (10-30 s; at most 2 minutes). If one is not, nothing is recorded or saved and the screen
   says which and why. Press **Try again**: the tab stays shared and the pre-flight valid. After two refusals with the same reason
   look at the network, press Close, run Pre-flight again.
8. Hands off for the whole clip (LOT 75: 83 s in 16:9, then 2.5 s on the closing card; Space pauses). The `.webm` is downloaded when the end card is over; move it to `dev/tour/exports/`.
   **"Do not use this clip"** on the screen (TOUR-FIX-02) names what was missing: record again. That file is named `...-do-not-use.webm`.
9. In "run report": `clip.usable` true, `missedBeats` empty, `maxAbsCutDeviationMs` under 34, `size.kept` true. Then:

```
node dev/tour/export-clip.mjs dev/tour/exports/<clip>.webm
ffmpeg -nostdin -hide_banner -nostats -i dev/tour/exports/<clip>-30cfr.mp4 -vf freezedetect=n=-60dB:d=0.14 -an -f null -
```

freezedetect also reports 0-8 s (the almost still terminator), the black of the dips and the cards: these are the content.
The export refuses a clip whose own report says no (TOUR-FIX-02). A freeze during motion is a stall. Repeated frames are left as they are: no motion interpolation, no invented frames.

### 9:16 for Reels / Stories (LOT 72)

Layout: the apps cover the top ~8 %, the bottom ~22 % and a band of ~10 % on the right. In 9:16 the caption sits at the top
(0.115-0.38 of the height, at most 0.86 of the width), the SIMULATED TIME badge above it at the left, the subject in 0.40-0.76;
nothing is written in the bottom 22 % or in the right band (cards, labels, the OpenStreetMap attribution included). Each scene is
framed for the narrow frame (not a crop, not a zoom): Schickard and the Earth (a lower camera, a wider lens), the departure from the
Moon (it rises along the left edge and leaves at the top; the lens widens up to 40 degrees meanwhile), the descent (it ends on the
whole chain), the Everest orbit (framed on Summit, South Col, Camp III and Camp II; a steeper look so that the frame stays on the
10 m image). 16:9 is unchanged.

- Development runs, on the 1920x1080 monitor: `?format=9x16` in element full screen; the stage is 607x1080 CSS pixels, captured
  at 1062x1890 and scaled x1.78 by the export to 1080x1920. Good enough to check the layout and the motion, not for publication.
- Final 9:16 clip, native 1080x1920 (by hand): the exact steps are in "Final 9:16, the monitor turned (LOT 75)" below.

### Final 9:16, the monitor turned (LOT 75)

About 10 minutes. Real time: no `?at=` (the page then shows no SIMULATED TIME and the file is a final one).

1. Prepare Windows as in steps 1 and 3 above (nothing over Edge, Do not disturb, mains power, Edge on the discrete GPU).
2. Windows Settings > System > Display: select the monitor; **Display orientation: Portrait**. Check "Display resolution" reads
   1080 x 1920 and note "Scale" (100 %, 125 % or 150 %). Keep (confirm) the new orientation.
3. Serve the repository root as usual and open in Edge, on that monitor, one tab:
   `http://127.0.0.1:<port>/dev/tour/tour.html?mode=crossfade&format=9x16` (no `at=`, no `isolate=`).
4. F11. Page zoom for the scale of step 2: 100 % -> 100 %, 125 % -> 80 %, 150 % -> 67 % (Ctrl + minus / plus; Ctrl + 0 is 100 %).
5. DevTools closed. (TOUR-FIX-01: Start puts the page in element full screen and checks 1080x1920; nothing to type in a console.)
6. Press **Pre-flight**. Wait for "pre-flight report" in the panel (2-4 minutes): it must say `ok: true` and `missing: []`. If not,
   `missing` names what is not ready (a module that did not answer, the 10 m image, the EONET events...): press Pre-flight
   again. Record refuses a pre-flight that is not ok or more than 30 minutes old.
7. Press **Record**, allow this tab, then press the large **Start** (as in steps 6 and 7 of "Recording by hand"; here the size must be
   exactly 1080x1920). In the panel, "encoder" says what the recorder took (the bit rate).
   The four modules are then prepared; a refusal, **Try again** and "Do not use this clip" are as in steps 7 and 8 there.
8. Hands off for about 100 s (the clip is 94 s, then 2.5 s on the closing card). The `.webm` is downloaded when it is over:
   move it to `dev/tour/exports/`. Copy "run report" from the panel (`missedBeats` empty, `maxAbsCutDeviationMs` under 34).
9. `node dev/tour/export-clip.mjs dev/tour/exports/<clip>.webm`. A final file prints `"final": true, "clonedFrames": 0,
   "scaled": false` and writes `<clip>-30cfr.mp4`; "export refused (final file ...)" gives the reason (the capture was not
   1080x1920, or the recording ended too early) and writes nothing.
10. The freezedetect command above on the MP4.
11. Display orientation back to **Landscape**.

Send back: the `.webm` and `.mp4` names, and from the panel "pre-flight report" (`ok`, `missing`), "capture", "encoder" and
"run report".

### The documentary form and the final export (LOT 74)

- On screen: one typed line per shot - place · date · UTC time · provenance (the word of the main layer; `fallback` when that layer
  is not available) - typed from the cut at 40 letters/s on the score clock, faster only when needed to be whole 3 s before the next
  cut (`captions.js` `typingPlan`); `?typeface=mono` (Cascadia Mono / Consolas, local Windows fonts) or `?typeface=inter`.
  Everything the former captions and credits said goes to the roll.
- From 48 s (the cut after Protein, on the score) the credits roll over the constellation: the sources by chapter (Moon, Earth,
  Himalaya & Everest, Protein), the platform count, How this was filmed, Methods, Algorithms, the score, the recording; it goes on
  after the score in silence, then the closing card on black (`roll.js`; the clip ends at `clipEndSec`, per format: 104 s in
  16:9, 122 s in 9:16). The roll moves a whole number of device pixels every 1/60 s of the score clock. It is built from 3 s
  before its cut, a step per frame: each block laid out (hidden text), then drawn once into a canvas of its own; the
  constellation too. What is seen is one canvas, redrawn every frame from those (sky with its drift, lit points, the text through
  the window's fade): nothing in the page moves. Moving laid-out text, then moving canvas layers, held the recorded picture
  ~0.2 s now and then (while the page itself stepped on every frame); with one redrawn canvas the MP4 steps on every frame
  (LOT 74 runs: 6 px/frame in 16:9, 8 px in 9:16, no repeated frame). Its GPU pipelines are compiled in the preroll (a sample
  roll at opacity 0.004, then removed). A lit point under the text column fades to 35 %; the text never fades.
- The typed line is fitted to its band at the cut (one line), down to 2.4 % of the stage's short side; only a line too long
  even then wraps (in 9:16, a long EONET title with the SIMULATED TIME prefix).
- **Final file = a recording without simulated time.** `export-clip.mjs` only trims it to the score and encodes it; it refuses it
  (error, no file) if the end would need cloned frames or the picture would be scaled. A final 9:16 file therefore needs the
  monitor turned (native 1080x1920 capture, above). A `-simulated` development export may pad and scale and prints
  `clonedFrames` and `scale`. The captured frames are timed on the capture's own 60 Hz grid (fitted to their timestamps; a late
  timestamp back to its place, a lost frame left lost) and the start (sound and picture together) is moved earlier by under
  1/60 s, so each frame sits inside a 30 frames/s slot (`frameGrid`; printed as `grid`: `shiftMs`, `rateHz`, `maxMoveMs`,
  `repaired`). Pictures are untouched, only their times. Before, a captured frame at the edge of a slot fell in one or the other
  with the timestamps' jitter (1-2 ms, now and then ~10 ms) and the roll stepped 3 + 9 px for 6 + 6.

### Credits as in a film (LOT 74b)

- The roll credits; it does not describe the scenes. Each source once, in the chapter where it first appears: role | name ·
  provenance word (`observed`, `reconstructed`, `computed` for a physical model, `predicted`, `interpretive`, `reported`), its
  licence below in its essential form (the licence name and every notice the source requires: Copernicus DLR/Airbus, ODbL, the
  Sentinel notice with its year, CC BY-NC 3.0 IGO for the sky, CC BY-SA 4.0 for HYG). Roles, short names and licences:
  `captions.js` `ROLL_CREDITS`. Methods and Algorithms: one line each, role | method, author, year.
- 16:9: two columns about the centre axis, the role on the left (aligned right, dimmer), the name on the right (aligned left);
  How this was filmed in one centred column; chapter titles centred. 9:16: the role above the name (smaller, dimmer), tight within
  a pair, wider between chapters.
- Target: credits ≤ ~30 s in 16:9, ≤ ~40 s in 9:16, each line ~5.4 s on screen (tick 3 px / 4 device px per 1/60 s):
  `roll.sec` 31 s / 42 s (native 9:16, 1080x1920: 41.1 s at 4 px), the clip ends at 83 s / 94 s.
- The constellation behind at ~20-25 % (lines and nodes recognisable); a lit node on the row of a line of text (within 16 px of it
  vertically, beside it or between the columns too: `inkDistance`, `ROLL.inkPad`) shows at 35 %, full 20 px farther (the gaps
  between lines and blocks); the text never fades. Fading only near the letters left nodes half lit 6-20 px from them: contrast
  4.07 measured on the first 16:9 MP4.
- **Publishing:** fără monetizare și fără promovare plătită a clipului (licența Gaia DR2 e necomercială). The sky is NASA SVS Deep
  Star Maps 2020, built on Gaia DR2 (CC BY-NC 3.0 IGO); the stars are HYG v4.4 (CC BY-SA 4.0). See `NOTICE.md`, Real Sky.

### Stability (LOT 75)

- **Pre-flight:** ready only if every preset was shown **and** every image or feed was warmed (`ok`); otherwise `missing` names
  each item in a sentence. Every step that could wait for ever has a deadline (`STEP_LIMITS`: start 120 s, preset 150 s,
  teardown 20 s), so it always ends with a report; `steps` gives where the time went (ms from the start). LOT 73 f6c recorded
  with Himalaya and Protein "no ready within 90 s" because `ok` ignored the warm rows and Record did not look at it. Now
  **Record refuses** (`recordingRefusal`) without a pre-flight of the page, with something missing, or one older than 30 min.
  10 consecutive pre-flights (fresh Edge profile each, cold cache, real time) all ok in 42-49 s: Moon 3.6-4.1 s, Earth
  16.3-17.4 s, Himalaya 19.4-26.0 s (the 10 m image 17.7-24.3 s), Protein 2.1-3.8 s; no failed request; the LOT 73 hang was
  not reproduced.
- **Recorder:** asks for 18 Mbit/s at a constant rate (`videoBitrateMode: 'constant'`). Edge 158 has no `videoBitrateMode` (the
  option is ignored, the property absent) and reads back `videoBitsPerSecond` as asked, but its H.264 encoder takes it as a
  ceiling: 3.8-8.7 Mbit/s spent in the runs, from run to run. At 3.8 (LOT 74b, 9:16) it left fragments of the scrolling text on
  its 16 px block grid. What the recorder took is printed ("encoder"); the bit rate actually spent is only seen in the
  file, so look at the scrolling roll of the MP4 (the export does not check it). The real fix (an encoder of our own with a
  constant bit rate, WebCodecs) is a recorder change for its own lot.
- **The end of the recording:** a still tab is captured about once a second, so the closing card is held 2.5 s past the clip
  end (was 0.6 s: the last frame came 0.15 s before the end and a final export would have refused 4-5 cloned frames).

### What the real rehearsal showed (LOT 76)

- **"fallback" on the descent (r1, 25.5-27 s):** nothing fell back. Living Earth draws ETOPO 2022 as its relief and switches the
  Terrarium tiles on only below distance 4.6 (`src/earth/terrarium-relief.js`); the descent starts farther out. The caption took
  Terrarium "not shown at this distance" for a missing layer. Now `caption.primary` may list the layers that take turns on screen
  (`["terrariumTiles", "etopo"]`, one provenance, checked by the validator): the word stands while one of them is on screen and
  available; a layer off by design is not "fallback", and not "not fully available" in the credits. The descent cites ETOPO 2022.
- **The pre-flight reads each shot as the recording shows it:** a frame every 0.5 s for the shot's length - a move or a dip from its
  cut (it plays while its preset runs), any other shot from its ready (it was prepared before). A main layer not on screen in any
  of them: `caption main layer (<preset>)` is missing, Record refuses. A slow answer (the page busy loading tiles) is asked again.
- **The EONET event in daylight:** shown on the live globe at the time of the recording, so chosen among the events with the Sun at
  least 10 deg up at the event now and 35 min on (Astronomy Engine, the module the page loads), then by the reel's editorial
  criteria. None in daylight: the editorial choice is said "night-side" and the pre-flight refuses it. `?tourEonet=` (tests) is
  kept as pinned. The globe's clouds are the static Blue Marble clouds: the event is shown by its mark on the lit disc, not imaged.
- **The export checks the credits** (`clip-check.mjs`, after the encode): lowest raw contrast of the scrolling text (at least 4.5)
  and encoder dashes on the 16 px grid (none). `check` in the output, `WARNING ... re-record` on stderr; the file is kept.
  Measured: r1 5.35 / 0, d1 5.04 / 0, c4 5.26 / 0, c5 4.56 / 33 dashes (warned).

### The EONET shot (LOT 77)

- **Framing:** in v4 (1009Z) the 6.5 s move from the dawn terminator to Bertrand (about 140 deg) left the event at the edge of the
  disc at 20 s. The shot now opens behind a dip on the disc with the event 16 deg off centre (9:16: 8 deg, its narrow width), on
  the side of the terminator camera, then the same slow arc and push-in (6.5 s, 6.6 -> 3.9): the event stays in the central third
  of the frame for the whole shot, in 9:16 also in the subject zone (0.40-0.76 of the height) - checked by tests on three events
  of the feed and three at 2027-01-02 15:00 UTC, with the page's own camera flight and field of view.
- **Provenance:** the line and the credit row say **reported** - the position and the time come from the EONET record; the
  clouds on the globe are the static Blue Marble clouds, not the event. (The platform registry still says observed for EONET.)

- **Repair (export):** a capture far from 60 frames/s (v6, 9:16 in a landscape window: 39.7 frames/s, 1542 runs on the frame grid)
  made an FFmpeg command too long for Windows (ENAMETOOLONG), and the export exited 1 without a word. Now a final file refuses an
  irregular capture (more than 200 runs: record again), a -simulated one keeps the plain timestamps and says so, and a failure to
  start FFmpeg is printed.

**The clip is frozen (LOT 77).** From here on: repairs only, no new feature. The one approved exception: the VIIRS surface of
LOT 78 (a tour parameter).

### Yesterday's VIIRS day (LOT 78)

`tour.html?surface=viirs` opens Living Earth with `?surface=viirs`: the surface is the true colour of the latest complete UTC day
(the day before the UTC day of now - 6 h), NOAA-21 VIIRS Corrected Reflectance from NASA GIBS, its gaps filled from NOAA-20; what
neither covers stays Blue Marble, dimmed and hatched. Without `?surface=viirs` nothing changes (Blue Marble, as in LOT 77).

- **Provenance:** observed, one daily mosaic of several passes; the seams between passes and the sun-glint bands are real and stay
  visible. The EONET line becomes one line: `<EVENT> · <date> · reported · VIIRS <day> observed` (the event as reported, the
  image as observed, each with its own day). The roll adds "Surface, yesterday" with the GIBS acknowledgement.
- **While it is shown:** the static clouds are off where the day is observed (day side), the night side keeps Black Marble, and
  the regional Blue Marble detail is off (the pre-flight expects it off).
- **Pre-flight:** a row "GIBS VIIRS surface (yesterday)" waits for the day to be on the globe (or says it is unavailable).

### The size of the picture and the 0.25 s pauses (TOUR-FIX-01)

Measured on 31 December 2026: Edge 159.0.4402.78, GTX 1650, 1920x1080 at 125 %.

- Two faults, one origin: the sharing bar takes ~50 px of the height. The stage then becomes 1832x1030 or 1826x1026, and a module mounted
  before the size changes can keep the old one (black beside it).
- At 1832x1030 the capture lost ~250 ms at every start and end of an opacity transition (11 places, the same in every run). In a trace of
  32.0 s the page drew on time and the compositor drew 14-16 frames in each pause; the capture refused all of them ("FpsRateLimited").
  Same page and session, only the size of the stage changed: 1831.1x1030 (captured 1832x1030) pauses; 1760x990, 1831x1030 at the left
  edge and 1919.55x1079.75 (captured 1920x1080) do not. Why Edge does it at that size is not known.
- `will-change: opacity` on the slots changes nothing (same 11 pauses): not kept. The slots are composed as before.
- The repair is the size: Record, then Start (stage-size.js). Three runs with `isolate=alternate` and three with `isolate=off`, through the
  real dialog and with F11: 1920x1080, no pause over 50 ms while the picture moves, all exported final, none cloned, none scaled.
  Frames over 25 ms: 7-8 with alternate, 10-17 with off. Recommended: alternate, the default.
- What stays: at 24.64 s, 250-290 ms without a new frame. The picture is black and still (the middle of the dip: the view is faded out and
  not ready again), so there is nothing to capture; the clip of 5 December has the same. After it the view appears at once, not over
  0.6 s: the page was parked at the end of the fade (LOT 71), and a transition does not run from `display: none`. Left as approved.

### No recording unless every scene is ready (TOUR-FIX-02)

The recording of 31 December, 1013Z: Living Earth not ready at 8.9 s, no EONET event, no Everest, the protein at 42 s, the page's
"Loading NASA EONET live events..." over the Himalaya; the export passed. `preroll()` answered for the first module only, and the page
started the music whatever it answered.

- **Before** (`readiness.js`): the preroll answers for all four modules, and a module's "ready" is confirmed on its page: Living Earth has
  the EONET events, the event of the pre-flight and its surface; Everest the 10 m image; the main layer of the caption is on screen.
  Otherwise neither the music nor the recorder starts, in Play too; **Try again** repeats the preroll only.
- **After**: a scene missing, over 2 s late, with an error, without its main layer or with another event, a run cut short or a size not
  kept: "Do not use this clip". The verdict is an EBML Void element at the end of the `.webm` (players and FFmpeg skip it), not a second
  file: nothing to lose or mismatch, and the browser does not ask about several downloads. `export-clip.mjs` refuses a clip that says
  no, a damaged report, and a final clip without one; `--without-report` accepts only the last (recordings made before this).
- **Why EONET was late.** The page keeps the answer (IndexedDB) but uses it as it is for 1 minute only; the run comes later, so NASA is asked
  again, three attempts of 15 s, and only then (47 s) is the kept answer used. Reproduced with NASA silent: the music started after
  10.9 s with 0 events. NASA itself was irregular that day: 1.4-13.6 s for an answer, and in four of the pre-flights the events
  came 40-82 s after the page had started. After its three attempts the page does not ask again.
- **Now** (`adapters/eonet-answer.js`): the live request has 8 s; then the page is told, for the length of one load, that it has no network
  (its own `runtimeControl`), and gives the answer it kept in the pre-flight, at most 30 minutes old, with the time it was received
  (`eonet.from`, `eonet.receivedAt` in the report). Too old or not kept: NASA is asked until 60 s, then a refusal. The pre-flight waits
  up to 100 s and asks again after a failure. The loading line is hidden with the page's interface.
- **What the run asks for again** after the pre-flight (measured, preroll):

| Source | In the run |
| --- | --- |
| EONET | asked again (75 kB); the pre-flight's answer when slow |
| Sentinel-2, 20 m | asked again, 9-15 MB: the browser does not keep these partial (Range) answers |
| Sentinel-2, 10 m | from the pre-flight (Cache Storage) |
| AlphaFold, UniProt, PDBe | from IndexedDB, no request |
| GIBS Blue Marble | from the browser's cache (3 days) |
| GIBS Black Marble | asked again, 1.2 MB (sent with `no-store`) |
| Terrarium | from the browser's cache, all or about half (1.9 MB asked again) |
| Files of the local server | read again (`no-store`), 72 MB: about 1 s more (11.0 and 9.7 s to the music; kept by the browser 10.3 and 8.8 s) |

  So without a network after the pre-flight Everest cannot be prepared, and the run is refused. Keeping the 20 m bands needs a change in
  `src/himalaya/` (sentinel-client.js), not made here.
- **Three real recordings** of 31 December 2026 (1204Z, 1208Z, 1502Z; Edge 159, GTX 1650, 1920x1080): from Start to the music 16.7, 14.4 and
  10.7 s; every scene shown, cuts within 12 ms, all exported final, none cloned, none scaled. Longest pause while the picture moves: 51 ms
  (one, at 28.3 s of 1204Z), under 45 ms in 1208Z, 50 ms in 1502Z; the black hold at 24.64 s stays (250-252 ms).

## Processes (LOT 65)

Observatories on one origin share one JavaScript thread: Living Himalaya preparing hidden (relief, Sentinel-2 mosaic) stalled
the Earth on screen. Open the tour on `http://localhost:<port>` or `http://127.0.0.1:<port>`: by default (`?isolate=alternate`)
Himalaya loads from the other of the two, so Edge gives it another process; `?isolate=off` (one origin) and `?isolate=modules`
(all on the other) are for comparisons. Messages are accepted from that one exact origin only (`tour-origins.js`). The server
must answer on both names. Himalaya is prepared 13 s ahead (`leadSec`).

Edge draws a frame of another process about once per second while it is not drawn on the page (opacity 0, or covered by an
opaque card), and its preparation then takes seconds more. So a waiting isolated slot stays drawn: 2 x 2 px of the
top left corner at 1 % opacity. These 4 pixels of the recording are not exactly the module on screen. Once on screen, an
isolated slot fades to 1 %, not 0, until it is destroyed. A module late at its cut is covered by the "loading" card and is
slowed again: hence the lead.

## Message contract (`lumi:tour/*`, version 1)

Every message: `{ type, v: 1, id, observatory }`, exact keys, same origin, the expected window as the source.

| Direction | Kind | Fields | Meaning |
| --- | --- | --- | --- |
| director → observatory | `goTo` | `preset` | apply a preset |
| director → observatory | `pause` / `resume` | — | stop / restart the observatory's own motion |
| director → observatory | `cue` | `t` | the beat's time (s) on the score clock |
| director → observatory | `frameState` | — | ask for the frame state |
| observatory → director | `ack` | `ok`, `error?`, `effect?` | the confirmation of every command (same id); an invalid command from the right window is refused with `ok: false` and the reason |
| observatory → director | `ready` | `preset`, `ok`, `error?`, `frame` | after the first frame drawn with the preset's data, or `ok: false` with the reason |
| observatory → director | `frameState` | `frame` | the answer to `frameState` |

`frame`: `{ observatory, at, preset, paused, runtime: { state, phase, reason, updated } | null, sources: [{ id, title,
provenance, provenanceLabel, status }], scene }`. The runtime is the observatory's own published record (LIVE only when
the module said so); each source carries its declared provenance (`SOURCE_DEFINITIONS`) and its status as stored.

`pause` / `resume`: Living Earth stops and restores its auto-rotation and data-rhythm camera; Living Himalaya freezes and
restores its scene clock (perfApi `pauseClock` / `resumeClock`, LOT 59); Living Protein stops and restores its slow spin
(perfApi `setSpin` / `spinning`, LOT 59).

## Audio

| | |
| --- | --- |
| File | `audio/manifesto-score.wav` (the owner's original score, no voice) |
| Format | WAV PCM, 2 channels, 48 kHz, 16 bit; 55.833 s |
| Size | 10,725,810 bytes (`fmt ` + `data` + a `C2PA` Content Credentials chunk of 5,758 bytes added when it was written) |
| SHA-256 of the file | `602a71ea7c4c99b203b35330d60d24c70ee3bafbac5d2483e59ece5fbb99a5a5` |
| SHA-256 of the `data` chunk (10,720,000 bytes PCM) | `5cb3d833c8cf60d4433c1a81a5376b6bba7ed2ff5f5ac628e34b8660605b5177` |

The file is kept byte for byte (`.gitattributes`: `*.wav binary`); the C2PA chunk stays. The PCM hash identifies the
samples independently of the metadata chunks.

Score map (owner): drone in A, a breathing cycle of about 8 s, a soft peak at about 20 s, the climax at about 37 s, a
harmonic shift to F at 40-48 s, fade-out from about 53.5 s.

## The Moon (LOT 67)

0-5.10 s Schickard, 5.10-8.95 s the flight, 8.95-16 s the terminator of Living Earth; nothing changes from 16 s. The whole-disc
beat is gone. `moon.html` loads from the other local origin, and Living Earth is prepared hidden before the music
(`leadSec` 8.95), so the Moon and the Earth are both ready at 0 s. No external request is made for the Moon.

- One instant: the time of the run, taken when the first Moon preset is applied, for the Sun, the Earth, the phases, the Moon's
  orientation (libration) and the shadows (Astronomy Engine). Only the camera's time is compressed. The terminator of Living
  Earth takes its own time a few seconds later in the same preparation.
- Real kilometres. The Earth has its real place, phase and angular size; the field of view changes (27 to 38 degrees) as a lens does.
- Inside the patch: WAC 643 nm reflectance, SLDEM2015 relief, lunar-Lambert light computed for the scene (McEwen), shadows cast by the
  relief with the Sun's real angular radius on heights read through a cubic B-spline (no 118 m steps).
- Outside: the CGI Moon Kit luminance, colour discarded, mapped to reflectance by a linear fit on the patch (r 0.98, residual
  about 3 %), LOLA 16 px/deg around it; 22 km of transition at the patch edge. It is much less sharp (2.7 km per pixel).
  Interpretive, and the caption says so.
- The last frame of the flight has the position, target, up and field of view of the terminator camera
  (`tests/tour-lot67.test.js`). The pictures differ (stars, clouds' drift, GIBS surface, bloom), so the two views meet in a 0.6 s
  crossfade with the Moon module whole beneath (`match` in the scenario).
- LOT 69: in the flight u = ln(distance to the Moon / distance to the Earth), centre to centre, is linear in time (ramps of 1 s at the
  departure and 0.3 s at the arrival): near the Moon the distance to it grows exponentially, near the Earth the distance to it falls
  exponentially. In between the Earth's diameter barely changes for 2 s (it even shrinks by a few per cent: the path is an arc). The
  opening move runs on for 0.5 s of the flight, so nothing stops at 5.10 s. The limb stays at the side of the frame for about 1.1 s;
  the turn of the frame is uniform after 0.4 s (about 55-65 degrees per second), the roll giving way where the sight line swings.
- LOT 69: from 7.3 s, the Moon out of the frame, what only it needs is released one item every 4 frames, so that removing the page
  frees little at once. At about 11 s, covered, it is told (a cue far past the flight) to give back the rest in steps and end its
  WebGL context; the frame is removed 4 s later, at about 15 s.
- LOT 68: while it waits, the terminator is drawn whole at 0.4 % over the Moon (at most one level of 255). Clipped or at opacity 0,
  Edge rasters its page at the first visible frame, and that held the GPU process for 90-330 ms. Its removal starts 1.5 s after
  the crossfade.
- LOT 70: the sky of the Moon beats is the real sky of Living Earth (`createRealSky`: same map, catalogue, orientation, point size and
  scene values, +19 stops relative to the Earth), divided by the frame's exposure so that its brightness is constant. At the true
  exposure of the sunlit ground no star would show. The caption row carries its status.
  The bloom of Living Earth (stars, sunlit clouds) is drawn too, before the Moon.
- LOT 70: the terminator's camera is set again until the page's damped controls rest: they went on turning it 0.2-0.3 degrees (5-7 px of sky).
- LOT 70: the recording is H.264 at 60 frames/s in WebM (VP9 at 30 without it); the final file stays at 30.
- LOT 70: the marks of the EONET beat are drawn once while the terminator waits: their shader programs, compiled at the first draw, held
  the page for 50-117 ms at 16 s when the driver had not cached them.

**Simulated time (development):** `tour.html?at=2027-01-02T15:00Z` sets the Moon and the terminator; from 16 s the beats keep the real
time (no EONET event exists at a later date). Every frame carries a SIMULATED TIME badge, every caption and card starts with it,
the WebM is named `-simulated` and carries a marker, and `export-clip.mjs` refuses a marked recording whose name does not say so
(its MP4 ends in `-simulated.mp4`). The marker is in the WebM only: a file converted by other means keeps the badge in its picture.
The final recording is made at the real hour, without `?at=`.

## Moon patch (LOT 66)

Schickard, 49-40 S, 298.4-311.4 E (273 x 281 km; the crater is wider than 200 km). Rebuild:
`node dev/tour/tools/build-moon-patch.mjs` (about 330 MB of Range reads the first time, kept in `tmp/lot66/raw`;
`--offline` uses that cache only).

| Layer | Product | Provenance | Credit |
| --- | --- | --- | --- |
| albedo, 99.75 m/px | LRO WAC Empirically Normalized, 643 nm, v1.2 | observed (a composite, not one moment) | NASA/GSFC/Arizona State University |
| relief, 118.45 m/px | SLDEM2015, 256 px/deg, V2.0 | reconstructed | NASA's LOLA Team and JAXA's SELENE/Kaguya Team |

Terms: both are PDS archive data in the public domain (LROC terms page; PDS Geosciences FAQ). The SLDEM2015 label itself
states no licence. The sunlight on the patch is computed.

Citations (also in `manifest.json` and `dev-sources.js`):

- Boyd, A. K., Robinson, M. S., Sato, H. (2012), Lunar Reconnaissance Orbiter Wide Angle Camera Photometry: An Empirical
  Solution, LPSC 43, abstract 2795.
- Barker, M. K., Mazarico, E., Neumann, G. A., Zuber, M. T., Haruyama, J., Smith, D. E. (2016), A new lunar digital
  elevation model from the Lunar Orbiter Laser Altimeter and SELENE Terrain Camera, Icarus 273, 346-355.
