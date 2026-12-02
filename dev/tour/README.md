# dev/tour: the manifest tour (development only)

A directed tour through the live observatories, rendered live in the browser on the owner's original score, and
recorded from the same run for a 9:16 (main) and a 16:9 clip. **Development only:**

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
| `tour.html` | LOT 58: the contract probe (mount an observatory with `?tour=1`, send commands, read the replies). The director arrives in LOT 59. |
| `scenario.draft.json` | The storyboard as data (beats, times, observatory, preset). Draft: texts and the new presets come in LOTs 59-62. |
| `tour-messages.js` | The `lumi:tour/*` message contract and its validator. |
| `tour-presets.js` | The presets a tour may ask for: the existing `?perf=1` scenarios (no new preset in LOT 58). |
| `tour-child.js` | The observatory side (loaded by the gate): commands, confirmations, `ready` after the first frame drawn. |
| `tour-client.js` | The director side for one observatory iframe. |
| `frame-state.js` | What an observatory reports about the frame on screen (runtime, sources with provenance and status, scene). |
| `adapters/` | One adapter per observatory, on the page's existing `perfApi()`. |
| `audio/` | The score. |

## Message contract (`lumi:tour/*`, version 1)

Every message: `{ type, v: 1, id, observatory }`, exact keys, same origin, the expected window as the source.

| Direction | Kind | Fields | Meaning |
| --- | --- | --- | --- |
| director → observatory | `goTo` | `preset` | apply a preset |
| director → observatory | `pause` / `resume` | — | stop / restart the observatory's own motion |
| director → observatory | `frameState` | — | ask for the frame state |
| observatory → director | `ack` | `ok`, `error?`, `effect?` | the confirmation of every command (same id); an invalid command from the right window is refused with `ok: false` and the reason |
| observatory → director | `ready` | `preset`, `ok`, `error?`, `frame` | after the first frame drawn with the preset's data, or `ok: false` with the reason |
| observatory → director | `frameState` | `frame` | the answer to `frameState` |

`frame`: `{ observatory, at, preset, paused, runtime: { state, phase, reason, updated } | null, sources: [{ id, title,
provenance, provenanceLabel, status }], scene }`. The runtime is the observatory's own published record (LIVE only when
the module said so); each source carries its declared provenance (`SOURCE_DEFINITIONS`) and its status as stored.

`pause` / `resume` (LOT 58): Living Earth stops and restores its auto-rotation and data-rhythm camera. Living Himalaya
and Living Protein expose no pause hook yet: they answer `ok: false` with the reason (nothing paused, nothing hidden).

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
