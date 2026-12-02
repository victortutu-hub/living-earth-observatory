# docs/perf: real-device performance reports

These are reports from the in-page harness (`?perf=1`). The reports in this folder use schemas `lumi-earth-perf/1`
(Earth) and `lumi-himalaya-perf/1` (the older gateway ones). Since LOT 32, new reports are `/2`. A `/2` report adds
`gpu.vsyncWaitSamples`, `gpu.meanExclVsyncMs` and `gpuVsyncNote` (see below). Since LOT 45, new Earth reports are
`lumi-earth-perf/3` (see "Reading the GPU figures"). The validators accept `/1`, `/2` and (Earth) `/3`.
The JSON files are kept byte-for-byte: `.gitattributes` sets `docs/perf/*.json -text`, and the reports cited by
the registry have their SHA-256 there.

## Living Protein: `lumi-protein-perf/1` (LOT 55)

`living-protein.html?perf=1`. Six scenarios (A–D: the four proteins; E: p53 with the PAE map and its relative mode;
F: p53 in the observed mode), the GPU figures of `/3` below (modes, controlled render as the headline), the CPU time
of the render call per frame, an approximate memory figure, the page visibility / focus, the model load times (cold:
the first model of the page load; warm: p53 again in the same session) and every Living Protein layout check, once per
drawer section (`layout.states`). The panel shows the SHA-256 of the downloaded file. A report counts for the
`mobile` criterion only from a real phone in its mobile layout with every check passed; `tools/validate-registry.mjs`
also checks that each registry entry equals its report (LOT 55). Since LOT 56 the two 2026-12-02 reports below are in
the registry (`OBSERVATORY_MEASURED['living-protein']`).

## 2026-12-02 (LOT 56): Living Protein on production, deploy-himalaya-39

Two `lumi-protein-perf/1` reports, owner runs on `https://luminomorphism.ro/living-protein.html?perf=1` (stylesheet
`lot54protein1`), delivered as the downloaded files and committed byte for byte. Both pass
`validateProteinPerfReport` (0 errors, embedded `validation: []`), `headless: false`, the page visible and focused,
0 hidden samples, scenarios A–F all valid, every layout check passed in the 4 drawer states (32 of 32). They tick
`mobile` and `measured-performance` (Living Protein 12 of 12).

**Desktop** (GTX 1650, ANGLE D3D11, Edge 158 on Windows, 1528 x 698, devicePixelRatio 1.25, canvas 1910 x 872):

| Scenario | Mean FPS | Frames > 33 ms | Longest frame | Controlled render p50 (headline) | Low mode p50 | CPU render call p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| A p53 | 60 | 0 | 16.9 ms | 0.20 ms | 0.63 ms | 0.2 / 0.4 ms |
| B hemoglobin α | 60 | 0 | 17.3 ms | 0.52 ms | 0.56 ms | 0.2 / 0.3 ms |
| C lysozyme C | 60 | 0 | 16.9 ms | 0.17 ms | 0.54 ms | 0.1 / 0.3 ms |
| D carbonic anhydrase 2 | 60 | 0 | 16.8 ms | 0.63 ms | 0.65 ms | 0.2 / 0.3 ms |
| E p53, PAE relative | 60 | 0 | 16.8 ms | 0.60 ms | 0.64 ms | 0.1 / 0.3 ms |
| F p53, observed | 60 | 0 | 16.9 ms | 0.60 ms | 0.64 ms | 0.1 / 0.3 ms |

- Controlled render 0.17 to 0.63 ms: the GPU cost of a frame is well under 1 ms; every scenario is vsync-limited
  (60 Hz display). Phase collisions: 2 samples of 600 in A (0.3 %), none elsewhere; 0 vsync waits.
- JavaScript heap (approximate): 11.8 to 23.0 MiB used.

**Phone** (Adreno 740, Edge Android 158, 360 x 615, devicePixelRatio 4, canvas 720 x 1232, mobile layout):

| Scenario | Mean FPS | Frames > 33 ms | Longest frame | CPU render call mean / p95 |
| --- | --- | --- | --- | --- |
| A | 60 | 0 | 16.8 ms | 0.30 / 0.4 ms |
| B | 60 | 0 | 16.8 ms | 0.18 / 0.3 ms |
| C | 60 | 0 | 16.8 ms | 0.15 / 0.3 ms |
| D | 60 | 0 | 16.8 ms | 0.20 / 0.3 ms |
| E | 60 | 0 | 16.8 ms | 0.17 / 0.3 ms |
| F | 60 | 0 | 16.8 ms | 0.20 / 0.3 ms |

- No GPU timer on this device: `gpu` is null, `gpuNote` "GPU timer unavailable"; the CPU time of the render call
  (~0.2 to 0.3 ms per frame) is the only cost figure.
- The JavaScript memory on Android is rounded by the browser (26,000,000 / 39,600,000 bytes in every scenario): not
  measurable here.
- The phone bar passes the LOT 54 contrast rule (min 7.51, rule 4.5). On the desktop bar the rule does not apply; its
  worst case is 2.33 ("Return to Atlas"), left to the cleanup in the roadmap.

**Model load** (first model of the page load, ms since the navigation start; again = p53 reloaded in scenario E):

| Run | First model shown | Source | Again |
| --- | --- | --- | --- |
| Desktop | 534 ms | browser cache | 39 ms |
| Phone | 628 ms | browser cache | 43 ms |

Both first loads came from the browser cache of an earlier visit, not the network: a cold network load is not
measured (listed under "Not measured" in the registry).

An earlier phone run the same day (11:14, scenarios B, C and E invalid: the tab was hidden) is not used.

## Reading the GPU figures (LOT 44, LOT 45)

The GPU timer (`TIME_ELAPSED` around the render, ANGLE D3D11 on the GTX 1650) gives samples in three modes.
Only the first is the cost of the render:

| Mode | Typical value (GTX 1650) | What it is | `/3` field |
| --- | --- | --- | --- |
| Low mode | ~3.5 ms (from an idle GPU); ~2.8 ms with the GPU already busy | the render itself | `gpuModes.lowModeP50Ms` |
| Phase collision, 5 to 12 ms | ~7 ms, often for a whole scenario | the submission lands on another GPU load or wait outside the scene; it disappears when the submission moves by 2 ms, and not with `gl.finish()`: **a phase collision, not cost** | `gpuModes.phaseCollisionPct` |
| Vsync wait | ~16.3 ms at 60 Hz (>= 0.9 × the refresh interval) | the wait for the display | `gpuModes.vsyncWaitPct`, `gpu.vsyncWaitSamples` |

The 5 and 12 ms limits are named constants (`PHASE_COLLISION_MIN_MS`, `PHASE_COLLISION_MAX_MS` in
`src/core/perf/perf-stats.js`). A `/3` report also carries:
- `controlledRenderMs`, the **headline**: 16 renders back to back after the window, the first dropped, p50 and p90
  (the method of the sky cost). It does not depend on the phase against the display.
- `fieldsUpdateMs` (B): the GPU work of the wind and currents layers (GPGPU and trails). It runs before the render and
  is not in the render timer. It is measured the same controlled way (16 updates, the first dropped).
- `totalGpuMs`: render + fields (`controlledMs`, `lowModeMs`).
- `excludedHiddenSamples`: samples taken while the page was hidden or not focused, left out and counted.
- `device.browser`, `device.angleBackend` and `report.headline` (controlled render and low mode per scenario).

The raw p50 (`gpu.p50Ms`) stays in the JSON as a field; it is not the headline.

**Rule for a measurement run:** one tab, no other GPU load (video, games, other 3D pages), the page visible and
focused for the whole run.

LOT 44 also found that a second timer in the frame loop moves the render timer itself: an extra query pair before
the render added ~1.5 ms to every sample (LOT 45, first design). The field layers are therefore timed outside the
loop.

| File | Device / browser | Origin | SHA-256 |
| --- | --- | --- | --- |
| 2026-11-19-earth-desktop-gtx1650-edge157.json | GTX 1650, Edge 157 | production | (see capability-registry) |
| 2026-11-19-earth-mobile-adreno740-edge157.json | Adreno 740, Edge 157 | production | (see capability-registry) |
| 2026-11-23-earth-desktop-gtx1650-edge158-run1.json | GTX 1650, Edge 158 | production (deploy-himalaya-24) | `97e9d9900866f79ef6ccf0a389bf7dffce84ff3e7f460add653dce99c4a7b49c` |
| 2026-11-23-earth-desktop-gtx1650-edge158-run2.json | GTX 1650, Edge 158 | production (deploy-himalaya-24) | `645b3f02539245c958fd058c58f8d9b5d223a73e703808aec3da9bb497d6f96a` |
| 2026-11-23-earth-desktop-gtx1650-edge158-run3.json | GTX 1650, Edge 158 | production (deploy-himalaya-24) | `00d8b1c749ddee44be9c761bf212f8c9bec41b3bae38339889634cee2093e1e8` |
| 2026-11-25-earth-desktop-gtx1650-edge158-lot41.json | GTX 1650, Edge 158 | production (deploy-himalaya-31, LOT 41) | `ef2a3efd7d8cbf9b3718b22bd4d605bae7e82761488733663369364f4e7fcff3` |
| 2026-11-25-earth-mobile-adreno740-edgea158-lot41.json | Adreno 740, Edge Android 158 | production (deploy-himalaya-31, LOT 41) | `ba6a35537ca6f769edfd6a425fb54bb28114bc7c82dfec04e5023cf6974375e1` |
| 2026-11-27-earth-desktop-gtx1650-chrome158-lot45-local.json | GTX 1650, Chrome 158 (`/3`) | local (LOT 45 verification) | `f6beb1402acac686ab587fea1a53f7e4660244603b193c5cdcbb96e256a815ab` |
| 2026-12-02-protein-desktop-gtx1650-edge158-lot55.json | GTX 1650, Edge 158 (`lumi-protein-perf/1`) | production (deploy-himalaya-39), in the registry | `509062ce609db26b9b62bb36c46fccaad82f7c1284967fb6acc5486c9e75cb15` |
| 2026-12-02-protein-mobile-adreno740-edgea158-lot55.json | Adreno 740, Edge Android 158 (`lumi-protein-perf/1`) | production (deploy-himalaya-39), in the registry | `c64d6a539cb090ddf6cee3a6a1437274ff3392d332fd3cddc83575b70985534a` |

The three 2026-11-23 reports reached the repository as text pasted into the chat, not as the downloaded files.
They pass `validateEarthPerfReport` (0 errors, embedded `validation: []`), but they may not be byte-identical
to the original downloads. The SHA-256 values above are those of the files as committed.

## 2026-11-27 (LOT 45): local verification of `lumi-earth-perf/3`

One `/3` report, the first from the new instrument. It is a local run, not a production run, and is not in the
registry.
- Setup: Chrome 158, windowed (`headless: false`), GTX 1650, ANGLE D3D11, devicePixelRatio 1.25, canvas
  1925 x 985, one tab, served from the repository (`http://127.0.0.1:8799`).
- Network: NASA GIBS tiles replayed from the local cache. Open-Meteo wind and currents were a synthetic uniform field
  (the LOT 32 field), so B is not the live data. EONET answered with an empty list.
- The page was set as focused through the DevTools protocol (the window could be behind another application).
- 0 samples excluded; validation `[]`.

GPU, ms:

| Scenario | Controlled render p50 (headline) | Low mode p50 | Phase collision | Vsync waits | Fields | Total (controlled) | Raw p50 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 3.65 | 3.69 | 0.8 % | 5.8 % | — | 3.65 | 3.70 |
| B | 3.55 | 3.44 | 1.3 % | 0 % | 0.36 | 3.91 | 3.44 |
| C | 3.63 | 3.60 | 0.5 % | 8.7 % | — | 3.63 | 3.65 |
| D | 3.60 | 3.69 | 1.2 % | 11.5 % | — | 3.60 | 3.70 |

No scenario was in the phase-collision state in this run. B, with the field layers' own work, is the most
expensive scenario (3.91 ms), as expected.

## 2026-11-25 (after LOT 41): production deploy-himalaya-31

**Note (LOT 44 / LOT 45):** the 6.0 to 6.8 ms GPU values of A, C and D below are a phase collision on ANGLE D3D11,
not a cost. In LOT 44 (local, GTX 1650, Chrome 158) the same state was reproduced and taken apart:
- the render costs ~3.5 ms from an idle GPU and ~2.8 ms with the GPU busy, in A as in B;
- B is ~3.9 ms with its fields (+0.38 ms of GPGPU and trails, outside the render timer);
- the ~7 ms samples vanish when the submission moves by 2 ms, and stay with `gl.finish()`.

New reports (`/3`) separate the modes (see "Reading the GPU figures").

Two `/2` reports, delivered as files and committed byte for byte. Both pass `validateEarthPerfReport` (0 errors,
embedded `validation: []`), real devices (`headless: false`), origin `https://luminomorphism.ro`. They are not in the
registry: `OBSERVATORY_MEASURED` still cites the 2026-11-19 reports.

**Desktop** (GTX 1650, Edge 158, devicePixelRatio 1.25):

| Scenario | Mean FPS | Longest frame | GPU p50 | GPU mean | vsync-wait samples |
| --- | --- | --- | --- | --- | --- |
| A | 60 | 16.8 ms | 6.76 ms | 6.45 ms | 0 |
| B | 60 | 16.9 ms | 3.37 ms | 3.61 ms | 0 |
| C | 59.9 | 33.2 ms | 5.96 ms | 5.99 ms | 0 |
| D | 60 | 16.8 ms | 6.00 ms | 6.12 ms | 0 |

- No vsync-wait sample, so the high A/C/D values are not the ~16.3 ms waits described below.
- A controlled measurement after the window gave 3.69 ms (A) and 4.21 ms (D) (reported with the delivery, not in
  the JSON). The difference from the in-run p50 is the phase collision explained in LOT 44 (see the note above).
- Page: surface shown at 2147 ms, runtime LIVE at 3764 ms.

**Phone** (Adreno 740, Edge Android 158, devicePixelRatio 4, 360 x 615 viewport):

| Scenario | Mean FPS | Longest frame | Runtime state |
| --- | --- | --- | --- |
| A | 60 | 16.8 ms | live, EONET pending |
| B | 60 | 16.8 ms | live, EONET pending |
| C | 60 | 16.8 ms | fallback (`eonet-error`) |
| D | 59.8 | 41.6 ms (one frame over 33 ms) | live |

- EONET did not answer during the run, so `runtimeLiveMs` is null. This was the external source; the page reported
  it correctly (pending, then FALLBACK `eonet-error`).
- No GPU timer on this device: `gpu` is null, `gpuNote` "GPU timer unavailable".

## 2026-11-23 (LOT 32): a measurement artefact, not a regression

**Note (LOT 44 / LOT 45):** the "about 7 ms at the same clock" state below, left unexplained in LOT 32, is a phase
collision on ANGLE D3D11, not a cost.
- The render is ~3.5 ms from an idle GPU and ~2.8 ms with the GPU busy; B is ~3.9 ms with its fields.
- In LOT 44 the ~7 ms samples vanished when the submission moved by 2 ms, and stayed with `gl.finish()`.
- The extra time falls in the first scene pass, not in the canvas pass.

`/3` reports count these samples apart (`gpuModes.phaseCollisionPct`).

These runs are not in the registry. `OBSERVATORY_MEASURED` still cites the 2026-11-19 reports.

GPU mean (ms), GTX 1650, production:

| Run | A | B | C | D | D max frame |
| --- | --- | --- | --- | --- | --- |
| 2026-11-19 (Edge 157) | 3.45 | 3.78 | 3.60 | 3.80 | 17 ms |
| 2026-11-23 run 1 | 6.51 (p50 7.07) | 3.28 | 5.36 (p50 5.25) | 6.25 (p50 5.93) | 233 ms |
| 2026-11-23 run 2 | 3.71 (p50 3.65) | 3.47 | 5.99 (p50 5.99) | 6.24 (p50 5.99) | 250 ms |
| 2026-11-23 run 3 | 4.20 (p50 3.64) | 3.46 | 5.95 (p50 5.95) | 5.86 (p50 5.47) | 233 ms |

**Conclusion: a measurement artefact of the GPU timer, not a regression.**
- In the local bisect, the p50 is unchanged across 49eea0f (before Lot 30), 6a344f9 (after Lot 30) and eb653b1 (after Lot 31).
- The high values come from two kinds of `TIME_ELAPSED` samples. Both occur in every version, at an unchanged GPU clock.
- In the production runs above, even the C/D p50 is high (5.3 to 6.0 ms): a whole scenario was in the "about 7 ms
  at the same clock" state described below. Locally the same state covered a whole scenario in some runs of every
  version (A in a1, a3 and c2), so it is not tied to the code.
- The one real cost, the 233 to 250 ms frame in D, was the Moon's first render. 0b4172f fixed it.

All measurements below are local: GTX 1650, Chrome 158, windowed (`headless: false`), the same synthetic network for
every version. The scripts are in `tmp/lot32/`, which is not versioned.

### Bisect: alternating runs in one session, three each

GPU mean / p50 (ms), and the longest frame of D (ms):

| Run | Commit | A | C | D | D max |
| --- | --- | --- | --- | --- | --- |
| a1 | 49eea0f | 6.38 / **7.00** | 4.64 / 3.62 | 4.71 / 3.63 | 183.5 |
| b1 | 6a344f9 | 4.43 / 3.67 | 4.52 / 3.68 | 4.87 / 3.66 | 266.7 |
| c1 | eb653b1 | 5.09 / 3.59 | 4.55 / 3.64 | 5.33 / 3.67 | 350.3 |
| a2 | 49eea0f | 5.06 / 3.63 | 4.29 / 3.57 | 4.72 / 3.63 | 183.3 |
| b2 | 6a344f9 | 4.23 / 3.66 | 3.60 / 3.57 | 4.14 / 3.77 | 300.0 |
| c2 | eb653b1 | 4.11 / 3.71 | 4.05 / 3.65 | 4.15 / 3.74 | 316.7 |
| a3 | 49eea0f | 5.86 / **6.60** | 3.79 / 3.19 | 4.24 / 3.71 | 300.1 |
| b3 | 6a344f9 | 5.37 / 3.80 | 4.55 / 3.60 | 5.09 / 3.68 | 300.1 |
| c3 | eb653b1 | 5.03 / 3.67 | 5.04 / 3.60 | 5.50 / 3.50 | 383.4 |

- The p50 of C and D is 3.2 to 3.8 ms in all nine runs, whatever the version.
- The "high" A (p50 6.6 to 7.0) appeared in a1 and a3, the version from before Lot 30.

### GPU clocks against the timer samples

We sampled `nvidia-smi` (pstate, clocks.sm, clocks.mem, utilisation, power) every 100 ms and logged every GPU timer
sample, both against the same clock as the scenario phases. The table covers six runs, c1 to c3 and the fixed
version d1 to d3: 13,904 samples inside the measurement windows.

| Timer samples | Count | GPU median | SM clock median | Memory clock | pstate |
| --- | --- | --- | --- | --- | --- |
| < 5 ms | 12,510 | 3.57 ms | 1005 MHz | 4001 MHz | P0 |
| 5 to 12 ms | 565 | 7.13 ms | 915 MHz | 4001 MHz | P0 |
| > 12 ms | 829 | 16.33 ms | 975 MHz | 4001 MHz | P0 |

Two kinds of samples raise the mean:

- **About 16.3 ms: vsync waits.** These are one 60 Hz interval. They make up 5 to 18 % of the samples in A, C and D
  and never occur in B. At those moments the SM clock is the same as for the normal frames. The query spans the wait
  for the display, not GPU work. These samples lift the mean, not the p50.
- **About 7.1 ms: at the same clock.** Almost all of them come from one scenario per run, for example A in c2:
  305 samples at 7.14 ms and 263 at 3.75 ms, both at an SM clock of 915 MHz.
  - The time doubles with no change of SM clock, memory clock or pstate.
  - The cause is not identified. It is not a lower frequency, and it is not code: it appears in every version.

The GPU clock does vary (915 to 1905 MHz), but it does not explain the high state. When the clock rose (c1, about
1600 MHz in C), the p50 fell to 2.8 ms, the opposite direction.

### What changed after LOT 32

- **0b4172f**: the D stall is fixed. The Moon textures are decoded off the main thread, then uploaded and compiled
  at idle, before the Moon is in view. Longest frame of D, three runs each:
  - before: 383.3, 266.6 and 266.6 ms;
  - after: 16.9, 16.9 and 17.0 ms.
  
  The pixel diff is 0 on the 8 Lot 30/31 frames.
- **7986199**: the warm-up runs only with `deviceMemory` >= 4 GB. If `deviceMemory` is not reported, it runs only in
  the desktop layout.
- **3b19a58**: reports are `/2`.
  - `gpu.vsyncWaitSamples` counts the samples >= 0.9 × the detected refresh interval.
  - `gpu.meanExclVsyncMs` is the mean without them. `gpuVsyncNote` explains both fields.
  - The panel shows the GPU p50; the mean stays in the JSON.
  - Example, local `/2` run on eb653b1 + the LOT 32 fixes, scenario A: mean 4.36 ms, p50 3.68 ms,
    `vsyncWaitSamples` 24 of 600, `meanExclVsyncMs` 3.80 ms.
  - The 2026-11-23 reports above are `/1`: they hold no per-sample data, so these fields cannot be computed for them.

### Methodology

- Compare the GPU p50, not the mean.
- Run each build at least three times, alternating builds in one session.
- In `/2` reports, read `meanExclVsyncMs` next to the mean.
- Cross-check suspicious GPU-time jumps against `nvidia-smi` clocks (`clocks.sm`, `clocks.mem`, `pstate`).
- The C/D geometry (410522 triangles, 39 draw calls, against 363090 for A) is the same on 2026-11-19 and
  2026-11-23, so it is not new.
